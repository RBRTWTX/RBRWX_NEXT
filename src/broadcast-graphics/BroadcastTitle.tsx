import { useState, type CSSProperties, type ReactNode } from 'react';
import { KeyStrip } from './keys/Keys';
import {BroadcastLegend,type LegendAppearance,type LegendContent} from './keys/LegendLayout';
import type { WeatherKey } from './keys/model';
import {AdvancedKeyPanel,type AdvancedKeyDesign} from './keys/AdvancedKey';
import './broadcastTitle.css';

export interface TitleOption { id: string; title: string }
export function BroadcastTitle({ title, time, subtitle, weatherKey, legend, design, style, className = '', alwaysDetail=false, legendContent, legendAppearance, advanced, advancedFontScale, advancedLogo }: {
  title: ReactNode; alwaysDetail?:boolean; time?: ReactNode; subtitle?: ReactNode; weatherKey?: WeatherKey; legend?: ReactNode;
  design?: string; style?: CSSProperties; className?: string; legendContent?:LegendContent; legendAppearance?:LegendAppearance; advanced?:AdvancedKeyDesign;advancedFontScale?:number;advancedLogo?:ReactNode;
}) {
  return <header className={`broadcast-title ${className}`} data-bar-design={design} style={style}>
    {advanced?<AdvancedKeyPanel design={advanced} logo={advancedLogo} styleKey={JSON.stringify([style,advancedFontScale])}/>:<div className="broadcast-title-main">
      <div className="broadcast-title-name">{title}</div>
      {time && <div className="broadcast-title-time">{time}</div>}
    </div>}
    {(alwaysDetail || subtitle || weatherKey || legend || legendContent) && <div className="broadcast-title-detail">
      {!advanced && subtitle && <div className="broadcast-title-subtitle">{subtitle}</div>}
      {!legendContent && weatherKey && <div className="broadcast-title-palette" data-weather-key={weatherKey.id}>
        <div className="broadcast-title-key-name">{weatherKey.shortName ?? weatherKey.name}{weatherKey.unit && ` · ${weatherKey.unit}`}</div>
        <KeyStrip value={weatherKey}/>
      </div>}
      {legendContent&&<BroadcastLegend content={legendContent} appearance={legendAppearance}/>}
      {legend && <div className="broadcast-title-legend">{legend}</div>}
    </div>}
  </header>;
}

/** A text preset does not modify the scene's data source, layout, or automatic weather key. */
export function TitleLibrary({ options, active, choose, disabled = false, expanded=false }: {
  options: readonly TitleOption[]; active?: string; choose: (title: string | null) => void; disabled?: boolean; expanded?:boolean
}) {
  const [query, setQuery] = useState('');
  const filtered = options.filter(option => option.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="wxg-keys-menu title-key-library" open={expanded||undefined}>
    <summary>TITLE KEY LIBRARY</summary>
    <div className="wxg-key-options">
      <input aria-label="Search title keys" placeholder="Search title keys…" value={query} onChange={e => setQuery(e.target.value)}/>
      <button disabled={disabled} aria-pressed={active === undefined} onClick={() => choose(null)}>Match scene title</button>
      {filtered.map(({id,title}) => <button key={id} disabled={disabled} aria-pressed={active === title} onClick={() => choose(title)}>
        <span className="title-key-sample">{title}</span>
      </button>)}
      {!filtered.length && <small>No matching titles.</small>}
    </div>
  </details>;
}
