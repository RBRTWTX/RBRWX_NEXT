import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {invoke} from '@tauri-apps/api/core';
import type {Map as WeatherMap} from 'maplibre-gl';
import {ExportMap,freezeMapDocument,fitExportMap,exportGroupDefaults} from './ExportMap';
import {useSynoptic} from '../synoptic/Scene';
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
import './exportStudio.css';

const icons=['☀','☾','☁','☂','⚡','❄','≋','★','▲','●'];
const dimensions=(n:number,fallback:number)=>Number.isFinite(n)?Math.min(3840,Math.max(480,Math.round(n))):fallback;
type Source={capture:CapturedExport;forecast:ForecastGraphicsSnapshot;layers:ExportLayer[];title:string;keys:WeatherKey[]};
function ExportElement({layer,box,selected}:{layer:ExportLayer;box:ExportBox;selected:boolean}){
 const app=barPresentation(layer.appearance);
 const style={left:box.x+'%',top:box.y+'%',width:box.w+'%',height:layer.kind==='title'||layer.kind==='legend'?'auto':box.h+'%','--box-font-scale':layer.font,'--export-font-scale':layer.font,color:layer.color,background:layer.background} as CSSProperties;
 return <div className={'export-element export-element--'+layer.kind} data-export-id={layer.id} data-export-selected={selected?'true':undefined} style={style}>
  {layer.kind==='title'?<BroadcastTitle title={layer.text??''} time={layer.time} subtitle={layer.subtitle} design={app.design} style={app.style}/>:layer.kind==='legend'&&layer.legend?<BroadcastLegend content={layer.legend} appearance={normalizeLegend(layer.legendAppearance)} standalone/>:layer.kind==='image'?<img src={layer.src} alt={layer.name} draggable={false}/>:layer.kind==='markup'?<div className="export-markup" dangerouslySetInnerHTML={{__html:layer.html??''}}/>:<div className="export-element-text">{layer.text}</div>}
 </div>;
}
function ExportEditor({source,settings,change,close}:{source:Source;settings:OutputSettings;change:(v:OutputSettings)=>void;close:()=>void}){
 const g=useForecastGraphics(),frame={width:settings.width,height:settings.height};
 const [layers,setLayers]=useState<ExportLayer[]>(()=>structuredClone(source.layers));
 const [forecast,setForecast]=useState<ForecastGraphicsSnapshot>(()=>structuredClone(source.forecast));
 const [selected,setSelected]=useState<string|null>(source.layers[0]?.id??null);
 const [exportMap,setExportMap]=useState<WeatherMap|null>(null),[mapStatus,setMapStatus]=useState('Loading export geography…'),[resetKey,setResetKey]=useState(0);
 const [mapProfile,setMapProfile]=useState(()=>normalizeMapPresentation(source.capture.mapDocument?.profile)),[groups,setGroups]=useState<Record<string,boolean>>(()=>exportGroupDefaults(source.capture.mapDocument)),[showSurface,setShowSurface]=useState(true);
 const [size,setSize]=useState({width:1,height:1}),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[tab,setTab]=useState<'format'|'objects'|'add'>('format');
 const [keyId,setKeyId]=useState(source.keys[0]?.id??''),[assetSearch,setAssetSearch]=useState(''),[search,setSearch]=useState(''),[titlePreset,setTitlePreset]=useState('');
 const fitRef=useRef<HTMLDivElement>(null),stageRef=useRef<HTMLDivElement>(null);
 const gesture=useRef<{id:string;x:number;y:number;box:ExportBox;forecast?:ForecastGraphicRenderObject}|null>(null);
 const projected=useMemo(()=>forecast.template?projectGraphicObjects(forecast.objects,forecast.template,frame):[],[forecast,frame.width,frame.height]);
 const selectedLayer=layers.find(l=>l.id===selected),selectedForecast=projected.find(o=>selected==='forecast:'+o.id);
 const scale=Math.min(size.width/frame.width,size.height/frame.height);
 const updateLayer=(id:string,patch:Partial<ExportLayer>)=>setLayers(cur=>cur.map(l=>l.id===id?clampExportBox({...l,...patch}):l));
 const updateForecast=(id:string,patch:Partial<ForecastGraphicRenderObject>)=>setForecast(cur=>({...cur,objects:cur.objects.map(o=>{if(o.id!==id)return o;const visual=projected.find(p=>p.id===id);return visual?{...o,...unprojectGraphicPatch(o,visual,patch,frame)}:o;})}));
 const add=(item:ExportLayer)=>{setLayers(old=>[...old,item]);setSelected(item.id);setTab('objects');};
 const addKind=(kind:ExportLayer['kind'])=>add(newExportLayer(kind));
 const select=(id:string)=>{setSelected(id);setTab('objects');};
 const reset=()=>{setLayers(structuredClone(source.layers));setForecast(structuredClone(source.forecast));setResetKey(n=>n+1);setMapProfile(normalizeMapPresentation(source.capture.mapDocument?.profile));setGroups(exportGroupDefaults(source.capture.mapDocument));setShowSurface(true);setSelected(source.layers[0]?.id??null);setStatus('Export composition restored.');};
 const remove=()=>{if(selectedLayer)setLayers(old=>old.filter(x=>x.id!==selectedLayer.id));else if(selectedForecast)setForecast(old=>({...old,objects:old.objects.filter(o=>o.id!==selectedForecast.id)}));setSelected(null);};
 const move=(dir:1|-1)=>{if(!selectedLayer)return;setLayers(old=>{const i=old.findIndex(x=>x.id===selectedLayer.id),j=i+dir;if(j<0||j>=old.length)return old;const next=old.slice();[next[i],next[j]]=[next[j],next[i]];return next;});};
 useLayoutEffect(()=>{const n=fitRef.current;if(!n)return;const update=()=>setSize({width:Math.max(1,n.clientWidth-16),height:Math.max(1,n.clientHeight-16)});update();const observer=new ResizeObserver(update);observer.observe(n);return()=>observer.disconnect();},[]);
 useLayoutEffect(()=>{const n=stageRef.current;if(!n)return;for(const el of n.querySelectorAll<HTMLElement>('[data-object-id]')){if('forecast:'+el.dataset.objectId===selected)el.dataset.exportSelected='true';else el.removeAttribute('data-export-selected');}},[selected,projected]);
 useEffect(()=>{g.refreshAssets();},[]);
 const dragStart=(e:PointerEvent<HTMLDivElement>)=>{
  if(e.button!==0||busy)return;const target=e.target as HTMLElement;
  const el=target.closest<HTMLElement>('[data-export-id]'),obj=target.closest<HTMLElement>('[data-object-id]');
  if(el){const l=layers.find(l=>l.id===el.dataset.exportId);if(!l)return;select(l.id);gesture.current={id:l.id,x:e.clientX,y:e.clientY,box:layerBox(l,layers,frame)};}
  else if(obj){const o=projected.find(o=>o.id===obj.dataset.objectId);if(!o)return;select('forecast:'+o.id);gesture.current={id:'forecast:'+o.id,x:e.clientX,y:e.clientY,box:{x:o.x/frame.width*100,y:o.y/frame.height*100,w:o.w/frame.width*100,h:o.h/frame.height*100},forecast:o};}
  else return;
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
 };
 const dragMove=(e:PointerEvent<HTMLDivElement>)=>{
  const d=gesture.current,r=stageRef.current?.getBoundingClientRect();if(!d||!r||Math.hypot(e.clientX-d.x,e.clientY-d.y)<3)return;
  const box=clampExportBox({...d.box,x:d.box.x+(e.clientX-d.x)/r.width*100,y:d.box.y+(e.clientY-d.y)/r.height*100});
  if(d.forecast)updateForecast(d.forecast.id,{x:box.x/100*frame.width,y:box.y/100*frame.height});else updateLayer(d.id,{x:box.x,y:box.y,autoLegend:false});
 };
 const dragEnd=()=>{gesture.current=null;};
 const upload=async(file:File|undefined)=>{
  if(!file)return;
  if(file.type!=='image/png'||file.size>20*1024*1024){setStatus('Choose a PNG image smaller than 20 MB.');return;}
  try{const src=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(r.error);r.readAsDataURL(file);});const image=new Image();image.src=src;await image.decode();const w=22,h=Math.min(65,w*frame.width/frame.height*image.naturalHeight/image.naturalWidth*100/100);add({...newExportLayer('image'),name:file.name,src,w,h:Math.max(2,h)});setStatus('PNG added to this export only.');}catch{setStatus('The selected PNG could not be opened.');}
 };
 const addAsset=async(path:string,name:string)=>{try{const src=await invoke<string>('read_graphic_asset',{relativePath:path});add({...newExportLayer('image'),name,src});}catch{setStatus('Unable to read asset '+name);}};
 const save=async()=>{const stage=stageRef.current;if(!stage||busy)return;setBusy(true);setStatus('Rendering '+frame.width+' × '+frame.height+' PNG…');try{const blob=await renderExportStage(stage,frame.width,frame.height,exportMap);const path=await saveProgramPng(blob);setStatus('Saved · '+path);}catch(error){setStatus('Export failed · '+String(error));}finally{setBusy(false);}};
 const activeBox=selectedLayer?layerBox(selectedLayer,layers,frame):null;
 const foundKey=source.keys.find(k=>k.id===keyId);
 return <><header><div><h2>Export Studio</h2><small>{source.title} · Independent output composition (live program stays 1920 × 1080)</small></div><button aria-label="Close export studio" disabled={busy} onClick={close}>×</button></header>
 <nav className="export-studio-nav">{([['format','Output format'],['objects','Objects & layout'],['add','Add elements']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
 <div className="export-studio-body">
  <div className="export-preview-side"><div className="export-preview-heading"><strong>EXPORT PREVIEW</strong><span>{frame.width} × {frame.height}</span></div><div ref={fitRef} className="export-preview-fit">
   <div ref={stageRef} className="export-composition" style={{width:frame.width,height:frame.height,left:'50%',top:'50%',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'center'}} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onLostPointerCapture={dragEnd}>
    {forecast.active&&<ForecastGraphicSnapshotStage snapshot={forecast} frame={frame}/>}
    {source.capture.mapDocument&&<div className={forecast.active?'export-map-renderer export-map-renderer--graphic':'export-map-renderer'}><ExportMap document={source.capture.mapDocument} frame={frame} profile={mapProfile} groups={groups} showSurface={showSurface} onMap={setExportMap} onStatus={setMapStatus} resetKey={resetKey}/></div>}
    {!!source.capture.markup&&<div className="export-screen-overlays" dangerouslySetInnerHTML={{__html:source.capture.markup}}/>}
    {layers.map(layer=><ExportElement key={layer.id} layer={layer} box={layerBox(layer,layers,frame)} selected={layer.id===selected}/>)}
    {source.capture.hasMap&&source.capture.attribution&&<div className="export-attribution">{source.capture.attribution}</div>}
   </div>
  </div><small>Drag the map to pan; drag an object to reposition it. Exact object geometry is in Objects &amp; layout.</small></div>
  <div className="export-inspector">
   {tab==='format'&&<><h3>PNG format</h3><div className="export-presets">{OUTPUT_PRESETS.map(p=><button key={p.ratio} aria-pressed={frame.width===p.width&&frame.height===p.height} onClick={()=>change({...settings,width:p.width,height:p.height})}><span className="export-format-symbol" style={{aspectRatio:p.width+'/'+p.height}}/><strong>{p.name}</strong><small>{p.width} × {p.height}</small></button>)}</div>
    <div className="studio-geometry"><label>Width (px)<input type="number" aria-label="Export width" min="480" max="3840" key={'w'+frame.width} defaultValue={frame.width} onBlur={e=>change({...settings,width:dimensions(Number(e.target.value),frame.width)})}/></label><label>Height (px)<input type="number" aria-label="Export height" min="480" max="3840" key={'h'+frame.height} defaultValue={frame.height} onBlur={e=>change({...settings,height:dimensions(Number(e.target.value),frame.height)})}/></label></div>
    {source.capture.mapDocument&&<><h3>Map framing</h3><p role="status">{mapStatus}</p><div className="studio-actions"><button disabled={!exportMap} onClick={()=>exportMap&&fitExportMap(exportMap,source.capture.mapDocument!)}>Fit original area</button><button disabled={!exportMap} onClick={()=>exportMap?.zoomOut({duration:0})} aria-label="Zoom export map out">−</button><button disabled={!exportMap} onClick={()=>exportMap?.zoomIn({duration:0})} aria-label="Zoom export map in">+</button></div><small>Drag or scroll directly on the map to reframe at the selected output dimensions. Geography loads independently; weather imagery retains its captured coverage and valid time.</small><h3>Map layers</h3>{(['roads','cities','counties','states'] as const).map(group=><label key={group}><input type="checkbox" checked={groups[group]} onChange={e=>setGroups(old=>({...old,[group]:e.target.checked}))}/> {group[0].toUpperCase()+group.slice(1)}</label>)}{source.capture.mapDocument.geographic.length>1&&<label><input type="checkbox" checked={showSurface} onChange={e=>setShowSurface(e.target.checked)}/> Additional current surface objects</label>}<h3>Map typography</h3>{(['cities','temperature','roads','shields','counties'] as const).map(key=><label key={key}>{({cities:'City labels',temperature:'Temperatures',roads:'Road widths',shields:'Highway shields',counties:'County lines'})[key]}<input type="range" min=".5" max="3" step=".05" value={mapProfile[key]} aria-label={'Export '+key+' scale'} onChange={e=>setMapProfile(old=>({...old,[key]:Number(e.target.value)}))}/></label>)}</>}
    {forecast.active&&<small>Forecast objects automatically reflow to the selected dimensions. Edits here are not applied to the live scene.</small>}</>}
   {tab==='objects'&&<><h3>Composition layers</h3><input aria-label="Find export object" placeholder="Find an object…" value={search} onChange={e=>setSearch(e.target.value)}/><div className="export-object-list">{layers.filter(x=>x.name.toLowerCase().includes(search.toLowerCase())).map(l=><button key={l.id} aria-pressed={selected===l.id} onClick={()=>select(l.id)}>{l.name}<small>{l.kind}</small></button>)}{projected.filter(x=>x.label.toLowerCase().includes(search.toLowerCase())).map(o=><button key={o.id} aria-pressed={selected==='forecast:'+o.id} onClick={()=>select('forecast:'+o.id)}>{o.label}<small>{o.kind}</small></button>)}</div>
    {selectedLayer&&activeBox&&<><h3>{selectedLayer.name}</h3>
     {['text','bar','title','icon'].includes(selectedLayer.kind)&&<><label>Text<textarea aria-label="Export object text" rows={2} value={selectedLayer.text??''} onChange={e=>updateLayer(selectedLayer.id,{text:e.target.value})}/></label>{selectedLayer.kind==='title'&&<><label>Time / timestamp<input value={selectedLayer.time??''} onChange={e=>updateLayer(selectedLayer.id,{time:e.target.value})}/></label><label>Subtitle<input value={selectedLayer.subtitle??''} onChange={e=>updateLayer(selectedLayer.id,{subtitle:e.target.value})}/></label><label>Title style<select value={selectedLayer.appearance?.design??'broadcast'} onChange={e=>updateLayer(selectedLayer.id,{appearance:{design:e.target.value as BarDesign}})}>{BAR_DESIGNS.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></>}</>}
     {selectedLayer.kind==='legend'&&<><label>Weather key<select aria-label="Change export weather key" value={selectedLayer.legend?.key?.id??""} onChange={e=>{const key=source.keys.find(k=>k.id===e.target.value);if(key)updateLayer(selectedLayer.id,{legend:{key},name:key.name});}}><option value="" disabled>Scene categories / existing legend</option>{source.keys.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label><label>Legend layout<select aria-label="Export legend layout" value={selectedLayer.legendAppearance?.layout??'auto'} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,layout:e.target.value as typeof DEFAULT_LEGEND.layout})})}>{LEGEND_LAYOUTS.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>Legend text size<input type="range" min=".65" max="1.65" step=".05" value={selectedLayer.legendAppearance?.size??1} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,size:Number(e.target.value)})})}/></label><label>Color strip thickness<input type="range" min=".6" max="1.75" step=".05" value={selectedLayer.legendAppearance?.strip??1} onChange={e=>updateLayer(selectedLayer.id,{legendAppearance:normalizeLegend({...selectedLayer.legendAppearance,strip:Number(e.target.value)})})}/></label></>}
     {['title','text','bar','icon'].includes(selectedLayer.kind)&&<label>Text scale<input type="range" min=".5" max="2" step=".05" value={selectedLayer.font} onChange={e=>updateLayer(selectedLayer.id,{font:Number(e.target.value)})}/></label>}
     {['text','bar','icon'].includes(selectedLayer.kind)&&<div className="studio-geometry"><label>Text color<input type="color" value={selectedLayer.color??'#ffffff'} onChange={e=>updateLayer(selectedLayer.id,{color:e.target.value})}/></label>{selectedLayer.kind==='bar'&&<label>Bar color<input type="color" value={selectedLayer.background??'#102a46'} onChange={e=>updateLayer(selectedLayer.id,{background:e.target.value})}/></label>}</div>}
     <div className="studio-geometry">{(['x','y','w','h'] as const).filter(k=>!(k==='h'&&(selectedLayer.kind==='title'||selectedLayer.kind==='legend'))).map(k=><label key={k}>{({x:'X',y:'Y',w:'Width',h:'Height'})[k]} (%)<input aria-label={'Export '+k} type="number" min="0" max="100" step=".5" value={Math.round(activeBox[k]*10)/10} onChange={e=>updateLayer(selectedLayer.id,{...activeBox,[k]:Number(e.target.value),autoLegend:false})}/></label>)}</div><div className="studio-actions"><button onClick={()=>move(1)}>Bring forward</button><button onClick={()=>move(-1)}>Send back</button><button onClick={()=>add({...selectedLayer,id:crypto.randomUUID(),name:selectedLayer.name+' copy',x:Math.min(100-selectedLayer.w,selectedLayer.x+3),y:Math.min(100-selectedLayer.h,selectedLayer.y+3),autoLegend:false})}>Duplicate</button><button onClick={remove}>Delete</button></div>
    </>}
    {selectedForecast&&<><h3>{selectedForecast.label}</h3>{['text','textbox','icon'].includes(selectedForecast.kind)&&<><label>Text<textarea aria-label="Export forecast text" rows={2} value={selectedForecast.displayText??selectedForecast.text??''} onChange={e=>updateForecast(selectedForecast.id,{displayText:e.target.value})}/></label><label>Text size<input type="range" min=".25" max="4" step=".05" value={selectedForecast.fontScale??1} onChange={e=>updateForecast(selectedForecast.id,{fontScale:Number(e.target.value)})}/></label></>}
    <div className="studio-geometry">{(['x','y','w','h'] as const).map(k=><label key={k}>{k.toUpperCase()} (px)<input type="number" aria-label={'Export forecast '+k} min={k==='w'||k==='h'?1:0} max={k==='x'||k==='w'?frame.width:frame.height} value={Math.round(selectedForecast[k])} onChange={e=>updateForecast(selectedForecast.id,{[k]:Number(e.target.value)})}/></label>)}</div><button onClick={remove}>Delete from export</button></>}
    {!selectedLayer&&!selectedForecast&&<small>Select a layer to edit its text, size or position.</small>}</>}
   {tab==='add'&&<><h3>Add to this export</h3><div className="studio-add-grid"><button onClick={()=>addKind('text')}>Text</button><button onClick={()=>addKind('bar')}>Lower third / bar</button><button onClick={()=>addKind('title')}>Title bar</button></div><h3>Title library</h3><label>Headline preset<select aria-label="Export title preset" value={titlePreset} onChange={e=>setTitlePreset(e.target.value)}><option value="">Choose a headline</option>{RBRWX_SCENE_CATALOG.filter(s=>!s.contentKey?.startsWith("graphic.")).map(s=><option key={s.id} value={s.title}>{s.title}</option>)}</select></label><button disabled={!titlePreset} onClick={()=>add({...newExportLayer("title"),text:titlePreset,name:titlePreset})}>Add title preset</button><h3>Weather keys</h3><label>Color table<select aria-label="Export weather key" value={keyId} onChange={e=>setKeyId(e.target.value)}>{source.keys.map(k=><option key={k.id} value={k.id}>{k.name} {k.unit&&'· '+k.unit}</option>)}</select></label><button disabled={!foundKey} onClick={()=>foundKey&&add({...newExportLayer('legend'),name:foundKey.name,legend:{key:foundKey}})}>Add weather key</button><small>Use only the key matching the underlying weather layer. New keys do not change the captured data.</small><h3>Symbols</h3><div className="export-icon-grid">{icons.map(icon=><button key={icon} aria-label={'Add symbol '+icon} onClick={()=>add({...newExportLayer('icon'),text:icon})}>{icon}</button>)}</div><h3>PNG images</h3><label>Upload local PNG<input aria-label="Add PNG image" type="file" accept="image/png" onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label><h3>Installed assets</h3><input aria-label="Search export assets" value={assetSearch} placeholder="Find PNG or SVG…" onChange={e=>setAssetSearch(e.target.value)}/><div className="export-object-list">{g.assets.filter(a=>a.name.toLowerCase().includes(assetSearch.toLowerCase())).map(a=><button key={a.path} onClick={()=>void addAsset(a.path,a.name)}>{a.name}<small>{a.kind.toUpperCase()}</small></button>)}{!g.assets.length&&<small>Use the local PNG upload or add images to the installed asset library.</small>}</div></>}
  </div>
 </div>
 <footer><div className="export-status"><small role="status">{status||'Export-only edits never change the on-air program.'}</small></div><button disabled={busy} onClick={reset}>Reset layout</button><button disabled={busy} onClick={close}>Close</button><button disabled={busy||!!source.capture.mapDocument&&!exportMap} onClick={()=>void save()}>{busy?'Rendering…':'Save PNG'}</button></footer></>;
}

export function ExportStudioButton({map,settings,change,disabled,mapProfile}:{map:WeatherMap|null;settings:OutputSettings;change:(v:OutputSettings)=>void;disabled:boolean;mapProfile:MapPresentation}){
 const synoptic=useSynoptic(),surface=useSurfaceOverlay(),drawing=useOnAirTools();
 const title=useProgramTitle(),forecast=useForecastGraphics(),[open,setOpen]=useState(false),[source,setSource]=useState<Source|null>(null),[error,setError]=useState(''),ref=useRef<HTMLDialogElement>(null),generation=useRef(0);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 const close=()=>{generation.current++;setOpen(false);setSource(null);};
 const launch=async()=>{
  const stage=document.querySelector<HTMLElement>('.operator-canvas-stage');if(!stage)return;
  const token=++generation.current;setError('');setSource(null);setOpen(true);
  // Freeze scene content before waiting for the map's next completed frame.
  const snapshot=structuredClone(forecast.snapshot),view=structuredClone(programTitleView(title));
  const keys=[...title.keys,...weatherKeys].filter((k,i,a)=>a.findIndex(x=>x.id===k.id)===i);
  try{const mapVisible=!stage.querySelector(".operator-map-layer--behind-graphic");const document=map&&mapVisible?freezeMapDocument(map,mapProfile,[synoptic.snapshot,...(surface.choice.enabled&&surface.available?[surface.snapshot]:[])],drawing.snapshot,surface.choice.enabled&&surface.available?surface.status:undefined):undefined;const capture=await captureExportSource(stage,map,document);if(token!==generation.current)return;setSource({capture,forecast:snapshot,title:snapshot.active?snapshot.title:view.title,keys:structuredClone(keys),layers:[...capture.layers,...(!snapshot.active?titleLayers(view):[])]});}catch(e){if(token===generation.current)setError(String(e));}
 };
 return <><button className="output-export-button" type="button" disabled={disabled} onClick={()=>void launch()} title="Edit and export a separate output composition">EXPORT PNG</button>{open&&<dialog className="program-title-dialog export-studio-dialog" ref={ref} aria-label="Export Studio" onCancel={e=>{e.preventDefault();close();}}><div className="program-title-dialog-inner">{source?<ExportEditor source={source} settings={settings} change={change} close={close}/>:<><header><div><h2>Export Studio</h2><small>Freezing the current program frame</small></div><button onClick={close} aria-label="Close export studio">×</button></header><div className="program-title-dialog-body" role="status">{error||'Preparing independent composition…'}</div><footer><button onClick={close}>Close</button></footer></>}</div></dialog>}</>;
}
