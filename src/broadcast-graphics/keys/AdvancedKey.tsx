import {useLayoutEffect,useRef,type ReactNode,type CSSProperties} from 'react';
import {BAR_FONTS} from '../barStyles';

/** Geometry is relative to the headline panel, not the weather map. The
 * meteorological legend remains in the normal, attached layout below it. */
export const KEY_FIELDS=['headline','time','subtitle','badge','logo'] as const;
export type KeyField=typeof KEY_FIELDS[number];
export const KEY_BINDINGS=['automatic','manual','scene','valid','subtitle','product'] as const;
export type KeyBinding=typeof KEY_BINDINGS[number];
export type KeyTextLayer={x:number;y:number;w:number;h:number;size:number;visible:boolean;locked?:boolean;binding:KeyBinding;text:string;imagePath?:string;color?:string;font:string;weight:string;align:'left'|'center'|'right'};
export type AdvancedKeyDesign={height:number;fields:Record<KeyField,KeyTextLayer>};
export type KeyValues={headline:string;time?:string;subtitle?:string;badge?:string;logo?:string;scene:string;product:string;valid?:string};
const finite=(v:unknown,f:number,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(min,v)):f;
const color=(v:unknown)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:undefined;
export function defaultAdvancedKey():AdvancedKeyDesign{
 const layer=(x:number,y:number,w:number,h:number,size:number,align:KeyTextLayer['align']='left'):KeyTextLayer=>({x,y,w,h,size,visible:true,binding:'automatic',text:'',font:'inherit',weight:'900',align});
 return {height:7.5,fields:{headline:layer(2,5,67,54,3.2),time:layer(72,5,26,54,1.55,'right'),subtitle:layer(2,62,67,33,1.4),badge:{...layer(72,62,26,33,1.4,'right'),visible:false,binding:'manual',text:'RBRWX NEXT'},logo:{...layer(2,5,19,90,1.4,'center'),visible:false,binding:'manual',text:'',imagePath:''}}};
}
export function normalizeAdvancedKey(value?:Partial<AdvancedKeyDesign>):AdvancedKeyDesign{
 const base=defaultAdvancedKey(),fields={...base.fields};
 for(const id of KEY_FIELDS){const v=value?.fields?.[id],f=base.fields[id];if(!v)continue;const w=finite(v.w,f.w,5,100),h=finite(v.h,f.h,8,100);
 fields[id]={x:finite(v.x,f.x,0,100-w),y:finite(v.y,f.y,0,100-h),w,h,locked:v.locked===true||undefined,size:finite(v.size,f.size,.5,8),visible:typeof v.visible==='boolean'?v.visible:f.visible,binding:KEY_BINDINGS.includes(v.binding)?v.binding:f.binding,text:typeof v.text==='string'?v.text.slice(0,220):f.text,imagePath:typeof v.imagePath==='string'?v.imagePath.slice(0,500):undefined,color:color(v.color),font:BAR_FONTS.some(a=>a.id===v.font)?v.font:'inherit',weight:['400','600','700','900'].includes(v.weight)?v.weight:f.weight,align:['left','center','right'].includes(v.align)?v.align:f.align};}
 return {height:finite(value?.height,base.height,4,20),fields};
}
export function resolveKeyText(id:KeyField,layer:KeyTextLayer,values:KeyValues):string{
 if(layer.binding==='manual')return layer.text;
 if(layer.binding==='scene')return values.scene;
 if(layer.binding==='product')return values.product;
 if(layer.binding==='valid')return values.valid??'VALID TIME UNAVAILABLE';
 if(layer.binding==='subtitle')return values.subtitle??'';
 return values[id]??'';
}
export function resolvedAdvancedKey(design:AdvancedKeyDesign,values:KeyValues,transient?:string):AdvancedKeyDesign{
 const next=normalizeAdvancedKey(design);
 for(const id of KEY_FIELDS){next.fields[id]={...next.fields[id],binding:'manual',text:id==='headline'&&transient?transient:resolveKeyText(id,next.fields[id],values),...(id==='headline'&&transient?{visible:true}:{})};}
 return next;
}
function FittedKeyText({layer,text,id,styleKey}:{layer:KeyTextLayer;text:ReactNode;id:KeyField;styleKey?:string}){
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{const node=ref.current,span=node?.firstElementChild as HTMLElement|undefined;if(!node||!span)return;
 const fit=()=>{span.style.fontSize='';const maximum=parseFloat(getComputedStyle(span).fontSize);if(!Number.isFinite(maximum)||!node.clientWidth||!node.clientHeight)return;let low=1,high=maximum;for(let i=0;i<12;i++){const mid=(low+high)/2;span.style.fontSize=mid+'px';if(span.scrollWidth<=node.clientWidth+1&&span.scrollHeight<=node.clientHeight+1)low=mid;else high=mid;}span.style.fontSize=Math.max(1,low-.2)+'px';};fit();const watcher=new ResizeObserver(fit);watcher.observe(node);return()=>watcher.disconnect();},[text,layer.size,layer.font,layer.weight,layer.w,layer.h,styleKey]);
 return <div ref={ref} className={'advanced-key-field advanced-key-'+id} data-key-field={id} style={{left:layer.x+'%',top:layer.y+'%',width:layer.w+'%',height:layer.h+'%',color:layer.color,fontFamily:BAR_FONTS.find(f=>f.id===layer.font)?.css,fontWeight:layer.weight,textAlign:layer.align,justifyContent:layer.align==='left'?'flex-start':layer.align==='right'?'flex-end':'center','--key-field-size':layer.size} as CSSProperties}><span className={id==='headline'?'broadcast-title-name':id==='time'?'broadcast-title-time':id==='subtitle'?'broadcast-title-subtitle':undefined}>{text}</span></div>;
}
export function AdvancedKeyPanel({design,styleKey,logo}:{design:AdvancedKeyDesign;styleKey?:string;logo?:ReactNode}){
 return <div className="advanced-key-panel" style={{height:design.height+'cqw'}}>{KEY_FIELDS.map(id=>{const field=design.fields[id];if(id==='logo')return field.visible&&field.imagePath&&logo?<div key={id} className="advanced-key-field advanced-key-logo" data-key-field="logo" style={{left:field.x+'%',top:field.y+'%',width:field.w+'%',height:field.h+'%'}}>{logo}</div>:null;return field.visible&&field.text?<FittedKeyText key={id} id={id} layer={field} text={field.text} styleKey={styleKey}/>:null;})}</div>;
}
