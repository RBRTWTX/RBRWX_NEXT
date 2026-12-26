import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const out=path.resolve(process.env.RBRWX_RENDER_OUT??'render-results');fs.mkdirSync(out,{recursive:true});
const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port:1436,strictPort:true}});await server.listen();let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.RBRWX_CHROMIUM||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const now=Date.now(),iso=(h=0)=>new Date(now+h*3600000).toISOString(),q=(value,unitCode)=>({value,unitCode:'wmoUnit:'+unitCode,qualityControl:'V'});
 const periods=Array.from({length:14},(_,i)=>({name:i===0?'This Afternoon':i===1?'Tonight':new Date(now+i*12*3600000).toLocaleDateString('en-US',{weekday:'long'})+(i%2?' Night':''),startTime:iso(i*12),endTime:iso((i+1)*12),isDaytime:i%2===0,temperature:i%2?38:67+i,temperatureUnit:'F',probabilityOfPrecipitation:{value:(i*7)%100},windDirection:'NNW',windSpeed:'15 to 25 mph',shortForecast:i%2?'Chance of Rain Showers and Patchy Fog':'Mostly Sunny then Chance Showers and Thunderstorms'}));
 const hourly=Array.from({length:48},(_,i)=>({...periods[i%14],startTime:iso(i),endTime:iso(i+1),temperature:57+i%18}));
 await page.route('https://api.weather.gov/**',async route=>{
  const url=route.request().url();let data;
  if(url.includes('/points/'))data={properties:{forecast:'https://api.weather.gov/gridpoints/TEST/1,1/forecast',forecastHourly:'https://api.weather.gov/gridpoints/TEST/1,1/forecast/hourly',observationStations:'https://api.weather.gov/gridpoints/TEST/1,1/stations',timeZone:'America/Chicago'}};
  else if(url.endsWith('/forecast/hourly'))data={properties:{updateTime:iso(),periods:hourly}};
  else if(url.endsWith('/forecast'))data={properties:{updateTime:iso(),periods}};
  else if(url.endsWith('/stations'))data={features:['KTEST','KFULL'].map(id=>({id:'https://api.weather.gov/stations/'+id,properties:{stationIdentifier:id}}))};
  else if(url.endsWith('/observations/latest'))data={properties:{timestamp:iso(-.2),temperature:q(18,'degC'),relativeHumidity:q(52,'percent'),windSpeed:q(19,'km_h-1'),windDirection:q(180,'degree_(angle)'),textDescription:url.includes('KFULL')?'Partly Cloudy':''}};
  else return route.abort();
  await route.fulfill({json:data});
 });
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():new URL(route.request().url()).hostname==='api.weather.gov'?route.fallback():route.abort());
 await page.goto('http://127.0.0.1:1436/');await page.locator('.scene-card').first().waitFor();
 const templates=['Right Now','Today','Tonight','Today & Tonight','Hourly','7-Day Forecast','Planner','Weekend','Clock and Temperature','Need to Know','Blank Canvas'];
 const stage=page.locator('.operator-canvas-stage'),popup=page.getByRole('dialog',{name:'Export Studio'}),results=[];
 const take=async title=>{await page.locator('.scene-card').filter({has:page.getByText(title,{exact:true})}).first().locator('.scene-card__add').click();await page.locator('.operator-transport__take').click();await stage.locator('.forecast-graphic-stage').waitFor();};
 for(const title of templates){
  await take(title);
  if(!['Need to Know','Blank Canvas'].includes(title))await page.waitForFunction(()=>document.querySelector('.content-browser__feed')?.textContent?.startsWith('NWS forecast ·'),null,{timeout:15000});
  await page.getByRole('button',{name:'GRAPHIC STUDIO',exact:true}).waitFor();
  await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();await popup.locator('.export-composition').waitFor();
  const output=popup.locator('.export-composition');
  for(const [format,w,h] of [['Widescreen',1920,1080],['Square',1080,1080],['Portrait',1080,1350],['Tall',1080,1920]]){
   await popup.getByRole('button',{name:new RegExp(format)}).click();await page.waitForTimeout(100);
   assert.deepEqual(await stage.evaluate(el=>[el.clientWidth,el.clientHeight]),[1920,1080]);
   const report=await output.evaluate(el=>{const objects=[...el.querySelectorAll('.forecast-object')];const rect=el.getBoundingClientRect();return {width:el.clientWidth,height:el.clientHeight,design:[el.querySelector('.forecast-graphic-design').clientWidth,el.querySelector('.forecast-graphic-design').clientHeight],mapTitles:el.querySelectorAll('.program-title-layer').length,controls:el.querySelectorAll('dialog,.forecast-add-menu,.forecast-inline-controls').length,headers:el.querySelectorAll('[data-object-id="header-title"]').length,overflow:objects.flatMap(o=>{const t=o.querySelector('.forecast-object__text');if(!t)return [];const bounds=o.getBoundingClientRect(),tr=t.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(t);const rr=range.getBoundingClientRect();return (t.scrollHeight>t.clientHeight+2||t.scrollWidth>t.clientWidth+2||tr.width>bounds.width+1||tr.height>bounds.height+1||(rr.width>0&&(rr.top<bounds.top-2||rr.bottom>bounds.bottom+2||rr.left<bounds.left-2||rr.right>bounds.right+2)))?[o.dataset.objectId]:[];}),outside:objects.filter(o=>{const r=o.getBoundingClientRect();return r.left<rect.left-1||r.top<rect.top-1||r.right>rect.right+1||r.bottom>rect.bottom+1}).map(o=>o.dataset.objectId),text:objects.map(o=>o.textContent).filter(Boolean)};});
   assert.deepEqual([report.width,report.height], [w,h]);assert.deepEqual(report.design,[w,h]);assert.equal(report.mapTitles,0);assert.equal(report.controls,0);assert.equal(report.headers,title==='Blank Canvas'?0:1);assert.deepEqual(report.overflow,[],title+' '+format+' overflow');assert.deepEqual(report.outside,[],title+' '+format+' outside');
   if(title==='Right Now'){assert.ok(report.text.includes('64°'));assert.ok(report.text.includes('PARTLY CLOUDY'));assert.ok(report.text.some(t=>t.includes('KFULL')));}
   results.push({title,format,...report});await output.screenshot({path:path.join(out,title.replace(/[^a-z0-9]+/gi,'-')+'-'+format+'.png')});
  }
  await popup.getByRole('button',{name:'Close',exact:true}).click();
 }
 await page.getByRole('button',{name:'Add elements',exact:false}).click();const studio=page.getByRole('dialog',{name:'Graphic studio'});await studio.waitFor();assert.ok((await studio.boundingBox()).width>=600);await studio.getByRole('button',{name:'Text box',exact:true}).click();await studio.getByRole('textbox',{name:'Graphic object text'}).fill('Test custom text');await studio.getByRole('button',{name:'Done',exact:true}).click();await stage.getByText('Test custom text',{exact:true}).waitFor();
 await page.getByRole('button',{name:'GRAPHIC STUDIO',exact:true}).click();await studio.getByRole('button',{name:'Asset library',exact:true}).click();await studio.getByRole('textbox',{name:'Search assets'}).waitFor();await page.screenshot({path:path.join(out,'asset-library-popup.png')});await studio.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'Scene settings',exact:false}).click();await page.getByRole('dialog',{name:'Control center'}).waitFor();await page.getByRole('dialog',{name:'Control center'}).getByRole('button',{name:'Done',exact:true}).click();
 // Real export path, not merely a resized screenshot.
 await page.getByRole('button',{name:'EXPORT PNG',exact:true}).click();await popup.locator('.export-composition').waitFor();await popup.getByRole('button',{name:/Tall/}).click();await popup.getByRole('button',{name:'Objects & layout'}).click();await popup.getByRole('button',{name:/Text box/}).first().click();await popup.getByRole('textbox',{name:'Export forecast text'}).fill('OUTPUT ONLY');await popup.locator('.export-composition').getByText('OUTPUT ONLY',{exact:true}).waitFor();assert.equal(await stage.getByText('OUTPUT ONLY',{exact:true}).count(),0);
 const download=page.waitForEvent('download',{timeout:30000});await popup.getByRole('button',{name:'Save PNG',exact:true}).click();const png=await download;await png.saveAs(path.join(out,'blank-custom-tall.png'));const bytes=fs.readFileSync(path.join(out,'blank-custom-tall.png'));assert.equal(bytes.readUInt32BE(16),1080);assert.equal(bytes.readUInt32BE(20),1920);
 // The same standalone graphic can be placed in an editorial/social document.
 await popup.getByRole('button',{name:'Post layouts',exact:true}).click();await popup.getByRole('button',{name:/^Media above/}).click();
 await popup.getByRole('textbox',{name:'Post headline'}).fill('Graphic notes');await popup.getByRole('textbox',{name:'Post summary'}).fill('Standalone graphic, optional editorial details.');
 const media=popup.locator('.export-media-panel'),panel=popup.locator('[data-export-details]');
 const bounds=async l=>l.evaluate(n=>({top:n.offsetTop,height:n.offsetHeight,width:n.offsetWidth}));
 const m=await bounds(media),d=await bounds(panel);assert.ok(m.top+m.height<d.top);assert.ok(m.height<1920);
 assert.equal(await popup.locator('.export-map-container').count(),0);assert.equal(await popup.locator('.export-composition .forecast-graphic-stage').count(),1);
 assert.equal(await stage.getByText('Graphic notes',{exact:true}).count(),0);
 const postDownload=page.waitForEvent('download',{timeout:30000});await popup.getByRole('button',{name:'Save PNG',exact:true}).click();const postPng=await postDownload;await postPng.saveAs(path.join(out,'blank-custom-post-tall.png'));const postBytes=fs.readFileSync(path.join(out,'blank-custom-post-tall.png'));assert.equal(postBytes.readUInt32BE(16),1080);assert.equal(postBytes.readUInt32BE(20),1920);
 console.log('PASS standalone graphic in editorial page, no map or live mutation');
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'graphic-layout.json'),JSON.stringify(results,null,2));console.log('PASS',results.length,'graphic scenes × formats, no clipping or map titles; station fallback, popup editing/assets, real PNG.');
}finally{await browser?.close();await server.close();}
