import {forecastLegend} from './forecastComposition';
import type {Product} from './model';
export const PRECIP_TYPES=[
 {value:1,label:'Warm stratiform rain',color:'#43bf68'},
 {value:3,label:'Snow',color:'#71c7ff'},
 {value:6,label:'Convective rain',color:'#ffcf35'},
 {value:7,label:'Rain / hail',color:'#dd57e3'},
 {value:10,label:'Cold stratiform rain',color:'#38b2b2'},
 {value:91,label:'Tropical / stratiform rain',color:'#ed9250'},
 {value:96,label:'Tropical / convective rain',color:'#f04845'},
];
export function stops(p:Product):{value:number;color:string}[]{
 if(p.id==='mrms-type')return PRECIP_TYPES;
 if(p.id==='rtma-temp-change')return [-30,-20,-10,-5,0,5,10,20,30].map((value,i)=>({value,color:['#163eaa','#377ad8','#74baf5','#b7e1fa','#e5e5e5','#f4be96','#eb824e','#d6423d','#9c203b'][i]}));
 if(p.id==='hrrr-clouds')return [0,10,25,40,60,75,90,100].map((value,i)=>({value,color:['#a0b6cb','#c0cdd9','#cfd8e2','#e1e6ec','#a1abc1','#7c8aa4','#53647c','#384967'][i]}));
 if(p.id==='mrms-tracks')return [.003,.01,.02,.03,.04,.05,.06,.08].map((value,i)=>({value,color:['#99b7ff','#6d7aff','#6251fa','#9d39de','#c63ddf','#ed4eca','#ff73dc','#ffffff'][i]}));
 const colors=p.units==='dBZ'?['#204cb8','#20bfee','#28b838','#ffff35','#ff9b21','#e3292e','#ba28cb','#fff3ff']:
 p.id==='mrms-shear'?['#264dad','#4cbbdc','#cfedf3','#efefef','#f4b3a2','#e8684c','#ad2638']:
 p.units==='in'||p.units==='in/hr'?['#184d71','#278fd0','#36c79a','#afde57','#ffdb54','#ee7835','#dc326e','#ad58de']:
 ['#43348d','#3664bf','#4bb4d2','#6ac895','#ddd968','#eea24d','#e35048','#a32969'];
 const [low,high]=p.range??[0,100];return colors.map((color,i)=>({value:low+(high-low)*i/(colors.length-1),color}));
}
export function colorFor(p:Product,value:number):number[]|null{
 if(!Number.isFinite(value)||value<=-99)return null;
 if(p.id==='mrms-type'){const entry=PRECIP_TYPES.find(x=>x.value===value);return entry?rgb(entry.color):null;}
 if(p.id==='hrrr-clouds'&&value<5)return null;
 if(p.family==='futurecast'&&p.units==='dBZ'&&value<=0)return null;
 if(p.family==='mrms'&&p.id!=='mrms-shear'&&value<=0)return null;
 const table=stops(p),i=Math.max(0,table.findIndex(x=>x.value>=value));
 if(value<=table[0].value)return rgb(table[0].color);if(value>=table.at(-1)!.value)return rgb(table.at(-1)!.color);
 const a=table[i-1],b=table[i],w=(value-a.value)/(b.value-a.value),ca=rgb(a.color),cb=rgb(b.color);return ca.map((v,c)=>v+(cb[c]-v)*w);
}
function rgb(c:string){return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16));}
export function legendFor(p:Product){
 const composed=forecastLegend(p.field,p.includeBoundaries);if(composed)return composed;
 if(p.id==='mrms-type')return PRECIP_TYPES.map(({label,color})=>({label,color}));
 if(p.id==='mrms-tracks')return [{label:'Rotation 60m (0–2 km) · purple',color:'#ac42e3'},{label:'Hail 60m (MESH) · yellow / red',color:'#ffbc36'},{label:'Both · blended',color:'#d769c8'}];
 return stops(p).map(({value,color})=>({color,label:`${value.toFixed(p.units==='s⁻¹'?3:p.units==='in'||p.units==='in/hr'?1:0)} ${p.units}`}));
}
