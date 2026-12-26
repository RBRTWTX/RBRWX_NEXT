import type { WeatherKey } from '../broadcast-graphics/keys/model';
import { PRODUCTS, type Product } from './model';
import {forecastLegend} from './forecastComposition';
import { stops } from './palette';

/** The actual renderer stops are authoritative; do not substitute a stock legend. */
export function gridWeatherKey(product: Product): WeatherKey | undefined {
  if (product.kind !== 'grid' || product.id === 'mrms-type' || product.id === 'mrms-tracks') return undefined;
  const custom=forecastLegend(product.field,product.includeBoundaries);if(custom)return {id:'renderer.'+product.id+(product.includeBoundaries?'.boundaries':''),name:product.title+(product.includeBoundaries?' + thermal boundaries':''),shortName:'Forecast guidance',unit:'',source:product.source,bins:custom.map((b,i)=>({label:b.label,display:b.label,value:String(i),rgba:[1,3,5].map(n=>parseInt(b.color.slice(n,n+2),16)).concat(255)}))};
  const table = stops(product), low = table[0].value, high = table.at(-1)!.value;
  const position = (value: number) => (value - low) / (high-low) * 100;
  const label = (value: number) => Number(value.toFixed(product.units==='s⁻¹'?3:product.units==='in'||product.units==='in/hr'?1:0)).toString();
  return {
    id: `renderer.${product.id}`, name: product.title, shortName: 'Scale', unit: product.units ?? '', source: product.source, bins: [],
    gradient: `linear-gradient(to right,${table.map(s=>`${s.color} ${position(s.value)}%`).join(',')})`,
    ticks: table.filter((_,i)=>i===0||i===table.length-1||i%2===0).map(s=>({label:label(s.value),position:position(s.value)})),
  };
}
export const gridWeatherKeys = PRODUCTS.flatMap(p=>{const key=gridWeatherKey(p),combined=p.field==='PTYPE'||p.field==='COMPOSITE'?gridWeatherKey({...p,includeBoundaries:true}):undefined;return key?[key,...(combined?[combined]:[])]:[]});
