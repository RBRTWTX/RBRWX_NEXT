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
