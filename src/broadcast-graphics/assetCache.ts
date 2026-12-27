import {useSyncExternalStore} from 'react';
import {invoke} from '@tauri-apps/api/core';

/** A single revision-aware cache for local artwork across every editor and on-air layer. */
const assetCache = new Map<string, string>();
const assetInFlight=new Map<string,Promise<string>>();
let cacheBytes=0,assetGeneration=0;
const assetListeners=new Set<()=>void>();
const subscribeAssetGeneration=(fn:()=>void)=>{assetListeners.add(fn);return()=>{assetListeners.delete(fn);};};
export const readAssetGeneration=()=>assetGeneration;
export function clearAssetCache(){assetCache.clear();assetInFlight.clear();cacheBytes=0;assetGeneration++;assetListeners.forEach(fn=>fn());}
export function loadAsset(path:string){
 const cached=assetCache.get(path);if(cached){assetCache.delete(path);assetCache.set(path,cached);return Promise.resolve(cached);}
 const pending=assetInFlight.get(path);if(pending)return pending;
 const generation=assetGeneration;
 const request=invoke<string>('read_graphic_asset',{relativePath:path}).then(value=>{
  if(generation===assetGeneration&&value.length<=32*1024*1024){
   while(assetCache.size&&cacheBytes+value.length>32*1024*1024){const oldest=assetCache.keys().next().value!;cacheBytes-=assetCache.get(oldest)!.length;assetCache.delete(oldest);}
   assetCache.set(path,value);cacheBytes+=value.length;
  }
  return value;
 }).finally(()=>{if(assetInFlight.get(path)===request)assetInFlight.delete(path);});
 assetInFlight.set(path,request);return request;
}

export const cachedAsset=(path:string)=>assetCache.get(path);
export const useAssetGeneration=()=>useSyncExternalStore(subscribeAssetGeneration,readAssetGeneration,readAssetGeneration);

export const assetCacheMetrics=()=>({entries:assetCache.size,inFlight:assetInFlight.size,estimatedStringBytes:cacheBytes*2});
