import type {Frame} from './model';
import {keys} from './providers';

// NOAA public GFS 0.25-degree forecast files. This is an additional data source
// for the existing Futurecast scenes; it does not add duplicate scenes.
export const GFS_BUCKET='https://noaa-gfs-bdp-pds.s3.amazonaws.com/';
export const GFS_MAX_RUN_AGE=12*3600000;
const CYCLE_MS=6*3600000;
const REQUIRED=[0,3,6,9,12,15,18,21,24] as const;

/** Only accept published GRIB2 files, not .idx, other resolutions, or mixed cycles. */
export function gfsFrames(objects:string[],now=Date.now()):Frame[]{
 const runs=new Map<number,Map<number,Frame>>();
 for(const key of objects){
  const m=/^gfs\.(\d{4})(\d{2})(\d{2})\/(00|06|12|18)\/atmos\/gfs\.t(00|06|12|18)z\.pgrb2\.0p25\.f(\d{3})$/.exec(key);
  if(!m||m[4]!==m[5])continue;
  const run=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]),hour=+m[6];
  if(!Number.isFinite(run)||run>now||now-run>GFS_MAX_RUN_AGE||hour>48||hour%3!==0)continue;
  const frames=runs.get(run)??new Map<number,Frame>();
  frames.set(hour,{runTime:run,forecastHour:hour,time:run+hour*3600000,key:GFS_BUCKET+key});
  runs.set(run,frames);
 }
 for(const [,frames] of [...runs].sort(([a],[b])=>b-a)){
  // The published timeline must include every three-hour forecast through 24h.
  if(REQUIRED.every(hour=>frames.has(hour)))return [...frames.values()].sort((a,b)=>a.time-b.time);
 }
 throw Error('GFS unavailable: no complete fresh 0–24-hour model cycle');
}

/** Prefer the most recent usable NOAA cycle; never borrow hours from another. */
export async function discoverGfs(signal:AbortSignal,now=Date.now()):Promise<Frame[]>{
 const cycleStart=Math.floor(now/CYCLE_MS)*CYCLE_MS;
 for(let age=0;age<=2;age++){
  const run=cycleStart-age*CYCLE_MS;if(now-run>GFS_MAX_RUN_AGE)continue;
  const d=new Date(run),date=d.toISOString().slice(0,10).replaceAll('-','');
  const hour=String(d.getUTCHours()).padStart(2,'0');
  const prefix=`gfs.${date}/${hour}/atmos/gfs.t${hour}z.pgrb2.0p25.f`;
  const objects=await keys(GFS_BUCKET,prefix,signal);
  try{return gfsFrames(objects,now);}catch{/* Publishing cycle incomplete; try preceding cycle. */}
 }
 throw Error('GFS unavailable: no complete recent NOAA cycle');
}

/** Validate the GRIB reference and valid times before a GFS map is displayed. */
export function checkGfsTime(frame:Frame,reference:number,valid:number,now=Date.now()):void{
 if(frame.runTime===undefined||!Number.isFinite(frame.runTime)||frame.runTime>now||now-frame.runTime>GFS_MAX_RUN_AGE)throw Error('GFS run expired');
 if(reference!==frame.runTime||valid!==frame.time)throw Error('GFS GRIB run/valid time mismatch');
}
