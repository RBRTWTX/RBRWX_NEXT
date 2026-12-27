import type {Geometry,Position} from 'geojson';
import {MAX_BYTES,MAX_FEATURES,MAX_VERTICES,clamp,defaultProps,emptyCollection,feature,validPosition,type ParsedOverlay,type OverlayProps,type IconSheet} from './model';
/** GR-compatible core; never interprets markup or executes statements. */
export function csvFields(line:string):string[]{
 const parts:string[]=[];let field='',quoted=false;
 for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){parts.push(field.trim());field='';}else if(c==='\\'&&quoted&&line[i+1]==='n'){field+='\n';i++;}else field+=c;}
 if(quoted)throw Error('Unclosed quoted field');parts.push(field.trim());return parts;
}
const number=(v:string|undefined)=>v?.trim()?Number(v):NaN;
const text=(s:string|undefined)=>String(s??'').slice(0,1000);
const coordinate=(lat:string,lon:string):Position=>[number(lon),number(lat)];
const color=(v:string[],fallback:OverlayProps)=>{const c=v.map(number);if(c.length<3||c.slice(0,3).some(n=>!Number.isFinite(n)||n<0||n>255)||c.length>3&&(!Number.isFinite(c[3])||c[3]<0||c[3]>255))throw Error('Invalid RGB(A) color');return {rgb:'#'+c.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join(''),alpha:c.length>3?c[3]/255:fallback.alpha};};
const time=(v:string)=>Date.parse(/T\d\d:\d\d:\d\d$/.test(v)?v+'Z':v);
const same=(a:Position,b:Position)=>a[0]===b[0]&&a[1]===b[1];
function ring(p:Position[]){if(p.length<3)throw Error('Polygon needs three vertices');return same(p[0],p.at(-1)!)?p:[...p,p[0]];}
function polygonContours(rings:Position[][]):Geometry{
 // Even/odd nesting, as in GR polygon contours. Bound the number of rings at the caller.
 const inside=(p:Position,r:Position[])=>{let hit=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
 const ancestors=rings.map((r,i)=>rings.flatMap((other,j)=>i!==j&&inside(r[0],other)?[j]:[]));
 const polygons:Position[][][]=[],owners=new Map<number,Position[][]>();
 for(let i=0;i<rings.length;i++)if(ancestors[i].length%2===0){const p=[rings[i]];polygons.push(p);owners.set(i,p);}
 for(let i=0;i<rings.length;i++)if(ancestors[i].length%2===1){const parent=ancestors[i].sort((a,b)=>ancestors[b].length-ancestors[a].length)[0];const p=owners.get(parent);if(!p)throw Error('Invalid overlapping polygon contours');p.push(rings[i]);}
 if(!polygons.length)throw Error('Invalid polygon contours');return polygons.length===1?{type:'Polygon',coordinates:polygons[0]}:{type:'MultiPolygon',coordinates:polygons};
}
function result(title:string):ParsedOverlay{return {title,refreshMs:300000,features:emptyCollection(),icons:[],warnings:[]};}
function budget(input:string){if(input.length>MAX_BYTES||new TextEncoder().encode(input).length>MAX_BYTES)throw Error('Overlay exceeds 2 MB limit');}
export function parsePlacefile(input:string):ParsedOverlay{
 budget(input);const out=result('Placefile'),fonts=new Map<number,number>(),sheets=new Map<number,IconSheet>();
 let style=defaultProps(),object:Position|null=null,skipObject=false,hsl=false,vertices=0,objectStart=0;
 let block:{kind:string;props:Partial<OverlayProps>;points:Position[];rings:Position[][];skip:boolean}|null=null;
 const warn=(line:number,msg:string)=>{if(out.warnings.length<100)out.warnings.push('Line '+line+': '+msg);};
 const add=(g:Geometry,p:Partial<OverlayProps>)=>{if(out.features.features.length>=MAX_FEATURES)throw Error('Overlay feature limit exceeded');out.features.features.push(feature(g,{...style,...p}));};
 const pos=(a:string,b:string)=>{const p=coordinate(a,b);if(!validPosition(p))throw Error('Invalid latitude/longitude');return p;};
 const point=(a:string,b:string)=>object?{position:object,offsetX:number(a),offsetY:-number(b)}:{position:pos(a,b),offsetX:0,offsetY:0};
 const lines=input.replace(/^\uFEFF/,'').split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const raw=lines[i].trim();if(!raw||raw.startsWith(';')||raw.startsWith('//'))continue;
  const match=/^([a-z][\w-]*)\s*:\s*(.*)$/i.exec(raw),op=match?.[1].toLowerCase(),value=match?.[2]??'';
  try{
   if(block){
    if(op==='end'){
     const b=block;block=null;if(b.skip)continue;
     if(b.kind==='line'){if(b.points.length<2)throw Error('Line needs two vertices');add({type:'LineString',coordinates:b.points},{...b.props,kind:'line'});}
     else if(b.kind==='triangles'){if(b.points.length%3)throw Error('Incomplete triangle');for(let j=0;j<b.points.length;j+=3)add({type:'Polygon',coordinates:[ring(b.points.slice(j,j+3))]},{...b.props,kind:'polygon'});}
     else if(b.kind==='polygon'){if(b.points.length)b.rings.push(ring(b.points));if(!b.rings.length)throw Error('Empty polygon');if(b.rings.length>64)throw Error('Too many polygon contours');add(polygonContours(b.rings),{...b.props,kind:'polygon'});}
     continue;
    }
    if(op){block.skip=true;warn(i+1,'Unexpected statement within geometry; entire block skipped');continue;}
    if(block.skip)continue;
    const a=csvFields(raw.split(/\s+;/)[0]);if(++vertices>MAX_VERTICES)throw Error('Overlay vertex limit exceeded');
    if(a.length>2){block.skip=true;warn(i+1,'Per-vertex color/texture interpolation is not supported; geometry skipped');continue;}
    const p=pos(a[0],a[1]);block.points.push(p);if(block.points.length>10000)throw Error('Single geometry exceeds 10,000 points');
    if(block.kind==='polygon'&&block.points.length>3&&same(block.points[0],p)){block.rings.push(ring(block.points));block.points=[];}
    continue;
   }
   if(!op){warn(i+1,'Unrecognized statement');continue;}
   if(skipObject){if(op==='end')skipObject=false;continue;}
   if(['line','polygon','triangles','image','scwx-imagexy'].includes(op)){
    const unsupported=!!object||hsl||op==='image'||op==='scwx-imagexy';
    if(unsupported)warn(i+1,'Unsupported composite geometry, color mode or textured image; skipped');
    const a=csvFields(value);block={kind:op,props:{...style,width:clamp(number(a[0]),1,24),detail:text(a[2])},points:[],rings:[],skip:unsupported};continue;
   }
   const a=csvFields(value);
   switch(op){
    case 'title':out.title=text(value)||'Placefile';break;
    case 'refresh':case 'refreshseconds':{const n=number(value);if(n>0&&Number.isFinite(n))out.refreshMs=clamp(n*(op==='refresh'?60000:1000),15000,3600000);else warn(i+1,'Invalid refresh interval');break;}
    case 'threshold':{const n=number(value);if(n>0)style={...style,threshold:clamp(n,1,22000)};else throw Error('Invalid threshold');break;}
    case 'color':if(!hsl)style={...style,...color(value.trim().split(/\s+/),{...style,alpha:1})};break;
    case 'hsluv':hsl=value.toLowerCase()==='true';if(hsl)warn(i+1,'HSLuv mode unsupported; drawing skipped until disabled');break;
    case 'timerange':{if(!value.trim()){style={...style,start:0,end:8.64e15};break;}const [s,e]=value.trim().split(/\s+/).map(time);if(!Number.isFinite(s)||!Number.isFinite(e)||e<=s){style={...style,start:0,end:0};throw Error('Invalid time range; subsequent features hidden');}style={...style,start:s,end:e};break;}
    case 'font':{const id=number(a[0]),size=number(a[1]);if(!Number.isInteger(id)||id<1||id>8||!Number.isFinite(size)||size<=0)throw Error('Invalid font');fonts.set(id,clamp(size,8,64));break;}
    case 'iconfile':{const [id,w,h,x,y]=a.slice(0,5).map(number);if(![id,w,h,x,y].every(Number.isInteger)||id<1||id>8||w<1||w>256||h<1||h>256||x<0||x>=w||y<0||y>=h||!a[5])throw Error('Invalid icon sheet');sheets.set(id,{id,width:w,height:h,hotX:x,hotY:y,path:a[5]});break;}
    case 'object':if(object){warn(i+1,'Nested object unsupported');skipObject=true;}else {try{objectStart=out.features.features.length;object=pos(a[0],a[1]);}catch(e){skipObject=true;throw e;}}break;
    case 'end':object=null;break;
    case 'place':case 'text':{if(hsl)break;const p=point(a[0],a[1]);if(!Number.isFinite(p.offsetX)||!Number.isFinite(p.offsetY))throw Error('Invalid pixel offset');const label=text(op==='text'?a[3]:a.slice(2).join(','));if(!label)break;
     add({type:'Point',coordinates:p.position},{kind:'text',label,detail:op==='text'?text(a[4]):label,size:op==='text'?fonts.get(number(a[2]))??16:16,offsetX:clamp(p.offsetX,-500,500),offsetY:clamp(p.offsetY,-500,500)});break;}
    case 'icon':{if(hsl)break;const p=point(a[0],a[1]),angle=number(a[2]),sheet=number(a[3]),index=number(a[4]);if(![p.offsetX,p.offsetY,angle].every(Number.isFinite)||!Number.isInteger(sheet)||sheet<1||sheet>8||!Number.isInteger(index)||index<1||index>65536)throw Error('Invalid icon');add({type:'Point',coordinates:p.position},{kind:'icon',icon:sheet+':'+index,angle:angle%360,detail:text(a[5]),offsetX:clamp(p.offsetX,-500,500),offsetY:clamp(p.offsetY,-500,500)});break;}
    default:warn(i+1,'Unsupported '+op+' statement');break;
   }
  }catch(e){const msg=e instanceof Error?e.message:String(e);if(msg.includes('limit exceeded'))throw e;if(block)block.skip=true;warn(i+1,msg);}
 }
 if(block)warn(lines.length,'Unclosed geometry omitted');if(object||skipObject){if(object)out.features.features.splice(objectStart);warn(lines.length,'Unclosed object block omitted');}
 out.icons=[...sheets.values()];return out;
}
/** Geographic imports use a strict geometry allowlist with no arbitrary style,
 * remote resource loading, HTML or executable values. */
export function parseGeoJson(input:string):ParsedOverlay{
 budget(input);const out=result('GeoJSON'),root=JSON.parse(input);
 const items=root?.type==='FeatureCollection'?root.features:root?.type==='Feature'?[root]:[{geometry:root,properties:{}}];if(!Array.isArray(items)||items.length>MAX_FEATURES)throw Error('Invalid or oversized GeoJSON');
 let vertices=0;
 const point=(p:unknown):Position=>{if(!Array.isArray(p)||typeof p[0]!=='number'||typeof p[1]!=='number'||!validPosition(p))throw Error('Invalid coordinate');if(++vertices>MAX_VERTICES)throw Error('Overlay vertex limit exceeded');return p.slice(0,2);};
 const positions=(p:unknown)=>{if(!Array.isArray(p))throw Error('Invalid geometry');return p.map(point);};
 for(const item of items){try{
  const g=item?.geometry,p=item?.properties??{};let geometry:Geometry;
  switch(g?.type){case 'Point':geometry={type:'Point',coordinates:point(g.coordinates)};break;
  case 'MultiPoint':geometry={type:'MultiPoint',coordinates:positions(g.coordinates)};break;
  case 'LineString':geometry={type:'LineString',coordinates:positions(g.coordinates)};if(geometry.coordinates.length<2)throw Error('Line needs two points');break;
  case 'MultiLineString':geometry={type:'MultiLineString',coordinates:g.coordinates.map(positions)};if(geometry.coordinates.some(l=>l.length<2))throw Error('Line needs two points');break;
  case 'Polygon':geometry={type:'Polygon',coordinates:g.coordinates.map((r:unknown)=>ring(positions(r)))};break;
  case 'MultiPolygon':geometry={type:'MultiPolygon',coordinates:g.coordinates.map((poly:unknown[])=>poly.map(r=>ring(positions(r))))};break;
  default:throw Error('Unsupported GeoJSON geometry');}
  const kind=geometry.type.includes('Polygon')?'polygon':geometry.type.includes('LineString')?'line':p.name||p.label?'text':'point';
  const rgb=typeof p.color==='string'&&/^#[0-9a-f]{6}$/i.test(p.color)?p.color:'#72c8ed';
  out.features.features.push(feature(geometry,{kind,rgb,alpha:kind==='polygon'?.45:1,label:text(p.name??p.label),detail:text(p.description??p.name??p.label),threshold:22000}));
 }catch(e){if(String(e).includes('limit exceeded'))throw e;if(out.warnings.length<100)out.warnings.push('Feature skipped: '+String(e));}}
 return out;
}
export function parseCsv(input:string):ParsedOverlay{
 budget(input);const out=result('CSV'),rows=input.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim());const cols=csvFields(rows.shift()??'').map(s=>s.toLowerCase());
 const lat=cols.findIndex(s=>['lat','latitude'].includes(s)),lon=cols.findIndex(s=>['lon','lng','longitude'].includes(s)),label=cols.findIndex(s=>['label','name','text','value'].includes(s)),detail=cols.findIndex(s=>['description','detail','hover'].includes(s));
 if(lat<0||lon<0)throw Error('CSV requires latitude and longitude columns');if(rows.length>MAX_FEATURES)throw Error('Overlay feature limit exceeded');
 for(const [i,row] of rows.entries()){try{const a=csvFields(row),p=coordinate(a[lat],a[lon]);if(!validPosition(p))throw Error('Invalid coordinate');const name=text(a[label]);out.features.features.push(feature({type:'Point',coordinates:p},{kind:name?'text':'point',rgb:'#72c8ed',label:name,detail:text(a[detail]??name),threshold:22000}));}catch(e){if(out.warnings.length<100)out.warnings.push('Row '+(i+2)+': '+String(e));}}
 return out;
}
