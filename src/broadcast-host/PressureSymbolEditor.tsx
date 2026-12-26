import type {GraphicAssetEntry} from '../forecast-graphics/model';
import {AssetImage} from '../forecast-graphics/ForecastGraphics';
import {pressureArtworks,usePressureStyle} from '../synoptic/pressureAssets';
import {DEFAULT_PRESSURE_STYLE,type PressureKind} from '../synoptic/pressurePresentation';
export function PressureSymbolEditor({assets}:{assets:GraphicAssetEntry[]}){
 const [style,save]=usePressureStyle();
 return <><div className="pressure-symbol-library">
 <h3>Pressure symbol library</h3><p>Choose independently for all map scenes, current surface overlays and manual H/L objects.</p>
 {(['H','L'] as PressureKind[]).map(kind=>{
 const field=kind==='H'?'high':'low';
 return <section key={kind}><h3>{kind==='H'?'High pressure':'Low pressure'}</h3><div className="pressure-symbol-choices">
 {pressureArtworks(kind).map(art=><button key={art.id} aria-pressed={style[field]===art.id} aria-label={kind+' · '+art.name} onClick={()=>save({[field]:art.id})}><img src={art.src} alt=""/><span>{art.name}</span></button>)}
 <button aria-pressed={style[field]==='letter'} aria-label={kind+' · Traditional letter'} onClick={()=>save({[field]:'letter'})}><strong className={'pressure-letter pressure-letter--'+kind}>{kind}</strong><span>Traditional letter</span></button>
 </div><label>Imported symbol<select aria-label={kind+' imported pressure symbol'} value={style[field].startsWith('asset:')?style[field]:''} onChange={e=>save({[field]:e.target.value||DEFAULT_PRESSURE_STYLE[field]})}><option value="">Choose from asset library</option>{style[field].startsWith('asset:')&&!assets.some(a=>'asset:'+a.path===style[field])&&<option value={style[field]}>Selected asset unavailable</option>}{assets.map(a=><option key={a.path} value={'asset:'+a.path}>{a.name}</option>)}</select></label>{style[field].startsWith('asset:')&&<div className="asset-detail-image"><AssetImage relativePath={style[field].slice(6)}/></div>}</section>;
 })}</div><aside className="asset-inspector"><h3>Map presentation</h3><label>Symbol size · {Math.round(style.scale*100)}%<input type="range" aria-label="Pressure symbol size" min=".5" max="1.8" step=".05" value={style.scale} onChange={e=>save({scale:Number(e.target.value)})}/></label><small>Automatically scales with geographic zoom and output dimensions. Pressure positions and values are unchanged.</small>
 <label>Alignment<select aria-label="Pressure symbol alignment" value={style.alignment} onChange={e=>save({alignment:e.target.value==='viewport'?'viewport':'map'})}><option value="map">Lie flat on map / globe</option><option value="viewport">Always face the viewer</option></select></label><small>Map alignment follows the local geographic plane, bearing and tilt. Pressure readings remain screen-facing for legibility.</small>
 <button onClick={()=>save(DEFAULT_PRESSURE_STYLE)}>Restore supplied defaults</button>
 </aside></>;
}
