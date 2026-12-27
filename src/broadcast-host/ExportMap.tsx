import {frozenPlacefiles,stripPlacefileStyle,PlacefileMapLayers} from '../modules/placefiles/mapLayers';
import type {LayerSnapshot} from '../modules/placefiles/model';
import {freezeRasters,ExportRasterSession,type FrozenRaster} from './exportRaster';
import {covers,geographicBounds} from '../current-weather/public-imagery-raster';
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
const ensureWeather=new WeakMap<WeatherMap,()=>Promise<void>>();

export interface ExportMapDocument{
 style:StyleSpecification;center:[number,number];zoom:number;bearing:number;pitch:number;bounds:[[number,number],[number,number]];profile:MapPresentation;
 placefiles?:LayerSnapshot[];rasters?:FrozenRaster[];geographic:PackSnapshot[];drawing?:ToolsSnapshot;surfaceCaption?:string;pressureStyle?:PressureStyle;alertCallout?:AlertCard;
}
export function freezeMapDocument(map:WeatherMap,profile:MapPresentation,geographic:PackSnapshot[],drawing?:ToolsSnapshot,surfaceCaption?:string,pressureStyle?:PressureStyle,alertCallout?:AlertCard):ExportMapDocument{
 const style=stripPlacefileStyle(structuredClone(map.getStyle()));const c=map.getCenter(),b=map.getBounds();
 return {style,placefiles:frozenPlacefiles(map),rasters:freezeRasters(map,style),center:[c.lng,c.lat],zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),bounds:[[b.getWest(),b.getSouth()],[b.getEast(),b.getNorth()]],profile:structuredClone(profile),geographic:structuredClone(geographic),drawing:structuredClone(drawing),surfaceCaption,pressureStyle:structuredClone(pressureStyle),alertCallout:structuredClone(alertCallout)};
}
export function fitExportMap(map:WeatherMap,document:ExportMapDocument){
 map.fitBounds(document.bounds,{padding:0,duration:0,maxZoom:18});
}
/** A coverage-only fit preserves the captured center, then zooms inside the
 * common raster footprint instead of enlarging the viewport across its edges. */
export function fitCapturedWeather(map:WeatherMap,document:ExportMapDocument){
 map.jumpTo({center:document.center,zoom:document.zoom,bearing:document.bearing,pitch:document.pitch});
 const layers=document.rasters??[];
 for(let i=0;i<28&&layers.some(r=>!covers(r.bounds,geographicBounds(map)))&&map.getZoom()<18;i++)map.jumpTo({zoom:Math.min(18,map.getZoom()+.3)});
}
export async function exportMapImage(map:WeatherMap):Promise<string>{
 await ensureWeather.get(map)?.();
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
  let placefileError='';const placefiles=document.placefiles?.length?new PlacefileMapLayers(m,()=>{},message=>{placefileError=message;callbacks.current.onStatus(message);}):undefined;
  let countyAbort:AbortController|undefined,lastCountyKey='',countyWarning='';
  const weather=new ExportRasterSession(document.rasters??[]);
  let weatherTimer:ReturnType<typeof setTimeout>|undefined,weatherPending:Promise<void>|undefined,weatherKey='',weatherError='',weatherLoading=false,disposed=false,readyForWeather=false,weatherSerial=0;
  const status=()=>callbacks.current.onStatus(weatherLoading?'Preparing captured weather for this framing…':weatherError||placefileError||countyWarning||'Export geography ready');
  const ensure=async()=>{
   if(disposed)throw Error('Export closed');
   if(placefileError)throw Error(placefileError);
   if(weatherTimer){clearTimeout(weatherTimer);weatherTimer=undefined;}
   if(m.isMoving())m.stop();
   const key=geographicBounds(m).join(':');
   if(weatherKey===key&&weatherPending)return weatherPending;
   const serial=++weatherSerial;weatherKey=key;weatherLoading=true;weatherError='';status();
   const task=weather.refresh(m).then(ok=>{if(!ok)throw Error('Export framing changed; retry');}).catch(error=>{if(serial===weatherSerial&&!disposed){weatherError='Weather coverage unavailable · '+(error instanceof Error?error.message:String(error));}throw error;}).finally(()=>{if(serial===weatherSerial&&!disposed){weatherPending=undefined;weatherLoading=false;status();}});
   weatherPending=task;return task;
  };
  const scheduleWeather=()=>{if(!readyForWeather||disposed)return;if(weatherTimer)clearTimeout(weatherTimer);weatherLoading=true;status();weatherTimer=setTimeout(()=>{weatherTimer=undefined;void ensure().catch(()=>{});},220);};
  ensureWeather.set(m,ensure);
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
    try{put(await overview);}catch(e){overview=undefined;throw e;}
    if(zoom>=6&&!controller.signal.aborted)put(await fetchCensusCounties(bounds,zoom,controller.signal));
   }catch(e){if(!controller.signal.aborted){countyWarning='Detailed counties unavailable · using captured/overview boundaries';callbacks.current.onStatus(countyWarning);lastCountyKey='';}}};
   pendingCounty.set(m,load());
  };
  const ready=()=>{placefiles?.set(document.placefiles??[]);readyForWeather=true;setLoaded(true);setMap(m);callbacks.current.onMap(m);fitExportMap(m,document);if(document.rasters?.some(r=>!r.recipe))fitCapturedWeather(m,document);refreshCounties();scheduleWeather();};
  const loading=()=>callbacks.current.onStatus('Loading export geography…');
  const idle=()=>status();
  m.on('load',ready);m.on('movestart',loading);m.on('moveend',refreshCounties);m.on('moveend',scheduleWeather);m.on('resize',scheduleWeather);m.on('idle',idle);m.on('error',e=>callbacks.current.onStatus('Export map source: '+String(e.error?.message??e.error)));
  return()=>{disposed=true;countyAbort?.abort();if(weatherTimer)clearTimeout(weatherTimer);weather.dispose();placefiles?.dispose();ensureWeather.delete(m);callbacks.current.onMap(null);instance.current=null;m.remove();};
 },[document]);
 useLayoutEffect(()=>{const m=instance.current;if(!m)return;m.resize();if(loaded&&document.rasters?.some(r=>!r.recipe&&!covers(r.bounds,geographicBounds(m))))fitCapturedWeather(m,document);},[frame.width,frame.height]);
 useEffect(()=>{if(loaded&&map){fitExportMap(map,document);if(document.rasters?.some(r=>!r.recipe))fitCapturedWeather(map,document);}},[resetKey,loaded,map,document]);
 useEffect(()=>{if(!map||!loaded)return;applyMapPresentation(map,profile);for(const [group,ids] of Object.entries(BROADCAST_LAYER_GROUPS))for(const id of ids){
  if(map.getLayer(id))map.setLayoutProperty(id,'visibility',groups[group]===false?'none':'visible');
 }},[map,loaded,profile,groups,document]);
 useEffect(()=>{if(!map||!loaded)return;for(const id of ALERT_OUTLINE_IDS)if(map.getLayer(id))map.setLayoutProperty(id,'visibility',alertCallout===null?'none':'visible');},[map,loaded,alertCallout]);
 return <div className="export-live-map" data-export-map="true">
  <div ref={container} className="export-map-container" />
  {map&&loaded&&document.geographic.map((snapshot,i)=>(i===0||showSurface)&&<Objects key={i} snapshot={snapshot} map={map} pressureStyle={pressureStyle??document.pressureStyle}/>)}
  {map&&loaded&&document.drawing&&<OnAirDrawing map={map} snapshot={document.drawing}/>}
  {map&&loaded&&(alertCallout===undefined?document.alertCallout:alertCallout)&&<AlertCalloutDisplay map={map} card={(alertCallout===undefined?document.alertCallout:alertCallout)??null} onMove={onAlertMove}/>}
  {!!document.placefiles?.length&&<div className="placefile-credit">EXTERNAL OVERLAYS · {document.placefiles.map(s=>s.name).join(' · ').slice(0,180)}</div>}
  {showSurface&&document.surfaceCaption&&<div className="export-surface-caption">{document.surfaceCaption}</div>}
 </div>;
}
