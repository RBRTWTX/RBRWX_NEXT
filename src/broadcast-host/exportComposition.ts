import type {Map as WeatherMap} from 'maplibre-gl';
import {exportMapImage,type ExportMapDocument} from './ExportMap';
import type {ProgramTitleView} from './ProgramTitle';
import type {LegendAppearance,LegendContent} from '../broadcast-graphics/keys/LegendLayout';
import type {BarAppearance} from '../broadcast-graphics/barStyles';
import {DEFAULT_LEGEND} from '../broadcast-graphics/keys/LegendLayout';
import type {AssetTemplate} from '../broadcast-graphics/assetAssignments';
import type {EwxAlert} from '../current-weather/ewx-alert-data';
import {passiveMarkup} from './ProgramMirror';
import {captureMap,PROGRAM_FRAME,encodeOutputPng} from './OutputSettings';

export interface ExportBox{x:number;y:number;w:number;h:number}
export interface ExportLayer extends ExportBox{
 id:string;name:string;kind:'title'|'legend'|'text'|'bar'|'icon'|'image'|'markup'|'asset';font:number;color?:string;background?:string;
 text?:string;time?:string;subtitle?:string;advanced?:ProgramTitleView['advanced'];keyLogoSrc?:string;appearance?:BarAppearance;legend?:LegendContent;legendAppearance?:LegendAppearance;src?:string;html?:string;
 autoLegend?:boolean;assetTemplate?:AssetTemplate;assetAlert?:EwxAlert;assetImage?:string;assetLayerImages?:Record<string,string>;
}
export interface CapturedExport {markup:string;layers:ExportLayer[];attribution:string;temperatureCredit:string;hasMap:boolean;mapDocument?:ExportMapDocument}
const finite=(v:number,fallback:number)=>Number.isFinite(v)?v:fallback;
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
export function clampExportBox<T extends ExportBox>(box:T):T{
 const w=clamp(finite(box.w,20),2,100),h=clamp(finite(box.h,8),1,100);
 return {...box,w,h,x:clamp(finite(box.x,0),0,100-w),y:clamp(finite(box.y,0),0,100-h)};
}
export function mapCrop(frame:{width:number;height:number},fit:'cover'|'contain',zoom:number,x:number,y:number){
 const ratio=(fit==='cover'?Math.max:Math.min)(frame.width/PROGRAM_FRAME.width,frame.height/PROGRAM_FRAME.height)*zoom;
 const w=PROGRAM_FRAME.width*ratio,h=PROGRAM_FRAME.height*ratio;
 return {width:w,height:h,left:(frame.width-w)/2+(w>frame.width?(w-frame.width)*x/200:0),top:(frame.height-h)/2+(h>frame.height?(h-frame.height)*y/200:0),ratio};
}
/** The live title and legend are one composition object, including its time and subtitle.
 * A weather key is only independent when the operator explicitly detaches or adds one. */
export function titleLayers(view:ProgramTitleView):ExportLayer[]{
 return [clampExportBox({id:'program-title',name:'Program title & weather key',kind:'title',x:view.box.x,y:view.box.y,w:view.box.width,h:10,font:view.box.fontScale??1,text:view.title,time:view.time,subtitle:view.subtitle,appearance:view.appearance,legend:view.legend,legendAppearance:view.legendAppearance,advanced:view.advanced})];
}
export function layerBox(layer:ExportLayer,_layers:ExportLayer[],_frame:{width:number;height:number}):ExportBox{
 return clampExportBox(layer);
}
/** Remove editing state before the DOM is placed in the PNG encoder. Intentional
 * title borders/swatches are retained; selection outlines never enter the image. */
export function cleanExportMarkup(root:HTMLElement){
 const all=[root,...root.querySelectorAll<HTMLElement>('*')];
 for(const node of all){
  const selected=node.hasAttribute('data-export-selected')||node.classList.contains('forecast-object--selected')||node.classList.contains('is-selected');
  node.removeAttribute('data-export-selected');
  node.classList.remove('forecast-object--selected','is-selected');
  if(selected){node.style.outline='none';node.style.outlineOffset='0';}
 }
 root.querySelectorAll('.export-selection,.export-editor-outline,.export-safe-guides,.wx-edge,.forecast-resize-handle,.forecast-inline-controls,.wx-inline-controls').forEach(n=>n.remove());
 passiveMarkup(root);
}
export function newExportLayer(kind:ExportLayer['kind'],id=crypto.randomUUID()):ExportLayer{
 const base:ExportLayer={id,name:kind==='bar'?'Lower third':kind==='image'?'Image':kind==='legend'?'Weather key':kind==='title'?'Title':kind==='icon'?'Symbol':'Text',kind,x:8,y:72,w:45,h:10,font:1,color:'#ffffff',background:kind==='bar'?'#102a46':'transparent'};
 if(kind==='title')return {...base,x:3,y:3,w:94,text:'WEATHER UPDATE',appearance:{design:'broadcast'}};
 if(kind==='legend')return {...base,x:5,y:15,w:90,h:12,legendAppearance:DEFAULT_LEGEND};
 if(kind==='icon'||kind==='image')return {...base,x:55,y:30,w:18,h:20,text:kind==='icon'?'☀':undefined};
 return {...base,text:kind==='bar'?'WEATHER UPDATE':'Add text'};
}
function prefixSvgIds(node:HTMLElement){
 const ids=new Map<string,string>();for(const n of node.querySelectorAll('[id]')){const id=n.id,next='export-'+id;ids.set(id,next);n.id=next;}
 for(const n of node.querySelectorAll('*'))for(const attr of [...n.attributes]){
  let value=attr.value;for(const [before,after] of ids){value=value.replaceAll(`url(#${before})`,`url(#${after})`);if(value==='#'+before)value='#'+after;}
  if(value!==attr.value)n.setAttribute(attr.name,value);
 }
}
/** Snapshot the currently rendered geographic frame; do not touch the live map
 * camera, program dimensions, provider, title, or underlying scene document. */
export async function captureExportSource(stage:HTMLElement,map:WeatherMap|null,mapDocument?:ExportMapDocument,asset?:{template:AssetTemplate;alert?:EwxAlert}|{template:AssetTemplate;alert?:EwxAlert}[]|null):Promise<CapturedExport>{
 const hasMap=!stage.querySelector('.operator-map-layer--behind-graphic');
 const bounds=stage.getBoundingClientRect();
 const clone=stage.cloneNode(true) as HTMLElement;
 const layers:ExportLayer[]=[];
 const originals=[...stage.querySelectorAll<HTMLElement>('.wx-resize-box')];
 const copies=[...clone.querySelectorAll<HTMLElement>('.wx-resize-box')];
 for(const [i,node] of originals.entries()){
  const copy=copies[i];if(!copy||node.closest('.program-title-layer')||node.closest('.forecast-graphic-stage'))continue;
  const r=node.getBoundingClientRect();if(!r.width||!r.height){copy.remove();continue;}
  const box=clampExportBox({x:(r.left-bounds.left)/bounds.width*100,y:(r.top-bounds.top)/bounds.height*100,w:r.width/bounds.width*100,h:r.height/bounds.height*100});
  const bar=node.querySelector<HTMLElement>('.wxg-bar,.synoptic-lower');
  if(bar&&node.querySelector('[data-inline-text]')){
   layers.push({...box,id:'program-bar-'+i,name:bar.classList.contains('wxg-ticker')?'Ticker':'Lower third',kind:'bar',text:node.querySelector('[data-inline-text]')?.textContent??'',font:1,color:'#ffffff',background:'#102a46'});
  }else{
   Object.assign(copy.style,{position:'relative',inset:'auto',left:'0px',top:'0px',width:'100%',height:'100%'});
   passiveMarkup(copy);layers.push({...box,id:'program-item-'+i,name:node.querySelector('[aria-label]')?.getAttribute('aria-label')??'Program overlay',kind:'markup',html:copy.outerHTML,font:1});
  }
  copy.remove();
 }
 // Asset graphics are individually editable in Export Studio, not flattened into the map.
 const activeAssets=Array.isArray(asset)?asset:asset?[asset]:[];
 const assetOriginals=[...stage.querySelectorAll<HTMLElement>('[data-asset-overlay]')],assetCopies=[...clone.querySelectorAll<HTMLElement>('[data-asset-overlay]')];
 for(const [i,node] of assetOriginals.entries()){
  const copy=assetCopies[i];if(!copy)continue;const r=node.getBoundingClientRect();
  if(r.width&&r.height){const box=clampExportBox({x:(r.left-bounds.left)/bounds.width*100,y:(r.top-bounds.top)/bounds.height*100,w:r.width/bounds.width*100,h:r.height/bounds.height*100});Object.assign(copy.style,{position:'relative',inset:'auto',left:'0',top:'0',width:'100%',height:'100%'});passiveMarkup(copy);const asset=activeAssets.find(a=>a.template.id===node.dataset.assetOverlay);if(asset){layers.push({...box,id:'asset-'+asset.template.id,name:asset.template.name,kind:'asset',assetTemplate:structuredClone(asset.template),assetAlert:asset.alert?structuredClone(asset.alert):undefined,assetImage:node.querySelector<HTMLImageElement>('.asset-card-image img')?.src??'',assetLayerImages:Object.fromEntries([...node.querySelectorAll<HTMLElement>('[data-asset-layer]')].map(el=>[el.dataset.assetLayer!,el.querySelector('img')?.src??''])),font:1});}else layers.push({...box,id:'asset-'+node.dataset.assetOverlay,name:node.dataset.assetName??'Asset graphic',kind:'markup',html:copy.outerHTML,font:1});}copy.remove();
 }
 clone.querySelectorAll('.asset-broadcast-layer').forEach(n=>n.remove());
 const attribution=stage.querySelector('.maplibregl-ctrl-attrib-inner')?.textContent?.trim()??'';
 const temperatureCredit=stage.querySelector('.observed-temp-credit')?.textContent?.trim()??'';
 clone.querySelectorAll('.program-title-layer,.forecast-graphic-stage,.maplibregl-control-container,.map-title-card,.observed-temp-credit').forEach(e=>e.remove());
 if(mapDocument)clone.querySelectorAll('.operator-map-layer,.synoptic-objects,.surface-overlay-layer,.onair-drawing,.onair-timings,.onair-tool-hint,.alert-callout-layer,.placefile-credit').forEach(e=>e.remove());
 const mapImage=hasMap&&map&&!mapDocument?await captureMap(map):null;
 if(hasMap&&!mapImage&&!mapDocument)throw Error('Program map is not ready.');
 clone.querySelectorAll('canvas').forEach(canvas=>{if(!mapImage){canvas.remove();return;}const i=document.createElement('img');i.src=mapImage;i.className=canvas.className;i.alt='';i.style.cssText=canvas.style.cssText;i.style.width='100%';i.style.height='100%';canvas.replaceWith(i);});
 if(!hasMap)clone.querySelector('.operator-map-layer')?.remove();
 const crawls=stage.querySelectorAll<HTMLElement>('.ewx-alert-crawl,.wxg-crawl');
 clone.querySelectorAll<HTMLElement>('.ewx-alert-crawl,.wxg-crawl').forEach((e,i)=>{if(crawls[i])e.style.transform=getComputedStyle(crawls[i]).transform;e.style.animation='none';});
 prefixSvgIds(clone);cleanExportMarkup(clone);
 return {markup:clone.innerHTML,layers,attribution,temperatureCredit,hasMap,mapDocument};
}
export async function renderExportStage(stage:HTMLElement,width:number,height:number,map?:WeatherMap|null):Promise<Blob>{
 const host=document.createElement('div');host.className='rbrwx-broadcast-workspace';host.style.cssText=`position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
 const mapImage=map?await exportMapImage(map):null;
 const clone=stage.cloneNode(true) as HTMLElement;
 if(mapImage){const root=clone.querySelector('.export-map-container');if(!root)throw Error('Export map canvas missing');const image=document.createElement('img');image.src=mapImage;image.alt='';image.style.cssText='width:100%;height:100%;display:block';root.replaceChildren(image);}
 Object.assign(clone.style,{left:'0px',top:'0px',width:width+'px',height:height+'px',transform:'none',margin:'0',border:'0',outline:'none'});
 prefixSvgIds(clone);cleanExportMarkup(clone);host.append(clone);document.body.append(host);
 try{
  await Promise.all([...clone.querySelectorAll('img')].filter(i=>i.src).map(i=>i.decode().catch(()=>{throw Error('An image could not be loaded. Remove the affected image or refresh the export.');})));
  return await encodeOutputPng(clone,width,height);
 }finally{host.remove();}
}
