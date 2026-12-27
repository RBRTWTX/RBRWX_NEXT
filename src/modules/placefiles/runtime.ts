import {ProviderQueue,type ProviderResult} from '../core/providers';
import {MAX_ACTIVE,isAssigned,type OverlayData,type OverlaySource,type LayerSnapshot} from './model';
import {placefileProviders,type Query} from './provider';
export type FeedStatus={revision:string;state:'loading'|'ready'|'error';message:string;result?:ProviderResult<OverlayData>;nextAt?:number};
type Job={key:string;source:OverlaySource;controller:AbortController;timer?:ReturnType<typeof setTimeout>;status:FeedStatus};
export type LoadOverlay=(query:Query,signal:AbortSignal)=>Promise<ProviderResult<OverlayData>>;
const revision=(s:OverlaySource)=>JSON.stringify([s.kind,s.format,s.url,s.text,s.assets,s.refreshSeconds,s.sendLocation]);
const loadDefault:LoadOverlay=(query,signal)=>placefileProviders.get(query.source.kind).load({query,signal});
/** Controller is owned by the workstation host. No network access while disabled,
 * no polling of inactive scenes, no stale commits after edits or scene changes. */
export class PlacefileRuntime{
 private jobs=new Map<string,Job>();private queue=new ProviderQueue(2);
 private scene='';private center={lat:0,lon:0};private allowed=false;private sources:OverlaySource[]=[];
 constructor(private publish:(statuses:Record<string,FeedStatus>)=>void,private load:LoadOverlay=loadDefault){}
 configure(sources:OverlaySource[],scene:string,allowed:boolean,center:{lat:number;lon:number}){
  this.sources=sources;this.scene=scene;this.allowed=allowed;this.center=center;
  const next=allowed?sources.filter(s=>isAssigned(s,scene)).slice(0,MAX_ACTIVE):[];
  for(const [id,job] of this.jobs){
   const source=next.find(s=>s.id===id);if(!source||job.key!==this.key(source)){this.stop(job);this.jobs.delete(id);}
  }
  for(const source of next)if(!this.jobs.has(source.id))this.start(source);
  this.emit();
 }
 private key(s:OverlaySource){return JSON.stringify([revision(s),s.sendLocation?Math.round(this.center.lat*2):0,s.sendLocation?Math.round(this.center.lon*2):0]);}
 private stop(job:Job){job.controller.abort();if(job.timer)clearTimeout(job.timer);}
 private emit(){this.publish(Object.fromEntries([...this.jobs].map(([id,j])=>[id,j.status])));}
 private start(source:OverlaySource){
  const job:Job={key:this.key(source),source,controller:new AbortController(),status:{revision:revision(source),state:'loading',message:'Loading overlay…'}};
  this.jobs.set(source.id,job);const signal=job.controller.signal;
  const perform=()=>{
   if(signal.aborted)return;
   // Previous verified revision is retained only during refresh, and expires
   // strictly on time. A failed refresh removes it instead of hiding failure.
   job.status={revision:revision(source),state:'loading',message:'Refreshing overlay…',result:job.status.result};this.emit();
   const query={source:job.source,center:{...this.center}};
   void this.queue.run(signal,()=>this.load(query,signal)).then(result=>{
    if(signal.aborted||this.jobs.get(source.id)!==job)return;
    job.status={revision:revision(source),state:'ready',message:result.data.parsed.features.features.length+' features',result,nextAt:source.kind==='remote'?Date.now()+result.refreshAfterMs:undefined};this.emit();
    if(source.kind==='remote')job.timer=setTimeout(perform,result.refreshAfterMs);
   }).catch(e=>{
    if(signal.aborted||this.jobs.get(source.id)!==job)return;
    job.status={revision:revision(source),state:'error',message:String(e),nextAt:source.kind==='remote'?Date.now()+60000:undefined};this.emit();
    if(source.kind==='remote')job.timer=setTimeout(perform,60000);
   });
  };
  perform();
 }
 refresh(id:string){const job=this.jobs.get(id),source=this.sources.find(s=>s.id===id);if(!source||!this.allowed||!this.sources.filter(s=>isAssigned(s,this.scene)).slice(0,MAX_ACTIVE).includes(source))return;if(job){this.stop(job);this.jobs.delete(id);}this.start(source);}
 dispose(){for(const job of this.jobs.values())this.stop(job);this.jobs.clear();}
}
export function snapshots(sources:OverlaySource[],statuses:Record<string,FeedStatus>,scene:string,allowed:boolean,now:number,validAt:number):LayerSnapshot[]{
 if(!allowed)return [];
 return sources.filter(s=>isAssigned(s,scene)).slice(0,MAX_ACTIVE).flatMap(s=>{const status=statuses[s.id],r=status?.result;return status?.revision===revision(s)&&r&&now<r.expiresAt?[{id:s.id,name:s.name,opacity:s.opacity,data:r.data,receivedAt:r.receivedAt,validAt}]:[];});
}
