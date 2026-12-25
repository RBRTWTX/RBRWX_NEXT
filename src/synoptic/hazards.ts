import type {Feature,FeatureCollection,Geometry} from 'geojson';
import type {Payload} from './model';
import {response} from './providers';

const PROB_URL='https://mrms.ncep.noaa.gov/ProbSevere/PROBSEVERE/';
const HMS_ROOT='https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/';
const day=(time:number)=>new Date(time).toISOString().slice(0,10).replaceAll('-','');
type NativeHazardFetch=(url:string)=>Promise<string>;
let nativeHazardFetch:NativeHazardFetch|null=null;
/** The broadcast host owns native IPC; providers remain independent of Tauri. */
export function setNativeHazardFetch(fetcher:NativeHazardFetch|null){nativeHazardFetch=fetcher;}
/** The official HMS/ProbSevere servers omit CORS headers; use the Windows Tauri
 * read-only allowlisted HTTPS bridge in the desktop application. */
async function noaaText(url:string,signal:AbortSignal):Promise<string>{
 if(signal.aborted)throw new DOMException('Cancelled','AbortError');
 if(nativeHazardFetch){
  const text=await nativeHazardFetch(url);
  if(signal.aborted)throw new DOMException('Cancelled','AbortError');
  return text;
 }
 return (await response(url,signal)).text();
}

function probColor(prob:number){return prob>=80?'#cb38dd':prob>=60?'#f3344b':prob>=30?'#f78c34':prob>=15?'#ffdf4d':prob>=5?'#6fcabb':'#798b9c';}
const percent=(value:unknown):number|null=>{const number=Number(value);return Number.isFinite(number)&&number>=0&&number<=100?number:null;};
export function probSevereFilename(index:string):{filename:string;time:number}|null{
 const names=[...index.matchAll(/MRMS_PROBSEVERE_(\d{8})_(\d{6})\.json/g)].map(m=>({filename:m[0],time:Date.UTC(+m[1].slice(0,4),+m[1].slice(4,6)-1,+m[1].slice(6,8),+m[2].slice(0,2),+m[2].slice(2,4),+m[2].slice(4,6))}));
 return names.sort((a,b)=>b.time-a.time)[0]??null;
}
export function parseProbSevere(payload:unknown,time:number,now=Date.now()):Payload{
 if(!Number.isFinite(time)||time>now+60000||now-time>12*60000)throw Error('NOAA ProbSevere publication is stale');
 const raw=payload as {type?:string;features?:any[];validTime?:string};
 if(raw?.type!=='FeatureCollection'||!Array.isArray(raw.features)||raw.features.length>5000)throw Error('Malformed NOAA ProbSevere GeoJSON');
 const declared=/^(\d{8})_(\d{6}) UTC$/.exec(raw.validTime??'');
 if(declared){const t=probSevereFilename(`MRMS_PROBSEVERE_${declared[1]}_${declared[2]}.json`)!.time;if(Math.abs(time-t)>120000)throw Error('ProbSevere file timestamp disagrees with content');}
 const features:Feature[]=raw.features.flatMap((entry,i)=>{
  if(entry?.type!=='Feature'||!entry.geometry||!['Polygon','MultiPolygon'].includes(entry.geometry.type))return [];
  const models=entry.models??entry.properties?.models??{},p=percent(models.probsevere?.PROB),t=percent(models.probtor?.PROB),h=percent(models.probhail?.PROB),w=percent(models.probwind?.PROB);
  if(p===null)return [];
  const properties={...entry.properties,probSevere:p,probTor:t,probHail:h,probWind:w,_color:probColor(p),_stroke:probColor(p),_label:`Severe ${p}% · Tor ${t??'—'}% · Hail ${h??'—'}% · Wind ${w??'—'}%`};
  const polygon={type:'Feature' as const,id:i,geometry:entry.geometry as Geometry,properties};
  const ring=(entry.geometry.type==='Polygon'?entry.geometry.coordinates[0]:entry.geometry.coordinates[0]?.[0]) as number[][]|undefined;
  const coords=ring?.filter(c=>Array.isArray(c)&&Number.isFinite(c[0])&&Number.isFinite(c[1]));
  const centroid=coords?.length?([coords.reduce((s,c)=>s+c[0],0)/coords.length,coords.reduce((s,c)=>s+c[1],0)/coords.length] as [number,number]):null;
  const label=centroid&&p>=15?{type:'Feature' as const,id:`label-${i}`,geometry:{type:'Point' as const,coordinates:centroid},properties:{_label:`${p}%`,_color:probColor(p),_alpha:.85}}:null;
  return label?[polygon,label]:[polygon];
 });
 return {time,expires:time+12*60000,timeLabel:'STORM OBJECT VALID',data:{type:'FeatureCollection',features},legend:[{label:'0–4% severe',color:probColor(0)},{label:'5–14%',color:probColor(5)},{label:'15–29%',color:probColor(15)},{label:'30–59%',color:probColor(30)},{label:'60–79%',color:probColor(60)},{label:'80–100%',color:probColor(80)}],note:`NOAA ProbSevere storm-object guidance · ${features.filter(f=>f.geometry.type!=='Point').length} storms · ${new Date(time).toISOString()}`};
}
export async function probSeverePayload(signal:AbortSignal):Promise<Payload>{
 const html=await noaaText(PROB_URL,signal),latest=probSevereFilename(html);
 if(!latest)throw Error('NOAA ProbSevere catalog has no published GeoJSON');
 if(Date.now()-latest.time>12*60000||latest.time>Date.now()+60000)throw Error('NOAA ProbSevere feed is stale');
 const json=JSON.parse(await noaaText(PROB_URL+latest.filename,signal));
 return parseProbSevere(json,latest.time);
}

function kmlFields(placemark:Element):Record<string,string>{
 const fields:Record<string,string>={};
 for(const datum of placemark.querySelectorAll('ExtendedData Data, ExtendedData SimpleData')){
  const name=datum.getAttribute('name')?.trim().toLowerCase(),value=datum.querySelector('value')?.textContent??datum.textContent;
  if(name&&value)fields[name]=value.trim();
 }
 for(const child of ['name','description']){const value=placemark.querySelector(child)?.textContent?.trim();if(value)fields[child]=value;}
 return fields;
}
function coordinateRing(text:string):number[][]{
 const coordinates=text.trim().split(/\s+/).map(pair=>pair.split(',').slice(0,2).map(Number)).filter(pair=>pair.length===2&&pair.every(Number.isFinite)&&pair[0]>=-180&&pair[0]<=180&&pair[1]>=-90&&pair[1]<=90);
 if(coordinates.length>=3&&coordinates.some((p,i)=>i>0&&(p[0]!==coordinates[0][0]||p[1]!==coordinates[0][1]))){
  if(coordinates.at(-1)![0]!==coordinates[0][0]||coordinates.at(-1)![1]!==coordinates[0][1])coordinates.push([...coordinates[0]]);
 }
 return coordinates.length>=4?coordinates:[];
}
export function parseHmsKml(xml:string,kind:'smoke'|'fire'):FeatureCollection{
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 if(doc.querySelector('parsererror')||!doc.querySelector('kml, Placemark'))throw Error('Invalid NOAA HMS KML');
 const features:Feature[]=[];
 for(const [i,placemark] of Array.from(doc.getElementsByTagName('Placemark')).entries()){
  const fields=kmlFields(placemark);
  if(kind==='fire'){
   const coordinates=placemark.querySelector('Point coordinates')?.textContent?.trim().split(',').slice(0,2).map(Number);
   if(!coordinates||coordinates.length!==2||coordinates.some(v=>!Number.isFinite(v)))continue;
   features.push({type:'Feature',id:`fire-${i}`,geometry:{type:'Point',coordinates},properties:{...fields,_color:'#ff713c',_label:'Satellite fire detection'}});
  }else{
   const density=(fields.density??fields.name??fields.description??'').toLowerCase().match(/light|medium|moderate|heavy/)?.[0]??'light';
   const color=density==='heavy'?'#873c9e':density==='medium'||density==='moderate'?'#9c789e':'#a5b0c0';
   for(const polygon of placemark.querySelectorAll('Polygon')){
    const outer=polygon.querySelector('outerBoundaryIs LinearRing coordinates')?.textContent??'';
    const ring=coordinateRing(outer);if(!ring.length)continue;
    const holes=Array.from(polygon.querySelectorAll('innerBoundaryIs LinearRing coordinates')).map(n=>coordinateRing(n.textContent??'')).filter(r=>r.length);
    features.push({type:'Feature',id:`smoke-${i}-${features.length}`,geometry:{type:'Polygon',coordinates:[ring,...holes]},properties:{...fields,density,_color:color,_stroke:color,_label:`${density} smoke · satellite analysis`}});
   }
  }
 }
 return {type:'FeatureCollection',features};
}
async function hmsFile(kind:'smoke'|'fire',stamp:number,signal:AbortSignal):Promise<FeatureCollection>{
 const date=day(stamp),root=kind==='smoke'?'Smoke_Polygons':'Fire_Points';
 const path=`${HMS_ROOT}${root}/KML/${date.slice(0,4)}/${date.slice(4,6)}/hms_${kind}${date}.kml`;
 return parseHmsKml(await noaaText(path,signal),kind);
}
export async function wildfireSmokePayload(signal:AbortSignal):Promise<Payload>{
 const now=Date.now(),dates=[now,now-86400000],results=await Promise.allSettled(['smoke','fire'].map(async kind=>{
  for(const stamp of dates){try{const data=await hmsFile(kind as 'smoke'|'fire',stamp,signal);return {data,stamp};}catch(e){if(signal.aborted)throw e;}}
  throw Error(`NOAA HMS ${kind} analysis unavailable for today or yesterday`);
 }));
 const errors=results.filter(x=>x.status==='rejected');if(errors.length)throw Error('Current NOAA HMS smoke/fire KML unavailable; no older detections will be broadcast');
 const selected=results.map(x=>(x as PromiseFulfilledResult<{data:FeatureCollection;stamp:number}>).value),time=Math.min(...selected.map(x=>Date.UTC(new Date(x.stamp).getUTCFullYear(),new Date(x.stamp).getUTCMonth(),new Date(x.stamp).getUTCDate())));
 const all=selected.flatMap(x=>x.data.features),expiry=time+2*86400000;
 return {time,expires:expiry,timeLabel:'HMS DAILY ANALYSIS',data:{type:'FeatureCollection',features:all},legend:[{label:'Light smoke',color:'#a5b0c0'},{label:'Medium smoke',color:'#9c789e'},{label:'Heavy smoke',color:'#873c9e'},{label:'Satellite fire detection',color:'#ff713c'}],note:`NOAA HMS satellite-detected fires and analyzed smoke · ${selected[0].data.features.length} smoke polygons · ${selected[1].data.features.length} fire detections · daily, not real-time fire perimeters`};
}
