import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const ts=require('../broadcast/vendor/typescript/typescript.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-cp2-gfs-'));
let catalog=[];
let requests=[];
const providerStub='module.exports={keys: async (_bucket,prefix)=>{globalThis.__gfsRequests.push(prefix);return globalThis.__gfsCatalog.filter(key=>key.startsWith(prefix))}};';
fs.writeFileSync(path.join(dir,'providers.js'),providerStub);
const source=fs.readFileSync(new URL('../../src/synoptic/gfs.ts',import.meta.url),'utf8');
fs.writeFileSync(path.join(dir,'gfs.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const {gfsFrames,discoverGfs,checkGfsTime,GFS_MAX_RUN_AGE,GFS_BUCKET}=require(path.join(dir,'gfs.js'));
process.on('exit',()=>{delete globalThis.__gfsCatalog;delete globalThis.__gfsRequests;fs.rmSync(dir,{recursive:true,force:true});});
const start=Date.UTC(2026,10,15,12);
const key=(hour,run=start)=>{const d=new Date(run),date=d.toISOString().slice(0,10).replaceAll('-',''),cycle=String(d.getUTCHours()).padStart(2,'0');return `gfs.${date}/${cycle}/atmos/gfs.t${cycle}z.pgrb2.0p25.f${String(hour).padStart(3,'0')}`;};
const complete=(run=start)=>Array.from({length:17},(_,i)=>key(i*3,run));
const product={family:'futurecast'};

test('GFS uses published 0.25 degree GRIB files without mixing forecast cycles',()=>{
 const frames=gfsFrames([...complete(start-6*3600000),...complete(start)],start+2*3600000);
 assert.equal(frames.length,17);assert.equal(frames[0].runTime,start);assert.equal(frames[0].forecastHour,0);
 assert.equal(frames.at(-1).time,start+48*3600000);
 assert.equal(frames.at(-1).key,GFS_BUCKET+key(48));
});
test('GFS refuses incomplete 0-24 hour sets rather than inventing missing frames',()=>{
 assert.throws(()=>gfsFrames([0,3,6,12,15,18,21,24].map(hour=>key(hour)),start+3600000),/no complete/);
});
test('GFS may retain published later frames without manufacturing gaps',()=>{
 const frames=gfsFrames([...[0,3,6,9,12,15,18,21,24].map(h=>key(h)),key(30)],start+3600000);
 assert.deepEqual(frames.map(f=>f.forecastHour),[0,3,6,9,12,15,18,21,24,30]);
});
test('GFS excludes another grid, other forecast cycles, .idx and stale files',()=>{
 const extras=[key(3)+'.idx',key(3).replace('0p25','0p50'),key(3).replace('/12/','/06/'),key(51)];
 const frames=gfsFrames([...complete(),...extras],start+2*3600000);
 assert.equal(frames.length,17);
 assert.throws(()=>gfsFrames(complete(),start+GFS_MAX_RUN_AGE+1),/no complete/);
});
test('GFS validates both run and valid time against the decoded GRIB record',()=>{
 const frame=gfsFrames(complete(),start+3600000)[2];
 assert.doesNotThrow(()=>checkGfsTime(frame,start,start+6*3600000,start+3600000));
 assert.throws(()=>checkGfsTime(frame,start,start+3*3600000,start+3600000),/mismatch/);
 assert.throws(()=>checkGfsTime(frame,start+3600000,frame.time,start+3600000),/mismatch/);
 assert.throws(()=>checkGfsTime(frame,start,frame.time,start+GFS_MAX_RUN_AGE+1),/expired/);
});
test('GFS discovery selects latest complete cycle and exact NOAA prefix',async()=>{
 const previous=start-6*3600000;
 globalThis.__gfsCatalog=[...complete(previous),...[0,3].map(h=>key(h,start))];globalThis.__gfsRequests=[];
 const frames=await discoverGfs(new AbortController().signal,start+3600000);
 assert.equal(frames[0].runTime,previous);
 assert.deepEqual(globalThis.__gfsRequests,[
  'gfs.20261115/12/atmos/gfs.t12z.pgrb2.0p25.f',
  'gfs.20261115/06/atmos/gfs.t06z.pgrb2.0p25.f'
 ]);
});
test('GFS forecast discovery returns unavailability, never placeholder data',async()=>{
 globalThis.__gfsCatalog=[];globalThis.__gfsRequests=[];
 await assert.rejects(discoverGfs(new AbortController().signal,start+3600000),/no complete recent/);
});
