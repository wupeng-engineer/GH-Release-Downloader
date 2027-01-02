import { useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppStatusBar } from '../ui/Shell';
import { AppLogo, Icon } from '../ui/Icon';
import { APP_VERSION, APP_VERSION_CODE } from '../state/settings';
import { formatDateTime } from '../lib/format';
import { latestMirrorTestAt } from '../lib/mirror';
import { ChangelogDialog } from '../ui/ChangelogDialog';
import {
  APP_QQ_GROUP,
  APP_REPO_LABEL,
  APP_REPO_OWNER,
  APP_WEBSITE_LABEL,
} from '../lib/version';

export default function SettingsAboutScreen() {
  const { settings, update } = useAppState();
  const latestTest = latestMirrorTestAt(store.getMirrors());
  const [changelogOpen, setChangelogOpen] = useState(false);

  return (
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button className="icon-btn" type="button" aria-label="返回设置" onClick={() => store.navigate('/settings')}><Icon name="chevron-left" size={24} /></button>
        <div className="detail-title">
          <h1>关于</h1>
          <div className="eyebrow">ABOUT · VERSION &amp; UPDATES</div>
        </div>
        <span aria-hidden="true" />
      </div>

      <main className="content">
        <section className="card settings-group" aria-label="应用信息">
          <div className="card-head">
            <div className="card-title"><AppLogo size={24} />GH Release Downloader</div>
            <span className="section-meta">v{APP_VERSION} ({APP_VERSION_CODE})</span>
          </div>
          <div style={{ padding: '0 16px 14px' }}>
            <p className="dsk-note-line">跨平台 GitHub / Gitee Release 搜索与断点续传下载器，支持 Android、折叠屏与桌面端。</p>
            <div className="dsk-info-strip">
              <div><span>协议</span><strong>GPL-3.0</strong></div>
              <div><span>技术栈</span><strong>React · Tauri · Capacitor</strong></div>
              <div><span>线路池</span><strong>{latestTest ? `${formatDateTime(latestTest)} 测速` : '尚未测速'}</strong></div>
            </div>
          </div>
          <button className="set-row" type="button" onClick={() => setChangelogOpen(true)}>
            <span className="set-glyph set-glyph--primary"><Icon name="book" size={24} /></span>
            <span className="set-main"><span className="set-title">更新日志</span><span className="set-sub">查看每个版本的新增、修复与变更</span></span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="原作者信息">
          <div className="card-head">
            <div className="card-title"><Icon name="users" size={24} />原作者</div>
            <span className="section-meta">{APP_REPO_OWNER}</span>
          </div>
          <button className="set-row" type="button" onClick={() => store.joinAuthorQQGroup()}>
            <span className="set-glyph set-glyph--green"><Icon name="users" size={24} /></span>
            <span className="set-main">
              <span className="set-title">QQ 群</span>
              <span className="set-sub">{APP_QQ_GROUP} · 点击打开 QQ 群名片并申请加群</span>
            </span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <button className="set-row" type="button" onClick={() => store.openAuthorWebsite()}>
            <span className="set-glyph set-glyph--primary"><Icon name="world" size={24} /></span>
            <span className="set-main">
              <span className="set-title">软件官网</span>
              <span className="set-sub">{APP_WEBSITE_LABEL} · 在外部浏览器打开</span>
            </span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
          <button className="set-row" type="button" onClick={() => store.openAuthorRepository()}>
            <span className="set-glyph"><Icon name="link" size={24} /></span>
            <span className="set-main">
              <span className="set-title">GitHub 仓库</span>
              <span className="set-sub">{APP_REPO_LABEL} · 在软件内查看仓库详情</span>
            </span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>

        <section className="card settings-group" aria-label="应用更新">
          <div className="card-head">
            <div className="card-title"><Icon name="package" size={24} />应用更新</div>
            <span className="section-meta">当前版本 v{update.currentVersion || APP_VERSION}</span>
          </div>
          <button className="set-row" type="button" onClick={() => store.updateSettings({ autoCheckUpdates: !settings.autoCheckUpdates })}>
            <span className="set-glyph set-glyph--primary"><Icon name="refresh" size={24} /></span>
            <span className="set-main"><span className="set-title">自动检查应用更新</span><span className="set-sub">启动后及每 6 小时静默检查一次</span></span>
            <span className="set-value">{settings.autoCheckUpdates ? '已开启' : '已关闭'}</span>
          </button>
          <button className="set-row" type="button" onClick={() => store.updateSettings({ autoDownloadUpdates: !settings.autoDownloadUpdates })}>
            <span className="set-glyph"><Icon name="download" size={24} /></span>
            <span className="set-main"><span className="set-title">自动下载应用更新</span><span className="set-sub">发现新版本后立即下载安装包，优先镜像线路并校验 SHA-256（浏览器端不适用）</span></span>
            <span className="set-value">{settings.autoDownloadUpdates ? '已开启' : '已关闭'}</span>
          </button>
          <button className="set-row" type="button" disabled={update.phase === 'checking'} onClick={() => void store.checkAppUpdate({ manual: true })}>
            <span className="set-glyph"><Icon name="package" size={24} /></span>
            <span className="set-main">
              <span className="set-title">检查应用更新</span>
              <span className="set-sub">{update.message || `当前版本 v${update.currentVersion || APP_VERSION}`}{update.error ? ` · ${update.error}` : ''}</span>
            </span>
            <span className="set-value">{update.phase === 'checking' ? '检查中…' : update.hasUpdate && update.latest ? `新版本 v${update.latest.version}` : '检查'}</span>
            <Icon name="chevron-right" size={24} className="icon set-chev" />
          </button>
        </section>
      </main>
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} />
    </div>
  );
}
