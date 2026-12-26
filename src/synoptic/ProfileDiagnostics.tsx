import {useEffect,useRef,useState} from 'react';
import type {Map as WeatherMap} from 'maplibre-gl';
import type {PackSnapshot} from './model';
import {gridRanges} from './providers';
import {DecodeWorker} from './DecodeWorker';
const LEVELS=[1000,925,850,700,500];
type Profile={run:number;valid:number;pressure:number;rows:{level:number;belowGround:boolean;temperature:number|null;humidity:number|null}[]};
export function ProfileDiagnostics({snapshot,map}:{snapshot:PackSnapshot;map:WeatherMap|null}){
 const [open,setOpen]=useState(false),[lat,setLat]=useState(''),[lon,setLon]=useState(''),[status,setStatus]=useState(''),[profile,setProfile]=useState<Profile>();
 const ref=useRef<HTMLDialogElement>(null),abort=useRef<AbortController|null>(null);
 const frame=snapshot.frames[snapshot.index],model=snapshot.settings.forecastModel??'hrrr',frameKey=frame?.key;
 useEffect(()=>{abort.current?.abort();setProfile(undefined);setStatus('');},[frameKey,model]);
 useEffect(()=>()=>abort.current?.abort(),[]);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 const close=()=>{abort.current?.abort();setOpen(false);};
 const center=()=>{const c=map?.getCenter();if(c){setLat(c.lat.toFixed(3));setLon(c.lng.toFixed(3));}};
 const sample=async()=>{
  if(!frame||frame.runTime===undefined)return;const a=Number(lat),b=Number(lon);
  if(!lat.trim()||!lon.trim()||!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a)>85||Math.abs(b)>180){setStatus('Enter valid latitude and longitude.');return;}
  abort.current?.abort();const controller=new AbortController();abort.current=controller;const worker=new DecodeWorker(()=>new Worker(new URL('./grids.worker.ts',import.meta.url),{type:'module'}));setProfile(undefined);setStatus('Fetching the selected model frame…');
  try{
   const key=model==='hrrr'?frame.key.replace('.wrfsfcf','.wrfprsf'):frame.key;
   const wanted=LEVELS.flatMap(level=>[['TMP',level+' mb'],['RH',level+' mb']] as const);
   const [bytes,secondaryBytes]=await Promise.all([gridRanges(key,wanted,controller.signal),gridRanges(frame.key,[['PRES','surface']],controller.signal)]);
   const result=await worker.run<Profile>({bytes,secondaryBytes,profile:{lat:a,lon:b,levels:LEVELS,run:frame.runTime,valid:frame.time}},controller.signal,[bytes,secondaryBytes]);
   if(!controller.signal.aborted){setProfile(result);setStatus('Model profile sampled at '+a.toFixed(3)+', '+b.toFixed(3));}
  }catch(e){if(!controller.signal.aborted)setStatus('Profile unavailable · '+String(e));}finally{worker.destroy();}
 };
 return <><button disabled={!frame||!snapshot.payload} onClick={()=>{center();setOpen(true);}}>Atmospheric profile diagnostics</button>{open&&<dialog ref={ref} className="program-title-dialog" aria-label="Atmospheric profile diagnostics" onCancel={e=>{e.preventDefault();close();}}><div className="program-title-dialog-inner profile-diagnostic"><header><div><h2>Atmospheric profile diagnostics</h2><small>{model.toUpperCase()} · selected forecast frame · operator only</small></div><button onClick={close} aria-label="Close atmospheric profile">×</button></header><div className="profile-diagnostic-body"><p>Sample modeled temperature and relative humidity at standard pressure levels. Below-ground levels are excluded. This is not a sounding observation or a precipitation-to-ground prediction.</p><div className="asset-toolbar"><label>Latitude<input type="number" step=".01" value={lat} onChange={e=>{setLat(e.target.value);setProfile(undefined);abort.current?.abort();}}/></label><label>Longitude<input type="number" step=".01" value={lon} onChange={e=>{setLon(e.target.value);setProfile(undefined);abort.current?.abort();}}/></label><button onClick={()=>{center();setProfile(undefined);abort.current?.abort();}}>Use map center</button><button onClick={()=>void sample()}>Sample profile</button></div><p role="status">{status}</p>{profile&&<><p>Run {new Date(profile.run).toISOString()} · Valid {new Date(profile.valid).toLocaleString()} · Surface pressure {Math.round(profile.pressure)} hPa</p><table><thead><tr><th>Level (hPa)</th><th>Temperature (°F)</th><th>RH (%)</th></tr></thead><tbody>{profile.rows.map(r=><tr key={r.level}><td>{r.level}</td><td>{r.belowGround?'Below ground':r.temperature===null?'Unavailable':r.temperature.toFixed(1)}</td><td>{r.belowGround?'—':r.humidity===null?'Unavailable':r.humidity.toFixed(0)}</td></tr>)}</tbody></table><p>Above-freezing levels: {profile.rows.filter(r=>r.temperature!==null&&r.temperature>32).map(r=>r.level+' hPa').join(', ')||'None sampled'} · Dry levels (RH below 50%): {profile.rows.filter(r=>r.humidity!==null&&r.humidity<50).map(r=>r.level+' hPa').join(', ')||'None sampled'}</p></>}</div></div></dialog>}</>;
}
