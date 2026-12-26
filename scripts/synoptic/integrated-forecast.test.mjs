import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'rbrwx-composition-'));
for(const name of ['model','providers','forecastComposition','futurecast','gfs','palette','titleKeys'])fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(new URL('../../src/synoptic/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const {precipColor,cloudColor,categories,forecastBoundaries}=require(path.join(dir,'forecastComposition.js'));
const {PRODUCTS}=require(path.join(dir,'model.js')), {gridBytes}=require(path.join(dir,'providers.js'));
const byId=id=>PRODUCTS.find(p=>p.id===id);
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
test('categorical flags are independent of temperature, mixed colors and unavailable flags are explicit',()=>{
 for(let i=0;i<4;i++)assert.deepEqual(precipColor(15,Array.from({length:4},(_,j)=>i===j?1:0)),rgb(categories[i].color));
 assert.deepEqual(precipColor(25,[1,0,0,1]),rgb(categories[4].color));assert.deepEqual(precipColor(25,[0,0,0,0]),rgb(categories[5].color));assert.deepEqual(precipColor(25,[1,NaN,0,0]),rgb(categories[5].color));
 assert.equal(precipColor(0,[0,0,0,0]),null);assert.equal(precipColor(NaN,[1,0,0,0]),null);
 assert.equal(cloudColor(0),null);assert.ok(cloudColor(100)[3]>cloudColor(40)[3]);
});
test('derived boundary guidance needs both a thermal gradient and wind convergence',()=>{
 const temp=(lat,lon)=>lon*20,converging=(lat,lon)=>-lon*12,constant=()=>0;
 const bounds=[-101,30,-95,36];
 assert.ok(forecastBoundaries(temp,converging,constant,bounds).features.length>0);
 assert.equal(forecastBoundaries(temp,constant,constant,bounds).features.length,0);
 assert.equal(forecastBoundaries(constant,converging,constant,bounds).features.length,0);
 assert.equal(forecastBoundaries(()=>NaN,converging,constant,bounds).features.length,0);
});
test('combined products request every exact field from the same index and reject incomplete pairs',async()=>{
 const fields=[['REFC','entire atmosphere'],['CRAIN','surface'],['CFRZR','surface'],['CICEP','surface'],['CSNOW','surface'],['TCDC','entire atmosphere'],['TMP','2 m above ground'],['UGRD','10 m above ground'],['VGRD','10 m above ground'],['DPT','2 m above ground']];
 const old=globalThis.fetch,key='https://fixture.example/hrrr.grib2',calls=[];
 let missing=false;
 globalThis.fetch=async(url,opts)=>{assert.ok(url===key||url===key+'.idx');if(url.endsWith('.idx'))return new Response(fields.filter(f=>!missing||f[0]!=='CSNOW').map(([f,l],i)=>[i+1,i*8,'d=2026122600',f,l,'1 hour fcst'].join(':')).join('\n'));
 const range=opts.headers.Range;calls.push(range);return new Response(new Uint8Array(8),{status:206});};
 try{const result=await gridBytes(byId('hrrr-composite'),{key,time:Date.now()},new AbortController().signal);assert.equal(result.byteLength,56);assert.equal(calls.length,7);calls.splice(0);const overlay=await gridBytes({...byId('hrrr-composite'),includeBoundaries:true},{key,time:Date.now()},new AbortController().signal);assert.equal(overlay.byteLength,72);assert.equal(calls.length,9);missing=true;await assert.rejects(gridBytes(byId('hrrr-precip-type'),{key,time:Date.now()},new AbortController().signal),/lacks CSNOW/);}finally{globalThis.fetch=old;}
});
