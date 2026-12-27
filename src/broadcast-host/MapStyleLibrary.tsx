import {useEffect,useRef,useState} from 'react';
import type {Map as WeatherMap} from 'maplibre-gl';
import {useSceneRecords} from '../broadcast-graphics/sceneDocuments';
import {EditHistory} from '../broadcast-graphics/EditHistory';
import {DEFAULT_MAP_PRESENTATION,MAP_PRESENTATION_PRESETS,normalizeMapPresentation,applyMapPresentation,type MapPresentation} from '../map/mapPresentation';

export function useMapStyleLibrary(map:WeatherMap|null){
 const [records,setRecords,history]=useSceneRecords<MapPresentation>('map-presentation',()=>({}));
 const raw=records.program,profile=normalizeMapPresentation(raw);
 const signature=JSON.stringify(profile);
 useEffect(()=>{
  if(!map)return;let frame=0;const active=JSON.parse(signature) as MapPresentation;
  const apply=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>applyMapPresentation(map,active));};
  apply();map.on('styledata',apply);
  return()=>{cancelAnimationFrame(frame);map.off('styledata',apply);};
 },[map,signature]);
 return {profile,change:(next:MapPresentation)=>setRecords(old=>({...old,program:normalizeMapPresentation(next)})),history:(action:Parameters<typeof history>[1])=>history('program',action,DEFAULT_MAP_PRESENTATION)};
}
export function MapStyleLibraryButton({model}:{model:ReturnType<typeof useMapStyleLibrary>}){
 const [open,setOpen]=useState(false),[tab,setTab]=useState<'cities'|'roads'|'borders'>('cities'),ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 const {profile,change}=model;
 const slider=(key:'cities'|'temperature'|'roads'|'roadText'|'shields'|'counties'|'states'|'density'|'halo',label:string)=><label key={key}>{label}<span className="program-title-slider"><input type="range" aria-label={label} min={key==='density'?.4:.5} max={key==='density'?1.5:3} step=".05" value={profile[key]} onChange={e=>change({...profile,[key]:Number(e.target.value)})}/><output>{Math.round(profile[key]*100)}%</output></span></label>;
 return <><button className="program-title-launch" onClick={()=>setOpen(true)} aria-haspopup="dialog">MAP STYLES</button>{open&&<dialog ref={ref} className="program-title-dialog" aria-label="Map style library" onCancel={e=>{e.preventDefault();setOpen(false);}}><div className="program-title-dialog-inner"><header><div><h2>Map style library</h2><small>Shared across every map scene · 1920 × 1080 program</small></div><button aria-label="Close map style library" onClick={()=>setOpen(false)}>×</button></header>
 <div className="program-title-dialog-body"><div className="legend-layout-grid">{MAP_PRESENTATION_PRESETS.map(p=><button key={p.id} aria-pressed={JSON.stringify(profile)===JSON.stringify(p.value)} onClick={()=>change({...p.value})}><strong>{p.name}</strong><small>{p.description}</small></button>)}</div></div>
 <nav>{([['cities','Cities & weather readings'],['roads','Roads & signs'],['borders','County & state boundaries']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
 <div className="program-title-dialog-body program-title-fields">
 {tab==='cities'&&<>{slider('cities','City and place names')}{slider('temperature','Observed and model numbers')}{slider('density','Map label density')}{slider('halo','Text outline')}<label>City label color<input type="color" value={profile.cityColor} onChange={e=>change({...profile,cityColor:e.target.value})}/></label><label><input type="checkbox" checked={profile.caps} onChange={e=>change({...profile,caps:e.target.checked})}/> Uppercase geographic labels</label></>}
 {tab==='roads'&&<>{slider('roads','Road stroke widths')}{slider('roadText','Road names')}{slider('shields','Highway shields and numbers')}{slider('density','Road sign density')}</>}
 {tab==='borders'&&<>{slider('counties','County boundary width')}{slider('states','State boundary width')}<label>County boundary color<input type="color" value={profile.countyColor} onChange={e=>change({...profile,countyColor:e.target.value})}/></label><label><input type="checkbox" checked={profile.countySolid} onChange={e=>change({...profile,countySolid:e.target.checked})}/> Solid county boundaries</label></>}
 <button onClick={()=>change(DEFAULT_MAP_PRESENTATION)}>Restore broadcast defaults</button><EditHistory act={model.history}/>
 </div><footer><small>Changes apply to all maps without reloading weather data.</small><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}</>;
}
