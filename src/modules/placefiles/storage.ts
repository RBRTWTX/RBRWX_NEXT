import {MAX_BYTES,MAX_SOURCES,MAX_ACTIVE,clamp,sanitizeRemoteUrl,type OverlaySource} from './model';
export const STORAGE_KEY='rbrwx.placefiles.v1';
export const STORAGE_LIMIT=3_000_000;
export function normalizeLibrary(raw:unknown):OverlaySource[]{
 if(!Array.isArray(raw))return [];
 const seen=new Set<string>();return raw.slice(0,MAX_SOURCES).flatMap(value=>{
  if(!value||typeof value!=='object'||typeof value.id!=='string'||!/^[a-z0-9-]{1,64}$/.test(value.id)||seen.has(value.id)||!['local','remote'].includes(value.kind)||!['placefile','geojson','csv'].includes(value.format))return [];
  seen.add(value.id);const assets:Record<string,string>=Object.create(null);
  if(value.assets&&typeof value.assets==='object')for(const [name,data] of Object.entries(value.assets).slice(0,8))if(/^[^/\\\x00-\x1f]{1,200}\.(png|jpe?g)$/i.test(name)&&typeof data==='string'&&data.length<=MAX_BYTES*1.4)assets[name]=data;
  return [{id:value.id,name:typeof value.name==='string'?value.name.slice(0,120):'Overlay',kind:value.kind,format:value.format,url:typeof value.url==='string'?value.url.slice(0,2048):'',text:typeof value.text==='string'?value.text.slice(0,MAX_BYTES):'',assets,enabled:value.enabled===true,scenes:Array.isArray(value.scenes)?[...new Set<string>(value.scenes.filter((s:unknown)=>typeof s==='string'&&s.length<=200))].slice(0,120):[],opacity:clamp(Number(value.opacity??1),0,1),refreshSeconds:clamp(Number(value.refreshSeconds??0),0,3600),sendLocation:value.sendLocation===true} as OverlaySource];
 });
}
export function loadLibrary(storage:Pick<Storage,'getItem'>){try{const raw=storage.getItem(STORAGE_KEY);if(!raw)return {sources:[],message:''};if(raw.length>STORAGE_LIMIT)throw Error('Library exceeds storage limit');const v=JSON.parse(raw);if(v.schema!==1||!Array.isArray(v.sources))throw Error('Unrecognized placefile library');return {sources:normalizeLibrary(v.sources),message:''};}catch(e){return {sources:[],message:'Placefile library could not be read · '+String(e)};}}
export function persistLibrary(storage:Pick<Storage,'setItem'>,sources:OverlaySource[]){
 if(sources.length>MAX_SOURCES)throw Error('Maximum '+MAX_SOURCES+' sources');
 const normalized=normalizeLibrary(sources);if(normalized.length!==sources.length)throw Error('Invalid or duplicate overlay ID');
 for(const s of normalized)if(s.kind==='remote')sanitizeRemoteUrl(s.url);
 const perScene=new Map<string,number>();
 for(const s of normalized)if(s.enabled)for(const scene of s.scenes){const n=(perScene.get(scene)??0)+1;if(n>MAX_ACTIVE)throw Error('Maximum '+MAX_ACTIVE+' enabled overlays per scene');perScene.set(scene,n);}
 const encoded=JSON.stringify({schema:1,sources:normalized});if(encoded.length>STORAGE_LIMIT)throw Error('Local library storage limit reached. Remove unused files or icon sheets.');
 storage.setItem(STORAGE_KEY,encoded);return normalized;
}
