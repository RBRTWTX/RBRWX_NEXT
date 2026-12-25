import {useEffect,useRef,useState,type ReactNode} from 'react';
import {invoke} from '@tauri-apps/api/core';
import type {Map as WeatherMap} from 'maplibre-gl';
import {passiveMarkup} from './ProgramMirror';

export const OUTPUT_PRESETS=[
 {name:'Widescreen',ratio:'16:9',width:1920,height:1080},
 {name:'Square',ratio:'1:1',width:1080,height:1080},
 {name:'Portrait',ratio:'4:5',width:1080,height:1350},
 {name:'Tall',ratio:'9:16',width:1080,height:1920},
] as const;
export interface OutputSettings {width:number;height:number;preview:number;dock:number}
const key='rbrwx.output-settings.v1';
const defaultSettings:OutputSettings={width:1920,height:1080,preview:90,dock:34};
const limit=(value:unknown,min:number,max:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)?Math.round(Math.max(min,Math.min(max,value))):fallback;
export function useOutputSettings(){
 const [settings,setSettings]=useState<OutputSettings>(()=>{try{const x=JSON.parse(localStorage.getItem(key)??'{}');return {width:limit(x.width,480,3840,1920),height:limit(x.height,480,3840,1080),preview:limit(x.preview,50,100,90),dock:limit(x.dock,23,48,34)};}catch{return defaultSettings;}});
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(settings));}catch{}},[settings]);
 return [settings,setSettings] as const;
}
export function OutputPreview({settings,children,menu}:{settings:OutputSettings;children:ReactNode;menu:ReactNode}){
 const wrap=useRef<HTMLElement>(null);
 const [size,setSize]=useState({width:1,height:1});
 useEffect(()=>{const node=wrap.current!;const resize=()=>setSize({width:node.clientWidth,height:node.clientHeight});const observer=new ResizeObserver(resize);observer.observe(node);resize();return()=>observer.disconnect();},[]);
 const scale=Math.max(.001,Math.min((size.width-12)/settings.width,(size.height-12)/settings.height)*settings.preview/100);
 return <section className="operator-preview-wrap" ref={wrap} aria-label="Program preview">
   <section className="map-stage operator-canvas-stage" style={{width:settings.width,height:settings.height,left:(size.width-settings.width*scale)/2,top:(size.height-settings.height*scale)/2,transform:`scale(${scale})`,transformOrigin:'top left'}}>{children}</section>
   {menu}
   <span className="preview-size-note">{settings.width} × {settings.height} · Preview {settings.preview}%</span>
 </section>;
}
export function OutputDialog({settings,change,exporting,onExport}:{settings:OutputSettings;change:(v:OutputSettings)=>void;exporting:boolean;onExport:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const current=OUTPUT_PRESETS.find(p=>p.width===settings.width&&p.height===settings.height);
 return <>
  <button type="button" className="output-size-button" onClick={()=>dialog.current?.showModal()} title="Output size and operator preview settings">SIZE · {current?.ratio??'CUSTOM'}</button>
  <dialog ref={dialog} className="output-dialog" aria-label="Output and preview settings">
   <header><div><h2>Output &amp; preview</h2><small>PNG dimensions are independent of the operator preview.</small></div><button type="button" aria-label="Close output settings" onClick={()=>dialog.current?.close()}>×</button></header>
   <div className="output-dialog-body">
    <h3>PNG format</h3><div className="output-presets">{OUTPUT_PRESETS.map(p=><button key={p.ratio} type="button" aria-pressed={current===p} onClick={()=>change({...settings,width:p.width,height:p.height})}><span className="output-format-symbol" style={{aspectRatio:`${p.width}/${p.height}`,width:p.width>=p.height?48:48*p.width/p.height}}/><strong>{p.name}</strong><small>{p.width} × {p.height}</small></button>)}</div>
    <div className="output-custom"><label>Width (px)<input type="number" aria-label="Output width" min={480} max={3840} step={1} key={'w'+settings.width} defaultValue={settings.width} onBlur={e=>change({...settings,width:limit(Number(e.target.value),480,3840,settings.width)})}/></label><label>Height (px)<input type="number" aria-label="Output height" min={480} max={3840} step={1} key={'h'+settings.height} defaultValue={settings.height} onBlur={e=>change({...settings,height:limit(Number(e.target.value),480,3840,settings.height)})}/></label></div>
    <h3>Operator workspace</h3>
    <label className="output-range">Preview size <output>{settings.preview}%</output><input type="range" aria-label="Preview size" min={50} max={100} value={settings.preview} onChange={e=>change({...settings,preview:Number(e.target.value)})}/></label>
    <label className="output-range">Lower information panel <output>{settings.dock}%</output><input type="range" aria-label="Lower information panel" min={23} max={48} value={settings.dock} onChange={e=>change({...settings,dock:Number(e.target.value)})}/></label>
    <small>Changing only the preview or panel size never changes PNG pixels. Changing the PNG format reframes the map; forecast graphics retain their original proportions.</small>
   </div>
   <footer><button type="button" onClick={()=>change(defaultSettings)}>Reset defaults</button><button type="button" disabled={exporting} onClick={()=>{dialog.current?.close();onExport();}}>Export PNG</button><button type="button" onClick={()=>dialog.current?.close()}>Done</button></footer>
  </dialog>
 </>;
}
function captureMap(map:WeatherMap):Promise<string>{
 return new Promise((resolve,reject)=>{
  const render=()=>{clearTimeout(timeout);try{const source=map.getCanvas(),canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;const ctx=canvas.getContext('2d');if(!ctx||!canvas.width||!canvas.height)throw Error('Map canvas is not ready');ctx.drawImage(source,0,0);resolve(canvas.toDataURL('image/png'));}catch(error){reject(error);}};
  const timeout=setTimeout(()=>{map.off('render',render);reject(Error('Map did not render in time'));},8000);
  map.once('render',render);map.triggerRepaint();
 });
}
/** Export the logical program stage, never the scaled operator preview. */
export async function renderProgramPng(stage:HTMLElement,map:WeatherMap|null):Promise<Blob>{
 const width=stage.clientWidth,height=stage.clientHeight;
 if(!width||!height)throw Error('Program canvas has no size');
 const mapVisible=!stage.querySelector('.operator-map-layer--behind-graphic');
 if(mapVisible&&!map)throw Error('Map is not ready');
 const mapImage=mapVisible&&map?await captureMap(map):null;
 const host=document.createElement('div');host.className='rbrwx-broadcast-workspace';host.style.cssText=`position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
 const clone=stage.cloneNode(true) as HTMLElement;
 Object.assign(clone.style,{left:'0px',top:'0px',width:`${width}px`,height:`${height}px`,transform:'none',margin:'0',border:'0'});
 clone.querySelectorAll('canvas').forEach(canvas=>{if(!mapImage){canvas.remove();return;}const image=document.createElement('img');image.className=canvas.className;image.style.cssText=canvas.style.cssText;image.style.width='100%';image.style.height='100%';image.src=mapImage;image.alt='';canvas.replaceWith(image);});
 // Freeze crawls where the operator saw them; remove all edit/tool chrome.
 const originals=stage.querySelectorAll<HTMLElement>('.ewx-alert-crawl,.wxg-crawl');
 clone.querySelectorAll<HTMLElement>('.ewx-alert-crawl,.wxg-crawl').forEach((n,i)=>{n.style.transform=getComputedStyle(originals[i]).transform;n.style.animation='none';});
 passiveMarkup(clone);
 host.append(clone);document.body.append(host);
 try{
  await Promise.all([...clone.querySelectorAll('img')].filter(i=>i.src).map(i=>i.decode().catch(()=>{throw Error('An image in the program could not be loaded for export');})));
  const {toBlob}=await import('html-to-image');
  const blob=await toBlob(clone,{width,height,canvasWidth:width,canvasHeight:height,pixelRatio:1,skipFonts:true,backgroundColor:'#101b20',style:{transform:'none'}});
  if(!blob||!blob.size)throw Error('PNG encoder returned no image');
  return blob;
 }finally{host.remove();}
}
export async function saveProgramPng(blob:Blob):Promise<string>{
 if('__TAURI_INTERNALS__' in window){
  const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
  return invoke<string>('save_program_png',{data});
 }
 const name='RBRWX_'+new Date().toISOString().replace(/[:.]/g,'-')+'.png',url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);return name;
}
