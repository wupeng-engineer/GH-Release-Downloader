import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/desktop.css';
import App from './App';
import { getBridge } from './platform/bridge';

document.documentElement.dataset.platform = getBridge().platform;

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
