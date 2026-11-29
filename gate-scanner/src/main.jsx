import React from 'react';
import { createRoot } from 'react-dom/client';
// The Gate Scanner's own console stylesheet (bundled font: no network access).
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import App from './App.jsx';
import { applyTheme, readTheme } from './lib/theme.js';
import ErrorBoundary from './ErrorBoundary.jsx';

// Saved choice (Light / Dark), otherwise follow the Windows light / dark setting.
const dark = window.matchMedia('(prefers-color-scheme: dark)');
applyTheme(readTheme());
dark.addEventListener('change', () => applyTheme(readTheme()));

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
