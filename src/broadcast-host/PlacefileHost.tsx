import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useBroadcast} from '../broadcast';
import {useSynoptic} from '../synoptic/Scene';
import {PRODUCTS} from '../synoptic/model';
import {useRadarOverlay} from './RadarOverlay';
import {useCurrentWeather} from '../current-weather/CurrentWeather';
import {useForecastGraphics} from './ForecastGraphicsHost';
import {useQpf} from './QpfHost';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';
import {MAX_BYTES,MAX_SOURCES,newSource,sanitizeRemoteUrl,type OverlaySource,type SourceFormat,type LayerSnapshot} from '../modules/placefiles/model';
import {PlacefileRuntime,snapshots,type FeedStatus} from '../modules/placefiles/runtime';
import {PlacefileMapLayers,PREFIX} from '../modules/placefiles/mapLayers';
import {loadLibrary,persistLibrary} from '../modules/placefiles/storage';
import './placefiles.css';
type Inspection={name:string;detail:string;coordinate:string};
type Model={sources:OverlaySource[];statuses:Record<string,FeedStatus>;scene:string;sceneTitle:string;allowed:boolean;save:(s:OverlaySource[])=>boolean;refresh:(id:string)=>void;message:string;active:LayerSnapshot[];inspect:boolean;setInspect:(v:boolean)=>void;inspection:Inspection|null};
const Context=createContext<Model|null>(null);
export const usePlacefiles=()=>{const v=useContext(Context);if(!v)throw Error('Placefile host missing');return v;};
export function PlacefileHost({children}:{children:ReactNode}){
 const b=useBroadcast(),syn=useSynoptic(),forecast=useForecastGraphics(),qpf=useQpf(),weather=useCurrentWeather(),radar=useRadarOverlay(),map=syn.map,scene=b.programScene?.id??'',sceneTitle=b.programScene?.title??'No scene';
 const family=PRODUCTS.find(p=>p.id===syn.productId)?.family;
 const oldFrame=(snapshot:typeof weather.snapshot)=>!!snapshot.selectedTime&&snapshot.times.length>0&&snapshot.selectedTime<Math.max(...snapshot.times);
 const historical=(weather.product==='radar'||weather.product==='satellite')&&oldFrame(weather.snapshot)||radar.enabled&&oldFrame(radar.snapshot)||syn.active&&syn.snapshot.productId===syn.productId&&syn.snapshot.frames.length>1&&syn.snapshot.index<syn.snapshot.frames.length-1;
 const allowed=!forecast.active&&!qpf.active&&family!=='futurecast'&&family!=='analysis'&&syn.productId!=='future-fronts'&&syn.productId!=='airmass'&&!historical;
 const [initial]=useState(()=>loadLibrary(localStorage)),[sources,setSources]=useState(initial.sources),[message,setMessage]=useState(initial.message),[statuses,setStatuses]=useState<Record<string,FeedStatus>>({}),[active,setActive]=useState<LayerSnapshot[]>([]),[now,setNow]=useState(Date.now),[center,setCenter]=useState({lat:0,lon:0}),[inspect,setInspect]=useState(false),[inspection,setInspection]=useState<Inspection|null>(null);
 const [runtime]=useState(()=>new PlacefileRuntime(setStatuses));const renderer=useRef<PlacefileMapLayers|null>(null);
 const live=allowed&&sources.some(s=>s.enabled&&s.scenes.includes(scene));
 useEffect(()=>{if(!map||!live)return;const update=()=>{const p=map.getCenter();setCenter(old=>Math.round(old.lat*2)===Math.round(p.lat*2)&&Math.round(old.lon*2)===Math.round(p.lng*2)?old:{lat:p.lat,lon:p.lng});};update();map.on('moveend',update);return()=>{map.off('moveend',update);};},[map,live]);
 // Wait for a map before a provider may receive its coordinates.
 useLayoutEffect(()=>{runtime.configure(sources,scene,allowed&&!!map,map?{lat:map.getCenter().lat,lon:map.getCenter().lng}:center);},[runtime,sources,scene,allowed,map,center]);
 useEffect(()=>()=>runtime.dispose(),[runtime]);
 useEffect(()=>{if(!live)return;setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),10000);return()=>clearInterval(timer);},[live]);
 const list=useMemo(()=>snapshots(sources,statuses,scene,allowed,Math.max(now,Date.now()),Math.max(now,Date.now())),[sources,statuses,scene,allowed,now]);
 useLayoutEffect(()=>{if(!map)return;const r=new PlacefileMapLayers(map,setActive,setMessage);renderer.current=r;return()=>{renderer.current=null;r.dispose();setActive([]);};},[map]);
 useLayoutEffect(()=>{renderer.current?.set(list);},[map,list]);
 useEffect(()=>{setInspection(null);if(!allowed)setInspect(false);},[scene,allowed]);
 useEffect(()=>{if(!map||!inspect||!allowed)return;const click=(e:import('maplibre-gl').MapMouseEvent)=>{
  const ids=(map.getStyle()?.layers??[]).filter(l=>l.id.startsWith(PREFIX)).map(l=>l.id);
  if(!ids.length){setInspection(null);return;}const hits=map.queryRenderedFeatures(e.point,{layers:ids});const hit=hits[0];
  if(!hit){setInspection(null);return;}const s=active.find(a=>hit.layer.id.startsWith(PREFIX+a.id+'-'));
  setInspection({name:s?.name??'External overlay',detail:String(hit.properties.detail||hit.properties.label||'Geographic feature'),coordinate:e.lngLat.lat.toFixed(3)+', '+e.lngLat.lng.toFixed(3)});
 };map.on('click',click);return()=>{map.off('click',click);};},[map,inspect,allowed,active]);
 const save=(next:OverlaySource[])=>{try{setSources(persistLibrary(localStorage,next));setMessage('Placefile library saved.');return true;}catch(e){setMessage('Library not saved · '+String(e));return false;}};
 return <Context.Provider value={{sources,statuses,scene,sceneTitle,allowed,save,refresh:id=>runtime.refresh(id),message,active,inspect,setInspect,inspection}}>{children}</Context.Provider>;
}
export function PlacefileCredit(){const {active}=usePlacefiles();return active.length?<div className="placefile-credit">EXTERNAL OVERLAYS · {active.map(s=>s.name).join(' · ').slice(0,180)}</div>:null;}
const SAMPLE='Title: Local demonstration (not weather data)\nColor: 80 210 255\nFont: 1, 22, 1, "Arial"\nText: 29.42, -98.49, 1, "DEMO", "Synthetic test feature — not observed weather"\nColor: 100 210 255 100\nPolygon:\n 29.6, -98.8\n 29.65, -98.2\n 29.2, -98.4\n 29.6, -98.8\nEnd:\n';
function formatOf(name:string):SourceFormat{return /\.geojson$|\.json$/i.test(name)?'geojson':/\.csv$/i.test(name)?'csv':'placefile';}
function download(name:string,text:string){const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function PlacefileManagerButton(){
 const c=usePlacefiles(),[open,setOpen]=useState(false),[selected,setSelected]=useState(''),[draft,setDraft]=useState<OverlaySource|null>(null),[search,setSearch]=useState(''),[notice,setNotice]=useState(''),[assign,setAssign]=useState(''),[confirmDelete,setConfirmDelete]=useState(false),[reading,setReading]=useState(false),dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open)dialog.current.showModal();return()=>{if(dialog.current?.open)dialog.current.close();};},[open]);
 const close=()=>{setOpen(false);setDraft(null);setNotice('');setConfirmDelete(false);};const select=(s:OverlaySource)=>{setSelected(s.id);setDraft(structuredClone(s));setNotice('');setConfirmDelete(false);};
 const create=(kind:OverlaySource['kind'])=>{if(c.sources.length>=MAX_SOURCES){setNotice('Library is full.');return;}select(newSource(kind==='remote'?'Remote overlay':'Local overlay',kind,'placefile',c.scene));};
 const patch=(p:Partial<OverlaySource>)=>setDraft(d=>d?{...d,...p}:null);
 const saved=c.sources.find(s=>s.id===selected);
 const commit=()=>{if(!draft)return;try{
  if(!draft.name.trim())throw Error('Enter an overlay name');if(draft.kind==='remote')sanitizeRemoteUrl(draft.url);else if(!draft.text.trim())throw Error('Import or enter overlay text');
  const next=saved?c.sources.map(s=>s.id===draft.id?draft:s):[...c.sources,draft];if(c.save(next)){setNotice('Saved overlay and scene assignments.');setDraft(structuredClone(draft));}
 }catch(e){setNotice(String(e));}};
 const importFile=async(file:File)=>{if(file.size>MAX_BYTES)throw Error('File exceeds 2 MB');const text=await file.text();const next={...newSource(file.name,'local',formatOf(file.name),c.scene),text};select(next);};
 const upload=async(files:FileList|null)=>{if(!draft||!files)return;const id=draft.id;setReading(true);try{const assets={...draft.assets};for(const file of Array.from(files)){if(!/\.(png|jpe?g)$/i.test(file.name)||file.size>MAX_BYTES)throw Error('Select PNG or JPEG files under 2 MB');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));assets[file.name]=btoa(binary);}if(Object.keys(assets).length>8)throw Error('Maximum eight sheets per overlay');setDraft(d=>d?.id===id?{...d,assets}:d);setNotice('Icon sheets attached. Save the overlay.');}catch(e){setNotice(String(e));}finally{setReading(false);}};
 const reorder=(id:string,delta:number)=>{const next=[...c.sources],i=next.findIndex(s=>s.id===id),j=i+delta;if(j<0||j>=next.length)return;[next[i],next[j]]=[next[j],next[i]];c.save(next);};
 return <>
 <button type="button" onClick={()=>{setOpen(true);setNotice('');}} aria-label="Placefiles">Placefiles {c.active.length?('· '+c.active.length):''}<span>›</span></button>
 {c.inspect&&<div className="placefile-inspection"><button onClick={()=>c.setInspect(false)}>Stop overlay inspection</button><small>{c.inspection?c.inspection.name+' · '+c.inspection.coordinate:'Click an external overlay on the map.'}</small>{c.inspection&&<p>{c.inspection.detail}</p>}</div>}
 {open&&<dialog ref={dialog} className="program-title-dialog placefile-dialog" aria-label="Placefile Manager" onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
 <div className="program-title-dialog-inner"><header><div><h2>Placefile Manager</h2><small>{c.sceneTitle} · external geographic overlays</small></div><button aria-label="Close Placefile Manager" onClick={close}>×</button></header>
 <div className="placefile-toolbar"><button onClick={()=>create('remote')}>Add URL</button><button onClick={()=>create('local')}>New local</button><label className="placefile-import">Import file<input type="file" aria-label="Import local overlay" accept=".txt,.pf,.placefile,.geojson,.json,.csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importFile(f).catch(e=>setNotice(String(e)));}}/></label><button onClick={()=>select({...newSource('Local demonstration','local','placefile',c.scene),text:SAMPLE})}>Load demo</button><button aria-pressed={c.inspect} disabled={!c.allowed} onClick={()=>{c.setInspect(!c.inspect);close();}}>Inspect map</button></div>
 {!c.allowed&&<p className="placefile-note">External live overlays are paused for forecast, analysis, historical radar or non-map graphics to prevent mixing valid times.</p>}
 <div className="placefile-body"><section className="placefile-list"><input aria-label="Search placefiles" placeholder="Search overlays" value={search} onChange={e=>setSearch(e.target.value)}/><small>{c.sources.length} / {MAX_SOURCES} sources · up to 8 active per scene</small>
 {c.sources.filter(s=>s.name.toLowerCase().includes(search.toLowerCase())).map(s=><div key={s.id} className={'placefile-row '+(selected===s.id?'chosen':'')}>
  <label><input aria-label={'Enable '+s.name} type="checkbox" checked={s.enabled} onChange={e=>{const next={...s,enabled:e.target.checked};if(c.save(c.sources.map(x=>x.id===s.id?next:x))&&draft?.id===s.id)patch({enabled:next.enabled});}}/></label>
  <button onClick={()=>select(s)}><strong>{s.name}</strong><small>{c.statuses[s.id]?.state??(s.enabled?'Inactive scene':'Disabled')} · {s.kind}</small></button><button title="Move layer up" onClick={()=>reorder(s.id,-1)}>↑</button><button title="Move layer down" onClick={()=>reorder(s.id,1)}>↓</button>
 </div>)}
 {!c.sources.length&&<p>No overlays saved. Add a public HTTPS feed or import a local file.</p>}</section>
 <section className="placefile-editor">{draft?<><label>Name<input aria-label="Overlay name" value={draft.name} maxLength={120} onChange={e=>patch({name:e.target.value})}/></label>
 <label>Format<select value={draft.format} onChange={e=>patch({format:e.target.value as SourceFormat})}><option value="placefile">GR-compatible placefile</option><option value="geojson">GeoJSON</option><option value="csv">CSV coordinates</option></select></label>
 {draft.kind==='remote'?<><label>Public HTTPS feed URL<input aria-label="Placefile URL" value={draft.url} onChange={e=>patch({url:e.target.value})} placeholder="Public HTTPS address"/></label><label><input type="checkbox" checked={draft.sendLocation} onChange={e=>patch({sendLocation:e.target.checked})}/> Send current map center and placefile compatibility parameters</label><small>Remote resources are limited to public HTTPS and same-origin icon sheets. No credentials or redirects.</small><label>Refresh override (seconds, 0 = provider)<input type="number" min={0} max={3600} value={draft.refreshSeconds} onChange={e=>patch({refreshSeconds:Number(e.target.value)})}/></label></>:<><label>Local source text<textarea aria-label="Placefile source text" rows={9} value={draft.text} onChange={e=>patch({text:e.target.value})} spellCheck={false}/></label><button onClick={()=>download(draft.name.replace(/[^a-z0-9._-]/gi,'_')+'.'+(draft.format==='placefile'?'txt':draft.format),draft.text)}>Download source text</button></>}
 {draft.format==='placefile'&&<><label>Attach local icon sheets (PNG/JPEG)<input type="file" multiple accept=".png,.jpg,.jpeg" disabled={reading} onChange={e=>void upload(e.target.files)}/></label>{Object.keys(draft.assets).map(name=><div key={name} className="placefile-sheet"><span>{name}</span><button onClick={()=>{const a={...draft.assets};delete a[name];patch({assets:a});}}>Remove</button></div>)}</>}
 <label>Opacity · {Math.round(draft.opacity*100)}%<input type="range" min={0} max={1} step={.05} value={draft.opacity} onChange={e=>patch({opacity:Number(e.target.value)})}/></label>
 <h3>Scene assignments</h3><div className="placefile-assignment"><select aria-label="Assign overlay to scene" value={assign} onChange={e=>setAssign(e.target.value)}><option value="">Choose a scene</option>{RBRWX_SCENE_CATALOG.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select><button disabled={!assign||draft.scenes.includes(assign)} onClick={()=>patch({scenes:[...draft.scenes,assign]})}>Assign</button><button disabled={!c.scene||draft.scenes.includes(c.scene)} onClick={()=>patch({scenes:[...draft.scenes,c.scene]})}>Current scene</button></div>
 {draft.scenes.map(id=><div key={id} className="placefile-sheet"><span>{RBRWX_SCENE_CATALOG.find(s=>s.id===id)?.title??id}</span><button onClick={()=>patch({scenes:draft.scenes.filter(s=>s!==id)})}>Remove</button></div>)}
 <label><input type="checkbox" checked={draft.enabled} onChange={e=>patch({enabled:e.target.checked})}/> Enable after saving</label>
 <div className="studio-actions"><button disabled={reading} onClick={commit}>Save overlay</button>{saved&&<><button disabled={!saved.enabled||!c.allowed||!saved.scenes.includes(c.scene)} onClick={()=>c.refresh(saved.id)}>Refresh now</button><button onClick={()=>{if(!confirmDelete){setConfirmDelete(true);return;}if(c.save(c.sources.filter(s=>s.id!==saved.id))){setDraft(null);setSelected('');setConfirmDelete(false);}}}>{confirmDelete?'Confirm delete':'Delete overlay'}</button></>}</div>
 {saved&&c.statuses[saved.id]&&<div className="placefile-health"><h3>Source health</h3><p>{c.statuses[saved.id].message}</p>{c.statuses[saved.id].result&&<><small>Received {new Date(c.statuses[saved.id].result!.receivedAt).toLocaleString()}</small><ul>{c.statuses[saved.id].result!.warnings.slice(0,12).map((w,i)=><li key={i}>{w}</li>)}</ul></>}{c.statuses[saved.id].nextAt&&<small>Next refresh {new Date(c.statuses[saved.id].nextAt!).toLocaleTimeString()}</small>}</div>}
 </>:<p>Select an overlay to edit its source, display, scene assignments and refresh settings.</p>}</section></div>
 <footer><small role="status">{notice||c.message||'External overlays never replace official weather layers.'}</small><button onClick={close}>Done</button></footer></div></dialog>}
 </>;
}
