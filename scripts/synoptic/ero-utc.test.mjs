import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const ts=require('../broadcast/vendor/typescript/typescript.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-ero-utc-v2-'));
for(const name of ['providers','forecastComposition','futurecast','gfs','ero']){
 const file=new URL(`../../src/synoptic/${name}.ts`,import.meta.url);
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 fs.writeFileSync(path.join(dir,name+'.js'),compiled);
}
// Regression guard: verify that every relative runtime import was transpiled
// alongside the test fixture before executing providers.js. V2 omitted ./gfs.
for(const name of ['providers','futurecast','gfs','ero']){
 const compiled=fs.readFileSync(path.join(dir,name+'.js'),'utf8');
 for(const [,required] of compiled.matchAll(/require\(["'](\.[^"']+)["']\)/g)){
  const dependency=path.resolve(dir,required+'.js');
  assert.ok(fs.existsSync(dependency),`${name}.js missing fixture dependency ${required}`);
 }
}
const {wpcEroUtcTime,vectorPayload,timestamp}=require(path.join(dir,'providers.js'));
const {selectEroProduct,normalizeEroPayload}=require(path.join(dir,'ero.js'));
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const base={id:'wpc-ero',title:'WPC Excessive Rainfall Outlook',family:'severe',kind:'arcgis',source:'NOAA / WPC',ageMinutes:4320};
const iso=n=>new Date(n).toISOString();
const utcString=n=>iso(n).slice(0,19).replace('T',' ');
function stubFetch(features){
 const saved=globalThis.fetch;
 globalThis.fetch=async url=>{
  const u=String(url);
  if(u.includes('/query?'))return Response.json({type:'FeatureCollection',features});
  if(u.includes('/0?f=json'))return Response.json({drawingInfo:{renderer:{field1:'dn',uniqueValueInfos:[{value:'1',label:'Marginal (At Least 5%)',symbol:{color:[56,168,0,255]}}]}}});
  if(u.includes('?f=json'))return Response.json({layers:[{id:0,name:'Excessive Rainfall Day 1',type:'Feature Layer',subLayerIds:null}]});
  throw Error('Unexpected fixture request '+u);
 };
 return ()=>{globalThis.fetch=saved};
}
const polygon={type:'Polygon',coordinates:[[[-100,30],[-98,30],[-98,32],[-100,30]]]};

// These match the official WPC ArcGIS field names and a 19-character UTC date.
test('WPC 19-character timestamps are UTC, not Central workstation time',()=>{
 const expected=Date.UTC(2026,10,15,16,32);
 for(const text of ['2026-11-15 16:32:00','2026/11/15 16:32:00','11/15/2026 16:32:00','2026-11-15T16:32:00Z','2026-11-15 16:32:00 UTC']){
  assert.equal(wpcEroUtcTime(text),expected,text);
 }
 assert.equal(wpcEroUtcTime('2026-02-30 16:32:00'),null);
 assert.equal(wpcEroUtcTime('invalid'),null);
 assert.equal(wpcEroUtcTime(''),null);
 assert.equal(timestamp('202609280100'),Date.UTC(2026,8,28,1),'existing NOAA timestamp path still present');
});

test('current ERO issuance renders and uses official valid start and end, not issuance time',async()=>{
 const now=Date.now(),issued=now-3*3600000,start=now-2*3600000,end=now+18*3600000;
 const fixture=[{type:'Feature',geometry:polygon,properties:{objectid:1,dn:1,issue_time:utcString(issued),start_time:utcString(start),end_time:utcString(end)}}];
 const restore=stubFetch(fixture);
 try{
  const response=await vectorPayload(selectEroProduct(base,1),new AbortController().signal);
  assert.equal(response.data.features.length,1);
  assert.equal(response.time,Math.floor(start/1000)*1000);
  assert.equal(response.expires,Math.floor(end/1000)*1000);
  assert.equal(response.data.features[0].properties._color,'#38a800');
  const normalized=normalizeEroPayload(response,1);
  assert.equal(normalized.data.features[0].properties._label,'Marginal (at least 5%)');
  assert.match(normalized.note,/Valid .* to .*Z/);
  assert.match(normalized.note,/Issued .*Z/);
 }finally{restore()}
});

test('only latest published valid issuance is rendered when WPC layers overlap',async()=>{
 const now=Date.now(),validStart=utcString(now-3600000),validEnd=utcString(now+18*3600000);
 const fixture=[
  {type:'Feature',geometry:polygon,properties:{objectid:1,dn:1,issue_time:utcString(now-8*3600000),start_time:validStart,end_time:validEnd}},
  {type:'Feature',geometry:polygon,properties:{objectid:2,dn:2,issue_time:utcString(now-2*3600000),start_time:validStart,end_time:validEnd}},
 ];
 const restore=stubFetch(fixture);
 try{
  const data=await vectorPayload(selectEroProduct(base,1),new AbortController().signal);
  assert.deepEqual(data.data.features.map(f=>f.properties.OBJECTID),[2]);
 }finally{restore()}
});

test('expired ERO outlook is rejected instead of broadcasting old risk polygons',async()=>{
 const now=Date.now();
 const fixture=[{type:'Feature',geometry:polygon,properties:{dn:1,issue_time:utcString(now-30*3600000),start_time:utcString(now-28*3600000),end_time:utcString(now-3*3600000)}}];
 const restore=stubFetch(fixture);
 try{await assert.rejects(vectorPayload(selectEroProduct(base,1),new AbortController().signal),/no current published issuance and valid interval/)}finally{restore()}
});

test('WPC source with no matching risk polygons does not invent a risk area',async()=>{
 const now=Date.now(),fixture=[{type:'Feature',geometry:polygon,properties:{dn:0,issue_time:utcString(now-2*3600000),start_time:utcString(now-3600000),end_time:utcString(now+18*3600000)}}];
 const restore=stubFetch(fixture);
 try{
  const data=normalizeEroPayload(await vectorPayload(selectEroProduct(base,1),new AbortController().signal),1);
  assert.deepEqual(data.data.features,[]);
  assert.match(data.note,/no published risk polygons/);
 }finally{restore()}
});
