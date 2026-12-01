import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .register('/dev-sw.js?dev-sw', {scope: '/', type: 'classic'})
      .catch(() => {
        // Ignore dev service worker registration fallback error
      });
  } else {
    registerSW({
      immediate: true,
      onOfflineReady() {
        // Service worker ready for offline cache
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
