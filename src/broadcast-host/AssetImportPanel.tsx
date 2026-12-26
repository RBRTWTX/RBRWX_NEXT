import {useRef,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import type {GraphicAssetEntry} from '../forecast-graphics/model';
export const ASSET_CATEGORIES=['general','pressure','weather','alerts','logos','backgrounds','graphics'] as const;
const allowed=/\.(png|svg|webp|jpe?g)$/i;
function encoded(file:File){return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Unable to read file'));reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file);});}
export function AssetImportPanel({refresh,select}:{refresh:()=>void;select:(path:string)=>void}){
 const [category,setCategory]=useState<string>('general'),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[errors,setErrors]=useState<string[]>([]);
 const files=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),running=useRef(false);
 const importFiles=async(input:FileList|File[])=>{
  if(running.current)return;const list=Array.from(input),eligible=list.filter(f=>allowed.test(f.name));if(eligible.length>300){setStatus('Choose up to 300 supported images per batch.');return;}
  if(!eligible.length){setStatus('No supported images found.');return;}
  running.current=true;setBusy(true);setErrors([]);let count=0,last='';const issues:string[]=[];
  try{for(let i=0;i<eligible.length;i++){const file=eligible[i];setStatus('Importing '+(i+1)+' / '+eligible.length+' · '+file.name);
   try{if(file.size>15*1024*1024)throw Error('Exceeds 15 MB');const result=await invoke<GraphicAssetEntry>('import_graphic_asset',{name:file.name,category,encoded:await encoded(file)});count++;last=result.path;}catch(e){issues.push(file.name+': '+String(e));}
  }}finally{running.current=false;setBusy(false);refresh();if(last)select(last);setErrors(issues);setStatus(count+' imported · '+issues.length+' failed · '+(list.length-eligible.length)+' unsupported skipped');}
 };
 return <section className="asset-import" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void importFiles(e.dataTransfer.files);}}>
  <label>Import category<select aria-label="Import asset category" disabled={busy} value={category} onChange={e=>setCategory(e.target.value)}>{ASSET_CATEGORIES.map(c=><option key={c} value={c}>{c[0].toUpperCase()+c.slice(1)}</option>)}</select></label>
  <div className="asset-toolbar"><button disabled={busy} onClick={()=>files.current?.click()}>Import files</button><button disabled={busy} onClick={()=>folder.current?.click()}>Import folder</button><small>or drop images here · saved in RBRWX NEXT</small></div>
  <input ref={files} hidden type="file" multiple accept=".png,.svg,.webp,.jpg,.jpeg" onChange={e=>{if(e.target.files)void importFiles(e.target.files);e.target.value='';}}/>
  <input ref={el=>{folder.current=el;el?.setAttribute('webkitdirectory','');}} hidden type="file" multiple onChange={e=>{if(e.target.files)void importFiles(e.target.files);e.target.value='';}}/>
  <small role="status">{status}</small>{errors.length>0&&<details><summary>Import failures</summary>{errors.map((error,i)=><div key={i}>{error}</div>)}</details>}
 </section>;
}
