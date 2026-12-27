/** Operator-only composition state. Neither the map nor weather provider state is mutated. */
import {assetBox,type AssetBox,type AssetLayer,type AssetTemplate} from './assetAssignments';

export type GraphicStackEntry={id:string;visible:boolean};
export const MAX_GRAPHICS=12;
/** Legacy projects stored a single string. Read it without rewriting the project. */
export function normalizeGraphicStack(raw:unknown):GraphicStackEntry[]{
 const input=typeof raw==='string'?[raw]:Array.isArray(raw)?raw:[];
 const result:GraphicStackEntry[]=[],seen=new Set<string>();
 for(const item of input){
  const id=typeof item==='string'?item:item&&typeof item==='object'?item.id:undefined;
  if(typeof id!=='string'||!id.trim()||id.length>150||seen.has(id))continue;
  seen.add(id);result.push({id,visible:typeof item==='string'||item.visible!==false});
  if(result.length===MAX_GRAPHICS)break;
 }
 return result;
}
export function addGraphic(stack:GraphicStackEntry[],id:string):GraphicStackEntry[]{
 const existing=stack.find(e=>e.id===id);
 return existing?stack.map(e=>e.id===id?{...e,visible:true}:e):normalizeGraphicStack([...stack,{id,visible:true}]);
}
export function moveGraphic(stack:GraphicStackEntry[],id:string,delta:-1|1):GraphicStackEntry[]{
 const i=stack.findIndex(e=>e.id===id),j=i+delta;if(i<0||j<0||j>=stack.length)return stack;
 const next=stack.slice();[next[i],next[j]]=[next[j],next[i]];return next;
}
export function visibleGraphics(stack:GraphicStackEntry[],templates:AssetTemplate[]):AssetTemplate[]{
 const byId=new Map(templates.filter(t=>t.trigger!=='alert').map(t=>[t.id,t]));
 return stack.flatMap(e=>{const template=byId.get(e.id);return e.visible&&template?[template]:[];});
}
export type GroupCommand='left'|'center'|'right'|'top'|'middle'|'bottom'|'distribute-x'|'distribute-y';
/** Bounds are relative to the selected unlocked layers, not the broadcast frame. */
export function arrangeGraphicLayers(layers:AssetLayer[],ids:readonly string[],command:GroupCommand):AssetLayer[]{
 const chosen=layers.filter(l=>ids.includes(l.id)&&!l.locked&&!l.hidden).map(l=>({...l,box:assetBox(l.box)}));
 if(chosen.length<2)return layers;
 const minX=Math.min(...chosen.map(l=>l.box.x)),maxX=Math.max(...chosen.map(l=>l.box.x+l.box.w));
 const minY=Math.min(...chosen.map(l=>l.box.y)),maxY=Math.max(...chosen.map(l=>l.box.y+l.box.h));
 const boxes=new Map<string,AssetBox>();
 if(command==='distribute-x'||command==='distribute-y'){
  if(chosen.length<3)return layers;
  const axis=command==='distribute-x'?'x':'y',size=axis==='x'?'w':'h';
  const sorted=chosen.slice().sort((a,b)=>a.box[axis]-b.box[axis]);
  const start=axis==='x'?minX:minY,end=axis==='x'?maxX:maxY;
  const gap=(end-start-sorted.reduce((n,l)=>n+l.box[size],0))/(sorted.length-1);
  if(gap<0)return layers; // do not silently overlap layers that cannot fit
  let cursor=start;
  for(const l of sorted){boxes.set(l.id,assetBox({...l.box,[axis]:cursor}));cursor+=l.box[size]+gap;}
 }else for(const l of chosen){
  const b=l.box;
  boxes.set(l.id,assetBox({...b,x:command==='left'?minX:command==='center'?(minX+maxX-b.w)/2:command==='right'?maxX-b.w:b.x,y:command==='top'?minY:command==='middle'?(minY+maxY-b.h)/2:command==='bottom'?maxY-b.h:b.y}));
 }
 return layers.map(l=>boxes.has(l.id)?{...l,box:boxes.get(l.id)!}:l);
}
export function snapGraphicBox(box:AssetBox,step=2):AssetBox{
 const snap=(n:number)=>Math.round(n/step)*step;
 return assetBox({x:snap(box.x),y:snap(box.y),w:snap(box.w),h:snap(box.h)});
}
export type DraftHistory={past:AssetTemplate[];present:AssetTemplate;future:AssetTemplate[];gesture?:string};
export function graphicHistory(value:AssetTemplate):DraftHistory{return {present:value,past:[],future:[]};}
export function editGraphicHistory(state:DraftHistory,value:AssetTemplate,gesture?:string):DraftHistory {
 if(state.present===value||JSON.stringify(state.present)===JSON.stringify(value))return state;
 if(value.id!==state.present.id)return graphicHistory(value);
 return {present:value,past:gesture&&gesture===state.gesture?state.past:[...state.past,state.present].slice(-40),future:[],gesture};
}
export function travelGraphicHistory(state:DraftHistory,direction:'undo'|'redo'):DraftHistory{
 if(direction==='undo'&&state.past.length)return {present:state.past.at(-1)!,past:state.past.slice(0,-1),future:[state.present,...state.future]};
 if(direction==='redo'&&state.future.length)return {present:state.future[0],past:[...state.past,state.present].slice(-40),future:state.future.slice(1)};
 return state;
}

/** Portable design documents contain only authoring fields, not live alert data,
 * current resolved values, local absolute paths, or program assignments. */
export const GRAPHIC_TEMPLATE_FORMAT='rbrwx-graphic-template-v1';
export const MAX_TEMPLATE_BYTES=256*1024;
import {ASSET_BINDINGS,newTemplate} from './assetAssignments';
const str=(v:unknown,max:number,fallback='')=>typeof v==='string'?v.slice(0,max):fallback;
const color=(v:unknown,fallback:string)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:fallback;
const number=(v:unknown,min:number,max:number,fallback:number)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
const oneOf=<T extends string>(v:unknown,choices:readonly T[],fallback:T):T=>typeof v==='string'&&choices.includes(v as T)?v as T:fallback;
function portableBox(v:any,fallback:AssetBox):AssetBox{return assetBox({x:number(v?.x,0,100,fallback.x),y:number(v?.y,0,100,fallback.y),w:number(v?.w,8,100,fallback.w),h:number(v?.h,6,100,fallback.h)});}
export function portableTemplate(template:AssetTemplate):string{
 return JSON.stringify({format:GRAPHIC_TEMPLATE_FORMAT,template:{...template,trigger:'manual',scene:'',event:''}},null,2);
}
export function readPortableTemplate(text:string,id:string,assetPaths:ReadonlySet<string>):AssetTemplate{
 if(new TextEncoder().encode(text).byteLength>MAX_TEMPLATE_BYTES)throw Error('Template exceeds 256 KB');
 const parsed=JSON.parse(text);if(!parsed||parsed.format!==GRAPHIC_TEMPLATE_FORMAT||!parsed.template||typeof parsed.template!=='object')throw Error('Not a supported RBRWX graphic template');
 const t=parsed.template,base=newTemplate(id);
 if(!Array.isArray(t.layers)&&t.layers!==undefined)throw Error('Invalid composition layers');
 if(t.layers?.length>20)throw Error('Template has more than 20 layers');
 const asset=(v:unknown)=>{if(!v)return '';if(typeof v!=='string'||!assetPaths.has(v))throw Error('Import the referenced local asset first: '+str(v,100));return v;};
 const name=str(t.name,70).trim();if(!name)throw Error('Template needs a name');
 const design=oneOf(t.design,['image','card','banner','lower-third','composition'] as const,'card'),path=asset(t.path);
 if(design==='image'&&!path)throw Error('Image-only template has no available image');
 return {...base,name,design,path,headline:str(t.headline,100),body:str(t.body,500),color:color(t.color,base.color),background:color(t.background,base.background),box:portableBox(t.box,base.box),layers:(t.layers??[]).map((l:any,i:number)=>{
  if(!l||typeof l!=='object')throw Error('Invalid layer');
  return {id:id+'-'+i,kind:oneOf(l.kind,['text','image','shape'] as const,'text'),text:str(l.text,500),path:asset(l.path),box:portableBox(l.box,{x:5,y:5,w:90,h:20}),color:color(l.color,'#ffffff'),background:typeof l.background==='string'?color(l.background,'#000000'):undefined,opacity:number(l.opacity,0,1,1),size:number(l.size,.3,3,1),binding:oneOf(l.binding,ASSET_BINDINGS,'manual'),align:oneOf(l.align,['left','center','right'] as const,'center'),letterCase:oneOf(l.letterCase,['original','upper','lower'] as const,'original'),weight:oneOf(l.weight,['400','600','700','900'] as const,'700'),font:str(l.font,40,'arial'),prefix:str(l.prefix,60),suffix:str(l.suffix,60),missing:oneOf(l.missing,['dash','blank','unavailable'] as const,'dash'),hidden:l.hidden===true,locked:l.locked===true,name:str(l.name,70),shape:oneOf(l.shape,['rectangle','rounded','ellipse'] as const,'rectangle'),imageFit:oneOf(l.imageFit,['contain','cover','fill'] as const,'contain'),borderColor:color(l.borderColor,'#ffffff'),borderWidth:number(l.borderWidth,0,4,0)};
 })};
}
