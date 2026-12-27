import type {ExportBox} from './exportComposition';

/** Export-only document layouts. The live program and weather scene stay untouched. */
export const POST_LAYOUTS=[
 {id:'as-is',name:'As is',description:'Full-frame map or graphic'},
 {id:'map-left',name:'Media left',description:'Map / graphic beside details'},
 {id:'map-right',name:'Media right',description:'Details beside the map / graphic'},
 {id:'map-top',name:'Media above',description:'Map / graphic above details'},
 {id:'map-bottom',name:'Media below',description:'Details above the map / graphic'},
 {id:'report',name:'Report page',description:'Document-style graphic with details'},
 {id:'custom',name:'Custom arrangement',description:'Exact media and detail panel positions'},
] as const;
export type PostLayoutId=typeof POST_LAYOUTS[number]['id'];
export type PostTheme='broadcast'|'paper'|'dark';
export interface PostDetails {
 headline:string;summary:string;timing:string;impacts:string;actions:string;footer:string;
}
export interface PostLayout {
 id:PostLayoutId;theme:PostTheme;share:number;scale:number;details:PostDetails;
 media?:ExportBox;panel?:ExportBox;
}
export const defaultPostLayout=():PostLayout=>({id:'as-is',theme:'broadcast',share:61,scale:1,details:{headline:'',summary:'',timing:'',impacts:'',actions:'',footer:''}});
export const SOCIAL_SIZES=[
 {name:'Wide social post',width:1200,height:675},
 {name:'Link graphic',width:1200,height:630},
 {name:'Large square',width:1440,height:1440},
 {name:'Vertical feed 3:4',width:1080,height:1440},
 {name:'Landscape 3:2',width:1500,height:1000},
 {name:'Panoramic 2:1',width:1600,height:800},
] as const;
export const FULL_FRAME:ExportBox={x:0,y:0,w:100,h:100};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
export function postBox(box:ExportBox):ExportBox{
 const w=clamp(Number.isFinite(box.w)?box.w:50,8,100),h=clamp(Number.isFinite(box.h)?box.h:50,8,100);
 return {x:clamp(Number.isFinite(box.x)?box.x:0,0,100-w),y:clamp(Number.isFinite(box.y)?box.y:0,0,100-h),w,h};
}
export function layoutPost(layout:PostLayout,headerBottom:number,aspect=16/9):{media:ExportBox;panel?:ExportBox;headerLimited:boolean}{
 if(layout.id==='as-is')return {media:FULL_FRAME,headerLimited:false};
 if(layout.id==='custom'&&layout.media&&layout.panel)return {media:postBox(layout.media),panel:postBox(layout.panel),headerLimited:false};
 const margin=3,gap=2,top=clamp(headerBottom+1.5,margin,45),headerLimited=headerBottom+1.5>45;
 const width=100-margin*2,height=100-margin-top,share=clamp(layout.share,35,75)/100;
 if(layout.id==='map-left'||layout.id==='map-right'){
  const mw=(width-gap)*share,pw=width-gap-mw;
  return {media:{x:layout.id==='map-left'?margin:margin+pw+gap,y:top,w:mw,h:height},panel:{x:layout.id==='map-left'?margin+mw+gap:margin,y:top,w:pw,h:height},headerLimited};
 }
 // Report pages use a little more breathing room and a centered map in tall formats.
 const mh=(height-gap)*share,ph=height-gap-mh,report=layout.id==='report',inset=report&&aspect>1.35?7:0;
 return {media:{x:margin+inset,y:layout.id==='map-bottom'?top+ph+gap:top,w:width-2*inset,h:mh},panel:{x:margin,y:layout.id==='map-bottom'?top:top+mh+gap,w:width,h:ph},headerLimited};
}
export function boxPixels(box:ExportBox,frame:{width:number;height:number}){
 return {left:Math.round(box.x*frame.width/100),top:Math.round(box.y*frame.height/100),width:Math.max(1,Math.round(box.w*frame.width/100)),height:Math.max(1,Math.round(box.h*frame.height/100))};
}

export interface SavedPostLayout {
 name:string;width:number;height:number;layout:Omit<PostLayout,'details'>;
}
export const POST_PRESET_STORAGE='rbrwx.export-layout-presets.v1';
/** Store only reusable layout and output dimensions, never weather claims,
 * observations, imagery or the operator's time-sensitive post copy. */
export function readPostPresets(raw:unknown):SavedPostLayout[]{
 if(!Array.isArray(raw))return [];
 const seen=new Set<string>();
 return raw.flatMap((entry):SavedPostLayout[]=>{
  if(!entry||typeof entry!=='object'||typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>70||seen.has(entry.name)||!entry.layout||!POST_LAYOUTS.some(p=>p.id===entry.layout.id))return [];
  const validDimension=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=480&&v<=3840;
  if(!validDimension(entry.width)||!validDimension(entry.height))return [];
  const l=entry.layout;
  if(l.id==='custom'&&(!l.media||!l.panel))return [];
  seen.add(entry.name);
  return [{name:entry.name,width:entry.width,height:entry.height,layout:{id:l.id,theme:['broadcast','paper','dark'].includes(l.theme)?l.theme:'broadcast',share:clamp(Number.isFinite(l.share)?l.share:61,35,75),scale:clamp(Number.isFinite(l.scale)?l.scale:1,.7,1.5),...(l.id==='custom'?{media:postBox(l.media),panel:postBox(l.panel)}:{})}}];
 }).slice(0,24);
}
