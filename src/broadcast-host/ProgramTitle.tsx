import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {useBroadcast} from '../broadcast';
import {BroadcastTitle,TitleLibrary} from '../broadcast-graphics/BroadcastTitle';
import {KeysMenu} from '../broadcast-graphics/keys/Keys';
import {DEFAULT_LEGEND,normalizeLegend,LegendLayoutLibrary,type LegendAppearance,type LegendLayoutId,type LegendContent} from '../broadcast-graphics/keys/LegendLayout';
import {resolveWeatherKey,weatherKeys,type WeatherKey} from '../broadcast-graphics/keys/model';
import {useGraphics} from '../broadcast-graphics/Graphics';
import {EditableText} from '../broadcast-graphics/EditableText';
import {ResizeBox,type Box} from '../broadcast-graphics/ResizeBox';
import {BarLibrary} from '../broadcast-graphics/BarLibrary';
import {barPresentation,type BarAppearance} from '../broadcast-graphics/barStyles';
import {EditHistory} from '../broadcast-graphics/EditHistory';
import {useSceneRecords,type HistoryAction} from '../broadcast-graphics/sceneDocuments';
import {useSynoptic} from '../synoptic/Scene';
import {PRODUCTS} from '../synoptic/model';
import {gridWeatherKey} from '../synoptic/titleKeys';
import {useForecastGraphics} from './ForecastGraphicsHost';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';
import './programTitle.css';

interface TitleContent {title?:string;time?:string;subtitle?:string;keySelection?:string;legendLabels?:Record<string,string>;legendLayout?:LegendLayoutId;additionalKeys?:string[]}
interface GlobalTitle {appearance:BarAppearance;box:Box;legend:LegendAppearance}
interface Presentation {title:string;time?:string;subtitle?:string;weatherKeyId?:string;legend?:{color:string;label:string}[];legendUrl?:string;legendTitle?:string}
const defaultGlobal=():GlobalTitle=>({appearance:{design:'broadcast'},box:{x:3,y:3,width:94,fontScale:1},legend:DEFAULT_LEGEND});
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
const normalizeBox=(box:Box):Box=>{const width=clamp(box.width,35,98);return {width,x:clamp(box.x,0,100-width),y:clamp(box.y,0,70),fontScale:clamp(box.fontScale??1,.65,1.5)};};
const titleOptions=RBRWX_SCENE_CATALOG.filter(scene=>!scene.contentKey?.startsWith("graphic.")).map(({id,title})=>({id,title}));
type Tab='text'|'titles'|'weather'|'legend'|'appearance';
interface Model {
 sceneId:string; sceneTitle:string; presentation:Presentation;content:TitleContent;global:GlobalTitle;keys:readonly WeatherKey[];
 edit:(patch:Partial<TitleContent>)=>void; resetText:()=>void;refresh:()=>void;history:(action:HistoryAction)=>void;
 editGlobal:(patch:Partial<GlobalTitle>)=>void; resetGlobal:()=>void;historyGlobal:(action:HistoryAction)=>void;
 open:(tab?:Tab)=>void;close:()=>void;tab:Tab;setTab:(tab:Tab)=>void;opened:boolean;
}
const Context=createContext<Model|null>(null);
export function useProgramTitle(){const c=useContext(Context);if(!c)throw Error('Program title host missing');return c;}

function SynopticPresentation(snapshot:ReturnType<typeof useSynoptic>['snapshot']):{presentation:Presentation;legacy:TitleContent}|null{
 const product=PRODUCTS.find(p=>p.id===snapshot.productId);if(!product)return null;
 const s=snapshot.settings, payload=snapshot.payload?.expires&&snapshot.payload.expires<Date.now()?null:snapshot.payload;
 const date=payload?.time?new Date(payload.time).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):undefined;
 const title=product.id==='spc-fire'?`${product.title} · Day ${s.outlookDay===2?2:1}`:product.id==='wpc-ero'?`${product.title} · Day ${s.outlookDay??1}`:product.family==='futurecast'&&s.forecastModel==='gfs'?product.title.replace('HRRR Futurecast','GFS Futurecast'):product.title;
 const time=date?`${payload?.timeLabel??'VALID'} · ${date}`:product.kind==='manual'&&s.forecastTime?`OPERATOR FORECAST · ${new Date(s.forecastTime).toLocaleString()}`:'VALID TIME UNAVAILABLE';
 const background=snapshot.backgroundPayload?.time&&s.background!=='none'&&(!snapshot.backgroundPayload.expires||snapshot.backgroundPayload.expires>Date.now())?snapshot.backgroundPayload:undefined;
 const backgroundSubtitle=background?`${s.background==='satellite'?'GOES INFRARED':'MRMS REFLECTIVITY'} · ${new Date(background.time!).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})}`:undefined;
 const legendLabels=Object.fromEntries(Object.entries(s.textOverrides??{}).filter(([k])=>k.startsWith('key:')).map(([k,v])=>[k.slice(4),v]));
 return {presentation:{title,time,subtitle:product.field==='BOUNDARIES'?'MODEL GUIDANCE · NOT ANALYZED FRONTS':product.field==='COMPOSITE'||product.field==='PTYPE'?(s.modelBoundaries?'MODEL OUTCOME · DERIVED BOUNDARIES, NOT ANALYZED FRONTS':'MODEL OUTCOME · NOT AN OBSERVATION'):backgroundSubtitle,weatherKeyId:payload?(gridWeatherKey({...product,includeBoundaries:!!s.modelBoundaries&&['PTYPE','COMPOSITE'].includes(product.field??'')})?.id??(background?(s.background==='radar'?'noaa.nowcoast.reflectivity':s.background==='satellite'?'noaa.nowcoast.infrared':undefined):undefined)):undefined,legend:payload?.legend},
  legacy:{title:s.textOverrides?.title??(s.title||undefined),time:s.textOverrides?.time,subtitle:s.textOverrides?.subtitle??(s.subtitle||undefined),keySelection:s.legendVisible?(s.keySelection??'auto'):'none',legendLabels}};
}

/** One title document for the entire program; only the words and weather selection vary by scene. */
export function ProgramTitleHost({children}:{children:ReactNode}){
 const {programScene,state}=useBroadcast(), graphics=useGraphics(),synoptic=useSynoptic(),forecast=useForecastGraphics();
 const sceneId=programScene?`${programScene.id}:${state.programItemId??'direct'}`:'startup';
 const sceneTitle=programScene?.title??'Broadcast Map';
 const matchingGraphics=graphics.scene?.id===sceneId?graphics.scene:undefined;
 let presentation:Presentation={title:matchingGraphics?.title??sceneTitle,time:matchingGraphics?.time,subtitle:matchingGraphics?.subtitle??'RBRWX NEXT',weatherKeyId:matchingGraphics?.weatherKeyId,legendUrl:matchingGraphics?.legendUrl,legendTitle:matchingGraphics?.legendTitle};
 let legacy:TitleContent={...(graphics.scene?.id===sceneId?{title:graphics.copy.manual?graphics.copy.title:undefined,keySelection:graphics.copy.keySelection}:{})};
 if(!forecast.active&&synoptic.active){
   const result=SynopticPresentation(synoptic.snapshot.productId===synoptic.productId?synoptic.snapshot:{...synoptic.snapshot,productId:synoptic.productId,payload:null,settings:synoptic.sceneSettings});
   if(result){presentation=result.presentation;legacy=result.legacy;}
 }
 const [contents,setContents,history]=useSceneRecords<TitleContent>('program-title-scene',()=>({}));
 const [globals,setGlobals,globalHistory]=useSceneRecords<GlobalTitle>('program-title-global',()=>({}));
 const content=contents[sceneId]??legacy, raw=globals.program??defaultGlobal(),global={...raw,box:normalizeBox(raw.box??defaultGlobal().box),legend:normalizeLegend(raw.legend)};
 const [opened,setOpened]=useState(false),[tab,setTab]=useState<Tab>('text');
 useEffect(()=>{if(forecast.active)setOpened(false);},[forecast.active]);
 // Data/renderer changes do not alter the operator's title overrides.
 const edit=(patch:Partial<TitleContent>)=>setContents(old=>({...old,[sceneId]:{...content,...old[sceneId],...patch}}));
 const resetText=()=>edit({title:undefined,time:undefined,subtitle:undefined});
 const refresh=()=>setContents(old=>({...old,[sceneId]:{keySelection:'auto'}}));
 const editGlobal=(patch:Partial<GlobalTitle>)=>setGlobals(old=>({...old,program:{...(old.program??global),...patch,...(patch.box?{box:normalizeBox(patch.box)}:{})}}));
 return <Context.Provider value={{sceneId,sceneTitle,presentation,content,global,keys:graphics.extraKeys,edit,resetText,refresh,
    history:action=>history(sceneId,action,legacy),editGlobal,resetGlobal:()=>setGlobals(old=>({...old,program:defaultGlobal()})),
    historyGlobal:action=>globalHistory('program',action,defaultGlobal()),
    opened,tab,setTab,open:(next='text')=>{if(forecast.active){forecast.openEditor('objects');return;}setTab(next);setOpened(true);},close:()=>setOpened(false)}}>
   {children}
   {opened&&!forecast.active&&<ProgramTitleDialog/>}
 </Context.Provider>;
}
export interface ProgramTitleView {
 title:string; time?:string; subtitle?:string; appearance:BarAppearance; box:Box;
 legend?:LegendContent; legendAppearance:LegendAppearance;
}
export function programTitleView(c:Model):ProgramTitleView {
 const p=c.presentation,v=c.content,selection=v.keySelection??'auto',key=resolveWeatherKey(selection,p.weatherKeyId,c.keys);
 const primary:LegendContent|undefined=key?{key}:selection==='auto'&&p.legend?.length?{categories:p.legend.map(i=>({...i,label:v.legendLabels?.[i.label]??i.label}))}:selection==='auto'&&p.legendUrl?{url:p.legendUrl,label:p.legendTitle??'Weather key'}:undefined;
 const supplementary=(v.additionalKeys??[]).map(id=>resolveWeatherKey(id,undefined,c.keys)).filter((key):key is WeatherKey=>!!key&&key.id!==primary?.key?.id).map(key=>({key}));
 const series=[...(primary?[primary]:[]),...supplementary];
 const legend=selection==='none'?undefined:supplementary.length?{series}:primary;
 return {title:v.title??p.title,time:v.time??p.time,subtitle:v.subtitle??p.subtitle,appearance:c.global.appearance,box:c.global.box,legend,legendAppearance:normalizeLegend({...c.global.legend,layout:v.legendLayout??c.global.legend.layout})};
}
function TitlePresentation({editable=false}:{editable?:boolean}){
 const c=useProgramTitle(),v=programTitleView(c),appearance=barPresentation(v.appearance);
 const field=(id:'title'|'time'|'subtitle',value:string|undefined,label:string)=>editable?<EditableText key={c.sceneId+id} label={label} value={value??''} edit={text=>c.edit({[id]:text})}/>:value;
 return <BroadcastTitle className="program-title" alwaysDetail design={appearance.design} style={appearance.style}
 title={field('title',v.title,'Title text')} time={v.time?field('time',v.time,'Valid time text'):undefined}
 subtitle={v.subtitle?field('subtitle',v.subtitle,'Subtitle text'):undefined} legendContent={v.legend} legendAppearance={v.legendAppearance}/>;
}
export function ProgramTitleOverlay(){
 const c=useProgramTitle(),forecast=useForecastGraphics();
 if(forecast.active)return null;
 return <div className="program-title-layer" data-title-visible="true" data-scene={c.sceneId}>
   <ResizeBox className="broadcast-title-frame" label="program title" box={c.global.box} edit={box=>c.editGlobal({box})} onOpenSettings={()=>c.open()} textOnly={c.global.appearance.textSizing}>
     <TitlePresentation editable/>
   </ResizeBox>
 </div>;
}
export function ProgramTitleButton(){const c=useProgramTitle(),forecast=useForecastGraphics();if(forecast.active)return null;return <button className="program-title-launch" type="button" onClick={()=>c.open()} aria-haspopup="dialog" title="Edit the program-wide title and weather keys">TITLE KEY</button>;}
const tabs:readonly {id:Tab;name:string}[]=[{id:'text',name:'Text'},{id:'titles',name:'Title library'},{id:'weather',name:'Weather key library'},{id:'legend',name:'Legend layout library'},{id:'appearance',name:'Appearance & position'}];
function ProgramTitleDialog(){
 const c=useProgramTitle(),ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
 const p=c.presentation,v=c.content,g=c.global;
 const [extraChoice,setExtraChoice]=useState('');
 const extraOptions=[...c.keys,...weatherKeys].filter((k,i,a)=>a.findIndex(x=>x.id===k.id)===i);
 return <dialog ref={ref} className="program-title-dialog" aria-labelledby="program-title-dialog-heading" onCancel={e=>{e.preventDefault();c.close();}} onClick={e=>{if(e.target===e.currentTarget)c.close();}}>
  <div className="program-title-dialog-inner">
   <header><div><h2 id="program-title-dialog-heading">Title key editor</h2><small>PROGRAM · {c.sceneTitle}</small></div><button type="button" aria-label="Close title key editor" onClick={c.close}>×</button></header>
   <div className="program-title-preview"><TitlePresentation/></div>
   <nav aria-label="Title editor sections">{tabs.map(t=><button key={t.id} type="button" aria-pressed={c.tab===t.id} onClick={()=>c.setTab(t.id)}>{t.name}</button>)}</nav>
   <div className="program-title-dialog-body">
    {c.tab==='text'&&<div className="program-title-fields">
      <label>Headline <input aria-label="Title headline" value={v.title??p.title} onChange={e=>c.edit({title:e.target.value})}/></label>
      <label>Valid time / timestamp <input aria-label="Title valid time" value={v.time??p.time??''} onChange={e=>c.edit({time:e.target.value})}/></label>
      <label>Subtitle <input aria-label="Title subtitle" value={v.subtitle??p.subtitle??''} onChange={e=>c.edit({subtitle:e.target.value})}/></label>
      <button type="button" onClick={c.resetText}>Restore automatic text</button>
      <EditHistory act={c.history}/>
      <small>Text and weather-key choices are saved for this scene. The style and position are shared by every map scene.</small>
    </div>}
    {c.tab==='titles'&&<TitleLibrary expanded options={titleOptions} active={v.title} choose={title=>c.edit({title:title??undefined})}/>}
    {c.tab==='weather'&&<><KeysMenu expanded selection={v.keySelection??'auto'} weatherKeyId={p.weatherKeyId} extraKeys={c.keys} autoName={p.legend?.length?'Live product categories':p.legendTitle} disabled={false} choose={keySelection=>c.edit({keySelection})}/>
      {(v.keySelection??'auto')==='auto'&&!!p.legend?.length&&<div className="program-title-fields"><h3>Category labels</h3>{p.legend.map(item=><label key={item.label}>{item.label}<input aria-label={'Key '+item.label} value={v.legendLabels?.[item.label]??item.label} onChange={e=>c.edit({legendLabels:{...v.legendLabels,[item.label]:e.target.value}})}/></label>)}</div>}</>}
    {c.tab==='legend'&&<><LegendLayoutLibrary value={programTitleView(c).legendAppearance} change={next=>{c.edit({legendLayout:next.layout});c.editGlobal({legend:{...next,layout:'auto'}});}}/><small>Layout is saved for this scene. Lettering, swatches and floating width are shared by all map scenes.</small><div className="program-title-fields"><h3>Additional weather keys</h3><label>Color table<select aria-label="Additional weather key" value={extraChoice} onChange={e=>setExtraChoice(e.target.value)}><option value="">Choose a color table</option>{extraOptions.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label><button type="button" disabled={!extraChoice||(v.additionalKeys??[]).length>=3||(v.additionalKeys??[]).includes(extraChoice)} onClick={()=>c.edit({additionalKeys:[...(v.additionalKeys??[]),extraChoice],legendLayout:'multiple',keySelection:v.keySelection==='none'?'auto':v.keySelection})}>Add additional key</button>{(v.additionalKeys??[]).map(id=><button type="button" key={id} onClick={()=>c.edit({additionalKeys:(v.additionalKeys??[]).filter(k=>k!==id)})}>Remove {extraOptions.find(k=>k.id===id)?.name??id}</button>)}<small>Only add keys for additional weather layers actually visible in the scene.</small></div></>}
    {c.tab==='appearance'&&<div className="program-title-appearance"><BarLibrary expanded scope="program" value={{title:g.appearance}} targets={['title']} onChange={styles=>c.editGlobal({appearance:styles.title??{design:'broadcast'}})}/>
      <div className="program-title-fields"><h3>Position and size · all map scenes</h3>
       {(['x','y','width','fontScale'] as const).map(key=><label key={key}>{({x:'Horizontal position',y:'Vertical position',width:'Width',fontScale:'Text size'})[key]} <span className="program-title-slider"><input type="range" min={key==='fontScale'?.65:key==='width'?35:0} max={key==='fontScale'?1.5:key==='width'?98:key==='x'?100-g.box.width:70} step={key==='fontScale'?.05:.5} aria-label={'Title '+key} value={g.box[key]??1} onChange={e=>c.editGlobal({box:{...g.box,[key]:Number(e.target.value)}})}/><output>{key==='fontScale'?Math.round((g.box.fontScale??1)*100):g.box[key]}%</output></span></label>)}
       <button type="button" onClick={c.resetGlobal}>Reset shared style and position</button><EditHistory act={c.historyGlobal}/>
      </div></div>}
   </div>
   <footer><small>Changes apply live. This editor is never included in the program output.</small><button type="button" onClick={c.close}>Done</button></footer>
  </div>
 </dialog>;
}
