import {AlertCalloutDisplay} from './AlertCallout';
import {ALERT_OUTLINE_IDS,type AlertCard,type AlertBox} from './alertPresentation';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Map as MapLibreMap,type Map as WeatherMap,type StyleSpecification,type GeoJSONSource} from 'maplibre-gl';
import {installBroadcastRouteImageResolver} from '../map/routeBadges';
import {applyMapPresentation,type MapPresentation} from '../map/mapPresentation';
import {Objects} from '../synoptic/Scene';
import type {PackSnapshot} from '../synoptic/model';
import type {PressureStyle} from '../synoptic/pressurePresentation';
import {OnAirDrawing,type ToolsSnapshot} from '../synoptic/OnAirTools';
import {captureMap} from './OutputSettings';
import {BROADCAST_LAYER_GROUPS,BROADCAST_SOURCE_IDS} from '../map/broadcastMapContract';
import {countyViewportKey,EMPTY_CENSUS_COUNTY_DATA,fetchCensusCounties,parseCountyCollection} from '../map/censusCounties';
import countyOverviewUrl from '../map/censusCountiesOverview.json?url';

type MapGroup=keyof typeof BROADCAST_LAYER_GROUPS;
export function exportGroupDefaults(document?:ExportMapDocument):Record<MapGroup,boolean>{
 return Object.fromEntries(Object.entries(BROADCAST_LAYER_GROUPS).map(([group,ids])=>[group,document?.style.layers.some(layer=>ids.includes(layer.id)&&layer.layout?.visibility!=='none')??true])) as Record<MapGroup,boolean>;
}
const pendingCounty=new WeakMap<WeatherMap,Promise<void>>();

export interface ExportMapDocument{
 style:StyleSpecification;center:[number,number];zoom:number;bearing:number;pitch:number;bounds:[[number,number],[number,number]];profile:MapPresentation;
 geographic:PackSnapshot[];drawing?:ToolsSnapshot;surfaceCaption?:string;pressureStyle?:PressureStyle;alertCallout?:AlertCard;
}
export function freezeMapDocument(map:WeatherMap,profile:MapPresentation,geographic:PackSnapshot[],drawing?:ToolsSnapshot,surfaceCaption?:string,pressureStyle?:PressureStyle,alertCallout?:AlertCard):ExportMapDocument{
 const style=structuredClone(map.getStyle());const c=map.getCenter(),b=map.getBounds();
 return {style,center:[c.lng,c.lat],zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),bounds:[[b.getWest(),b.getSouth()],[b.getEast(),b.getNorth()]],profile:structuredClone(profile),geographic:structuredClone(geographic),drawing:structuredClone(drawing),surfaceCaption,pressureStyle:structuredClone(pressureStyle),alertCallout:structuredClone(alertCallout)};
}
export function fitExportMap(map:WeatherMap,document:ExportMapDocument){
 map.fitBounds(document.bounds,{padding:0,duration:0,maxZoom:18});
}
export async function exportMapImage(map:WeatherMap):Promise<string>{
 await pendingCounty.get(map);
 // Fail instead of silently saving a half-loaded new viewport.
 if(!map.areTilesLoaded()||!map.isStyleLoaded()){
  await new Promise<void>((resolve,reject)=>{const done=()=>{clearTimeout(timer);map.off('idle',done);resolve();};const timer=setTimeout(()=>{map.off('idle',done);reject(Error('Export map is still loading. Wait for geographic sources and retry.'));},15000);map.on('idle',done);map.triggerRepaint();});
 }
 return captureMap(map);
}
export function ExportMap({document,frame,profile,groups,showSurface,pressureStyle,alertCallout,onAlertMove,onMap,onStatus,resetKey}:{document:ExportMapDocument;frame:{width:number;height:number};profile:MapPresentation;groups:Record<string,boolean>;showSurface:boolean;pressureStyle?:PressureStyle;alertCallout?:AlertCard|null;onAlertMove?:(box:AlertBox)=>void;onMap:(map:WeatherMap|null)=>void;onStatus:(status:string)=>void;resetKey:number}){
 const container=useRef<HTMLDivElement>(null),instance=useRef<WeatherMap|null>(null),[map,setMap]=useState<WeatherMap|null>(null),[loaded,setLoaded]=useState(false);
 const callbacks=useRef({onMap,onStatus});callbacks.current={onMap,onStatus};
 useLayoutEffect(()=>{
  if(!container.current)return;
  const m=new MapLibreMap({container:container.current,style:structuredClone(document.style),center:document.center,zoom:document.zoom,bearing:document.bearing,pitch:document.pitch,minZoom:2.5,maxZoom:18,attributionControl:false,renderWorldCopies:false,fadeDuration:0,pixelRatio:1,canvasContextAttributes:{antialias:true,preserveDrawingBuffer:true}});
  instance.current=m;installBroadcastRouteImageResolver(m);
  let countyAbort:AbortController|undefined,lastCountyKey='',countyWarning='';
  let overview:ReturnType<typeof fetchCensusCounties>|undefined;
  const refreshCounties=()=>{
   const bounds=m.getBounds(),zoom=m.getZoom(),key=countyViewportKey(bounds,zoom),optimized=key==='hidden'||zoom>=6?key:'overview';
   if(optimized===lastCountyKey)return;lastCountyKey=optimized;
   countyAbort?.abort();const controller=new AbortController();countyAbort=controller;
   const boundary=m.getSource(BROADCAST_SOURCE_IDS.countyBoundaries) as GeoJSONSource|undefined;
   const labels=m.getSource(BROADCAST_SOURCE_IDS.countyLabels) as GeoJSONSource|undefined;
   if(!boundary||!labels)return;
   const put=(data:typeof EMPTY_CENSUS_COUNTY_DATA)=>{if(!controller.signal.aborted){boundary.setData(data.boundaries);labels.setData(data.labels);}};
   const load=async()=>{try{
    countyWarning='';
    if(key==='hidden'){put(EMPTY_CENSUS_COUNTY_DATA);return;}
    overview??=fetch(countyOverviewUrl).then(async r=>{if(!r.ok)throw Error('Census overview unavailable');return parseCountyCollection(await r.json());});
    put(await overview);
    if(zoom>=6&&!controller.signal.aborted)put(await fetchCensusCounties(bounds,zoom,controller.signal));
   }catch(e){if(!controller.signal.aborted){countyWarning='Detailed counties unavailable · using captured/overview boundaries';callbacks.current.onStatus(countyWarning);lastCountyKey='';}}};
   pendingCounty.set(m,load());
  };
  const ready=()=>{setLoaded(true);setMap(m);callbacks.current.onMap(m);fitExportMap(m,document);refreshCounties();callbacks.current.onStatus('Export geography ready');};
  const loading=()=>callbacks.current.onStatus('Loading export geography…');
  const idle=()=>callbacks.current.onStatus(countyWarning||'Export geography ready');
  m.on('load',ready);m.on('movestart',loading);m.on('moveend',refreshCounties);m.on('idle',idle);m.on('error',e=>callbacks.current.onStatus('Export map source: '+String(e.error?.message??e.error)));
  return()=>{countyAbort?.abort();callbacks.current.onMap(null);instance.current=null;m.remove();};
 },[document]);
 useLayoutEffect(()=>{instance.current?.resize();},[frame.width,frame.height]);
 useEffect(()=>{if(loaded&&map)fitExportMap(map,document);},[resetKey,loaded,map,document]);
 useEffect(()=>{if(!map||!loaded)return;applyMapPresentation(map,profile);for(const [group,ids] of Object.entries(BROADCAST_LAYER_GROUPS))for(const id of ids){
  if(map.getLayer(id))map.setLayoutProperty(id,'visibility',groups[group]===false?'none':'visible');
 }},[map,loaded,profile,groups,document]);
 useEffect(()=>{if(!map||!loaded)return;for(const id of ALERT_OUTLINE_IDS)if(map.getLayer(id))map.setLayoutProperty(id,'visibility',alertCallout===null?'none':'visible');},[map,loaded,alertCallout]);
 return <div className="export-live-map" data-export-map="true">
  <div ref={container} className="export-map-container" />
  {map&&loaded&&document.geographic.map((snapshot,i)=>(i===0||showSurface)&&<Objects key={i} snapshot={snapshot} map={map} pressureStyle={pressureStyle??document.pressureStyle}/>)}
  {map&&loaded&&document.drawing&&<OnAirDrawing map={map} snapshot={document.drawing}/>}
  {map&&loaded&&(alertCallout===undefined?document.alertCallout:alertCallout)&&<AlertCalloutDisplay map={map} card={(alertCallout===undefined?document.alertCallout:alertCallout)??null} onMove={onAlertMove}/>}
  {showSurface&&document.surfaceCaption&&<div className="export-surface-caption">{document.surfaceCaption}</div>}
 </div>;
}
