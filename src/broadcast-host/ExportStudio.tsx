import {covers,geographicBounds} from '../current-weather/public-imagery-raster';
import {flushSync} from 'react-dom';
import {runBatchExport,settleExportLayout,batchSizeKey,type BatchSize,type BatchResult} from './batchExport';
import {relativeBox,absoluteBox} from '../broadcast-graphics/editorAlignment';
import {ObjectPositionTools} from '../broadcast-graphics/ObjectPositionTools';
import {useAlertCallout} from './AlertCallout';
import {clampAlertBox,type AlertBox} from './alertPresentation';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {invoke} from '@tauri-apps/api/core';
import type {Map as WeatherMap} from 'maplibre-gl';
import {ExportMap,freezeMapDocument,fitExportMap,fitCapturedWeather,exportGroupDefaults} from './ExportMap';
import {loadAsset} from '../forecast-graphics/ForecastGraphics';
import {useAssets,AssetCard} from './AssetStudio';
import {useSynoptic} from '../synoptic/Scene';
import {pressureArtworks,usePressureStyle} from '../synoptic/pressureAssets';
import {normalizePressureStyle,type PressureStyle} from '../synoptic/pressurePresentation';
import {useOnAirTools} from '../synoptic/OnAirTools';
import {useSurfaceOverlay} from './SurfaceOverlay';
import {normalizeMapPresentation,type MapPresentation} from '../map/mapPresentation';
import {useProgramTitle,programTitleView} from './ProgramTitle';
import {useForecastGraphics,ForecastGraphicSnapshotStage} from './ForecastGraphicsHost';
import {projectGraphicObjects,unprojectGraphicPatch} from '../forecast-graphics/responsiveLayout';
import type {ForecastGraphicRenderObject,ForecastGraphicsSnapshot} from '../forecast-graphics/model';
import {BroadcastTitle} from '../broadcast-graphics/BroadcastTitle';
import {BAR_DESIGNS,barPresentation,type BarDesign} from '../broadcast-graphics/barStyles';
import {weatherKeys, type WeatherKey} from '../broadcast-graphics/keys/model';
import {BroadcastLegend,DEFAULT_LEGEND,LEGEND_LAYOUTS,normalizeLegend} from '../broadcast-graphics/keys/LegendLayout';
import {OUTPUT_PRESETS,saveProgramPng,type OutputSettings} from './OutputSettings';
import {captureExportSource,clampExportBox,layerBox,newExportLayer,renderExportStage,titleLayers,type CapturedExport,type ExportLayer,type ExportBox} from './exportComposition';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';
import {boxPixels,defaultPostLayout,layoutPost,POST_LAYOUTS,postBox,SOCIAL_SIZES,POST_PRESET_STORAGE,readPostPresets,type SavedPostLayout,type PostLayout,type PostLayoutId,type PostTheme,type PostDetails} from './socialPostLayout';
import {PostDetailsPanel} from './PostDetails';
import type {LegendContent,LegendAppearance} from '../broadcast-graphics/keys/LegendLayout';
import './exportStudio.css';

const icons=['☀','☾','☁','☂','⚡','❄','≋','★','▲','●'];
const dimensions=(n:number,fallback:number)=>Number.isFinite(n)?Math.min(3840,Math.max(480,Math.round(n))):fallback;
type Source={capture:CapturedExport;forecast:ForecastGraphicsSnapshot;layers:ExportLayer[];title:string;keys:WeatherKey[];programLegend?:LegendContent;dataLegend?:LegendContent;legendAppearance:LegendAppearance;titleDesigns?:{id:string;name:string;layer:ExportLayer}[];legendDesigns?:{id:string;name:string;appearance:LegendAppearance}[];keyNotice?:string};
function ExportElement({layer,box}:{layer:ExportLayer;box:ExportBox}){
 const app=barPresentation(layer.appearance);
 const style={left:box.x+'%',top:box.y+'%',width:box.w+'%',height:layer.kind==='title'||layer.kind==='legend'?'auto':box.h+'%','--box-font-scale':layer.font,'--export-font-scale':layer.font,color:layer.color,background:layer.background} as CSSProperties;
 return <div className={'export-element export-element--'+layer.kind} data-export-id={layer.id} style={style}>
  {layer.kind==='title'?<BroadcastTitle title={layer.text??''} time={layer.time} subtitle={layer.subtitle} design={app.design} style={app.style} alwaysDetail={layer.id==='program-title'} advancedFontScale={layer.font} advancedLogo={layer.keyLogoSrc?<img src={layer.keyLogoSrc} alt=""/>:undefined} advanced={layer.advanced?{...layer.advanced,fields:{...layer.advanced.fields,headline:{...layer.advanced.fields.headline,text:layer.text??''},time:{...layer.advanced.fields.time,text:layer.time??''},subtitle:{...layer.advanced.fields.subtitle,text:layer.subtitle??''}}}:undefined} legendContent={layer.legend} legendAppearance={normalizeLegend(layer.legendAppearance)}/>:layer.kind==='legend'&&layer.legend?<BroadcastLegend content={layer.legend} appearance={normalizeLegend(layer.legendAppearance)} standalone/>:layer.kind==='image'?<img src={layer.src} alt={layer.name} draggable={false}/>:layer.kind==='asset'&&layer.assetTemplate?<div data-asset-overlay={layer.assetTemplate.id} style={{width:'100%',height:'100%'}}><AssetCard template={layer.assetTemplate} alert={layer.assetAlert} frozenImage={layer.assetImage??''} frozenLayers={layer.assetLayerImages??{}}/></div>:layer.kind==='markup'?<div className="export-markup" dangerouslySetInnerHTML={{__html:layer.html??''}}/>:<div className="export-element-text">{layer.text}</div>}
 </div>;
}
function ExportEditor({source,settings,change,close}:{source:Source;settings:OutputSettings;change:(v:OutputSettings)=>void;close:()=>void}){
 const g=useForecastGraphics();
 const [batchFrame,setBatchFrame]=useState<BatchSize|null>(null),[batchChoices,setBatchChoices]=useState<string[]>(['1080x1080','1080x1350','1080x1920']),[batchResults,setBatchResults]=useState<BatchResult[]>([]),[batchRunning,setBatchRunning]=useState(false);
 const batchCancel=useRef(false),batchGuard=useRef(false);
 const frame=batchFrame??{width:settings.width,height:settings.height};
 const batchSizes:readonly BatchSize[]=[...OUTPUT_PRESETS,...SOCIAL_SIZES];
 const [layers,setLayers]=useState<ExportLayer[]>(()=>structuredClone(source.layers));
 const [forecast,setForecast]=useState<ForecastGraphicsSnapshot>(()=>structuredClone(source.forecast));
 const [selected,setSelected]=useState<string|null>(source.layers[0]?.id??null);
 const [exportMap,setExportMap]=useState<WeatherMap|null>(null),[mapStatus,setMapStatus]=useState('Loading export geography…'),[resetKey,setResetKey]=useState(0);
 const [exportAlert,setExportAlert]=useState(()=>structuredClone(source.capture.mapDocument?.alertCallout)),[showAlert,setShowAlert]=useState(true);
 const editAlertBox=(box:AlertBox)=>setExportAlert(old=>old?{...old,box:clampAlertBox(box)}:old);
 const [exportPressure,setExportPressure]=useState(()=>normalizePressureStyle(source.capture.mapDocument?.pressureStyle));
 const hasPressure=source.capture.mapDocument?.geographic.some(snapshot=>[...(snapshot.settings.manualSurface?[]:snapshot.payload?.objects??[]),...snapshot.settings.objects].some(o=>o.kind==='H'||o.kind==='L'));
 const editPressure=(patch:Partial<PressureStyle>)=>setExportPressure(old=>normalizePressureStyle({...old,...patch}));
 const [mapProfile,setMapProfile]=useState(()=>normalizeMapPresentation(source.capture.mapDocument?.profile)),[groups,setGroups]=useState<Record<string,boolean>>(()=>exportGroupDefaults(source.capture.mapDocument)),[showSurface,setShowSurface]=useState(true);
 const [size,setSize]=useState({width:1,height:1}),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[tab,setTab]=useState<'format'|'layout'|'objects'|'add'>('format');
 const [savedPosts,setSavedPosts]=useState<SavedPostLayout[]>(()=>{try{return readPostPresets(JSON.parse(localStorage.getItem(POST_PRESET_STORAGE)??'[]'));}catch{return [];}}),[presetName,setPresetName]=useState(''),[savedChoice,setSavedChoice]=useState('');
 const [post,setPost]=useState<PostLayout>(defaultPostLayout),[headerBottom,setHeaderBottom]=useState(0),[detailsOverflow,setDetailsOverflow]=useState(false),[cleanPreview,setCleanPreview]=useState(false),[safeGuides,setSafeGuides]=useState(false);
 const [keyId,setKeyId]=useState(source.keys[0]?.id??''),[assetSearch,setAssetSearch]=useState(''),[search,setSearch]=useState(''),[titlePreset,setTitlePreset]=useState(''),[savedTitle,setSavedTitle]=useState(''),[savedLegend,setSavedLegend]=useState('');
 const fitRef=useRef<HTMLDivElement>(null),stageRef=useRef<HTMLDivElement>(null);
 const gesture=useRef<{id:string;x:number;y:number;box:ExportBox;forecast?:ForecastGraphicRenderObject}|null>(null);
 const arrangement=layoutPost(post,headerBottom,frame.width/frame.height);
 const mediaRect=boxPixels(arrangement.media,frame),mediaFrame={width:mediaRect.width,height:mediaRect.height};
 const panelRect=arrangement.panel?boxPixels(arrangement.panel,frame):null;
 const projected=useMemo(()=>forecast.template?projectGraphicObjects(forecast.objects,forecast.template,mediaFrame):[],[forecast,mediaFrame.width,mediaFrame.height]);
 const selectedLayer=layers.find(l=>l.id===selected),selectedForecast=projected.find(o=>selected==='forecast:'+o.id);
 const scale=Math.max(.001,Math.min(size.width/frame.width,size.height/frame.height));
 const [outline,setOutline]=useState<{left:number;top:number;width:number;height:number}|null>(null);
 /** Selection is a sibling of the composition, never a child of the PNG stage. */
 useLayoutEffect(()=>{
  const stage=stageRef.current,fit=fitRef.current;if(!stage||!fit)return;
  const title=stage.querySelector<HTMLElement>('[data-export-id="program-title"]');
  const selectedNode=selected?[...stage.querySelectorAll<HTMLElement>('[data-export-id],[data-object-id]')].find(n=>n.dataset.exportId===selected||'forecast:'+n.dataset.objectId===selected):undefined;
  const measure=()=>{
   const f=fit.getBoundingClientRect();
   setHeaderBottom(title?((title.offsetTop+title.offsetHeight)/frame.height*100):0);
   if(!selectedNode||cleanPreview){setOutline(null);return;}
   const b=selectedNode.getBoundingClientRect(),next={left:b.left-f.left,top:b.top-f.top,width:b.width,height:b.height};
   setOutline(old=>old&&Object.keys(next).every(k=>Math.abs(old[k as keyof typeof old]-next[k as keyof typeof next])<.1)?old:next);
  };
  measure();const observer=new ResizeObserver(measure);observer.observe(fit);if(title)observer.observe(title);if(selectedNode&&selectedNode!==title)observer.observe(selectedNode);return()=>observer.disconnect();
 },[selected,cleanPreview,frame.width,frame.height,scale,layers,projected,post.id,mediaRect.left,mediaRect.top]);
 const chooseLayout=(id:PostLayoutId)=>{
  setPost(old=>({...old,id,theme:id==='report'?'paper':old.theme,media:id==='custom'?(arrangement.panel?arrangement.media:{x:3,y:15,w:60,h:82}):undefined,panel:id==='custom'?(arrangement.panel??{x:65,y:15,w:32,h:82}):undefined}));
  setDetailsOverflow(false);setResetKey(n=>n+1);setStatus(id==='as-is'?'Full-frame composition restored.':'Layout applied to export only.');
 };
 const savePreset=()=>{
  const name=presetName.trim().slice(0,70);if(!name)return;
  const {details:_,...layout}=post;void _;
  const next=readPostPresets([{name,width:frame.width,height:frame.height,layout},...savedPosts.filter(p=>p.name!==name)]);
  try{localStorage.setItem(POST_PRESET_STORAGE,JSON.stringify(next));setSavedPosts(next);setSavedChoice(name);setStatus('Layout preset saved (weather details are not stored).');}catch{setStatus('Unable to save a layout preset.');}
 };
 const applyPreset=()=>{
  const preset=savedPosts.find(p=>p.name===savedChoice);if(!preset)return;
  setPost(old=>({...preset.layout,details:old.details}));change({...settings,width:preset.width,height:preset.height});setResetKey(n=>n+1);setDetailsOverflow(false);setStatus('Reused layout and size · current post details retained.');
 };
 const deletePreset=()=>{
  const next=savedPosts.filter(p=>p.name!==savedChoice);
  try{localStorage.setItem(POST_PRESET_STORAGE,JSON.stringify(next));setSavedPosts(next);setSavedChoice('');setStatus('Layout preset removed.');}catch{setStatus('Unable to remove the layout preset.');}
 };
 const editDetails=(patch:Partial<PostDetails>)=>setPost(old=>({...old,details:{...old.details,...patch}}));
 const editPanelBox=(which:'media'|'panel',patch:Partial<ExportBox>)=>setPost(old=>({...old,id:'custom',[which]:postBox({...((which==='media'?arrangement.media:arrangement.panel)??{x:5,y:15,w:90,h:70}),...patch}),...(which==='media'?{panel:arrangement.panel??{x:65,y:15,w:32,h:82}}:{media:arrangement.media})}));

 const updateLayer=(id:string,patch:Partial<ExportLayer>)=>setLayers(cur=>cur.map(l=>l.id===id?clampExportBox({...l,...patch}):l));
 const updateForecast=(id:string,patch:Partial<ForecastGraphicRenderObject>)=>setForecast(cur=>({...cur,objects:cur.objects.map(o=>{if(o.id!==id)return o;const visual=projected.find(p=>p.id===id);return visual?{...o,...unprojectGraphicPatch(o,visual,patch,mediaFrame)}:o;})}));
 const add=(item:ExportLayer)=>{setLayers(old=>[...old,item]);setSelected(item.id);setTab('objects');};
 const addKind=(kind:ExportLayer['kind'])=>add(newExportLayer(kind));
 const select=(id:string)=>{setSelected(id);setTab('objects');};
 const reset=()=>{setLayers(structuredClone(source.layers));setForecast(structuredClone(source.forecast));setResetKey(n=>n+1);setMapProfile(normalizeMapPresentation(source.capture.mapDocument?.profile));setGroups(exportGroupDefaults(source.capture.mapDocument));setShowSurface(true);setShowAlert(true);setExportAlert(structuredClone(source.capture.mapDocument?.alertCallout));setExportPressure(normalizePressureStyle(source.capture.mapDocument?.pressureStyle));setPost(defaultPostLayout());setDetailsOverflow(false);setSelected(source.layers[0]?.id??null);setStatus('Export composition restored.');};
 const remove=()=>{if(selectedLayer)setLayers(old=>old.filter(x=>x.id!==selectedLayer.id));else if(selectedForecast)setForecast(old=>({...old,objects:old.objects.filter(o=>o.id!==selectedForecast.id)}));setSelected(null);};
 const detachKey=()=>{
  if(!selectedLayer?.legend||selectedLayer.kind!=='title')return;
  const id=crypto.randomUUID(),{legend,legendAppearance}=selectedLayer;
  const box=stageRef.current?.querySelector<HTMLElement>('[data-export-id="'+selectedLayer.id+'"]');
  const y=box?(box.offsetTop+box.offsetHeight)/frame.height*100+1:selectedLayer.y+12;
  setLayers(old=>[...old.map(l=>l.id===selectedLayer.id?{...l,legend:undefined}:l),clampExportBox({...newExportLayer('legend',id),name:'Detached weather key',legend,legendAppearance,x:selectedLayer.x,y,w:selectedLayer.w})]);
  setSelected(id);
 };
 const attachKey=()=>{
  if(selectedLayer?.kind!=='legend'||!selectedLayer.legend)return;
  const program=layers.find(l=>l.id==='program-title')??layers.find(l=>l.kind==='title');
  if(!program)return;
  const legend=program.legend?{series:[...(program.legend.series??[program.legend]),...(selectedLayer.legend.series??[selectedLayer.legend])]}:selectedLayer.legend;
  setLayers(old=>old.filter(l=>l.id!==selectedLayer.id).map(l=>l.id===program.id?{...l,legend,legendAppearance:program.legendAppearance??selectedLayer.legendAppearance}:l));setSelected(program.id);
 };
 const move=(dir:1|-1)=>{if(!selectedLayer)return;setLayers(old=>{const i=old.findIndex(x=>x.id===selectedLayer.id),j=i+dir;if(j<0||j>=old.length)return old;const next=old.slice();[next[i],next[j]]=[next[j],next[i]];return next;});};
 useLayoutEffect(()=>{const n=fitRef.current;if(!n)return;const update=()=>setSize({width:Math.max(1,n.clientWidth-16),height:Math.max(1,n.clientHeight-16)});update();const observer=new ResizeObserver(update);observer.observe(n);return()=>observer.disconnect();},[]);
 useEffect(()=>{g.refreshAssets();},[]);
 const dragStart=(e:PointerEvent<HTMLDivElement>)=>{
  if(e.button!==0||busy)return;const target=e.target as HTMLElement;
  const el=target.closest<HTMLElement>('[data-export-id]'),obj=target.closest<HTMLElement>('[data-object-id]');
  if(el){const l=layers.find(l=>l.id===el.dataset.exportId);if(!l)return;select(l.id);gesture.current={id:l.id,x:e.clientX,y:e.clientY,box:layerBox(l,layers,frame)};}
  else if(obj){const o=projected.find(o=>o.id===obj.dataset.objectId);if(!o)return;select('forecast:'+o.id);gesture.current={id:'forecast:'+o.id,x:e.clientX,y:e.clientY,box:{x:o.x/mediaFrame.width*100,y:o.y/mediaFrame.height*100,w:o.w/mediaFrame.width*100,h:o.h/mediaFrame.height*100},forecast:o};}
  else return;
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
 };
 const dragMove=(e:PointerEvent<HTMLDivElement>)=>{
  const d=gesture.current,r=(d?.forecast?stageRef.current?.querySelector('.export-media-panel'):stageRef.current)?.getBoundingClientRect();if(!d||!r||Math.hypot(e.clientX-d.x,e.clientY-d.y)<3)return;
  const box=clampExportBox({...d.box,x:d.box.x+(e.clientX-d.x)/r.width*100,y:d.box.y+(e.clientY-d.y)/r.height*100});
  if(d.forecast)updateForecast(d.forecast.id,{x:box.x/100*mediaFrame.width,y:box.y/100*mediaFrame.height});else updateLayer(d.id,{x:box.x,y:box.y,autoLegend:false});
 };
 const dragEnd=()=>{gesture.current=null;};
 const upload=async(file:File|undefined)=>{
  if(!file)return;
  if(file.type!=='image/png'||file.size>20*1024*1024){setStatus('Choose a PNG image smaller than 20 MB.');return;}
  try{const src=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(r.error);r.readAsDataURL(file);});const image=new Image();image.src=src;await image.decode();const w=22,h=Math.min(65,w*frame.width/frame.height*image.naturalHeight/image.naturalWidth*100/100);add({...newExportLayer('image'),name:file.name,src,w,h:Math.max(2,h)});setStatus('PNG added to this export only.');}catch{setStatus('The selected PNG could not be opened.');}
 };
 const addAsset=async(path:string,name:string)=>{try{const src=await invoke<string>('read_graphic_asset',{relativePath:path});add({...newExportLayer('image'),name,src});}catch{setStatus('Unable to read asset '+name);}};
 const save=async()=>{const stage=stageRef.current;if(!stage||busy)return;if(source.capture.mapDocument&&!exportMap){setStatus('Export map is not ready.');return;}if(post.id!=='as-is'&&(detailsOverflow||arrangement.headerLimited)){setStatus('Layout does not fit. Shorten the details or adjust the media/detail panel size.');return;}setBusy(true);setStatus('Rendering '+frame.width+' × '+frame.height+' PNG…');try{const blob=await renderExportStage(stage,frame.width,frame.height,exportMap);const path=await saveProgramPng(blob);setStatus('Saved · '+path);}catch(error){setStatus('Export failed · '+String(error));}finally{setBusy(false);}};
 const layoutBlocked=useRef(false);layoutBlocked.current=post.id!=='as-is'&&(detailsOverflow||arrangement.headerLimited);
 const startBatch=async()=>{
  if(busy||batchGuard.current||source.capture.mapDocument&&!exportMap)return;
  const sizes=batchSizes.filter(p=>batchChoices.includes(batchSizeKey(p)));if(!sizes.length)return;
  batchGuard.current=true;batchCancel.current=false;setBatchResults([]);setBatchRunning(true);setBusy(true);
  const camera=exportMap?{center:exportMap.getCenter(),zoom:exportMap.getZoom(),bearing:exportMap.getBearing(),pitch:exportMap.getPitch()}:null;
  try{
   const results=await runBatchExport(sizes,async target=>{
    setStatus('Batch · '+target.name+' · '+target.width+' × '+target.height);
    flushSync(()=>setBatchFrame(target));
    if(exportMap&&camera){exportMap.jumpTo(camera);if(source.capture.mapDocument?.rasters?.some(r=>!r.recipe&&!covers(r.bounds,geographicBounds(exportMap))))fitCapturedWeather(exportMap,source.capture.mapDocument);}
    await settleExportLayout();
    const stage=stageRef.current;if(!stage||stage.offsetWidth!==target.width||stage.offsetHeight!==target.height)throw Error('Output dimensions not ready');
    if(layoutBlocked.current)throw Error('Details or title do not fit at this size');
    return saveProgramPng(await renderExportStage(stage,target.width,target.height,exportMap));
   },()=>batchCancel.current,result=>setBatchResults(old=>[...old,result]));
   setStatus((batchCancel.current?'Batch stopped · ':'Batch complete · ')+results.filter(r=>r.status==='saved').length+' saved · '+results.filter(r=>r.status==='failed').length+' failed');
  }finally{
   try{flushSync(()=>setBatchFrame(null));if(exportMap&&camera)exportMap.jumpTo(camera);}finally{setBusy(false);setBatchRunning(false);batchGuard.current=false;}
  }
 };
 const activeBox=selectedLayer?layerBox(selectedLayer,layers,frame):null;
 const foundKey=source.keys.find(k=>k.id===keyId);
 return <><header><div><h2>Export Studio</h2><small>{source.title} · Independent output composition (live program stays 1920 × 1080)</small></div><button aria-label="Close export studio" disabled={busy} onClick={close}>×</button></header>
 <nav className="export-studio-nav" inert={busy}>{([['format','Output format'],['layout','Post layouts'],['objects','Objects & layout'],['add','Add elements']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
 <div className="export-studio-body" inert={busy} aria-busy={busy}>
  <div className="export-preview-side"><div className="export-preview-heading"><strong>EXPORT PREVIEW</strong><div className="export-preview-controls"><button type="button" aria-pressed={cleanPreview} onClick={()=>setCleanPreview(v=>!v)}>Clean preview</button><button type="button" aria-pressed={safeGuides} onClick={()=>setSafeGuides(v=>!v)}>Safe guides</button><span>{frame.width} × {frame.height}</span></div></div><div ref={fitRef} className="export-preview-fit">
   <div ref={stageRef} className={'export-composition'+(post.id!=='as-is'?' export-composition--post export-composition--'+post.theme:'')} style={{width:frame.width,height:frame.height,left:'50%',top:'50%',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'center'}} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onLostPointerCapture={dragEnd}>
    <div className="export-media-panel" style={mediaRect}>
     {forecast.active&&<ForecastGraphicSnapshotStage snapshot={forecast} frame={mediaFrame}/>}
     {source.capture.mapDocument&&<div className={forecast.active?'export-map-renderer export-map-renderer--graphic':'export-map-renderer'}><ExportMap document={source.capture.mapDocument} frame={mediaFrame} profile={mapProfile} groups={groups} showSurface={showSurface} pressureStyle={exportPressure} alertCallout={showAlert?exportAlert:null} onAlertMove={editAlertBox} onMap={setExportMap} onStatus={setMapStatus} resetKey={resetKey}/></div>}
     {!!source.capture.markup&&<div className="export-screen-overlays" dangerouslySetInnerHTML={{__html:source.capture.markup}}/>}
     {source.capture.hasMap&&(source.capture.attribution||source.capture.temperatureCredit)&&<div className="export-media-credits">
      {source.capture.temperatureCredit&&<span className="export-observed-credit">{source.capture.temperatureCredit}</span>}
      {source.capture.attribution&&<span className="export-attribution">{source.capture.attribution}</span>}
     </div>}
    </div>
    {panelRect&&<PostDetailsPanel layout={post} style={panelRect} onOverflow={setDetailsOverflow}/>}
    {layers.map(layer=><ExportElement key={layer.id} layer={layer} box={layerBox(layer,layers,frame)}/>)}
   </div>
   {!cleanPreview&&outline&&<div className="export-editor-outline" style={outline} aria-hidden="true"/>}
   {safeGuides&&!cleanPreview&&<div className="export-safe-guides" aria-hidden="true" style={{left:'50%',top:'50%',width:frame.width*scale,height:frame.height*scale,transform:'translate(-50%,-50%)'}}><div style={{inset:frame.height/frame.width>1.5?'12% 5%':'5%'}}/></div>}
  </div><small>Drag the map to pan; drag a graphic to reposition it. Selection and safe guides are preview-only.</small></div>
  <div className="export-inspector">
   {tab==='format'&&<><h3>PNG format</h3><div className="export-presets">{OUTPUT_PRESETS.map(p=><button key={p.ratio} aria-pressed={frame.width===p.width&&frame.height===p.height} onClick={()=>change({...settings,width:p.width,height:p.height})}><span className="export-format-symbol" style={{aspectRatio:p.width+'/'+p.height}}/><strong>{p.name}</strong><small>{p.width} × {p.height}</small></button>)}</div>
    <h3>Social post sizes</h3><div className="export-social-sizes">{SOCIAL_SIZES.map(p=><button key={p.name} aria-pressed={frame.width===p.width&&frame.height===p.height} onClick={()=>change({...settings,width:p.width,height:p.height})}>{p.name}<small>{p.width} × {p.height}</small></button>)}</div>
    <section className="export-batch-options"><h3>Batch PNG exports</h3><small>Same captured data and composition; each selected size is independently rendered. Layouts that do not fit are skipped with a reason.</small><div className="export-batch-grid">{batchSizes.map(p=><label key={batchSizeKey(p)}><input type="checkbox" checked={batchChoices.includes(batchSizeKey(p))} onChange={e=>setBatchChoices(old=>e.target.checked?[...old,batchSizeKey(p)]:old.filter(x=>x!==batchSizeKey(p)))}/><span>{p.name}<small>{p.width} × {p.height}</small></span></label>)}</div><button disabled={busy||!batchChoices.length||!!source.capture.mapDocument&&!exportMap} onClick={()=>void startBatch()}>Export selected sizes ({batchChoices.length})</button>{batchResults.length>0&&<div className="batch-results" aria-label="Batch results">{batchResults.map(r=><div key={batchSizeKey(r.size)}><strong>{r.size.name} · {r.status}</strong><small>{r.message}</small></div>)}</div>}</section>
    <div className="studio-geometry"><label>Width (px)<input type="number" aria-label="Export width" min="480" max="3840" key={'w'+frame.width} defaultValue={frame.width} onBlur={e=>change({...settings,width:dimensions(Number(e.target.value),frame.width)})}/></label><label>Height (px)<input type="number" aria-label="Export height" min="480" max="3840" key={'h'+frame.height} defaultValue={frame.height} onBlur={e=>change({...settings,height:dimensions(Number(e.target.value),frame.height)})}/></label></div>
    {source.capture.mapDocument&&<><h3>Map framing</h3><p role="status">{mapStatus}</p><div className="studio-actions"><button disabled={!exportMap} onClick={()=>exportMap&&fitExportMap(exportMap,source.capture.mapDocument!)}>Fit original area</button>{!!source.capture.mapDocument.rasters?.length&&<button disabled={!exportMap} onClick={()=>exportMap&&fitCapturedWeather(exportMap,source.capture.mapDocument!)}>Fit captured weather</button>}<button disabled={!exportMap} onClick={()=>exportMap?.zoomOut({duration:0})} aria-label="Zoom export map out">−</button><button disabled={!exportMap} onClick={()=>exportMap?.zoomIn({duration:0})} aria-label="Zoom export map in">+</button></div><small>Drag or scroll directly on the map to reframe at the selected output dimensions. Weather is refreshed only for the captured run and valid time. If coverage cannot be expanded, fit inside the captured weather area.</small><h3>Map layers</h3>{(['roads','cities','counties','states'] as const).map(group=><label key={group}><input type="checkbox" checked={groups[group]} onChange={e=>setGroups(old=>({...old,[group]:e.target.checked}))}/> {group[0].toUpperCase()+group.slice(1)}</label>)}{source.capture.mapDocument.geographic.length>1&&<label><input type="checkbox" checked={showSurface} onChange={e=>setShowSurface(e.target.checked)}/> Additional current surface objects</label>}{exportAlert&&<><h3>Alert callout</h3><label><input type="checkbox" checked={showAlert} onChange={e=>setShowAlert(e.target.checked)}/> Show captured alert callout</label>{showAlert&&(['x','y','width','scale'] as const).map(key=><label key={key}>{({x:'Alert horizontal position',y:'Alert vertical position',width:'Alert card width',scale:'Alert type scale'})[key]}<input aria-label={'Export alert '+key} type="range" min={key==='width'?23:key==='scale'?.7:0} max={key==='width'?65:key==='scale'?1.35:key==='x'?100-exportAlert.box.width:66} step={key==='scale'?.05:1} value={exportAlert.box[key]} onChange={e=>editAlertBox({...exportAlert.box,[key]:Number(e.target.value)})}/></label>)}<small>Captured NWS alert · independent output layout.</small></>}<h3>Map typography</h3>{(['cities','temperature','roads','shields','counties'] as const).map(key=><label key={key}>{({cities:'City labels',temperature:'Temperatures',roads:'Road widths',shields:'Highway shields',counties:'County lines'})[key]}<input type="range" min=".5" max="3" step=".05" value={mapProfile[key]} aria-label={'Export '+key+' scale'} onChange={e=>setMapProfile(old=>({...old,[key]:Number(e.target.value)}))}/></label>)}</>}
    {hasPressure&&<><h3>Pressure symbols · export only</h3>{(['H','L'] as const).map(kind=>{const field=kind==='H'?'high':'low',label=kind==='H'?'High pressure':'Low pressure';return <label key={kind}>{label}<select aria-label={'Export '+label.toLowerCase()+' symbol'} value={exportPressure[field]} onChange={e=>editPressure({[field]:e.target.value})}>{pressureArtworks(kind).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value="letter">Traditional letter</option>{exportPressure[field].startsWith('asset:')&&!g.assets.some(a=>'asset:'+a.path===exportPressure[field])&&<option value={exportPressure[field]}>Captured custom symbol</option>}{g.assets.map(a=><option key={a.path} value={'asset:'+a.path}>{a.name}</option>)}</select></label>;})}<label>Symbol size · {Math.round(exportPressure.scale*100)}%<input aria-label="Export pressure symbol size" type="range" min=".5" max="1.8" step=".05" value={exportPressure.scale} onChange={e=>editPressure({scale:Number(e.target.value)})}/></label><label>Alignment<select aria-label="Export pressure alignment" value={exportPressure.alignment} onChange={e=>editPressure({alignment:e.target.value==='viewport'?'viewport':'map'})}><option value="map">Lie flat on map / globe</option><option value="viewport">Face viewer</option></select></label><button onClick={()=>setExportPressure(normalizePressureStyle(source.capture.mapDocument?.pressureStyle))}>Restore captured pressure style</button></>}
    {forecast.active&&<small>Forecast objects automatically reflow to the selected dimensions. Edits here are not applied to the live scene.</small>}</>}
   {tab==='layout'&&<>
    <h3>Composition style</h3><div className="export-layout-presets">{POST_LAYOUTS.filter(p=>p.id!=='custom').map(p=><button key={p.id} aria-pressed={post.id===p.id} onClick={()=>chooseLayout(p.id)}><span className={'export-layout-sample export-layout-sample--'+p.id}><i/><b/></span><span>{p.name}<small>{p.description}</small></span></button>)}</div>
    <h3>Reusable layouts</h3><label>Saved layout<select aria-label="Saved export layout" value={savedChoice} onChange={e=>setSavedChoice(e.target.value)}><option value="">Choose a saved layout</option>{savedPosts.map(p=><option key={p.name} value={p.name}>{p.name} · {p.width} × {p.height}</option>)}</select></label><div className="studio-actions"><button disabled={!savedChoice} onClick={applyPreset}>Apply saved layout</button><button disabled={!savedChoice} onClick={deletePreset}>Remove preset</button></div>
    <label>New preset name<input aria-label="Layout preset name" value={presetName} maxLength={70} placeholder="e.g. Facebook briefing" onChange={e=>setPresetName(e.target.value)}/></label><button disabled={!presetName.trim()} onClick={savePreset}>Save / replace layout preset</button><small>Presets store dimensions and arrangement, not weather content.</small>
    {post.id!=='as-is'&&<>
     <h3>Page arrangement</h3><label>Page theme<select aria-label="Post theme" value={post.theme} onChange={e=>setPost(old=>({...old,theme:e.target.value as PostTheme}))}><option value="broadcast">Broadcast blue</option><option value="paper">Light report</option><option value="dark">Dark neutral</option></select></label>
     {post.id!=='custom'&&<label>Media share <input aria-label="Media share" type="range" min="35" max="75" value={post.share} onChange={e=>setPost(old=>({...old,share:Number(e.target.value)}))}/></label>}
     <button aria-pressed={post.id==='custom'} onClick={()=>chooseLayout('custom')}>Custom panel positions</button>
     {post.id==='custom'&&(['media','panel'] as const).map(which=><div key={which}><h3>{which==='media'?'Map / graphic':'Details'} position</h3><div className="studio-geometry">{(['x','y','w','h'] as const).map(k=><label key={k}>{({x:'X',y:'Y',w:'Width',h:'Height'})[k]} (%)<input aria-label={(which==='media'?'Media':'Details')+' '+k} type="number" min="0" max="100" step=".5" value={Math.round(((which==='media'?arrangement.media:arrangement.panel)?.[k]??0)*10)/10} onChange={e=>editPanelBox(which,{[k]:Number(e.target.value)})}/></label>)}</div></div>)}
     {arrangement.headerLimited&&<p className="export-layout-warning" role="alert">The attached title and key take too much of the page. Reduce their height or choose custom panel positions.</p>}
     <h3>Post details</h3><label>Headline<input aria-label="Post headline" value={post.details.headline} placeholder="Enter a headline" onChange={e=>editDetails({headline:e.target.value})}/></label>
     {([['summary','Summary'],['timing','Timing'],['impacts','Expected impacts'],['actions','What to do'],['footer','Footer / source credit']] as const).map(([key,label])=><label key={key}>{label}<textarea aria-label={'Post '+key} rows={key==='summary'?4:2} value={post.details[key]} onChange={e=>editDetails({[key]:e.target.value})}/></label>)}
     <label>Details text scale<input aria-label="Details text scale" type="range" min=".7" max="1.5" step=".05" value={post.scale} onChange={e=>setPost(old=>({...old,scale:Number(e.target.value)}))}/></label>
     {detailsOverflow&&<p className="export-layout-warning" role="alert">Details do not fit. Shorten the text or enlarge the details panel before saving.</p>}
     <small>Only entered details are rendered. The underlying program and data do not change.</small>
    </>}
   </>}
   {tab==='objects'&&<><h3>Composition layers</h3><input aria-label="Find export object" placeholder="Find an object…" value={search} onChange={e=>setSearch(e.target.value)}/><div className="export-object-list">{layers.filter(x=>x.name.toLowerCase().includes(search.toLowerCase())).map(l=><button key={l.id} aria-pressed={selected===l.id} onClick={()=>select(l.id)}>{l.name}<small>{l.kind}</small></button>)}{projected.filter(x=>x.label.toLowerCase().includes(search.toLowerCase())).map(o=><button key={o.id} aria-pressed={selected==='forecast:'+o.id} onClick={()=>select('forecast:'+o.id)}>{o.label}<small>{o.kind}</small></button>)}</div>
    {selectedLayer&&activeBox&&<><h3>{selectedLayer.name}</h3>
     {['text','bar','title','icon'].includes(selectedLayer.kind)&&<><label>Text<textarea aria-label="Export object text" rows={2} value={selectedLayer.text??''} onChange={e=>updateLayer(selectedLayer.id,{text:e.target.value})}/></label>{selectedLayer.kind==='title'&&<><label>Time / timestamp<input value={selectedLayer.time??''} onChange={e=>updateLayer(selectedLayer.id,{time:e.target.value})}/></label><label>Subtitle<input value={selectedLayer.subtitle??''} onChange={e=>updateLayer(selectedLayer.id,{subtitle:e.target.value})}/></label><label>Title style<select value={selectedLayer.appearance?.design??'broadcast'} onChange={e=>updateLayer(selectedLayer.id,{appearance:{design:e.target.value as BarDesign}})}>{BAR_DESIGNS.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></>}</>}
     {(selectedLayer.kind==='legend'||selectedLayer.kind==='title')&&<><h3>{selectedLayer.kind==='title'?'Attached weather key':'Weather key'}</h3>
     {selectedLayer.id==='program-title'&&<><div className="studio-actions"><button onClick={()=>updateLayer(selectedLayer.id,{legend:source.dataLegend,legendAppearance:source.legendAppearance})}>Match captured data</button><button onClick={()=>updateLayer(selectedLayer.id,{legend:source.programLegend,legendAppearance:source.legendAppearance})}>Use program key</button></div>{source.keyNotice&&<small>{source.keyNotice}</small>}</>}
     {selectedLayer.kind==='title'&&selectedLayer.legend&&<div className="studio-actions"><button onClick={detachKey}>Detach key</button><button onClick={()=>updateLayer(selectedLayer.id,{legend:undefined})}>Hide key</button></div>}
     {selectedLayer.kind==='legend'&&layers.some(l=>l.kind==='title')&&<button onClick={attachKey}>Attach to title</button>}
     <label>Weather key<select aria-label="Change export weather key" value={selectedLayer.legend?.key?.id??""} onChange={e=>{const key=source.keys.find(k=>k.id===e.target.value);if(key)updateLayer(selectedLayer.id,{legend:{key},...(selectedLayer.kind==='legend'?{name:key.name}:{})});}}><option value="" disabled>Scene categories / existing legend</option>{source.keys.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label><label>Legend layout<select aria-label="Export legend layout" value={selectedLayer.legendAppearance?.layout??'auto'} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,layout:e.target.value as typeof DEFAULT_LEGEND.layout})})}>{LEGEND_LAYOUTS.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>Legend text size<input type="range" min=".65" max="1.65" step=".05" value={selectedLayer.legendAppearance?.size??1} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,size:Number(e.target.value)})})}/></label><label>Color strip thickness<input type="range" min=".6" max="1.75" step=".05" value={selectedLayer.legendAppearance?.strip??1} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,strip:Number(e.target.value)})})}/></label></>}
     {selectedLayer.kind==='asset'&&selectedLayer.assetTemplate&&!selectedLayer.assetAlert&&<><label>Graphic headline<input aria-label="Export asset headline" value={selectedLayer.assetTemplate.headline} onChange={e=>updateLayer(selectedLayer.id,{assetTemplate:{...selectedLayer.assetTemplate!,headline:e.target.value.slice(0,100)}})}/></label><label>Graphic details<textarea aria-label="Export asset details" value={selectedLayer.assetTemplate.body} onChange={e=>updateLayer(selectedLayer.id,{assetTemplate:{...selectedLayer.assetTemplate!,body:e.target.value.slice(0,500)}})}/></label></>}
     {selectedLayer.kind==='asset'&&selectedLayer.assetAlert&&<small>Verified alert text and expiration are frozen with the captured frame. Resize, move or remove the overlay.</small>}
     {['title','text','bar','icon'].includes(selectedLayer.kind)&&<label>Text scale<input type="range" min=".5" max="2" step=".05" value={selectedLayer.font} onChange={e=>updateLayer(selectedLayer.id,{font:Number(e.target.value)})}/></label>}
     {['text','bar','icon'].includes(selectedLayer.kind)&&<div className="studio-geometry"><label>Text color<input type="color" value={selectedLayer.color??'#ffffff'} onChange={e=>updateLayer(selectedLayer.id,{color:e.target.value})}/></label>{selectedLayer.kind==='bar'&&<label>Bar color<input type="color" value={selectedLayer.background??'#102a46'} onChange={e=>updateLayer(selectedLayer.id,{background:e.target.value})}/></label>}</div>}
     <ObjectPositionTools box={activeBox} caption="Align export object" inset={2} alignments={selectedLayer.kind==='title'||selectedLayer.kind==='legend'?['left','center','right','top']:undefined} change={box=>updateLayer(selectedLayer.id,{...box,autoLegend:false})}/><div className="studio-geometry">{(['x','y','w','h'] as const).filter(k=>!(k==='h'&&(selectedLayer.kind==='title'||selectedLayer.kind==='legend'))).map(k=><label key={k}>{({x:'X',y:'Y',w:'Width',h:'Height'})[k]} (%)<input aria-label={'Export '+k} type="number" min="0" max="100" step=".5" value={Math.round(activeBox[k]*10)/10} onChange={e=>updateLayer(selectedLayer.id,{...activeBox,[k]:Number(e.target.value),autoLegend:false})}/></label>)}</div><div className="studio-actions"><button onClick={()=>move(1)}>Bring forward</button><button onClick={()=>move(-1)}>Send back</button><button onClick={()=>add({...selectedLayer,id:crypto.randomUUID(),name:selectedLayer.name+' copy',x:Math.min(100-selectedLayer.w,selectedLayer.x+3),y:Math.min(100-selectedLayer.h,selectedLayer.y+3),autoLegend:false})}>Duplicate</button><button onClick={remove}>Delete</button></div>
    </>}
    {selectedForecast&&<><h3>{selectedForecast.label}</h3>{['text','textbox','icon'].includes(selectedForecast.kind)&&<><label>Text<textarea aria-label="Export forecast text" rows={2} value={selectedForecast.displayText??selectedForecast.text??''} onChange={e=>updateForecast(selectedForecast.id,{displayText:e.target.value,assignedAssetPath:undefined})}/></label><label>Text size<input type="range" min=".25" max="4" step=".05" value={selectedForecast.fontScale??1} onChange={e=>updateForecast(selectedForecast.id,{fontScale:Number(e.target.value)})}/></label></>}
    <ObjectPositionTools box={relativeBox(selectedForecast,mediaFrame)} change={box=>updateForecast(selectedForecast.id,absoluteBox(box,mediaFrame))}/><div className="studio-geometry">{(['x','y','w','h'] as const).map(k=><label key={k}>{k.toUpperCase()} (px)<input type="number" aria-label={'Export forecast '+k} min={k==='w'||k==='h'?1:0} max={k==='x'||k==='w'?mediaFrame.width:mediaFrame.height} value={Math.round(selectedForecast[k])} onChange={e=>updateForecast(selectedForecast.id,{[k]:Number(e.target.value)})}/></label>)}</div><button onClick={remove}>Delete from export</button></>}
    {!selectedLayer&&!selectedForecast&&<small>Select a layer to edit its text, size or position.</small>}</>}
   {tab==='add'&&<><h3>Add to this export</h3><div className="studio-add-grid"><button onClick={()=>addKind('text')}>Text</button><button onClick={()=>addKind('bar')}>Lower third / bar</button><button onClick={()=>addKind('title')}>Title bar</button></div><h3>Title library</h3>{!!source.titleDesigns?.length&&<><label>Saved title design<select aria-label="Export saved title design" value={savedTitle} onChange={e=>setSavedTitle(e.target.value)}><option value="">Select design</option>{source.titleDesigns.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><button disabled={!savedTitle} onClick={async()=>{const chosen=source.titleDesigns?.find(d=>d.id===savedTitle);if(!chosen)return;const draft={...chosen.layer},logo=draft.advanced?.fields.logo;try{if(logo?.visible&&logo.imagePath)draft.keyLogoSrc=await loadAsset(logo.imagePath);}catch(e){setStatus('Cannot load saved title logo · '+String(e));return;}const existing=layers.find(l=>l.id==='program-title');if(existing){updateLayer(existing.id,{...draft,id:existing.id,name:existing.name,x:existing.x,y:existing.y,w:existing.w,legend:existing.legend});setSelected(existing.id);}else add({...draft,id:crypto.randomUUID(),name:chosen.name});}}>Apply saved title to export</button></>}{!!source.legendDesigns?.length&&<><label>Saved legend design<select aria-label="Export saved legend design" value={savedLegend} onChange={e=>setSavedLegend(e.target.value)}><option value="">Select design</option>{source.legendDesigns.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><button disabled={!savedLegend||!layers.some(l=>l.legend)} onClick={()=>{const chosen=source.legendDesigns?.find(d=>d.id===savedLegend),target=selectedLayer?.legend?selectedLayer:layers.find(l=>l.legend);if(chosen&&target)updateLayer(target.id,{legendAppearance:chosen.appearance});}}>Apply legend design to export</button></>}<label>Headline preset<select aria-label="Export title preset" value={titlePreset} onChange={e=>setTitlePreset(e.target.value)}><option value="">Choose a headline</option>{RBRWX_SCENE_CATALOG.filter(s=>!s.contentKey?.startsWith("graphic.")).map(s=><option key={s.id} value={s.title}>{s.title}</option>)}</select></label><button disabled={!titlePreset} onClick={()=>add({...newExportLayer("title"),text:titlePreset,name:titlePreset})}>Add title preset</button><h3>Weather keys</h3><label>Color table<select aria-label="Export weather key" value={keyId} onChange={e=>setKeyId(e.target.value)}>{source.keys.map(k=><option key={k.id} value={k.id}>{k.name} {k.unit&&'· '+k.unit}</option>)}</select></label><button disabled={!foundKey} onClick={()=>foundKey&&add({...newExportLayer('legend'),name:foundKey.name,legend:{key:foundKey}})}>Add weather key</button><small>Use only the key matching the underlying weather layer. New keys do not change the captured data.</small><h3>Symbols</h3><div className="export-icon-grid">{icons.map(icon=><button key={icon} aria-label={'Add symbol '+icon} onClick={()=>add({...newExportLayer('icon'),text:icon})}>{icon}</button>)}</div><h3>PNG images</h3><label>Upload local PNG<input aria-label="Add PNG image" type="file" accept="image/png" onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label><h3>Installed assets</h3><input aria-label="Search export assets" value={assetSearch} placeholder="Find PNG or SVG…" onChange={e=>setAssetSearch(e.target.value)}/><div className="export-object-list">{g.assets.filter(a=>a.name.toLowerCase().includes(assetSearch.toLowerCase())).map(a=><button key={a.path} onClick={()=>void addAsset(a.path,a.name)}>{a.name}<small>{a.kind.toUpperCase()}</small></button>)}{!g.assets.length&&<small>Use the local PNG upload or add images to the installed asset library.</small>}</div></>}
  </div>
 </div>
 <footer><div className="export-status"><small role="status">{status||source.keyNotice||'Export-only edits never change the on-air program.'}</small></div>{batchRunning&&<button onClick={()=>{batchCancel.current=true;setStatus('Stopping after current file…');}}>Stop batch</button>}<button disabled={busy} onClick={reset}>Reset layout</button><button disabled={busy} onClick={close}>Close</button><button disabled={busy||!!source.capture.mapDocument&&!exportMap||post.id!=='as-is'&&(detailsOverflow||arrangement.headerLimited)} onClick={()=>void save()}>{busy?'Rendering…':'Save PNG'}</button></footer></>;
}

export function ExportStudioButton({map,settings,change,disabled,mapProfile}:{map:WeatherMap|null;settings:OutputSettings;change:(v:OutputSettings)=>void;disabled:boolean;mapProfile:MapPresentation}){
 const [pressureStyle]=usePressureStyle();
 const alert=useAlertCallout();
 const synoptic=useSynoptic(),surface=useSurfaceOverlay(),drawing=useOnAirTools(),assets=useAssets();
 const title=useProgramTitle(),forecast=useForecastGraphics(),[open,setOpen]=useState(false),[source,setSource]=useState<Source|null>(null),[error,setError]=useState(''),ref=useRef<HTMLDialogElement>(null),generation=useRef(0);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 const close=()=>{generation.current++;setOpen(false);setSource(null);};
 const launch=async()=>{
  const stage=document.querySelector<HTMLElement>('.operator-canvas-stage');if(!stage)return;
  const token=++generation.current;setError('');setSource(null);setOpen(true);
  // Freeze scene content before waiting for the map's next completed frame.
  const snapshot=structuredClone(forecast.snapshot),programView=structuredClone(programTitleView(title));
  const dataView=structuredClone(programTitleView({...title,content:{...title.content,keySelection:'auto',additionalKeys:[]}}));
  const combined=synoptic.productId==='surface-satellite'||synoptic.productId==='surface-radar';
  const displayedKey=programView.legend?.key?.id??programView.legend?.series?.[0]?.key?.id;
  const mismatch=combined&&!!displayedKey&&displayedKey!==dataView.legend?.key?.id;
  const view=mismatch?{...programView,legend:dataView.legend}:programView;
  const titleDesigns=structuredClone(title.savedTitles.map(d=>({id:d.id,name:d.name,layer:titleLayers(programTitleView({...title,content:{...d.content,keySelection:'auto',additionalKeys:[]},global:d.content.keyStyle??title.global}))[0]})));
  const legendDesigns=structuredClone(title.savedLegends);
  const keys=[...title.keys,...weatherKeys].filter((k,i,a)=>a.findIndex(x=>x.id===k.id)===i);
  try{const mapVisible=!stage.querySelector(".operator-map-layer--behind-graphic");const document=map&&mapVisible?freezeMapDocument(map,mapProfile,[synoptic.snapshot,...(surface.choice.enabled&&surface.available?[surface.snapshot]:[])],drawing.snapshot,surface.choice.enabled&&surface.available?surface.status:undefined,pressureStyle,alert.card??undefined):undefined;const logo=view.advanced?.fields.logo;const titleLayer=titleLayers(view)[0];if(logo?.visible&&logo.imagePath)titleLayer.keyLogoSrc=await loadAsset(logo.imagePath);const capture=await captureExportSource(stage,map,document,assets.activeList);if(token!==generation.current)return;setSource({capture,titleDesigns,legendDesigns,forecast:snapshot,title:snapshot.active?snapshot.title:view.title,keys:structuredClone(keys),programLegend:programView.legend,dataLegend:dataView.legend,legendAppearance:programView.legendAppearance,keyNotice:mismatch?'The program key did not match the captured combined weather product. Export uses the captured imagery key; you can restore the program selection.':undefined,layers:[...capture.layers,...(!snapshot.active?[titleLayer]:[])]});}catch(e){if(token===generation.current)setError(String(e));}
 };
 return <><button className="output-export-button" type="button" disabled={disabled} onClick={()=>void launch()} title="Edit and export a separate output composition">EXPORT PNG</button>{open&&<dialog className="program-title-dialog export-studio-dialog" ref={ref} aria-label="Export Studio" onCancel={e=>{e.preventDefault();if(!ref.current?.querySelector('[aria-busy=true]'))close();}}><div className="program-title-dialog-inner">{source?<ExportEditor source={source} settings={settings} change={change} close={close}/>:<><header><div><h2>Export Studio</h2><small>Freezing the current program frame</small></div><button onClick={close} aria-label="Close export studio">×</button></header><div className="program-title-dialog-body" role="status">{error||'Preparing independent composition…'}</div><footer><button onClick={close}>Close</button></footer></>}</div></dialog>}</>;
}
