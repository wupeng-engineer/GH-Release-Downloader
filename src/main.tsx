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

window.addEventListener('error', (event) => {
  const message = event.message || event.error?.message || '未知脚本错误';
  const reason = event.error instanceof Error ? event.error : null;
  const stack = reason?.stack
    || [event.filename, event.lineno ? `${event.lineno}:${event.colno}` : ''].filter(Boolean).join(' ');
  store.addLog('e', 'Crash', `前端未捕获异常 · ${message}`, stack || undefined);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const message = reason instanceof Error ? reason.message : String(reason ?? '未知 Promise 错误');
  const stack = reason instanceof Error ? reason.stack : undefined;
  store.addLog('e', 'Crash', `未处理的 Promise 拒绝 · ${message}`, stack);
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
