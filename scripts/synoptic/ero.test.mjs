import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const ts=require('../broadcast/vendor/typescript/typescript.cjs');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-cp3-ero-'));
const source=fs.readFileSync(new URL('../../src/synoptic/ero.ts',import.meta.url),'utf8');
fs.writeFileSync(path.join(temp,'ero.cjs'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const {selectEroProduct,normalizeEroPayload,ERO_RISKS,ERO_SOURCE}=require(path.join(temp,'ero.cjs'));
process.on('exit',()=>fs.rmSync(temp,{recursive:true,force:true}));

const base={id:'wpc-ero',title:'WPC Excessive Rainfall Outlook',family:'severe',kind:'arcgis',source:'NOAA / WPC',ageMinutes:4320};

test('one WPC scene selects exactly one official Day 1, 2, or 3 layer',()=>{
  for(const day of [1,2,3]){
    const p=selectEroProduct(base,day);
    assert.equal(p.id,base.id);
    assert.equal(p.service,ERO_SOURCE);
    assert.equal(p.match,`^Excessive Rainfall Day ${day}$`);
    assert.equal(p.ageMinutes,day*1440);
  }
  assert.equal(base.match,undefined,'WPC selector must not mutate the catalog product');
  for(const day of [0,4,99,-1]) assert.throws(()=>selectEroProduct(base,day),/Only WPC/);
});

test('only official risk codes 1–4 render and NOAA geometry/colors are preserved',()=>{
  const geometry={type:'Polygon',coordinates:[[[-99,29],[-98,29],[-98,30],[-99,29]]]};
  const features=[0,1,2,3,4,5,NaN].map((dn,i)=>({type:'Feature',geometry,properties:{DN:dn,_color:'#00ff00',OBJECTID:i}}));
  const input={data:{type:'FeatureCollection',features},time:100,expires:200,legend:[{label:'Official category',color:'#00ff00'}]};
  const result=normalizeEroPayload(input,2);
  assert.deepEqual(result.data.features.map(f=>f.properties.DN),[1,2,3,4]);
  assert.deepEqual(result.data.features.map(f=>f.properties._label),Object.values(ERO_RISKS));
  assert.ok(result.data.features.every(f=>f.geometry===geometry));
  assert.ok(result.data.features.every(f=>f.properties._color==='#00ff00'));
  assert.equal(result.time,100);assert.equal(result.expires,200);
  assert.deepEqual(result.legend,input.legend);
  assert.equal(input.data.features.length,7,'The provider payload must be left unchanged');
});

test('no risk area never becomes a fabricated risk polygon',()=>{
 const output=normalizeEroPayload({data:{type:'FeatureCollection',features:[{type:'Feature',geometry:null,properties:{DN:0}}]},time:null,expires:null},1);
 assert.equal(output.data.features.length,0);
 assert.match(output.note,/no published risk polygons/);
});

test('the hazard is not mislabeled as rainfall totals',()=>{
 const output=normalizeEroPayload({data:{type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[]},properties:{DN:1}}]},time:100,expires:200},3);
 assert.match(output.note,/not a rainfall amount/);
});
