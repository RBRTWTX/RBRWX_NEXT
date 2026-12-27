import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import {binColor,type WeatherKey} from './model';

export const LEGEND_LAYOUTS = [
 {id:'auto',name:'Automatic',description:'Select the layout from the weather product.'},
 {id:'horizontal',name:'Horizontal',description:'A full-width scale or row of categories.'},
 {id:'vertical',name:'Vertical',description:'A readable stacked key for categorical or dense data.'},
 {id:'floating',name:'Floating',description:'A separate key beneath the title.'},
 {id:'multiple',name:'Multiple rows / keys',description:'Wrap long categories or display separate color tables in coordinated rows.'},
] as const;
export type LegendLayoutId=typeof LEGEND_LAYOUTS[number]['id'];
export interface LegendAppearance {layout:LegendLayoutId;size:number;strip:number;width:number;background?:string;text?:string;border?:string;heading?:string;align?:'left'|'center'|'right'}
export const DEFAULT_LEGEND:LegendAppearance={layout:'auto',size:1,strip:1,width:42};
export function normalizeLegend(value?:Partial<LegendAppearance>):LegendAppearance{
 const n=(v:unknown,f:number,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):f;
 return {layout:LEGEND_LAYOUTS.some(x=>x.id===value?.layout)?value!.layout!: 'auto',size:n(value?.size,1,.65,1.65),strip:n(value?.strip,1,.6,1.75),width:n(value?.width,42,24,80),...Object.fromEntries((['background','text','border'] as const).filter(k=>/^#[0-9a-f]{6}$/i.test(value?.[k]??'')).map(k=>[k,value![k]])),...(value?.heading?{heading:String(value.heading).slice(0,55)}:{}),...(['left','center','right'].includes(value?.align??'')?{align:value!.align}:{})};
}
export interface LegendCategory{color:string;label:string}
export interface LegendContent{key?:WeatherKey;categories?:LegendCategory[];url?:string;label?:string;series?:LegendContent[];endLabels?:[string,string]}
export function resolveLegendLayout(value:LegendAppearance,content:LegendContent):Exclude<LegendLayoutId,'auto'>{
 if(value.layout!=='auto')return value.layout;
 if(content.series?.length)return 'multiple';
 if(content.url|| (content.categories?.length??0)>7)return 'floating';
 if(content.key&&!content.key.compactBins&&!content.key.gradient&&content.key.bins.length<=40&&content.key.bins.length>12)return 'multiple';
 return 'horizontal';
}
export function legendVariables(appearance:LegendAppearance):CSSProperties{return {'--legend-scale':appearance.size,'--legend-strip-scale':appearance.strip,'--legend-width':appearance.width+'%','--legend-background':appearance.background,'--legend-text':appearance.text,'--legend-border':appearance.border,'--legend-align':appearance.align==='center'?'center':appearance.align==='right'?'flex-end':appearance.align==='left'?'flex-start':undefined} as CSSProperties;}

/** All rendered colors come from the active data palette. Labels may be thinned
 * on a continuous scale when space is limited, but the scale itself is intact. */
function ContinuousScale({value,vertical,appearance}:{value:WeatherKey;vertical:boolean;appearance:LegendAppearance}){
 const ref=useRef<HTMLDivElement>(null),[{extent,font},setMeasure]=useState({extent:1000,font:22});
 const ticks=value.gradient?(value.ticks??[]):value.bins.flatMap((bin,index)=>bin.display?[{label:bin.display,position:value.compactBins?(index+.5)/value.bins.length*100:index/(Math.max(1,value.bins.length-1))*100}]:[]);
 useLayoutEffect(()=>{const n=ref.current;if(!n)return;const update=()=>setMeasure({extent:vertical?n.clientHeight:n.clientWidth,font:parseFloat(getComputedStyle(n).fontSize)||22});update();const observer=new ResizeObserver(update);observer.observe(n);return()=>observer.disconnect();},[vertical,appearance.size]);
 const visible=ticks;
 const picked:typeof ticks=[];let edge=-Infinity;
 for(const t of visible){
   const w=(vertical?font*1.2:Math.max(font*1.5,t.label.length*font*.62)), x=t.position*extent/100;
   if(t===visible[0]){picked.push(t);edge=x+w;continue;}
   if(t===visible.at(-1)){while(picked.length>1&&edge>x-w-4){picked.pop();const p=picked.at(-1)!;edge=p.position*extent/100+(vertical?font*1.2:Math.max(font*1.5,p.label.length*font*.62))/2;}picked.push(t);break;}
   if(x-w/2>edge+5){picked.push(t);edge=x+w/2;}
 }
 return <div className={"broadcast-scale"+(vertical?" broadcast-scale--vertical":"")} ref={ref}>
  <div className="broadcast-scale-colors" style={value.gradient?{background:vertical?value.gradient.replace(/to right|90deg/g,"to bottom"):value.gradient}:undefined}>{!value.gradient&&value.bins.map((bin,i)=><i key={i} title={bin.label} style={{background:binColor(bin)}}/>)}</div>
  {!!picked.length&&<div className="broadcast-scale-ticks">{picked.map((tick,i)=><span key={tick.position+':'+i} style={vertical?{top:tick.position+'%',transform:tick.position<1?'none':tick.position>99?'translateY(-100%)':'translateY(-50%)'}:{left:tick.position+'%',transform:tick.position<1?'none':tick.position>99?'translateX(-100%)':undefined}}>{tick.label}</span>)}</div>}
 </div>;
}
function ServiceKey({url,label}:{url:string;label:string}){const[failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[url]);return <div className="broadcast-service-key">{failed?<strong>Weather key unavailable</strong>:<img src={url} alt={label} onError={()=>setFailed(true)}/>}</div>;}
export function BroadcastLegend({content,appearance=DEFAULT_LEGEND,standalone=false}:{content:LegendContent;appearance?:LegendAppearance;standalone?:boolean}){
 const mode=resolveLegendLayout(appearance,content),key=content.key;
 if(content.series?.length)return <div className={`broadcast-legend broadcast-multi-key broadcast-legend--${mode}${standalone?' broadcast-legend--standalone':''}`} data-legend-layout={mode} style={legendVariables(appearance)}>{content.series.map((child,i)=><BroadcastLegend key={i} content={child} appearance={{...appearance,layout:mode==='vertical'?'vertical':'horizontal'}}/>)}</div>;
 const continuous=!!key&&(!!key.gradient||key.bins.length>40||!!key.compactBins&&(mode==='horizontal'||mode==='floating'||mode==='vertical'));
 const categories=key&&!continuous?key.bins.map(b=>({color:binColor(b),label:b.display||b.label})):content.categories;
 if(!key&&!categories?.length&&!content.url)return null;
 const title=appearance.heading? [appearance.heading,key?[(key.shortName??key.name),key.unit].filter(Boolean).join(' · '):content.label].filter(Boolean).join(' · '):key?[(key.shortName??key.name),key.unit].filter(Boolean).join(' · '):content.label;
 return <div className={`broadcast-legend broadcast-legend--${mode}${standalone?' broadcast-legend--standalone':''}`} data-legend-layout={mode} data-weather-key={key?.id} style={legendVariables(appearance)}>
  {title&&<div className="broadcast-legend-heading">{title}</div>}
  {key&&continuous?(content.endLabels?.some(Boolean)?<div className="broadcast-scale-wrap" style={{flex:'1 1 auto',minWidth:0}}>{content.endLabels?.some(Boolean)&&<div className="broadcast-key-end-labels" style={{display:'flex',justifyContent:'space-between',gap:'0.6em',fontWeight:800,textTransform:'uppercase'}}><span>{content.endLabels[0]}</span><span>{content.endLabels[1]}</span></div>}<ContinuousScale value={key} vertical={mode==='vertical'} appearance={appearance}/></div>:<ContinuousScale value={key} vertical={mode==='vertical'} appearance={appearance}/>):categories?.length?<div className={`broadcast-legend-items${key?' broadcast-legend-bins':''}`}>{categories.map((item,i)=><span key={i} className="broadcast-legend-entry"><i style={{background:item.color}}/>{item.label}</span>)}</div>:content.url?<ServiceKey url={content.url} label={content.label??'Weather key'}/>:null}
 </div>;
}
export function LegendLayoutLibrary({value,change}:{value:LegendAppearance;change:(next:LegendAppearance)=>void}){
 return <div className="legend-library"><div className="legend-layout-grid">{LEGEND_LAYOUTS.map(item=><button key={item.id} type="button" aria-pressed={value.layout===item.id} onClick={()=>change({...value,layout:item.id})}><span className={`legend-layout-sample legend-layout-sample--${item.id}`}><i/><i/><i/><i/></span><strong>{item.name}</strong><small>{item.description}</small></button>)}</div>
 <div className="program-title-fields">{([['size','Legend lettering',.65,1.65,.05],['strip','Color strip / swatches',.6,1.75,.05],['width','Floating key width',24,80,1]] as const).map(([key,label,min,max,step])=><label key={key}>{label}<span className="program-title-slider"><input type="range" aria-label={label} min={min} max={max} step={step} value={value[key]} onChange={e=>change({...value,[key]:Number(e.target.value)})}/><output>{Math.round(key==='width'?value[key]:value[key]*100)}%</output></span></label>)}</div>
 <button type="button" onClick={()=>change(DEFAULT_LEGEND)}>Reset legend appearance</button></div>;
}
