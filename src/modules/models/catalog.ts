/** Declarative provider metadata and validation, independent of the application. */
export type ModelId='hrrr'|'gfs'|'rtma'|'urma';
export interface ModelDescriptor {id:ModelId;name:string;kind:'forecast'|'analysis';resolution:string;cadence:string;coverage:string;origin:string;maxAge:number;requiredLeads?:readonly number[]}
export const MODELS:readonly ModelDescriptor[]=[
 {id:'hrrr',name:'HRRR',kind:'forecast',resolution:'3 km',cadence:'Hourly cycles · hourly frames',coverage:'CONUS',origin:'https://noaa-hrrr-bdp-pds.s3.amazonaws.com',maxAge:6*3600000,requiredLeads:Array.from({length:19},(_,i)=>i)},
 {id:'gfs',name:'GFS',kind:'forecast',resolution:'0.25°',cadence:'6-hour cycles · 3-hour frames',coverage:'Global',origin:'https://noaa-gfs-bdp-pds.s3.amazonaws.com',maxAge:12*3600000,requiredLeads:[0,3,6,9,12,15,18,21,24]},
 {id:'rtma',name:'RTMA',kind:'analysis',resolution:'2.5 km',cadence:'Hourly analyzed fields',coverage:'CONUS',origin:'https://noaa-rtma-pds.s3.amazonaws.com',maxAge:180*60000},
 {id:'urma',name:'URMA',kind:'analysis',resolution:'2.5 km',cadence:'Delayed hourly analysis',coverage:'CONUS',origin:'https://noaa-urma-pds.s3.amazonaws.com',maxAge:2400*60000}
];
export type CatalogProduct={id:string;family:string;kind:string;title:string;field?:string;ageMinutes:number};
export interface CatalogFrame {time:number;key:string;runTime?:number;forecastHour?:number;secondaryKey?:string;secondaryTime?:number}
export function modelDescriptor(id:ModelId){const m=MODELS.find(x=>x.id===id);if(!m)throw Error('Unknown model provider');return m;}
export function supportsProduct(model:ModelId,p:CatalogProduct){return p.kind==='grid'&&(model==='hrrr'||model==='gfs'?p.family==='futurecast':p.family==='analysis'&&p.id.startsWith(model+'-'));}
function keyMatches(model:ModelDescriptor,key:string,time:number,lead?:number){
 try{const u=new URL(key);if(u.origin!==model.origin||u.username||u.password||u.search||u.hash)return false;const d=new Date(time),day=d.toISOString().slice(0,10).replaceAll('-',''),h=String(d.getUTCHours()).padStart(2,'0');
 if(model.id==='hrrr')return u.pathname===`/hrrr.${day}/conus/hrrr.t${h}z.wrfsfcf${String(lead).padStart(2,'0')}.grib2`;
 if(model.id==='gfs')return u.pathname===`/gfs.${day}/${h}/atmos/gfs.t${h}z.pgrb2.0p25.f${String(lead).padStart(3,'0')}`;
 return u.pathname.startsWith(`/${model.id}2p5.${day}/`)&&u.pathname.includes(`.t${h}z.2dvaranl_ndfd.grb2`)&&/\.grb2(?:_wexp)?$/.test(u.pathname);
 }catch{return false;}
}
/** No mixed cycles, duplicates, unexpected origins, or silently interpolated times. */
export function validateCatalog(model:ModelId,product:CatalogProduct,frames:readonly CatalogFrame[],now=Date.now()){
 const d=modelDescriptor(model);if(!supportsProduct(model,product)||!frames.length||frames.length>64)throw Error('Model product or timeline unavailable');
 const sorted=[...frames].sort((a,b)=>a.time-b.time),times=new Set<number>();
 for(const f of sorted){
  if(!Number.isSafeInteger(f.time)||times.has(f.time))throw Error('Invalid or duplicate valid time');times.add(f.time);
  if(d.kind==='forecast'){
   const run=f.runTime!,lead=f.forecastHour!;if(!Number.isSafeInteger(run)||run>now||now-run>d.maxAge||run!==sorted[0].runTime||!Number.isInteger(lead)||lead<0||lead>(model==='hrrr'?18:48)||model==='gfs'&&lead%3!==0||f.time!==run+lead*3600000||!keyMatches(d,f.key,run,lead))throw Error('Mixed, expired or invalid forecast cycle');
  }else{
   if(f.time>now+60000||now-f.time>Math.min(d.maxAge,product.ageMinutes*60000)||!keyMatches(d,f.key,f.time))throw Error('Invalid or expired analysis frame');
   if(product.id==='rtma-temp-change'&&(!f.secondaryKey||f.secondaryTime!==f.time-86400000||!keyMatches(d,f.secondaryKey,f.secondaryTime)))throw Error('Missing exact 24-hour analysis pair');
  }
 }
 if(d.requiredLeads?.some(lead=>!sorted.some(f=>f.forecastHour===lead)))throw Error('Incomplete forecast cycle');
 return sorted;
}
export type RequiredField=readonly [string,string];
/** Checks NOAA index only, not decoded data. Match the existing range downloader. */
export function missingIndexFields(index:string,required:readonly RequiredField[],lead?:number){
 const lines=index.trim().split('\n').map(l=>l.split(':'));
 return required.filter(([field,level])=>!lines.some(l=>l[3]===field&&l[4]===level&&(lead===undefined||l[5]===lead+' hour fcst'||lead===0&&l[5]==='anl')));
}
