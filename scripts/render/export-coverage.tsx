import React from 'react';
import {createRoot} from 'react-dom/client';
import {Map as MapLibreMap,setWorkerUrl,type ImageSource,type Map as WeatherMap} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
setWorkerUrl(workerUrl);
import '../../src/broadcast-host/exportStudio.css';
import {freezeMapDocument,ExportMap,exportMapImage,fitCapturedWeather} from '../../src/broadcast-host/ExportMap';
import {covers,geographicBounds,rasterCoordinates,coordinatesBounds,rememberRaster} from '../../src/current-weather/public-imagery-raster';
import {MAP_PRESENTATION_PRESETS} from '../../src/map/mapPresentation';
const waitIdle=(map:WeatherMap)=>new Promise<void>(resolve=>{map.once('idle',()=>resolve());map.triggerRepaint();});
const colorCanvas=document.createElement('canvas');colorCanvas.width=16;colorCanvas.height=16;colorCanvas.getContext('2d')!.fillStyle='rgb(222,44,23)';colorCanvas.getContext('2d')!.fillRect(0,0,16,16);
async function fullCoverage(src:string){
 const canvas=document.createElement('canvas'),img=new Image();img.src=src;await img.decode();canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d')!;ctx.drawImage(img,0,0);const points=[[.5,.08],[.5,.5],[.5,.92]];return points.every(([x,y])=>{const p=ctx.getImageData(Math.floor(x*canvas.width),Math.floor(y*canvas.height),1,1).data;return p[0]>200&&p[1]<65&&p[2]<45;});
}
(window as any).testCoverage=async()=>{
 const live=new MapLibreMap({container:'live',style:{version:8,sources:{},layers:[{id:'base',type:'background',paint:{'background-color':'#253746'}}]},center:[-98,30],zoom:5.8,attributionControl:false,pixelRatio:1,renderWorldCopies:false,canvasContextAttributes:{preserveDrawingBuffer:true}});
 await new Promise<void>(r=>live.on('load',()=>r()));
 const initial=geographicBounds(live);live.addSource('weather',{type:'image',url:colorCanvas.toDataURL(),coordinates:rasterCoordinates(initial)});live.addLayer({id:'weather',type:'raster',source:'weather',paint:{'raster-opacity':1,'raster-fade-duration':0}});await waitIdle(live);
 const request=new URL('/fixture/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=fixture&SRS=EPSG%3A3857&TIME=2026-12-26T19%3A00%3A00Z&SLD_BODY=fixed-palette',location.href);
 rememberRaster(live,'weather',{kind:'wms',request:request.href});
 const profile=MAP_PRESENTATION_PRESETS[0].value,document=freezeMapDocument(live,profile,[]);
 const root=createRoot(window.document.getElementById('export')!);let map:WeatherMap|null=null,ready:WeatherMap;
 const props={document,frame:{width:540,height:540},profile,groups:{},showSurface:true,onMap:(m:WeatherMap|null)=>{map=m;},onStatus:()=>{},resetKey:0};
 root.render(<ExportMap {...props}/>);
 for(let i=0;i<200&&!map;i++)await new Promise(r=>setTimeout(r,30));
 if(!map)throw Error('Export map did not load');ready=map;
 const beforeFull=covers(initial,geographicBounds(ready));
 const final=await exportMapImage(ready),afterFull=await fullCoverage(final);
 const expandedCoverage=covers(coordinatesBounds((ready.getSource('weather') as ImageSource).coordinates),geographicBounds(ready));
 const originalUnchanged=JSON.stringify((live.getSource('weather') as ImageSource).coordinates)===JSON.stringify(rasterCoordinates(initial));
 root.unmount();const fallbackRoot=createRoot(window.document.getElementById('export')!);map=null;
 const unsupported={...document,rasters:document.rasters!.map(r=>({...r,recipe:undefined}))};
 fallbackRoot.render(<ExportMap {...props} document={unsupported}/>);
 for(let i=0;i<200&&!map;i++)await new Promise(r=>setTimeout(r,30));
 if(!map)throw Error('Fallback map failed');ready=map;
 await exportMapImage(ready);const noProviderFit=covers(initial,geographicBounds(ready));
 ready.jumpTo({zoom:ready.getZoom()-2});let outsideRejected=false;try{await exportMapImage(ready);}catch{outsideRejected=true;}
 fitCapturedWeather(ready,unsupported);await exportMapImage(ready);
 fallbackRoot.unmount();live.remove();return {originalUnchanged,expandedCoverage,beforeFull,afterFull,noProviderFit,outsideRejected};
};

// Optional recorded NOAA fixture: exercise the actual GRIB worker, range loader
// and export map together, with no dependence on live model availability.
(window as any).testGridCoverage=async()=>{
 const {DecodeWorker}=await import('../../src/synoptic/DecodeWorker');
 const {PRODUCTS}=await import('../../src/synoptic/model');
 const worker=new DecodeWorker(()=>new Worker(new URL('../../src/synoptic/grids.worker.ts',import.meta.url),{type:'module'}));
 const live=new MapLibreMap({container:'live',style:{version:8,sources:{},layers:[{id:'base',type:'background',paint:{'background-color':'#253746'}}]},center:[-98,30],zoom:5.8,attributionControl:false,pixelRatio:1,renderWorldCopies:false,canvasContextAttributes:{preserveDrawingBuffer:true}});
 await new Promise<void>(r=>live.on('load',()=>r()));
 const initial=geographicBounds(live),product=PRODUCTS.find(p=>p.id==='hrrr-temperature')!;
 const bytes=await (await fetch('/fixture/temperature.bin')).arrayBuffer();
 console.log('GRIB fixture: initial decode');
 const decoded=await worker.run<{rgba:Uint8ClampedArray,width:number,height:number,time:number,validTime:number,data:any}>({bytes,product,bounds:initial,width:400,height:144},new AbortController().signal,[bytes]);
 worker.destroy();console.log('GRIB fixture: initial decode complete');
 const image=window.document.createElement('canvas');image.width=decoded.width;image.height=decoded.height;image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(decoded.rgba),decoded.width,decoded.height),0,0);
 const fcHour=(decoded.validTime-decoded.time)/3600000,frame={key:new URL('/fixture/hrrr.t14z.wrfsfcf'+String(fcHour).padStart(2,'0')+'.grib2',location.href).href,runTime:decoded.time,time:decoded.validTime,forecastHour:fcHour};
 live.addSource('weather',{type:'image',url:image.toDataURL(),coordinates:rasterCoordinates(initial)});live.addLayer({id:'weather',type:'raster',source:'weather',paint:{'raster-opacity':1,'raster-fade-duration':0}});
 live.addSource('weather-labels',{type:'geojson',data:decoded.data??{type:'FeatureCollection',features:[]}});
 rememberRaster(live,'weather',{kind:'grid',product,frame,model:'hrrr',vectorSource:'weather-labels'});await waitIdle(live);
 const profile=MAP_PRESENTATION_PRESETS[0].value,document=freezeMapDocument(live,profile,[]);
 const root=createRoot(window.document.getElementById('export')!);let map:WeatherMap|null=null;
 root.render(<ExportMap document={document} frame={{width:540,height:540}} profile={profile} groups={{}} showSurface onMap={m=>{map=m;}} onStatus={()=>{}} resetKey={0}/>);
 for(let i=0;i<200&&!map;i++)await new Promise(r=>setTimeout(r,30));
 if(!map)throw Error('GRIB export map did not load');
 const ready=map as WeatherMap;console.log('GRIB fixture: export map ready');const final=await exportMapImage(ready);console.log('GRIB fixture: expanded map captured');
 const canvas=window.document.createElement('canvas'),img=new Image();img.src=final;await img.decode();canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d')!;ctx.drawImage(img,0,0);
 const full=[[.5,.08],[.5,.5],[.5,.92]].every(([x,y])=>{const [r,g,b,a]=ctx.getImageData(Math.floor(x*canvas.width),Math.floor(y*canvas.height),1,1).data;return a===255&&!(r===37&&g===55&&b===70);});
 const expandedCoverage=covers(coordinatesBounds((ready.getSource('weather') as ImageSource).coordinates),geographicBounds(ready));
 const originalUnchanged=JSON.stringify((live.getSource('weather') as ImageSource).coordinates)===JSON.stringify(rasterCoordinates(initial));
 const labels=(await (ready.getSource('weather-labels') as any).getData()).features.length;
 root.unmount();live.remove();return {full,expandedCoverage,originalUnchanged,labels,run:new Date(decoded.time).toISOString(),valid:new Date(decoded.validTime).toISOString(),fcHour};
};
