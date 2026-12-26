import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const out=path.resolve(process.env.RBRWX_RENDER_OUT??'render-results');fs.mkdirSync(out,{recursive:true});
const port=Number(process.env.RBRWX_RENDER_PORT??1435);
const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port,strictPort:true}});await server.listen();let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],proxy:process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}:undefined});
 const page=await browser.newPage({ignoreHTTPSErrors:!!process.env.RBRWX_CHROMIUM,viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});let consoleCount=0;page.on('console',e=>{if((e.type()==='error'||e.type()==='warning')&&consoleCount++<15)console.log(e.text().slice(0,300));});
 await page.goto('http://127.0.0.1:'+port+'/');const stage=page.locator('.operator-canvas-stage');await stage.waitFor();await page.locator('.maplibregl-canvas').waitFor();await page.waitForFunction(()=>/MAP READY|MAP DEGRADED/.test(document.querySelector('.topbar-status .health')?.textContent??''),null,{timeout:120000});await page.waitForTimeout(1200);console.log('BASE MAP',await page.locator('.content-browser__feed').textContent());
 const size=()=>stage.evaluate(el=>({width:el.clientWidth,height:el.clientHeight,visual:el.getBoundingClientRect().width}));
 const studio=page.getByRole('dialog',{name:'Export Studio'}),popup=page.getByRole('dialog',{name:'Operator preview settings'});
 const open=async()=>{await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();await studio.getByRole('button',{name:/Widescreen/}).waitFor({timeout:30000});};
 const exportFile=async(name,w,h)=>{const pending=page.waitForEvent('download',{timeout:60000});await studio.getByRole('button',{name:'Save PNG',exact:true}).click();const dl=await pending.catch(async e=>{console.error('EXPORT STATUS',await studio.getByRole('status').allTextContents().catch(()=>[]));throw e;});const file=path.join(out,name+'.png');await dl.saveAs(file);const data=fs.readFileSync(file);assert.equal(data.readUInt32BE(16),w);assert.equal(data.readUInt32BE(20),h);assert.ok(data.length>5000,'PNG too small');console.log('PNG',name,w,h,data.length);};
 const initial=await size();assert.equal(initial.width,1920);assert.equal(initial.height,1080);
 await page.screenshot({path:path.join(out,'workspace.png')});
 await page.getByRole('button',{name:'MAP STYLES',exact:true}).click();const styles=page.getByRole('dialog',{name:'Map style library'});await styles.getByRole('button',{name:'Roads & signs'}).click();await styles.getByRole('slider',{name:'Highway shields and numbers'}).fill('1.9');await page.screenshot({path:path.join(out,'map-style-library.png')});await styles.getByRole('button',{name:'Restore broadcast defaults'}).click();await styles.getByRole('button',{name:'Done',exact:true}).click();
 await open();await studio.getByRole('button',{name:/Widescreen/}).click();await studio.locator('.export-map-container canvas').waitFor();assert.equal(await studio.locator('.export-map-container canvas').count(),1);await exportFile('map-wide',1920,1080);
 const liveTitle=await stage.locator('.broadcast-title-name').textContent();
 await studio.getByRole('button',{name:'Objects & layout'}).click();assert.ok(await studio.locator('.export-object-list').evaluate(node=>node.clientHeight)>=100,'collapsed composition layer list');await studio.getByRole('button',{name:/Program title/}).click();await studio.getByRole('textbox',{name:'Export object text'}).fill('EXPORT ONLY TITLE');
 assert.equal(await stage.locator('.broadcast-title-name').textContent(),liveTitle);
 await studio.getByRole('button',{name:'Add elements'}).click();await studio.getByRole('button',{name:'Text',exact:true}).click();await studio.getByRole('textbox',{name:'Export object text'}).fill('EXPORT ONLY TEXT');
 await studio.getByRole('button',{name:'Add elements'}).click();await studio.getByRole('button',{name:/Add symbol/}).first().click();
 await studio.getByRole('button',{name:'Add elements'}).click();await studio.getByRole('button',{name:/Lower third \/ bar/}).click();
 await studio.getByRole('button',{name:'Add elements'}).click();await studio.getByRole('button',{name:'Add weather key'}).click();
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
 await studio.getByRole('button',{name:'Add elements'}).click();await studio.getByLabel('Add PNG image').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await page.locator('.export-element--image').waitFor({timeout:10000});
 await studio.getByRole('button',{name:'Output format'}).click();
 for(const [name,w,h] of [['Square',1080,1080],['Portrait',1080,1350],['Tall',1080,1920]]){
  await studio.getByRole('button',{name:new RegExp(name)}).click();assert.deepEqual(await page.locator('.export-composition').evaluate(el=>[el.clientWidth,el.clientHeight]),[w,h]);assert.deepEqual([ (await size()).width,(await size()).height],[1920,1080]);await page.screenshot({path:path.join(out,'export-'+name.toLowerCase()+'.png')});await exportFile('map-'+name.toLowerCase(),w,h);
 }
 await studio.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await stage.locator('.broadcast-title-name').textContent(),liveTitle);assert.equal(await stage.getByText('EXPORT ONLY TEXT',{exact:true}).count(),0);
 await page.getByRole('button',{name:'PREVIEW',exact:true}).click();await popup.getByRole('slider',{name:'Preview size'}).fill('60');await popup.getByRole('slider',{name:'Lower information panel'}).fill('43');await popup.getByRole('button',{name:'Done',exact:true}).click();const reduced=await size();assert.deepEqual([reduced.width,reduced.height],[1920,1080]);assert.ok(reduced.visual<initial.visual);
 await page.reload();await stage.waitFor();assert.deepEqual([(await size()).width,(await size()).height],[1920,1080]);assert.deepEqual(errors,[]);console.log('PASS: fixed live program, independent PNG dimensions, map styling, title/text/bar/icon/key/PNG additions, preview independence, persistence');
}finally{await browser?.close();await server.close();}
