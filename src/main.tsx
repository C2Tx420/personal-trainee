import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { AuthGate } from './auth/AuthGate';
import { queryClient } from './data/queries';
import { startSwUpdates } from './lib/sw-update';
import '@fontsource/barlow-condensed/700.css';
import './index.css';
import { getLocale } from './i18n';
import { router } from './router';
import { ToastProvider } from './ui/toast';

document.documentElement.lang = getLocale();
startSwUpdates();

// A screen's chunk from the previous release was purged (old page still open after a deploy)
// → reload once into the new release instead of showing a broken screen.
window.addEventListener('vite:preloadError', (e) => {
  const key = 'pt:chunk-reload';
  try {
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 10_000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    /* private mode — reload anyway */
  }
  e.preventDefault();
  location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthGate>
          <RouterProvider router={router} />
        </AuthGate>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
