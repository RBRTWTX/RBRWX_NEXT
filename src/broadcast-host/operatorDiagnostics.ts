/** Local bounded diagnostics; never sends telemetry or rewrites weather data. */
export type DiagnosticEvent={at:string;source:string;message:string;count:number};
const events:DiagnosticEvent[]=[];
const MAX_EVENTS=60;
export function recordOperatorIssue(source:string,error:unknown){
 const message=(error instanceof Error?error.message:String(error)).replace(/https?:\/\/[^\s]+/g,'[remote address]').slice(0,600);
 const last=events.at(-1);
 if(last?.source===source&&last.message===message){last.count++;last.at=new Date().toISOString();return;}
 events.push({at:new Date().toISOString(),source:source.slice(0,60),message,count:1});if(events.length>MAX_EVENTS)events.shift();
}
export function diagnosticEvents(){return events.map(e=>({...e}));}
export function clearDiagnosticEvents(){events.length=0;}
export function installOperatorDiagnostics(){
 const error=(e:ErrorEvent)=>recordOperatorIssue('Window error',e.error??e.message);
 const rejection=(e:PromiseRejectionEvent)=>recordOperatorIssue('Unhandled request',e.reason);
 window.addEventListener('error',error);window.addEventListener('unhandledrejection',rejection);
 return()=>{window.removeEventListener('error',error);window.removeEventListener('unhandledrejection',rejection);};
}
