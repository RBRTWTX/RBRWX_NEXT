/** Editor-only geometry operations. Position changes never affect a layer's
 * size, data binding, or styling. All coordinates are relative percentages. */
export const ALIGNMENTS=[['left','Left'],['center','Center horizontally'],['right','Right'],['top','Top'],['middle','Center vertically'],['bottom','Bottom']] as const;
export type Alignment=typeof ALIGNMENTS[number][0];
export function alignBox<T extends {x:number;y:number;w:number;h:number}>(box:T,alignment:Alignment,inset=0):T{
 const xMax=Math.max(0,100-box.w),yMax=Math.max(0,100-box.h);
 const xInset=Math.max(0,Math.min(xMax/2,inset)),yInset=Math.max(0,Math.min(yMax/2,inset));
 const next={...box};
 if(alignment==='left')next.x=xInset;else if(alignment==='center')next.x=xMax/2;else if(alignment==='right')next.x=xMax-xInset;
 else if(alignment==='top')next.y=yInset;else if(alignment==='middle')next.y=yMax/2;else if(alignment==='bottom')next.y=yMax-yInset;
 return next;
}
