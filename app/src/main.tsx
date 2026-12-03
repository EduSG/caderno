import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/400-italic.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installErrorCapture } from './lib/errlog';
import { BrowserRouter } from 'react-router-dom';
import { queryClient } from './api/queries';
import { App } from './App';
import { openLinksExternally } from './lib/desktop';
import './styles/base.css';
import './styles/screens.css';
import './styles/editor.css';
import './styles/planner.css';
import './styles/anim.css';
import './styles/identity.css';
import './styles/motion.css';
import { initAppearance } from './lib/theme';
import { isDesktop, isMobileApp } from './api/client';

openLinksExternally();
initAppearance();
if (isDesktop && !isMobileApp) document.documentElement.dataset.desktop = '';
if (isMobileApp) document.documentElement.dataset.mobileApp = '';

installErrorCapture();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
