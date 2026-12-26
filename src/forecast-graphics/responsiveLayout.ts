// Maintain canonical saved scene documents. Layout defaults are projected into the
// actual program frame, with operator edits applied as normalized offsets.
import {freshSceneObjects,type ForecastGraphicTemplate,type ForecastGraphicObject} from './model';
export type GraphicFrame={width:number;height:number};
export const CANONICAL_FRAME={width:1920,height:1080};
type Rect={x:number;y:number;w:number;h:number};
function layout(template:ForecastGraphicTemplate,frame:GraphicFrame){
 const {width:W,height:H}=frame, landscape=W/H>1.35, tall=W/H<.85, m=Math.min(W,H)*.035,g=Math.min(W,H)*.018;
 const out=new Map<string,Rect>();
 const put=(id:string,r:Rect)=>out.set(id,r);
 const at=(id:string,r:Rect,x:number,y:number,w:number,h:number)=>put(id,{x:r.x+x*r.w,y:r.y+y*r.h,w:r.w*w,h:r.h*h});
 const head={x:m,y:m,w:W-2*m,h:H*(landscape?.135:.12)};
 if(template!=='blank'){
  put('header-panel',head);at('header-accent',head,0,0,.008,1);
  if(landscape){at('header-title',head,.026,.08,.61,.84);at('header-location',head,.66,.10,.31,.42);at('header-updated',head,.66,.56,.31,.32);}
  else {at('header-title',head,.035,.04,.93,.53);at('header-location',head,.035,.61,.49,.33);at('header-updated',head,.55,.61,.415,.33);}
 }
 const body={x:m,y:head.y+head.h+g,w:W-2*m,h:H-head.y-head.h-g-m};
 function cells(n:number,cols:number,weights?:number[]):Rect[]{
  const rows=Math.ceil(n/cols),h=(body.h-(rows-1)*g)/rows,w=(body.w-(cols-1)*g)/cols;
  if(weights&&rows===1)return weights.map((v,i)=>({x:body.x+weights.slice(0,i).reduce((a,b)=>a+b,0)*(body.w-g)+i*g,y:body.y,w:v*(body.w-g),h:body.h}));
  if(weights&&cols===1)return weights.map((v,i)=>({x:body.x,y:body.y+weights.slice(0,i).reduce((a,b)=>a+b,0)*(body.h-g)+i*g,w:body.w,h:v*(body.h-g)}));
  return Array.from({length:n},(_,i)=>{const row=Math.floor(i/cols),count=Math.min(cols,n-row*cols),rowW=count===cols?w:(body.w-(count-1)*g)/count;return{x:body.x+(i%cols)*(rowW+g),y:body.y+row*(h+g),w:rowW,h};});
 }
 const fields=(r:Rect,prefix:string,entries:Record<string,number[]>)=>Object.entries(entries).forEach(([id,v])=>at(prefix+id,r,v[0],v[1],v[2],v[3]));
 const period=(r:Rect,prefix:string,panel:string,weekend=false)=>{
  put(panel,r);
  fields(r,prefix,{name:[.04,.035,.92,.135],icon:[.05,.20,.37,.44],[weekend?'high':'temperature']:[.45,.19,.50,weekend?.29:.43],...(weekend?{low:[.45,.49,.50,.13]}:{}),condition:[.06,.66,.88,.15],pop:[.04,.84,.43,.12],wind:[.51,.84,.45,.12]});
 };
 if(template==='right-now'){
  const [a,b]=cells(2,landscape?2:1,[.62,.38]);put('now-main',a);put('now-side',b);
  fields(a,'now-',{kicker:[.04,.045,.92,.14],temp:[.04,.22,.54,.51],icon:[.60,.22,.35,.51],condition:[.04,.76,.92,.18]});
  fields(b,'now-',landscape?{'humidity-label':[.06,.055,.88,.115],humidity:[.06,.18,.88,.27],'wind-label':[.06,.51,.88,.10],wind:[.06,.63,.88,.18],time:[.06,.86,.88,.10]}:{'humidity-label':[.04,.08,.43,.16],humidity:[.04,.28,.43,.43],'wind-label':[.53,.08,.43,.16],wind:[.53,.28,.43,.43],time:[.04,.77,.92,.17]});
 }else if(template==='today'||template==='tonight'){
  put('period-panel',body);fields(body,'period-',{name:[.04,.04,.92,.13],icon:[.07,.20,.36,.43],temperature:[.45,.20,.50,.43],condition:[.04,.67,.92,.15],rain:[.04,.85,.44,.11],wind:[.52,.85,.44,.11]});
 }else if(template==='today-tonight'){const a=cells(2,landscape?2:1);period(a[0],'today-','panel-today');period(a[1],'tonight-','panel-tonight');}
 else if(template==='weekend'){cells(2,landscape?2:1).forEach((r,i)=>period(r,'weekend-'+i+'-','weekend-'+i+'-panel',true));}
 else if(template==='hourly'||template==='seven-day'||template==='planner'){
  const seven=template==='seven-day',plan=template==='planner',cols=seven?(landscape?7:tall?1:4):plan?(landscape?4:tall?1:2):(tall?2:5),n=seven?7:plan?4:10;
  cells(n,cols).forEach((r,i)=>{
   const prefix=(seven?'day':plan?'planner':'hour')+'-'+i+'-';put(prefix+'panel',r);
   if(r.w/r.h>2.4){
    fields(r,prefix,seven?{name:[.025,.05,.17,.60],icon:[.20,.05,.15,.60],high:[.36,.05,.20,.60],low:[.57,.05,.21,.60],pop:[.79,.05,.19,.60],condition:[.025,.69,.95,.27]}:plan?{label:[.025,.05,.22,.44],time:[.025,.54,.22,.41],icon:[.27,.05,.19,.90],temp:[.48,.05,.21,.90],condition:[.71,.05,.27,.90]}:{time:[.025,.06,.23,.88],icon:[.26,.06,.17,.88],temp:[.45,.06,.20,.88],pop:[.66,.06,.14,.88],condition:[.81,.06,.17,.88]});
   }else if(seven){fields(r,prefix,{name:[.05,.035,.90,.12],icon:[.10,.17,.80,.23],high:[.05,.41,.90,.18],low:[.05,.60,.90,.10],pop:[.05,.71,.90,.09],condition:[.05,.81,.90,.16]});}
   else if(plan){fields(r,prefix,{label:[.05,.035,.90,.12],time:[.05,.16,.90,.10],icon:[.10,.28,.80,.31],temp:[.05,.60,.90,.21],condition:[.05,.83,.90,.14]});}
   else{fields(r,prefix,{time:[.04,.03,.92,.16],icon:[.10,.20,.80,.23],temp:[.04,.44,.92,.21],pop:[.04,.66,.92,.12],condition:[.04,.79,.92,.18]});}
  });
 }else if(template==='clock-temperature'){
  const [a,b]=cells(2,landscape?2:1,[.57,.43]);put('clock-main',a);put('clock-current',b);
  fields(a,'clock-',{kicker:[.04,.05,.92,.15],time:[.04,.24,.92,.39],date:[.04,.67,.92,.15],zone:[.04,.85,.92,.11]});
  fields(b,'clock-',{'obs-label':[.04,.04,.92,.15],temp:[.04,.22,.92,.45],condition:[.04,.70,.92,.15],observed:[.04,.87,.92,.10]});
 }else if(template==='need-to-know'){cells(3,1).forEach((r,i)=>{const p='ntk-'+i+'-';put(p+'panel',r);fields(r,p,{accent:[0,0,.009,1],headline:[.035,.05,.93,.28],detail:[.035,.38,.93,.56]});});}
 return out;
}
export function projectGraphicObjects<T extends ForecastGraphicObject>(items:T[],template:ForecastGraphicTemplate,frame:GraphicFrame):T[]{
 const base=new Map(freshSceneObjects(template).map(o=>[o.id,o])),target=layout(template,frame),sx=frame.width/1920,sy=frame.height/1080;
 return items.map(o=>{const b=base.get(o.id),t=target.get(o.id),scale=o.scale??1;
  const w=Math.max(1,Math.min(frame.width/scale,b&&t?t.w+(o.w-b.w)*sx:o.w*sx)),h=Math.max(1,Math.min(frame.height/scale,b&&t?t.h+(o.h-b.h)*sy:o.h*sy));
  const x=Math.max(0,Math.min(frame.width-w*scale,b&&t?t.x+(o.x-b.x)*sx:o.x*sx)),y=Math.max(0,Math.min(frame.height-h*scale,b&&t?t.y+(o.y-b.y)*sy:o.y*sy));
  return {...o,x,y,w,h};
 });
}
export function unprojectGraphicPatch(original:ForecastGraphicObject,projected:ForecastGraphicObject,patch:Partial<ForecastGraphicObject>,frame:GraphicFrame){
 const result={...patch};
 for(const key of ['x','y','w','h'] as const)if(patch[key]!==undefined)result[key]=original[key]+(patch[key]!-projected[key])*(key==='x'||key==='w'?1920/frame.width:1080/frame.height);
 return result;
}
