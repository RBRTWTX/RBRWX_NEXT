import type {Feature,FeatureCollection,Geometry,Position} from 'geojson';
export const MAX_SOURCES=24,MAX_ACTIVE=8,MAX_BYTES=2_000_000,MAX_FEATURES=12000,MAX_VERTICES=80000,MAX_SPRITES=128,MAX_IMAGE_PIXELS=4_194_304;
export type OverlayProps={kind:'text'|'icon'|'point'|'line'|'polygon';label:string;detail:string;rgb:string;alpha:number;width:number;size:number;threshold:number;start:number;end:number;offsetX:number;offsetY:number;angle:number;icon:string;};
export type OverlayFeature=Feature<Geometry,OverlayProps>;
export type OverlayCollection=FeatureCollection<Geometry,OverlayProps>;
export type IconSheet={id:number;width:number;height:number;hotX:number;hotY:number;path:string};
export type ParsedOverlay={title:string;refreshMs:number;features:OverlayCollection;icons:IconSheet[];warnings:string[]};
export type Sprite={id:string;width:number;height:number;data:Uint8Array};
export type OverlayData={parsed:ParsedOverlay;sprites:Sprite[]};
export type SourceFormat='placefile'|'geojson'|'csv';
export type OverlaySource={id:string;name:string;kind:'local'|'remote';format:SourceFormat;url:string;text:string;assets:Record<string,string>;enabled:boolean;scenes:string[];opacity:number;refreshSeconds:number;sendLocation:boolean};
export type LayerSnapshot={id:string;name:string;opacity:number;data:OverlayData;receivedAt:number;validAt:number};
export const emptyCollection=():OverlayCollection=>({type:'FeatureCollection',features:[]});
export const validPosition=(p:Position)=>p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
export const defaultProps=():OverlayProps=>({kind:'point',label:'',detail:'',rgb:'#ffffff',alpha:1,width:2,size:16,threshold:999,start:0,end:8.64e15,offsetX:0,offsetY:0,angle:0,icon:''});
export function feature(geometry:Geometry,properties:Partial<OverlayProps>):OverlayFeature{return {type:'Feature',geometry,properties:{...defaultProps(),...properties}};}
export const clamp=(n:number,min:number,max:number)=>Number.isFinite(n)?Math.max(min,Math.min(max,n)):min;
export function newSource(name:string,kind:OverlaySource['kind'],format:SourceFormat,scene:string):OverlaySource{return {id:crypto.randomUUID(),name,kind,format,url:'',text:'',assets:{},enabled:false,scenes:scene?[scene]:[],opacity:1,refreshSeconds:0,sendLocation:false};}
export function isAssigned(s:OverlaySource,scene:string){return s.enabled&&s.scenes.includes(scene);}
export function sanitizeRemoteUrl(value:string):URL{
 const url=new URL(value.trim());
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port||!/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(url.hostname)||['localhost','local','internal','test','invalid','onion'].includes(url.hostname.split('.').at(-1)!)||url.href.length>2048)throw Error('Use a public HTTPS URL without credentials, fragments or custom ports.');
 return url;
}
export function requestUrl(s:OverlaySource,center:{lat:number;lon:number}){
 const url=sanitizeRemoteUrl(s.url);
 if(s.sendLocation){url.searchParams.set('lat',center.lat.toFixed(3));url.searchParams.set('lon',center.lon.toFixed(3));url.searchParams.set('version','1.5');url.searchParams.set('dpi','96');}
 return url.href;
}
export function iconUrl(base:string,path:string){const origin=sanitizeRemoteUrl(base);const url=sanitizeRemoteUrl(new URL(path,origin).href);if(url.origin!==origin.origin)throw Error('Cross-origin icon sheets are not requested. Import the sheet locally.');return url.href;}
export function visibleFeatures(collection:OverlayCollection,validAt:number,widthNm:number):OverlayCollection{
 return {type:'FeatureCollection',features:collection.features.filter(f=>validAt>=f.properties.start&&validAt<f.properties.end&&widthNm<=f.properties.threshold)};
}
