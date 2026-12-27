import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
function moduleFrom(file,mocks={}){
 const exports={};const source=fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8').replaceAll('import.meta.url','"file:///mock"');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',js)(exports,id=>mocks[id]??{});return exports;
}
const raster=moduleFrom('src/current-weather/public-imagery-raster.ts');
const {covers,rasterCoordinates,coordinatesBounds,reframeWms,rasterSize,rememberRaster,forgetRaster,rasterRecipe}=raster;
const original=[-106,26,-91,34],expanded=[-106,21,-91,39];
test('coverage is geographic, preserves source recipes by map and releases removed images',()=>{
 assert.equal(covers(original,expanded),false);assert.equal(covers(expanded,original),true);
 assert.deepEqual(coordinatesBounds(rasterCoordinates(original)),original);
 const a={},b={},recipe={kind:'wms',request:'https://example.invalid/'};
 rememberRaster(a,'weather',recipe);assert.equal(rasterRecipe(a,'weather'),recipe);assert.equal(rasterRecipe(b,'weather'),undefined);forgetRaster(a,'weather');assert.equal(rasterRecipe(a,'weather'),undefined);
 const size=rasterSize(expanded,800);assert.ok(size.height>size.width);assert.equal(size.height,800);
});
test('reframe changes only geographic extent and pixel size, never run, product or radar palette',()=>{
 const url=new URL('https://example.invalid/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=KEWX_SR_BREF&SRS=EPSG%3A3857&TIME=2026-12-26T19%3A00%3A00Z&STYLES=&SLD_BODY=custom&WIDTH=1920&HEIGHT=1080&BBOX=-1,-2,3,4');
 const result=new URL(reframeWms(url.href,expanded,700,800));
 for(const [key,value] of url.searchParams)if(!['BBOX','WIDTH','HEIGHT'].includes(key))assert.equal(result.searchParams.get(key),value,key);
 assert.equal(result.searchParams.get('WIDTH'),'700');assert.equal(result.searchParams.get('HEIGHT'),'800');assert.notEqual(result.searchParams.get('BBOX'),url.searchParams.get('BBOX'));
 url.searchParams.delete('TIME');assert.throws(()=>reframeWms(url.href,expanded,700,800),/fixed Mercator frame/);
});
function mapAt(init=expanded){let b=init,updates=[],vectors=[];return {getBounds:()=>({getWest:()=>b[0],getSouth:()=>b[1],getEast:()=>b[2],getNorth:()=>b[3]}),move:bounds=>b=bounds,updates,vectors,getSource:id=>id==='vectors'?{setData:data=>vectors.push(data)}:{updateImage:data=>updates.push(data)}};}
const frame={key:'exact-run-key',runTime:123,time:456,forecastHour:1},product={id:'hrrr-temperature',family:'futurecast'};
function gridHarness({mismatch=false}={}){
 const calls=[],vectors={type:'FeatureCollection',features:[]};
 class DecodeWorker{destroy(){}async run(input){calls.push(input);return {rgba:new Uint8ClampedArray(input.width*input.height*4),width:input.width,height:input.height,time:123,validTime:mismatch?999:456,data:vectors};}}
 const {ExportRasterSession,freezeRasters}=moduleFrom('src/broadcast-host/exportRaster.ts',{'../current-weather/public-imagery-raster':raster,'../synoptic/DecodeWorker':{DecodeWorker},'../synoptic/providers':{gridBytes:async(p,f)=>{calls.push([p,f]);return new ArrayBuffer(8);}}});
 const recipe={kind:'grid',product,frame,model:'hrrr',vectorSource:'vectors'};
 return {session:new ExportRasterSession([{id:'weather',bounds:original,recipe}]),calls,vectors,freezeRasters,ExportRasterSession};
}
test('expanded GRIB export retains captured run and valid time, refreshes numeric labels, caches bounded input',async()=>{
 const oldDocument=globalThis.document,oldImageData=globalThis.ImageData;globalThis.document={createElement:()=>({getContext:()=>({putImageData(){}})})};globalThis.ImageData=class{};
 const {session,calls,vectors}=gridHarness(),map=mapAt();
 try{assert.equal(await session.refresh(map),true);assert.deepEqual(calls[0],[product,frame]);assert.deepEqual(calls[1].bounds,expanded);assert.deepEqual(map.updates[0].coordinates,rasterCoordinates(expanded));assert.equal(map.vectors[0],vectors);
  await session.refresh(map);assert.equal(calls.length,2);map.move([-110,19,-88,41]);await session.refresh(map);assert.equal(calls.length,3);assert.deepEqual(calls[2].bounds,[-110,19,-88,41]);
 }finally{session.dispose();globalThis.document=oldDocument;globalThis.ImageData=oldImageData;}
});
test('refuses mismatched model time and nonexpandable source outside frozen area without touching the map',async()=>{
 const {session,ExportRasterSession}=gridHarness({mismatch:true}),map=mapAt();
 try{await assert.rejects(session.refresh(map),/different weather frame/);assert.equal(map.updates.length,0);}finally{session.dispose();}
 const unsupported=new ExportRasterSession([{id:'weather',bounds:original}]);try{await assert.rejects(unsupported.refresh(map),/Fit captured weather/);map.move(original);assert.equal(await unsupported.refresh(map),true);assert.equal(map.updates.length,0);}finally{unsupported.dispose();}
});
test('hidden staging rasters are not frozen into export documents',()=>{
 const {freezeRasters}=gridHarness(),map={},source={type:'image',coordinates:rasterCoordinates(original),url:'image'};
 const result=freezeRasters(map,{sources:{shown:source,pending:source,hidden:source},layers:[{type:'raster',source:'shown',paint:{'raster-opacity':1}},{type:'raster',source:'pending',paint:{'raster-opacity':0}},{type:'raster',source:'hidden',layout:{visibility:'none'}}]});
 assert.deepEqual(result.map(r=>r.id),['shown']);
});
test('QPF scene change resets the previous issuance before the new request completes',()=>{
 const model=moduleFrom('src/qpf/model.ts'),{QpfController}=moduleFrom('src/qpf/controller.ts',{'./model':model});
 const snapshots=[],q=new QpfController(s=>snapshots.push(s)),[first,second]=Object.keys(model.QPF_PRODUCTS);
 q.load=()=>Promise.resolve();q.select(first);q.snapshot={...q.snapshot,issueTime:'previous',validTime:'previous',message:'Loaded'};q.select(second);
 assert.equal(snapshots.at(-1).product,second);assert.equal(snapshots.at(-1).issueTime,null);assert.equal(snapshots.at(-1).validTime,null);
 q.destroy();
});
