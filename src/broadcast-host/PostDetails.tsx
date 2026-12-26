import {useLayoutEffect,useRef,type CSSProperties} from 'react';
import type {PostLayout} from './socialPostLayout';

/** Measure actual text rather than truncate it. Only user-entered information is
 * placed in the graphic. An overfull panel prevents a silent clipped export. */
export function PostDetailsPanel({layout,style,onOverflow}:{layout:PostLayout;style:CSSProperties;onOverflow:(over:boolean)=>void}){
 const panel=useRef<HTMLElement>(null),content=useRef<HTMLDivElement>(null),report=layout.id==='report';
 const d=layout.details;
 useLayoutEffect(()=>{
  const box=panel.current,inner=content.current;if(!box||!inner)return;
  const measure=()=>{
   const desired=Math.max(15,Math.min(52,box.clientWidth*.05,box.clientHeight*.11))*layout.scale;
   const min=Math.max(11,Math.min(20,box.clientWidth*.022));
   let size=Math.max(min,desired);
   const put=(n:number)=>box.style.setProperty('--post-font',n+'px');
   put(size);
   while(size>min&&inner.scrollHeight>box.clientHeight-2){size=Math.max(min,size-1);put(size);}
   onOverflow(inner.scrollHeight>box.clientHeight+1||inner.scrollWidth>box.clientWidth+1);
  };
  measure();const resize=new ResizeObserver(measure);resize.observe(box);document.fonts.ready.then(()=>{if(panel.current===box)measure();});return()=>resize.disconnect();
 },[layout,style.width,style.height,onOverflow]);
 return <section ref={panel} className={'export-post-details export-post-details--'+layout.theme+(report?' export-post-details--report':'')} style={style} data-export-details>
  <div ref={content} className="export-post-details-content">
   {d.headline.trim()&&<h2>{d.headline}</h2>}
   {d.summary.trim()&&<p className="export-post-summary">{d.summary}</p>}
   {([['timing','Timing'],['impacts','Expected impacts'],['actions','What to do']] as const).map(([key,label])=>d[key].trim()&&<section key={key}><h3>{label}</h3><p>{d[key]}</p></section>)}
   {d.footer.trim()&&<footer>{d.footer}</footer>}
  </div>
 </section>;
}
