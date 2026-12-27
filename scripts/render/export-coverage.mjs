import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';import path from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {encode} from 'fast-png';
const cacheDir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-coverage-'));
const server=await createServer({cacheDir,optimizeDeps:{include:['@azohra/meteo.grib','@azohra/meteo.j2k','fast-png']},server:{hmr:false,watch:null,host:'127.0.0.1',port:0}});await server.listen();
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.text().startsWith('GRIB fixture:'))console.log(m.text());});
 const image=encode({width:16,height:16,data:Uint8Array.from(Array.from({length:256},()=>[222,44,23,255]).flat()),channels:4});
 await page.route('**/fixture/wms?*',r=>{requests.push(new URL(r.request().url()));return r.fulfill({contentType:'image/png',body:Buffer.from(image)});});
 await page.route('**/coverage.html',r=>r.fulfill({contentType:'text/html',body:'<div id="live" style="width:1000px;height:360px"></div><div id="export" style="position:relative;width:540px;height:540px"></div><script type="module" src="/scripts/render/export-coverage.tsx"></script>'}));
 await page.goto(server.resolvedUrls.local[0]+'coverage.html');await page.waitForFunction(()=>typeof window.testCoverage==='function');
 const result=await page.evaluate(()=>window.testCoverage());console.log(JSON.stringify(result,null,2));
 assert.equal(result.originalUnchanged,true);assert.equal(result.expandedCoverage,true);assert.equal(result.beforeFull,false);assert.equal(result.afterFull,true);assert.equal(result.noProviderFit,true);assert.equal(result.outsideRejected,true);assert.equal(requests.length,1);
 assert.equal(requests[0].searchParams.get('TIME'),'2026-12-26T19:00:00Z');assert.equal(requests[0].searchParams.get('LAYERS'),'fixture');assert.equal(requests[0].searchParams.get('SLD_BODY'),'fixed-palette');assert.deepEqual(errors,[]);
 if(process.env.RBRWX_GRIB_FIXTURE){
  const bytes=fs.readFileSync(process.env.RBRWX_GRIB_FIXTURE);const ranges=[];
  await page.route('**/fixture/temperature.bin',r=>r.fulfill({contentType:'application/octet-stream',body:bytes}));
  await page.route('**/fixture/hrrr*.grib2.idx',r=>{const h=Number(/f(\d+)\.grib2/.exec(r.request().url())[1]);return r.fulfill({body:'1:0:d=2026122614:TMP:2 m above ground:'+h+' hour fcst:\n2:'+bytes.length+':next'});});
  await page.route('**/fixture/hrrr*.grib2',r=>{ranges.push(r.request().headers().range);return r.fulfill({status:206,contentType:'application/octet-stream',headers:{'content-range':'bytes 0-'+(bytes.length-1)+'/'+bytes.length},body:bytes});});
  const grid=await page.evaluate(()=>Promise.race([window.testGridCoverage(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Recorded GRIB coverage test timeout')),100000))]));console.log(JSON.stringify(grid,null,2));
  assert.ok(grid.full&&grid.expandedCoverage&&grid.originalUnchanged);assert.ok(grid.labels>0);assert.deepEqual(ranges,['bytes=0-'+(bytes.length-1)]);assert.deepEqual(errors,[]);
  console.log('PASS recorded NOAA HRRR temperature GRIB range, real decoder, expanded square pixels and regenerated model labels');
 }
 console.log('PASS real MapLibre square reframe, actual captured pixels, source isolation, timestamp and palette preservation, and safe fit/rejection');
}finally{await browser?.close();await server.close();fs.rmSync(cacheDir,{recursive:true,force:true});}
