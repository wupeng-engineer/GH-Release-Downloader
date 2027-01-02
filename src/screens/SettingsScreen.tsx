import { useEffect, useRef, useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppNav, AppStatusBar, AppTopBar } from '../ui/Shell';
import { AppLogo, Icon } from '../ui/Icon';
import { BrowserAuth } from '../ui/BrowserAuth';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { APP_VERSION } from '../state/settings';
import { registerModalClose } from '../lib/modalStack';

function tokenTail(token: string): string {
  if (!token) return '';
  return token.length <= 4 ? token : `•••••••• ${token.slice(-4)}`;
}

export default function SettingsScreen() {
  const { settings, favorites, subscriptions, logs, rate } = useAppState();
  const [editing, setEditing] = useState<'github' | 'gitee' | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [showWebdav, setShowWebdav] = useState(false);
  const [confirmExport, setConfirmExport] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [webdavDraft, setWebdavDraft] = useState({ url: settings.webdavUrl, user: settings.webdavUser, password: settings.webdavPassword });

  useEffect(() => {
    if (!showWebdav) return;
    const release = registerModalClose(() => setShowWebdav(false));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowWebdav(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      release();
      window.removeEventListener('keydown', onKey);
    };
  }, [showWebdav]);

  const subUpdates = subscriptions.filter((s) => s.hasUpdate).length;
  const errors = logs.filter((l) => l.level === 'e').length;
  const themeLabel = settings.theme === 'system' ? '跟随系统' : settings.theme === 'dark' ? '深色' : '浅色';

  const saveToken = () => {
    if (!editing) return;
    const value = tokenInput.trim();
    if (editing === 'github') store.updateSettings({ githubToken: value });
    else store.updateSettings({ giteeToken: value });
    store.pushToast(value ? `${editing === 'github' ? 'GitHub' : 'Gitee'} 令牌已保存` : '令牌已清除');
    setEditing(null);
    setTokenInput('');
  };

  const cycleTheme = () => {
    const next = settings.theme === 'system' ? 'light' : settings.theme === 'light' ? 'dark' : 'system';
    store.updateSettings({ theme: next });
    store.pushToast(`主题已切换为 ${next === 'system' ? '跟随系统' : next === 'light' ? '浅色' : '深色'}`);
  };

  return (
    <div className="screen">
      <AppStatusBar />
      <AppTopBar
        title="设置"
        eyebrow="PREFERENCES · 7 GROUPS"
        right={
          <>
            <button className="icon-btn" type="button" aria-label="查看运行日志" onClick={() => store.navigate('/logs')}><Icon name="terminal" size={24} /></button>
            <button className="icon-btn" type="button" aria-label="回到搜索台" onClick={() => store.navigate('/home')}><Icon name="search" size={24} /></button>
          </>
        }
      />

      <main className="content">
        <section className="acct-card" aria-label="当前账户">
          <span className="acct-avatar" aria-hidden="true">{(settings.githubToken || 'G')[0].toUpperCase()}</span>
          <div className="acct-main">
            <div className="acct-name">{settings.githubToken ? 'GitHub 已登录' : '本地访客'}</div>
            <div className="acct-sub">GitHub Token {settings.githubToken ? tokenTail(settings.githubToken) : '未设置'} · Gitee {settings.giteeToken ? '已设置' : '未设置'}</div>
          </div>
          <span className="acct-badge">{settings.githubToken ? '已授权' : '匿名'}</span>
        </section>

        <section className="card settings-group" aria-label="账户与令牌">
          <div className="card-head">
            <div className="card-title"><Icon name="key" size={24} />账户与令牌</div>
            <span className="section-meta">{rate && rate.remaining !== null && rate.limit !== null ? `API ${rate.remaining.toLocaleString()} / ${rate.limit.toLocaleString()}` : 'API 配额'}</span>
          </div>
          <button className="set-row" type="button" onClick={() => { setEditing(editing === 'github' ? null : 'github'); setTokenInput(settings.githubToken); }}>
            <span className="set-glyph set-glyph--primary"><Icon name="key" size={24} /></span>
            <span className="set-main"><span className="set-title">GitHub 令牌</span><span className="set-sub">提升 API 配额 · 可访问私有仓库 Release</span></span>
            <span className="set-value">{settings.githubToken ? tokenTail(settings.githubToken) : '未设置'}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          {editing === 'github' && (
            <div className="field" style={{ padding: '0 16px 12px' }}>
              <label className="field-label" htmlFor="set-gh-token">个人访问令牌（留空清除）</label>
              <div className="inline-field">
                <input className="input" id="set-gh-token" type="password" autoComplete="off" placeholder="ghp_…" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} />
                <button className="btn btn--primary btn--sm" type="button" onClick={saveToken}>保存</button>
              </div>
              <p className="dsk-note-line">令牌只保存在本机；匿名访问仍可查询公开仓库，但配额更低。</p>
              <BrowserAuth
                provider="github"
                onToken={(token) => {
                  store.updateSettings({ githubToken: token });
                  setTokenInput(token);
                }}
              />
            </div>
          )}
          <button className="set-row" type="button" onClick={() => { setEditing(editing === 'gitee' ? null : 'gitee'); setTokenInput(settings.giteeToken); }}>
            <span className="set-glyph"><Icon name="key" size={24} /></span>
            <span className="set-main"><span className="set-title">Gitee 令牌</span><span className="set-sub">公开仓库 · 令牌用于 Star 与接口兜底</span></span>
            <span className="set-value">{settings.giteeToken ? tokenTail(settings.giteeToken) : '未设置'}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          {editing === 'gitee' && (
            <div className="field" style={{ padding: '0 16px 12px' }}>
              <label className="field-label" htmlFor="set-gitee-token">Gitee 访问令牌（留空清除）</label>
              <div className="inline-field">
                <input className="input" id="set-gitee-token" type="password" autoComplete="off" placeholder="Gitee 私人令牌" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} />
                <button className="btn btn--primary btn--sm" type="button" onClick={saveToken}>保存</button>
              </div>
              <BrowserAuth provider="gitee" onToken={(token) => { store.updateSettings({ giteeToken: token }); setTokenInput(token); }} />
            </div>
          )}
        </section>

        <section className="card settings-group" aria-label="下载与镜像">
          <div className="card-head">
            <div className="card-title"><Icon name="download" size={24} />下载与镜像</div>
          </div>
          <button className="set-row" type="button" onClick={() => store.navigate('/settings/download')}>
            <span className="set-glyph set-glyph--primary"><Icon name="cloud" size={24} /></span>
            <span className="set-main"><span className="set-title">下载与镜像</span><span className="set-sub">目录、并发、线路池与校验策略</span></span>
            <span className="set-value">并发 {settings.concurrency} · 分段 {settings.segments}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="主题与显示">
          <div className="card-head">
            <div className="card-title"><Icon name="palette" size={24} />主题与显示</div>
          </div>
          <button className="set-row" type="button" onClick={cycleTheme}>
            <span className="set-glyph"><Icon name="sun" size={24} /></span>
            <span className="set-main"><span className="set-title">主题</span><span className="set-sub">浅色 / 深色 / 跟随系统</span></span>
            <span className="set-value">{themeLabel}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <button className="set-row" type="button" onClick={() => { store.updateSettings({ splitPane: !settings.splitPane }); store.pushToast(settings.splitPane ? '已关闭大屏双栏' : '已开启大屏双栏'); }}>
            <span className="set-glyph"><Icon name="device-tablet" size={24} /></span>
            <span className="set-main"><span className="set-title">大屏双栏</span><span className="set-sub">折叠屏展开时左列表右详情</span></span>
            <span className="set-value">{settings.splitPane ? '已开启' : '已关闭'}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="订阅">
          <div className="card-head">
            <div className="card-title"><Icon name="bell" size={24} />订阅</div>
          </div>
          <button className="set-row" type="button" onClick={() => store.navigate('/subscriptions')}>
            <span className="set-glyph set-glyph--green"><Icon name="bell" size={24} /></span>
            <span className="set-main"><span className="set-title">订阅的仓库</span><span className="set-sub">{subUpdates} 条有新版本 · 自动检查间隔 {settings.subscriptionIntervalHours} 小时</span></span>
            <span className="set-value">{subscriptions.length} 条</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="备份与同步">
          <div className="card-head">
            <div className="card-title"><Icon name="cloud" size={24} />备份与同步</div>
          </div>
          <button className="set-row" type="button" onClick={() => { setWebdavDraft({ url: settings.webdavUrl, user: settings.webdavUser, password: settings.webdavPassword }); setShowWebdav(true); }}>
            <span className="set-glyph"><Icon name="upload" size={24} /></span>
            <span className="set-main"><span className="set-title">WebDAV / 坚果云</span><span className="set-sub">导出与恢复配置、收藏与订阅</span></span>
            <span className="set-value">{settings.webdavUrl ? '已配置' : '未配置'}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <button className="set-row" type="button" onClick={() => setConfirmExport(true)}>
            <span className="set-glyph"><Icon name="download" size={24} /></span>
            <span className="set-main"><span className="set-title">导出本地 JSON</span><span className="set-sub">配置 · 收藏 {favorites.length} · 订阅 {subscriptions.length} · 不含令牌与密码</span></span>
            <span className="set-value">导出</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <button className="set-row" type="button" onClick={() => importInputRef.current?.click()}>
            <span className="set-glyph"><Icon name="upload" size={24} /></span>
            <span className="set-main"><span className="set-title">导入本地 JSON</span><span className="set-sub">合并收藏与订阅并去重 · 保留当前设置与令牌</span></span>
            <span className="set-value">导入</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <input
            ref={importInputRef}
            className="sr-only"
            type="file"
            accept=".json,application/json"
            aria-label="选择本地备份文件"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void file.text()
                .then((text) => store.importBackup(text))
                .catch(() => store.pushToast('读取备份文件失败，请重试', 'error'));
            }}
          />
        </section>

        <section className="card settings-group" aria-label="日志与诊断">
          <div className="card-head">
            <div className="card-title"><Icon name="terminal" size={24} />日志与诊断</div>
          </div>
          <button className="set-row" type="button" onClick={() => store.navigate('/logs')}>
            <span className="set-glyph set-glyph--warn"><Icon name="list-check" size={24} /></span>
            <span className="set-main"><span className="set-title">运行日志</span><span className="set-sub">环形缓冲 {settings.logLimit} 条 · ERROR {errors} 条</span></span>
            <span className="set-value">查看</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="关于">
          <div className="card-head">
            <div className="card-title"><Icon name="package" size={24} />关于</div>
          </div>
          <button className="set-row" type="button" onClick={() => store.navigate('/settings/about')}>
            <span className="set-glyph"><AppLogo size={24} /></span>
            <span className="set-main"><span className="set-title">GH Release Downloader</span><span className="set-sub">React · Tauri · Capacitor · 开源协议 GPL-3.0</span></span>
            <span className="set-value">v{APP_VERSION}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <p className="section-meta" style={{ textAlign: 'center', padding: '2px 0 8px' }}>7 个分区 · 设置项变更即时保存</p>
      </main>

      <AppNav />

      {showWebdav && (
        <div className="sheet-layer" aria-label="WebDAV 设置" style={{ display: 'block' }}>
          <button className="sheet-scrim" type="button" aria-label="关闭 WebDAV 设置" onClick={() => setShowWebdav(false)} />
          <section className="sheet">
            <span className="sheet-grip" aria-hidden="true" />
            <div className="sheet-head">
              <div><div className="sheet-title">WebDAV 同步</div><div className="sheet-sub">配置后可将配置、收藏与订阅备份到远端</div></div>
              <button className="icon-btn" type="button" aria-label="关闭" onClick={() => setShowWebdav(false)}><Icon name="chevron-down" size={24} /></button>
            </div>
            <div className="sheet-scroll">
              <div className="field">
                <label className="field-label" htmlFor="wd-url">WebDAV 地址</label>
                <input className="input" id="wd-url" placeholder="https://dav.jianguoyun.com/dav/" value={webdavDraft.url} onChange={(e) => setWebdavDraft({ ...webdavDraft, url: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="wd-user">用户名</label>
                <input className="input" id="wd-user" autoComplete="off" value={webdavDraft.user} onChange={(e) => setWebdavDraft({ ...webdavDraft, user: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="wd-pass">应用密码</label>
                <input className="input" id="wd-pass" type="password" autoComplete="off" value={webdavDraft.password} onChange={(e) => setWebdavDraft({ ...webdavDraft, password: e.target.value })} />
              </div>
              <p className="dsk-note-line">WebDAV 自动同步尚未启用；可先用「导出本地 JSON」备份配置、收藏与订阅。</p>
            </div>
            <div className="sheet-foot">
              <button className="btn btn--ghost" type="button" onClick={() => { setWebdavDraft({ url: '', user: '', password: '' }); store.updateSettings({ webdavUrl: '', webdavUser: '', webdavPassword: '' }); store.pushToast('已清除 WebDAV 配置'); setShowWebdav(false); }}>清除</button>
              <button className="btn btn--primary" style={{ flex: 1 }} type="button" onClick={() => { store.updateSettings({ webdavUrl: webdavDraft.url.trim(), webdavUser: webdavDraft.user.trim(), webdavPassword: webdavDraft.password }); store.pushToast('WebDAV 配置已保存'); setShowWebdav(false); }}>保存</button>
            </div>
          </section>
        </div>
      )}
      <ConfirmDialog
        open={confirmExport}
        title="导出本地配置？"
        confirmLabel="导出 JSON"
        icon="download"
        danger={false}
        onCancel={() => setConfirmExport(false)}
        onConfirm={() => {
          setConfirmExport(false);
          void store.exportBackup();
        }}
      >
        <p>将导出应用配置、{favorites.length} 个收藏和 {subscriptions.length} 条订阅。文件不包含 GitHub / Gitee 令牌与 WebDAV 密码。</p>
      </ConfirmDialog>
    </div>
  );
}
