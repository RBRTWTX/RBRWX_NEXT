import {ProviderQueue,abortCheck,type DataProvider} from '../modules/core/providers';
import {queryFrames,insideCapturedGrid,type RadarReading} from '../modules/radar/analysis';
import type {Payload} from './model';
export type Query={productId:string|null;payload:Payload|null;lat:number;lon:number};
const queue=new ProviderQueue(1),MAX=32*1024*1024;
async function bytes(key:string,signal:AbortSignal):Promise<ArrayBuffer>{
 const res=await fetch(key,{signal,credentials:'omit',redirect:'error',cache:'no-store'});
 if(!res.ok||!res.body)throw Error('MRMS HTTP '+res.status);
 if(Number(res.headers.get('content-length'))>MAX)throw Error('MRMS download exceeds limit');
 const reader=res.body.getReader(),parts:Uint8Array[]=[];let size=0;
 try{while(true){abortCheck(signal);const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>MAX)throw Error('MRMS download exceeds limit');parts.push(next.value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.byteLength;}return out.buffer;
}
function decode(buffer:ArrayBuffer,frame:ReturnType<typeof queryFrames>[number],q:Query,signal:AbortSignal){
 return new Promise<RadarReading>((resolve,reject)=>{
  abortCheck(signal);const worker=new Worker(new URL('./radar-query.worker.ts',import.meta.url),{type:'module'});
  const finish=(error:unknown,reading?:RadarReading)=>{worker.terminate();signal.removeEventListener('abort',abort);if(error)reject(error);else resolve(reading!);};
  const abort=()=>finish(new DOMException('Query cancelled','AbortError'));
  signal.addEventListener('abort',abort,{once:true});worker.onerror=()=>finish(Error('Radar worker failed'));worker.onmessage=e=>finish(e.data.error?Error(e.data.error):null,e.data.reading);worker.onmessageerror=()=>finish(Error('Invalid radar worker response'));
  worker.postMessage({bytes:buffer,spec:frame.spec,time:frame.time,lat:q.lat,lon:q.lon},[buffer]);
 });
}
export const radarQueryProvider:DataProvider<Query,RadarReading[]>={id:'mrms-native-grid',load:({query:q,signal})=>queue.run(signal,async()=>{
 if(!Number.isFinite(q.lat)||!Number.isFinite(q.lon)||Math.abs(q.lat)>90||Math.abs(q.lon)>180)throw Error('Enter valid latitude and longitude');
 if(!insideCapturedGrid(q.payload,q.lat,q.lon))throw Error('Point outside the displayed raster; pan the map and wait for its updated frame');
 const frames=queryFrames(q.productId,q.payload),timeout=AbortSignal.any([signal,AbortSignal.timeout(60000)]),data:RadarReading[]=[];
 for(const frame of frames){const buffer=await bytes(frame.key,timeout);data.push(await decode(buffer,frame,q,timeout));}
 abortCheck(timeout);const now=Date.now();if(q.payload!.expires!<=now)throw Error('Displayed MRMS frame expired during query');
 return {data,source:'NOAA MRMS native GRIB2',receivedAt:now,expiresAt:q.payload!.expires!,refreshAfterMs:0,warnings:['Radar-derived estimates; not ground confirmation.']};
})};
