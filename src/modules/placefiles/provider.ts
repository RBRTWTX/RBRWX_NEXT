import {invoke} from '@tauri-apps/api/core';
import {abortCheck,boundedRefresh,ProviderRegistry,type DataProvider} from '../core/providers';
import {MAX_BYTES,MAX_IMAGE_PIXELS,MAX_SPRITES,iconUrl,requestUrl,type OverlayData,type OverlaySource,type ParsedOverlay,type Sprite} from './model';
export type Query={source:OverlaySource;center:{lat:number;lon:number}};
function decodeBase64(value:string):Uint8Array{if(value.length>Math.ceil(MAX_BYTES/3)*4+4)throw Error('Overlay exceeds 2 MB limit');return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
async function getBytes(url:string,signal:AbortSignal){abortCheck(signal);if(!('__TAURI_INTERNALS__' in window))throw Error('Remote feeds require the Windows desktop app. Import a local file to test in browser.');const encoded=await invoke<string>('fetch_placefile',{url});abortCheck(signal);return decodeBase64(encoded);}
function parse(format:OverlaySource['format'],text:string,signal:AbortSignal):Promise<ParsedOverlay>{
 abortCheck(signal);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./parser.worker.ts',import.meta.url),{type:'module'});
  const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();};
  const abort=()=>{finish();reject(new DOMException('Request cancelled','AbortError'));};
  const timer=setTimeout(()=>{finish();reject(Error('Placefile parser timed out'));},15000);
  signal.addEventListener('abort',abort,{once:true});
  worker.onmessage=e=>{finish();if(e.data.error)reject(Error(e.data.error));else resolve(e.data.data);};
  worker.onerror=()=>{finish();reject(Error('Placefile parser worker unavailable'));};
  worker.postMessage({format,text});
 });
}
function imageMime(bytes:Uint8Array){if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return 'image/png';if(bytes[0]===255&&bytes[1]===216)return 'image/jpeg';throw Error('Only PNG and JPEG icon sheets are supported');}
/** Validate dimensions before decoding to bound memory, including malformed image input. */
function imageDimensions(bytes:Uint8Array):[number,number]{
 const mime=imageMime(bytes),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(mime==='image/png'){if(bytes.length<24||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')throw Error('Invalid PNG');return [view.getUint32(16),view.getUint32(20)];}
 let i=2;while(i+4<bytes.length){if(bytes[i++]!==255)break;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===0xd9||marker===0xda)break;const len=view.getUint16(i);if(len<2||i+len>bytes.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&len>=8)return [view.getUint16(i+5),view.getUint16(i+3)];i+=len;}
 throw Error('Invalid JPEG dimensions');
}
async function sprites(parsed:ParsedOverlay,source:OverlaySource,base:string,signal:AbortSignal):Promise<Sprite[]>{
 const used=[...new Set(parsed.features.features.filter(f=>f.properties.kind==='icon').map(f=>f.properties.icon))],out:Sprite[]=[];let pixelCount=0;
 if(used.length>MAX_SPRITES)parsed.warnings.push('Only the first '+MAX_SPRITES+' requested icons can be loaded.');
 for(const sheet of parsed.icons){
  const refs=used.slice(0,MAX_SPRITES).filter(v=>v.startsWith(sheet.id+':'));if(!refs.length)continue;
  try{
   const name=sheet.path.replaceAll('\\','/').split('/').at(-1)??'',local=Object.hasOwn(source.assets,name)?source.assets[name]:undefined;
   const bytes=local?decodeBase64(local):source.kind==='remote'?await getBytes(iconUrl(base,sheet.path),signal):null;
   if(!bytes)throw Error('Select the matching local PNG or JPEG sheet');
   abortCheck(signal);const [w,h]=imageDimensions(bytes);if(w<1||h<1||w*h>MAX_IMAGE_PIXELS)throw Error('Icon sheet dimensions exceed limit');
   const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:imageMime(bytes)}));
   try{
    abortCheck(signal);const cols=Math.floor(bitmap.width/sheet.width),rows=Math.floor(bitmap.height/sheet.height);
    // Pad the cell so its specified hotspot, not its geometric center, is at
    // MapLibre's anchor. Pixel offsets and map-aligned rotation remain independent.
    const sw=2*Math.max(sheet.hotX,sheet.width-sheet.hotX),sh=2*Math.max(sheet.hotY,sheet.height-sheet.hotY);
    const canvas=document.createElement('canvas');canvas.width=sw;canvas.height=sh;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Icon canvas unavailable');
    for(const ref of refs){const idx=Number(ref.split(':')[1])-1;if(idx<0||idx>=cols*rows)continue;
     if(pixelCount+sw*sh>MAX_IMAGE_PIXELS)throw Error('Sprite memory budget reached');
     ctx.clearRect(0,0,sw,sh);ctx.drawImage(bitmap,idx%cols*sheet.width,Math.floor(idx/cols)*sheet.height,sheet.width,sheet.height,sw/2-sheet.hotX,sh/2-sheet.hotY,sheet.width,sheet.height);
     const data=new Uint8Array(ctx.getImageData(0,0,sw,sh).data);
     // Legacy sheets without an alpha channel use black transparency.
     let opaque=true;for(let y=sh/2-sheet.hotY;y<sh/2-sheet.hotY+sheet.height&&opaque;y++)for(let x=sw/2-sheet.hotX;x<sw/2-sheet.hotX+sheet.width;x++)if(data[(y*sw+x)*4+3]!==255){opaque=false;break;}
     if(opaque){for(let i=0;i<data.length;i+=4)if(data[i]===0&&data[i+1]===0&&data[i+2]===0)data[i+3]=0;}
     pixelCount+=sw*sh;out.push({id:ref,width:sw,height:sh,data});
    }
   }finally{bitmap.close();}
  }catch(e){abortCheck(signal);parsed.warnings.push('Icon sheet '+sheet.id+': '+String(e));}
 }
 const available=new Set(out.map(s=>s.id));const missing=used.filter(id=>!available.has(id));if(missing.length)parsed.warnings.push(missing.length+' icon references unavailable; omitted from display.');
 parsed.features.features=parsed.features.features.filter(f=>f.properties.kind!=='icon'||available.has(f.properties.icon));return out;
}
function provider(kind:OverlaySource['kind']):DataProvider<Query,OverlayData>{
 return {id:kind,async load({query:{source,center},signal}){
  const base=kind==='remote'?requestUrl(source,center):'';
  const text=kind==='remote'?new TextDecoder('utf-8',{fatal:true}).decode(await getBytes(base,signal)):source.text;
  const parsed=await parse(source.format,text,signal),images=await sprites(parsed,source,base,signal);abortCheck(signal);
  if(!parsed.features.features.length&&parsed.warnings.length)throw Error('No supported features · '+parsed.warnings[0]);
  const refresh=boundedRefresh(source.refreshSeconds?source.refreshSeconds*1000:parsed.refreshMs),receivedAt=Date.now();
  return {data:{parsed,sprites:images},source:source.name,receivedAt,expiresAt:kind==='remote'?receivedAt+Math.min(refresh*3,10800000):8.64e15,refreshAfterMs:refresh,warnings:parsed.warnings};
 }};
}
export const placefileProviders=new ProviderRegistry<Query,OverlayData>().register(provider('local')).register(provider('remote'));
