import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {assetCacheMetrics} from '../broadcast-graphics/assetCache';
import {flushScenePersistence,suspendScenePersistenceForReload,useScenePersistenceStatus} from '../broadcast-graphics/sceneDocuments';
import {collectConfiguration,parseConfiguration,replaceConfiguration,resetSceneEditValues,normalizeOperatorLayout,DEFAULT_LAYOUT,LAYOUT_KEY,clampNumber,type Configuration,type OperatorLayout} from './operatorSettings';
import {clearDiagnosticEvents,diagnosticEvents,recordOperatorIssue} from './operatorDiagnostics';
import './workspaceSettings.css';

export function useOperatorLayout(){
 const [layout,setLayout]=useState<OperatorLayout>(()=>{try{return normalizeOperatorLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY)??'null'));}catch{return DEFAULT_LAYOUT;}});
 const [status,setStatus]=useState('');
 const update=(patch:Partial<OperatorLayout>)=>{
  const next=normalizeOperatorLayout({...layout,...patch});setLayout(next);
  try{localStorage.setItem(LAYOUT_KEY,JSON.stringify(next));setStatus('');}
  catch(e){setStatus('Layout changes not saved.');recordOperatorIssue('Operator layout',e);}
 };
 return {layout,update,status};
}

/** The pointer gesture writes only a CSS variable during drag; commit one
 * preference at release. Map/canvas logical dimensions do not change. */
export function DockDivider({side,value,change}:{side:'left'|'right'|'bottom';value:number;change:(value:number)=>void}){
 const gesture=useRef<{start:number;value:number;current:number;node:HTMLElement;extent:number}|null>(null);
 const min=side==='left'?148:side==='right'?210:23,max=side==='left'?420:side==='right'?460:48;
 const variable=side==='bottom'?'--dock-height':side==='left'?'--left-width':'--right-width';
 const apply=(v:number)=>clampNumber(v,min,max,value);
 const pointer=(e:PointerEvent<HTMLDivElement>)=>{if(e.button!==0)return;const node=e.currentTarget.closest<HTMLElement>('.rbrwx-broadcast-workspace');if(!node)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);gesture.current={start:side==='bottom'?e.clientY:e.clientX,value,current:value,node,extent:Math.max(1,node.clientHeight)};};
 const move=(e:PointerEvent<HTMLDivElement>)=>{const g=gesture.current;if(!g)return;const delta=side==='bottom'?(g.start-e.clientY)/g.extent*100:(e.clientX-g.start)*(side==='left'?1:-1);g.current=apply(g.value+delta);g.node.style.setProperty(variable,g.current+(side==='bottom'?'%':'px'));};
 const finish=(cancel=false)=>{const g=gesture.current;if(!g)return;gesture.current=null;if(cancel){g.node.style.setProperty(variable,g.value+(side==='bottom'?'%':'px'));return;}change(g.current);};
 const key=(e:KeyboardEvent<HTMLDivElement>)=>{const step=side==='bottom'?2:16;let next=value;if(e.key==='Home')next=min;else if(e.key==='End')next=max;else if(side==='bottom'&&['ArrowUp','ArrowDown'].includes(e.key))next=value+(e.key==='ArrowUp'?step:-step);else if(side!=='bottom'&&['ArrowLeft','ArrowRight'].includes(e.key))next=value+(e.key==='ArrowRight'?step:-step)*(side==='left'?1:-1);else return;e.preventDefault();change(apply(next));};
 return <div className={'workspace-divider workspace-divider--'+side} role="separator" tabIndex={0} aria-label={side==='bottom'?'Resize lower information panel':side==='left'?'Resize live lineup':'Resize control center'} aria-orientation={side==='bottom'?'horizontal':'vertical'} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} onPointerDown={pointer} onPointerMove={move} onPointerUp={()=>finish()} onPointerCancel={()=>finish(true)} onLostPointerCapture={()=>finish(true)} onKeyDown={key}/>;
}
function downloadJson(name:string,value:unknown){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
}
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
function getSnapshot(){
 if(!flushScenePersistence())throw Error('Current editor changes are not persisted. Retry saving them before making a backup or restoring settings.');
 return collectConfiguration(localStorage);
}
export function ConfigurationControls({resetOnly=false}:{resetOnly?:boolean}){
 const [status,setStatus]=useState(''),[restore,setRestore]=useState<Configuration|null>(null),[reset,setReset]=useState(false),file=useRef<HTMLInputElement>(null);
 const backup=()=>{try{downloadJson('RBRWX-config-'+stamp()+'.json',getSnapshot());setStatus('Configuration download requested. Imported artwork files must be backed up separately.');}catch(e){setStatus(String(e));recordOperatorIssue('Configuration backup',e);}};
 const readFile=async(blob:File|undefined)=>{if(!blob)return;setRestore(null);setReset(false);try{if(blob.size>16*1024*1024)throw Error('Configuration is too large');const config=parseConfiguration(await blob.text());setRestore(config);setStatus('Configuration checked. Confirm replacement below.');}catch(e){setStatus('Cannot import: '+String(e));recordOperatorIssue('Configuration import',e);}finally{if(file.current)file.current.value='';}};
 const apply=()=>{try{const current=getSnapshot();const values=reset?resetSceneEditValues(current):restore?.values;if(!values)return;
  // Request a rollback file before changing any local data.
  downloadJson('RBRWX-before-change-'+stamp()+'.json',current);
  replaceConfiguration(localStorage,values);suspendScenePersistenceForReload();window.location.reload();
 }catch(e){setStatus(String(e));recordOperatorIssue('Configuration replacement',e);}};
 return <section className="workspace-config-controls"><h3>{resetOnly?'Scene edit recovery':'Configuration backup & restore'}</h3>{!resetOnly&&<><p>Save local preferences, scene documents, title and legend libraries, asset assignments and export presets. Artwork files and live weather data are not included.</p><div className="workspace-actions"><button onClick={backup}>Download configuration</button><button onClick={()=>file.current?.click()}>Import configuration</button><input ref={file} type="file" hidden accept=".json,application/json" onChange={e=>void readFile(e.target.files?.[0])}/></div></>}<button onClick={()=>{setReset(true);setRestore(null);setStatus('');}}>Reset scene edits</button>
 {(restore||reset)&&<div className="workspace-confirm"><strong>{reset?'Reset edited scenes?':'Replace saved configuration?'}</strong><p>{reset?'Restores scene-specific titles, drawings and graphic edits. Reusable assets, title/legend libraries, saved presentation designs and layout preferences remain.':'Replaces allowlisted local settings with the selected backup. Missing preference keys return to default. Imported artwork files are not modified.'}</p><small>A before-change backup download will be requested; the application reloads after a successful change.</small>{restore&&<p>Backup created {new Date(restore.created).toLocaleString()} · {Object.keys(restore.values).length} stored sections</p>}<div className="workspace-actions"><button onClick={apply}>{reset?'Reset now':'Restore and reload'}</button><button onClick={()=>{setReset(false);setRestore(null);setStatus('');}}>Cancel</button></div></div>}
 {status&&<p role="status">{status}</p>}</section>;
}
type Metrics={fps:number|null;frameMs:number|null;longTasks:number|null;memory:number|null;storage:number|null;assets:ReturnType<typeof assetCacheMetrics>};
function useMetrics(active:boolean){
 const [metrics,setMetrics]=useState<Metrics>({fps:null,frameMs:null,longTasks:null,memory:null,storage:null,assets:assetCacheMetrics()});
 useEffect(()=>{if(!active)return;let frames=0,elapsed=0,previous=0,raf=0,longTasks:number|null=null,observer:PerformanceObserver|undefined;
  const frame=(time:number)=>{if(previous&&time-previous<1000){frames++;elapsed+=time-previous;}previous=time;raf=requestAnimationFrame(frame);};raf=requestAnimationFrame(frame);
  try{if(PerformanceObserver.supportedEntryTypes.includes('longtask')){longTasks=0;observer=new PerformanceObserver(list=>{longTasks!+=list.getEntries().length;});observer.observe({entryTypes:['longtask']});}}catch{longTasks=null;}
  const sample=()=>{let storage:number|null=null;try{storage=Object.keys(localStorage).filter(k=>k.startsWith('rbrwx')).reduce((n,k)=>n+(k.length+(localStorage.getItem(k)?.length??0))*2,0);}catch{}
   const p=performance as Performance&{memory?:{usedJSHeapSize:number}};const frameMs=frames?elapsed/frames:null;
   setMetrics({fps:frameMs?Math.round(1000/frameMs):null,frameMs:frameMs?Math.round(frameMs*10)/10:null,longTasks,memory:p.memory?.usedJSHeapSize??null,storage,assets:assetCacheMetrics()});frames=0;elapsed=0;longTasks=longTasks===null?null:0;
  };sample();const timer=setInterval(sample,1500);return()=>{clearInterval(timer);cancelAnimationFrame(raf);observer?.disconnect();};
 },[active]);return metrics;
}
export function WorkspaceSettingsButton({layout,update,status,health,healthMessage,dataStatus,scene}:{layout:OperatorLayout;update:(p:Partial<OperatorLayout>)=>void;status:string;health:string;healthMessage:string;dataStatus:string;scene:string}){
 const [open,setOpen]=useState(false),[tab,setTab]=useState<'layout'|'config'|'diagnostics'>('layout'),ref=useRef<HTMLDialogElement>(null);
 const [,refreshLog]=useState(0);
 const metrics=useMetrics(open&&tab==='diagnostics'),scenePersistence=useScenePersistenceStatus(),issues=diagnosticEvents();
 useEffect(()=>{const d=ref.current;if(open&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[open]);
 const mb=(n:number|null)=>n===null?'Unavailable':(n/1048576).toFixed(1)+' MiB';
 return <><button className="program-title-launch workspace-settings-launch" onClick={()=>setOpen(true)} aria-haspopup="dialog">WORKSPACE</button>{open&&<dialog ref={ref} className="program-title-dialog workspace-settings-dialog" aria-label="Workspace settings" onCancel={e=>{e.preventDefault();setOpen(false);}}><div className="program-title-dialog-inner"><header><div><h2>Workspace settings</h2><small>Operator interface, configuration and diagnostics</small></div><button onClick={()=>setOpen(false)} aria-label="Close workspace settings">×</button></header><nav>{([['layout','Layout'],['config','Configuration'],['diagnostics','Diagnostics']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav><div className="program-title-dialog-body workspace-settings-body">
 {tab==='layout'&&<><h3>Workspace panels</h3><label><input type="checkbox" checked={layout.leftVisible} onChange={e=>update({leftVisible:e.target.checked})}/>Show live lineup</label><label><input type="checkbox" checked={layout.rightVisible} onChange={e=>update({rightVisible:e.target.checked})}/>Show control center</label><label>Lineup width <output>{layout.left}px</output><input aria-label="Lineup width" type="range" min={148} max={420} value={layout.left} onChange={e=>update({left:Number(e.target.value)})}/></label><label>Control center width <output>{layout.right}px</output><input aria-label="Control center width" type="range" min={210} max={460} value={layout.right} onChange={e=>update({right:Number(e.target.value)})}/></label><label>Control density<select value={layout.density} onChange={e=>update({density:e.target.value as OperatorLayout['density']})}><option value="standard">Standard</option><option value="compact">Compact</option></select></label><small>Drag panel dividers or use arrow keys. These settings do not resize the 1920 × 1080 program canvas.</small><button onClick={()=>update(DEFAULT_LAYOUT)}>Restore layout defaults</button>{status&&<p role="status">{status}</p>}</>}
 {tab==='config'&&<ConfigurationControls/>}
 {tab==='diagnostics'&&<><h3>Application status</h3><dl className="workspace-metrics"><dt>Program scene</dt><dd>{scene}</dd><dt>Map health</dt><dd>{health} · {healthMessage}</dd><dt>Data status</dt><dd>{dataStatus}</dd><dt>Editor storage</dt><dd>{scenePersistence}</dd><dt>UI animation frame rate</dt><dd>{metrics.fps===null?'Sampling…':metrics.fps+' fps'}</dd><dt>Average UI frame interval</dt><dd>{metrics.frameMs===null?'Sampling…':metrics.frameMs+' ms'}</dd><dt>Long tasks / sample</dt><dd>{metrics.longTasks??'Unavailable'}</dd><dt>JS heap (browser estimate)</dt><dd>{mb(metrics.memory)}</dd><dt>App storage (estimated)</dt><dd>{mb(metrics.storage)}</dd><dt>Asset cache</dt><dd>{metrics.assets.entries} entries · {mb(metrics.assets.estimatedStringBytes)} · {metrics.assets.inFlight} loading</dd></dl><small>UI measurements are sampled only while this tab is open. OS CPU, GPU utilization and native process memory are not available through this renderer.</small><h3>Recent application errors</h3><div className="workspace-actions"><button onClick={()=>downloadJson('RBRWX-diagnostics-'+stamp()+'.json',{scene,health,healthMessage,dataStatus,metrics,issues:diagnosticEvents()})}>Export diagnostic report</button><button onClick={()=>{clearDiagnosticEvents();refreshLog(n=>n+1);}}>Clear error log</button></div><div className="workspace-error-log">{issues.length?issues.map((e,i)=><div key={i}><strong>{e.source} · {e.count}×</strong><small>{new Date(e.at).toLocaleTimeString()} · {e.message}</small></div>):<p>No captured application errors.</p>}</div></>}
 </div><footer><small>Operator controls only · never included in output</small><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}</>;
}
