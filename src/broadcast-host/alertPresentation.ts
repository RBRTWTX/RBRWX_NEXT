import type {PackSnapshot} from '../synoptic/model';
type FeatureCollection=NonNullable<NonNullable<PackSnapshot['payload']>['data']>;
export type AlertFeature=FeatureCollection['features'][number];
type Feature=AlertFeature;
export const ALERT_SOURCE='rbrwx-callout-selected';
export const ALERT_OUTLINE_IDS=[ALERT_SOURCE+'-halo',ALERT_SOURCE+'-outline'] as const;
export type AlertBox={x:number;y:number;width:number;scale:number};
export type AlertCard={id:string;event:string;expires:number;areas:string[];color:string;source:string;anchor:[number,number];box:AlertBox};
export const DEFAULT_ALERT_BOX:AlertBox={x:5,y:16,width:36,scale:1};
export const alertId=(f:Feature)=>String(f.properties?.id??f.id??'');
export function currentAlertFeatures(snapshot:PackSnapshot,now=Date.now()):Feature[]{
 const p=snapshot.payload;
 if(!p?.expires||p.expires<=now)return [];
 return (p.data?.features??[]).filter(f=>!!alertId(f)&&f.properties?.status==='Actual'&&f.properties?.messageType!=='Cancel'&&Number(f.properties?._expires)>now&&['Polygon','MultiPolygon'].includes(f.geometry?.type));
}
export function alertCard(f:Feature,anchor:[number,number],box:AlertBox):AlertCard|null{
 const p=f.properties??{},id=alertId(f),expires=Number(p._expires);
 if(!id||!p.event||!Number.isFinite(expires))return null;
 return {id,event:String(p.event),expires,areas:[...new Set(String(p.areaDesc??'').split(';').map(a=>a.trim()).filter(Boolean))],color:/^#[0-9a-f]{6}$/i.test(String(p._color))?String(p._color):'#eee4c9',source:'NWS',anchor,box};
}
export function alertAreaText(areas:string[],limit=5){
 if(!areas.length)return 'AREA DETAILS UNAVAILABLE';
 return areas.slice(0,limit).join(', ')+(areas.length>limit?' +'+(areas.length-limit)+' MORE':'');
}
export function alertUntil(expires:number){return new Intl.DateTimeFormat(undefined,{weekday:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(expires).toUpperCase();}
export function alertInk(color:string){const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b>.179?'#111417':'#fff';}
export function alertRank(f:Feature){return ({Extreme:4,Severe:3,Moderate:2,Minor:1} as Record<string,number>)[String(f.properties?.severity)]??0;}
export function alertCollection(feature?:Feature):FeatureCollection{return {type:'FeatureCollection',features:feature?[feature]:[]};}
export function clampAlertBox(b:AlertBox):AlertBox{const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));const width=clamp(b.width,23,65);return {width,x:clamp(b.x,0,100-width),y:clamp(b.y,0,66),scale:clamp(b.scale,.7,1.35)};}
