import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
const read=f=>fs.readFileSync(new URL('../../'+f,import.meta.url),'utf8');
function moduleFrom(file,mocks){
 const exports={};
 const compiled=ts.transpileModule(read(file).replaceAll('import.meta.url','"file:///mock"'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',compiled)(exports,id=>mocks[id]??{});return exports;
}
const {PRODUCTS,emptyPack,defaults}=moduleFrom('src/synoptic/model.ts',{});
function harness(){
 let complete,discoverySignal,move;const calls=[];
 const providers={gridFrames:(_p,signal)=>{discoverySignal=signal;calls.push('discover');return new Promise(resolve=>{complete=resolve;});}};
 const {SynopticRuntime}=moduleFrom('src/synoptic/runtime.ts',{
  './model':{emptyPack},'./providers':providers,'./DecodeWorker':{DecodeWorker:class{destroy(){}}}
 });
 const map={on:(name,fn)=>{if(name==='moveend')move=fn;},off(){},getLayer(){return null;},getSource(){return null;}};
 const runtime=new SynopticRuntime(()=>{});
 runtime.connect(map);
 // Run the actual loadFrame guard before delegating a valid index to a mock
 // transport, which isolates timeline discovery from native raster decoding.
 const original=runtime.loadFrame.bind(runtime);
 runtime.loadFrame=async index=>{
  if(runtime.snapshot.frames[index]){calls.push('load:'+index);return;}
  return original(index);
 };
 return {runtime,calls,move:()=>move(),resolve:frames=>complete(frames),getSignal:()=>discoverySignal};
}
test('TAKE camera movement and premature frame controls cannot abort pending NOAA timeline discovery',async()=>{
 const {runtime,calls,move,resolve,getSignal}=harness();
 try{
  runtime.select(PRODUCTS.find(p=>p.id==='hrrr-temperature'),defaults());
  assert.equal(runtime.snapshot.status,'Discovering NOAA frames…');
  const signal=getSignal();
  move();await runtime.loadFrame(0);await new Promise(resolve=>setTimeout(resolve,500));
  assert.equal(signal.aborted,false);assert.deepEqual(calls,['discover']);assert.equal(runtime.snapshot.frames.length,0);
  resolve([{time:Date.now()+10000,key:'future',forecastHour:1}]);await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(calls,['discover','load:0']);assert.equal(runtime.snapshot.frames.length,1);
  move();await new Promise(resolve=>setTimeout(resolve,500));assert.deepEqual(calls,['discover','load:0','load:0']);
 }finally{runtime.disconnect();}
});
