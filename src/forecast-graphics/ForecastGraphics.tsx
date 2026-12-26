import {CANONICAL_FRAME,projectGraphicObjects,unprojectGraphicPatch,type GraphicFrame} from './responsiveLayout';
import {FORECAST_LOCATIONS,validLocation,type ForecastLocation} from './locations';
import {EditableText} from '../broadcast-graphics/EditableText';
import {EditHistory} from '../broadcast-graphics/EditHistory';
import {useSceneRecords,type HistoryAction} from '../broadcast-graphics/sceneDocuments';
import { invoke } from '@tauri-apps/api/core';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { loadForecastGraphicsData } from './forecastData';
import {
  displayText,
  resolveAutoText,
  freshSceneObjects,
  isForecastGraphicContent,
  nextObjectId,
  templateForContent,
  type ForecastGraphicObject,
  type ForecastGraphicRenderObject,
  type ForecastGraphicsData,
  type ForecastGraphicsSnapshot,
  type ForecastGraphicTemplate,
  type GraphicAssetEntry,
} from './model';
import './forecastGraphics.css';
import {ASSET_SCOPE,conditionFor,type AssetSettings} from '../broadcast-graphics/assetAssignments';

interface SceneState {
  template: ForecastGraphicTemplate;
  objects: ForecastGraphicObject[];
}

type StudioTab = "objects" | "add" | "assets" | "data";
interface ForecastGraphicsModel {
  editorTab:StudioTab|null;openEditor:(tab?:StudioTab)=>void;closeEditor:()=>void;
  location:ForecastLocation;setLocation:(location:ForecastLocation)=>void;
  history:(action:HistoryAction)=>void;
  active: boolean;
  sceneId: string | null;
  title: string;
  template: ForecastGraphicTemplate | null;
  data: ForecastGraphicsData | null;
  status: 'loading' | 'ready' | 'stale' | 'unavailable';
  message: string;
  objects: ForecastGraphicObject[];
  selectedId: string | null;
  snapshot: ForecastGraphicsSnapshot;
  assets: GraphicAssetEntry[];
  assetStatus:string;
  select: (id: string | null) => void;
  updateObject: (id: string, patch: Partial<ForecastGraphicObject>) => void;
  deleteObject: (id: string) => void;
  duplicateSelected: () => void;
  bringSelectedFront: () => void;
  sendSelectedBack: () => void;
  addText: (boxed?: boolean) => void;
  addIcon: (value: string) => void;
  addShape: (circle?: boolean) => void;
  addAsset: (asset: GraphicAssetEntry) => void;
  resetScene: () => void;
  showTitle: (refresh?:boolean) => void;
  refreshData: () => void;
  refreshAssets: () => void;
}

const Context = createContext<ForecastGraphicsModel | null>(null);
const STORAGE_KEY = 'rbrwx.forecast-graphics.cp1';
const assetCache = new Map<string, string>();
const assetInFlight=new Map<string,Promise<string>>();
let cacheBytes=0,assetGeneration=0;
function clearAssetCache(){assetCache.clear();assetInFlight.clear();cacheBytes=0;assetGeneration++;}
export function loadAsset(path:string){
 const cached=assetCache.get(path);if(cached){assetCache.delete(path);assetCache.set(path,cached);return Promise.resolve(cached);}
 const pending=assetInFlight.get(path);if(pending)return pending;
 const generation=assetGeneration;
 const request=invoke<string>('read_graphic_asset',{relativePath:path}).then(value=>{
  if(generation===assetGeneration&&value.length<=32*1024*1024){
   while(assetCache.size&&cacheBytes+value.length>32*1024*1024){const oldest=assetCache.keys().next().value!;cacheBytes-=assetCache.get(oldest)!.length;assetCache.delete(oldest);}
   assetCache.set(path,value);cacheBytes+=value.length;
  }
  return value;
 }).finally(()=>{if(assetInFlight.get(path)===request)assetInFlight.delete(path);});
 assetInFlight.set(path,request);return request;
}

function validStoredScenes(value: unknown): Record<string, SceneState> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, SceneState> = {};
  for (const [key, candidate] of Object.entries(value as Record<string, unknown>)) {
    if (!candidate || typeof candidate !== 'object') continue;
    const state = candidate as Partial<SceneState>;
    if (!state.template || !Array.isArray(state.objects)) continue;
    out[key] = { template: state.template, objects: state.objects as ForecastGraphicObject[] };
  }
  return out;
}

function initialStoredScenes(): Record<string, SceneState> {
  try {
    return validStoredScenes(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function ForecastGraphicsProvider({
  sceneId,
  contentKey,
  title,
  children,
}: {
  sceneId: string | null;
  contentKey: string | null | undefined;
  title: string;
  children: ReactNode;
}) {
  const template = templateForContent(contentKey);
  const active = isForecastGraphicContent(contentKey) && template !== null && sceneId !== null;
  const [scenes, setScenes, history] = useSceneRecords<SceneState>('forecast',initialStoredScenes);
  const [locations,setLocations]=useSceneRecords<ForecastLocation>('forecast-locations',()=>({}));
  const location=locations[sceneId??'startup']??FORECAST_LOCATIONS[0];
  const setLocation=(next:ForecastLocation)=>{if(sceneId&&validLocation(next))setLocations(old=>({...old,[sceneId]:next}));};
  const [editorTab,setEditorTab]=useState<StudioTab|null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [data, setData] = useState<ForecastGraphicsData | null>(null);
  const [status, setStatus] = useState<ForecastGraphicsModel['status']>('loading');
  const [message, setMessage] = useState('Loading NWS forecast…');
  const [clockMinute, setClockMinute] = useState(() => Math.floor(Date.now()/60000));
  const [assets, setAssets] = useState<GraphicAssetEntry[]>([]);
  const [assetStatus,setAssetStatus]=useState("Library not loaded");
  const [assetSettings]=useSceneRecords<AssetSettings>(ASSET_SCOPE,()=>({}));
  const iconRules=assetSettings.global?.icons;
  const dataAbort = useRef<AbortController | null>(null);
  const dataRef = useRef<ForecastGraphicsData | null>(null);
  dataRef.current = data;

  useEffect(() => {
    if (!active || !sceneId || !template) return;
    setScenes(current => {
      const existing = current[sceneId];
      if (existing?.template === template) return current;
      return { ...current, [sceneId]: { template, objects: freshSceneObjects(template) } };
    });
  }, [active, sceneId, template]);

  useEffect(() => {
    setSelectedId(null);setEditorTab(null);
  }, [sceneId]);

  const loadData = useCallback(() => {
    dataAbort.current?.abort();
    const abort = new AbortController();
    dataAbort.current = abort;
    const previous = dataRef.current;
    setStatus(previous ? 'stale' : 'loading');
    setMessage(previous ? 'Refreshing NWS forecast…' : 'Loading NWS forecast…');
    void loadForecastGraphicsData(abort.signal,location).then(next => {
      if (abort.signal.aborted) return;
      setData(next);
      setStatus('ready');
      setMessage(`NWS forecast · ${next.locationName}`);
    }).catch(error => {
      if (abort.signal.aborted) return;
      const retained=dataRef.current&&Date.now()-dataRef.current.updatedAt<=24*3600000;
      if(!retained){dataRef.current=null;setData(null);}
      setStatus(retained ? 'stale' : 'unavailable');
      setMessage(`NWS forecast unavailable: ${error instanceof Error ? error.message : String(error)}`);
    });
  }, [location.lat,location.lon,location.name]);

  const needsForecastData = active && template !== 'blank' && template !== 'need-to-know';

  useEffect(() => {
    if (!active || (template !== 'clock-temperature'&&template!=='right-now')) return;
    const tick=()=>setClockMinute(Math.floor(Date.now()/60000));
    tick();
    const timer=window.setInterval(tick,15000);
    return () => window.clearInterval(timer);
  }, [active, template]);

  useEffect(() => {
    if (!needsForecastData) return;
    dataRef.current=null;setData(null);
    loadData();
    const timer = window.setInterval(loadData, 10 * 60 * 1000);
    return () => { window.clearInterval(timer); dataAbort.current?.abort(); };
  }, [loadData, needsForecastData]);

  const fallbackObjects = useMemo(() => template ? freshSceneObjects(template) : [], [template]);
  const objects = active && sceneId ? (scenes[sceneId]?.objects ?? fallbackObjects) : [];

  const mutateActive = useCallback((mutate: (objects: ForecastGraphicObject[]) => ForecastGraphicObject[]) => {
    if (!active || !sceneId || !template) return;
    setScenes(current => {
      const base = current[sceneId]?.template === template ? current[sceneId].objects : freshSceneObjects(template);
      return { ...current, [sceneId]: { template, objects: mutate(base) } };
    });
  }, [active, sceneId, template]);

  const updateObject = useCallback((id: string, patch: Partial<ForecastGraphicObject>) => {
    mutateActive(items => items.map(item => item.id === id ? { ...item, ...patch } : item));
  }, [mutateActive]);

  const deleteObject = useCallback((id: string) => {
    mutateActive(items => items.filter(item => item.id !== id));
    setSelectedId(current => current === id ? null : current);
  }, [mutateActive]);

  const addObject = useCallback((factory: (items: ForecastGraphicObject[]) => ForecastGraphicObject) => {
    mutateActive(items => {
      const item = factory(items);
      queueMicrotask(() => setSelectedId(item.id));
      return [...items, item];
    });
  }, [mutateActive]);

  const addText = useCallback((boxed = false) => addObject(items => ({
    id: nextObjectId(items, boxed ? 'textbox' : 'text'),
    label: boxed ? 'Text box' : 'Text',
    kind: boxed ? 'textbox' : 'text',
    style: boxed ? 'body' : 'subheadline',
    x: 700,
    y: 470,
    w: boxed ? 520 : 420,
    h: boxed ? 150 : 80,
    z: Math.max(10, ...items.map(item => item.z + 1)),
    scale: 1,
    text: boxed ? 'TYPE TEXT HERE' : 'TYPE TEXT',
  })), [addObject]);

  const addIcon = useCallback((value: string) => addObject(items => ({
    id: nextObjectId(items, 'icon'), label: 'Icon', kind: 'icon', style: 'icon', x: 835, y: 410, w: 220, h: 220,
    z: Math.max(10, ...items.map(item => item.z + 1)), scale: 1, text: value,
  })), [addObject]);

  const addShape = useCallback((circle = false) => addObject(items => ({
    id: nextObjectId(items, circle ? 'circle' : 'panel'), label: circle ? 'Circle' : 'Panel', kind: 'shape', style: circle ? 'circle' : 'panel',
    x: circle ? 820 : 660, y: circle ? 390 : 410, w: circle ? 280 : 600, h: circle ? 280 : 240,
    z: Math.max(1, ...items.map(item => item.z + 1)), scale: 1,
  })), [addObject]);

  const addAsset = useCallback((asset: GraphicAssetEntry) => addObject(items => ({
    id: nextObjectId(items, asset.kind), label: asset.name, kind: 'asset', style: 'body', x: 720, y: 330, w: 480, h: 360,
    z: Math.max(10, ...items.map(item => item.z + 1)), scale: 1, assetPath: asset.path, assetKind: asset.kind,
  })), [addObject]);

  const selected = selectedId ? objects.find(item => item.id === selectedId) ?? null : null;

  const duplicateSelected = useCallback(() => {
    if (!selected) return;
    addObject(items => ({ ...selected, id: nextObjectId(items, `${selected.id}-copy`), label: `${selected.label} copy`, x: Math.max(0, Math.min(1920 - selected.w * (selected.scale ?? 1), selected.x + 35)), y: Math.max(0, Math.min(1080 - selected.h * (selected.scale ?? 1), selected.y + 35)), z: Math.max(...items.map(item => item.z), selected.z) + 1 }));
  }, [addObject, selected]);

  const bringSelectedFront = useCallback(() => {
    if (!selected) return;
    updateObject(selected.id, { z: Math.max(0, ...objects.map(item => item.z)) + 1 });
  }, [objects, selected, updateObject]);

  const sendSelectedBack = useCallback(() => {
    if (!selected) return;
    updateObject(selected.id, { z: Math.min(0, ...objects.map(item => item.z)) - 1 });
  }, [objects, selected, updateObject]);

  const showTitle=useCallback((refresh=false)=>{
    if(!template)return;
    mutateActive(items=>{
      const defaults=freshSceneObjects(template).filter(item=>item.id.startsWith('header-'));
      if(!defaults.some(item=>item.id==='header-title'))defaults.push({id:'header-title',label:'Scene title',kind:'text',style:'headline',x:108,y:80,w:900,h:80,z:6,text:title});
      const missing=defaults.filter(item=>!items.some(old=>old.id===item.id));
      return [...items.map(item=>refresh&&item.id==='header-title'?{...item,text:title,textOverride:undefined}:item),...missing];
    });
  },[template,title,mutateActive]);

  const resetScene = useCallback(() => {
    if (!active || !sceneId || !template) return;
    setScenes(current => ({ ...current, [sceneId]: { template, objects: freshSceneObjects(template) } }));
    setSelectedId(null);
  }, [active, sceneId, template]);

  const refreshAssets = useCallback(() => {
    setAssetStatus('Loading local asset library…');clearAssetCache();
    void invoke<GraphicAssetEntry[]>('list_graphic_assets').then(list => {
      setAssets(Array.isArray(list) ? list.filter(item => item && (['png','svg','webp','jpg','jpeg'].includes(item.kind))) : []);
      setAssetStatus(Array.isArray(list)?list.length+' local assets':'Asset library response invalid');
    }).catch(error => {setAssets([]);setAssetStatus('Asset library unavailable: '+String(error));});
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('.export-studio-dialog[open],.asset-studio-dialog[open]') || !active || !selectedId || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      event.preventDefault();
      deleteObject(selectedId);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [active, deleteObject, selectedId]);

  const relevantData=template==='right-now'||template==='clock-temperature'?!!data?.observation:template==='hourly'||template==='planner'?!!data?.hourly.length:!!data?.periods.length;
  const sceneStatus=status==='ready'&&needsForecastData&&!relevantData?'unavailable':status;
  const sceneMessage=sceneStatus==='unavailable'&&status==='ready'?'Required NWS scene data unavailable':message;
  const headerData=data&&(template==='hourly'||template==='planner')&&data.hourlyUpdatedAt?{...data,updatedAt:data.hourlyUpdatedAt}:data;
  const assignedPath=(item:ForecastGraphicObject)=>{if(item.kind!=='icon'||!item.autoKey||item.textOverride!==undefined||sceneStatus!=='ready'||!iconRules)return undefined;const condition=conditionFor(resolveAutoText(item.autoKey.replace(/icon$/,'condition'),data));return condition?iconRules[condition]:undefined;};
  const renderObjects = useMemo<ForecastGraphicRenderObject[]>(() => objects.map(item => ({ ...item, assignedAssetPath:assignedPath(item), displayText: item.textOverride!==undefined?item.textOverride:item.autoKey==='location'&&!data?location.name.toUpperCase():item.autoKey==='updated'?(!needsForecastData?'OPERATOR GRAPHIC':sceneStatus==='unavailable'?'DATA UNAVAILABLE':sceneStatus==='stale'?displayText(item,headerData)+' · STALE':(template==='right-now'||template==='clock-temperature')&&data?.observation?.time?displayText({...item,autoKey:'obs.time'},data):displayText(item,headerData)):displayText(item, data) })), [data, objects,location.name,needsForecastData,clockMinute,sceneStatus,template,headerData,iconRules]);
  const snapshot = useMemo<ForecastGraphicsSnapshot>(() => ({
    active,
    sceneId: active ? sceneId : null,
    template: active ? template : null,
    title,
    objects: active ? renderObjects : [],
  }), [active, renderObjects, sceneId, template, title]);

  const value = useMemo<ForecastGraphicsModel>(() => ({
    location,setLocation,editorTab,openEditor:(tab="objects")=>setEditorTab(tab),closeEditor:()=>setEditorTab(null),
    history:action=>{if(sceneId&&template)history(sceneId,action,{template,objects:freshSceneObjects(template)});},
    active, sceneId, title, template, data, status:sceneStatus, message:sceneMessage, objects, selectedId, snapshot, assets,assetStatus,
    select: setSelectedId,
    updateObject,
    deleteObject,
    duplicateSelected,
    bringSelectedFront,
    sendSelectedBack,
    addText,
    addIcon,
    addShape,
    addAsset,
    resetScene,
    showTitle,
    refreshData: loadData,
    refreshAssets,
  }), [active, addAsset, addIcon, addShape, addText, assets,assetStatus, bringSelectedFront, data, deleteObject, duplicateSelected, loadData, message, objects, sceneId, selectedId, sendSelectedBack, snapshot, status, template, title, updateObject, resetScene, showTitle, refreshAssets, history,location,editorTab,sceneStatus,sceneMessage]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useForecastGraphics(): ForecastGraphicsModel {
  const value = useContext(Context);
  if (!value) throw new Error('useForecastGraphics must be used inside ForecastGraphicsProvider.');
  return value;
}

function useFrame(ref:React.RefObject<HTMLElement|null>,active:boolean,explicit?:GraphicFrame){
 const [frame,setFrame]=useState<GraphicFrame>(CANONICAL_FRAME);
 useLayoutEffect(()=>{const node=ref.current;if(!active||!node||explicit)return;const update=()=>{if(node.clientWidth&&node.clientHeight)setFrame({width:node.clientWidth,height:node.clientHeight});};update();const observer=new ResizeObserver(update);observer.observe(node);return()=>observer.disconnect();},[ref,active,explicit]);
 return explicit??frame;
}

const roleCaps:Record<string,number>={headline:.074,subheadline:.043,day:.055,temperature:.27,condition:.055,metric:.038,body:.048,icon:.27};
function fitTypography(node:HTMLElement,frame:GraphicFrame,items:ForecastGraphicRenderObject[]){
 if(!node.clientWidth||!node.clientHeight)return;
 const fonts=new Map<string,{el:HTMLElement,size:number}[]>();
 for(const item of items){
  const el=node.querySelector<HTMLElement>(`[data-object-id="${CSS.escape(item.id)}"] .forecast-object__text`);
  if(!el||el.isContentEditable)continue;
  el.style.alignContent='start';el.style.lineHeight='1.12';
  let low=1,high=Math.max(2,Math.min(el.clientHeight*.96,(roleCaps[item.style]??.06)*Math.min(frame.width,frame.height)*(item.fontScale??1))),best=1;
  for(let i=0;i<12;i++){const mid=(low+high)/2;el.style.fontSize=mid+'px';if(el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1){best=mid;low=mid;}else high=mid;}
  const group=((/^(hour|day|planner|weekend)-\d+-/.test(item.id)?item.id.replace(/-\d+-/,'-'):item.id.startsWith('today-')||item.id.startsWith('tonight-')?item.id.replace(/^(today|tonight)-/,'period-'):item.id)+':'+(item.fontScale??1));
  const set=fonts.get(group)??[];set.push({el,size:best});fonts.set(group,set);
 }
 for(const entries of fonts.values()){const size=Math.min(...entries.map(e=>e.size));for(const {el} of entries){el.style.fontSize=size+'px';el.style.alignContent='center';}}
}
export function AssetImage({ relativePath, fallback }: { relativePath: string;fallback?:ReactNode }) {
  const [image, setImage] = useState<{path:string;src:string}>(()=>({path:relativePath,src:assetCache.get(relativePath)??''}));
  const src=image.path===relativePath?image.src:'';
  useEffect(() => {
    const cached = assetCache.get(relativePath);
    if (cached) { setImage({path:relativePath,src:cached}); return; }
    let cancelled = false;
    void loadAsset(relativePath).then(value => {
      if (cancelled) return;
      setImage({path:relativePath,src:value});
    }).catch(() => { if (!cancelled) setImage({path:relativePath,src:''}); });
    return () => { cancelled = true; };
  }, [relativePath]);
  return src ? <img src={src} alt="" draggable={false} onError={()=>setImage({path:relativePath,src:''})}/> : fallback??<span className="forecast-asset-missing">ASSET</span>;
}

function ObjectBody({ item, value, editing, beginEdit, commit, cancelEdit }: {
  item: ForecastGraphicObject | ForecastGraphicRenderObject;
  value: string;
  editing: boolean;
  beginEdit?: () => void;
  commit?: (value: string) => void;
  cancelEdit?: () => void;
}) {
  if ('assignedAssetPath' in item && item.assignedAssetPath && !editing) return <AssetImage key={item.assignedAssetPath} relativePath={item.assignedAssetPath} fallback={<div className="forecast-object__text">{value}</div>}/>;
  if (item.kind === 'asset' && item.assetPath) return <AssetImage relativePath={item.assetPath} />;
  if (item.kind === 'shape') return null;

  return <div style={{width:'100%',height:'100%'}}><EditableText as="div" label={item.label} className="forecast-object__text" value={value} multiline={item.kind==='textbox'} edit={commit} onEditingChange={active=>{if(active)beginEdit?.();else cancelEdit?.();}} /></div>;

}

function EditableObject({ item, original, frame }: { item: ForecastGraphicRenderObject; original:ForecastGraphicObject; frame:GraphicFrame }) {
  const graphics = useForecastGraphics();
  const selected = graphics.selectedId === item.id;
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  const gesture = useRef<{ pointerId: number; mode: 'move' | 'scale'; startX: number; startY: number; start: ForecastGraphicObject; original:ForecastGraphicObject } | null>(null);
  const value = item.displayText??item.text??"";

  const beginGesture = (event: PointerEvent<HTMLDivElement>, mode: 'move' | 'scale') => {
    if (event.button !== 0 || editing) return;
    event.preventDefault();
    event.stopPropagation();
    graphics.select(item.id);
    gesture.current = { pointerId: event.pointerId, mode, startX: event.clientX, startY: event.clientY, start: { ...item },original:{...original} };

  };

  const moveGesture = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId || Math.hypot(event.clientX-g.startX,event.clientY-g.startY)<3) return;
    if(!event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    const stage=event.currentTarget.closest('.forecast-graphic-stage') as HTMLElement|null;
    const visualScale=stage?stage.getBoundingClientRect().width/stage.clientWidth:1;
    const dx = (event.clientX - g.startX) / visualScale;
    const dy = (event.clientY - g.startY) / visualScale;
    if (g.mode === 'move') {
      graphics.updateObject(item.id,unprojectGraphicPatch(g.original,g.start,{x:Math.max(0,Math.min(frame.width-g.start.w*(g.start.scale??1),g.start.x+dx)),y:Math.max(0,Math.min(frame.height-g.start.h*(g.start.scale??1),g.start.y+dy))},frame));
      return;
    }
    const startScale = g.start.scale ?? 1;
    const delta = Math.max(dx / Math.max(40, g.start.w), dy / Math.max(40, g.start.h));
    const maxScale = Math.max(.18, Math.min(4, (frame.width - g.start.x) / Math.max(24, g.start.w), (frame.height - g.start.y) / Math.max(24, g.start.h)));
    const nextScale = Math.max(.18, Math.min(maxScale, startScale * (1 + delta)));
    graphics.updateObject(item.id, { scale: nextScale });
  };

  const endGesture = (event: PointerEvent<HTMLDivElement>) => {
    if (!gesture.current || gesture.current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return <div
    className={`forecast-object forecast-object--${item.kind} forecast-style--${item.style}${selected ? ' forecast-object--selected' : ''}`}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation();graphics.select(item.id);graphics.openEditor("objects");}}
    data-object-id={item.id}
    style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.z, transform: `scale(${item.scale ?? 1})` }}
    onPointerDown={event => beginGesture(event, 'move')}
    onPointerMove={moveGesture}
    onPointerUp={endGesture}
    onPointerCancel={endGesture}
  >
    <ObjectBody
      item={item}
      value={value}
      editing={editing}
      beginEdit={() => { cancelled.current = false; graphics.select(item.id); setEditing(true); }}
      cancelEdit={() => { cancelled.current = true; setEditing(false); }}
      commit={next => {
        if (!cancelled.current) graphics.updateObject(item.id, item.autoKey ? { textOverride: next } : { text: next });
        cancelled.current = false;
        setEditing(false);
      }}
    />
    {selected && !editing && <div
      className="forecast-resize-handle"
      title="Drag to scale"
      onPointerDown={event => beginGesture(event, 'scale')}
      onPointerMove={moveGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
    />}
  </div>;
}

function StaticObject({ item }: { item: ForecastGraphicRenderObject }) {
  return <div
    className={`forecast-object forecast-object--${item.kind} forecast-style--${item.style} forecast-object--static`} data-object-id={item.id}
    style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.z, transform: `scale(${item.scale ?? 1})` }}
  ><ObjectBody item={item} value={item.displayText ?? item.text ?? ''} editing={false} /></div>;
}

const BUILTIN_ICONS = ['☀', '☾', '☁', '☂', '⚡', '❄', '≋', '★', '▲', '●'];

function AssetLibrary(){
 const g=useForecastGraphics(),[search,setSearch]=useState(''),[tab,setTab]=useState<'all'|'png'|'svg'>('all');
 useEffect(()=>{g.refreshAssets();},[g.refreshAssets]);
 const assets=g.assets.filter(a=>(tab==='all'||a.kind===tab)&&a.name.toLowerCase().includes(search.toLowerCase()));
 return <><div className="studio-actions"><button aria-pressed={tab==='all'} onClick={()=>setTab('all')}>All images</button><button aria-pressed={tab==='png'} onClick={()=>setTab('png')}>PNG</button><button aria-pressed={tab==='svg'} onClick={()=>setTab('svg')}>SVG</button><input aria-label="Search assets" placeholder="Search assets…" value={search} onChange={e=>setSearch(e.target.value)}/><button onClick={g.refreshAssets}>Refresh assets</button></div><div className="studio-assets">{assets.map(a=><button key={a.path} onClick={()=>{g.addAsset(a);g.openEditor('objects');}} title={a.name}><span><AssetImage relativePath={a.path}/></span>{a.name}</button>)}{!assets.length&&<p>No matching {tab.toUpperCase()} assets in asset-library/{tab}.</p>}</div></>;
}
function StudioPreview({snapshot,frame}:{snapshot:ForecastGraphicsSnapshot;frame:GraphicFrame}){
 const ref=useRef<HTMLDivElement>(null),[size,setSize]=useState({width:1,height:1});
 useLayoutEffect(()=>{const n=ref.current;if(!n)return;const update=()=>setSize({width:n.clientWidth,height:n.clientHeight});update();const observer=new ResizeObserver(update);observer.observe(n);return()=>observer.disconnect();},[]);
 const scale=Math.min(size.width/frame.width,size.height/frame.height);
 return <div ref={ref} className="studio-live-preview" aria-label="Live graphic preview"><div style={{position:'absolute',width:frame.width,height:frame.height,left:(size.width-frame.width*scale)/2,top:(size.height-frame.height*scale)/2,transform:`scale(${scale})`,transformOrigin:'top left'}}><ForecastGraphicSnapshotStage snapshot={snapshot} frame={frame}/></div></div>;
}
export function ForecastStudioButton({frame=CANONICAL_FRAME}:{frame?:GraphicFrame}){
 const g=useForecastGraphics(),ref=useRef<HTMLDialogElement>(null),[search,setSearch]=useState('');
 useLayoutEffect(()=>{const d=ref.current;if(g.active&&g.editorTab&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[g.active,!!g.editorTab]);
 if(!g.active||!g.template)return null;
 const selected=g.objects.find(o=>o.id===g.selectedId),item=selected?projectGraphicObjects([selected],g.template,frame)[0]:null;
 const value=g.snapshot.objects.find(o=>o.id===selected?.id)?.displayText??'';
 const patch=(p:Partial<ForecastGraphicObject>)=>{if(selected&&item)g.updateObject(selected.id,unprojectGraphicPatch(selected,item,p,frame));};
 const go=(action:()=>void)=>{action();g.openEditor('objects');};
 return <><button className="program-title-launch" aria-haspopup="dialog" onClick={()=>g.openEditor()}>GRAPHIC STUDIO</button>
 {g.editorTab&&<dialog ref={ref} className="program-title-dialog studio-dialog" aria-label="Graphic studio" onCancel={e=>{e.preventDefault();g.closeEditor();}} onClick={e=>{if(e.target===e.currentTarget)g.closeEditor();}}>
 <div className="program-title-dialog-inner"><header><div><h2>Graphic studio</h2><small>{g.title} · {frame.width} × {frame.height}</small></div><button aria-label="Close graphic studio" onClick={g.closeEditor}>×</button></header>
 <nav>{([['objects','Objects & text'],['add','Add elements'],['assets','Asset library'],['data','Location & data']] as const).map(([id,label])=><button key={id} aria-pressed={g.editorTab===id} onClick={()=>g.openEditor(id)}>{label}</button>)}</nav>
 <div className="program-title-dialog-body">
 {g.editorTab==='objects'&&<div className="studio-object-layout"><div className="studio-object-list"><input aria-label="Find graphic object" placeholder="Find an object…" value={search} onChange={e=>setSearch(e.target.value)}/>{g.objects.filter(o=>o.label.toLowerCase().includes(search.toLowerCase())).map(o=><button key={o.id} aria-pressed={o.id===g.selectedId} onClick={()=>g.select(o.id)}>{o.label}<small>{o.kind}</small></button>)}{!g.objects.length&&<p>Blank canvas — add an element to begin.</p>}</div>
 <div className="studio-fields"><StudioPreview snapshot={g.snapshot} frame={frame}/>{item&&selected?<><h3>{item.label}</h3>{(item.kind==='text'||item.kind==='textbox'||item.kind==='icon')&&<><label>Text<textarea aria-label="Graphic object text" rows={3} value={value} onChange={e=>patch(selected.autoKey?{textOverride:e.target.value}:{text:e.target.value})}/></label>{selected.autoKey&&<button onClick={()=>patch({textOverride:undefined})}>Restore automatic text</button>}<label>Text scale<input type="range" min=".25" max="4" step=".05" value={item.fontScale??1} onChange={e=>patch({fontScale:Number(e.target.value)})}/></label></>}
 <div className="studio-geometry">{(['x','y','w','h'] as const).map(k=><label key={k}>{({x:'X position',y:'Y position',w:'Width',h:'Height'})[k]}<input type="number" aria-label={'Graphic '+k} min={k==='w'||k==='h'?1:0} max={k==='x'||k==='w'?frame.width:frame.height} value={Math.round(item[k])} onChange={e=>patch({[k]:Number(e.target.value)})}/></label>)}</div>
 <div className="studio-actions"><button onClick={g.bringSelectedFront}>Bring forward</button><button onClick={g.sendSelectedBack}>Send back</button><button onClick={g.duplicateSelected}>Duplicate</button><button onClick={()=>g.deleteObject(selected.id)}>Delete</button></div></>:<p>Select an object in the list or right-click it in the preview to edit.</p>}<EditHistory act={g.history}/></div></div>}
 {g.editorTab==='add'&&<><div className="studio-add-grid"><button onClick={()=>go(()=>g.addText())}>Text</button><button onClick={()=>go(()=>g.addText(true))}>Text box</button><button onClick={()=>go(()=>g.addShape())}>Panel</button><button onClick={()=>go(()=>g.addShape(true))}>Circle</button><button onClick={()=>go(()=>g.showTitle())}>Scene header</button><button onClick={()=>g.openEditor('assets')}>PNG / SVG library</button></div><h3>Symbols</h3><div className="studio-icon-grid">{BUILTIN_ICONS.map(icon=><button key={icon} onClick={()=>go(()=>g.addIcon(icon))}>{icon}</button>)}</div></>}
 {g.editorTab==='assets'&&<AssetLibrary/>}
 {g.editorTab==='data'&&<div className="studio-fields"><p role="status">{g.message}</p><ForecastLocationControls expanded/><div className="studio-actions"><button onClick={g.refreshData}>Refresh weather data</button><button onClick={()=>{if(window.confirm('Reset all edits for this graphic scene?'))g.resetScene();}}>Reset this scene</button></div></div>}
 </div><footer><small>Changes apply live. Controls never appear in PNG or program output.</small><button onClick={g.closeEditor}>Done</button></footer></div></dialog>}</>;
}
export function ForecastGraphicEditorStage({frame:explicit}:{frame?:GraphicFrame}={}){
 const g=useForecastGraphics(),ref=useRef<HTMLElement>(null),frame=useFrame(ref,g.active,explicit);
 const items=useMemo(()=>g.template?projectGraphicObjects(g.snapshot.objects,g.template,frame):[],[g.snapshot,frame.width,frame.height]);
 useLayoutEffect(()=>{const node=ref.current;if(!node)return;const fit=()=>fitTypography(node,frame,items);fit();const observer=new ResizeObserver(fit);observer.observe(node);return()=>observer.disconnect();},[items,frame.width,frame.height]);
 if(!g.active)return null;
 return <section ref={ref} className="forecast-graphic-stage forecast-graphic-stage--editor" aria-label={g.title+' graphic editor'}><div className="forecast-graphic-design" onPointerDown={e=>{if(e.target===e.currentTarget)g.select(null);}}><div className="forecast-graphic-background"/>{items.slice().sort((a,b)=>a.z-b.z).map(item=><EditableObject key={g.sceneId+':'+item.id} item={item} original={g.objects.find(o=>o.id===item.id)!} frame={frame}/>)}</div></section>;
}
export function ForecastGraphicSnapshotStage({snapshot,frame:explicit}:{snapshot:ForecastGraphicsSnapshot;frame?:GraphicFrame}){
 const ref=useRef<HTMLElement>(null),frame=useFrame(ref,snapshot.active,explicit),items=useMemo(()=>snapshot.template?projectGraphicObjects(snapshot.objects,snapshot.template,frame):[],[snapshot,frame.width,frame.height]);
 useLayoutEffect(()=>{const node=ref.current;if(!node)return;const fit=()=>fitTypography(node,frame,items);fit();const observer=new ResizeObserver(fit);observer.observe(node);return()=>observer.disconnect();},[items,frame.width,frame.height]);
 if(!snapshot.active)return null;
 return <section ref={ref} className="forecast-graphic-stage forecast-graphic-stage--snapshot" aria-label={snapshot.title}><div className="forecast-graphic-design"><div className="forecast-graphic-background"/>{items.slice().sort((a,b)=>a.z-b.z).map(item=><StaticObject key={item.id} item={item}/>)}</div></section>;
}
export function ForecastGraphicProperties() {
  const graphics = useForecastGraphics();
  if (!graphics.active) return null;
  const selected = graphics.selectedId ? graphics.objects.find(item => item.id === graphics.selectedId) ?? null : null;
  return <section className="forecast-properties">
    <div className="panel-heading"><span>GRAPHIC SCENE</span><small>{graphics.message}</small></div>
    <p>Double-click text to type. Drag any selected item to move it. Drag its corner handle to scale it. Press Delete to remove it.</p>
    {selected ? <>
      <div className="forecast-selected-object"><span>SELECTED</span><b>{selected.label}</b></div>
      <div className="forecast-object-actions">
        <button type="button" onClick={graphics.bringSelectedFront}>FRONT</button>
        <button type="button" onClick={graphics.sendSelectedBack}>BACK</button>
        <button type="button" onClick={graphics.duplicateSelected}>DUPLICATE</button>
        <button type="button" onClick={() => graphics.deleteObject(selected.id)}>DELETE</button>
      </div>
    </> : <div className="forecast-selected-object"><span>SELECTED</span><b>NONE</b></div>}
  </section>;
}

export function ForecastGraphicTools() {
  const graphics = useForecastGraphics();
  if (!graphics.active) return null;
  return <section className="forecast-tools">
    <div className="panel-heading"><span>GRAPHIC TOOLS</span><small>simple scene controls</small></div>
    <button type="button" onClick={graphics.refreshData}>REFRESH FORECAST</button>
    <button type="button" onClick={graphics.refreshAssets}>REFRESH ASSET LIBRARY</button>
    <button type="button" onClick={graphics.resetScene}>RESET THIS SCENE</button>
  </section>;
}

export function ForecastGraphicObjectList() {
  const graphics = useForecastGraphics();
  if (!graphics.active) return null;
  return <>
    <div className="operator-object-list__row"><span>Scene</span><b>{graphics.title}</b></div>
    {graphics.objects.slice().sort((a, b) => b.z - a.z).map(item => <button
      key={item.id}
      type="button"
      className={`forecast-object-list__row${graphics.selectedId === item.id ? ' forecast-object-list__row--selected' : ''}`}
      onClick={() => graphics.select(item.id)}
      title={item.label}
    ><span>{item.kind.toUpperCase()}</span><b>{item.label}</b></button>)}
    {!graphics.objects.length && <div className="operator-object-list__row"><span>Canvas</span><b>BLANK</b></div>}
  </>;
}

export function ForecastLocationControls({expanded=false}:{expanded?:boolean}={}){
 const g=useForecastGraphics();const [custom,setCustom]=useState(g.location);
 useEffect(()=>setCustom(g.location),[g.location]);
 if(!g.active)return null;
 return <details open={expanded||undefined}><summary>Forecast location: {g.location.name}</summary><label>Community<select aria-label="Forecast community" value={FORECAST_LOCATIONS.findIndex(p=>p.lat===g.location.lat&&p.lon===g.location.lon)} onChange={e=>{const p=FORECAST_LOCATIONS[Number(e.target.value)];if(p)g.setLocation(p);}}><option value="-1">Custom coordinates</option>{FORECAST_LOCATIONS.map((p,i)=><option key={p.name} value={i}>{p.name}</option>)}</select></label><label>Name<input maxLength={80} value={custom.name} onChange={e=>setCustom({...custom,name:e.target.value})}/></label><label>Latitude<input type="number" min="-90" max="90" step=".0001" value={custom.lat} onChange={e=>setCustom({...custom,lat:Number(e.target.value)})}/></label><label>Longitude<input type="number" min="-180" max="180" step=".0001" value={custom.lon} onChange={e=>setCustom({...custom,lon:Number(e.target.value)})}/></label><button disabled={!validLocation(custom)} onClick={()=>g.setLocation(custom)}>Apply location</button></details>;
}
