import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),ts=require('../broadcast/vendor/typescript/typescript.cjs'),root=fileURLToPath(new URL('../../src/',import.meta.url)),cache=new Map();
function load(file){const absolute=path.resolve(root,file);if(cache.has(absolute))return cache.get(absolute);const exports={};cache.set(absolute,exports);const code=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',code)(exports,s=>s.startsWith('.')?load(path.resolve(path.dirname(absolute),s+'.ts')):require(s));return exports;}
const g=load('broadcast-graphics/graphicWorkspace.ts'),{newTemplate,starterTemplate}=load('broadcast-graphics/assetAssignments.ts');
test('graphic stacks migrate strings, deduplicate, bound entries and preserve hide/order',()=>{
 const old=g.normalizeGraphicStack('old');assert.deepEqual(old,[{id:'old',visible:true}]);let stack=g.addGraphic(old,'new');stack=g.moveGraphic(stack,'new',-1);assert.deepEqual(stack.map(e=>e.id),['new','old']);stack[0].visible=false;
 assert.equal(g.visibleGraphics(stack,[newTemplate('old'),newTemplate('new')])[0].id,'old');
 assert.equal(g.visibleGraphics(stack,[{...newTemplate('old'),trigger:'alert'}]).length,0);
 assert.equal(g.normalizeGraphicStack([...Array.from({length:25},(_,i)=>'id'+i),'id1']).length,g.MAX_GRAPHICS);
 assert.deepEqual(g.normalizeGraphicStack([null,{},42,'a','a',{id:'b',visible:false}]),[{id:'a',visible:true},{id:'b',visible:false}]);
});
test('group align and distribute preserve dimensions, skip locked/hidden layers and do not overlap',()=>{
 const layer=(id,x,w=10)=>({id,kind:'shape',box:{x,y:10,w,h:10},text:'',path:'',color:'#ffffff',binding:'manual'});
 const a=layer('a',3),b=layer('b',18),c=layer('c',73),d={...layer('d',10),locked:true},h={...layer('h',0),hidden:true},all=[a,b,c,d,h];
 const distributed=g.arrangeGraphicLayers(all,all.map(l=>l.id),'distribute-x');assert.equal(distributed[1].box.x,38);assert.strictEqual(distributed[3],d);assert.strictEqual(distributed[4],h);
 const aligned=g.arrangeGraphicLayers(all,['a','b','c'],'right');assert.deepEqual(aligned.slice(0,3).map(l=>l.box.x),[73,73,73]);assert.deepEqual(g.arrangeGraphicLayers([a,layer('x',4),layer('z',5)],['a','x','z'],'distribute-x')[0],a);
 assert.deepEqual(g.snapGraphicBox({x:91,y:91,w:20,h:20}),{x:80,y:80,w:20,h:20});
});
test('undo/redo coalesces pointer gestures and never resurrects another template',()=>{
 const a=newTemplate('a');let s=g.graphicHistory(a);s=g.editGraphicHistory(s,{...a,name:'drag 1'},'drag');s=g.editGraphicHistory(s,{...a,name:'drag 2'},'drag');assert.equal(s.past.length,1);s=g.travelGraphicHistory(s,'undo');assert.equal(s.present.name,a.name);s=g.travelGraphicHistory(s,'redo');assert.equal(s.present.name,'drag 2');s=g.editGraphicHistory(s,newTemplate('b'));assert.equal(s.past.length,0);assert.equal(s.future.length,0);
 for(let i=0;i<60;i++)s=g.editGraphicHistory(s,{...s.present,name:String(i)});assert.equal(s.past.length,40);
});
test('portable templates are bounded, never auto-activate, remap IDs and reject missing or external artwork',()=>{
 const source={...starterTemplate('was','Weather briefing'),trigger:'alert',scene:'a',event:'Tornado Warning'};let restored=g.readPortableTemplate(g.portableTemplate(source),'new',new Set());assert.equal(restored.trigger,'manual');assert.equal(restored.scene,'');assert.equal(restored.event,'');assert.ok(restored.layers.every(l=>l.id.startsWith('new-')));assert.throws(()=>g.readPortableTemplate(g.portableTemplate({...source,path:'https://bad/a.png'}),'new',new Set()),/referenced local asset/);
 assert.throws(()=>g.readPortableTemplate('x'.repeat(g.MAX_TEMPLATE_BYTES+1),'new',new Set()),/256 KB/);assert.throws(()=>g.readPortableTemplate(g.portableTemplate({...source,layers:Array(21).fill(source.layers[0])}),'new',new Set()),/20 layers/);
 restored=g.readPortableTemplate(g.portableTemplate({...source,layers:[{...source.layers[0],path:'assets/a.png',opacity:9,shape:'ellipse',imageFit:'cover',borderWidth:50}]}),'new',new Set(['assets/a.png']));assert.equal(restored.layers[0].opacity,1);assert.equal(restored.layers[0].shape,'ellipse');assert.equal(restored.layers[0].borderWidth,4);
});
test('multiple frozen overlays are captured in order as editable assets, UI guides remain outside program',()=>{
 const read=f=>fs.readFileSync(path.join(root,f),'utf8'),host=read('broadcast-host/AssetStudio.tsx'),capture=read('broadcast-host/exportComposition.ts'),studio=read('broadcast-host/ExportStudio.tsx');
 assert.match(host,/activeList.map\(active/);assert.match(host,/automatic\?\[\{template:automatic.template,alert:automatic.alert\}\]/);assert.match(capture,/activeAssets.find\(a=>a.template.id===node.dataset.assetOverlay\)/);assert.match(studio,/captureExportSource\(stage,map,document,assets.activeList\)/);assert.match(host,/editable&&selectedLayer===layer.id/);
});
