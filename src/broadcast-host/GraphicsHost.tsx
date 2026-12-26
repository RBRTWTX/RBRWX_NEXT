import {useRadarOverlay} from './RadarOverlay';
import {useCurrentWeather} from '../current-weather/CurrentWeather';
import {imageryPresentation,reflectivityServicePresentation} from '../current-weather/imagery-presentation';
import {currentFieldWeatherKey} from '../current-weather/controller';
import {radarScopeWeatherKey} from '../current-weather/public-imagery';
import {currentConditionTitles} from '../current-weather/model';
import type { ReactNode } from 'react';
import { useBroadcast } from '../broadcast';
import palettes from '../current-weather/palettes.json';
import { GraphicsProvider } from '../broadcast-graphics/Graphics';
import type {Scene} from '../broadcast-graphics/state';
import type {WeatherKey} from '../broadcast-graphics/keys/model';
import {gridWeatherKeys} from '../synoptic/titleKeys';
import {useQpf} from './QpfHost';
import {WPC_QPF_FILL_COLOR} from '../qpf/controller';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';
export { GraphicsOverlay, GraphicsControls } from '../broadcast-graphics/Graphics';

const dateLabel=(value:number|null)=>value?new Date(value).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):undefined;
const qpfExpression=WPC_QPF_FILL_COLOR?.['fill-color'] as unknown[];
const qpfKey:WeatherKey={compactBins:true,id:'renderer.wpc.qpf',name:'Forecast rainfall',unit:'in',source:'WPC QPF renderer',bins:[]};
for(let i=2;i<qpfExpression.length-1;i+=2){
  const color=String(qpfExpression[i+1]);
  if(/^#[0-9a-f]{6}$/i.test(color)){
    const value=String(qpfExpression[i]);
    qpfKey.bins.push({label:value,value,display:['0.01','0.25','0.75','1.5','2.5','4','7','15','20'].includes(value)?value:'',rgba:[1,3,5].map(offset=>parseInt(color.slice(offset,offset+2),16)).concat(255)});
  }
}
const siteKey=radarScopeWeatherKey();
const titleOptions=RBRWX_SCENE_CATALOG;
export function GraphicsHost({ children }: { children: ReactNode }) {
  const weather=useCurrentWeather(), radar=useRadarOverlay(), qpf=useQpf();
  const { programScene, state } = useBroadcast();
  const product=radar.enabled?'radar':weather.product;
  const imagery=radar.enabled?radar:weather;
  const presentation=imageryPresentation(product,imagery.options,imagery.snapshot.primaryRadarId??undefined);
  const observedKey=weather.product==='observations'?currentFieldWeatherKey(weather.options.currentField,weather.options.units):undefined;
  const scene:Scene|null=programScene?{id:`${programScene.id}:${state.programItemId ?? 'direct'}`,title:programScene.title,
    autoTitle:true,titleOptions,weatherKeyId:programScene.weatherKeyId}:null;
  if(scene){
    if(qpf.active){scene.weatherKeyId=qpf.enabled&&qpf.snapshot.issueTime?qpfKey.id:undefined;scene.time=dateLabel(qpf.snapshot.endTime?Date.parse(qpf.snapshot.endTime):null)??qpf.snapshot.endTime??'VALID TIME UNAVAILABLE';scene.subtitle='WPC · ACCUMULATED PRECIPITATION';}
    else if((programScene?.contentKey==='current.radar'||programScene?.contentKey==='current.satellite')&&(product==='radar'||product==='satellite')){
      Object.assign(scene,presentation);
      if(product==='radar'&&(imagery.options.radarField??'reflectivity')==='reflectivity'){
        if(imagery.snapshot.message.includes('MRMS'))scene.weatherKeyId='noaa.nowcoast.reflectivity';
        else if(imagery.snapshot.message.includes('palette fallback')){
          Object.assign(scene,reflectivityServicePresentation(imagery.snapshot.primaryRadarId??'KEWX'));
        }else scene.weatherKeyId=siteKey.id;
        scene.title='Doppler Radar';
      }else if(product==='satellite'&&!scene.legendUrl){scene.weatherKeyId='noaa.nowcoast.infrared';scene.title='Infrared Satellite';}
      if(!imagery.snapshot.time){scene.weatherKeyId=undefined;scene.legendUrl=undefined;}
      scene.time=dateLabel(imagery.snapshot.time)??'FRAME UNAVAILABLE';
      scene.subtitle=product==='radar'?(imagery.snapshot.primaryRadarId??'NWS RADAR'):'NOAA GOES';
    }else if(programScene?.contentKey==='current.observations'&&product==='observations'){
      scene.title=`Current ${currentConditionTitles[weather.options.currentField]}${weather.options.currentField==='temperature'?'s':''}`;
      scene.weatherKeyId=observedKey?.id;scene.time=dateLabel(weather.snapshot.time)??'OBSERVATIONS UNAVAILABLE';scene.subtitle='NWS OBSERVATIONS';
    }
  }
  const allKeys=[...palettes.keys,...gridWeatherKeys,qpfKey,siteKey,...(['temperature','humidity','heatIndex'] as const).flatMap(field=>['imperial','metric'].flatMap(units=>{const value=currentFieldWeatherKey(field,units as 'imperial'|'metric');return value?[value]:[]}))];
  return <GraphicsProvider extraKeys={allKeys} scene={scene}>{children}</GraphicsProvider>;
}
