import {useEffect,useRef,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {emptyNativeSample,normalizeNativeSample,PROFILE_INTERVAL_MS,PROFILE_LIMIT,type NativeSample,type ProfileSample} from './performanceProfile';

export function useNativeCounters(active:boolean){
 const [sample,setSample]=useState<{values:NativeSample;time:string|null;status:string}>({values:emptyNativeSample(),time:null,status:'Not sampled'});
 const inFlight=useRef(false);
 useEffect(()=>{
  if(!active)return;
  if(!('__TAURI_INTERNALS__' in window)){setSample({values:emptyNativeSample(),time:null,status:'Native counters require the Windows desktop app'});return;}
  let disposed=false;
  const refresh=async()=>{if(inFlight.current)return;inFlight.current=true;
   try{const values=normalizeNativeSample(await invoke('native_diagnostics'));if(!disposed)setSample({values,time:new Date().toISOString(),status:Object.values(values).some(v=>v!==null)?'Windows counters · missing values are unavailable':'No Windows counters available'});}
   catch(e){if(!disposed)setSample({values:emptyNativeSample(),time:null,status:'Native counters unavailable · '+String(e).slice(0,180)});}
   finally{inFlight.current=false;}
  };
  void refresh();const timer=setInterval(()=>void refresh(),PROFILE_INTERVAL_MS);
  return()=>{disposed=true;clearInterval(timer);};
 },[active]);
 return sample;
}

export function usePerformanceProfile(sample:()=>ProfileSample){
 const [running,setRunning]=useState(false),[count,setCount]=useState(0),[started,setStarted]=useState<string|null>(null),samples=useRef<ProfileSample[]>([]),capture=useRef(sample);capture.current=sample;
 const stop=()=>setRunning(false);
 const start=()=>{samples.current=[];setCount(0);setStarted(new Date().toISOString());setRunning(true);};
 useEffect(()=>{
  if(!running)return;
  const tick=()=>{if(samples.current.length>=PROFILE_LIMIT){setRunning(false);return;}samples.current.push(capture.current());setCount(samples.current.length);if(samples.current.length>=PROFILE_LIMIT)setRunning(false);};
  const timer=setInterval(tick,PROFILE_INTERVAL_MS);return()=>clearInterval(timer);
 },[running]);
 return {running,count,started,start,stop,samples};
}
