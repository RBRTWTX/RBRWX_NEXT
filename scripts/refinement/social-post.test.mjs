import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),exports={};
new Function('exports',ts.transpileModule(fs.readFileSync(new URL('../../src/broadcast-host/socialPostLayout.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports);
const {layoutPost,defaultPostLayout,postBox,boxPixels,POST_LAYOUTS,readPostPresets}=exports;
test('every optional output arrangement reserves the attached header, fits the page and keeps both panels separate',()=>{
 for(const [width,height] of [[1920,1080],[1080,1080],[1080,1350],[1080,1920],[1200,630],[480,3840],[3840,480]])for(const id of POST_LAYOUTS.map(p=>p.id).filter(id=>id!=='as-is'&&id!=='custom'))for(const share of [35,61,75]){
  const result=layoutPost({...defaultPostLayout(),id,share},14,width/height),{media,panel}=result;
  for(const b of [media,panel]){assert.ok(b.x>=0&&b.y>=15.5&&b.x+b.w<=100.0001&&b.y+b.h<=100.0001);const px=boxPixels(b,{width,height});assert.ok(px.width>0&&px.height>0);}
  assert.ok(media.x+media.w<=panel.x||panel.x+panel.w<=media.x||media.y+media.h<=panel.y||panel.y+panel.h<=media.y,'panels overlap');
 }
 assert.deepEqual(layoutPost(defaultPostLayout(),0).media,{x:0,y:0,w:100,h:100});
 assert.ok(layoutPost({...defaultPostLayout(),id:'report'},65).headerLimited);
});
test('custom media and details boxes clamp to the page',()=>{
 assert.deepEqual(postBox({x:99,y:-4,w:50,h:101}),{x:50,y:0,w:50,h:100});
 assert.deepEqual(postBox({x:NaN,y:Infinity,w:NaN,h:0}),{x:0,y:0,w:50,h:8});
});
test('saved layouts validate dimensions, deduplicate names, and never preserve post copy',()=>{
 const layout={...defaultPostLayout(),id:'report',details:{summary:'TIME SENSITIVE'}};
 const values=readPostPresets([{name:'Briefing',width:1080,height:1350,layout},{name:'Briefing',width:1200,height:675,layout},{name:'invalid',width:0,height:1350,layout}]);
 assert.equal(values.length,1);assert.equal(values[0].layout.id,'report');assert.ok(!('details' in values[0].layout));assert.ok(!JSON.stringify(values).includes('TIME SENSITIVE'));
});
