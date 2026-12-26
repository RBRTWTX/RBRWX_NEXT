import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const port=Number(process.env.RBRWX_RENDER_PORT??1442),server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port,strictPort:true}});await server.listen();let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.route('**/pressure-isolated.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="m" style="width:1200px;height:800px"></div><script type="module">import {Map} from "/node_modules/maplibre-gl/dist/maplibre-gl.mjs";import * as pressure from "/src/synoptic/pressurePresentation.ts";window.MapClass=Map;window.pressure=pressure;</script></body></html>'}));
 await page.goto('http://127.0.0.1:'+port+'/pressure-isolated.html');
 await page.waitForFunction(()=>!!window.MapClass);
 const check=await page.evaluate(async()=>{
  const {pressureBasis,visiblePressureCenter}=window.pressure;
  const map=new window.MapClass({container:'m',style:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#3c4d50'}}]},center:[-98,38],zoom:3.6,pitch:0,bearing:0,renderWorldCopies:false,attributionControl:false});
  await new Promise(resolve=>map.once('load',resolve));
  const p=[-98,38],basis=position=>pressureBasis(x=>map.project(x),position,map.getZoom()),visible=position=>visiblePressureCenter(position,map.project(position),point=>map.unproject([point.x,point.y]));
  const flat=basis(p);map.jumpTo({pitch:55,bearing:24});const tilted=basis(p),tiltVisible=visible(p);
  map.setProjection({type:'globe'});map.jumpTo({zoom:2.5,pitch:0,bearing:0});
  await new Promise(resolve=>map.once('idle',resolve));
  const globeFront=visible(p),globeBack=visible([82,-38]),globeEdge=basis([-25,38]),globeCenter=basis(p);
  map.jumpTo({pitch:45,bearing:30});const globeTilt=basis(p);map.remove();
  return {flat,tilted,tiltVisible,globeFront,globeBack,globeEdge,globeCenter,globeTilt};
 });
 assert.ok(check.flat.a>.95&&check.flat.d>.95);assert.ok(Math.abs(check.tilted.b)>.1&&check.tilted.d<.85);assert.equal(check.tiltVisible,true);
 assert.equal(check.globeFront,true);assert.equal(check.globeBack,false);assert.ok(check.globeCenter&&check.globeTilt);assert.notDeepEqual(check.globeCenter,check.globeTilt);assert.notDeepEqual(check.globeCenter,check.globeEdge);
 console.log('PASS: real MapLibre Mercator and globe, local tilt/bearing, geographic visibility, far hemisphere rejection',check);
}finally{await browser?.close();await server.close();}
