import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource-variable/reem-kufi';
import '@fontsource-variable/unbounded';
import '@fontsource-variable/jetbrains-mono';
import App from './App';
import './index.css';
import { DIR, LANG } from './studio/lang';

Object.assign(document.documentElement, { lang: LANG, dir: DIR });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
