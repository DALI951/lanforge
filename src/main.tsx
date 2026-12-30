import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/app.css';

async function start(): Promise<void> {
  if (import.meta.env.DEV && !window.lanforge) {
    const { installDevPreviewMock } = await import('./devPreviewMock');
    installDevPreviewMock();
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
