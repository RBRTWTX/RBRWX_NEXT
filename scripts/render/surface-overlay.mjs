import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const port=Number(process.env.RBRWX_RENDER_PORT??1437),server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port,strictPort:true}});await server.listen();let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],proxy:process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}:undefined});
 const page=await browser.newPage({ignoreHTTPSErrors:!!process.env.RBRWX_CHROMIUM,viewport:{width:1440,height:900},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message);});
 const customSvg=color=>'data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="'+color+'"/></svg>').toString('base64');
 const firstAsset=customSvg('blue'),nextAsset=customSvg('green');
 await page.addInitScript(value=>{window.__pressureAsset=value;window.__TAURI_INTERNALS__={invoke:async cmd=>{if(cmd==='list_graphic_assets')return [{name:'custom.svg',kind:'svg',path:'svg/custom.svg'}];if(cmd==='read_graphic_asset')return window.__pressureAsset;if(cmd==='report_map_health')return null;throw Error('Fixture command '+cmd);}};},firstAsset);
 const now=new Date(),time=now.toISOString(),valid=time.slice(5,7)+time.slice(8,10)+time.slice(11,13)+'Z',id='abcdef12-3456-7890-abcd-ef0123456789';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAl0lEQVR4nO3QQREAIAzAMEA16qYNGXnQKOh1z8xdHzs6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugArQE6QGuADtAaoAO0BugA7QGBfwMyCL7OXAAAAABJRU5ErkJggg==','base64');
 const requests=[];
 await page.route('https://api.weather.gov/products/**',async route=>{
  const url=new URL(route.request().url());requests.push(url.pathname);
  const data=url.pathname.endsWith('/COD')?{'@graph':[{id,wmoCollectiveId:'ASUS01',issuingOffice:'KWBC',issuanceTime:time}]}:{productText:'VALID '+valid+'\nHIGHS 1024 3499\nLOWS 1001 3097\nCOLD 3698 3499 32100\nTROF 3298 3199\nSTNRY 3198 2997'};
  await route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
 });
 await page.route('https://nowcoast.noaa.gov/geoserver/**',async route=>{
  const url=new URL(route.request().url()),layer=url.pathname.includes('satellite')?'goes_longwave_imagery':'conus_base_reflectivity_mosaic';requests.push(layer+':'+url.searchParams.get('REQUEST'));
  if(url.searchParams.get('REQUEST')==='GetCapabilities')await route.fulfill({contentType:'text/xml',headers:{'access-control-allow-origin':'*'},body:'<WMS_Capabilities><Capability><Layer><Layer><Name>'+layer+'</Name><Dimension name="time">'+time+'</Dimension></Layer></Layer></Capability></WMS_Capabilities>'});
  else await route.fulfill({contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:png});
 });
 await page.goto('http://127.0.0.1:'+port+'/');
 await page.waitForFunction(()=>/MAP READY|MAP DEGRADED/.test(document.querySelector('.topbar-status .health')?.textContent??''),null,{timeout:120000});
 const stage=page.locator('.operator-canvas-stage'),title=stage.locator('.broadcast-title-name'),overlay=stage.locator('[data-surface-overlay]'),dialog=page.getByRole('dialog',{name:'Current surface overlay'});
 const take=async name=>{const card=page.locator('.scene-card').filter({has:page.getByText(name,{exact:true})});await card.locator('.scene-card__add').click();await page.locator('.operator-transport__take').click();await page.locator('.rundown-card--program strong').filter({hasText:name}).waitFor();};
 const open=async()=>{await page.getByRole('button',{name:/^SURFACE (OFF|ON)$/}).click();await dialog.waitFor();};
 const done=()=>dialog.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'SURFACE OFF'}).waitFor();assert.equal(await overlay.count(),0);console.log('MAP READY');
 await open();await dialog.getByLabel('Show current surface analysis').check();await dialog.getByRole('status').filter({hasText:'WPC valid'}).waitFor({timeout:30000});await done();
 await overlay.locator('[data-weather-object=cold]').waitFor();assert.equal(await overlay.locator('[data-weather-object=H]').count(),1);assert.equal(await title.textContent(),'Broadcast Map');
 await open();await dialog.getByLabel('High and low pressure centers').uncheck();await done();assert.equal(await overlay.locator('[data-weather-object=H]').count(),0);assert.equal(await overlay.locator('[data-weather-object=cold]').count(),1);
 // A new scene starts off even when another lineup instance is on.
 console.log('OVERLAY READY');await take('National Surface Analysis');await stage.locator('[data-weather-object=cold]').waitFor();const high=stage.locator('[data-weather-object=H] [data-pressure-symbol]').first(),low=stage.locator('[data-weather-object=L] [data-pressure-symbol]').first();
 assert.equal(await high.getAttribute('data-pressure-symbol'),'high-disc');assert.equal(await low.getAttribute('data-pressure-symbol'),'low-disc');
 assert.ok(await stage.locator('[data-weather-object=cold]').first().evaluate(node=>!!(node.compareDocumentPosition(node.parentElement.querySelector('[data-weather-object=H]'))&Node.DOCUMENT_POSITION_FOLLOWING)));
 assert.ok(Number(await high.getAttribute('data-pressure-diameter'))>=90,'national pressure center must be broadcast-sized');
 assert.ok((await high.locator('image').getAttribute('href')).startsWith('data:image/webp'));assert.equal(await stage.locator('[data-weather-object=H] [data-pressure-value]').first().textContent(),'1024');
 await page.getByRole('button',{name:/^Assets/}).click();const assets=page.getByRole('dialog',{name:'Asset studio'});await assets.getByRole('button',{name:'Pressure symbols',exact:true}).click();
 await assets.getByRole('button',{name:'H · White / blue circulation',exact:true}).click();await assets.getByRole('button',{name:'L · Metallic red disc',exact:true}).click();
 await assets.getByRole('button',{name:'Done',exact:true}).click();assert.equal(await high.getAttribute('data-pressure-symbol'),'high-white');assert.equal(await low.getAttribute('data-pressure-symbol'),'low-metal');
 // Replacing installed custom pressure artwork refreshes the active map symbol.
 await page.getByRole('button',{name:/^Assets/}).click();await assets.getByRole('button',{name:'Pressure symbols',exact:true}).click();await assets.getByLabel('H imported pressure symbol').selectOption('asset:svg/custom.svg');await page.waitForFunction(value=>document.querySelector('.operator-canvas-stage [data-weather-object=H] image')?.getAttribute('href')===value,firstAsset);
 await assets.getByRole('button',{name:'Asset library',exact:true}).click();await page.evaluate(value=>window.__pressureAsset=value,nextAsset);await assets.getByRole('button',{name:'Refresh',exact:true}).click();await page.waitForFunction(value=>document.querySelector('.operator-canvas-stage [data-weather-object=H] image')?.getAttribute('href')===value,nextAsset);
 await assets.getByRole('button',{name:'Pressure symbols',exact:true}).click();await assets.getByRole('button',{name:'H · White / blue circulation',exact:true}).click();await assets.getByRole('button',{name:'Done',exact:true}).click();assert.equal(await high.getAttribute('data-pressure-symbol'),'high-white');
 const flat=await high.getAttribute('transform');const mapBox=await stage.locator('.maplibregl-canvas').first().boundingBox();
 await page.mouse.move(mapBox.x+mapBox.width*.55,mapBox.y+mapBox.height*.5);await page.mouse.down({button:'right'});await page.mouse.move(mapBox.x+mapBox.width*.59,mapBox.y+mapBox.height*.5+75,{steps:12});await page.mouse.up({button:'right'});
 await page.waitForFunction(old=>document.querySelector('.operator-canvas-stage [data-weather-object=H] [data-pressure-symbol]')?.getAttribute('transform')!==old,flat,{timeout:10000});
 console.log('PRESSURE STYLES AND MAP TILT VERIFIED');assert.ok(Number(await stage.locator('[data-weather-object=cold] path[stroke="#398eff"]').first().getAttribute('stroke-width'))>=7,'national front must be broadcast-sized');if(process.env.RBRWX_SURFACE_SCREENSHOT)await stage.screenshot({path:process.env.RBRWX_SURFACE_SCREENSHOT});assert.equal(await overlay.count(),0);assert.equal(await page.getByRole('button',{name:/^SURFACE (ON|OFF)$/}).count(),0);
 await page.getByRole('button',{name:/^Scene settings/}).click();
 const controls=page.getByRole('dialog',{name:'Control center'});await controls.getByRole('button',{name:'Copy WPC objects for manual refinement'}).click();await controls.getByRole('button',{name:'Close control center'}).click();
 console.log('MANUAL SURFACE COPIED');
 await take('Fronts + Cloud Cover');await stage.locator('[data-weather-key="noaa.nowcoast.infrared"]').waitFor({timeout:25000}).catch(async e=>{console.error('COMBINED',requests,await page.locator('.content-browser__feed').textContent(),await stage.locator('.broadcast-title').textContent());throw e;});assert.equal(await stage.locator('[data-weather-key="noaa.nowcoast.reflectivity"]').count(),0);assert.ok(requests.includes('goes_longwave_imagery:GetMap'));
 assert.equal(await title.textContent(),'Fronts + Cloud Cover');
 // Combined imagery uses the correct attached key in the export stage, even
 // when the operator has a stale manual reflectivity selection in the program.
 await page.getByRole('button',{name:'TITLE KEY',exact:true}).click();
 const keyDialog=page.getByRole('dialog',{name:'Title key editor'});
 await keyDialog.getByRole('button',{name:'Weather key library',exact:true}).click();
 await keyDialog.getByRole('textbox',{name:'Search weather keys'}).fill('reflectivity');
 const wrong=keyDialog.getByRole('button',{name:/MRMS|base reflectivity/i}).first();
 await wrong.click();await keyDialog.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();
 const combinedExport=page.getByRole('dialog',{name:'Export Studio'});
 await combinedExport.locator('[data-export-id="program-title"] [data-weather-key="noaa.nowcoast.infrared"]').waitFor({timeout:30000});
 assert.equal(await combinedExport.locator('.export-element--legend').count(),0);assert.equal(await combinedExport.locator('.export-composition [data-weather-key="noaa.nowcoast.reflectivity"]').count(),0);
 await combinedExport.getByRole('button',{name:'Close',exact:true}).click();

 await take('Fronts + Precipitation');await stage.locator('[data-weather-key="noaa.nowcoast.reflectivity"]').waitFor({timeout:45000});assert.ok(requests.includes('conus_base_reflectivity_mosaic:GetMap'));
 await take('Broadcast Map');await page.getByRole('button',{name:'SURFACE OFF'}).waitFor();assert.equal(await title.textContent(),'Broadcast Map');assert.equal(await stage.locator('[data-weather-key]').count(),0);
 await open();await dialog.getByLabel('Show current surface analysis').check();await dialog.getByRole('status').filter({hasText:'Operator-edited surface analysis'}).waitFor();assert.ok((await dialog.getByRole('combobox',{name:'Surface source'}).locator('option').allTextContents()).some(t=>t.includes('National Surface Analysis')));await done();await overlay.locator('[data-weather-object=cold]').waitFor();assert.equal(await overlay.locator('[data-weather-object=cold]').count(),1);
 const livePath=await overlay.locator('[data-weather-object=cold] path').first().getAttribute('d');
 await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();
 const studio=page.getByRole('dialog',{name:'Export Studio'});await studio.getByRole('button',{name:'Zoom export map in'}).waitFor({timeout:30000});
 await studio.getByRole('button',{name:/Square/}).click();const ex=studio.locator('.export-live-map');await ex.locator('[data-weather-object=cold]').waitFor({timeout:30000});
 const path=ex.locator('[data-weather-object=cold] path').first(),initialPath=await path.getAttribute('d');
 await studio.getByRole('button',{name:'Zoom export map in'}).click();await page.waitForFunction(old=>document.querySelector('.export-live-map [data-weather-object=cold] path')?.getAttribute('d')!==old,initialPath);
 assert.equal(await overlay.locator('[data-weather-object=cold] path').first().getAttribute('d'),livePath);
 await studio.getByLabel('Additional current surface objects').uncheck();assert.equal(await ex.locator('[data-weather-object=cold]').count(),0);assert.equal(await overlay.locator('[data-weather-object=cold]').count(),1);
 await studio.getByLabel('Additional current surface objects').check();await ex.locator('[data-weather-object=cold]').waitFor();
 assert.equal(await ex.locator('[data-weather-object=H] [data-pressure-symbol]').first().getAttribute('data-pressure-symbol'),'high-white');
 assert.equal(await ex.locator('[data-weather-object=L] [data-pressure-symbol]').first().getAttribute('data-pressure-symbol'),'low-metal');
 await studio.getByLabel('Export high pressure symbol').selectOption('high-disc');
 assert.equal(await ex.locator('[data-weather-object=H] [data-pressure-symbol]').first().getAttribute('data-pressure-symbol'),'high-disc');
 assert.equal(await overlay.locator('[data-weather-object=H] [data-pressure-symbol]').first().getAttribute('data-pressure-symbol'),'high-white');
 await studio.getByRole('button',{name:'Restore captured pressure style'}).click();
 assert.equal(await ex.locator('[data-weather-object=H] [data-pressure-symbol]').first().getAttribute('data-pressure-symbol'),'high-white');
 if(process.env.RBRWX_PRESSURE_PNG){const saving=page.waitForEvent('download',{timeout:60000});await studio.getByRole('button',{name:'Save PNG',exact:true}).click();const download=await saving;await download.saveAs(process.env.RBRWX_PRESSURE_PNG);const data=fs.readFileSync(process.env.RBRWX_PRESSURE_PNG);assert.equal(data.readUInt32BE(16),1080);assert.equal(data.readUInt32BE(20),1080);}

 await studio.getByRole('button',{name:'Close',exact:true}).click();
 await take('Right Now');assert.equal(await page.getByRole('button',{name:/^SURFACE (ON|OFF)$/}).count(),0);assert.equal(await overlay.count(),0);
 await page.reload();await page.getByRole('button',{name:/^Assets/}).click();const reopened=page.getByRole('dialog',{name:'Asset studio'});await reopened.getByRole('button',{name:'Pressure symbols',exact:true}).click();assert.equal(await reopened.getByRole('button',{name:'H · White / blue circulation',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await reopened.getByRole('button',{name:'L · Metallic red disc',exact:true}).getAttribute('aria-pressed'),'true');await reopened.getByRole('button',{name:'Done',exact:true}).click();
 assert.deepEqual(errors,[]);console.log('PASS: off by default, official WPC objects, component toggles, combined GOES and MRMS imagery, title/key isolation, independent geographic export reprojection, graphic exclusion.');
}finally{await browser?.close();await server.close();}
