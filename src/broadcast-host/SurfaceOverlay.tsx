import {createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useBroadcast} from '../broadcast';
import {useSceneRecords} from '../broadcast-graphics/sceneDocuments';
import {Objects,useSynoptic} from '../synoptic/Scene';
import {surfacePayload} from '../synoptic/providers';
import {defaults,emptyPack,PRODUCTS,type PackSnapshot,type Payload} from '../synoptic/model';
import {useForecastGraphics} from './ForecastGraphicsHost';
import './surfaceOverlay.css';

type Choice={enabled:boolean;fronts:boolean;pressure:boolean;other:boolean;source:string};
const initial:Choice={enabled:false,fronts:true,pressure:true,other:true,source:'automatic'};
const surfaceKinds=new Set(['cold','warm','stationary','occluded','trough','dryline','H','L']);
const pressureKinds=new Set(['H','L']),frontKinds=new Set(['cold','warm','stationary','occluded']);
const Context=createContext<{available:boolean;primary:boolean;choice:Choice;edit:(patch:Partial<Choice>)=>void;sources:{id:string;name:string}[];snapshot:PackSnapshot;status:string;refresh:()=>void}|null>(null);
export function useSurfaceOverlay(){const c=useContext(Context);if(!c)throw Error('Surface overlay host missing');return c;}

/** Independently persisted, opt-in per lineup item; never replaces the scene's
 * primary weather product or drives its timeline, map camera or title. */
export function SurfaceOverlayHost({children}:{children:ReactNode}){
 const b=useBroadcast(),syn=useSynoptic(),forecast=useForecastGraphics();
 const scene=syn.sceneId,primary=PRODUCTS.some(p=>p.id===syn.productId&&p.kind==='surface');
 const available=!forecast.active&&!primary&&!!b.programScene;
 const [records,save]=useSceneRecords<Choice>('current-surface-overlay',()=>({}));
 const choice={...initial,...records[scene]};
 const [last,setLast]=useSceneRecords<{id:string}>('current-surface-source',()=>({}));
 const lastSource=last.current?.id;
 // Automatically track the most recently visited current analysis document,
 // but never copy forecast/manual future products into a current overlay.
 useEffect(()=>{if(primary&&syn.sceneSettings.objects.some(o=>surfaceKinds.has(o.kind)))setLast(old=>({...old,current:{id:scene}}));},[primary,scene,syn.sceneSettings.objects,setLast]);
 const sources=Object.entries(syn.surfaceSources).filter(([id,s])=>id.startsWith('synoptic-surface-')&&(s.manualSurface||s.objects?.some(o=>surfaceKinds.has(o.kind)))).map(([id])=>({id,name:PRODUCTS.find(p=>id.startsWith('synoptic-'+p.id+':'))?.title??'Surface analysis'}));
 const sourceId=choice.source==='automatic'?lastSource:choice.source==='official'?undefined:choice.source;
 const manual=sourceId&&sources.some(s=>s.id===sourceId)?syn.surfaceSources[sourceId]:undefined;
 const [payload,setPayload]=useState<Payload|null>(null),[status,setStatus]=useState('Off'),[revision,refresh]=useState(0),[clock,tick]=useState(Date.now());
 const needOfficial=available&&choice.enabled&&!manual?.manualSurface;
 useEffect(()=>{if(!needOfficial)return;let active=true;let abort:AbortController|null=null;
  const load=async()=>{abort?.abort();const request=new AbortController();abort=request;setStatus('Loading current WPC analysis…');try{const data=await surfacePayload(request.signal);if(active&&!request.signal.aborted){setPayload(data);setStatus('WPC analysis loaded');}}catch(e){if(active&&!request.signal.aborted)setStatus('WPC analysis unavailable · '+String(e));}};
  void load();const timer=setInterval(()=>void load(),120000),expiry=setInterval(()=>tick(Date.now()),30000);
  return()=>{active=false;abort?.abort();clearInterval(timer);clearInterval(expiry);};
 },[needOfficial,revision]);
 const fresh=payload&&(!payload.expires||payload.expires>clock)&&(!payload.expires||payload.expires>Date.now())?payload:null;
 const visible=available&&choice.enabled;
 const objects=useMemo(()=>visible?[...(manual?.manualSurface?[]:fresh?.objects??[]),...(manual?.objects??[])].filter(o=>surfaceKinds.has(o.kind)&&(pressureKinds.has(o.kind)?choice.pressure:frontKinds.has(o.kind)?choice.fronts:choice.other)):[],[visible,manual,fresh,choice.pressure,choice.fronts,choice.other]);
 const snapshot=useMemo<PackSnapshot>(()=>({...emptyPack(),productId:'surface-national',settings:{...defaults(),objects,manualSurface:true},payload:null}),[objects]);
 const detail=!visible?'Off':manual?.manualSurface?'Operator-edited surface analysis · manual placement':fresh?'WPC valid '+new Date(fresh.time??0).toLocaleString()+(manual?.objects.length?' · operator objects included':'')+(status.includes('unavailable')?' · refresh failed; last valid analysis retained':''):status+(manual?.objects.length?' · operator objects only':'');
 return <Context.Provider value={{available,primary,choice,edit:patch=>save(old=>({...old,[scene]:{...choice,...patch}})),sources,snapshot,status:detail,refresh:()=>refresh(n=>n+1)}}>{children}</Context.Provider>;
}
export function SurfaceOverlayLayer(){const c=useSurfaceOverlay(),{map}=useSynoptic();return c.available&&c.choice.enabled?<div className="surface-overlay-layer" data-surface-overlay="true"><Objects snapshot={c.snapshot} map={map}/>{!!c.snapshot.settings.objects.length&&<div className="surface-overlay-caption">{c.status}</div>}</div>:null;}
export function SurfaceOverlayButton(){
 const c=useSurfaceOverlay(),[open,setOpen]=useState(false),ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 useEffect(()=>{if(!c.available)setOpen(false);},[c.available]);
 if(!c.available)return null;
 return <><button className="program-title-launch" type="button" aria-haspopup="dialog" aria-pressed={c.choice.enabled} onClick={()=>setOpen(true)}>SURFACE {c.choice.enabled?'ON':'OFF'}</button>{open&&<dialog ref={ref} className="program-title-dialog" aria-label="Current surface overlay" onCancel={e=>{e.preventDefault();setOpen(false);}}><div className="program-title-dialog-inner"><header><div><h2>Current surface overlay</h2><small>Independent layer · current map scene only</small></div><button aria-label="Close surface overlay" onClick={()=>setOpen(false)}>×</button></header><div className="program-title-dialog-body program-title-fields"><label><input type="checkbox" checked={c.choice.enabled} onChange={e=>c.edit({enabled:e.target.checked})}/> Show current surface analysis</label><label>Surface source<select aria-label="Surface source" value={c.choice.source} onChange={e=>c.edit({source:e.target.value})}><option value="automatic">Latest WPC + most recent edited current surface scene</option><option value="official">Official WPC analysis only</option>{c.sources.map(s=><option key={s.id} value={s.id}>{s.name} · operator edits</option>)}</select></label>{(['fronts','pressure','other'] as const).map(k=><label key={k}><input type="checkbox" checked={c.choice[k]} onChange={e=>c.edit({[k]:e.target.checked})}/>{({fronts:'Cold, warm, stationary and occluded fronts',pressure:'High and low pressure centers',other:'Troughs and drylines'})[k]}</label>)}<button onClick={c.refresh} disabled={!c.choice.enabled}>Refresh current WPC analysis</button><p role="status">{c.status}</p><small>Forecast fields retain their own valid time. This overlay is current analysis, not forecast front positions.</small></div><footer><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}</>;
}
