import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { LabProvider, host, loadSaved } from './state';

function start(hot: unknown): void {
  createRoot(document.getElementById('root')!).render(
    <LabProvider saved={loadSaved(hot)}>
      <App />
    </LabProvider>,
  );
}

if (host?.hot?.ready) host.hot.ready(start);
else start(host?.hot?.data);
