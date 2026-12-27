import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright';
const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port:0}});await server.listen();
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],proxy:process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'localhost,127.0.0.1'}:undefined});
 const page=await browser.newPage({viewport:{width:1280,height:720},ignoreHTTPSErrors:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.resolvedUrls.local[0]);await page.waitForFunction(()=>/MAP READY|MAP DEGRADED/.test(document.querySelector('.topbar-status .health')?.textContent??''),null,{timeout:120000});
 const checks=[];
 async function inspect(label){
  const dialog=page.locator('dialog[open]').last();await dialog.waitFor();
  const values=await dialog.evaluate(el=>{
   const inside=e=>{const r=e.getBoundingClientRect(),b=el.getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1&&r.left>=b.left-1&&r.right<=b.right+1;};
   const rect=el.getBoundingClientRect(),header=el.querySelector('header'),footer=el.querySelector(':scope>footer,.program-title-dialog-inner>footer'),body=el.querySelector('.program-title-dialog-body,.operator-context-body,.asset-studio-main,.export-inspector,.output-dialog-body');
   return {inViewport:rect.top>=-1&&rect.left>=-1&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1,header:!!header&&inside(header),footer:!footer||inside(footer),bodyHeight:body?.clientHeight??0,scrollWidth:body?body.scrollWidth-body.clientWidth:0,checkboxes:[...el.querySelectorAll('input[type=checkbox]')].filter(e=>e.getClientRects().length).every(e=>e.getBoundingClientRect().width<=22)};
  });
  assert.ok(values.inViewport&&values.header&&values.footer,label+' dialog frame '+JSON.stringify(values));
  assert.ok(values.bodyHeight>45,label+' no usable body '+JSON.stringify(values));assert.ok(values.scrollWidth<12,label+' horizontal overflow '+JSON.stringify(values));assert.ok(values.checkboxes,label+' distorted checkbox');
  checks.push({label,...values});
 }
 const open=async(name,label,callback)=>{await page.getByRole('button',{name,exact:true}).click();if(name==='EXPORT PNG')await page.locator('dialog[open]').getByRole('button',{name:'Output format'}).waitFor({timeout:60000});await inspect(label);if(callback)await callback(page.locator('dialog[open]').last());await page.keyboard.press('Escape');await page.locator('dialog[open]').waitFor({state:'hidden'});};
 const title=page.locator('.operator-canvas-stage .broadcast-title-name'),initial=await title.textContent();
 await open('TITLE KEY','Title key',async d=>{for(const name of ['Title library','Weather key library','Legend layout library','Advanced key editor']){await d.getByRole('button',{name,exact:true}).click();await inspect(name);}});
 await open('GRAPHIC PACKAGES','Graphic packages');await open('MAP STYLES','Map styles');
 await page.getByRole('button',{name:/^Assets/}).click();await inspect('Asset library');const assets=page.locator('dialog[open]').last();for(const n of ['Graphic maker','Weather icon assignments','Pressure symbols']){await assets.getByRole('button',{name:n,exact:true}).click();await inspect(n);}await page.keyboard.press('Escape');
 await open('ON-AIR TOOLS','On-air tools');
 for(const label of ['Weather & palettes','Scene settings','Map & system tools']){
  await page.getByRole('button',{name:new RegExp('^'+label.replace('&','&'))}).first().click();await inspect(label);await page.keyboard.press('Escape');
 }
 await open('PREVIEW','Operator preview');await open('EXPORT PNG','Export Studio',async d=>{await d.getByRole('button',{name:'Post layouts'}).click();await inspect('Social layouts');await d.getByRole('button',{name:'Objects & layout'}).click();await inspect('Export objects');await d.getByRole('button',{name:'Add elements'}).click();await inspect('Export add');});
 assert.equal(await title.textContent(),initial);assert.deepEqual(errors,[]);console.log(JSON.stringify(checks,null,2));console.log('PASS compact-window menus, reachable controls, dialog isolation and no horizontal overflow');
}finally{await browser?.close();await server.close();}
