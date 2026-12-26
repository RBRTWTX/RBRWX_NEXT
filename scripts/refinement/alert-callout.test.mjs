import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),exports={};
new Function('exports','require',ts.transpileModule(fs.readFileSync(new URL('../../src/broadcast-host/alertPresentation.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,require);
const {currentAlertFeatures,alertCard,alertAreaText,alertUntil,alertInk,clampAlertBox,alertRank}=exports;
const now=Date.now(),feature=(p={})=>({type:'Feature',id:'official-id',geometry:{type:'Polygon',coordinates:[]},properties:{event:'Special Weather Statement',status:'Actual',messageType:'Alert',areaDesc:'Bexar; Medina; Bexar; Wilson',_expires:now+10000,_color:'#d050d0',severity:'Moderate',...p}});
test('alert inspection uses current actual polygon data and never displays expired or test messages',()=>{
 const real=feature(),testAlert=feature({status:'Test'}),cancel=feature({messageType:'Cancel'}),expired=feature({_expires:now-1}),point={...real,geometry:{type:'Point',coordinates:[0,0]}};
 const snapshot={payload:{expires:now+20000,data:{features:[real,testAlert,cancel,expired,point]}}};
 assert.deepEqual(currentAlertFeatures(snapshot,now),[real]);assert.deepEqual(currentAlertFeatures(snapshot,now+20000),[]);
 const card=alertCard(real,[-98,29],{x:5,y:16,width:36,scale:1});
 assert.equal(card.event,'Special Weather Statement');assert.equal(card.expires,now+10000);assert.equal(card.color,'#d050d0');assert.deepEqual(card.areas,['Bexar','Medina','Wilson']);assert.deepEqual(card.anchor,[-98,29]);assert.ok(alertUntil(card.expires).length>5);
});
test('broadcast callout truncates areas explicitly, uses readable ink, bounds controls',()=>{
 assert.equal(alertAreaText(['A','B','C','D','E','F']),'A, B, C, D, E +1 MORE');
 assert.equal(alertAreaText([]),'AREA DETAILS UNAVAILABLE');assert.equal(alertInk('#ffffff'),'#111417');assert.equal(alertInk('#000000'),'#fff');assert.deepEqual(clampAlertBox({x:99,y:99,width:80,scale:5}),{x:35,y:66,width:65,scale:1.35});assert.ok(alertRank(feature({severity:'Extreme'}))>alertRank(feature()));
});
