import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/desktop.css';
import App from './App';
import { getBridge } from './platform/bridge';
import { store } from './state/store';

document.documentElement.dataset.platform = getBridge().platform;

// Android 原生返回键/返回手势通过此事件交给前端优先消费。
window.addEventListener('ghrd:back', (event) => {
  if (store.handleBackGesture()) event.preventDefault();
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
