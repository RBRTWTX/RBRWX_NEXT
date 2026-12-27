export type BatchSize={name:string;width:number;height:number};
export type BatchResult={size:BatchSize;status:'saved'|'failed';message:string};
export const batchSizeKey=(size:BatchSize)=>size.width+'x'+size.height;
/** Each size is rendered serially; one failed output doesn't stop subsequent
 * sizes, and cancellation occurs between files, never during a native write. */
export async function runBatchExport(sizes:readonly BatchSize[],render:(size:BatchSize)=>Promise<string>,cancelled:()=>boolean,report:(result:BatchResult)=>void){
 const results:BatchResult[]=[],seen=new Set<string>();
 for(const size of sizes){
  if(cancelled())break;
  const key=batchSizeKey(size);if(seen.has(key))continue;seen.add(key);
  let result:BatchResult;
  try{result={size,status:'saved',message:await render(size)};}
  catch(e){result={size,status:'failed',message:e instanceof Error?e.message:String(e)};}
  results.push(result);report(result);
 }
 return results;
}
export function settleExportLayout():Promise<void>{
 return new Promise((resolve,reject)=>{
  let id=0,count=0;const timeout=setTimeout(()=>{cancelAnimationFrame(id);reject(Error('Export preview did not settle. Keep the window visible.'));},4000);
  const tick=()=>{if(++count===4){clearTimeout(timeout);resolve();}else id=requestAnimationFrame(tick);};
  id=requestAnimationFrame(tick);
 });
}
