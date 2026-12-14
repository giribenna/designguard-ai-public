import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { loadAll } from './lib/store';

loadAll();

// Cache the app so it opens and works with no internet connection after the first visit.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // When a new version is published, switch to it straight away instead of waiting until every tab is closed.
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    const activate = (w: ServiceWorker | null) => w?.postMessage('skip-waiting');
    activate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') activate(w); });
    });
    reg.update().catch(() => undefined);
  }).catch(() => undefined));
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
