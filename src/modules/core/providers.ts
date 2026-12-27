/** Additive provider contract; native radar/model adapters can use it without
 * changing existing weather controllers. No global registry, polling or side effects. */
export interface ProviderRequest<Q> { query: Q; signal: AbortSignal }
export interface ProviderResult<T> {
 data: T; source: string; receivedAt: number; expiresAt: number; refreshAfterMs: number;
 warnings: readonly string[];
}
export interface DataProvider<Q,T> {
 readonly id: string;
 load(request: ProviderRequest<Q>): Promise<ProviderResult<T>>;
}
export class ProviderRegistry<Q,T> {
 private providers=new Map<string,DataProvider<Q,T>>();
 register(provider:DataProvider<Q,T>){if(this.providers.has(provider.id))throw Error('Duplicate provider: '+provider.id);this.providers.set(provider.id,provider);return this;}
 get(id:string){const provider=this.providers.get(id);if(!provider)throw Error('Unknown provider: '+id);return provider;}
 ids(){return [...this.providers.keys()];}
}
export const boundedRefresh=(ms:number)=>Number.isFinite(ms)?Math.round(Math.max(15000,Math.min(3600000,ms))):300000;
export function abortCheck(signal:AbortSignal){if(signal.aborted)throw new DOMException('Request cancelled','AbortError');}
/** Per-owner lifecycle. Cancellation suppresses late completions, even from
 * an uninterruptible native transport. The slot remains occupied until it ends. */
export class ProviderQueue {
 private running=0;
 private pending:Array<()=>void>=[];
 constructor(private readonly limit=2){}
 run<T>(signal:AbortSignal,task:()=>Promise<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
   const start=()=>{
    signal.removeEventListener('abort',cancel);
    if(signal.aborted){reject(new DOMException('Request cancelled','AbortError'));this.drain();return;}
    this.running++;
    Promise.resolve().then(()=>{abortCheck(signal);return task();}).then(value=>{abortCheck(signal);resolve(value);}).catch(reject).finally(()=>{this.running--;this.drain();});
   };
   const cancel=()=>{const i=this.pending.indexOf(start);if(i>=0){this.pending.splice(i,1);reject(new DOMException('Request cancelled','AbortError'));}};
   if(signal.aborted){reject(new DOMException('Request cancelled','AbortError'));return;}
   signal.addEventListener('abort',cancel,{once:true});this.pending.push(start);this.drain();
  });
 }
 private drain(){while(this.running<this.limit&&this.pending.length)this.pending.shift()!();}
}
