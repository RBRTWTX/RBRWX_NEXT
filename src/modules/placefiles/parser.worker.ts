import {parsePlacefile,parseGeoJson,parseCsv} from './parser';
import type {SourceFormat} from './model';
self.onmessage=(event:MessageEvent<{format:SourceFormat;text:string}>)=>{try{const {format,text}=event.data;self.postMessage({data:(format==='geojson'?parseGeoJson:format==='csv'?parseCsv:parsePlacefile)(text)});}catch(e){self.postMessage({error:String(e)});}};
