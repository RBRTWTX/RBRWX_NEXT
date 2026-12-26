import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const ts=require('../broadcast/vendor/typescript/typescript.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-cp3-fire-'));
for(const name of ['providers','forecastComposition','futurecast','gfs','fireWeather']){
 const source=new URL(`../../src/synoptic/${name}.ts`,import.meta.url);
 const compiled=ts.transpileModule(fs.readFileSync(source,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 fs.writeFileSync(path.join(dir,`${name}.js`),compiled);
}
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const {selectFireWeatherProduct,normalizeFireWeatherPayload,FIRE_WEATHER_SOURCE}=require(path.join(dir,'fireWeather.js'));
const {vectorPayload}=require(path.join(dir,'providers.js'));
const product={id:'spc-fire',title:'SPC Fire Weather Outlook',family:'severe',kind:'arcgis',source:'NOAA / SPC',ageMinutes:1440};
const polygon={type:'Polygon',coordinates:[[[-101,30],[-99,30],[-99,32],[-101,30]]]};

test('Fire Weather uses one scene and selects only the official Day 1 or Day 2 sublayers',()=>{
 assert.equal(selectFireWeatherProduct(product,1).match,'^Day 1 Outlook(?: Dry Thunderstorm)?$');
 assert.equal(selectFireWeatherProduct(product,2).match,'^Day 2 Outlook(?: Dry Thunderstorm)?$');
 assert.equal(selectFireWeatherProduct(product,1).service,FIRE_WEATHER_SOURCE);
 assert.equal(selectFireWeatherProduct(product,2).ageMinutes,2880);
 assert.equal(product.match,undefined,'product catalog must remain unchanged');
 for(const day of [0,3,99])assert.throws(()=>selectFireWeatherProduct(product,day),/Only SPC/);
});

test('Official fire weather codes and colors are retained without invented risk',()=>{
 const features=[
  {type:'Feature',geometry:polygon,properties:{DN:5,_layer:'Day 1 Outlook',_color:'#e69800'}},
  {type:'Feature',geometry:polygon,properties:{DN:8,_layer:'Day 1 Outlook',_color:'#ff0000'}},
  {type:'Feature',geometry:polygon,properties:{DN:10,_layer:'Day 1 Outlook',_color:'#e600a9'}},
  {type:'Feature',geometry:polygon,properties:{DN:5,_layer:'Day 1 Outlook Dry Thunderstorm',_color:'#732600'}},
  {type:'Feature',geometry:polygon,properties:{DN:8,_layer:'Day 1 Outlook Dry Thunderstorm',_color:'#ff0000'}},
  {type:'Feature',geometry:polygon,properties:{DN:10,_layer:'Day 1 Outlook Dry Thunderstorm',_color:'#ff0000'}},
  {type:'Feature',geometry:polygon,properties:{DN:0,_layer:'Day 1 Outlook',_color:'#000000'}},
 ];
 const input={data:{type:'FeatureCollection',features},time:100,expires:200,legend:[{label:'Elevated',color:'#e69800'}]};
 const result=normalizeFireWeatherPayload(input,1);
 assert.deepEqual(result.data.features.map(f=>f.properties._label),['Elevated','Critical','Extremely Critical','Isolated Dry Thunderstorms','Scattered Dry Thunderstorms']);
 assert.deepEqual(result.data.features.map(f=>f.properties._color),['#e69800','#ff0000','#e600a9','#732600','#ff0000']);
 assert.ok(result.data.features.every(f=>f.geometry===polygon));
 assert.deepEqual(result.legend,input.legend);
 assert.equal(result.expires,200);
 assert.equal(input.data.features.length,7);
 assert.equal(normalizeFireWeatherPayload({...input,data:{type:'FeatureCollection',features:[]}},2).data.features.length,0);
});

test('Official ArcGIS Day 1 + dry thunderstorm layers are loaded without Days 2-8',async()=>{
 const now=Date.now(),stamp=ms=>new Date(ms).toISOString().slice(0,16).replace(/[-T:]/g,'');
 const requests=[];
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async value=>{
  const url=String(value);
  if(url===`${FIRE_WEATHER_SOURCE}?f=json`)return Response.json({layers:[
   {id:0,name:'Day 1 Fire Weather Outlook',type:'Group Layer',subLayerIds:[1,2]},
   {id:1,name:'Day 1 Outlook',type:'Feature Layer',subLayerIds:null},
   {id:2,name:'Day 1 Outlook Dry Thunderstorm',type:'Feature Layer',subLayerIds:null},
   {id:4,name:'Day 2 Outlook',type:'Feature Layer',subLayerIds:null},
   {id:5,name:'Day 2 Outlook Dry Thunderstorm',type:'Feature Layer',subLayerIds:null},
  ]});
  const layer=/MapServer\/(\d+)(?:\?|\/query\?)/.exec(url)?.[1];
  if(!layer)throw Error('Unexpected request '+url);
  if(url.includes('/query?')){
   requests.push(Number(layer));
   const code=layer==='1'?8:5;
   return Response.json({type:'FeatureCollection',features:[{type:'Feature',geometry:polygon,properties:{dn:code,valid:stamp(now-3600000),expire:stamp(now+12*3600000),idp_filedate:now-7200000,objectid:Number(layer)}}]});
  }
  return Response.json({drawingInfo:{renderer:{field1:'dn',uniqueValueInfos:[{value:'5',label:'Elevated',symbol:{color:[230,152,0,255]}},{value:'8',label:'Critical',symbol:{color:[255,0,0,255]}}]}}});
 };
 try{
  const payload=await vectorPayload(selectFireWeatherProduct(product,1),new AbortController().signal);
  assert.deepEqual(requests.sort(),[1,2]);
  assert.equal(payload.data.features.length,2);
  assert.ok(payload.expires>now);
  const shown=normalizeFireWeatherPayload(payload,1);
  assert.deepEqual(shown.data.features.map(f=>f.properties._label).sort(),['Critical','Isolated Dry Thunderstorms']);
  assert.match(shown.note,/Day 1 Fire Weather Outlook/);
 }finally{globalThis.fetch=oldFetch}
});

test('SPC extended outlook DN=0 publication coordinates are not risk polygons',async()=>{
 const now=Date.now(),base='https://example.invalid/MapServer',original=globalThis.fetch;
 globalThis.fetch=async value=>{
  const url=String(value);
  if(url===base+'?f=json')return Response.json({layers:[{id:4,name:'Day 4 Probabilistic Outlook',type:'Feature Layer',subLayerIds:null}]});
  if(url.includes('/query?'))return Response.json({type:'FeatureCollection',features:[{type:'Feature',geometry:polygon,properties:{dn:0,issue:null,valid:null,expire:null,idp_filedate:now-60000}}]});
  return Response.json({drawingInfo:{renderer:{uniqueValueInfos:[]}}});
 };
 try{
  const out=await vectorPayload({id:'spc-day4',title:'SPC Day 4',family:'severe',kind:'arcgis',source:'NOAA / SPC',ageMinutes:1440,service:base,match:'^Day 4 Probabilistic Outlook$'},new AbortController().signal);
  assert.equal(out.data.features.length,0);assert.equal(out.time,now-60000);assert.equal(out.timeLabel,'PUBLISHED');assert.match(out.note,/no published severe-weather probability areas/);
 }finally{globalThis.fetch=original}
});
