import {useState} from 'react';
import type {Map as WeatherMap} from 'maplibre-gl';
import {useSceneRecords} from '../broadcast-graphics/sceneDocuments';
import {useSynoptic} from '../synoptic/Scene';
import {useOnAirTools,OVERLAYS} from '../synoptic/OnAirTools';
import {useRadarOverlay} from './RadarOverlay';
import {useSurfaceOverlay} from './SurfaceOverlay';
import {useForecastGraphics} from './ForecastGraphicsHost';
import {useBroadcast} from '../broadcast';
import {AlertControls} from './AlertCallout';
interface CameraView {id:string;name:string;center:[number,number];zoom:number;bearing:number;pitch:number}
export function savedCamera(map:WeatherMap,name:string):CameraView{
 const c=map.getCenter();return {id:crypto.randomUUID(),name:name.trim().slice(0,48),center:[c.lng,c.lat],zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch()};
}
export function CameraViews(){
 const {map}=useSynoptic(),forecast=useForecastGraphics(),[records,setRecords]=useSceneRecords<CameraView[]>('operator-camera-views',()=>({})),views=records.views??[],[name,setName]=useState(''),[selected,setSelected]=useState(''),[confirm,setConfirm]=useState('');
 const enabled=!!map&&!forecast.active,validName=!!name.trim()&&!views.some(v=>v.name.toLowerCase()===name.trim().toLowerCase());
 return <section className="workstation-panel workstation-camera"><h3>Camera views</h3><div className="workstation-inline"><input aria-label="Camera view name" placeholder="Local, DMA, regional…" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/><button disabled={!enabled||!validName||views.length>=60} onClick={()=>{if(!map)return;const v=savedCamera(map,name);setRecords(old=>({...old,views:[...(old.views??[]),v]}));setName('');setSelected(v.id);}}>Save current view</button></div>
 <div className="workstation-view-grid">{views.map(v=><div className="workstation-view" key={v.id}><button aria-pressed={selected===v.id} disabled={!enabled} onClick={()=>{map?.jumpTo({center:v.center,zoom:v.zoom,bearing:v.bearing,pitch:v.pitch});setSelected(v.id);}}><strong>{v.name}</strong><small>{v.center[1].toFixed(2)}°, {v.center[0].toFixed(2)}° · Z {v.zoom.toFixed(1)} · {Math.round(v.pitch)}° tilt</small></button><button disabled={!enabled} title="Replace with current view" onClick={()=>{if(!map)return;setRecords(old=>({...old,views:(old.views??[]).map(x=>x.id===v.id?{...savedCamera(map,v.name),id:v.id}:x)}));}}>Update</button><button title="Remove camera view" onClick={()=>{if(confirm===v.id){setRecords(old=>({...old,views:(old.views??[]).filter(x=>x.id!==v.id)}));setConfirm('');if(selected===v.id)setSelected('');}else setConfirm(v.id);}}>{confirm===v.id?'Confirm':'Remove'}</button></div>)}</div>
 {!views.length&&<small>Save your current map framing to recall it without changing the weather scene.</small>}
 {!enabled&&<small>Camera controls are available on map scenes.</small>}</section>;
}
export function ActiveLayers(){
 const broadcast=useBroadcast(),synoptic=useSynoptic(),tools=useOnAirTools(),radar=useRadarOverlay(),surface=useSurfaceOverlay(),forecast=useForecastGraphics();
 return <div className="workstation-layer-grid"><section className="workstation-panel"><h3>On-air layers</h3><div className="workstation-layer-row"><span className="workstation-live-dot"/><strong>{broadcast.programScene?.title??'Program'}</strong><small>PROGRAM</small></div>
 {!forecast.active&&<><div className="workstation-layer-row"><span className="workstation-live-dot"/><strong>Reference map</strong><small>BASE</small></div>{synoptic.active&&<small>{synoptic.snapshot.status}</small>}</>}
 {radar.enabled&&<div className="workstation-layer-row"><span className="workstation-live-dot"/><strong>Radar overlay</strong><small>RADAR</small></div>}
 {surface.choice.enabled&&surface.available&&<div className="workstation-layer-row"><span className="workstation-live-dot"/><strong>Current surface</strong><small>SURFACE</small></div>}
 {!forecast.active&&OVERLAYS.map(o=><label key={o.id} className="workstation-layer-row"><input type="checkbox" checked={!!tools.enabled[o.id]} onChange={()=>tools.toggle(o.id)}/><strong>{o.label}</strong><small>{tools.enabled[o.id]?'ON':'OFF'}</small></label>)}
 <small>Existing on-air overlay switches. The underlying program scene is not replaced.</small></section><AlertControls/></div>;
}
