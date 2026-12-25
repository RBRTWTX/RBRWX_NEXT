import { splitMessages, parseFields, parseProduct, parseGrid, nearestGridpoint } from '@azohra/meteo.grib';
import {analyzedObjects} from './contours';
import {colorFor} from './palette';
import {decodeGrid} from './decode';
import {feelsLikeF} from './thermodynamics';
import type { Product } from './model';

type GribField=ReturnType<typeof parseFields>[number];
async function messages(buffer:ArrayBuffer):Promise<GribField[]>{
 let bytes=new Uint8Array(buffer);
 if(bytes[0]===31&&bytes[1]===139)bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 return splitMessages(bytes).flatMap(parseFields);
}
function fieldFor(fields:GribField[],category:number,number:number):GribField{
 const selected=fields.find(f=>{const p=parseProduct(f.section4);return f.discipline===0&&p.parameterCategory===category&&p.parameterNumber===number;});
 if(!selected)throw Error(`Missing required GRIB parameter ${category}/${number}`);
 return selected;
}
function reference(field:GribField):number{
 const t=field.identification;return Date.UTC(t.year,t.month-1,t.day,t.hour,t.minute,t.second);
}
function validAt(field:GribField):number{
 const d=parseProduct(field.section4),unit=d.indicatorOfUnitOfTimeRange;
 const ms=unit===1?3600000:unit===0?60000:unit===13?1000:NaN;
 return reference(field)+(d.forecastTime??0)*ms;
}
function sampler(field:GribField){
 const section=field.section3.slice(),v=new DataView(section.buffer,section.byteOffset,section.byteLength);
 if(v.getUint16(12)===0&&v.getUint32(38)===1&&v.getUint32(42)===1000000){v.setUint32(38,0);v.setUint32(42,0xffffffff);}
 const regular=v.getUint16(12)===0,grid=regular?null:parseGrid(section),decoded=decodeGrid(field);
 const signed=(offset:number)=>{const n=v.getUint32(offset);return n&0x80000000?-(n&0x7fffffff):n;};
 const ni=regular?v.getUint32(30):0,nj=regular?v.getUint32(34):0,scan=regular?v.getUint8(71):0;
 if(regular&&(scan&0x3f)!==0)throw Error('Unsupported regular-grid scan order');
 const lat0=regular?signed(46)/1e6:0,lon0=regular?v.getUint32(50)/1e6:0,dx=regular?v.getUint32(63)/1e6:0,dy=regular?v.getUint32(67)/1e6:0;
 return (lat:number,lng:number):number=>{
  let index:number;
  if(regular){const lon=(lng+360)%360,i=Math.round((lon-lon0)/(scan&128?-dx:dx)),j=Math.round((lat-lat0)/(scan&64?dy:-dy));if(i<0||j<0||i>=ni||j>=nj)return NaN;index=j*ni+i;}
  else {const point=nearestGridpoint(grid!,lat,lng);if(point.distanceKm>5)return NaN;index=point.index;}
  const value=decoded[index];return Number.isFinite(value)&&value>-99?value:NaN;
 };
}
const specs:Record<string,[number,number]>={TMP:[0,0],DPT:[0,6],WIND:[2,1],PRES:[3,0],REFC:[16,196],TCDC:[6,1]};
self.onmessage=async(event:MessageEvent<{bytes:ArrayBuffer;secondaryBytes?:ArrayBuffer;product:Product;bounds:number[];width:number;height:number}>)=>{
 try{
  const {product:p,bounds:[west,south,east,north],width,height}=event.data,fields=await messages(event.data.bytes);
  const main=p.field==='FEELS'||p.field==='TMP24'?fieldFor(fields,0,0):specs[p.field??'']?fieldFor(fields,...specs[p.field!]):fields[0];
  if(!main)throw Error('Requested quantity absent from GRIB');
  const time=reference(main),validTime=validAt(main);
  if(p.family==='futurecast'&&!Number.isFinite(validTime))throw Error('Unsupported forecast time unit');
  const first=sampler(main);
  const secondary=p.id==='mrms-tracks'||p.id==='rtma-temp-change'?await messages(event.data.secondaryBytes??new ArrayBuffer(0)):[];
  const other=p.id==='mrms-tracks'?secondary[0]:p.id==='rtma-temp-change'?fieldFor(secondary,0,0):undefined;
  if((p.id==='rtma-temp-change'||p.id==='mrms-tracks')&&!other)throw Error('Paired weather field unavailable');
  if(p.id==='rtma-temp-change'&&reference(other!)!==time-86400000)throw Error('Temperature fields are not exactly 24 hours apart');
  if(p.id==='mrms-tracks'&&Math.abs(reference(other!)-time)>5*60000)throw Error('Rotation and hail tracks are not time-aligned');
  const second=other?sampler(other):null;
  const components=p.field==='FEELS'?[fieldFor(fields,1,1),fieldFor(fields,2,2),fieldFor(fields,2,3)]:[];
  if(components.some(f=>reference(f)!==time||validAt(f)!==validTime))throw Error('Feels-like source fields have different forecast times');
  const extra=components.map(sampler);
  const rgba=new Uint8ClampedArray(width*height*4),values=new Float32Array(width*height).fill(NaN);
  const merc=(lat:number)=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),yn=merc(north),ys=merc(south);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const lat=(2*Math.atan(Math.exp(yn+(ys-yn)*(y+.5)/height))-Math.PI/2)*180/Math.PI,lng=west+(east-west)*(x+.5)/width;
   let value=first(lat,lng);if(!Number.isFinite(value))continue;
   let color:number[]|null=null;
   if(p.field==='FEELS'){
    const [humidity,u,v]=extra.map(fn=>fn(lat,lng));
    if(![humidity,u,v].every(Number.isFinite))continue;
    value=feelsLikeF((value-273.15)*1.8+32,humidity,Math.hypot(u,v)*2.236936);
   }else if(p.id==='rtma-temp-change'){
    const old=second!(lat,lng);if(!Number.isFinite(old))continue;
    value=(value-old)*1.8;
   }else if(p.id==='mrms-tracks'){
    const hail=second!(lat,lng),rotation=value/1000,hailIn=Number.isFinite(hail)?hail/25.4:0;
    if(rotation<.003&&hailIn<.25)continue;
    const rotationColor=rotation>=.003?colorFor(p,rotation):null;
    const hailColor=hailIn>=.25?colorFor({...p,id:'mrms-hail',units:'in',range:[0,4]},hailIn):null;
    color=rotationColor&&hailColor?rotationColor.map((c,i)=>c*.65+hailColor[i]*.35):rotationColor??hailColor;
    value=rotation;
   }else if(p.units==='°F')value=(value-273.15)*1.8+32;
   else if(p.units==='s⁻¹')value/=1000;
   else if(p.units==='mph')value*=2.236936;
   else if(p.units==='hPa')value/=100;
   else if(p.units==='in'||p.units==='in/hr')value/=25.4;
   else if(p.units==='kft')value*=3.28084;
   if(!Number.isFinite(value))continue;
   values[y*width+x]=value;
   color??=colorFor(p,value);if(!color)continue;
   const off=(y*width+x)*4;for(let c=0;c<3;c++)rgba[off+c]=color[c];rgba[off+3]=255;
  }
  const [lo,hi]=p.range??[0,100],levels=Array.from({length:Math.floor((hi-lo)/10)+1},(_,i)=>lo+i*10);
  const isTemperature=p.units==='°F'||p.units==='°F Δ';
  const numeric=p.family==='analysis'||(p.family==='futurecast'&&isTemperature);
  // Use the same decoded grid (not live observations for future valid times).
  const data=numeric?analyzedObjects(values,width,height,[west,south,east,north],p.family==='analysis'?levels:[],isTemperature?'°':''):undefined;
  self.postMessage({time,validTime,rgba,width,height,data}, {transfer:[rgba.buffer]});
 }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
