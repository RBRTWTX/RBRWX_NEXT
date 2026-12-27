import {ObjectPositionTools} from '../broadcast-graphics/ObjectPositionTools';
import {createContext,useContext,useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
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
import {AssetImage} from '../forecast-graphics/ForecastGraphics';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';
import {type AdvancedKeyDesign,normalizeAdvancedKey,resolvedAdvancedKey} from '../broadcast-graphics/keys/AdvancedKey';
import {AdvancedKeyEditor,ReusableKeyLibrary,type SavedTitleKey,type SavedLegendDesign} from './AdvancedKeyEditor';
import './programTitle.css';

export interface TitleContent {advanced?:AdvancedKeyDesign;keyStyle?:GlobalTitle;legendStyle?:LegendAppearance;title?:string;time?:string;subtitle?:string;keySelection?:string;legendLabels?:Record<string,string>;legendLayout?:LegendLayoutId;additionalKeys?:string[];legendEndLabels?:[string,string]}
export interface GlobalTitle {appearance:BarAppearance;box:Box;legend:LegendAppearance}
interface PresentationPreset {id:string;name:string;content:TitleContent;global:GlobalTitle}
interface Presentation {title:string;time?:string;subtitle?:string;weatherKeyId?:string;legend?:{color:string;label:string}[];legendUrl?:string;legendTitle?:string}
type TitleTextField='title'|'time'|'subtitle';
const titleField=(id:TitleTextField)=>id==='title'?'headline':id;
function titleTextPatch(content:TitleContent,values:Partial<Record<TitleTextField,string|undefined>>):Partial<TitleContent>{
 if(!content.advanced)return values;
 const advanced=normalizeAdvancedKey(content.advanced);
 const patch:Partial<TitleContent>={advanced};
 for(const id of Object.keys(values) as TitleTextField[]){
  const text=values[id],field=titleField(id);
  advanced.fields[field]={...advanced.fields[field],binding:text===undefined?'automatic':'manual',text:text??''};
  patch[id]=undefined;
 }
 return patch;
}
function titleTextValues(content:TitleContent,presentation:Presentation,scene:string){
 const headline=content.title??presentation.title,time=content.time??presentation.time,subtitle=content.subtitle??presentation.subtitle;
 const advanced=content.advanced?resolvedAdvancedKey(normalizeAdvancedKey(content.advanced),{headline,time,subtitle,scene,product:presentation.title,valid:presentation.time}):undefined;
 return {title:advanced?.fields.headline.text??headline,time:advanced?.fields.time.text??time??'',subtitle:advanced?.fields.subtitle.text??subtitle??''};
}
const defaultGlobal=():GlobalTitle=>({appearance:{design:'broadcast'},box:{x:3,y:3,width:94,fontScale:1},legend:DEFAULT_LEGEND});
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
const normalizeBox=(box:Box):Box=>{const width=clamp(box.width,35,98);return {width,x:clamp(box.x,0,100-width),y:clamp(box.y,0,70),fontScale:clamp(box.fontScale??1,.65,1.5)};};
const titleOptions=RBRWX_SCENE_CATALOG.filter(scene=>!scene.contentKey?.startsWith("graphic.")).map(({id,title})=>({id,title}));
type Tab='text'|'titles'|'weather'|'legend'|'appearance'|'advanced';
export interface Model {
 productId:string; savedTitles:SavedTitleKey[];savedLegends:SavedLegendDesign[];saveTitle:(value:SavedTitleKey)=>void;removeTitle:(id:string)=>void;saveLegend:(value:SavedLegendDesign)=>void;removeLegend:(id:string)=>void;applyTitle:(value:SavedTitleKey,product:boolean)=>void;applyLegend:(value:SavedLegendDesign)=>void;clearProductDefault:()=>void;productDefault:boolean;
 sceneId:string; sceneTitle:string; transientTitle?:string;setTransientTitle:(v:string|undefined)=>void; presets:PresentationPreset[];activePreset:string;choosePreset:(id:string)=>void;createPreset:(name:string)=>void;renamePreset:(name:string)=>void;deletePreset:()=>void; presentation:Presentation;content:TitleContent;global:GlobalTitle;keys:readonly WeatherKey[];
 edit:(patch:Partial<TitleContent>)=>void; editText:(id:TitleTextField,text:string|undefined)=>void; resetText:()=>void;refresh:()=>void;history:(action:HistoryAction)=>void;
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
 const [presetLists,setPresetLists]=useSceneRecords<PresentationPreset[]>('program-presentation-presets',()=>({}));
 const [presetRecords,setPresetRecords,presetHistory]=useSceneRecords<PresentationPreset>('program-presentation-document',()=>({}));
 const [presetChoices,setPresetChoices]=useSceneRecords<string>('program-presentation-choice',()=>({}));
 const [titleLibrary,setTitleLibrary]=useSceneRecords<SavedTitleKey[]>('reusable-title-keys',()=>({}));
 const [legendLibrary,setLegendLibrary]=useSceneRecords<SavedLegendDesign[]>('reusable-legend-designs',()=>({}));
 const [productDefaults,setProductDefaults]=useSceneRecords<TitleContent|null>('product-title-defaults',()=>({}));
 const productId=programScene?.id??'startup',presets=(presetLists[productId]??[]).map(p=>presetRecords[p.id]??p),activePreset=presets.find(p=>p.id===presetChoices[sceneId]),baseContent=contents[sceneId]??productDefaults[productId]??legacy;
 const content=activePreset?activePreset.content:baseContent;
 const raw=content.keyStyle??activePreset?.global??globals.program??defaultGlobal(),global={...raw,box:normalizeBox(raw.box??defaultGlobal().box),legend:normalizeLegend(content.legendStyle??raw.legend)};
 const [opened,setOpened]=useState(false),[tab,setTab]=useState<Tab>('text'),[transient,setTransient]=useState<{sceneId:string;title:string}|undefined>();
 const transientTitle=transient?.sceneId===sceneId?transient.title:undefined;
 const setTransientTitle=useCallback((v:string|undefined)=>setTransient(v?{sceneId,title:v}:undefined),[sceneId]);
 useEffect(()=>{if(forecast.active)setOpened(false);},[forecast.active]);
 const changePreset=(patch:(p:PresentationPreset)=>PresentationPreset)=>{if(activePreset)setPresetRecords(old=>({...old,[activePreset.id]:patch(old[activePreset.id]??activePreset)}));};
 const editPresetHistory=(action:HistoryAction)=>{if(activePreset)presetHistory(activePreset.id,action,(presetLists[productId]??[]).find(p=>p.id===activePreset.id)??activePreset);};
 const choosePreset=(id:string)=>setPresetChoices(old=>({...old,[sceneId]:id}));
 const createPreset=(name:string)=>{const clean=name.trim().slice(0,48);if(!clean||presets.some(p=>p.name.toLowerCase()===clean.toLowerCase()))return;const id=crypto.randomUUID();const copy=structuredClone({content,global});delete copy.content.time;if(copy.content.advanced&&normalizeAdvancedKey(copy.content.advanced).fields.time.binding==='manual')Object.assign(copy.content,titleTextPatch(copy.content,{time:undefined}));setPresetLists(old=>({...old,[productId]:[...(old[productId]??[]),{id,name:clean,...copy}]}));choosePreset(id);};
 const renamePreset=(name:string)=>{const clean=name.trim().slice(0,48);if(clean&&!presets.some(p=>p.id!==activePreset?.id&&p.name.toLowerCase()===clean.toLowerCase()))changePreset(p=>({...p,name:clean}));};
 const deletePreset=()=>{if(!activePreset)return;setPresetLists(old=>({...old,[productId]:(old[productId]??[]).filter(p=>p.id!==activePreset.id)}));choosePreset('');};
 // Presentation variants never change the product, valid frame, map or Original document.
 const edit=(patch:Partial<TitleContent>)=>{if(activePreset)changePreset(p=>({...p,content:{...p.content,...patch}}));else setContents(old=>({...old,[sceneId]:{...content,...old[sceneId],...patch}}));};
 const editText=(id:TitleTextField,text:string|undefined)=>edit(titleTextPatch(content,{[id]:text}));
 const resetText=()=>edit(titleTextPatch(content,{title:undefined,time:undefined,subtitle:undefined}));
 const refresh=()=>{if(activePreset)changePreset(p=>({...p,content:{keySelection:'auto'}}));else setContents(old=>({...old,[sceneId]:{keySelection:'auto'}}));};
 const stylePatch=(old:GlobalTitle,patch:Partial<GlobalTitle>)=>({...old,...patch,...(patch.box?{box:normalizeBox(patch.box)}:{})});
 const editGlobal=(patch:Partial<GlobalTitle>)=>{if(content.keyStyle){edit({keyStyle:stylePatch(global,patch)});return;}if(activePreset)changePreset(p=>({...p,global:stylePatch(p.global,patch)}));else setGlobals(old=>({...old,program:stylePatch(old.program??global,patch)}));};
 const savedTitles=titleLibrary.items??[],savedLegends=legendLibrary.items??[];
 const applyTitle=(value:SavedTitleKey,product:boolean)=>{
   const next=structuredClone(value.content);
   if(product)setProductDefaults(old=>({...old,[productId]:next}));
   const applied={...next,keySelection:content.keySelection??'auto',additionalKeys:content.additionalKeys,legendLabels:content.legendLabels,legendEndLabels:content.legendEndLabels};
   if(activePreset)changePreset(p=>({...p,content:applied}));
   else setContents(old=>({...old,[sceneId]:applied}));
 };
 return <Context.Provider value={{productId,savedTitles,savedLegends,
    saveTitle:value=>setTitleLibrary(old=>({...old,items:[...(old.items??[]).filter(v=>v.id!==value.id),value]})),
    removeTitle:id=>setTitleLibrary(old=>({...old,items:(old.items??[]).filter(v=>v.id!==id)})),
    saveLegend:value=>setLegendLibrary(old=>({...old,items:[...(old.items??[]).filter(v=>v.id!==value.id),value]})),
    removeLegend:id=>setLegendLibrary(old=>({...old,items:(old.items??[]).filter(v=>v.id!==id)})),
    applyTitle,productDefault:!!productDefaults[productId],clearProductDefault:()=>setProductDefaults(old=>({...old,[productId]:null})),applyLegend:value=>edit({legendStyle:normalizeLegend(value.appearance),legendLayout:value.appearance.layout}),
    sceneId,sceneTitle,presentation,content,global,keys:graphics.extraKeys,edit,editText,resetText,refresh,transientTitle,setTransientTitle,presets,activePreset:activePreset?.id??'',choosePreset,createPreset,renamePreset,deletePreset,
    history:action=>activePreset?editPresetHistory(action):history(sceneId,action,legacy),editGlobal,resetGlobal:()=>content.keyStyle||content.legendStyle?edit({keyStyle:content.advanced?defaultGlobal():undefined,legendStyle:undefined}):activePreset?changePreset(p=>({...p,global:defaultGlobal()})):setGlobals(old=>({...old,program:defaultGlobal()})),
    historyGlobal:action=>content.keyStyle||content.legendStyle?(activePreset?editPresetHistory(action):history(sceneId,action,legacy)):activePreset?editPresetHistory(action):globalHistory('program',action,defaultGlobal()),
    opened,tab,setTab,open:(next='text')=>{if(forecast.active){forecast.openEditor('objects');return;}setTab(next);setOpened(true);},close:()=>setOpened(false)}}>
   {children}
   {opened&&!forecast.active&&<ProgramTitleDialog/>}
 </Context.Provider>;
}
export interface ProgramTitleView {
 title:string; time?:string; subtitle?:string; appearance:BarAppearance; box:Box;
 legend?:LegendContent; legendAppearance:LegendAppearance; advanced?:AdvancedKeyDesign;
}
export function programTitleView(c:Model):ProgramTitleView {
 const p=c.presentation,v=c.content,selection=v.keySelection??'auto',key=resolveWeatherKey(selection,p.weatherKeyId,c.keys);
 const primary:LegendContent|undefined=key?{key,endLabels:v.legendEndLabels}:selection==='auto'&&p.legend?.length?{categories:p.legend.map(i=>({...i,label:v.legendLabels?.[i.label]??i.label}))}:selection==='auto'&&p.legendUrl?{url:p.legendUrl,label:p.legendTitle??'Weather key'}:undefined;
 const supplementary=(v.additionalKeys??[]).map(id=>resolveWeatherKey(id,undefined,c.keys)).filter((key):key is WeatherKey=>!!key&&key.id!==primary?.key?.id).map(key=>({key}));
 const series=[...(primary?[primary]:[]),...supplementary];
 const legend=selection==='none'?undefined:supplementary.length?{series}:primary;
 const headline=c.transientTitle??v.title??p.title,time=v.time??p.time,subtitle=v.subtitle??p.subtitle;
 const advanced=v.advanced?resolvedAdvancedKey(normalizeAdvancedKey(v.advanced),{headline,time,subtitle,scene:c.sceneTitle,product:p.title,valid:p.time},c.transientTitle):undefined;
 return {title:advanced?.fields.headline.text??headline,time:advanced?.fields.time.text??time,subtitle:advanced?.fields.subtitle.text??subtitle,advanced,appearance:c.global.appearance,box:c.global.box,legend,legendAppearance:normalizeLegend({...c.global.legend,layout:v.legendLayout??c.global.legend.layout})};
}
export function TitlePresentation({editable=false}:{editable?:boolean}){
 const c=useProgramTitle(),v=programTitleView(c),appearance=barPresentation(v.appearance);
 const field=(id:'title'|'time'|'subtitle',value:string|undefined,label:string)=>editable?<EditableText key={c.sceneId+id} label={label} value={value??''} edit={text=>c.editText(id,text)}/>:value;
 return <BroadcastTitle className="program-title" alwaysDetail design={appearance.design} style={appearance.style} advanced={v.advanced} advancedLogo={v.advanced?.fields.logo.imagePath?<AssetImage key={v.advanced.fields.logo.imagePath} relativePath={v.advanced.fields.logo.imagePath} fallback={<span/>}/>:undefined} advancedFontScale={v.box.fontScale}
 title={c.transientTitle?v.title:field('title',v.title,'Title text')} time={v.time?field('time',v.time,'Valid time text'):undefined}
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
export function PresentationSwitcher(){const c=useProgramTitle();return <label className="workstation-presentation-select">Presentation <select aria-label="Active presentation preset" value={c.activePreset} onChange={e=>c.choosePreset(e.target.value)}><option value="">Original</option>{c.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><button type="button" onClick={()=>c.open()}>Edit presentations</button></label>;}
const tabs:readonly {id:Tab;name:string}[]=[{id:'text',name:'Text'},{id:'advanced',name:'Advanced key editor'},{id:'titles',name:'Title library'},{id:'weather',name:'Weather key library'},{id:'legend',name:'Legend layout library'},{id:'appearance',name:'Appearance & position'}];
function ProgramTitleDialog(){
 const c=useProgramTitle(),ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
 const p=c.presentation,v=c.content,g=c.global,textValues=titleTextValues(v,p,c.sceneTitle);
 const headline=v.advanced?normalizeAdvancedKey(v.advanced).fields.headline:undefined,activeTitle=headline?(headline.binding==='manual'?headline.text:undefined):v.title;
 const [extraChoice,setExtraChoice]=useState(''),[presetName,setPresetName]=useState(''),[presetRename,setPresetRename]=useState(false);
 const extraOptions=[...c.keys,...weatherKeys].filter((k,i,a)=>a.findIndex(x=>x.id===k.id)===i);
 return <dialog ref={ref} className="program-title-dialog" aria-labelledby="program-title-dialog-heading" onCancel={e=>{e.preventDefault();c.close();}} onClick={e=>{if(e.target===e.currentTarget)c.close();}}>
  <div className="program-title-dialog-inner">
   <header><div><h2 id="program-title-dialog-heading">Title key editor</h2><small>PROGRAM · {c.sceneTitle}</small></div><button type="button" aria-label="Close title key editor" onClick={c.close}>×</button></header>
   {c.tab!=='advanced'&&<div className="program-title-preview"><TitlePresentation/></div>}
   <section className="workstation-presets" aria-label="Product presentation presets"><div className="workstation-preset-tabs"><b>Presentation</b><button type="button" aria-pressed={!c.activePreset} onClick={()=>c.choosePreset('')}>Original</button>{c.presets.map(p=><button key={p.id} type="button" aria-pressed={c.activePreset===p.id} onClick={()=>c.choosePreset(p.id)}>{p.name}</button>)}</div><div className="workstation-preset-actions"><input aria-label="Presentation preset name" placeholder="Preset name" maxLength={48} value={presetName} onChange={e=>setPresetName(e.target.value)}/><button type="button" disabled={!presetName.trim()||c.presets.some(p=>p.name.toLowerCase()===presetName.trim().toLowerCase())} onClick={()=>{c.createPreset(presetName);setPresetName('');}}>Save as new</button>{c.activePreset&&<><button type="button" disabled={!presetName.trim()||c.presets.some(p=>p.id!==c.activePreset&&p.name.toLowerCase()===presetName.trim().toLowerCase())} onClick={()=>{c.renamePreset(presetName);setPresetName('');}}>Rename</button><button type="button" onClick={()=>setPresetRename(!presetRename)}>{presetRename?'Cancel removal':'Remove preset'}</button>{presetRename&&<button type="button" onClick={()=>{c.deletePreset();setPresetRename(false);}}>Confirm remove</button>}</>}</div><small>{c.activePreset?'Preset changes affect presentation only. Original remains unchanged.':'Original presentation · create named variants for this product.'}</small>{c.transientTitle&&<small>Alert callout temporarily controls the on-air headline.</small>}</section>
   <nav aria-label="Title editor sections">{tabs.map(t=><button key={t.id} type="button" aria-pressed={c.tab===t.id} onClick={()=>c.setTab(t.id)}>{t.name}</button>)}</nav>
   <div className="program-title-dialog-body">
    {c.tab==='text'&&<div className="program-title-fields">
      <label>Headline <input aria-label="Title headline" value={textValues.title} maxLength={v.advanced?220:undefined} onChange={e=>c.editText('title',e.target.value)}/></label>
      <label>Valid time / timestamp <input aria-label="Title valid time" value={textValues.time} maxLength={v.advanced?220:undefined} onChange={e=>c.editText('time',e.target.value)}/></label>
      <label>Subtitle <input aria-label="Title subtitle" value={textValues.subtitle} maxLength={v.advanced?220:undefined} onChange={e=>c.editText('subtitle',e.target.value)}/></label>
      <button type="button" onClick={c.resetText}>Restore automatic text</button>{v.advanced&&<small>Typing sets the corresponding layer to custom text. To change visibility, placement or data binding, use the Advanced key editor.</small>}
      <EditHistory act={c.history}/>
      <small>{c.activePreset?'Text, key, style and position belong to this presentation preset.':'Text and weather-key choices are saved for this scene. The style and position are shared unless a reusable or advanced design is applied.'}</small>
    </div>}
    {c.tab==='advanced'&&<AdvancedKeyEditor model={c} view={programTitleView(c)}/>}
    {c.tab==='titles'&&<><ReusableKeyLibrary model={c} kind="title" view={programTitleView(c)}/><TitleLibrary expanded options={titleOptions} active={activeTitle} choose={title=>c.editText('title',title??undefined)}/></>}
    {c.tab==='weather'&&<><KeysMenu expanded selection={v.keySelection??'auto'} weatherKeyId={p.weatherKeyId} extraKeys={c.keys} autoName={p.legend?.length?'Live product categories':p.legendTitle} disabled={false} choose={keySelection=>c.edit({keySelection})}/>
      {(v.keySelection??'auto')==='auto'&&!!p.legend?.length&&<div className="program-title-fields"><h3>Category labels</h3>{p.legend.map(item=><label key={item.label}>{item.label}<input aria-label={'Key '+item.label} value={v.legendLabels?.[item.label]??item.label} onChange={e=>c.edit({legendLabels:{...v.legendLabels,[item.label]:e.target.value}})}/></label>)}</div>}</>}
    {c.tab==='legend'&&<><ReusableKeyLibrary model={c} kind="legend" view={programTitleView(c)}/><div className="program-title-fields"><h3>Color scale wording</h3><label>Low-end label<input aria-label="Legend low-end label" maxLength={24} value={v.legendEndLabels?.[0]??''} onChange={e=>c.edit({legendEndLabels:[e.target.value,v.legendEndLabels?.[1]??'']})}/></label><label>High-end label<input aria-label="Legend high-end label" maxLength={24} value={v.legendEndLabels?.[1]??''} onChange={e=>c.edit({legendEndLabels:[v.legendEndLabels?.[0]??'',e.target.value]})}/></label><small>Optional words for continuous color scales. Numerical values and units remain visible. Use only wording that correctly describes the active data.</small></div><LegendLayoutLibrary value={programTitleView(c).legendAppearance} change={next=>{if(v.legendStyle)c.edit({legendStyle:next,legendLayout:next.layout});else{c.edit({legendLayout:next.layout});c.editGlobal({legend:{...next,layout:'auto'}});}}}/><small>{c.activePreset?'Layout, lettering, swatches and width are stored in this presentation preset.':'Layout is saved for this scene. Lettering, swatches and floating width are shared by all map scenes.'}</small><div className="program-title-fields"><h3>Additional weather keys</h3><label>Color table<select aria-label="Additional weather key" value={extraChoice} onChange={e=>setExtraChoice(e.target.value)}><option value="">Choose a color table</option>{extraOptions.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label><button type="button" disabled={!extraChoice||(v.additionalKeys??[]).length>=3||(v.additionalKeys??[]).includes(extraChoice)} onClick={()=>c.edit({additionalKeys:[...(v.additionalKeys??[]),extraChoice],legendLayout:'multiple',keySelection:v.keySelection==='none'?'auto':v.keySelection})}>Add additional key</button>{(v.additionalKeys??[]).map(id=><button type="button" key={id} onClick={()=>c.edit({additionalKeys:(v.additionalKeys??[]).filter(k=>k!==id)})}>Remove {extraOptions.find(k=>k.id===id)?.name??id}</button>)}<small>Only add keys for additional weather layers actually visible in the scene.</small></div></>}
    {c.tab==='appearance'&&<div className="program-title-appearance"><BarLibrary expanded scope="program" value={{title:g.appearance}} targets={['title']} onChange={styles=>c.editGlobal({appearance:styles.title??{design:'broadcast'}})}/>
      <div className="program-title-fields"><h3>Position and size · {c.activePreset?'preset':v.keyStyle?'this scene':'all map scenes'}</h3>
       <ObjectPositionTools box={{x:g.box.x,y:g.box.y,w:g.box.width,h:30}} alignments={['left','center','right','top']} change={next=>c.editGlobal({box:{...g.box,x:next.x,y:next.y}})}/>
       {(['x','y','width','fontScale'] as const).map(key=><label key={key}>{({x:'Horizontal position',y:'Vertical position',width:'Width',fontScale:'Text size'})[key]} <span className="program-title-slider"><input type="range" min={key==='fontScale'?.65:key==='width'?35:0} max={key==='fontScale'?1.5:key==='width'?98:key==='x'?100-g.box.width:70} step={key==='fontScale'?.05:.5} aria-label={'Title '+key} value={g.box[key]??1} onChange={e=>c.editGlobal({box:{...g.box,[key]:Number(e.target.value)}})}/><output>{key==='fontScale'?Math.round((g.box.fontScale??1)*100):g.box[key]}%</output></span></label>)}
       <button type="button" onClick={c.resetGlobal}>{c.activePreset?'Reset preset style and position':'Reset shared style and position'}</button><EditHistory act={c.historyGlobal}/>
      </div></div>}
   </div>
   <footer><small>Changes apply live. This editor is never included in the program output.</small><button type="button" onClick={c.close}>Done</button></footer>
  </div>
 </dialog>;
}
