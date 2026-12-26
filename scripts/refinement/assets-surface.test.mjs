import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs');
function load(file){const exports={};const code=ts.transpileModule(fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,require);return exports;}
const {surfaceMetrics}=load('src/synoptic/surfacePresentation.ts');
const {assetBox,newTemplate,conditionFor,activeAlertTemplate}=load('src/broadcast-graphics/assetAssignments.ts');
const {ewxAlerts}=load('src/current-weather/ewx-alert-data.ts');
test('surface design increases national sizing and scales by output, not workstation preview',()=>{const a=surfaceMetrics(1920,1080,3.6),b=surfaceMetrics(1080,1080,3.6),c=surfaceMetrics(600,400,3.6),d=surfaceMetrics(1920,1080,8.3);assert.equal(a.line,7);assert.equal(a.pressure,66);assert.deepEqual(a,b);assert.ok(c.pressure<a.pressure&&c.pressure>25);assert.ok(d.line>a.line);assert.ok(a.spacing>2*a.frontHalf);});
test('asset rules use actual conditions, reject missing data, preserve severe and wintry categories',()=>{for(const [raw,expected] of [['Partly Cloudy','Partly cloudy'],['Mostly Sunny then Chance Thunderstorms','Thunderstorms'],['Ice Storm','Freezing rain / ice'],['Rain and Snow','Sleet / mix'],['Snow showers','Snow'],['Rain showers','Rain'],['Clear','Clear'],['OBSERVATION UNAVAILABLE',null],['—',null]])assert.equal(conditionFor(raw),expected);assert.deepEqual(assetBox({x:98,y:-3,w:40,h:200}),{x:60,y:0,w:40,h:100});});
test('alert graphics require fresh exact-event genuine office alert, scoped scene and choose highest severity',()=>{const now=Date.now(),t={...newTemplate('id'),trigger:'alert',scene:'map',event:'Tornado Warning'},x={...t,id:'other',event:'Flood Warning'};
 const raw=(event,props={})=>({id:event,properties:{event,status:'Actual',messageType:'Alert',sent:new Date(now-1000).toISOString(),expires:new Date(now+60000).toISOString(),senderName:'NWS Austin/San Antonio TX',severity:'Extreme',areaDesc:'Test county',...props}});
 const items=ewxAlerts({features:[raw('Tornado Warning'),raw('Flood Warning',{severity:'Moderate'}),raw('Test Warning',{status:'Test'}),raw('Other Warning',{senderName:'NWS Other Office'}),raw('Expired',{expires:new Date(now-1).toISOString()})]},now);
 assert.equal(items.length,2);assert.equal(activeAlertTemplate([x,t],items,'map',now,now).template.id,'id');assert.equal(activeAlertTemplate([t],items,'other',now,now),null);assert.equal(activeAlertTemplate([t],items,'map',now-300001,now),null);assert.equal(activeAlertTemplate([{...t,design:'image'}],items,'map',now,now),null);assert.equal(activeAlertTemplate([t],items,'map',now,now+60001),null);
});
test('data-bound composition resolves current values without mutating reusable definitions',()=>{
 const {resolveAssetTemplate}=load('src/broadcast-graphics/assetAssignments.ts');
 const template={...newTemplate('layered'),layers:[{id:'1',kind:'text',text:'literal',binding:'scene'},{id:'2',kind:'text',text:'fallback',binding:'observed-temperature'},{id:'3',kind:'text',text:'operator',binding:'manual'}]};
 const rendered=resolveAssetTemplate(template,{scene:'Futurecast'});assert.deepEqual(rendered.layers.map(l=>l.text),['Futurecast','—','operator']);assert.equal(template.layers[0].text,'literal');
});
