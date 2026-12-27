import {ProviderRegistry,ProviderQueue,abortCheck,type DataProvider} from '../modules/core/providers';
import {MODELS,modelDescriptor,supportsProduct,validateCatalog,missingIndexFields,type ModelId,type CatalogFrame,type RequiredField} from '../modules/models/catalog';
import {PRODUCTS,type Product} from './model';
import {gridFrames,gridRequiredFields,response} from './providers';
interface ModelQuery {productId:string;includeBoundaries?:boolean}
interface ModelInventory {model:ModelId;product:Product;frames:CatalogFrame[];fields:readonly RequiredField[]}
const queue=new ProviderQueue(1);
export const modelProviderRegistry=new ProviderRegistry<ModelQuery,ModelInventory>();
for(const descriptor of MODELS){
 const provider:DataProvider<ModelQuery,ModelInventory>={id:descriptor.id,load:({query,signal})=>queue.run(signal,async()=>{
  const p=PRODUCTS.find(p=>p.id===query.productId);if(!p||!supportsProduct(descriptor.id,p))throw Error('This provider does not publish the selected product');
  const product={...p,includeBoundaries:query.includeBoundaries&&['PTYPE','COMPOSITE'].includes(p.field??'')},bounded=AbortSignal.any([signal,AbortSignal.timeout(90000)]);
  const frames=validateCatalog(descriptor.id,product,await gridFrames(product,bounded,descriptor.id==='gfs'?'gfs':'hrrr'));
  abortCheck(bounded);const now=Date.now(),expiresAt=descriptor.kind==='forecast'?frames[0].runTime!+descriptor.maxAge:Math.max(...frames.map(f=>f.time))+Math.min(descriptor.maxAge,p.ageMinutes*60000);
  return {data:{model:descriptor.id,product,frames,fields:gridRequiredFields(product)},source:'NOAA '+descriptor.name,receivedAt:now,expiresAt,refreshAfterMs:120000,warnings:['Published object listing; field availability and decoded values are separate checks.']};
 })};
 modelProviderRegistry.register(provider);
}
async function boundedIndex(key:string,signal:AbortSignal){
 const r=await response(key+'.idx',signal);if(!r.body||Number(r.headers.get('content-length'))>2*1024*1024)throw Error('Index missing or too large');const reader=r.body.getReader(),decoder=new TextDecoder();let size=0,text='';
 try{while(true){abortCheck(signal);const n=await reader.read();if(n.done)break;size+=n.value.byteLength;if(size>2*1024*1024)throw Error('GRIB index exceeds 2 MB');text+=decoder.decode(n.value,{stream:true});}return text+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function inspectPublishedFrame(inventory:ModelInventory,frame:CatalogFrame,signal:AbortSignal){
 return queue.run(signal,async()=>{
  const verified=validateCatalog(inventory.model,inventory.product,inventory.frames),f=verified.find(v=>v.key===frame.key&&v.time===frame.time);if(!f)throw Error('Frame not in verified catalog');
  const d=modelDescriptor(inventory.model),bound=AbortSignal.any([signal,AbortSignal.timeout(45000)]),index=await boundedIndex(f.key,bound);
  const missing=missingIndexFields(index,inventory.fields,d.kind==='forecast'?f.forecastHour:undefined).map(x=>x.join(' · '));
  if(inventory.product.id==='rtma-temp-change'){const prior=await boundedIndex(f.secondaryKey!,bound);missing.push(...missingIndexFields(prior,inventory.fields).map(x=>'Previous day: '+x.join(' · ')));}
  abortCheck(bound);return {missing,time:f.time,fields:inventory.fields.length,checkedAt:Date.now()};
 });
}
