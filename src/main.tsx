import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  try {
    registerSW({ immediate: true });
  } catch {
    // ignore SW registration failure in non-SW environments
  }
}

createRoot(document.getElementById('root')!).render(<App />);
