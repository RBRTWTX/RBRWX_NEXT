/** Output-relative broadcast dimensions. Geometry and valid times are never modified. */
export function surfaceMetrics(width:number,height:number,zoom:number){
 const short=Math.max(1,Math.min(width,height));
 const scale=Math.max(.45, Math.min(2.8,short/1080));
 const local=zoom>=6?1.12:1;
 return {line:7*scale*local,casing:3*scale,frontHalf:13*scale*local,frontHeight:21*scale*local,
   spacing:53*scale*local,pressure:66*scale*local,pressureLabel:24*scale*local,
   pressureOffset:26*scale*local,labelStroke:3.5*scale,dash:22*scale,gap:14*scale};
}
