import { createRoot } from 'react-dom/client';
import { App } from './App';
import { desktop, readStartupInit } from './bridge';
import { prefetchStartupDocument } from './document-session';
import { startWorkspaceLoad } from './workspace-loader';
import './shell.css';

if (readStartupInit()?.hasStartupDocument !== false) {
  prefetchStartupDocument(desktop);
}

// Begin loading the editor chunk immediately without React.lazy Suspense throttling.
void startWorkspaceLoad().catch(() => undefined);

createRoot(document.getElementById('root')!).render(<App />);
