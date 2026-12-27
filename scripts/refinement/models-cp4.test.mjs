import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),root=fileURLToPath(new URL('../../src/',import.meta.url)),cache=new Map();
function load(file){const absolute=path.resolve(root,file);if(cache.has(absolute))return cache.get(absolute);const exports={};cache.set(absolute,exports);const code=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,s=>s.startsWith('.')?load(path.resolve(path.dirname(absolute),s+'.ts')):require(s));return exports;}
const c=load('modules/models/catalog.ts'),{PRODUCTS}=load('synoptic/model.ts');
const h=3600000,run=Date.UTC(2026,11,27,12),now=run+h,product=PRODUCTS.find(p=>p.id==='hrrr-composite');
const hrrr=Array.from({length:19},(_,i)=>({time:run+i*h,runTime:run,forecastHour:i,key:'https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.20261227/conus/hrrr.t12z.wrfsfcf'+String(i).padStart(2,'0')+'.grib2'}));
test('published forecast inventory requires a full same-cycle timeline and trusted exact keys',()=>{
 assert.equal(c.validateCatalog('hrrr',product,hrrr,now).length,19);
 assert.throws(()=>c.validateCatalog('hrrr',product,hrrr.slice(1),now),/Incomplete/);
 assert.throws(()=>c.validateCatalog('hrrr',product,[...hrrr,hrrr[0]],now),/duplicate/);
 assert.throws(()=>c.validateCatalog('hrrr',product,[...hrrr.slice(0,-1),{...hrrr[18],runTime:run-h}],now),/Mixed/);
 assert.throws(()=>c.validateCatalog('hrrr',product,[{...hrrr[0],key:hrrr[0].key+'?x=1'},...hrrr.slice(1)],now),/invalid/);
 assert.throws(()=>c.validateCatalog('hrrr',product,hrrr,run+7*h),/expired/);
 const gfs=Array.from({length:9},(_,i)=>({time:run+3*i*h,runTime:run,forecastHour:3*i,key:'https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20261227/12/atmos/gfs.t12z.pgrb2.0p25.f'+String(i*3).padStart(3,'0')}));
 assert.equal(c.validateCatalog('gfs',product,gfs,now).length,9);assert.throws(()=>c.validateCatalog('gfs',product,gfs.slice(0,-1),now),/Incomplete/);
});
test('analysis providers are distinct and the 24-hour comparison requires its exact previous file',()=>{
 const p=PRODUCTS.find(p=>p.id==='rtma-temp-change'),key=(d)=>'https://noaa-rtma-pds.s3.amazonaws.com/rtma2p5.'+d+'/rtma2p5.t12z.2dvaranl_ndfd.grb2';
 const frame={time:run,key:key('20261227'),secondaryTime:run-24*h,secondaryKey:key('20261226')};
 assert.equal(c.validateCatalog('rtma',p,[frame],now).length,1);
 assert.throws(()=>c.validateCatalog('rtma',p,[{...frame,secondaryTime:run-23*h}],now),/24-hour/);
 assert.throws(()=>c.validateCatalog('urma',p,[frame],now),/unavailable/);
 assert.ok(!c.supportsProduct('gfs',p));assert.ok(!c.supportsProduct('hrrr',PRODUCTS.find(p=>p.id==='mrms-reflectivity')));
});
test('field availability uses exact GRIB field, level and forecast lead',()=>{
 const index='1:0:d=2026122712:TMP:2 m above ground:3 hour fcst:\n2:100:d=2026122712:UGRD:10 m above ground:3 hour fcst:\n3:200:d=2026122712:DPT:2 m above ground:6 hour fcst:\n';
 const fields=[['TMP','2 m above ground'],['DPT','2 m above ground'],['VGRD','10 m above ground']];
 assert.deepEqual(c.missingIndexFields(index,fields,3),fields.slice(1));assert.deepEqual(c.missingIndexFields('1:0:d=2026122712:TMP:2 m above ground:anl:',[fields[0]],0),[]);
});
