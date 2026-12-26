import {createContext,useContext,useEffect,useMemo,useRef,useState,useId,type ReactNode,type CSSProperties} from 'react';
import type {Map as WeatherMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {AlertFeature as Feature} from './alertPresentation';
import {useSynoptic} from '../synoptic/Scene';
import {useOnAirTools,OVERLAYS} from '../synoptic/OnAirTools';
import {useForecastGraphics} from './ForecastGraphicsHost';
import {useBroadcast} from '../broadcast';
import {useProgramTitle} from './ProgramTitle';
import {SynopticRuntime} from '../synoptic/runtime';
import {PRODUCTS,defaults,emptyPack} from '../synoptic/model';
import {ALERT_SOURCE,ALERT_OUTLINE_IDS,DEFAULT_ALERT_BOX,alertId,alertCard,alertAreaText,alertUntil,alertInk,alertRank,alertCollection,currentAlertFeatures,clampAlertBox,type AlertCard,type AlertBox} from './alertPresentation';
import './alertCallout.css';

interface Selection {id:string;scope:string;anchor:[number,number]}
interface Model {available:boolean;mainAlert:boolean;drawing:boolean;overlay:boolean;setOverlay:(v:boolean)=>void;inspect:boolean;setInspect:(v:boolean)=>void;autoTitle:boolean;setAutoTitle:(v:boolean)=>void;card:AlertCard|null;clear:()=>void;box:AlertBox;setBox:(v:AlertBox)=>void;status:string;choices:Feature[];choose:(id:string)=>void}
const Context=createContext<Model|null>(null);
export function useAlertCallout(){const c=useContext(Context);if(!c)throw Error('Alert callout host missing');return c;}
const alertProduct=(id:string|null)=>PRODUCTS.some(p=>p.id===id&&p.kind==='alerts');
const EXTRA='rbrwx-callout-alerts';
function removeOutline(map:WeatherMap){try{for(const id of ALERT_OUTLINE_IDS)if(map.getLayer(id))map.removeLayer(id);if(map.getSource(ALERT_SOURCE))map.removeSource(ALERT_SOURCE);}catch{/* Map may already be disposed. */}}
export function AlertCalloutHost({children}:{children:ReactNode}){
 const synoptic=useSynoptic(),tools=useOnAirTools(),forecast=useForecastGraphics(),broadcast=useBroadcast(),title=useProgramTitle(),map=synoptic.map;
 const available=!forecast.active,scene=broadcast.state.programItemId??broadcast.programScene?.id??'startup',scope=scene+':'+synoptic.productId;
 const [overlay,setOverlay]=useState(false),[inspect,setInspect]=useState(false),[autoTitle,setAutoTitle]=useState(false),[selection,setSelection]=useState<Selection|null>(null),[box,setBoxState]=useState(DEFAULT_ALERT_BOX),[choiceIds,setChoiceIds]=useState<string[]>([]),[extra,setExtra]=useState(emptyPack);
 const controller=useMemo(()=>new SynopticRuntime(setExtra,EXTRA),[]);
 const mainAlert=synoptic.active&&alertProduct(synoptic.productId);
 const extraOn=available&&overlay&&!mainAlert;
 const drawing=!!synoptic.drawing||tools.mode!=='none';
 const sources=useMemo(()=>[
  ...(mainAlert&&synoptic.snapshot.productId===synoptic.productId?[{snapshot:synoptic.snapshot,source:'rbrwx-synoptic'}]:[]),
  ...OVERLAYS.flatMap((o,i)=>tools.enabled[o.id]&&alertProduct(o.product)&&tools.snapshot.overlays[i]?.productId===o.product?[{snapshot:tools.snapshot.overlays[i],source:'rbrwx-onair-'+o.id}]:[]),
  ...(extraOn&&extra.productId==='alerts'?[{snapshot:extra,source:EXTRA}]:[])
 ],[mainAlert,synoptic.snapshot,synoptic.productId,tools.enabled,tools.snapshot.overlays,extraOn,extra]);
 const [clock,setClock]=useState(Date.now());
 useEffect(()=>{if(!selection&&!inspect&&!mainAlert&&!extraOn)return;const id=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(id);},[selection,inspect,mainAlert,extraOn]);
 const features=useMemo(()=>sources.flatMap(s=>currentAlertFeatures(s.snapshot,clock)),[sources,clock]);
 const feature=selection?.scope===scope?features.find(f=>alertId(f)===selection.id):undefined;
 const card=useMemo(()=>available&&feature&&selection?alertCard(feature,selection.anchor,box):null,[available,feature,selection,box]);
 const clear=()=>{setSelection(null);setChoiceIds([]);};
 useEffect(()=>{setOverlay(false);setInspect(false);clear();},[scene,synoptic.productId,available]);
 useEffect(()=>{if(!map||!extraOn)return;const release=controller.connect(map);controller.select(PRODUCTS.find(p=>p.id==='alerts')!,{...defaults(),background:'none',opacity:.43,labels:false});const timer=setInterval(()=>void controller.refresh(),60000);return()=>{clearInterval(timer);controller.select(null,defaults());release();};},[map,extraOn,controller]);
 useEffect(()=>{if(selection&&!feature)clear();},[selection,feature]);
 const armed=available&&inspect&&!drawing;
 useEffect(()=>{if(!map||!armed)return;
  const click=(e:MapMouseEvent)=>{
   const layers=sources.flatMap(s=>['fill','line'].map(kind=>s.source+'-'+kind)).filter(id=>map.getLayer(id)&&map.getLayoutProperty(id,'visibility')!=='none');
   if(!layers.length){clear();return;}
   const hits=map.queryRenderedFeatures(e.point,{layers});
   const hitIds=new Set(hits.flatMap(f=>[alertId(f),String(f.id??'')]));
   const matched=[...new Map(features.filter(f=>hitIds.has(alertId(f))||hitIds.has(String(f.id??''))&&f.id!==undefined).map(f=>[alertId(f),f])).values()].sort((a,b)=>alertRank(b)-alertRank(a)||Number(a.properties?._expires)-Number(b.properties?._expires));
   if(!matched.length){clear();return;}
   setChoiceIds(matched.map(alertId));setSelection({id:alertId(matched[0]),scope,anchor:[e.lngLat.lng,e.lngLat.lat]});
  };
  map.on('click',click);return()=>{map.off('click',click);};
 },[map,armed,sources,features,scope]);
 useEffect(()=>{if(!map||!feature||!available)return;
  const draw=()=>{if(!map.isStyleLoaded()&&!map.getSource(ALERT_SOURCE))return;try{
   const data=alertCollection(feature),source=map.getSource(ALERT_SOURCE) as GeoJSONSource|undefined;
   if(source)source.setData(data);else map.addSource(ALERT_SOURCE,{type:'geojson',data});
   if(!map.getLayer(ALERT_OUTLINE_IDS[0]))map.addLayer({id:ALERT_OUTLINE_IDS[0],source:ALERT_SOURCE,type:'line',paint:{'line-color':'#fff','line-width':10,'line-opacity':.44,'line-blur':3}});
   if(!map.getLayer(ALERT_OUTLINE_IDS[1]))map.addLayer({id:ALERT_OUTLINE_IDS[1],source:ALERT_SOURCE,type:'line',paint:{'line-color':'#fff','line-width':3}});
  }catch{/* Style can be in transition; idle retries. */}};
  draw();const retry=()=>{if(!map.getLayer(ALERT_OUTLINE_IDS[1]))draw();};map.on('idle',retry);return()=>{map.off('idle',retry);removeOutline(map);};
 },[map,feature,available]);
 const event=card?.event;
 useEffect(()=>{title.setTransientTitle(autoTitle&&event?event:undefined);return()=>title.setTransientTitle(undefined);},[autoTitle,event,title.setTransientTitle]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){clear();setInspect(false);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
 const status=!available?'Map scenes only':drawing?'Inspection paused while drawing':extraOn?extra.status:mainAlert?synoptic.snapshot.status:sources.length?'Active on-air alert layers':'Enable an alert layer or open an alert scene';
 return <Context.Provider value={{available,mainAlert,drawing,overlay,setOverlay,inspect,setInspect,autoTitle,setAutoTitle,card,clear,box,setBox:v=>setBoxState(clampAlertBox(v)),status,choices:features.filter(f=>choiceIds.includes(alertId(f))),choose:id=>setSelection(s=>s?{...s,id}:null)}}>{children}</Context.Provider>;
}
export function AlertCalloutDisplay({map,card,onMove}:{map:WeatherMap|null;card:AlertCard|null;onMove?:(box:AlertBox)=>void}){
 const root=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null),[layout,setLayout]=useState<{w:number;h:number;ax:number;ay:number;pw:number;ph:number}|null>(null),uid=useId().replace(/\W/g,'');
 useEffect(()=>{if(!map||!card||!root.current||!panel.current)return;
  const update=()=>{const r=root.current,p=panel.current;if(!r||!p)return;const a=map.project(card.anchor),ll=map.unproject(a),delta=Math.abs(((ll.lng-card.anchor[0]+540)%360)-180),valid=delta<.15&&Math.abs(ll.lat-card.anchor[1])<.15;setLayout(old=>{const next={w:r.clientWidth,h:r.clientHeight,ax:valid?a.x:-1,ay:valid?a.y:-1,pw:p.offsetWidth,ph:p.offsetHeight};return old&&Object.keys(next).every(k=>Math.abs(old[k as keyof typeof old]-next[k as keyof typeof next])<.1)?old:next;});};
  update();const observer=new ResizeObserver(update);observer.observe(root.current);observer.observe(panel.current);map.on('move',update);map.on('resize',update);map.on('idle',update);
  return()=>{observer.disconnect();map.off('move',update);map.off('resize',update);map.off('idle',update);};
 },[map,card]);
 if(!card)return null;
 const b={...card.box,y:layout?Math.min(card.box.y,Math.max(0,100-layout.ph/Math.max(1,layout.h)*100)):card.box.y};let leader:ReactNode=null;
 if(layout){const {w,h,ax,ay,pw,ph}=layout,x=w*b.x/100,y=h*b.y/100,px=Math.max(x,Math.min(x+pw,ax)),py=Math.max(y,Math.min(y+ph,ay));
  if(Number.isFinite(ax)&&Number.isFinite(ay)&&ax>=0&&ax<=w&&ay>=0&&ay<=h&&Math.hypot(ax-px,ay-py)>8)leader=<svg className="alert-callout-leader" viewBox={`0 0 ${w} ${h}`}><defs><marker id={uid} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="white"/></marker></defs><path d={`M${px},${py}L${ax},${ay}`} stroke="#20252b" strokeWidth="4" fill="none"/><path d={`M${px},${py}L${ax},${ay}`} stroke="white" strokeWidth="2.5" fill="none" markerEnd={`url(#${uid})`}/></svg>;
 }
 return <div className="alert-callout-layer" ref={root} data-alert-id={card.id}>{leader}<aside className="alert-callout-card" ref={panel} style={{left:b.x+'%',top:b.y+'%',width:b.width+'%','--alert-scale':b.scale,'--alert-event':card.color,'--alert-ink':alertInk(card.color)} as CSSProperties}
 onPointerDown={onMove?e=>{if(e.button!==0||!root.current)return;e.preventDefault();e.stopPropagation();const el=e.currentTarget,r=root.current.getBoundingClientRect(),sx=e.clientX,sy=e.clientY,initial=b;el.setPointerCapture(e.pointerId);
 const move=(ev:PointerEvent)=>onMove({...initial,x:initial.x+(ev.clientX-sx)*100/r.width,y:initial.y+(ev.clientY-sy)*100/r.height});
 const end=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',end);};
 el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
 }:undefined} data-editable={onMove?'true':undefined}>
 <header>{card.event}</header><div className="alert-callout-body"><strong>UNTIL: {alertUntil(card.expires)}</strong><div><b>AREAS:</b> {alertAreaText(card.areas)}</div></div>
 </aside></div>;
}
export function LiveAlertCallout(){const c=useAlertCallout(),{map}=useSynoptic();return <AlertCalloutDisplay map={map} card={c.card} onMove={c.drawing?undefined:c.setBox}/>;}
export function AlertToolbar(){const c=useAlertCallout();if(!c.available)return null;return <div className="workstation-alert-actions"><button type="button" aria-pressed={c.inspect} title="Click a visible alert polygon to display its broadcast callout" onClick={()=>{c.setInspect(!c.inspect);if(c.inspect)c.clear();}}>⌖ Inspect alerts</button>{!c.mainAlert&&<button type="button" aria-pressed={c.overlay} title="Show current NWS alerts over this scene; off by default" onClick={()=>c.setOverlay(!c.overlay)}>Alerts layer</button>}{c.card&&<button type="button" onClick={c.clear}>Clear callout</button>}</div>;}
export function AlertControls(){const c=useAlertCallout();if(!c.available)return null;return <section className="workstation-panel"><h3>Alert callout</h3><AlertToolbar/><label className="workstation-check"><input type="checkbox" checked={c.autoTitle} onChange={e=>c.setAutoTitle(e.target.checked)}/> Use alert event as temporary title</label><small role="status">{c.status}</small>{c.card&&<><strong>{c.card.event}</strong>{c.choices.length>1&&<label>Overlapping alerts<select value={c.card.id} onChange={e=>c.choose(e.target.value)}>{c.choices.map(f=><option key={alertId(f)} value={alertId(f)}>{String(f.properties?.event)}</option>)}</select></label>}{(['x','y','width','scale'] as const).map(key=><label key={key} className="workstation-range">{({x:'Horizontal',y:'Vertical',width:'Card width',scale:'Type size'})[key]}<output>{key==='scale'?Math.round(c.box[key]*100):Math.round(c.box[key])}%</output><input type="range" min={key==='width'?23:key==='scale'?.7:0} max={key==='width'?65:key==='scale'?1.35:key==='x'?100-c.box.width:66} step={key==='scale'?.05:1} value={c.box[key]} onChange={e=>c.setBox({...c.box,[key]:Number(e.target.value)})}/></label>)}<button onClick={()=>c.setBox(DEFAULT_ALERT_BOX)}>Reset callout position</button></>}</section>;}
