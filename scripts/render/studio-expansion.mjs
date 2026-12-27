import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 await page.addInitScript(()=>{
  window.__saved=[];window.__sampleCount=0;
  window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
   if(cmd==='list_graphic_assets')return [{name:'cloud.svg',path:'svg/cloud.svg',kind:'svg'},{name:'rain.svg',path:'svg/rain.svg',kind:'svg'}];
   if(cmd==='read_graphic_asset')return 'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="30" fill="blue"/></svg>');
   if(cmd==='save_program_png'){const bytes=Uint8Array.from(atob(args.data),c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);window.__saved.push([view.getUint32(16),view.getUint32(20)]);return 'fixture-'+window.__saved.length+'.png';}
   if(cmd==='native_diagnostics'){window.__sampleCount++;return {cpuPercent:12,appCpuPercent:3,gpuPercent:24,memoryUsedBytes:12345678,memoryTotalBytes:99999999,appMemoryBytes:123456,processCount:4};}
   if(cmd==='report_map_health')return null;throw Error('Fixture command: '+cmd);
  }};
 });
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.goto(server.resolvedUrls.local[0]);const stage=page.locator('.operator-canvas-stage');await stage.waitFor();
 await page.getByRole('button',{name:/^Assets/}).click();const asset=page.getByRole('dialog',{name:'Asset studio'});
 await asset.getByRole('button',{name:'cloud.svg'}).waitFor();await asset.getByRole('button',{name:'Bulk organization'}).click();await asset.getByRole('button',{name:'Select page'}).click();await asset.getByLabel('Bulk asset tags').fill('weather, test-tag');await asset.getByRole('button',{name:'Add tags'}).click();
 await asset.getByLabel('Filter asset tag').selectOption('test-tag');assert.equal(await asset.locator('.asset-grid button').count(),2);
 await asset.getByRole('button',{name:'Clear selection'}).click();await asset.getByRole('button',{name:/rain.svg/}).click();await asset.getByText('Rain',{exact:true}).last().click();await asset.getByRole('button',{name:'Save selected assignments'}).click();await asset.getByText('Assigned image to 1 weather types').waitFor();
 await asset.getByRole('button',{name:'Graphic maker'}).click();await asset.getByLabel('Graphic starter template').selectOption('Observed conditions');await asset.getByLabel('Graphic name').fill('Fixture starter');await asset.getByRole('button',{name:'Save graphic'}).click();
 await asset.locator('[aria-label="Align graphic"]').getByRole('button',{name:'Left',exact:true}).click();assert.equal(await asset.getByLabel('Graphic x',{exact:true}).inputValue(),'0');
 await asset.getByRole('button',{name:'Done',exact:true}).click();
 await page.locator('.scene-card').filter({has:page.getByText('Blank Canvas',{exact:true})}).first().locator('.scene-card__add').click();await page.locator('.operator-transport__take').click();await page.locator('.rundown-card--program strong').filter({hasText:'Blank Canvas'}).waitFor();
 await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();const exp=page.getByRole('dialog',{name:'Export Studio'});await exp.getByRole('button',{name:/Widescreen/}).waitFor();
 const initial=await exp.locator('.export-composition').evaluate(e=>[e.offsetWidth,e.offsetHeight]);
 await exp.getByRole('button',{name:'Export selected sizes (3)'}).click();await exp.getByText('Batch complete · 3 saved · 0 failed',{exact:false}).waitFor({timeout:80000});
 assert.deepEqual(await page.evaluate(()=>window.__saved),[[1080,1080],[1080,1350],[1080,1920]]);
 assert.deepEqual(await exp.locator('.export-composition').evaluate(e=>[e.offsetWidth,e.offsetHeight]),initial);
 assert.deepEqual(await stage.evaluate(e=>[e.offsetWidth,e.offsetHeight]),[1920,1080]);
 await exp.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'WORKSPACE',exact:true}).click();const workspace=page.getByRole('dialog',{name:'Workspace settings'});await workspace.getByRole('button',{name:'Diagnostics',exact:true}).click();await workspace.getByText('12.0%',{exact:true}).waitFor();
 await workspace.getByRole('button',{name:'Start session'}).click();await workspace.getByRole('button',{name:'Done'}).click();await page.getByRole('button',{name:'WORKSPACE · PROFILING',exact:true}).waitFor();await page.waitForTimeout(16000);await page.getByRole('button',{name:'WORKSPACE · PROFILING',exact:true}).click();await workspace.getByRole('button',{name:'Stop session'}).click();await workspace.getByRole('button',{name:'Export CSV'}).isEnabled().then(v=>assert.equal(v,true));assert.ok(await page.evaluate(()=>window.__sampleCount)>=2);
 assert.deepEqual(errors,[]);console.log('PASS bulk tags and assignment, starter and shared alignment, actual batch PNG dimensions, restored preview and fixed program size, mocked native counters and background profile recording');
}finally{await browser?.close();await server.close();}
