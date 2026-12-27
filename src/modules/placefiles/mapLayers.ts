import type {Map as WeatherMap,GeoJSONSource,LayerSpecification,StyleSpecification} from 'maplibre-gl';
import {visibleFeatures,type LayerSnapshot,type OverlayCollection} from './model';
export const PREFIX='rbrwx-placefile-';
const states=new WeakMap<WeatherMap,LayerSnapshot[]>();
const sourceId=(id:string)=>PREFIX+id;
const layerIds=(id:string)=>['fill','line','point','text','icon'].map(k=>sourceId(id)+'-'+k);
const spriteId=(id:string,ref:string)=>sourceId(id)+'-sprite-'+ref.replace(':','-');
export function widthNauticalMiles(map:WeatherMap){
 const b=map.getBounds(),lat=map.getCenter().lat*Math.PI/180;
 return Math.min(360,Math.abs(b.getEast()-b.getWest()))*60*Math.max(.01,Math.cos(lat));
}
export function frozenPlacefiles(map:WeatherMap){return structuredClone(states.get(map)??[]);}
export function stripPlacefileStyle(style:StyleSpecification){
 style.layers=style.layers.filter(l=>!l.id.startsWith(PREFIX));
 for(const id of Object.keys(style.sources))if(id.startsWith(PREFIX))delete style.sources[id];
 return style;
}
function collection(snapshot:LayerSnapshot,map:WeatherMap):OverlayCollection{
 const data=visibleFeatures(snapshot.data.parsed.features,snapshot.validAt,widthNauticalMiles(map));
 return {type:'FeatureCollection',features:data.features.map(f=>({...f,properties:{...f.properties,
  icon:f.properties.icon?spriteId(snapshot.id,f.properties.icon):'',textOffset:[f.properties.offsetX/f.properties.size,f.properties.offsetY/f.properties.size],iconOffset:[f.properties.offsetX,f.properties.offsetY]}}))};
}
function layers(id:string,opacity:number):LayerSpecification[]{
 const source=sourceId(id),[fill,line,point,txt,icon]=layerIds(id),color=['get','rgb'] as const;
 // Data expressions are constructed exclusively from known properties.
 const alpha=['*',['get','alpha'],opacity] as ['*',['get',string],number];
 return [
  {id:fill,source,type:'fill',filter:['==',['get','kind'],'polygon'],paint:{'fill-color':color as never,'fill-opacity':alpha as never}},
  {id:line,source,type:'line',filter:['==',['get','kind'],'line'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':color as never,'line-opacity':alpha as never,'line-width':['get','width']}},
  {id:point,source,type:'circle',filter:['==',['get','kind'],'point'],paint:{'circle-radius':4,'circle-color':color as never,'circle-opacity':alpha as never,'circle-stroke-color':'#14202a','circle-stroke-width':1,'circle-stroke-opacity':opacity}},
  {id:txt,source,type:'symbol',filter:['==',['get','kind'],'text'],layout:{'text-field':['get','label'],'text-font':['Noto Sans Regular'],'text-size':['get','size'],'text-offset':['get','textOffset'],'text-allow-overlap':false,'text-ignore-placement':false,'text-pitch-alignment':'viewport','text-rotation-alignment':'viewport'},paint:{'text-color':color as never,'text-opacity':alpha as never,'text-halo-color':'#101820','text-halo-width':1.5}},
  {id:icon,source,type:'symbol',filter:['==',['get','kind'],'icon'],layout:{'icon-image':['get','icon'],'icon-size':1,'icon-offset':['get','iconOffset'],'icon-rotate':['get','angle'],'icon-pitch-alignment':'map','icon-rotation-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true},paint:{'icon-opacity':alpha as never}}
 ];
}
/** One owner per map, including independent export map. No other map layer or
 * source is touched. A frozen export never subscribes to the provider runtime. */
export class PlacefileMapLayers{
 private list:LayerSnapshot[]=[];private installed=new Map<string,LayerSnapshot>();private timer:ReturnType<typeof setTimeout>|undefined;private stopped=false;private busy=false;private lastWidth=-1;
 constructor(private map:WeatherMap,private changed:((list:LayerSnapshot[])=>void)=()=>{},private report:(message:string)=>void=()=>{}){
  map.on('styledata',this.style);map.on('moveend',this.move);map.on('resize',this.move);
 }
 private style=()=>{if(this.busy||this.stopped||(!this.list.length&&!this.installed.size))return;
  if(this.list.some(s=>!this.map.getSource(sourceId(s.id))||layerIds(s.id).some(id=>!this.map.getLayer(id))))this.schedule();
 };
 private move=()=>{if(this.list.length)this.schedule();};
 private schedule(){if(this.timer||this.stopped)return;this.timer=setTimeout(()=>{this.timer=undefined;this.apply();},50);}
 set(list:LayerSnapshot[]){this.list=list;this.apply();}
 private remove(id:string,snapshot:LayerSnapshot){
  for(const layer of layerIds(id).reverse())if(this.map.getLayer(layer))this.map.removeLayer(layer);
  if(this.map.getSource(sourceId(id)))this.map.removeSource(sourceId(id));
  for(const sprite of snapshot.data.sprites){const key=spriteId(id,sprite.id);if(this.map.hasImage(key))this.map.removeImage(key);}
  this.installed.delete(id);
 }
 private apply(){
  if(this.stopped||this.busy)return;this.busy=true;
  try{
   // Deactivation must remove old layers even while sources are loading.
   for(const [id,old] of this.installed){const next=this.list.find(s=>s.id===id);if(!next||next.data!==old.data||next.opacity!==old.opacity||!this.map.getSource(sourceId(id))||layerIds(id).some(k=>!this.map.getLayer(k)))this.remove(id,old);}
   if(this.list.length&&!this.map.isStyleLoaded()&&!this.map.getStyle()?.layers?.length){this.schedule();return;}
   const width=this.list.length?widthNauticalMiles(this.map):0,orderChanged=[...this.installed.keys()].join('|')!==this.list.map(s=>s.id).join('|');
   for(const snap of this.list){
    const old=this.installed.get(snap.id);
    if(!old){
     // Track ownership before attempting creation so failures are rolled back.
     this.installed.set(snap.id,snap);
     try{
      for(const sprite of snap.data.sprites){const key=spriteId(snap.id,sprite.id);if(!this.map.hasImage(key))this.map.addImage(key,{width:sprite.width,height:sprite.height,data:sprite.data});}
      this.map.addSource(sourceId(snap.id),{type:'geojson',data:collection(snap,this.map)});
      const anchor=this.map.getLayer('rbrwx-road-name-major')?'rbrwx-road-name-major':undefined;
      for(const l of layers(snap.id,snap.opacity)){this.map.addLayer(l,anchor);if(!this.map.getLayer(l.id))throw Error("Map rejected "+l.id);}
     }catch(e){this.remove(snap.id,snap);this.report('Overlay render unavailable · '+String(e));}
    }else {
     // Update GeoJSON only when a visibility boundary changes. Clock ticks must not churn the map worker.
     if(snap.data.parsed.features.features.some(f=>{const p=f.properties;const before=old.validAt>=p.start&&old.validAt<p.end&&this.lastWidth<=p.threshold;const after=snap.validAt>=p.start&&snap.validAt<p.end&&width<=p.threshold;return before!==after;}))(this.map.getSource(sourceId(snap.id)) as GeoJSONSource).setData(collection(snap,this.map));
     this.installed.set(snap.id,snap);
    }
   }
   if(orderChanged){const anchor=this.map.getLayer('rbrwx-road-name-major')?'rbrwx-road-name-major':undefined;for(const snap of this.list)for(const id of layerIds(snap.id))if(this.map.getLayer(id))this.map.moveLayer(id,anchor);}
   this.lastWidth=width;
   const active=this.list.filter(s=>this.installed.has(s.id));states.set(this.map,active);this.changed(active);
  }catch(e){this.report('Overlay map error · '+String(e));}
  finally{this.busy=false;}
 }
 dispose(){this.stopped=true;if(this.timer)clearTimeout(this.timer);this.map.off('styledata',this.style);this.map.off('moveend',this.move);this.map.off('resize',this.move);try{for(const [id,s] of this.installed)this.remove(id,s);}catch{/* map may already be removed */}states.delete(this.map);}
}
