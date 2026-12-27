import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),root=fileURLToPath(new URL('../../src/',import.meta.url)),cache=new Map();
function load(file){const absolute=path.resolve(root,file);if(cache.has(absolute))return cache.get(absolute);const exports={};cache.set(absolute,exports);const code=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,s=>s.startsWith('.')?load(path.resolve(path.dirname(absolute),s+'.ts')):require(s));return exports;}
const a=load('modules/radar/analysis.ts');
const time=Date.UTC(2026,11,27,12,0,0);
test('MRMS preserves legitimate negatives and zeroes while excluding documented sentinels',()=>{
 const read=(id,v,i=0)=>a.radarReading(a.RADAR_FIELDS[id][i],v,time);
 assert.equal(read('mrms-reflectivity',-10).value,-10);assert.equal(read('mrms-reflectivity',-99).value,null);assert.equal(read('mrms-reflectivity',-999).value,null);
 assert.ok(Math.abs(read('mrms-qpe1',25.4).value-1)<1e-10);assert.equal(read('mrms-qpe1',0).value,0);assert.equal(read('mrms-qpe1',-3).value,null);
 assert.equal(read('mrms-shear',-2).value,-.002);assert.match(read('mrms-shear',0).detail,/indistinguishable/);assert.equal(read('mrms-type',96).detail,'Tropical convective rain');
 assert.match(read('mrms-type',2).detail,/unrecognized/);assert.ok(Math.abs(read('mrms-tops',10).value-32.8084)<1e-10);
});
const key=field=>'https://noaa-mrms-pds.s3.amazonaws.com/CONUS/'+field+'/20261227/MRMS_'+field+'_20261227-120000.grib2.gz';
test('query requires the exact source object, unexpired frame and paired time',()=>{
 const p={time,expires:time+60000,image:'captured',coordinates:[[-100,40],[-90,40],[-90,30],[-100,30]],rasterRecipe:{kind:'grid',product:{id:'mrms-tracks',family:'mrms'},frame:{key:key('RotationTrack60min_00.50'),time,secondaryKey:key('MESH_Max_60min_00.50'),secondaryTime:time}}};
 assert.equal(a.queryFrames('mrms-tracks',p,time).length,2);assert.throws(()=>a.queryFrames('mrms-hail',p,time),/No current/);assert.throws(()=>a.queryFrames('mrms-tracks',p,time+60001),/No current/);
 assert.equal(a.radarObjectKey(key('MESH_00.50'),'MESH_00.50',time),true);assert.equal(a.radarObjectKey(key('MESH_00.50')+'?bad=1','MESH_00.50',time),false);
 p.rasterRecipe.frame.secondaryTime=time-360000;assert.throws(()=>a.queryFrames('mrms-tracks',p,time),/matched/);
 assert.equal(a.insideCapturedGrid(p,35,-95),true);assert.equal(a.insideCapturedGrid(p,29,-95),false);
});
test('regular grid supports both scan axes, wrapped longitude, and rejects excessive grids',()=>{
 const b=new Uint8Array(72),v=new DataView(b.buffer);v.setUint32(6,9);v.setUint32(30,3);v.setUint32(34,3);v.setUint32(38,1);v.setUint32(42,1000000);v.setUint32(46,40000000);v.setUint32(50,260000000);v.setUint32(63,1000000);v.setUint32(67,1000000);
 let grid=a.regularGrid(b);assert.equal(grid.index(39,-99),4);assert.equal(grid.index(40,-100.1),0);assert.equal(grid.index(20,-99),-1);
 v.setUint8(71,192);grid=a.regularGrid(b);assert.equal(grid.index(41,-101),4);v.setUint8(71,1);assert.throws(()=>a.regularGrid(b),/Unsupported/);
 v.setUint8(71,0);v.setUint32(30,90000000);assert.throws(()=>a.regularGrid(b),/oversized/);
});
