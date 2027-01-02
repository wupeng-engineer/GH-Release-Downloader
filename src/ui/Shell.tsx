import type { ReactNode } from 'react';
import type { Repo, TaskStatus } from '../lib/types';
import { AppLogo, Icon } from './Icon';
import { RepoAvatar } from './RepoAvatar';
import { store, useAppState } from '../state/store';

export const ACTIVE_TASK_STATUS: TaskStatus[] = ['queued', 'running', 'paused', 'verifying', 'verify-pending'];

export function AppStatusBar() {
  // 真实设备已有系统状态栏，这里只保留顶部安全区占位。
  return <div className="statusbar" aria-hidden="true" />;
}

export interface TopBarProps {
  title: string;
  eyebrow?: string;
  right?: ReactNode;
}

export function AppTopBar({ title, eyebrow = 'GITHUB / GITEE', right }: TopBarProps) {
  return (
    <header className="topbar">
      <button className="brand" type="button" onClick={() => store.navigate('/home')} style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left' }}>
        <span className="brand-mark" aria-hidden="true">
          <AppLogo size={36} />
        </span>
        <span className="brand-text">
          <span className="brand-name">{title}</span>
          <span className="brand-sub">{eyebrow}</span>
        </span>
      </button>
      <div className="topbar-actions">{right}</div>
    </header>
  );
}

export function AppNav() {
  const { route, tasks } = useAppState();
  const active = route === 'detail' || route === 'owner' ? 'home'
    : route === 'settings-download' || route === 'settings-about' ? 'settings'
      : route === 'desktop-code' ? 'home'
        : route === 'favorites' || route === 'subscriptions' ? 'home'
          : route;
  const badge = tasks.filter((t) => ACTIVE_TASK_STATUS.includes(t.status)).length;
  const items: { nav: string; label: string; icon: string; path: string }[] = [
    { nav: 'home', label: '首页', icon: 'home', path: '/home' },
    { nav: 'discover', label: '发现', icon: 'compass', path: '/discover' },
    { nav: 'downloads', label: '下载', icon: 'download', path: '/downloads' },
    { nav: 'settings', label: '设置', icon: 'settings', path: '/settings' },
  ];
  return (
    <nav className="app-nav" aria-label="主导航">
      {items.map((it) => (
        <a
          key={it.nav}
          href={`#${it.path}`}
          data-nav={it.nav}
          aria-label={it.label}
          aria-current={active === it.nav ? 'page' : undefined}
          className={active === it.nav ? 'is-on' : undefined}
          onClick={(e) => { e.preventDefault(); store.navigate(it.path); }}
        >
          <Icon name={it.icon} size={24} />
          <span>{it.label}</span>
          {it.nav === 'downloads' && badge > 0 ? <span className="nav-badge">{badge}</span> : null}
        </a>
      ))}
      <span className="home-bar" aria-hidden="true" />
    </nav>
  );
}

export interface RepoRowProps {
  repo: Pick<Repo, 'host' | 'owner' | 'name' | 'desc' | 'starsText' | 'language' | 'latestVersion' | 'platformText' | 'icon' | 'avatarUrl'>;
  rank?: string;
  href?: string;
  showDesc?: boolean;
  onClick?: () => void;
}

export function RepoRow({ repo, rank, showDesc = true, onClick }: RepoRowProps) {
  const go = () => {
    if (onClick) { onClick(); return; }
    store.openRepo(repo.host, repo.owner, repo.name, 'releases');
  };
  return (
    <a
      className="repo-row"
      href={`#/repo/${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}?tab=releases`}
      onClick={(e) => { e.preventDefault(); go(); }}
    >
      {rank ? <span className="rr-rank">{rank}</span> : null}
      <RepoAvatar src={repo.avatarUrl} fallback={<Icon name={repo.icon} size={24} />} className="rr-icon" />
      <span className="rr-body">
        <span className="rr-name"><span className="rr-owner">{repo.owner} / </span>{repo.name}</span>
        {showDesc && repo.desc ? <span className="rr-desc">{repo.desc}</span> : null}
        <span className="rr-meta">
          <span><Icon name="star" size={24} />{repo.starsText}</span>
          {repo.language ? <span>{repo.language}</span> : null}
          {repo.latestVersion ? <span className="rr-ver">{repo.latestVersion}</span> : null}
          {repo.platformText ? <span className="rr-plat">{repo.platformText}</span> : null}
        </span>
      </span>
      <Icon name="chevron-right" className="rr-chev" size={24} />
    </a>
  );
}

export function EmptyHint({ icon = 'search', title, text, action, compact = false }: { icon?: string; title: string; text?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={compact ? 'empty-state empty-state--compact' : 'empty-state'} role="status">
      <div className="empty-illustration" aria-hidden="true">
        <span className="empty-orbit empty-orbit--one" />
        <span className="empty-orbit empty-orbit--two" />
        <span className="empty-art">
          <Icon name={icon} size={24} />
        </span>
        <span className="empty-spark empty-spark--a" />
        <span className="empty-spark empty-spark--b" />
        <span className="empty-spark empty-spark--c" />
      </div>
      <strong>{title}</strong>
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  );
}
