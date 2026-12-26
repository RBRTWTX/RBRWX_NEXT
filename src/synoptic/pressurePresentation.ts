/** Pressure symbols use a local geographic tangent, not a screen-space tilt. */
export type PressureKind='H'|'L';
export type PressureStyle={high:string;low:string;scale:number;alignment:'map'|'viewport'};
export const DEFAULT_PRESSURE_STYLE:PressureStyle={high:'high-disc',low:'low-disc',scale:1,alignment:'map'};
const high=['high-disc','high-white','letter'],low=['low-disc','low-metal','low-white','letter'];
const custom=(v:unknown):v is string=>typeof v==='string'&&/^asset:(?:managed\/(?:general|pressure|weather|alerts|logos|backgrounds|graphics)\/|(?:png|svg)\/)[^/\\]+\.(?:png|svg|webp|jpe?g)$/i.test(v)&&!v.includes('..');
export function normalizePressureStyle(value?:Partial<PressureStyle>|null):PressureStyle{
 return {high:(high.includes(value?.high??'')||custom(value?.high))?value!.high!:DEFAULT_PRESSURE_STYLE.high,
 low:(low.includes(value?.low??'')||custom(value?.low))?value!.low!:DEFAULT_PRESSURE_STYLE.low,
 scale:typeof value?.scale==='number'&&Number.isFinite(value.scale)?Math.max(.5,Math.min(1.8,value.scale)):1,
 alignment:value?.alignment==='viewport'?'viewport':'map'};
}
export function pressureDiameter(width:number,height:number,zoom:number,scale=1){
 const output=Math.max(.45,Math.min(2.8,Math.min(width,height)/1080));
 const z=Number.isFinite(zoom)?zoom:3.6;
 return 96*output*Math.max(.88,Math.min(1.42,1+(z-3.6)*.065))*normalizePressureStyle({scale}).scale;
}
type Pixel={x:number;y:number};
type Coordinate=[number,number];
type Project=(p:Coordinate)=>Pixel;
type Unproject=(p:Pixel)=>{lng:number;lat:number};
export type PressureBasis={a:number;b:number;c:number;d:number};
/** Equal-distance east and south samples approximate the local map plane.
 * Normalizing both axes by the same length preserves shear/foreshortening,
 * while the broadcast size remains bounded even near the horizon. */
export function pressureBasis(project:Project,position:Coordinate,zoom:number):PressureBasis|null{
 const [lon,lat]=position;
 if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lat)>=89.9)return null;
 const step=Math.max(.00001,Math.min(.02,.01*2**(3.6-zoom)));
 const east=step/Math.max(.002,Math.cos(lat*Math.PI/180));
 const l=project([lon-east,lat]),r=project([lon+east,lat]),n=project([lon,lat+step]),s=project([lon,lat-step]);
 const a=r.x-l.x,b=r.y-l.y,c=s.x-n.x,d=s.y-n.y;
 const unit=Math.max(Math.hypot(a,b),Math.hypot(c,d));
 if(!Number.isFinite(unit)||unit<1e-8)return null;
 const basis={a:a/unit,b:b/unit,c:c/unit,d:d/unit};
 // Reversed/degenerate tangent indicates a hidden or practically edge-on surface.
 if(!Object.values(basis).every(Number.isFinite)||basis.a*basis.d-basis.b*basis.c<.015)return null;
 return basis;
}
/** Globe projection can project points on the far hemisphere to an apparently
 * valid pixel. Round-trip the center against the actual visible map surface. */
export function visiblePressureCenter(position:Coordinate,center:Pixel,unproject:Unproject){
 if(!Number.isFinite(center.x)||!Number.isFinite(center.y))return false;
 const back=unproject(center);
 if(!Number.isFinite(back.lng)||!Number.isFinite(back.lat))return false;
 const lngDelta=((back.lng-position[0]+540)%360+360)%360-180;
 return Math.abs(lngDelta)*Math.max(.01,Math.cos(position[1]*Math.PI/180))<.15&&Math.abs(back.lat-position[1])<.15;
}
export function pressureLabelOffset(basis:PressureBasis,diameter:number,labelSize:number){
 return diameter/2*(Math.abs(basis.b)+Math.abs(basis.d))+labelSize*.9;
}
/** The original encoded pixels are unchanged. Fit visible alpha bounds to a
 * centered, equal-sized square, retaining full source canvas and aspect ratio. */
export function pressureImageBounds(dimensions:readonly[number,number],bounds:readonly[number,number,number,number],diameter:number){
 const [w,h]=dimensions,[l,t,r,b]=bounds,k=diameter/Math.max(r-l,b-t);
 return {x:-(l+r)/2*k,y:-(t+b)/2*k,width:w*k,height:h*k};
}
type PressurePlacement={id:string;center:Pixel;basis:PressureBasis;diameter:number;label:string;labelSize:number};
type Rect={left:number;right:number;top:number;bottom:number};
const overlaps=(a:Rect,b:Rect)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
/** Prefer below the center. Near another pressure symbol, use above or sides.
 * Nothing changes the observed coordinates or pressure readings. */
export function pressureLabelPositions(items:PressurePlacement[],width:number,height:number){
 const occupied:Rect[]=items.map(({center,basis,diameter})=>{
  const halfW=diameter/2*(Math.abs(basis.a)+Math.abs(basis.c)),halfH=diameter/2*(Math.abs(basis.b)+Math.abs(basis.d));
  return {left:center.x-halfW,right:center.x+halfW,top:center.y-halfH,bottom:center.y+halfH};
 });
 const labels:Rect[]=[],positions=new Map<string,Pixel>();
 for(let i=0;i<items.length;i++){
  const {id,center,basis,diameter,label,labelSize}=items[i];if(!label)continue;
  const box=occupied[i],halfText=Math.max(labelSize*.38,label.length*labelSize*.33),gap=labelSize*.24;
  const below={x:center.x,y:center.y+pressureLabelOffset(basis,diameter,labelSize)+gap};
  const candidates=[below,{x:center.x,y:box.top-gap-labelSize*.26},{x:box.right+gap+halfText,y:center.y+labelSize*.32},{x:box.left-gap-halfText,y:center.y+labelSize*.32}];
  let best=below,bestRect:Rect|undefined,bestScore=Infinity;
  for(const point of candidates){
   const rect={left:point.x-halfText,right:point.x+halfText,top:point.y-labelSize*.86,bottom:point.y+labelSize*.23};
   const inFrame=rect.left>=0&&rect.right<=width&&rect.top>=0&&rect.bottom<=height;
   const score=occupied.filter(o=>overlaps(o,rect)).length*8+labels.filter(o=>overlaps(o,rect)).length*6+(inFrame?0:3);
   if(score<bestScore){bestScore=score;best=point;bestRect=rect;}if(score===0)break;
  }
  if(bestRect)labels.push(bestRect);
  positions.set(id,{x:best.x-center.x,y:best.y-center.y});
 }
 return positions;
}

/** Reduce only crowded pressure artwork; never move the geographic anchor. */
export function fitPressureDensity<T extends PressurePlacement>(items:T[]):T[]{
 return items.map(item=>{
  const distances=items.filter(other=>other.id!==item.id).map(other=>Math.hypot(item.center.x-other.center.x,item.center.y-other.center.y));
  const nearest=Math.min(Infinity,...distances);
  // Keep ordinary H/L pairs broadcast-sized. Only tightly clustered groups
  // get a stronger reduction, bounded to retain recognizability.
  const crowded=distances.filter(distance=>distance<item.diameter*.85).length>=2;
  const diameter=Math.min(item.diameter,Math.max(item.diameter*(crowded?.75:.96),nearest*.84));
  return {...item,diameter};
 });
}
