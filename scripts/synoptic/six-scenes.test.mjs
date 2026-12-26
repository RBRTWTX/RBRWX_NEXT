import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-cp3-six-'));
for(const name of ['model','providers','forecastComposition','futurecast','gfs','hazards','palette','thermodynamics']){
 const source=fs.readFileSync(new URL(`../../src/synoptic/${name}.ts`,import.meta.url),'utf8');
 fs.writeFileSync(path.join(dir,`${name}.js`),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
}
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const {PRODUCTS}=require(path.join(dir,'model.js'));
const {probSevereFilename,parseProbSevere,parseHmsKml}=require(path.join(dir,'hazards.js'));
const {feelsLikeF}=require(path.join(dir,'thermodynamics.js'));
const {gridBytes,gridFrames}=require(path.join(dir,'providers.js'));
const {colorFor,legendFor}=require(path.join(dir,'palette.js'));
const byId=id=>PRODUCTS.find(p=>p.id===id);

test('six and only six new CP3 scenes have distinct product IDs and NOAA sources',()=>{
 const ids=['wildfires-smoke','probsevere','mrms-tracks','rtma-temp-change','hrrr-clouds','hrrr-feels-like'];
 assert.equal(new Set(PRODUCTS.map(p=>p.id)).size,PRODUCTS.length);
 for(const id of ids){assert.ok(byId(id),id);assert.match(byId(id).source,/NOAA/);}
 assert.equal(byId('hrrr-clouds').field,'TCDC');
 assert.equal(byId('hrrr-feels-like').field,'FEELS');
 assert.equal(byId('rtma-temp-change').field,'TMP24');
 assert.equal(byId('mrms-tracks').field,'RotationTrack60min_00.50');
});
test('ProbSevere chooses latest file by UTC name and refuses stale guidance',()=>{
 const now=Date.UTC(2026,10,27,12),latest=probSevereFilename('MRMS_PROBSEVERE_20261127_115800.json\nMRMS_PROBSEVERE_20261127_120000.json');
 assert.equal(latest.time,now);
 assert.equal(latest.filename,'MRMS_PROBSEVERE_20261127_120000.json');
 const polygon={type:'Polygon',coordinates:[[[-98,32],[-97,32],[-97,33],[-98,32]]]};
 const raw={type:'FeatureCollection',validTime:'20261127_120000 UTC',features:[{type:'Feature',geometry:polygon,models:{probsevere:{PROB:'65'},probtor:{PROB:'24'},probhail:{PROB:'42'},probwind:{PROB:'19'}},properties:{storm_id:15}}]};
 const result=parseProbSevere(raw,now,now+60000);
 assert.equal(result.data.features.length,2);
 assert.equal(result.data.features[0].properties.probSevere,65);
 assert.equal(result.data.features[0].properties.probTor,24);
 assert.equal(result.expires,now+12*60000);
 assert.deepEqual(result.data.features[0].geometry,polygon);
 assert.throws(()=>parseProbSevere(raw,now,now+12*60000+1),/stale/);
 assert.throws(()=>parseProbSevere({...raw,validTime:'20261127_100000 UTC'},now,now),/disagrees/);
 assert.equal(parseProbSevere({...raw,features:[]},now,now).data.features.length,0,'empty official storms are not filled in');
});
test('NOAA heat-index and wind-chill formulas require correct thresholds and data',()=>{
 assert.equal(feelsLikeF(72,60,5),72);
 assert.ok(Math.abs(feelsLikeF(32,50,10)-23.7)<1);
 assert.ok(feelsLikeF(95,70,3)>110);
 assert.ok(Number.isNaN(feelsLikeF(86,102,4)));
 assert.ok(Number.isNaN(feelsLikeF(86,50,-1)));
});
test('temperature-change diverging palette keeps warming, no-change and cooling distinct',()=>{
 const temp=byId('rtma-temp-change');
 assert.notDeepEqual(colorFor(temp,-15),colorFor(temp,15));
 assert.notDeepEqual(colorFor(temp,0),colorFor(temp,15));
 assert.equal(colorFor(byId('hrrr-clouds'),0),null);
 assert.ok(colorFor(byId('hrrr-clouds'),95));
 assert.equal(legendFor(byId('mrms-tracks')).length,3);
});
test('feels-like GRIB fetches exactly TMP/RH/UGRD/VGRD bounded records',async()=>{
 const old=globalThis.fetch,requests=[];
 const idx=['1:0:d:TMP:2 m above ground:x','2:10:d:RH:2 m above ground:x','3:20:d:UGRD:10 m above ground:x','4:30:d:VGRD:10 m above ground:x','5:40:d:PRES:surface:x'].join('\n');
 globalThis.fetch=async (_url,options)=>{if(String(_url).endsWith('.idx'))return new Response(idx);requests.push(options.headers.Range);return new Response(new Uint8Array(10),{status:206});};
 try{
  const bytes=await gridBytes(byId('hrrr-feels-like'),{key:'https://fixture.example/forecast.grib2',time:Date.now()},new AbortController().signal);
  assert.equal(bytes.byteLength,40);assert.deepEqual(requests.sort(),['bytes=0-9','bytes=10-19','bytes=20-29','bytes=30-39'].sort());
 }finally{globalThis.fetch=old;}
});
test('composite forecast refuses a missing humidity component rather than displaying temperature',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>new Response('1:0:d:TMP:2 m above ground:x\n2:10:d:UGRD:10 m above ground:x');
 try{await assert.rejects(gridBytes(byId('hrrr-feels-like'),{key:'https://fixture.example/forecast.grib2',time:Date.now()},new AbortController().signal),/lacks RH/);}finally{globalThis.fetch=old;}
});
test('24-hour temperature requires a real matching RTMA frame; rotation tracks need two MRMS fields',async()=>{
 const oldFetch=globalThis.fetch,oldParser=globalThis.DOMParser,oldNow=Date.now,now=Date.UTC(2026,10,27,13,0),today=new Date(now).toISOString().slice(0,10).replaceAll('-','');
 Date.now=()=>now;
 globalThis.DOMParser=class {parseFromString(xml){return {querySelector:()=>null,getElementsByTagName:name=>{if(name==='Key')return [...xml.matchAll(/<Key>(.*?)<\/Key>/g)].map(m=>({textContent:m[1]}));return [];}};}};
 globalThis.fetch=async url=>{const u=new URL(url),prefix=u.searchParams.get('prefix')??'',type=u.host.includes('mrms')?'mrms':'rtma';let keys=[];
  if(type==='rtma'){
   const hour=new Date(now-60*60000).getUTCHours().toString().padStart(2,'0'),previousDate=new Date(now-25*3600000).toISOString().slice(0,10).replaceAll('-','');
   if(prefix.includes(today))keys=[`rtma2p5.${today}/rtma2p5.t${hour}z.2dvaranl_ndfd.grb2`];
   if(prefix.includes(previousDate))keys=[`rtma2p5.${previousDate}/rtma2p5.t${hour}z.2dvaranl_ndfd.grb2`];
  }else if(prefix.includes('RotationTrack60min_00.50')||prefix.includes('MESH_Max_60min_00.50')){
   const p=prefix.includes('MESH_Max')?'MESH_Max_60min_00.50':'RotationTrack60min_00.50';
   const d=new Date(now-120000).toISOString().replace(/[-:T]/g,'');
   keys=[`CONUS/${p}/${today}/MRMS_${p}_${d.slice(0,8)}-${d.slice(8,14)}.grib2.gz`];
  }
  return new Response(`<ListBucketResult>${keys.map(k=>`<Key>${k}</Key>`).join('')}</ListBucketResult>`);
 };
 try{
  const frames=await gridFrames(byId('rtma-temp-change'),new AbortController().signal);
  assert.ok(frames.length>0&&frames.every(f=>f.secondaryKey&&f.time-f.secondaryTime===86400000));
  const tracks=await gridFrames(byId('mrms-tracks'),new AbortController().signal);
  assert.ok(tracks.length>0&&tracks.every(f=>f.secondaryKey?.includes('MESH_Max_60min')));
 }finally{globalThis.fetch=oldFetch;globalThis.DOMParser=oldParser;Date.now=oldNow;}
});
test('HMS KML rendering preserves fire detections and smoke density without invented perimeters',()=>{
 const old=globalThis.DOMParser;
 const placemark=(kind)=>({querySelector:s=>{const map=kind==='fire'?{'Point coordinates':'-99,35,0'}:{'outerBoundaryIs LinearRing coordinates':'-100,34 -99,34 -99,35 -100,34'};return map[s]?{textContent:map[s]}:null;},querySelectorAll:s=>s==='Polygon'&&kind==='smoke'?[{querySelector:()=>({textContent:'-100,34 -99,34 -99,35 -100,34'}),querySelectorAll:()=>[]}]:[]});
 globalThis.DOMParser=class {parseFromString(xml){return {querySelector:s=>s==='parsererror'?null:{},getElementsByTagName:()=>[placemark(xml)]};}};
 try{assert.equal(parseHmsKml('fire','fire').features[0].geometry.type,'Point');assert.equal(parseHmsKml('smoke','smoke').features[0].geometry.type,'Polygon');}finally{globalThis.DOMParser=old;}
});
