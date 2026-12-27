import type {RasterRecipe} from '../synoptic/model';
import type {Map as WeatherMap,StyleSpecification,ImageSource,GeoJSONSource} from 'maplibre-gl';
import {covers,coordinatesBounds,geographicBounds,rasterCoordinates,rasterSize,reframeWms,rasterRecipe,type RasterBounds,type RasterCoordinates} from '../current-weather/public-imagery-raster';
import {DecodeWorker} from '../synoptic/DecodeWorker';
import {gridBytes} from '../synoptic/providers';
import type {PackSnapshot} from '../synoptic/model';
type VectorData=NonNullable<NonNullable<PackSnapshot['payload']>['data']>;
export interface FrozenRaster {id:string;bounds:RasterBounds;recipe?:RasterRecipe}
export function freezeRasters(map:WeatherMap,style:StyleSpecification):FrozenRaster[]{
 return Object.entries(style.sources).flatMap(([id,source])=>{
  if(source.type!=='image'||!style.layers.some(l=>l.type==='raster'&&l.source===id&&l.layout?.visibility!=='none'&&l.paint?.['raster-opacity']!==0))return [];
  return [{id,bounds:coordinatesBounds(source.coordinates),recipe:rasterRecipe<RasterRecipe>(map,id)}];
 });
}
type Result={image:HTMLCanvasElement;coordinates:RasterCoordinates;data?:VectorData};
type GridBytes={bytes:ArrayBuffer;secondaryBytes?:ArrayBuffer};
export class ExportRasterSession{
 private worker=new DecodeWorker(()=>new Worker(new URL('../synoptic/grids.worker.ts',import.meta.url),{type:'module'}));
 private cache=new Map<string,GridBytes>();
 private coverage=new Map<string,RasterBounds>();
 private abort?:AbortController;
 private serial=0;
 constructor(private layers:FrozenRaster[]){for(const r of layers)this.coverage.set(r.id,r.bounds);}
 dispose(){this.abort?.abort();this.worker.destroy();this.cache.clear();}
 needs(map:WeatherMap){const b=geographicBounds(map);return this.layers.some(r=>!covers(this.coverage.get(r.id)!,b));}
 async refresh(map:WeatherMap):Promise<boolean>{
  this.abort?.abort();const controller=new AbortController(),signal=controller.signal;this.abort=controller;const serial=++this.serial;
  const bounds=geographicBounds(map),pending=this.layers.filter(r=>!covers(this.coverage.get(r.id)!,bounds));
  if(!pending.length)return true;
  if(pending.some(r=>!r.recipe))throw Error('Some captured weather is available only inside the original area. Zoom in or use Fit captured weather.');
  for(const raster of pending){
   const recipe=raster.recipe!;
   const result=await this.render(recipe,raster.id,bounds,signal);
   if(signal.aborted||serial!==this.serial)return false;
   const source=map.getSource(raster.id) as ImageSource|undefined;
   if(!source)throw Error('Captured weather source was removed');
   source.updateImage({image:result.image,coordinates:result.coordinates});
   if(recipe.kind==='grid'&&recipe.vectorSource&&result.data)(map.getSource(recipe.vectorSource) as GeoJSONSource|undefined)?.setData(result.data);
   this.coverage.set(raster.id,bounds);
  }
  return true;
 }
 async render(recipe:RasterRecipe,id:string,bounds:RasterBounds,signal:AbortSignal):Promise<Result>{
  const coordinates=rasterCoordinates(bounds);
  if(recipe.kind==='wms'){
   const {width,height}=rasterSize(bounds,1536),url=reframeWms(recipe.request,bounds,width,height);
   const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),credentials:'omit'});
   if(!response.ok||!response.headers.get('content-type')?.toLowerCase().includes('image/png'))throw Error('Captured NOAA frame unavailable for this area');
   const blob=await response.blob(),bitmap=await createImageBitmap(blob);
   const image=document.createElement('canvas');image.width=bitmap.width;image.height=bitmap.height;try{image.getContext('2d')!.drawImage(bitmap,0,0);}finally{bitmap.close();}
   return {image,coordinates};
  }
  const {product,frame}=recipe;
  let input=this.cache.get(id);
  if(!input){
   const [bytes,secondaryBytes]=await Promise.all([gridBytes(product,frame,signal),frame.secondaryKey?gridBytes({...product,field:product.id==='rtma-temp-change'?'TMP':'MESH_Max_60min_00.50'},{...frame,key:frame.secondaryKey,time:frame.secondaryTime!},signal):Promise.resolve(undefined)]);
   if(signal.aborted)throw new DOMException('Cancelled','AbortError');
   input={bytes,secondaryBytes};if(bytes.byteLength+(secondaryBytes?.byteLength??0)<=64*1024*1024){this.cache.clear();this.cache.set(id,input);}
  }
  const {width,height}=rasterSize(bounds,800),bytes=input.bytes.slice(0),secondaryBytes=input.secondaryBytes?.slice(0);
  const result=await this.worker.run<{rgba:Uint8ClampedArray;width:number;height:number;time:number;validTime:number;data?:VectorData}>({bytes,secondaryBytes,product,bounds,width,height},signal,secondaryBytes?[bytes,secondaryBytes]:[bytes]);
  if(product.family==='futurecast'?(result.time!==frame.runTime||result.validTime!==frame.time):Math.abs(result.time-frame.time)>60000)throw Error('Provider returned a different weather frame; refusing to change export valid time');
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(result.rgba),width,height),0,0);
  return {image:canvas,coordinates,data:result.data};
 }
}
