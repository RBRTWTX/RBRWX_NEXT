import type { WeatherKey } from '../broadcast-graphics/keys/model';
import { PRODUCTS, type Product } from './model';
import { stops } from './palette';

/** The actual renderer stops are authoritative; do not substitute a stock legend. */
export function gridWeatherKey(product: Product): WeatherKey | undefined {
  if (product.kind !== 'grid' || product.id === 'mrms-type' || product.id === 'mrms-tracks') return undefined;
  const table = stops(product), low = table[0].value, high = table.at(-1)!.value;
  const position = (value: number) => (value - low) / (high-low) * 100;
  const label = (value: number) => Number(value.toFixed(product.units==='s⁻¹'?3:product.units==='in'||product.units==='in/hr'?1:0)).toString();
  return {
    id: `renderer.${product.id}`, name: product.title, shortName: 'Scale', unit: product.units ?? '', source: product.source, bins: [],
    gradient: `linear-gradient(to right,${table.map(s=>`${s.color} ${position(s.value)}%`).join(',')})`,
    ticks: table.filter((_,i)=>i===0||i===table.length-1||i%2===0).map(s=>({label:label(s.value),position:position(s.value)})),
  };
}
export const gridWeatherKeys = PRODUCTS.flatMap(p=>{const key=gridWeatherKey(p);return key?[key]:[]});
