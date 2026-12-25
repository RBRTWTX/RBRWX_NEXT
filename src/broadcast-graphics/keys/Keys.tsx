import '../graphics.css';
import { useState } from 'react';
import { binColor, resolveWeatherKey, weatherKeys, type WeatherKey } from './model';
/** The title and its key share one transform and one font; no overlay controls. */
export function KeyStrip({ value, thumbnail = false }: { value: WeatherKey; thumbnail?: boolean }) {
  if (value.gradient) return <div className={`wxg-continuous-key${thumbnail ? ' wxg-key-thumbnail' : ''}`} aria-label={`${value.name} (${value.unit})`}>
    <div className="wxg-key-color" style={{ background: value.gradient }} />
    {!thumbnail && <div className="wxg-key-ticks">{value.ticks?.map(tick => <span key={tick.position} style={{ left: `${tick.position}%` }}>{tick.label}</span>)}</div>}
  </div>;
  return <div className={`wxg-key-strip${thumbnail ? ' wxg-key-thumbnail' : ''}`} aria-label={`${value.name}${value.unit ? ` (${value.unit})` : ''}`}>
    {value.bins.map((bin, index) => <div className="wxg-key-bin" key={`${bin.value}:${index}`} title={bin.label}>
      <span className="wxg-key-color" style={{ backgroundColor: binColor(bin) }} />
      {!thumbnail && <span className="wxg-key-label">{bin.display}</span>}
    </div>)}
  </div>;
}
export function TitleKey({ value }: { value: WeatherKey }) {
  return <div className="wxg-title-key" data-weather-key={value.id}>
    <div className="wxg-key-heading">{value.name}{value.unit && ` · ${value.unit}`}</div>
    <KeyStrip value={value} />
  </div>;
}
export function KeysMenu({ selection, weatherKeyId, disabled, choose, autoName, extraKeys = [], expanded=false }: {
  expanded?:boolean; autoName?:string; extraKeys?: readonly WeatherKey[]; selection: string; weatherKeyId?: string; disabled: boolean; choose: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const automatic = resolveWeatherKey('auto', weatherKeyId, extraKeys);
  const choices = [...extraKeys, ...weatherKeys].filter((key,index,keys)=>keys.findIndex(candidate=>candidate.id===key.id)===index).filter(key=>`${key.name} ${key.unit}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="wxg-keys-menu" open={expanded||undefined}>
    <summary>WEATHER KEY LIBRARY</summary>
    <div className="wxg-key-options" role="group" aria-label="Weather color keys">
      <input aria-label="Search weather keys" placeholder="Search weather keys…" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button type="button" disabled={disabled} aria-pressed={selection === 'auto'} onClick={() => choose('auto')}>Match scene · {automatic?.name ?? autoName ?? 'No weather key'}</button>
      <button type="button" disabled={disabled} aria-pressed={selection === 'none'} onClick={() => choose('none')}>None</button>
      {choices.map(key => <button type="button" disabled={disabled} key={key.id} aria-pressed={selection === key.id} onClick={() => choose(key.id)}>
        <span>{key.name}{key.unit && ` · ${key.unit}`}</span><KeyStrip value={key} thumbnail />
      </button>)}
    </div>
    {disabled && <p>Add a scene to choose its key.</p>}
  </details>;
}
