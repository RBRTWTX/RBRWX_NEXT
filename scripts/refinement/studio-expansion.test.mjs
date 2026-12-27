import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
function load(file){const exports={};const code=ts.transpileModule(fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,require);return exports;}
const {relativeBox,absoluteBox,nudgeBox}=load('src/broadcast-graphics/editorAlignment.ts');
const {editAssetTags,starterTemplate,resolveAssetTemplate}=load('src/broadcast-graphics/assetAssignments.ts');
const {runBatchExport}=load('src/broadcast-host/batchExport.ts');
const {normalizeNativeSample,profileCsv,PROFILE_LIMIT,PROFILE_INTERVAL_MS}=load('src/broadcast-host/performanceProfile.ts');
test('relative object geometry preserves position and size across coordinate systems',()=>{
 const frame={width:1920,height:1080},box={x:480,y:270,w:960,h:540};
 assert.deepEqual(relativeBox(box,frame),{x:25,y:25,w:50,h:50});assert.deepEqual(absoluteBox(relativeBox(box,frame),frame),box);
 assert.deepEqual(nudgeBox({...relativeBox(box,frame),id:'keep'},99,-99),{x:50,y:0,w:50,h:50,id:'keep'});
});
test('bulk asset metadata deduplicates, preserves unrelated paths and removes only chosen tags',()=>{
 const tags={a:['weather'],b:['logos'],other:['keep']},next=editAssetTags(tags,['a','b'],' WEATHER, severe, Severe ');
 assert.deepEqual(next,{a:['weather','severe'],b:['logos','weather','severe'],other:['keep']});
 assert.deepEqual(editAssetTags(next,['a'],'weather',true).a,['severe']);assert.deepEqual(tags.a,['weather']);
});
test('starter templates remain manual, bind only real fields and use safe missing labels',()=>{
 const t=starterTemplate('test','Observed conditions');assert.equal(t.trigger,'manual');assert.equal(t.design,'composition');
 const resolved=resolveAssetTemplate(t,{'observed-temperature':'72°F',location:'Test'});assert.equal(resolved.layers[1].text,'72°F');assert.equal(resolved.layers[2].text,'Unavailable');
 t.layers[0]={...t.layers[0],letterCase:'upper',prefix:'At '};assert.equal(resolveAssetTemplate(t,{location:'Test'}).layers[0].text,'At TEST');
 assert.equal(resolveAssetTemplate(t,{}).layers[0].text,'Unavailable');
});
test('batch sends each unique size serially, keeps error results, and honors cancellation',async()=>{
 const sizes=[{name:'A',width:1080,height:1080},{name:'duplicate',width:1080,height:1080},{name:'B',width:1080,height:1350},{name:'C',width:1080,height:1920}];let active=0,stop=false;const seen=[];
 const results=await runBatchExport(sizes,async s=>{assert.equal(active++,0);await Promise.resolve();active--;if(s.name==='B')throw Error('Layout overflow');return s.name+'.png';},()=>stop,r=>{seen.push(r);if(r.size.name==='B')stop=true;});
 assert.deepEqual(results.map(r=>[r.size.name,r.status]),[['A','saved'],['B','failed']]);assert.equal(results[1].message,'Layout overflow');assert.deepEqual(results,seen);
});
test('native samples do not interpret missing or invalid counters as zero; local CSV is bounded and safe',()=>{
 const native=normalizeNativeSample({cpuPercent:0,gpuPercent:101,memoryUsedBytes:Infinity,appMemoryBytes:500});assert.equal(native.cpuPercent,0);assert.equal(native.gpuPercent,null);assert.equal(native.memoryUsedBytes,null);assert.equal(native.appMemoryBytes,500);
 assert.equal(PROFILE_LIMIT*PROFILE_INTERVAL_MS,12*60*60*1000);
 const csv=profileCsv([{time:'2026-12-27',scene:'=unsafe',mapHealth:'ready',visible:true,fps:60,frameMs:16,longTasks:0,jsHeapBytes:null,assetCacheBytes:100,native,nativeTime:null,nativeStatus:'partial'}]);assert.ok(csv.includes('"\'=unsafe"'));assert.ok(csv.includes('"500"'));assert.ok(csv.includes('""'));
});
test('native diagnostics command registered, fixed script and bounded execution',()=>{
 const native=fs.readFileSync(new URL('../../src-tauri/src/diagnostics.rs',import.meta.url),'utf8'),lib=fs.readFileSync(new URL('../../src-tauri/src/lib.rs',import.meta.url),'utf8'),ps=fs.readFileSync(new URL('../../src-tauri/src/diagnostics.ps1',import.meta.url),'utf8');
 assert.match(lib,/diagnostics::native_diagnostics/);assert.match(native,/include_str!\("diagnostics.ps1"\)/);assert.match(native,/from_secs\(12\)/);assert.match(ps,/Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine/);assert.match(ps,/WorkingSetPrivate/);
});
