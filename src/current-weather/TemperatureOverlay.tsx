import { useEffect, useMemo, useState } from 'react';
import type { Map as WeatherMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import { ObservationsClient, usableObservation } from './observations';
import type { Observation } from './model';
import { temperatureLabel } from './model';
export const TEMP_SOURCE='rbrwx-overlay-temperature-source',TEMP_LAYER='rbrwx-overlay-temperature-labels';
export function temperatureFeatures(observations:Observation[],now=Date.now()):FeatureCollection<Point,{label:string}> {
  return {type:'FeatureCollection',features:observations.flatMap(o=>usableObservation(o,now)&&o.temperature!==null&&Number.isFinite(o.temperature)?[{type:'Feature' as const,geometry:{type:'Point' as const,coordinates:[o.lng,o.lat]},properties:{label:temperatureLabel(o.temperature,'imperial')}}]:[])};
}
/** Independent source: radar and synoptic controllers cannot remove these labels. */
export function useTemperatureOverlay(map:WeatherMap|null,enabled:boolean){
  const client=useMemo(()=>new ObservationsClient(),[]);
  const [status,setStatus]=useState('OFF');
  useEffect(()=>{
    if(!map||!enabled){setStatus('OFF');return;}
    let disposed=false, request:AbortController|undefined, debounce:ReturnType<typeof setTimeout>|undefined;
    let observations:Observation[]=[];
    const draw=()=>{if(disposed)return;const data=temperatureFeatures(observations);(map.getSource(TEMP_SOURCE) as GeoJSONSource|undefined)?.setData(data);return data.features.length;};
    const refresh=async()=>{
      request?.abort();const abort=new AbortController();request=abort;
      const b=map.getBounds();
      setStatus('Loading current NWS temperatures…');
      try{
        const data=await client.loadViewport({west:b.getWest(),east:b.getEast(),south:b.getSouth(),north:b.getNorth(),zoom:map.getZoom()},abort.signal);
        if(disposed||abort.signal.aborted)return;
        observations=data;const count=draw();
        setStatus(count?`${count} observed temperatures · °F`:'No recent temperature reports in view');
      }catch(error){if(!disposed&&!abort.signal.aborted){const count=draw();setStatus(count?'Unable to refresh · recent reports retained until expiry':`Temperatures unavailable · ${error instanceof Error?error.message:'request failed'}`);}}
    };
    const moved=()=>{if(debounce)clearTimeout(debounce);debounce=setTimeout(()=>void refresh(),500);};
    map.addSource(TEMP_SOURCE,{type:'geojson',data:{type:'FeatureCollection',features:[]},attribution:'NOAA / NWS observed temperatures'});
    map.addLayer({id:TEMP_LAYER,type:'symbol',source:TEMP_SOURCE,layout:{'text-field':['get','label'],'text-font':['Noto Sans Bold'],'text-size':['interpolate',['linear'],['zoom'],3,13,7,16,10,19,14,22],'text-anchor':'center','text-padding':2,'text-allow-overlap':false},paint:{'text-color':'#ffffff','text-halo-color':'#0d1a2a','text-halo-width':2}});
    const interval=setInterval(()=>void refresh(),300000),expire=setInterval(()=>{if(observations.length&&draw()===0)setStatus('Temperature reports expired');},15000);
    map.on('moveend',moved);map.on('resize',moved);void refresh();
    return()=>{disposed=true;request?.abort();if(debounce)clearTimeout(debounce);clearInterval(interval);clearInterval(expire);map.off('moveend',moved);map.off('resize',moved);if(map.getLayer(TEMP_LAYER))map.removeLayer(TEMP_LAYER);if(map.getSource(TEMP_SOURCE))map.removeSource(TEMP_SOURCE);};
  },[map,enabled,client]);
  return status;
}
