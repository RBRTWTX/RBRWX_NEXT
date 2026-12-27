import type {Map as WeatherMap} from 'maplibre-gl';
export type RasterBounds=[number,number,number,number];
export type RasterCoordinates=[[number,number],[number,number],[number,number],[number,number]];
const recipes=new WeakMap<WeatherMap,Map<string,unknown>>();
export function rememberRaster(map:WeatherMap,id:string,recipe:unknown){let records=recipes.get(map);if(!records){records=new Map();recipes.set(map,records);}records.set(id,recipe);}
export function forgetRaster(map:WeatherMap,id:string){recipes.get(map)?.delete(id);}
export function rasterRecipe<T=unknown>(map:WeatherMap,id:string):T|undefined{return recipes.get(map)?.get(id) as T|undefined;}
export function geographicBounds(map:WeatherMap):RasterBounds{
 const b=map.getBounds(),bounds:RasterBounds=[Math.max(-180,b.getWest()),Math.max(-85,b.getSouth()),Math.min(180,b.getEast()),Math.min(85,b.getNorth())];
 if(!bounds.every(Number.isFinite)||bounds[0]>=bounds[2]||bounds[1]>=bounds[3])throw Error('Map is outside supported raster coordinates');return bounds;
}
export function rasterCoordinates([w,s,e,n]:RasterBounds):RasterCoordinates{return [[w,n],[e,n],[e,s],[w,s]];}
export function coordinatesBounds(points:number[][]):RasterBounds{return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];}
export function covers(outer:RasterBounds,inner:RasterBounds){const eps=1e-5;return outer[0]<=inner[0]+eps&&outer[1]<=inner[1]+eps&&outer[2]>=inner[2]-eps&&outer[3]>=inner[3]-eps;}
export function rasterSize([w,s,e,n]:RasterBounds,max:number){const ratio=(e-w)*Math.PI/180/(merc(n)-merc(s));return {width:Math.max(64,Math.round(max*Math.min(1,ratio))),height:Math.max(64,Math.round(max*Math.min(1,1/ratio)))};}
const merc=(lat:number)=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
/** Preserve time, product, palette and service from an already displayed WMS request. */
export function reframeWms(request:string,bounds:RasterBounds,width:number,height:number){const u=new URL(request),[w,s,e,n]=bounds;
 const key=(name:string)=>[...u.searchParams.keys()].find(k=>k.toUpperCase()===name)??name;
 if(!u.searchParams.get(key('TIME'))||u.searchParams.get(key('SRS'))!=='EPSG:3857')throw Error('Captured imagery does not specify a fixed Mercator frame');
 for(const [name,value] of Object.entries({BBOX:[w*20037508.342789244/180,merc(s)*6378137,e*20037508.342789244/180,merc(n)*6378137].join(','),WIDTH:String(width),HEIGHT:String(height)}))u.searchParams.set(key(name),value);
 return u.href;
}
