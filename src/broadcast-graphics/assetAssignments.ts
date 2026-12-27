/** Local operator-authored graphic definitions. No live alert text is persisted. */
import type {EwxAlert} from '../current-weather/ewx-alert-data';
export const ASSET_SCOPE='broadcast-assets';
export const CONDITIONS=['Clear','Partly cloudy','Cloudy','Rain','Thunderstorms','Snow','Freezing rain / ice','Sleet / mix','Fog / haze','Wind','Other'] as const;
export type WeatherCondition=typeof CONDITIONS[number];
export type AssetBox={x:number;y:number;w:number;h:number};
export const ASSET_BINDINGS=['manual','scene','valid','model','location','observed-temperature','observed-condition','observed-humidity','observed-wind','observation-time','station','forecast-period','forecast-temperature','forecast-precip-chance','forecast-condition','forecast-wind','forecast-valid','alert-event','alert-area','alert-expires','weather-product','weather-source','model-run','forecast-lead','alert-severity'] as const;
export type AssetBinding=typeof ASSET_BINDINGS[number];
export type AssetLayer={id:string;name?:string;shape?:'rectangle'|'rounded'|'ellipse';imageFit?:'contain'|'cover'|'fill';borderColor?:string;borderWidth?:number;kind:'text'|'image'|'shape';text:string;path:string;box:AssetBox;color:string;binding:AssetBinding;hidden?:boolean;locked?:boolean;opacity?:number;background?:string;font?:string;weight?:string;size?:number;align?:'left'|'center'|'right';prefix?:string;suffix?:string;missing?:'dash'|'unavailable'|'blank';letterCase?:'original'|'upper'|'lower'};
export type AssetBindingValues=Partial<Record<AssetBinding,string>>;
export function resolveAssetTemplate(template:AssetTemplate,values:AssetBindingValues):AssetTemplate{
 return {...template,layers:template.layers?.map(layer=>{
  const raw=layer.binding==='manual'?layer.text:values[layer.binding];
  if(raw===undefined||layer.binding!=='manual'&&!raw.trim())return {...layer,text:layer.missing==='blank'?'':layer.missing==='unavailable'?'Unavailable':'—'};
  const formatted=layer.letterCase==='upper'?raw.toUpperCase():layer.letterCase==='lower'?raw.toLowerCase():raw;
  return {...layer,text:layer.binding==='manual'?formatted:(layer.prefix??'')+formatted+(layer.suffix??'')};
 })};
}
export type AssetTemplate={id:string;name:string;design:'image'|'lower-third'|'card'|'banner'|'composition';path:string;headline:string;body:string;color:string;background:string;box:AssetBox;trigger:'manual'|'scene'|'alert';scene:string;event:string;layers?:AssetLayer[]};
export type AssetSettings={templates:AssetTemplate[];icons:Partial<Record<WeatherCondition,string>>};
export const defaultAssets=():AssetSettings=>({templates:[],icons:{}});
export const newTemplate=(id:string):AssetTemplate=>({id,name:'New overlay',design:'card',path:'',headline:'WEATHER UPDATE',body:'',color:'#6bc6e3',background:'#132c42',box:{x:60,y:65,w:36,h:26},trigger:'manual',scene:'',event:''});
const clamp=(n:number,min:number,max:number)=>Number.isFinite(n)?Math.max(min,Math.min(max,n)):min;
export function assetBox(b:AssetBox):AssetBox{const w=clamp(b.w,8,100),h=clamp(b.h,6,100);return{x:clamp(b.x,0,100-w),y:clamp(b.y,0,100-h),w,h};}
export function conditionFor(text:string):WeatherCondition|null{
 const v=text.trim().toLowerCase();if(!v||v==='—'||/unavailable|not reported|unknown/.test(v))return null;
 if(/thunder|tstm/.test(v))return 'Thunderstorms';
 if(/freez|ice storm|glaze/.test(v))return 'Freezing rain / ice';
 if(/sleet|wintry mix|rain.*snow|snow.*rain/.test(v))return 'Sleet / mix';
 if(/snow|flurr/.test(v))return 'Snow';
 if(/rain|shower|drizz/.test(v))return 'Rain';
 if(/fog|mist|haze|smoke/.test(v))return 'Fog / haze';
 if(/partly|mostly sunny|mostly clear/.test(v))return 'Partly cloudy';
 if(/cloud|overcast/.test(v))return 'Cloudy';
 if(/wind|breez/.test(v))return 'Wind';
 if(/sunny|clear|fair/.test(v))return 'Clear';
 return 'Other';
}
export function templateMatchesScene(t:AssetTemplate,scene:string){return !t.scene||t.scene===scene;}
export function activeAlertTemplate(templates:AssetTemplate[],items:EwxAlert[],scene:string,checked:number,now:number){
 if(!Number.isFinite(checked)||checked<=0||now-checked>=300000||checked>now+60000)return null;
 const severity:Record<string,number>={Extreme:4,Severe:3,Moderate:2,Minor:1};
 const candidates=items.filter(a=>a.expires>now&&a.sent<=now+60000).flatMap(alert=>templates.filter(t=>t.trigger==='alert'&&!!t.event.trim()&&t.event.trim().toLowerCase()===alert.event.toLowerCase()&&templateMatchesScene(t,scene)&&t.design!=='image'&&t.design!=='composition').map(template=>({alert,template})));
 return candidates.sort((a,b)=>(severity[b.alert.severity]??0)-(severity[a.alert.severity]??0)||b.alert.sent-a.alert.sent||a.template.id.localeCompare(b.template.id))[0]??null;
}

/** Use only the period covering now, from a fresh issuance. Do not invent
 * daily maxima from a current period or borrow a previous location's forecast. */
export function eligibleForecastPeriod<T extends {startTime:string;endTime:string}>(periods:readonly T[],issued:number|null|undefined,now:number):T|undefined{
 if(!issued||!Number.isFinite(issued)||issued>now+300000||now-issued>86400000)return undefined;
 return periods.find(p=>Date.parse(p.startTime)<=now&&Date.parse(p.endTime)>now);
}


export type AssetTags=Record<string,string[]>;
export function editAssetTags(tags:AssetTags,paths:readonly string[],input:string,remove=false):AssetTags{
 const tokens=[...new Set(input.split(',').map(t=>t.trim().toLowerCase().slice(0,36)).filter(Boolean))].slice(0,12);
 if(!tokens.length)return tags;
 const next={...tags};
 for(const path of paths){
  if(!path||path==='__proto__'||path==='constructor'||path==='prototype')continue;
  const existing=Object.hasOwn(next,path)&&Array.isArray(next[path])?next[path]:[];
  const values=remove?existing.filter(t=>!tokens.includes(t)):[...new Set([...existing,...tokens])].slice(0,24);
  if(values.length)next[path]=values;else delete next[path];
 }
 return next;
}
export const TEMPLATE_STARTERS=['Observed conditions','Forecast period','Weather briefing'] as const;
export function starterTemplate(id:string,kind:typeof TEMPLATE_STARTERS[number]):AssetTemplate{
 const rows:AssetBinding[]=kind==='Observed conditions'?['location','observed-temperature','observed-condition','observation-time']:kind==='Forecast period'?['forecast-period','forecast-temperature','forecast-condition','forecast-valid']:['scene','valid','model'];
 return {...newTemplate(id),name:kind,design:'composition',box:{x:3,y:63,w:39,h:34},layers:rows.map((binding,i)=>({id:id+'-'+i,kind:'text',text:'',path:'',binding,box:{x:5,y:4+i*92/rows.length,w:90,h:92/rows.length-2},color:'#ffffff',size:i===1?1.6:1,weight:'700',align:'left',missing:'unavailable'}))};
}
