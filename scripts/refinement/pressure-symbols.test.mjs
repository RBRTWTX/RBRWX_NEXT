import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(new URL('../../src/synoptic/pressurePresentation.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,require);
const {pressureBasis,pressureDiameter,normalizePressureStyle,visiblePressureCenter,pressureImageBounds,pressureLabelOffset,pressureLabelPositions}=exports;
test('pressure sizing is progressive, bounded, output-relative and user-adjustable',()=>{
 const d=pressureDiameter(1920,1080,3.6);
 assert.equal(d,96);assert.equal(d,pressureDiameter(1080,1920,3.6));assert.equal(d,pressureDiameter(1080,1080,3.6));
 assert.ok(pressureDiameter(1920,1080,8.3)>d);assert.ok(pressureDiameter(1920,1080,18)<d*1.5);assert.equal(pressureDiameter(1920,1080,3.6,1.5),144);
 assert.equal(normalizePressureStyle({high:'low-disc',low:'high-disc',scale:NaN,alignment:'other'}).high,'high-disc');
 assert.equal(normalizePressureStyle({high:'high-white',low:'low-metal',scale:100,alignment:'viewport'}).scale,1.8);
});
test('map-plane tangent preserves bearing and pitch rather than staying upright',()=>{
 const flat=([lon,lat])=>({x:lon,y:-lat}),pitch=([lon,lat])=>({x:lon,y:-lat*.45}),rot=([lon,lat])=>({x:lat*.45,y:lon});
 const a=pressureBasis(flat,[0,0],4),b=pressureBasis(pitch,[0,0],4),c=pressureBasis(rot,[0,0],4);
 assert.deepEqual(a,{a:1,b:0,c:0,d:1});assert.ok(Math.abs(b.d-.45)<.000001);assert.ok(Math.abs(c.b-1)<.000001&&Math.abs(c.c+.45)<.000001);
 assert.equal(pressureBasis(([lon,lat])=>({x:-lon,y:-lat}),[0,0],4),null);
 assert.equal(pressureBasis(([lon])=>({x:lon,y:0}),[0,0],4),null);
 assert.ok(pressureLabelOffset(b,96,24)<pressureLabelOffset(a,96,24));
});
test('round trip rejects far-side globe points while respecting wrapped longitude',()=>{
 assert.ok(visiblePressureCenter([179,40],{x:10,y:20},()=>({lng:-181,lat:40})));
 assert.equal(visiblePressureCenter([179,40],{x:10,y:20},()=>({lng:1,lat:-40})),false);
});
test('supplied image full canvases are preserved but visible bounds are evenly centered',()=>{
 for(const [dimensions,bounds] of [[[2048,2048],[177,239,1865,1810]],[[1423,1328],[115,59,1308,1252]],[[2048,2048],[64,188,1979,1859]]]){
  const v=pressureImageBounds(dimensions,bounds,96),k=v.width/dimensions[0];
  assert.ok(Math.abs(v.x+(bounds[0]+bounds[2])*k/2)<1e-8);assert.ok(Math.abs(v.y+(bounds[1]+bounds[3])*k/2)<1e-8);
  assert.ok(Math.abs(Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1])*k-96)<1e-8);
 }
});

test('adjacent pressure label chooses above rather than covering the next icon',()=>{
 const base={basis:{a:1,b:0,c:0,d:1},diameter:96,labelSize:24};
 const labels=pressureLabelPositions([{...base,id:'H',center:{x:100,y:100},label:'1024'},{...base,id:'L',center:{x:125,y:180},label:'1001'}],800,600);
 assert.ok(labels.get('H').y<0);assert.ok(labels.get('L').y>0);
});
test('managed artwork choice survives normalization and crowded symbols shrink in place',()=>{
 assert.equal(normalizePressureStyle({high:'asset:managed/pressure/custom.webp'}).high,'asset:managed/pressure/custom.webp');
 assert.equal(normalizePressureStyle({high:'asset:managed/pressure/../outside.png'}).high,'high-disc');
 const base={basis:{a:1,b:0,c:0,d:1},diameter:96,labelSize:24,label:'1024'};
 const items=[{...base,id:'a',center:{x:0,y:0}},{...base,id:'b',center:{x:65,y:0}},{...base,id:'c',center:{x:500,y:500}}];
 const placed=exports.fitPressureDensity(items);assert.deepEqual(placed.map(x=>x.center),items.map(x=>x.center));assert.ok(placed[0].diameter>=90&&placed[0].diameter<96);assert.equal(placed[2].diameter,96);
 const crowded=exports.fitPressureDensity([...items,{...base,id:"d",center:{x:35,y:0}}]);assert.ok(crowded[0].diameter>=72&&crowded[0].diameter<placed[0].diameter);
});
