import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Service worker ready for offline cache
    },
    onRegisterError() {
      // Ignore registration fallback errors in restricted contexts
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
