import type {FeatureCollection,Feature} from 'geojson';
/** NOAA GRIB2 table 4.2-0-1: categorical flags, not a temperature-based guess.
 * https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/grib2_table4-2-0-1.shtml */
export const precipitationFields=[['REFC','entire atmosphere'],['CRAIN','surface'],['CFRZR','surface'],['CICEP','surface'],['CSNOW','surface']] as const;
export const categories=[
 {label:'Rain',color:'#24c950'}, {label:'Freezing rain',color:'#e74b8f'}, {label:'Ice pellets',color:'#bc79e8'},
 {label:'Snow',color:'#55b9ff'}, {label:'Mixed types',color:'#ffa54d'}, {label:'Echo aloft / type unknown',color:'#9ba7ba'}
] as const;
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
export function precipColor(dbz:number,flags:number[]):number[]|null{
 if(!Number.isFinite(dbz))return null;
 const validFlags=flags.length===4&&flags.every(n=>n===0||n===1),active=validFlags?flags.flatMap((n,i)=>n===1?[i]:[]):[];
 if(dbz<5&&!active.length)return null;
 // Reflectivity is not a surface precipitation rate; category colors are intentionally fixed.
 return rgb(categories[active.length===1?active[0]:active.length>1?4:5].color);
}
export function cloudColor(percent:number){return Number.isFinite(percent)&&percent>=15&&percent<=100?[207,219,231,Math.round(45+percent*1.65)]:null;}
export const forecastLegend=(field?:string,boundaries=false)=>field==='PTYPE'||field==='COMPOSITE'?[...categories.map(x=>({...x})),...(field==='COMPOSITE'?[{label:'Cloud cover · white',color:'#d0dbe7'},{label:'Forecast temperature · °F',color:'#ffffff'}]:[]),...(boundaries?[{label:'Thermal boundary guidance',color:'#ffe17d'}]:[])]:field==='BOUNDARIES'?[{label:'Strong temperature gradient + convergence',color:'#ffe17d'}]:null;
/** Model-derived thermal boundary guidance, not analyzed or predicted cold/warm fronts.
 * Sample opposite sides 50 km apart; require >= 3 C / 50 km and >= 2 m/s
 * convergence normal to the thermal gradient. Segments follow the local isotherm. */
export function forecastBoundaries(temp:(lat:number,lon:number)=>number,u:(lat:number,lon:number)=>number,v:(lat:number,lon:number)=>number,bounds:number[]):FeatureCollection{
 const [west,south,east,north]=bounds,features:Feature[]=[];
 const latStep=Math.max(.45,(north-south)/85);
 for(let lat=south+latStep/2;lat<north;lat+=latStep){
  const lonStep=Math.max(.45/Math.max(.2,Math.cos(lat*Math.PI/180)),(east-west)/100);
  for(let lon=west+lonStep/2;lon<east;lon+=lonStep){
   const dy=.225,dx=dy/Math.max(.2,Math.cos(lat*Math.PI/180));
   const tx=temp(lat,lon+dx)-temp(lat,lon-dx),ty=temp(lat+dy,lon)-temp(lat-dy,lon),g=Math.hypot(tx,ty);
   if(!Number.isFinite(g)||g<3)continue;
   const nx=tx/g,ny=ty/g,latA=lat-ny*dy,lonA=lon-nx*dx,latB=lat+ny*dy,lonB=lon+nx*dx;
   const convergence=(u(latA,lonA)-u(latB,lonB))*nx+(v(latA,lonA)-v(latB,lonB))*ny;
   if(!Number.isFinite(convergence)||convergence<2)continue;
   const half=.46*Math.min(latStep,lonStep*Math.cos(lat*Math.PI/180));
   const x=-ny*half/Math.max(.2,Math.cos(lat*Math.PI/180)),y=nx*half;
   features.push({type:'Feature',geometry:{type:'LineString',coordinates:[[lon-x,lat-y],[lon+x,lat+y]]},properties:{_forecastBoundary:true,_stroke:'#ffe17d',_label:'',gradientCPer50km:g,convergenceMs:convergence}});
  }
 }
 return {type:'FeatureCollection',features};
}
