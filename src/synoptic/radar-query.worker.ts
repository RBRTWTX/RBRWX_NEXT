import {splitMessages,parseFields,parseProduct} from '@azohra/meteo.grib';
import {decodeGrid} from './decode';
import {regularGrid,radarReading,type RadarSpec} from '../modules/radar/analysis';
const LIMIT=96*1024*1024;
self.onmessage=async(event:MessageEvent<{bytes:ArrayBuffer;spec:RadarSpec;time:number;lat:number;lon:number}>)=>{
 try{
  const {bytes,spec,time,lat,lon}=event.data;let data=new Uint8Array(bytes);
  if(data[0]===31&&data[1]===139){
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts:Uint8Array[]=[];let size=0;
   try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>LIMIT)throw Error('Decompressed radar data exceeds limit');parts.push(r.value);}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   data=new Uint8Array(size);let off=0;for(const p of parts){data.set(p,off);off+=p.byteLength;}
  }
  if(data.byteLength>LIMIT)throw Error('Radar payload exceeds limit');
  const matching=splitMessages(data).flatMap(parseFields).filter(f=>{const p=parseProduct(f.section4);return f.discipline===209&&p.parameterCategory===spec.category&&p.parameterNumber===spec.number;});
  if(matching.length!==1)throw Error('Expected one exact NOAA MRMS parameter');
  const f=matching[0],t=f.identification,ref=Date.UTC(t.year,t.month-1,t.day,t.hour,t.minute,t.second);
  if(Math.abs(ref-time)>60000)throw Error('MRMS GRIB timestamp differs from displayed frame');
  const grid=regularGrid(f.section3),index=grid.index(lat,lon);
  if(index<0){self.postMessage({reading:radarReading(spec,NaN,time)});return;}
  const v=new DataView(f.section5.buffer,f.section5.byteOffset,f.section5.byteLength);
  if(v.getUint32(5)>grid.count)throw Error('Invalid radar value count');
  const values=decodeGrid(f);if(values.length!==grid.count)throw Error('MRMS grid dimensions mismatch');
  self.postMessage({reading:radarReading(spec,values[index],time)});
 }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
