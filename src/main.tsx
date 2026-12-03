import {Capacitor} from '@capacitor/core';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {initTapFeedback} from './utils/tapFeedback';

if (!Capacitor.isNativePlatform()) {
  registerSW({immediate: true});
}

initTapFeedback();

const rootEl = document.getElementById('root')!;
rootEl.dataset.mounted = 'true';
createRoot(rootEl).render(<App />);
