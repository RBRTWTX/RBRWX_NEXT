import React from 'react';
import ReactDOM from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { WorkspaceErrorBoundary } from './broadcast-host/WorkspaceErrorBoundary';
import { installOperatorDiagnostics } from './broadcast-host/operatorDiagnostics';

installOperatorDiagnostics();
import { RbrwxBroadcastWorkspace } from './broadcast-host/RbrwxBroadcastWorkspace';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceErrorBoundary><RbrwxBroadcastWorkspace /></WorkspaceErrorBoundary>
  </React.StrictMode>,
);
