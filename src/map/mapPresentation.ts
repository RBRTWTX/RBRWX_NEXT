import type {Map as WeatherMap,LayerSpecification} from 'maplibre-gl';
import {broadcastMapStyle} from './broadcastMapStyle';

export interface MapPresentation {
 cities:number;temperature:number;roads:number;roadText:number;shields:number;counties:number;states:number;density:number;
 halo:number;caps:boolean;countyColor:string;countySolid:boolean;cityColor:string;
}
export const MAP_PRESENTATION_PRESETS=[
 {id:'broadcast',name:'Broadcast',description:'Large, balanced labels and recognizable highway shields.',value:{cities:1.65,temperature:1.85,roads:1.9,roadText:1.55,shields:1.7,counties:1.7,states:1.25,density:.85,halo:1.1,caps:true,countyColor:'#26343c',countySolid:true,cityColor:'#ffffff'}},
 {id:'weather',name:'Weather focus',description:'Strong geography with fewer roads and less text.',value:{cities:1.6,temperature:2,roads:1.35,roadText:1.35,shields:1.45,counties:1.8,states:1.4,density:.62,halo:1.25,caps:true,countyColor:'#182931',countySolid:true,cityColor:'#ffffff'}},
 {id:'classic',name:'Classic',description:'Previous map symbol sizes and light county outlines.',value:{cities:1,temperature:1,roads:1,roadText:1,shields:1,counties:1,states:1,density:1,halo:1,caps:true,countyColor:'#e5edf2',countySolid:false,cityColor:'#ffffff'}},
] as const;
export const DEFAULT_MAP_PRESENTATION:MapPresentation={...MAP_PRESENTATION_PRESETS[0].value};
export function normalizeMapPresentation(input?:Partial<MapPresentation>):MapPresentation{
 const result={...DEFAULT_MAP_PRESENTATION};
 for(const k of ['cities','temperature','roads','roadText','shields','counties','states','density','halo'] as const){
  const value=input?.[k];if(typeof value==='number'&&Number.isFinite(value))result[k]=Math.max(k==='density'?.4:.5,Math.min(k==='density'?1.5:3,value));
 }
 for(const k of ['countyColor','cityColor'] as const)if(/^#[\da-f]{6}$/i.test(input?.[k]??''))result[k]=input![k]!;
 for(const k of ['caps','countySolid'] as const)if(typeof input?.[k]==='boolean')result[k]=input[k]!;
 return result;
}
/** Scale constants and interpolation outputs, never the zoom breakpoints,
 * filters, feature properties, layer order, or sources. */
export function scaleMapValue(value:unknown,factor:number):unknown{
 if(typeof value==='number')return Math.round(value*factor*100)/100;
 if(Array.isArray(value)&&value[0]==='interpolate')return value.map((v,i)=>i>=4&&i%2===0?scaleMapValue(v,factor):v);
 return value;
}
type Property={id:string;type:'layout'|'paint';name:string;value:unknown};
export function mapPresentationProperties(profile:MapPresentation):Property[]{
 const list:Property[]=[];
 const zoomScale=(value:unknown,fn:(z:number)=>number):unknown=>{
  if(Array.isArray(value)&&value[0]==='interpolate'&&Array.isArray(value[2])&&value[2][0]==='zoom')return value.map((v,i)=>i>=4&&i%2===0&&typeof v==='number'?Math.round(v*fn(Number(value[i-1]))*100)/100:v);
  return value;
 };
 const interpolate=(fn:(z:number)=>number)=>['interpolate',['linear'],['zoom'],3,fn(3),5,fn(5),7,fn(7),9,fn(9),12,fn(12),16,fn(16)];
 const zoomOpacity=(id:string,value:unknown)=>list.push({id,type:'paint',name:'line-opacity',value});

 const add=(layer:LayerSpecification,kind:'layout'|'paint',name:string,factor:number)=>{
  const v=(layer as unknown as Record<string,Record<string,unknown>>)[kind]?.[name];if(v!==undefined)list.push({id:layer.id,type:kind,name,value:scaleMapValue(v,factor)});
 };
 for(const layer of broadcastMapStyle.layers){
  const id=layer.id;
  if(id.startsWith('rbrwx-road-')&&layer.type==='line'){
   const minor=!id.includes('motorway');
   const base=layer.paint?.['line-width'];if(base!==undefined)list.push({id,type:'paint',name:'line-width',value:zoomScale(base,z=>profile.roads*(z<6?.55:z<9?.72:z<12?.9:1))});
   zoomOpacity(id,interpolate(z=>minor?(z<5?0:z<7?.32:z<9?.65:z<12?.85:1):(z<5?.42:z<7?.62:z<9?.84:1)));
  }
  if(id.startsWith('rbrwx-road-name-')){add(layer,'layout','text-size',profile.roadText);add(layer,'layout','symbol-spacing',1/profile.density);add(layer,'paint','text-halo-width',profile.halo);}
  if(id.startsWith('rbrwx-shield-')||id==='rbrwx-route-ref-texas'){
   add(layer,'layout','text-size',profile.shields);add(layer,'layout','icon-size',profile.shields);
   add(layer,'layout','symbol-spacing',1/profile.density);
  }
  if(id.startsWith('rbrwx-city-')||id==='rbrwx-state-label'||id==='rbrwx-county-label'){
   const factor=id.startsWith('rbrwx-city-')?profile.cities:id==='rbrwx-state-label'?Math.min(profile.cities,1.5):Math.min(profile.cities,1.7);
   const base=(layer as unknown as {layout?:Record<string,unknown>}).layout?.['text-size'];if(base!==undefined)list.push({id,type:'layout',name:'text-size',value:zoomScale(base,z=>factor*(z<5?.75:z<7?.86:1))});add(layer,'layout','text-padding',1/profile.density);
   add(layer,'paint','text-halo-width',profile.halo);
   list.push({id,type:'layout',name:'text-transform',value:profile.caps?'uppercase':'none'});
   if(id.startsWith('rbrwx-city-'))list.push({id,type:'paint',name:'text-color',value:profile.cityColor});
  }
  if(id==='rbrwx-county-boundary'){const base=(layer as unknown as {paint?:Record<string,unknown>}).paint?.['line-width'];if(base!==undefined)list.push({id,type:'paint',name:'line-width',value:zoomScale(base,z=>profile.counties*(z<5?.4:z<8?.65:1))});zoomOpacity(id,interpolate(z=>z<5?.23:z<7?.46:z<9?.72:1));list.push({id,type:'paint',name:'line-color',value:profile.countyColor},{id,type:'paint',name:'line-dasharray',value:profile.countySolid?[1,0]:[3,1.5]});}
  if(id.startsWith('rbrwx-state-boundary'))add(layer,'paint','line-width',profile.states);
 }
 // Weather-owned temperature layers are attached after the basemap; use the
 // same logical presentation scale while retaining their independent data.
 const weatherNumberSize=['interpolate',['linear'],['zoom'],3,13,7,16,10,19,14,22];
 for(const id of ['rbrwx-overlay-temperature-labels','rbrwx-current-observation-labels'])list.push({id,type:'layout',name:'text-size',value:zoomScale(weatherNumberSize,z=>profile.temperature*(z<5?.78:z<8?.88:1))});
 // Numeric model/grid labels are marked by _analysis; leave other point labels
 // (warnings, tropical tracks, lightning etc.) at their existing base size.
 const scaled=zoomScale(weatherNumberSize,z=>profile.temperature*(z<5?.78:z<8?.88:1)) as unknown[];
 const base=['interpolate',['linear'],['zoom'],3,13,7,16,10,19,14,23];
 list.push({id:'rbrwx-synoptic-label',type:'layout',name:'text-size',value:scaled.map((v,i)=>i>=4&&i%2===0?['case',['boolean',['get','_analysis'],false],v,base[i]]:v)});

 return list;
}
export function applyMapPresentation(map:WeatherMap,profile:MapPresentation){
 for(const {id,type,name,value} of mapPresentationProperties(profile)){
  if(!map.getLayer(id))continue;
  try{
   const current=type==='layout'?map.getLayoutProperty(id,name as Parameters<WeatherMap['getLayoutProperty']>[1]):map.getPaintProperty(id,name as Parameters<WeatherMap['getPaintProperty']>[1]);
   if(JSON.stringify(current)===JSON.stringify(value))continue;
   if(type==='layout')map.setLayoutProperty(id,name as Parameters<WeatherMap['setLayoutProperty']>[1],value as never);
   else map.setPaintProperty(id,name as Parameters<WeatherMap['setPaintProperty']>[1],value as never);
  }catch(error){console.warn('Map presentation:',id,name,error);}
 }
}
