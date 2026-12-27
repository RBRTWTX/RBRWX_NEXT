import {ConfigurationControls} from './WorkspaceSettings';
import {Component,type ReactNode} from 'react';
import {recordOperatorIssue} from './operatorDiagnostics';
import {flushScenePersistence} from '../broadcast-graphics/sceneDocuments';
export class WorkspaceErrorBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:Error){recordOperatorIssue('Workspace renderer',error);}
 render(){
  if(!this.state.failed)return this.props.children;
  if((window as Window&{__RBRWX_CANVAS__?:boolean}).__RBRWX_CANVAS__)return <div style={{background:'#111',width:'100%',height:'100%'}}/>;
  return <main className="workspace-recovery"><div><h1>RBRWX NEXT needs to restart</h1><p>The workspace renderer encountered an error. No new weather output will be shown until the application reloads.</p><button onClick={()=>{flushScenePersistence();window.location.reload();}}>Reload workspace</button><details><summary>Recover configuration</summary><ConfigurationControls/></details></div></main>;
 }
}
