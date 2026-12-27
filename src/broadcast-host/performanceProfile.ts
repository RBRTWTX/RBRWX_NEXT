export const PROFILE_INTERVAL_MS=15000;
export const PROFILE_LIMIT=2880; // 12 hours of samples at 15 second intervals
export const NATIVE_FIELDS=['cpuPercent','appCpuPercent','gpuPercent','appGpuPercent','memoryTotalBytes','memoryUsedBytes','appMemoryBytes','processCount'] as const;
export type NativeSample=Record<typeof NATIVE_FIELDS[number],number|null>;
export function normalizeNativeSample(value:unknown):NativeSample{
 const input=value&&typeof value==='object'?value as Record<string,unknown>:{};
 return Object.fromEntries(NATIVE_FIELDS.map(key=>{const n=input[key];return [key,typeof n==='number'&&Number.isFinite(n)&&n>=0&&(!key.endsWith('Percent')||n<=100)?n:null];})) as NativeSample;
}
export const emptyNativeSample=()=>normalizeNativeSample(null);
export type ProfileSample={time:string;scene:string;mapHealth:string;visible:boolean;fps:number|null;frameMs:number|null;longTasks:number|null;jsHeapBytes:number|null;assetCacheBytes:number;native:NativeSample;nativeTime:string|null;nativeStatus:string};
export function profileCsv(samples:readonly ProfileSample[]):string{
 const columns=['time','scene','mapHealth','visible','fps','frameMs','longTasks','jsHeapBytes','assetCacheBytes','nativeTime','nativeStatus',...NATIVE_FIELDS] as const;
 const cell=(value:unknown)=>{let v=value==null?'':String(value);if(typeof value==='string'&&/^[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"';};
 return [columns.join(','),...samples.map(s=>columns.map(k=>cell(k in s?s[k as keyof ProfileSample]:s.native[k as keyof NativeSample])).join(','))].join('\r\n');
}
