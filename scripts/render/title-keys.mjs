import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const out=path.resolve(process.env.RBRWX_RENDER_OUT??'render-results');fs.mkdirSync(out,{recursive:true});
const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port:1431,strictPort:true}});await server.listen();
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],proxy:process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'localhost,127.0.0.1'}:undefined});
 const page=await browser.newPage({viewport:{width:1440,height:900},ignoreHTTPSErrors:!!process.env.RBRWX_CHROMIUM});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Isolate UI from live data; actual provider rendering has its own harness.
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('http://127.0.0.1:1431/');
 await page.locator('.scene-card').first().waitFor();
 const cards=await page.locator('.scene-card').evaluateAll(nodes=>nodes.map((node,index)=>({index,title:node.querySelector('strong').textContent,category:node.querySelector('.scene-card__eyebrow').textContent})));
 const banner=page.locator('.operator-canvas-stage .broadcast-title');
 const main=page.locator('.operator-canvas-stage .program-title-layer');
 const popup=page.getByRole('dialog',{name:'Title key editor'});
 const open=async()=>{await page.getByRole('button',{name:'TITLE KEY',exact:true}).click();await popup.waitFor({state:'visible'});};
 const close=async()=>{await popup.getByRole('button',{name:'Done',exact:true}).click();await popup.waitFor({state:'detached'});};
 const take=async scene=>{
   await page.locator('.scene-card').nth(scene.index).locator('.scene-card__add').click();
   await page.locator('.operator-transport__take').click();
   await page.locator('.rundown-card--program strong').filter({hasText:scene.title}).waitFor();
   if(['FORECAST','GRAPHIC'].includes(scene.category)){await page.locator('.forecast-graphic-stage').waitFor();assert.equal(await main.count(),0,scene.title+' has a map title');}else{await banner.waitFor({state:'visible'});assert.equal(await banner.count(),1,scene.title+' duplicate banner');}
 };
 // Verify the initial scene receives the title without taking or opening a menu.
 await banner.waitFor({state:'visible'});assert.equal(await banner.count(),1);assert.match(await banner.textContent(),/Broadcast Map/i);
 await open();
 await popup.getByRole('button',{name:'Title library',exact:true}).click();
 await popup.getByRole('textbox',{name:'Search title keys'}).fill('temperature');
 const preset=popup.getByRole('button',{name:/temperature/i}).first();assert.ok(await preset.count()>0);const selectedTitle=await preset.textContent();await preset.click();assert.equal(await banner.locator('.broadcast-title-name').textContent(),selectedTitle);await popup.getByRole('button',{name:'Match scene title'}).click();
 await popup.getByRole('button',{name:'Weather key library',exact:true}).click();
 await popup.getByRole('textbox',{name:'Search weather keys'}).fill('reflectivity');
 const keyChoice=popup.getByRole('button',{name:/reflectivity/i}).filter({hasNotText:'Match scene'}).first();
 await keyChoice.click();
 await banner.locator('[data-weather-key]').waitFor();
 await page.screenshot({path:path.join(out,'program-title-weather-popup.png')});
 await popup.getByRole('button',{name:'Legend layout library',exact:true}).click();
 for(const [label,mode] of [['Vertical','vertical'],['Floating','floating'],['Multiple rows','multiple'],['Horizontal','horizontal']]){
   await popup.getByRole('button',{name:new RegExp('^'+label)}).click();
   assert.equal(await banner.locator('[data-weather-key]').getAttribute('data-legend-layout'),mode);
 }
 await popup.getByRole('combobox',{name:'Additional weather key'}).selectOption({index:2});
 await popup.getByRole('button',{name:'Add additional key'}).click();
 assert.ok(await banner.locator('.broadcast-multi-key [data-weather-key]').count()>=2);
 await popup.getByRole('button',{name:/^Remove /}).click();
 await popup.getByRole('button',{name:'Weather key library',exact:true}).click();
 await popup.getByRole('button',{name:/Match scene/}).click();
 await popup.getByRole('button',{name:'Appearance & position',exact:true}).click();
 await popup.getByRole('button',{name:/Studio Edge/}).click();
 await popup.getByRole('slider',{name:'Title width',exact:true}).fill('90');
 await close();
 assert.equal(await banner.getAttribute('data-bar-design'),'studio');
 // Global style/geometry must persist across every renderer, not just weather maps.
 const results=[];
 let forecastScene;
 for(const scene of cards){
   await take(scene);
   if(['FORECAST','GRAPHIC'].includes(scene.category)){if(!forecastScene)forecastScene=scene;results.push({scene:scene.title,category:scene.category,independentGraphic:true});continue;}
   const data=await banner.evaluate(el=>{
     const frame=el.getBoundingClientRect(),stage=el.closest('.operator-canvas-stage').getBoundingClientRect(),name=el.querySelector('.broadcast-title-name'),time=el.querySelector('.broadcast-title-time');
     return {title:name.textContent,design:el.dataset.barDesign,width:el.parentElement.style.width,headerWithinCanvas:frame.left>=stage.left-1&&frame.right<=stage.right+1&&frame.top>=stage.top-1&&frame.bottom<=stage.bottom+1,
       titleOverflow:name.scrollWidth>name.clientWidth+2,timeOverflow:!!time&&time.scrollWidth>time.clientWidth+2,titleTimeOverlap:!!time&&name.getBoundingClientRect().right>time.getBoundingClientRect().left+1};
   });
   assert.ok(data.headerWithinCanvas,scene.title);assert.ok(!data.titleOverflow&&!data.timeOverflow&&!data.titleTimeOverlap,scene.title);
   const expectedTitles={'WPC Excessive Rainfall Outlook':'WPC Excessive Rainfall Outlook · Day 1','SPC Fire Weather Outlook':'SPC Fire Weather Outlook · Day 1','Current Conditions':'Current Temperatures','Current Radar':'Doppler Radar','Current Satellite':'Infrared Satellite'};
   assert.equal(data.title,expectedTitles[scene.title]??scene.title,scene.title+' incorrect automatic title');
   assert.equal(data.design,'studio',scene.title);assert.equal(data.width,'90%',scene.title);
   assert.equal(await main.count(),1);
   assert.equal(await page.locator('.operator-canvas-stage .forecast-object [aria-label="Scene title"]').count(),0);
   results.push({scene:scene.title,category:scene.category,...data});
   if(scene.category==='FORECAST'&&!forecastScene)forecastScene=scene;
   if([1,25,cards.length].includes(results.length)||scene.title==='7-Day Forecast'||scene.title==='Blank Canvas')await page.screenshot({path:path.join(out,`program-title-scene-${results.length}.png`)});
 }
 // Direct title context menu opens the same dialog, not a right-side control.
 await banner.locator('.broadcast-title-name').click({button:'right'});
 await popup.waitFor({state:'visible'});
 assert.equal(await page.locator('.operator-canvas-stage dialog').count(),0,'operator popup leaked into program canvas');
 const passive=await page.evaluate(async()=>{const {passiveMarkup}=await import('/src/broadcast-host/ProgramMirror.tsx');const stage=document.querySelector('.operator-canvas-stage').cloneNode(true);return passiveMarkup(stage);});
 assert.match(passive,/program-title-layer/);assert.doesNotMatch(passive,/program-title-dialog|wx-edge|role="dialog"/);
 const editedScene=cards.at(-1);
 await popup.getByRole('textbox',{name:'Title headline'}).fill('Custom rainfall headline');
 await close();assert.match(await banner.textContent(),/Custom rainfall headline/);
 await take(forecastScene);assert.equal(await main.count(),0);await take(cards[0]);assert.doesNotMatch(await banner.textContent(),/Custom rainfall headline/);
 await open();await popup.getByRole('button',{name:'Appearance & position',exact:true}).click();
 await popup.getByRole('button',{name:'Reset shared style and position'}).click();await close();
 assert.equal(await banner.getAttribute('data-bar-design'),'broadcast');
 await page.waitForTimeout(350);
 await page.reload();await banner.waitFor({state:'visible'});
 assert.equal(await banner.getAttribute('data-bar-design'),'broadcast');
 assert.equal(await page.locator('.operator-context-dock .title-key-library,.operator-context-dock .wxg-keys-menu').count(),0);
 // Verify the initial base and each scene are covered, including non-map and blank canvas.
 assert.equal(results.length,cards.length);
 fs.writeFileSync(path.join(out,'program-title-scene-checks.json'),JSON.stringify(results,null,2));
 assert.deepEqual(errors,[]);console.log(`PASS: ${results.length} catalog scenes, global map style/width, map-only title and independent graphics, popup title/weather search and selection, text isolation, reload persistence, no clipping.`);
}finally{await browser?.close();await server.close();}
