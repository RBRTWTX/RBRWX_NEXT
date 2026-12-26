import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
const transpile=(file,dependencies={})=>{
 const exports={};const source=fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('exports','require',compiled)(exports,name=>Object.hasOwn(dependencies,name)?dependencies[name]:require(name));return exports;
};
const model=transpile('src/synoptic/model.ts'),composition=transpile('src/synoptic/forecastComposition.ts'),palette=transpile('src/synoptic/palette.ts',{'./forecastComposition':composition});
const {gridWeatherKey}=transpile('src/synoptic/titleKeys.ts',{'./model':model,'./palette':palette,'./forecastComposition':composition});
const {analyzedObjects}=transpile('src/synoptic/contours.ts');
const current=transpile('src/current-weather/model.ts'), observations=transpile('src/current-weather/observations.ts');
const {temperatureFeatures}=transpile('src/current-weather/TemperatureOverlay.tsx',{'./observations':observations,'./model':current});
const counties=transpile('src/map/censusCounties.ts',{'./broadcastMapContract':{BROADCAST_PROVIDERS:{censusCountyLayer:'https://example.test/counties'}}});
const bounds=(west,south,east,north)=>({getWest:()=>west,getSouth:()=>south,getEast:()=>east,getNorth:()=>north});
test('all numerical model temperature scenes use exact renderer stops and numeric labels from their grid',()=>{
 for(const product of model.PRODUCTS.filter(p=>p.kind==='grid' && ['°F','°F Δ'].includes(p.units))){
  const key=gridWeatherKey(product);assert.ok(key);
  for(const stop of palette.stops(product))assert.ok(key.gradient.includes(stop.color));
  const data=analyzedObjects(new Float32Array(300*180).fill(32),300,180,[-101,26,-95,32],[],'°');
  assert.ok(data.features.length>0);assert.ok(data.features.every(f=>f.properties._label==='32°'&&f.geometry.type==='Point'));
 }
 assert.equal(gridWeatherKey(model.PRODUCTS.find(p=>p.id==='mrms-type')),undefined,'category data must not be represented by a continuous gradient');
 assert.equal(analyzedObjects(new Float32Array(300*180).fill(NaN),300,180,[-101,26,-95,32],[],'°').features.length,0);
});
test('overlay excludes expired, future, missing and non-finite observed temperatures; retains zero Celsius',()=>{
 const now=Date.now(),sample={id:'KCVB',lng:-98.8,lat:29.4,time:now,temperature:0};
 const data=temperatureFeatures([sample,{...sample,temperature:null},{...sample,temperature:NaN},{...sample,time:now-10800001},{...sample,time:now+600001}],now);
 assert.equal(data.features.length,1);assert.equal(data.features[0].properties.label,'32°');
});
test('county coverage starts at regional/national zoom and detail-specific cache keys differ',()=>{
 const b=bounds(-105,25,-90,38);
 assert.equal(counties.countyViewportKey(b,2.5),'hidden');
 assert.notEqual(counties.countyViewportKey(b,3.6),'hidden');
 assert.notEqual(counties.countyViewportKey(b,3.6),counties.countyViewportKey(b,8.2));
});
test('Census county fetch requests stable bounded pagination, merges unique county geometry and labels',async()=>{
 const original=globalThis.fetch, offsets=[];
 try{
  globalThis.fetch=async url=>{
   const q=new URL(url).searchParams, offset=Number(q.get('resultOffset'));offsets.push(offset);
   assert.equal(q.get('orderByFields'),'OBJECTID ASC');assert.ok(Number(q.get('maxAllowableOffset'))>0);
   const n=offset===0?500:2;
   return new Response(JSON.stringify({type:'FeatureCollection',features:Array.from({length:n},(_,i)=>({type:'Feature',geometry:{type:'Polygon',coordinates:[[[-98,29],[-97,29],[-97,30],[-98,29]]]},properties:{GEOID:String(offset+i),BASENAME:'County',INTPTLAT:'29.2',INTPTLON:'-98.1'}}))}));
  };
  const data=await counties.fetchCensusCounties(bounds(-99,28,-97,30),3.6,new AbortController().signal);
  assert.equal(data.boundaries.features.length,502);assert.equal(data.labels.features.length,502);assert.deepEqual(offsets,[0,500]);
 }finally{globalThis.fetch=original;}
});

test('bundled Census overview has complete unique official county identifiers',()=>{
 const overview=JSON.parse(fs.readFileSync('src/map/censusCountiesOverview.json','utf8'));
 const parsed=counties.parseCountyCollection(overview);
 assert.equal(parsed.boundaries.features.length,3235);
 assert.equal(new Set(parsed.boundaries.features.map(f=>f.properties.GEOID)).size,3235);
 assert.ok(parsed.boundaries.features.some(f=>f.properties.GEOID==='48029'));
 assert.ok(parsed.boundaries.features.some(f=>f.properties.GEOID==='06037'));
 assert.ok(parsed.boundaries.features.some(f=>f.properties.GEOID==='36061'));
});
