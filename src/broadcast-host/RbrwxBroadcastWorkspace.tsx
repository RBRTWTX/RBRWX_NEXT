import {ModelManagerButton} from './ModelManager';
import {RadarWorkbenchButton} from './RadarWorkbench';
import {PlacefileHost,PlacefileManagerButton,PlacefileCredit} from './PlacefileHost';
import {DockDivider,WorkspaceSettingsButton,useOperatorLayout} from './WorkspaceSettings';
import {recordOperatorIssue} from './operatorDiagnostics';
import {useScenePersistenceStatus,retryScenePersistence} from '../broadcast-graphics/sceneDocuments';
import {AlertCalloutHost,LiveAlertCallout,AlertToolbar} from './AlertCallout';
import {ActiveLayers,CameraViews} from './WorkstationViews';
import {PresentationSwitcher} from './ProgramTitle';
import {OutputDialog,OutputPreview,useOutputSettings,PROGRAM_FRAME} from './OutputSettings';
import {SurfaceOverlayHost,SurfaceOverlayLayer,SurfaceOverlayButton} from './SurfaceOverlay';
import {AssetStudioHost,AssetStudioButton,AssetBroadcastLayer} from './AssetStudio';
import {ExportStudioButton} from './ExportStudio';
import {MapStyleLibraryButton,useMapStyleLibrary} from './MapStyleLibrary';
import {GraphicPackageLibraryButton} from './GraphicPackageLibrary';
import {ProgramTitleHost,ProgramTitleButton,ProgramTitleOverlay} from './ProgramTitle';
import {useTemperatureOverlay} from '../current-weather/TemperatureOverlay';
import {PRODUCTS} from '../synoptic/model';
import {RadarOverlayProvider,useRadarOverlay,useGraphicRadarMap} from './RadarOverlay';
import{IconButton}from'./OnAirIcons';
import{SessionControls}from'./SessionControls';
import{useMenuPosition}from'./menuPosition';
import{ProgramMirror,useProgramMirror,type MirrorFrame}from'./ProgramMirror';
import {OnAirMenu,useOnAirCommands,BroadcastToolButtons,HiddenPlayback,usePlaybackState,useLayerPresets,PlaybackButtons,type PlaybackState} from './OnAirMenu';
import {OnAirProvider,LiveOnAirDrawing,useOnAirTools} from '../synoptic/OnAirTools';
import {EwxControls,LiveEwxScroll,useEwxAlerts} from '../current-weather/EwxAlerts';
import { SynopticHost, SynopticOverlay, SynopticControls, SynopticPlayback, useSynoptic } from '../synoptic/Scene';
import {setNativeHazardFetch} from '../synoptic/hazards';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { BroadcastMap, type MapHealth } from '../map/BroadcastMap';
import type { BroadcastBasemapMode, BroadcastLayerGroup } from '../map/broadcastMapContract';
import {
  BroadcastProvider,
  RundownDock,
  SceneLibrary,
  useBroadcast,
  type BroadcastTakeCommand,
  type BroadcastTransitionKind,
} from '../broadcast';
import { RBRWX_INITIAL_RUNDOWN_SCENE_IDS, RBRWX_SCENE_CATALOG } from './sceneCatalog';
import './broadcastHost.css';
import './workstationChrome.css';
import { GraphicsHost, GraphicsOverlay, GraphicsControls } from './GraphicsHost';
import {
  CurrentWeatherHost,
  CurrentProductSelector,
  WeatherControls,
  WeatherPlayback,
  WeatherStatus,
  WeatherMapConnection,
} from './CurrentWeatherHost';
import { useCurrentWeather } from '../current-weather/CurrentWeather';
import {
  ForecastGraphicsHost,
  ForecastGraphicEditorStage,
  ForecastStudioButton,
  ForecastGraphicProperties,
  ForecastGraphicTools,
  useForecastGraphics,
} from './ForecastGraphicsHost';
import { QpfHost, QpfMapConnection, QpfControls, QpfStatus, useQpf } from './QpfHost';

/** Only mounted in operator chrome, never in the captured program. */
function SceneStorageNotice(){
 const status=useScenePersistenceStatus();
 if(status==='saved')return null;
 return <div className="scene-storage-notice" role="status"><strong>{status==='limited'?'Editor history shortened':'Editor changes not saved'}</strong><small>{status==='limited'?'Current designs and saved restore points are retained. Older undo history may not survive restart.':'Local storage is unavailable or full. Keep the app open until saving succeeds.'}</small><button type="button" onClick={retryScenePersistence}>Retry saving</button></div>;
}

const initialVisibility: Record<BroadcastLayerGroup, boolean> = {
  roads: true,
  cities: true,
  counties: true,
  states: true,
};

type CameraState = { zoom: number; lng: number; lat: number };
type ContextTab = 'properties' | 'palettes' | 'tools';
type ContentTab = 'scenes' | 'data' | 'lineup' | 'layers' | 'cameras';
type OperatorAction = string;

interface CanvasStateEnvelope {
  revision: number;
  state: CapturePresentationState | null;
}

interface CapturePresentationState {
  schema: 1;
  mirror?: MirrorFrame;
  hiddenMenuAvailable: boolean;
  ewx?: { enabled: boolean };
  radar?: {enabled:boolean;sweeps:boolean};
  overlays?:Record<string,boolean>;
  playback?:PlaybackState; presets?:Record<string,string>;
}

const healthLabel: Record<MapHealth, string> = {
  starting: 'STARTING',
  ready: 'MAP READY',
  degraded: 'MAP DEGRADED',
  failed: 'MAP FAILED',
};

function contentKeyToBasemapMode(contentKey: string): BroadcastBasemapMode | null {
  if (contentKey === 'map.broadcast') return 'broadcast';
  if (contentKey === 'map.satellite') return 'satellite';
  if (contentKey.startsWith('current.') || contentKey.startsWith('qpf.') || contentKey.startsWith('synoptic.')) return 'broadcast';
  return null;
}

function timeLabel(value: number | null): string {
  return value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'STATIC';
}

function CanvasTimeline() {
  const base=useCurrentWeather(),radar=useRadarOverlay();
  const { product, snapshot, controller } = radar.enabled?{...radar,product:'radar' as const}:base;
  const forecast = useForecastGraphics();
  const qpf = useQpf();
  const synoptic = useSynoptic();
  const times = synoptic.active&&!radar.enabled ? synoptic.snapshot.frames.map(f=>f.time) : (forecast.active || qpf.active)&&!radar.enabled ? [] : snapshot.times;
  const selected = synoptic.active&&!radar.enabled ? synoptic.snapshot.payload?.time ?? null : (forecast.active || qpf.active)&&!radar.enabled ? null : snapshot.selectedTime;
  const animated = synoptic.active&&!radar.enabled ? times.length > 1 : (radar.enabled || (!forecast.active && !qpf.active)) && (product === 'radar' || product === 'satellite');
  const markers = times.length > 24
    ? times.filter((_, index) => index === 0 || index === times.length - 1 || index % Math.ceil(times.length / 22) === 0)
    : times;
  const start = times[0] ?? null;
  const end = times[times.length - 1] ?? null;
  const span = start !== null && end !== null ? Math.max(1, end - start) : 1;

  return <section className="operator-timeline" aria-label="Canvas timeline">
    <div className="operator-timeline__readout">
      <b>{forecast.active&&!radar.enabled ? 'GRAPHIC' : qpf.active&&!radar.enabled ? 'QPF' : animated ? 'FRAME' : 'LIVE'}</b>
      <span>{(forecast.active || qpf.active)&&!radar.enabled ? 'STATIC' : timeLabel(selected ?? snapshot.time)}</span>
    </div>
    <div className="operator-timeline__track" aria-label={animated ? 'Weather frame timeline' : 'Static scene timeline'}>
      <div className="operator-timeline__rail" />
      {animated && markers.map(time => {
        const left = start === null ? 50 : (time - start) / span * 100;
        const active = time === selected;
        return <button
          key={time}
          type="button"
          className={`operator-timeline__marker ${active ? 'operator-timeline__marker--active' : ''}`}
          style={{ left: `${left}%` }}
          title={new Date(time).toLocaleString()}
          onClick={() => void (synoptic.active&&!radar.enabled ? synoptic.controller.loadFrame(times.indexOf(time)) : controller.seek(time))}
        />;
      })}
      {!animated && <span className="operator-timeline__static-marker" />}
    </div>
    <div className="operator-timeline__range">
      <span>{forecast.active&&!radar.enabled ? forecast.title.toUpperCase() : qpf.active&&!radar.enabled ? qpf.title.toUpperCase() : timeLabel(start)}</span>
      <span>{forecast.active&&!radar.enabled ? 'NON-MAP SCENE' : qpf.active&&!radar.enabled ? 'WPC FORECAST' : timeLabel(end)}</span>
    </div>
  </section>;
}

function OperatorToolsPopup({onPopout}:{onPopout:()=>void}){
 const [open,setOpen]=useState(false),ref=useRef<HTMLDialogElement>(null),forecast=useForecastGraphics();
 useEffect(()=>{const d=ref.current;if(open&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[open]);
 useEffect(()=>{setOpen(false);},[forecast.active]);
 return <><button className="program-title-launch" aria-haspopup="dialog" onClick={()=>setOpen(true)}>ON-AIR TOOLS</button>{open&&<dialog ref={ref} className="program-title-dialog operator-tools-dialog" aria-label="On-air tools" onCancel={e=>{e.preventDefault();setOpen(false);}} onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}}><div className="program-title-dialog-inner"><header><div><h2>On-air tools</h2><small>Weather layers, map drawing and playback</small></div><button aria-label="Close on-air tools" onClick={()=>setOpen(false)}>×</button></header><div className="program-title-dialog-body operator-tools-body"><OnAirMenu onDrawStart={()=>setOpen(false)}/><HiddenPlayback/><button onClick={()=>{setOpen(false);onPopout();}}>Pop out program canvas</button></div><footer><small>Operator controls only</small><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}</>;
}

function OperatorTransport({ onPopout, output }: { onPopout: () => void; output: React.ReactNode }) {
  const broadcast = useBroadcast();
  const radar=useRadarOverlay();
  const forecast = useForecastGraphics();
  const qpf = useQpf();
  const synoptic = useSynoptic();
  const playing = broadcast.state.transport === 'playing';
  return <section className="operator-transport" aria-label="Operator transport">
    <div className="operator-transport__show">
      <span className="operator-transport__group-label">SHOW</span>
      <button type="button" onClick={broadcast.previous} title="Previous scene">|◀</button>
      <button className="operator-transport__primary" type="button" onClick={playing ? broadcast.pause : broadcast.play} disabled={!playing && !broadcast.canPlay}>{playing ? 'Ⅱ' : '▶'}</button>
      <button type="button" onClick={broadcast.next} title="Next scene">▶|</button>
      <button className="operator-transport__take" type="button" onClick={broadcast.takePreview} disabled={!broadcast.state.previewItemId}>TAKE</button>
    </div>
    <div className="operator-transport__weather">
      {radar.enabled ? <WeatherPlayback /> : synoptic.active ? <SynopticPlayback /> : forecast.active ? <span className="operator-transport__graphic-label">GRAPHIC SCENE · STATIC</span> : qpf.active ? <span className="operator-transport__graphic-label">WPC QPF · STATIC</span> : <WeatherPlayback />}
    </div>
    <div className="operator-output-actions">{output}<button className="operator-popout" type="button" onClick={onPopout}>POP OUT</button></div>
  </section>;
}

function ContentBrowser({ tab, setTab, dataStatus, mapStatus, temperatureStatus }: { tab: ContentTab; setTab: (tab: ContentTab) => void; dataStatus:string; mapStatus:string; temperatureStatus:string }) {
  const broadcast = useBroadcast();
  return <section className="content-browser" aria-label="Content browser">
    <div className="content-browser__toolbar">
      {([['scenes', 'SCENES'], ['layers','ON AIR'], ['cameras','VIEWS'], ['data', 'DATA'], ['lineup', 'LIVE LINEUP']] as const).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
      )}
      <button type="button" className="content-browser__feed" title={dataStatus} onClick={()=>setTab('data')}>{dataStatus}</button>
    </div>
    <div className="content-browser__body">
      {tab === 'layers' && <ActiveLayers/>}
      {tab === 'cameras' && <CameraViews/>}
      {tab === 'scenes' && <SceneLibrary />}
      {tab === 'data' && <div className="content-browser__data">
        <div className="content-browser__section-title">PROGRAM DATA · {broadcast.programScene?.title??'—'}</div>
        <dl className="program-data-readout"><dt>Data source</dt><dd>{broadcast.programScene?.subtitle??'—'}</dd><dt>Scene status</dt><dd role="status">{dataStatus}</dd><dt>Reference map</dt><dd>{mapStatus}</dd><dt>Observed temperatures</dt><dd>{temperatureStatus}</dd></dl>
        <CurrentProductSelector />
      </div>}
      {tab === 'lineup' && <div className="content-browser__lineup-grid">
        {broadcast.state.rundown.map((item, index) => {
          const scene = broadcast.scenes.find(candidate => candidate.id === item.sceneId);
          if (!scene) return null;
          const active = item.id === broadcast.state.programItemId;
          return <button
            key={item.id}
            type="button"
            className={active ? 'content-browser__lineup-item content-browser__lineup-item--program' : 'content-browser__lineup-item'}
            onClick={() => broadcast.selectPreview(item.id)}
            onDoubleClick={broadcast.takePreview}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <strong>{scene.title}</strong>
            <small>{active ? 'PROGRAM' : `${Math.round(item.holdMs / 1000)}s HOLD`}</small>
          </button>;
        })}
      </div>}
    </div>
  </section>;
}

function ContextDock({
  tab,
  setTab,
  basemapMode,
  setBasemapMode,
  visibility,
  toggle,
  diagnosticsOpen,
  setDiagnosticsOpen,
  health,
  healthMessage,
  hiddenMenuAvailable,
  setHiddenMenuAvailable,
  temperatureEnabled, temperatureAvailable, temperatureStatus, toggleTemperature,mapStyles,
}: {
  mapStyles:ReturnType<typeof useMapStyleLibrary>;
  temperatureEnabled:boolean; temperatureAvailable:boolean; temperatureStatus:string; toggleTemperature:()=>void;
  tab: ContextTab;
  setTab: (tab: ContextTab) => void;
  basemapMode: BroadcastBasemapMode;
  setBasemapMode: (mode: BroadcastBasemapMode) => void;
  visibility: Record<BroadcastLayerGroup, boolean>;
  toggle: (group: BroadcastLayerGroup) => void;
  diagnosticsOpen: boolean;
  setDiagnosticsOpen: (value: boolean) => void;
  health: MapHealth;
  healthMessage: string;
  hiddenMenuAvailable: boolean;
  setHiddenMenuAvailable: (value: boolean) => void;
}) {
  const broadcast = useBroadcast();
  const forecast = useForecastGraphics();
  const qpf = useQpf();
  const synoptic = useSynoptic();

  const [opened,setOpened]=useState(false),ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current;if(opened&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[opened]);
  useEffect(()=>{setOpened(false);},[broadcast.programScene?.id]);
  const tabs=forecast.active?[['properties','Scene settings'],['tools','System tools']] as const:[['palettes','Weather & palettes'],['properties','Scene settings'],['tools','Map & system tools']] as const;
  return <aside className="control-panel operator-context-dock">
    <div className="operator-launch-list"><div className="panel-heading"><span>CONTROL CENTER</span></div>
      <GraphicPackageLibraryButton/>
      {!forecast.active&&<MapStyleLibraryButton model={mapStyles}/>}
      {forecast.active&&<button onClick={()=>forecast.openEditor('objects')}>Graphic studio <span>›</span></button>}
      {forecast.active&&<button onClick={()=>forecast.openEditor('add')}>Add elements <span>›</span></button>}
      <AssetStudioButton/>
      <PlacefileManagerButton/>
      <RadarWorkbenchButton/>
      <ModelManagerButton/>
      {!forecast.active&&<div className="workstation-quick-panel"><PresentationSwitcher/><AlertToolbar/></div>}
      {forecast.active&&<button onClick={()=>forecast.openEditor('data')}>Location & data <span>›</span></button>}
      {tabs.map(([id,label])=><button key={id} onClick={()=>{setTab(id);setOpened(true);}}>{label}<span>›</span></button>)}
      <SceneStorageNotice/><small role="status">{forecast.active?forecast.message:healthMessage}</small>
    </div>
    {opened&&<dialog ref={ref} className="program-title-dialog operator-control-dialog" aria-label="Control center" onCancel={e=>{e.preventDefault();setOpened(false);}} onClick={e=>{if(e.target===e.currentTarget)setOpened(false);}}>
    <div className="program-title-dialog-inner"><header><div><h2>Control center</h2><small>{broadcast.programScene?.title}</small></div><button aria-label="Close control center" onClick={()=>setOpened(false)}>×</button></header>
    <nav>{tabs.map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    <div className="operator-context-body">
      {tab === 'properties' && <>
        {forecast.active ? <ForecastGraphicProperties /> : <>
          {synoptic.active ? <SynopticControls /> : qpf.active ? <QpfControls /> : <WeatherControls />}
          {temperatureAvailable&&<div className="operator-temperature-controls"><label><input type="checkbox" checked={temperatureEnabled} onChange={toggleTemperature}/> Observed temperatures (°F)</label><small role="status">{temperatureStatus}</small></div>}
          <div className="panel-divider" />
          <div className="panel-heading"><span>BASEMAP</span><small>scene presentation</small></div>
          {(['broadcast', 'satellite'] as BroadcastBasemapMode[]).map(mode => <button
            key={mode}
            className={`layer-toggle ${basemapMode === mode ? 'layer-toggle--on' : ''}`}
            type="button"
            aria-pressed={basemapMode === mode}
            onClick={() => setBasemapMode(mode)}
          ><span className="layer-toggle__lamp" /><span>{mode === 'satellite' ? 'SATELLITE' : 'MAP'}</span><b>{basemapMode === mode ? 'ON' : 'OFF'}</b></button>)}
        </>}
        <div className="panel-divider" />
        <div className="panel-heading"><span>SCENE TRANSITION</span><small>existing broadcast control</small></div>
        <label className="operator-property-field">Transition
          <select value={broadcast.state.transition.kind} onChange={event => broadcast.setTransitionKind(event.target.value as BroadcastTransitionKind)}>
            <option value="cut">CUT</option>
            <option value="dissolve">DISSOLVE</option>
            <option value="fade">FADE</option>
          </select>
        </label>
        <label className="operator-property-field">Duration (ms)
          <input
            type="number"
            min="0"
            max="3000"
            step="50"
            disabled={broadcast.state.transition.kind === 'cut'}
            value={broadcast.state.transition.durationMs}
            onChange={event => broadcast.setTransitionDuration(Number(event.target.value))}
          />
        </label>
        <button
          className={`layer-toggle ${broadcast.state.loop ? 'layer-toggle--on' : ''}`}
          type="button"
          aria-pressed={broadcast.state.loop}
          onClick={() => broadcast.setLoop(!broadcast.state.loop)}
        ><span className="layer-toggle__lamp" /><span>SHOW LOOP</span><b>{broadcast.state.loop ? 'ON' : 'OFF'}</b></button>
      </>}

      {tab === 'palettes' && <>{synoptic.active ? <SynopticControls /> : <GraphicsControls />}<EwxControls /></>}

      {tab === 'tools' && <><SessionControls />
        {forecast.active ? <ForecastGraphicTools /> : <>
          <div className="panel-heading"><span>MAP APPEARANCE</span><small>reference layers</small></div>
          {(Object.keys(visibility) as BroadcastLayerGroup[]).map(group => <button
            key={group}
            className={`layer-toggle ${visibility[group] ? 'layer-toggle--on' : ''}`}
            type="button"
            onClick={() => toggle(group)}
          ><span className="layer-toggle__lamp" /><span>{group.toUpperCase()}</span><b>{visibility[group] ? 'ON' : 'OFF'}</b></button>)}
        </>}
        <div className="panel-divider" />
        <div className="panel-heading"><span>CANVAS</span><small>operator-only controls</small></div>
        <button
          className={`layer-toggle ${hiddenMenuAvailable ? 'layer-toggle--on' : ''}`}
          type="button"
          aria-pressed={hiddenMenuAvailable}
          onClick={() => setHiddenMenuAvailable(!hiddenMenuAvailable)}
        ><span className="layer-toggle__lamp" /><span>CAPTURE WINDOW MENU</span><b>{hiddenMenuAvailable ? 'ON' : 'OFF'}</b></button>
        <button
          className={`layer-toggle ${diagnosticsOpen ? 'layer-toggle--on' : ''}`}
          type="button"
          aria-expanded={diagnosticsOpen}
          onClick={() => setDiagnosticsOpen(!diagnosticsOpen)}
        ><span className="layer-toggle__lamp" /><span>DIAGNOSTICS</span><b>{diagnosticsOpen ? 'OPEN' : 'CLOSED'}</b></button>
        {diagnosticsOpen && <div className="operator-diagnostics"><strong>DIAGNOSTICS</strong><span>Map: {healthLabel[health]}</span><span>{healthMessage}</span><WeatherStatus /><QpfStatus /></div>}
      </>}
    </div><footer><small>Operator controls only</small><button onClick={()=>setOpened(false)}>Done</button></footer></div></dialog>}
  </aside>;
}

function OperatorWorkspace({
  basemapMode,
  setBasemapMode,
  visibility,
  setVisibility,
  health,
  setHealth,
  healthMessage,
  setHealthMessage,
  camera,
  setCamera,
  hiddenMenuAvailable,
  setHiddenMenuAvailable,
}: {
  basemapMode: BroadcastBasemapMode;
  setBasemapMode: (mode: BroadcastBasemapMode) => void;
  visibility: Record<BroadcastLayerGroup, boolean>;
  setVisibility: (next: Record<BroadcastLayerGroup, boolean> | ((current: Record<BroadcastLayerGroup, boolean>) => Record<BroadcastLayerGroup, boolean>)) => void;
  health: MapHealth;
  setHealth: (health: MapHealth) => void;
  healthMessage: string;
  setHealthMessage: (message: string) => void;
  camera: CameraState;
  setCamera: (camera: CameraState) => void;
  hiddenMenuAvailable: boolean;
  setHiddenMenuAvailable: (value: boolean) => void;
}) {
  const broadcast = useBroadcast();
  const radar = useRadarOverlay();
  const ewx = useEwxAlerts();
  const tools=useOnAirTools();
  const onAirCommand=useOnAirCommands(),playback=usePlaybackState(),presets=useLayerPresets();
  const actionHandler=useRef(onAirCommand);actionHandler.current=onAirCommand;
  const forecast = useForecastGraphics();
  const synoptic = useSynoptic();
  const weather=useCurrentWeather(), qpf=useQpf();
  const [temperatureOverrides,setTemperatureOverrides]=useState<Record<string,boolean>>({});
  const sceneKey=broadcast.state.programItemId??broadcast.programScene?.id??'startup';
  const family=PRODUCTS.find(p=>p.id===synoptic.snapshot.productId)?.family;
  // Do not put current station readings onto future or historical model frames.
  const temperatureAvailable=!forecast.active&&!qpf.active&&weather.product!=='observations'&&family!=='futurecast'&&family!=='analysis';
  const temperatureDefault=temperatureAvailable;
  const temperatureEnabled=temperatureAvailable&&(temperatureOverrides[sceneKey]??temperatureDefault);
  const temperatureStatus=useTemperatureOverlay(synoptic.map,temperatureEnabled);
  useGraphicRadarMap(synoptic.map,forecast.active&&radar.enabled);
  const isManualGraphic=forecast.template==='blank'||forecast.template==='need-to-know';
  const dataStatus=forecast.active?(isManualGraphic?'Operator graphic · no automatic weather data':forecast.message):synoptic.active?synoptic.snapshot.status:qpf.active?qpf.snapshot.message:weather.product==='map'?healthMessage:weather.snapshot.message;
  const waiting=(!forecast.active||radar.enabled)&&!synoptic.map||forecast.active&&!isManualGraphic&&forecast.status==='loading'||synoptic.active&&((!synoptic.snapshot.payload&&!synoptic.snapshot.status.startsWith('UNAVAILABLE'))||/^(Loading|Discovering|Changing)/.test(synoptic.snapshot.status))||qpf.active&&/^Loading /.test(qpf.snapshot.message)||!forecast.active&&!qpf.active&&!synoptic.active&&weather.product!=='map'&&weather.snapshot.status==='loading';
  const [outputSettings,setOutputSettings]=useOutputSettings();
  const operatorLayout=useOperatorLayout(), layout=operatorLayout.layout;
  const [compactControls,setCompactControls]=useState(false);
  const mapStyles=useMapStyleLibrary(synoptic.map);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [rightTab, setRightTab] = useState<ContextTab>('properties');
  const [contentTab, setContentTab] = useState<ContentTab>('scenes');
  const [popoutMessage, setPopoutMessage] = useState('');
  useEffect(()=>{let stopped=false,busy=false;const check=async()=>{if(stopped||busy)return;busy=true;try{const open=await invoke<boolean>('canvas_window_open');if(!stopped&&typeof open==='boolean')setPopoutMessage(open?'CANVAS WINDOW OPEN':'');}catch{}finally{busy=false;}};void check();const timer=setInterval(()=>void check(),2000);return()=>{stopped=true;clearInterval(timer);};},[]);
  useEffect(()=>{const key=(event:KeyboardEvent)=>{const target=event.target as HTMLElement|null;if(document.querySelector('dialog[open]')||target?.isContentEditable||target?.closest('input,textarea,select')||!(event.ctrlKey||event.metaKey))return;const k=event.key.toLowerCase();if(k==='z'||k==='y'){event.preventDefault();onAirCommand(k==='y'||event.shiftKey?'edit:redo':'edit:undo');}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onAirCommand]);
  const popoutOpen = popoutMessage === 'CANVAS WINDOW OPEN';
  const zoomLabel = useMemo(() => camera.zoom.toFixed(1), [camera.zoom]);

  const toggle = useCallback((group: BroadcastLayerGroup) => {
    setVisibility(current => ({ ...current, [group]: !current[group] }));
  }, [setVisibility]);

  const openPopout = useCallback(() => {
    setPopoutMessage('OPENING…');
    void invoke('open_canvas_window').then(() => setPopoutMessage('CANVAS WINDOW OPEN')).catch(error => {setPopoutMessage(`POP OUT FAILED: ${String(error)}`);recordOperatorIssue('Program pop-out',error);});
  }, []);

  useProgramMirror(synoptic.map, popoutMessage==='CANVAS WINDOW OPEN', async mirror=>{
    await invoke('set_canvas_state',{state:{schema:1,mirror,hiddenMenuAvailable,ewx:{enabled:ewx.state.enabled},radar:{enabled:radar.enabled,sweeps:radar.options.sweepsEnabled!==false},overlays:tools.enabled,playback,presets}});
  },JSON.stringify({hiddenMenuAvailable,ewx:ewx.state.enabled,radar:radar.enabled,sweeps:radar.options.sweepsEnabled,overlays:tools.enabled,playback,presets}));

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    if (!popoutOpen) return;
    const apply = (action: OperatorAction) => {
      if(actionHandler.current(action))return;
      if (action === 'hide-menu') setHiddenMenuAvailable(false);
    };
    const poll = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const actions = await invoke<OperatorAction[]>('take_operator_actions');
        if (!cancelled) for (const action of actions) apply(action);
      } catch {
        // The operator shell remains functional if the optional canvas bridge is unavailable.
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 100);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [setHiddenMenuAvailable, popoutOpen]);

  return <main className="app-shell rbrwx-broadcast-workspace operator-layout" data-layout-left={layout.leftVisible} data-layout-right={layout.rightVisible} data-density={layout.density} data-compact-controls={compactControls} style={{'--dock-height':outputSettings.dock+'%','--left-width':layout.left+'px','--right-width':layout.right+'px'} as CSSProperties}>
    <header className="topbar operator-topbar">
      <div className="brand-block">
        <div className="brand-mark">RBRWX</div>
        <div><div className="brand-title">NEXT</div><div className="brand-subtitle">BROADCAST WEATHER WORKSTATION</div></div>
      </div>
      <div className="operator-topbar__scene">
        <span>PROGRAM</span><strong>{broadcast.programScene?.title ?? '—'}</strong>
        <small>PREVIEW · {broadcast.previewScene?.title ?? '—'}</small>
      </div>
      <div className="topbar-status">
        {forecast.active?<ForecastStudioButton frame={PROGRAM_FRAME}/>:<ProgramTitleButton/>}<SurfaceOverlayButton/><OperatorToolsPopup onPopout={openPopout}/>
        <WorkspaceSettingsButton layout={layout} update={operatorLayout.update} status={operatorLayout.status} health={healthLabel[health]} healthMessage={healthMessage} dataStatus={dataStatus} scene={broadcast.programScene?.title??'—'}/>
        <button className="program-title-launch compact-controls-button" aria-expanded={compactControls} onClick={()=>setCompactControls(v=>!v)}>CONTROLS</button>
        <span className={`health health--${health}`}>{healthLabel[health]}</span>
        <span>ZOOM {zoomLabel}</span>
        {popoutMessage && <span>{popoutMessage}</span>}
      </div>
    </header>

    <RundownDock />
    {layout.leftVisible&&<DockDivider side="left" value={layout.left} change={left=>operatorLayout.update({left})}/>}
    {layout.rightVisible&&<DockDivider side="right" value={layout.right} change={right=>operatorLayout.update({right})}/>}
    <DockDivider side="bottom" value={outputSettings.dock} change={dock=>setOutputSettings(old=>({...old,dock}))}/>

    <CanvasTimeline />

    <OutputPreview settings={outputSettings} menu={null}>
      <div className={`operator-map-layer ${forecast.active ? radar.enabled ? 'operator-map-layer--graphic-radar' : 'operator-map-layer--behind-graphic' : ''}`}>
        <WeatherMapConnection>{weatherConnect => <QpfMapConnection>{qpfConnect => <BroadcastMap
          onMapReady={map => { const releaseWeather = weatherConnect(map); const releaseQpf = qpfConnect(map); const releaseSynoptic = synoptic.connect(map); const releaseRadar = radar.connect(map); return () => { releaseRadar(); releaseSynoptic(); releaseQpf(); releaseWeather(); }; }}
          basemapMode={basemapMode}
          visibility={visibility}
          onHealthChange={(nextHealth, message) => {
            setHealth(nextHealth);
            setHealthMessage(message);
            if(nextHealth==='failed'||nextHealth==='degraded')recordOperatorIssue('Map '+nextHealth,message);
            void invoke('report_map_health', { health: nextHealth, message }).catch(() => undefined);
          }}
          onCameraChange={setCamera}
        />}</QpfMapConnection>}</WeatherMapConnection>
      </div>
      {forecast.active && <ForecastGraphicEditorStage frame={PROGRAM_FRAME} />}
      {!forecast.active&&synoptic.active ? <SynopticOverlay suppressTitle /> : <GraphicsOverlay suppressTitle />}
      <SurfaceOverlayLayer/><AssetBroadcastLayer/><ProgramTitleOverlay /><PlacefileCredit/>
      {!forecast.active&&temperatureEnabled&&temperatureStatus.includes("observed temperatures")&&<div className="observed-temp-credit">NWS OBSERVED · °F</div>}
      <LiveEwxScroll /><LiveOnAirDrawing /><LiveAlertCallout/>
    </OutputPreview>

    <OperatorTransport onPopout={openPopout} output={<><OutputDialog settings={outputSettings} change={setOutputSettings}/><ExportStudioButton settings={outputSettings} change={setOutputSettings} map={synoptic.map} mapProfile={mapStyles.profile} disabled={!!waiting}/></>}/>
    <ContentBrowser tab={contentTab} setTab={setContentTab} dataStatus={dataStatus} mapStatus={healthMessage} temperatureStatus={temperatureAvailable?temperatureStatus:forecast.active?'Not applicable to non-map graphic':'Excluded from forecast/analysis to avoid mixing observation and valid times'} />
    <ContextDock
      mapStyles={mapStyles}
      temperatureEnabled={temperatureEnabled} temperatureAvailable={temperatureAvailable} temperatureStatus={temperatureStatus} toggleTemperature={()=>setTemperatureOverrides(old=>({...old,[sceneKey]:!temperatureEnabled}))}
      tab={rightTab}
      setTab={setRightTab}
      basemapMode={basemapMode}
      setBasemapMode={setBasemapMode}
      visibility={visibility}
      toggle={toggle}
      diagnosticsOpen={diagnosticsOpen}
      setDiagnosticsOpen={setDiagnosticsOpen}
      health={health}
      healthMessage={healthMessage}
      hiddenMenuAvailable={hiddenMenuAvailable}
      setHiddenMenuAvailable={setHiddenMenuAvailable}
    />
  </main>;
}

function RbrwxOperatorWorkspaceRoot() {
  const [basemapMode, setBasemapMode] = useState<BroadcastBasemapMode>('broadcast');
  const [visibility, setVisibility] = useState(initialVisibility);
  const [health, setHealth] = useState<MapHealth>('starting');
  const [healthMessage, setHealthMessage] = useState('Initializing renderer…');
  const [camera, setCamera] = useState<CameraState>({ zoom: 8.35, lng: -98.78, lat: 29.43 });
  const [hiddenMenuAvailable, setHiddenMenuAvailable] = useState(true);

  const handleBroadcastTake = useCallback((command: BroadcastTakeCommand) => {
    const nextMode = contentKeyToBasemapMode(command.toScene.contentKey);
    if (nextMode) setBasemapMode(nextMode);
  }, []);

  return <BroadcastProvider
    scenes={RBRWX_SCENE_CATALOG}
    initialRundownSceneIds={RBRWX_INITIAL_RUNDOWN_SCENE_IDS}
    onTake={handleBroadcastTake}
  >
    <RadarOverlayProvider><CurrentWeatherHost>
      <QpfHost><GraphicsHost>
        <ForecastGraphicsHost>
          <SynopticHost><ProgramTitleHost><OnAirProvider><SurfaceOverlayHost><AssetStudioHost><AlertCalloutHost><PlacefileHost>
          <OperatorWorkspace
          basemapMode={basemapMode}
          setBasemapMode={setBasemapMode}
          visibility={visibility}
          setVisibility={setVisibility}
          health={health}
          setHealth={setHealth}
          healthMessage={healthMessage}
          setHealthMessage={setHealthMessage}
          camera={camera}
          setCamera={setCamera}
          hiddenMenuAvailable={hiddenMenuAvailable}
          setHiddenMenuAvailable={setHiddenMenuAvailable}
          />
          </PlacefileHost></AlertCalloutHost></AssetStudioHost></SurfaceOverlayHost></OnAirProvider></ProgramTitleHost></SynopticHost>
        </ForecastGraphicsHost>
      </GraphicsHost></QpfHost>
    </CurrentWeatherHost></RadarOverlayProvider>
  </BroadcastProvider>;
}

export function RbrwxBroadcastWorkspace() {
  useEffect(()=>{
    if('__TAURI_INTERNALS__' in window)setNativeHazardFetch(url=>invoke<string>('fetch_noaa_hazard',{url}));
    return()=>setNativeHazardFetch(null);
  },[]);
  const captureMode = Boolean((window as Window & { __RBRWX_CANVAS__?: boolean }).__RBRWX_CANVAS__);
  return captureMode ? <RbrwxCanvasCaptureWorkspace /> : <RbrwxOperatorWorkspaceRoot />;
}

function CaptureHiddenMenu({ available,ewx,radar,overlays,playback,presets }: { available: boolean;ewx?:boolean;radar?:{enabled:boolean;sweeps:boolean};overlays?:Record<string,boolean>;playback?:PlaybackState;presets?:Record<string,string> }) {
  const [open,setOpen]=useState(false),ref=useRef<HTMLDialogElement>(null);
  const menuStyle=useMenuPosition();
  useEffect(()=>{const d=ref.current;if(open&&available&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[open,available]);
  useEffect(()=>{if(!available)setOpen(false);},[available]);
  if(!available)return null;
  const action=(value:OperatorAction)=>{if(value==='bar-add'||value==='hide-menu')setOpen(false);void invoke('request_operator_action',{action:value}).catch(()=>undefined);};
  return <div className="canvas-hidden-menu canvas-hidden-menu--capture onair-wide" style={menuStyle}>
    <button className="canvas-hidden-menu__trigger" type="button" aria-label="Open RBRTW hidden canvas menu" aria-expanded={open} onClick={()=>setOpen(true)}>RBRTW</button>
    {open&&<dialog ref={ref} className="program-title-dialog operator-tools-dialog" aria-label="Capture-window tools" onCancel={e=>{e.preventDefault();setOpen(false);}} onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
      <div className="program-title-dialog-inner"><header><div><h2>Capture-window tools</h2><small>Controls the live program</small></div><button aria-label="Close capture tools" onClick={()=>setOpen(false)}>×</button></header>
       <div className="program-title-dialog-body operator-tools-body"><BroadcastToolButtons presets={presets} command={action} ewx={ewx} draw={false} radar={radar?.enabled} sweeps={radar?.sweeps} enabled={overlays}/>{playback&&<PlaybackButtons state={playback} command={action}/>}<IconButton icon="hide" label="Hide RBRTW button" onClick={()=>action('hide-menu')}/></div>
       <footer><small>Close before capturing the program.</small><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}
  </div>;

}

function CaptureWeatherCanvas({state}:{state:CapturePresentationState}){return <section className="capture-canvas-stage">{state.mirror?<ProgramMirror frame={state.mirror}/>:<div className="mirror-stalled">WAITING FOR LIVE PROGRAM</div>}<CaptureHiddenMenu available={state.hiddenMenuAvailable} ewx={state.ewx?.enabled} radar={state.radar} overlays={state.overlays} playback={state.playback} presets={state.presets}/></section>;}

export function RbrwxCanvasCaptureWorkspace() {
  const [state, setState] = useState<CapturePresentationState | null>(null);
  const revision = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    const poll = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const envelope = await invoke<CanvasStateEnvelope>('get_canvas_state', { afterRevision: revision.current });
        if (!cancelled && envelope.revision > revision.current) {
          revision.current = envelope.revision;
          if (envelope.state?.schema === 1) setState(envelope.state);
        }
      } catch {
        // Keep the last complete presentation frame if the operator bridge is briefly unavailable.
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 100);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  if (!state) return <main className="rbrwx-broadcast-workspace rbrwx-capture-window rbrwx-capture-window--loading">RBRWX CANVAS</main>;
  return <main className="rbrwx-broadcast-workspace rbrwx-capture-window"><CaptureWeatherCanvas state={state} /></main>;
}
