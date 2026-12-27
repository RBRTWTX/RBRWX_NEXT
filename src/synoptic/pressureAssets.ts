import {useEffect,useState} from 'react';
import {loadAsset,readAssetGeneration,useAssetGeneration} from '../broadcast-graphics/assetCache';
import highDisc from './pressure-assets/high-disc.webp?inline';
import highWhite from './pressure-assets/high-white.webp?inline';
import lowDisc from './pressure-assets/low-disc.webp?inline';
import lowMetal from './pressure-assets/low-metal.webp?inline';
import lowWhite from './pressure-assets/low-white.webp?inline';
import {useSceneRecords} from '../broadcast-graphics/sceneDocuments';
import {normalizePressureStyle,type PressureStyle,type PressureKind} from './pressurePresentation';
export type PressureArtwork={id:string;name:string;src:string;dimensions:readonly[number,number];bounds:readonly[number,number,number,number]};
const artworks:PressureArtwork[]=[
 {id:'high-disc',name:'Blue circulation disc',src:highDisc,dimensions:[2048,2048],bounds:[177,239,1865,1810]},
 {id:'high-white',name:'White / blue circulation',src:highWhite,dimensions:[1423,1328],bounds:[115,59,1308,1252]},
 {id:'low-disc',name:'Red circulation disc',src:lowDisc,dimensions:[2048,2048],bounds:[177,239,1865,1810]},
 {id:'low-metal',name:'Metallic red disc',src:lowMetal,dimensions:[2048,2048],bounds:[64,188,1979,1859]},
 {id:'low-white',name:'White / red circulation',src:lowWhite,dimensions:[1423,1328],bounds:[115,59,1308,1252]},
];
export const pressureArtworks=(kind:PressureKind)=>artworks.filter(a=>a.id.startsWith(kind==='H'?'high-':'low-'));
export const pressureArtwork=(kind:PressureKind,style:PressureStyle)=>pressureArtworks(kind).find(a=>a.id===(kind==='H'?style.high:style.low));
export function usePressureStyle(){
 const [records,setRecords]=useSceneRecords<PressureStyle>('pressure-symbols',()=>({}));
 const style=normalizePressureStyle(records.global);
 const save=(patch:Partial<PressureStyle>)=>setRecords(old=>({...old,global:normalizePressureStyle({...normalizePressureStyle(old.global),...patch})}));
 return [style,save] as const;
}

export function usePressureArtwork(kind:PressureKind,style:PressureStyle):PressureArtwork|undefined{
 const id=kind==='H'?style.high:style.low;
 const [custom,setCustom]=useState<PressureArtwork>();
 const generation=useAssetGeneration();
 useEffect(()=>{if(!id.startsWith('asset:'))return;let active=true;
  void loadAsset(id.slice(6)).then(src=>new Promise<PressureArtwork>((resolve,reject)=>{
   const image=new Image();image.onerror=()=>reject(Error('Invalid image'));image.onload=()=>{
    const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h){reject(Error('Missing dimensions'));return;}
    let bounds:PressureArtwork['bounds']=[0,0,w,h];
    try{const c=document.createElement('canvas'),k=Math.min(1,512/Math.max(w,h));c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0,c.width,c.height);const pixels=ctx.getImageData(0,0,c.width,c.height).data;let l=c.width,t=c.height,r=0,b=0;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(pixels[(y*c.width+x)*4+3]>24){l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);}if(r>l&&b>t)bounds=[l*w/c.width,t*h/c.height,r*w/c.width,b*h/c.height];}catch{/* use full image dimensions */}
    resolve({id,name:id.split('/').at(-1)??id,src,dimensions:[w,h],bounds});
   };image.src=src;
  })).then(art=>{if(active&&generation===readAssetGeneration())setCustom(art);}).catch(()=>{if(active&&generation===readAssetGeneration())setCustom(undefined);});
  return()=>{active=false;};
 },[id,generation]);
 return id.startsWith('asset:')?(custom?.id===id?custom:undefined):pressureArtwork(kind,style);
}
