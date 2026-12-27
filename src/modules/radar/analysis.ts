type Frame={time:number;key:string;secondaryKey?:string;secondaryTime?:number};
type Payload={time:number|null;expires:number|null;image?:string;coordinates?:[number,number][];rasterRecipe?:{kind:'grid';product:{id:string;family:string};frame:Frame}|{kind:'wms'}};

/** NOAA MRMS GRIB2 local table: https://www.nssl.noaa.gov/projects/mrms/operational/tables.php */
export interface RadarSpec { field:string; category:number; number:number; label:string; unit:string; kind:'reflectivity'|'positive'|'type'|'shear'|'ratio'; divisor?:number; factor?:number }
const spec=(field:string,category:number,number:number,label:string,unit:string,kind:RadarSpec['kind'],factor=1):RadarSpec=>({field,category,number,label,unit,kind,factor});
export const RADAR_FIELDS:Record<string,RadarSpec[]>={
 'mrms-reflectivity':[spec('SeamlessHSR_00.00',8,8,'Reflectivity','dBZ','reflectivity')],
 'mrms-composite':[spec('MergedReflectivityQCComposite_00.50',10,0,'Composite reflectivity','dBZ','reflectivity')],
 'mrms-qpe1':[spec('RadarOnly_QPE_01H_00.00',6,2,'1-hour rainfall','in','positive',1/25.4)],
 'mrms-qpe24':[spec('RadarOnly_QPE_24H_00.00',6,6,'24-hour rainfall','in','positive',1/25.4)],
 'mrms-rate':[spec('PrecipRate_00.00',6,1,'Rainfall rate','in/hr','positive',1/25.4)],
 'mrms-type':[spec('PrecipFlag_00.00',6,0,'Precipitation type','','type')],
 'mrms-tops':[spec('EchoTop_18_00.50',3,44,'18 dBZ echo tops','kft','positive',3.28084)],
 'mrms-hail':[spec('MESH_00.50',3,28,'Estimated hail size','in','positive',1/25.4)],
 'mrms-shear':[spec('MergedAzShear_0-2kmAGL_00.50',3,0,'Azimuthal shear','s⁻¹','shear',.001)],
 'mrms-tracks':[spec('RotationTrack60min_00.50',3,3,'60-minute rotation track','s⁻¹','shear',.001),spec('MESH_Max_60min_00.50',3,30,'60-minute hail swath','in','positive',1/25.4)],
 'mrms-flood':[spec('FLASH_QPE_FFG01H_00.00',12,26,'Rainfall / flash flood guidance','ratio','ratio')]
};
const types:Record<number,string>={0:'No precipitation',1:'Warm stratiform rain',3:'Snow',6:'Convective rain',7:'Hail',10:'Cool stratiform rain',91:'Tropical stratiform rain',96:'Tropical convective rain'};
export interface RadarReading {label:string;value:number|null;unit:string;detail:string;time:number}
export function radarReading(s:RadarSpec,raw:number,time:number):RadarReading {
 const base={label:s.label,unit:s.unit,time};
 const absent=(detail:string)=>({...base,value:null,detail});
 if(!Number.isFinite(raw))return absent('Outside grid or missing');
 if(s.kind==='reflectivity'&&(raw===-99||raw===-999))return absent(raw===-999?'No radar coverage':'Missing');
 if(s.kind==='shear'&&(raw===0||raw===-999||raw===-99))return absent(raw===0?'Zero / no coverage indistinguishable in source':'Missing or no coverage');
 if(s.kind==='type')return {...base,value:null,detail:types[raw]??(raw===-3?'No radar coverage':'Missing or unrecognized category')};
 if((s.kind==='positive'||s.kind==='ratio')&&raw<0)return absent(raw===-3?'No radar coverage':'Missing or invalid');
 if(s.kind==='reflectivity'&&raw<-98)return absent('Missing or invalid');
 return {...base,value:raw*(s.factor??1),detail:'Nearest native grid cell'};
}
export function radarObjectKey(key:string,field:string,time:number):boolean {
 try{const u=new URL(key),stamp=new Date(time).toISOString().replace(/[-:]/g,'');const day=stamp.slice(0,8),hh=stamp.slice(9,15);
 return u.origin==='https://noaa-mrms-pds.s3.amazonaws.com'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===`/CONUS/${field}/${day}/MRMS_${field}_${day}-${hh}.grib2.gz`;}catch{return false;}
}
export function queryFrames(productId:string|null,payload:Payload|null,now=Date.now()):{spec:RadarSpec;key:string;time:number}[]{
 const r=payload?.rasterRecipe,fields=productId?RADAR_FIELDS[productId]:undefined;
 if(!r||r.kind!=='grid'||!fields||r.product.id!==productId||r.product.family!=='mrms'||payload?.time==null||Math.abs(r.frame.time-payload.time)>60000||!payload.image||!payload.expires||payload.expires<=now)throw Error('No current displayed MRMS grid to query');
 const f:Frame=r.frame;if(fields.length===2&&(!f.secondaryKey||!f.secondaryTime||Math.abs(f.time-f.secondaryTime)>300000))throw Error('No matched rotation/hail frames');
 return fields.map((s,i)=>{const key=i?f.secondaryKey!:f.key,time=i?f.secondaryTime!:f.time;if(!radarObjectKey(key,s.field,time)||time>now+60000)throw Error('Invalid MRMS frame identity');return {spec:s,key,time};});
}
export function regularGrid(section:Uint8Array){
 const v=new DataView(section.buffer,section.byteOffset,section.byteLength);
 if(v.byteLength<72||v.getUint16(12)!==0||(v.getUint8(71)&63)!==0)throw Error('Unsupported MRMS grid');
 const ni=v.getUint32(30),nj=v.getUint32(34),count=ni*nj,angle=v.getUint32(38),sub=v.getUint32(42),scale=angle===0?1e-6:angle/sub;
 const signed=(i:number)=>{const n=v.getUint32(i);return n&0x80000000?-(n&0x7fffffff):n;};
 const lat=signed(46)*scale,lon=v.getUint32(50)*scale,dx=v.getUint32(63)*scale,dy=v.getUint32(67)*scale,scan=v.getUint8(71);
 if(!Number.isSafeInteger(count)||count<1||count>30_000_000||v.getUint32(6)!==count||!Number.isFinite(scale)||Math.abs(lat)>90||lon>360||dx<=0||dy<=0||dx*ni>361||dy*nj>181)throw Error('Invalid or oversized MRMS grid');
 return {count,index(y:number,x:number){if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(y)>90||Math.abs(x)>180)return -1;
  const delta=((scan&128?lon-x:x-lon)%360+360)%360,i=Math.round((delta>360-dx/2?delta-360:delta)/dx),j=Math.round((y-lat)/(scan&64?dy:-dy));return i<0||i>=ni||j<0||j>=nj?-1:(j*ni+i||0);
 }};
}

export function insideCapturedGrid(payload:Payload|null,lat:number,lon:number){
 const corners=payload?.coordinates;if(!corners||corners.length!==4)return false;
 return lon>=Math.min(...corners.map(p=>p[0]))&&lon<=Math.max(...corners.map(p=>p[0]))&&lat>=Math.min(...corners.map(p=>p[1]))&&lat<=Math.max(...corners.map(p=>p[1]));
}
