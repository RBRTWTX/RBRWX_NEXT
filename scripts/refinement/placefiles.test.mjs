import {validateStyleMin} from '@maplibre/maplibre-gl-style-spec';import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),root=fileURLToPath(new URL('../../src/modules/',import.meta.url)),cache=new Map();
// Use the platform's path implementation, not a slash-specific suffix.
function isProviderModule(file,modulesRoot,paths=path){return paths.relative(modulesRoot,file)===paths.join('placefiles','provider.ts');}
function load(file){file=path.resolve(root,file);if(isProviderModule(file,root))return {placefileProviders:{get(){throw Error('Use injected provider');}}};if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,s=>s.startsWith('.')?load(path.resolve(path.dirname(file),s+'.ts')):require(s));return exports;}
const model=load('placefiles/model.ts'),{parsePlacefile,parseGeoJson,parseCsv}=load('placefiles/parser.ts'),{ProviderQueue,ProviderRegistry}=load('core/providers.ts'),{PlacefileRuntime,snapshots}=load('placefiles/runtime.ts'),{persistLibrary,loadLibrary}=load('placefiles/storage.ts'),{PlacefileMapLayers,frozenPlacefiles,stripPlacefileStyle,PREFIX}=load('placefiles/mapLayers.ts');
const make=(id='one')=>({...model.newSource(id,'local','placefile','base'),id,enabled:true,text:'Place: 29, -98, Test'});
const result=(s)=>({data:{parsed:parsePlacefile(s.text),sprites:[]},receivedAt:1,expiresAt:1e15,refreshAfterMs:60000,warnings:[],source:s.name});
const tick=()=>new Promise(r=>setTimeout(r,10));
test('provider test stub matches both Windows and POSIX absolute paths without matching unrelated files',()=>{
 for(const [paths,base] of [[path.win32,'C:/Projects/RBRWX_NEXT/src/modules'],[path.posix,'/workspace/RBRWX_NEXT/src/modules']]){
  const modulesRoot=paths.resolve(base);
  assert.equal(isProviderModule(paths.join(modulesRoot,'placefiles','provider.ts'),modulesRoot,paths),true);
  assert.equal(isProviderModule(paths.join(modulesRoot,'placefiles','runtime.ts'),modulesRoot,paths),false);
  assert.equal(isProviderModule(paths.join(modulesRoot,'other','placefiles','provider.ts'),modulesRoot,paths),false);
 }
});
test('GR core parses timed, colored and sized symbols, coordinates and geometry',()=>{
 const parsed=parsePlacefile('Title: Test\nRefreshSeconds: 30\nThreshold: 100\nColor: 20 40 80 128\nFont: 1, 20, 1, Arial\nTimeRange: 2026-12-27T00:00:00Z 2026-12-28T00:00:00Z\nText: 29, -98, 1, "Hello, world", "Detail"\nLine: 4, 0, road\n29,-98\n30,-97\nEnd:\nTimeRange:\nIconFile: 1, 16, 16, 8, 8, x.png\nObject: 29,-98\nIcon: 10, -4, 90, 1, 2, detail\nEnd:');
 assert.equal(parsed.title,'Test');assert.equal(parsed.refreshMs,30000);assert.deepEqual(parsed.warnings,[]);const [a,b,c]=parsed.features.features;
 assert.deepEqual(a.geometry.coordinates,[-98,29]);assert.equal(a.properties.label,'Hello, world');assert.equal(a.properties.alpha,128/255);assert.equal(b.properties.width,4);assert.equal(c.properties.icon,'1:2');assert.equal(c.properties.offsetY,4);
 assert.equal(model.visibleFeatures(parsed.features,Date.parse('2026-12-27T12:00Z'),99).features.length,3);
 assert.equal(model.visibleFeatures(parsed.features,Date.parse('2026-12-28T00:00Z'),99).features.length,1);assert.equal(model.visibleFeatures(parsed.features,Date.now(),101).features.length,0);
});
test('unsupported and malformed geometry fail closed, with bounded resource use',()=>{
 const p=parsePlacefile('Color: 10 20 30\nLine: 4, 0\n29,-98\n30,-97,255,2,3\nEnd:\nObject: 29,-98\nText: 1,2,1,unclosed');assert.equal(p.features.features.length,0);assert.equal(p.warnings.length,2);
 assert.throws(()=>parsePlacefile('x'.repeat(model.MAX_BYTES+1)),/2 MB/);
 assert.throws(()=>parsePlacefile('Place: 29,-98,Test\n'.repeat(model.MAX_FEATURES+1)),/limit exceeded/);
 const poly=parsePlacefile('Polygon:\n0,0\n0,5\n5,5\n5,0\n0,0\n1,1\n1,2\n2,2\n2,1\n1,1\n10,10\n10,11\n11,11\n10,10\nEnd:').features.features[0].geometry;
 assert.equal(poly.type,'MultiPolygon');assert.equal(poly.coordinates[0].length,2);assert.equal(poly.coordinates.length,2);
});
test('GeoJSON and CSV coordinate validation and safe normalized styling',()=>{
 const geo=parseGeoJson(JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[-98,29]},properties:{name:'A',color:'url(x)'}},{type:'Feature',geometry:{type:'Point',coordinates:[400,29]}}]}));
 assert.equal(geo.features.features.length,1);assert.equal(geo.features.features[0].properties.rgb,'#72c8ed');assert.equal(geo.warnings.length,1);
 const csv=parseCsv('latitude,longitude,name\n29,-98,"A,B"\n99,0,invalid');assert.equal(csv.features.features[0].properties.label,'A,B');assert.equal(csv.warnings.length,1);
 assert.throws(()=>parseCsv('name,value\na,b'),/requires/);
});
test('public HTTPS, explicit location opt-in, same-origin icons and per-scene storage limits',()=>{
 for(const url of ['http://example.com','https://127.0.0.1','https://[::1]','https://x.local','https://x.internal','https://x.test','https://a:b@example.com','https://example.com:444','https://example.com/#x'])assert.throws(()=>model.sanitizeRemoteUrl(url),url);
 const s={...make(),kind:'remote',url:'https://example.com/feed?q=1'};assert.equal(model.requestUrl(s,{lat:29,lon:-98}),s.url);assert.match(model.requestUrl({...s,sendLocation:true},{lat:29,lon:-98}),/lat=29.000&lon=-98.000/);assert.equal(model.iconUrl(s.url,'x.png'),'https://example.com/x.png');assert.throws(()=>model.iconUrl(s.url,'https://other.com/x.png'),/Cross-origin/);
 let raw;const storage={getItem:()=>raw,setItem:(_,v)=>raw=v};persistLibrary(storage,[make()]);assert.equal(loadLibrary(storage).sources[0].enabled,true);const before=raw;assert.throws(()=>persistLibrary(storage,Array.from({length:9},(_,i)=>make('id-'+i))),/Maximum 8/);assert.equal(raw,before);
});
test('provider registry and queue enforce cancellation and bounded concurrency',async()=>{
 const registry=new ProviderRegistry();registry.register({id:'a',load:async()=>1});assert.throws(()=>registry.register({id:'a'}));assert.throws(()=>registry.get('b'));
 const queue=new ProviderQueue(1),c1=new AbortController(),c2=new AbortController();let finish,started=false;
 const one=queue.run(c1.signal,()=>new Promise(r=>finish=r));const two=queue.run(c2.signal,async()=>{started=true;return 2;});await tick();c2.abort();await assert.rejects(two,/cancelled/);assert.equal(started,false);c1.abort();finish(1);await assert.rejects(one,/cancelled/);
});
test('runtime never fetches inactive, deleted, disabled or forecast sources; edits reject old completions',async()=>{
 let statuses={},calls=[];const runtime=new PlacefileRuntime(s=>statuses=s,(q,signal)=>new Promise(resolve=>calls.push({q,signal,resolve})));
 const s=make(),center={lat:29,lon:-98};runtime.configure([s],'other',true,center);await tick();assert.equal(calls.length,0);
 runtime.configure([s],'base',true,center);await tick();assert.equal(calls.length,1);
 const edited={...s,text:'Place: 30,-99,Edited'};runtime.configure([edited],'base',true,center);await tick();assert.equal(calls[0].signal.aborted,true);calls[0].resolve(result(s));calls[1].resolve(result(edited));await tick();assert.equal(snapshots([edited],statuses,'base',true,10,10)[0].data.parsed.features.features[0].properties.label,'Edited');
 assert.equal(snapshots([s],statuses,'base',true,10,10).length,0);
 runtime.configure([edited],'base',false,center);assert.deepEqual(statuses,{});runtime.dispose();
});
test('map layers only touch their own IDs and frozen exports do not share mutable source data',()=>{
 const layers=new Map([['base',{id:'base'}]]),sources=new Map(),events=new Map(),map={on:(k,f)=>events.set(k,f),off:k=>events.delete(k),getBounds:()=>({getWest:()=>-99,getEast:()=>-98}),getCenter:()=>({lat:29}),getLayer:id=>layers.get(id),getSource:id=>sources.get(id),isStyleLoaded:()=>true,getStyle:()=>({layers:[...layers.values()],sources:Object.fromEntries(sources)}),addSource:(id,s)=>sources.set(id,{...s,setData(data){this.data=data;}}),removeSource:id=>sources.delete(id),addLayer:l=>layers.set(l.id,l),removeLayer:id=>layers.delete(id),moveLayer:()=>{},hasImage:()=>false};
 const r=new PlacefileMapLayers(map),snap={id:'one',name:'one',opacity:1,data:result(make()).data,receivedAt:1,validAt:10};r.set([snap]);assert.equal(layers.size,6);const specification={version:8,glyphs:'https://example.com/{fontstack}/{range}.pbf',sources:{[PREFIX+'one']:{type:'geojson',data:sources.get(PREFIX+'one').data}},layers:[...layers.values()].slice(1)};assert.deepEqual(validateStyleMin(specification).map(e=>e.message),[]);const frozen=frozenPlacefiles(map);frozen[0].data.parsed.features.features[0].properties.label='changed';assert.notEqual(frozenPlacefiles(map)[0].data.parsed.features.features[0].properties.label,'changed');const stripped=stripPlacefileStyle(map.getStyle());assert.deepEqual(stripped.layers,[{id:'base'}]);r.dispose();assert.deepEqual([...layers.keys()],['base']);assert.equal(sources.size,0);assert.equal(events.size,0);
});
