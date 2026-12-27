/** Operator-only preferences and portable configuration. No weather payloads or
 * credentials are persisted here. Existing module storage keys are retained. */
export const LAYOUT_KEY='rbrwx.operator-layout.v1';
export const DOCUMENT_KEY='rbrwx.scene-documents.v1';
export const OUTPUT_KEY='rbrwx.output-settings.v1';
export const EDIT_KEYS=['rbrwx-graphic-copy-v2','rbrwx-graphic-bar-styles-v1','rbrwx-synoptic-scenes-v1','rbrwx-onair-objects-v1','rbrwx-ewx-crawl-v1','rbrwx.forecast-graphics.cp1'] as const;
export const CONFIG_KEYS=[DOCUMENT_KEY,OUTPUT_KEY,LAYOUT_KEY,'rbrwx.export-layout-presets.v1',...EDIT_KEYS] as const;
const allowed=new Set<string>(CONFIG_KEYS);
const MAX_CONFIG=16*1024*1024;
export type OperatorLayout={left:number;right:number;leftVisible:boolean;rightVisible:boolean;density:'standard'|'compact'};
export const DEFAULT_LAYOUT:OperatorLayout={left:218,right:270,leftVisible:true,rightVisible:true,density:'standard'};
export const clampNumber=(value:unknown,min:number,max:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)?Math.round(Math.max(min,Math.min(max,value))):fallback;
const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function normalizeOperatorLayout(value:unknown):OperatorLayout{
 const v=isRecord(value)?value:{};
 return {left:clampNumber(v.left,148,420,DEFAULT_LAYOUT.left),right:clampNumber(v.right,210,460,DEFAULT_LAYOUT.right),leftVisible:v.leftVisible!==false,rightVisible:v.rightVisible!==false,density:v.density==='compact'?'compact':'standard'};
}
export type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type Configuration={schema:1;application:'RBRWX NEXT';created:string;values:Record<string,string>};
function checkValue(key:string,value:string){
 if(!allowed.has(key)||typeof value!=='string'||value.length>MAX_CONFIG)throw Error('Unsupported configuration entry: '+key);
 let parsed:unknown;try{parsed=JSON.parse(value);}catch{throw Error('Invalid JSON in '+key);}
 if(key==='rbrwx.export-layout-presets.v1'){if(!Array.isArray(parsed))throw Error('Invalid export layouts');return;}
 if(!isRecord(parsed))throw Error('Invalid configuration object: '+key);
 if(key===DOCUMENT_KEY){
  if(parsed.schema!==1||!isRecord(parsed.entries))throw Error('Unsupported scene document format');
  for(const [name,entry] of Object.entries(parsed.entries)){
   if(!name.includes(':')||name.length>300||!isRecord(entry)||!Object.hasOwn(entry,'value')||!Array.isArray(entry.past)||!Array.isArray(entry.future)||entry.past.length>50||entry.future.length>50||typeof entry.stamp!=='number')throw Error('Invalid scene document entry: '+name);
  }
 }
}
export function collectConfiguration(store:Store):Configuration{
 const values:Record<string,string>={};for(const key of CONFIG_KEYS){const value=store.getItem(key);if(value!==null){checkValue(key,value);values[key]=value;}}
 return {schema:1,application:'RBRWX NEXT',created:new Date().toISOString(),values};
}
export function parseConfiguration(text:string):Configuration{
 if(text.length>MAX_CONFIG)throw Error('Configuration is too large');
 const c:unknown=JSON.parse(text);if(!isRecord(c)||c.schema!==1||c.application!=='RBRWX NEXT'||typeof c.created!=='string'||!Number.isFinite(Date.parse(c.created))||!isRecord(c.values))throw Error('Not a supported RBRWX NEXT configuration');
 for(const [key,value] of Object.entries(c.values)){if(typeof value!=='string')throw Error('Invalid configuration value');checkValue(key,value);}
 return c as Configuration;
}
/** Replace only allowlisted settings, with rollback if the browser rejects a
 * write (quota, permissions). Never use localStorage.clear(). */
export function replaceConfiguration(store:Store,values:Record<string,string>){
 for(const [key,value] of Object.entries(values))checkValue(key,value);
 const before=new Map(CONFIG_KEYS.map(key=>[key,store.getItem(key)]));
 const changed=CONFIG_KEYS.filter(key=>before.get(key)!==(values[key]??null));
 try{
  // Release space first, so replacing a large envelope does not double quota.
  for(const key of changed)store.removeItem(key);
  for(const key of changed)if(Object.hasOwn(values,key))store.setItem(key,values[key]);
 }catch(error){
  try{for(const key of changed)store.removeItem(key);for(const key of changed){const old=before.get(key);if(old!==null&&old!==undefined)store.setItem(key,old);}}
  catch{throw Error('Restore failed and storage rollback was incomplete. Keep the app open and use your downloaded backup.');}
  throw Error('Configuration was not changed: '+(error instanceof Error?error.message:String(error)));
 }
}
const RESET_SCOPES=['graphics','forecast','synoptic','ewx','program-title-scene','program-presentation-choice','broadcast-asset-manual','current-surface-overlay','current-surface-source'];
export function resetSceneEditValues(configuration:Configuration){
 const next={...configuration.values};for(const key of EDIT_KEYS)delete next[key];
 if(next[DOCUMENT_KEY]){
  const doc=JSON.parse(next[DOCUMENT_KEY]);doc.entries=Object.fromEntries(Object.entries(doc.entries).filter(([key])=>!RESET_SCOPES.some(scope=>key.startsWith(scope+':'))));
  next[DOCUMENT_KEY]=JSON.stringify(doc);
 }
 return next;
}
