import type { MouseEvent } from 'react';
import { store, useAppState } from '../state/store';
import { APP_VERSION, APP_VERSION_CODE } from '../state/settings';
import { formatDateTime } from '../lib/format';
import { latestMirrorTestAt } from '../lib/mirror';
import { AppLogo, Icon } from './Icon';

type NavKey = 'home' | 'discover' | 'downloads' | 'settings' | 'favorites' | 'subscriptions';

interface WindowBridge {
  minimize?: () => void;
  maximize?: () => void;
  close?: () => void;
}

function getWindowBridge(): WindowBridge | undefined {
  return (globalThis as { ghrd?: { window?: WindowBridge } }).ghrd?.window;
}

export function DskTitlebar({ crumb, back }: { crumb: string; back?: { label?: string; onClick: () => void } }) {
  const win = getWindowBridge();
  return (
    <header className="dsk-titlebar" data-tauri-drag-region="deep">
      <div className="dsk-brand">
        <span className="dsk-brand-mark" aria-hidden="true"><AppLogo size={22} /></span>
        <span className="dsk-brand-name">GH Release Downloader</span>
        <span className="dsk-brand-ver">v{APP_VERSION}</span>
      </div>
      <div className="dsk-crumb">
        {back ? (
          <button
            className="dsk-back"
            type="button"
            aria-label={back.label ?? '返回'}
            title={back.label ?? '返回'}
            onClick={back.onClick}
          >
            <Icon name="chevron-left" size={16} />
          </button>
        ) : null}
        <span>{crumb}</span>
      </div>
      <div className="winctl" aria-label="窗口控制">
        <button className="wctl wctl--min" type="button" aria-label="最小化" onClick={() => win?.minimize?.()} />
        <button className="wctl wctl--max" type="button" aria-label="最大化" onClick={() => win?.maximize?.()} />
        <button className="wctl wctl--close" type="button" aria-label="关闭" onClick={() => win?.close?.()} />
      </div>
    </header>
  );
}

export function DskSidebar({ active }: { active: NavKey }) {
  const { host, tasks, settings, favorites, subscriptions, update } = useAppState();
  const queued = tasks.filter((t) => ['queued', 'running', 'paused', 'verifying', 'verify-pending'].includes(t.status)).length;
  const mirrors = store.getMirrors();
  const preferred = mirrors.find((m) => m.id === settings.fixedMirror) ?? mirrors[0];
  const latestTest = latestMirrorTestAt(mirrors);
  const latency = preferred?.latencyMs ?? 0;
  const hasLatency = Boolean(preferred && preferred.lastTestOk === true);
  const activeSegments = hasLatency ? (latency < 200 ? 10 : latency < 400 ? 8 : 6) : 0;
  const preferredLabel = preferred?.lastTestOk === false
    ? '不可用'
    : hasLatency
      ? `${latency} ms`
      : '未测速';
  const subUpdates = subscriptions.filter((s) => s.hasUpdate && s.ignoredTag !== s.latestTag).length;

  const go = (path: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    store.navigate(path);
  };
  const setHost = (next: 'github' | 'gitee') => {
    if (next === host) return;
    store.setHost(next);
    store.pushToast(`已切换到 ${next === 'github' ? 'GitHub' : 'Gitee'} 主机`, 'info');
  };

  return (
    <aside className="dsk-sidebar" data-active={active}>
      <div className="dsk-host">
        <span className="dsk-host-label">查询主机</span>
        <span className="seg dsk-seg" role="group" aria-label="查询主机">
          <span
            className={host === 'github' ? 'is-on' : ''}
            role="button"
            tabIndex={0}
            onClick={() => setHost('github')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setHost('github'); }}
          >GitHub</span>
          <span
            className={host === 'gitee' ? 'is-on' : ''}
            role="button"
            tabIndex={0}
            onClick={() => setHost('gitee')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setHost('gitee'); }}
          >Gitee</span>
        </span>
      </div>

      <nav className="dsk-nav" aria-label="主导航">
        <span className="dsk-group">工作台</span>
        <a href="#/home" data-nav="home" onClick={go('/home')}>
          <Icon name="home" size={24} /><span>首页</span><kbd>Ctrl 1</kbd>
        </a>
        <a href="#/discover" data-nav="discover" onClick={go('/discover')}>
          <Icon name="compass" size={24} /><span>发现</span><kbd>Ctrl 2</kbd>
        </a>
        <span className="dsk-group">传输</span>
        <a href="#/downloads" data-nav="downloads" onClick={go('/downloads')}>
          <Icon name="download" size={24} /><span>下载</span>
          {queued > 0 ? <span className="dsk-badge">{queued}</span> : null}
        </a>
        <a href="#/settings?section=download" data-nav="settings" onClick={go('/settings?section=download')}>
          <Icon name="settings" size={24} /><span>设置</span><kbd>Ctrl ,</kbd>
        </a>
        <span className="dsk-group">我的</span>
        <a
          href="#/favorites"
          data-nav="favorites"
          onClick={go('/favorites')}
        >
          <Icon name="star" size={24} /><span>收藏</span>
          {favorites.length > 0 ? <span className="dsk-badge">{favorites.length}</span> : null}
        </a>
        <a
          href="#/subscriptions"
          data-nav="subscriptions"
          onClick={go('/subscriptions')}
        >
          <Icon name="bell" size={24} /><span>订阅</span>
          {subUpdates > 0 ? <span className="dsk-badge">{subUpdates}</span> : null}
        </a>
      </nav>

      <div className="dsk-side-foot">
        <div className="dsk-line-card">
          <div className="dsk-line-top">
            <span className="dsk-live"><i />{latestTest ? '线路池已测速' : '线路池未测速'}</span>
            <span className="mono">{mirrors.length} 条</span>
          </div>
          <div className="dsk-line-name">{preferred?.name ?? 'GH-Proxy'} <span>{preferredLabel}</span></div>
          <div className="dsk-line-track">
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} style={i >= activeSegments ? { background: 'var(--color-line-strong)' } : undefined} />
            ))}
          </div>
          <span className="dsk-line-sub">自动选路 · {latestTest ? `最近测速 ${formatDateTime(latestTest)}` : '尚未测速'}</span>
        </div>
        <div className="dsk-side-ver">
          <span>版本 v{APP_VERSION} ({APP_VERSION_CODE})</span>
          <button className="dsk-check" type="button" disabled={update.phase === 'checking'} onClick={() => void store.checkAppUpdate({ manual: true })}>{update.phase === 'checking' ? '检查中…' : '检查更新'}</button>
        </div>
      </div>
    </aside>
  );
}

export function DskStatusbar({ left, right }: { left: string; right?: string }) {
  const { tasks } = useAppState();
  const queued = tasks.filter((t) => ['queued', 'running', 'paused', 'verifying', 'verify-pending'].includes(t.status)).length;
  return (
    <footer className="dsk-statusbar">
      <span className="dsk-st-left">{left}</span>
      <span className="dsk-st-right">
        {right ? `${right} · ` : `v${APP_VERSION} (${APP_VERSION_CODE}) · `}
        <a
          href="#/downloads"
          className="dsk-st-link"
          onClick={(e) => { e.preventDefault(); store.navigate('/downloads'); }}
        >下载队列 {queued}</a>
      </span>
    </footer>
  );
}
