import { useRef, useState } from 'react';
import { store, useAppState, type SettingsSection } from '../state/store';
import type { AccountPlatform, Mirror } from '../lib/types';
import { APP_VERSION, APP_VERSION_CODE } from '../state/settings';
import { formatBytes, formatDateTime } from '../lib/format';
import { latestMirrorTestAt } from '../lib/mirror';
import { DEFAULT_MIRROR_SOURCE_URL } from '../lib/mirrorSource';
import { AppLogo, Icon } from '../ui/Icon';
import { BrowserAuth } from '../ui/BrowserAuth';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';
import { MirrorEditor } from '../ui/MirrorEditor';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ChangelogDialog } from '../ui/ChangelogDialog';
import { getBridge } from '../platform/bridge';
import {
  APP_QQ_GROUP,
  APP_REPO_LABEL,
  APP_REPO_OWNER,
  APP_WEBSITE_LABEL,
} from '../lib/version';

const SECTIONS: Array<{ key: SettingsSection; label: string; icon: string }> = [
  { key: 'account', label: '账户与令牌', icon: 'key' },
  { key: 'download', label: '下载与镜像', icon: 'download' },
  { key: 'theme', label: '主题与显示', icon: 'palette' },
  { key: 'subscription', label: '订阅', icon: 'bell' },
  { key: 'backup', label: '备份与同步', icon: 'cloud' },
  { key: 'logs', label: '日志与诊断', icon: 'terminal' },
  { key: 'about', label: '关于', icon: 'package' },
];

const SECTION_META: Record<SettingsSection, { title: string; desc: string }> = {
  account: { title: '账户与令牌', desc: 'GitHub / Gitee 访问令牌 · 仅保存在本机' },
  download: { title: '下载与镜像', desc: '线路池、并发连接与校验策略 · 设置项变更即时保存' },
  theme: { title: '主题与显示', desc: '外观主题、大屏双栏与界面偏好' },
  subscription: { title: '订阅', desc: '仓库 Release 订阅与通知策略' },
  backup: { title: '备份与同步', desc: '本地 JSON 备份与 WebDAV 同步 · 配置、收藏与订阅' },
  logs: { title: '日志与诊断', desc: '运行日志、环形缓冲与诊断导出' },
  about: { title: '关于', desc: '应用版本、协议与致谢' },
};

const PLATFORM_OPTIONS: Array<{ value: AccountPlatform; label: string }> = [
  { value: 'all', label: '全部平台' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
  { value: 'android', label: 'Android' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return <button className={`switch${on ? ' is-on' : ''}`} type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} />;
}

function Stepper({ value, label, onChange, min, max }: { value: number; label: string; onChange: (next: number) => void; min: number; max: number }) {
  return (
    <span className="dsk-stepper">
      <button type="button" aria-label={`减少${label}`} onClick={() => onChange(clamp(value - 1, min, max))}>−</button>
      <output>{value}</output>
      <button type="button" aria-label={`增加${label}`} onClick={() => onChange(clamp(value + 1, min, max))}>+</button>
    </span>
  );
}

function CheckPill({ on, label, onChange }: { on: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <label className={`dsk-check-pill${on ? ' is-on' : ''}`}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{label}
    </label>
  );
}

function Segment<V extends string>({ value, options, onChange }: { value: V; options: Array<{ value: V; label: string }>; onChange: (next: V) => void }) {
  return (
    <span className="dsk-segment">
      {options.map((o) => (
        <span
          key={o.value}
          className={o.value === value ? 'is-on' : ''}
          role="button"
          tabIndex={0}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onChange(o.value); }}
        >{o.label}</span>
      ))}
    </span>
  );
}

function mirrorBarValue(m: Mirror): number {
  return clamp(Math.round(100 - (m.latencyMs - 100) / 5), 8, 96);
}

export default function DesktopSettingsScreen() {
  const { settings, settingsSection, favorites, logs, subscriptions, rate, update, mirrorTesting, mirrorSourceLoading, mirrorSourceError } = useAppState();
  const showWifiOnly = !getBridge().isDesktop;
  const [editor, setEditor] = useState<{ mirror: Mirror | null } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmResetMirrors, setConfirmResetMirrors] = useState(false);
  const [confirmExport, setConfirmExport] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const section = SECTION_META[settingsSection] ? settingsSection : 'download';
  const meta = SECTION_META[section];
  const mirrors = store.getMirrors();
  const errors = logs.filter((l) => l.level === 'e').length;
  const warnings = logs.filter((l) => l.level === 'w').length;
  const subUpdates = subscriptions.filter((s) => s.hasUpdate).length;
  const effectiveFixed = settings.fixedMirror === 'auto' ? mirrors[0]?.id : settings.fixedMirror;
  const latestTest = latestMirrorTestAt(mirrors);
  const testing = Object.keys(mirrorTesting).length > 0;
  const mirrorStatusText = latestTest ? `${formatDateTime(latestTest)} 测速` : '尚未测速';
  const sourceUpdatedText = settings.mirrorSourceUpdatedAt > 0
    ? formatDateTime(settings.mirrorSourceUpdatedAt)
    : '尚未更新';
  const savedAt = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

  const tokenTail = (token: string) => (token ? token.slice(-4) : '未设置');
  const goNav = (key: SettingsSection) => {
    store.openSettingsSection(key);
    store.setSettingsSection(key);
  };
  const fixedLabel = (m: Mirror) => (effectiveFixed === m.id ? '取消固定' : '固定');
  const toggleFixed = (m: Mirror) => {
    if (settings.fixedMirror === m.id) {
      store.updateSettings({ fixedMirror: 'auto' });
      store.pushToast('已取消固定线路，改为自动选路');
    } else if (settings.fixedMirror === 'auto' && m.preferred) {
      store.pushToast('当前为自动选路，首选线路由测速结果决定', 'info');
    } else {
      store.updateSettings({ fixedMirror: m.id });
      store.pushToast(`已固定线路：${m.name}`);
    }
  };

  return (
    <div className="dsk-screen">
      <DskTitlebar crumb={`设置 / ${meta.title}`} back={{ label: '返回首页', onClick: () => store.navigate('/home') }} />
      <div className="dsk-body">
        <DskSidebar active="settings" />
        <main className="dsk-main">
          <div className="dsk-settings">
            <aside className="dsk-set-nav" aria-label="设置分区">
              <div className="dsk-set-head">
                <h1>设置</h1>
                <p>7 个分区 · 变更即时保存</p>
              </div>
              <div className="dsk-set-acct">
                <span className="av" aria-hidden="true">{(settings.githubToken || 'W')[0].toUpperCase()}</span>
                <div>
                  <strong>{settings.githubToken ? 'GitHub 已登录' : '本地访客'}</strong>
                  <span>GitHub Token · {settings.githubToken ? '已设置' : '未设置'} · Gitee {settings.giteeToken ? '已设置' : '未设置'}</span>
                </div>
                <span className="ok">{settings.githubToken ? '已授权' : '匿名'}</span>
              </div>
              <div className="dsk-set-list">
                {SECTIONS.map((s) => (
                  <a
                    key={s.key}
                    className={`dsk-set-item${section === s.key ? ' is-on' : ''}`}
                    href={`#/settings?section=${s.key}`}
                    onClick={(e) => { e.preventDefault(); goNav(s.key); }}
                  >
                    <Icon name={s.icon} />{s.label}<Icon name="chevron-right" className="icon chev" />
                  </a>
                ))}
              </div>
              <div className="dsk-set-foot">
                <span>版本 v{APP_VERSION} ({APP_VERSION_CODE})</span>
                <button type="button" disabled={update.phase === 'checking'} onClick={() => void store.checkAppUpdate({ manual: true })}>{update.phase === 'checking' ? '检查中…' : '检查更新'}</button>
              </div>
            </aside>

            <section className="dsk-set-main" aria-label={`${meta.title}设置`}>
              <div className="dsk-set-top">
                <div>
                  <h2>{meta.title}</h2>
                  <p>{meta.desc}</p>
                </div>
                <span className="dsk-saved"><Icon name="circle-check" />已保存 · {savedAt}</span>
              </div>

              <div className="dsk-set-scroll">
                {section === 'download' && (
                  <>
                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="device-desktop" />默认下载</div>
                        <span className="dsk-card-sub">仅影响新任务</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">默认平台</div>
                            <div className="dsk-note-line">资产列表优先展示该平台的构建</div>
                          </div>
                          <Segment
                            value={settings.defaultPlatform}
                            options={PLATFORM_OPTIONS}
                            onChange={(value) => store.updateSettings({ defaultPlatform: value })}
                          />
                        </div>
                        <div className="dsk-field">
                          <span className="dsk-field-label">资产类型</span>
                          <div className="dsk-checks">
                            <CheckPill on={settings.includePrerelease} label="含预发布" onChange={(v) => store.updateSettings({ includePrerelease: v })} />
                            <CheckPill on={settings.includeSource} label="源码包" onChange={(v) => store.updateSettings({ includeSource: v })} />
                          </div>
                          <p className="dsk-note-line">开启「含预发布」后，Release 列表会展示 pre-release 版本；若仓库只有预发布版本会自动显示。</p>
                        </div>
                        <div className="dsk-field">
                          <span className="dsk-field-label">下载目录</span>
                          <div className="dsk-pathbox">
                            <Icon name="folder" />
                            <code>{settings.downloadDir}</code>
                            <button className="btn btn--sm" type="button" onClick={() => store.pickDirectory()}>选择目录</button>
                          </div>
                          <p className="dsk-note-line">默认隔离在 GHReleaseDownloader 子目录，保留仓库与版本层级。</p>
                        </div>
                      </div>
                    </section>

                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="server" />并发与连接</div>
                        <span className="dsk-card-sub">断点续传已开启</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">同时下载任务数</div>
                            <div className="dsk-note-line">队列中最多并行 {settings.concurrency} 个任务，其余排队等待</div>
                          </div>
                          <Stepper label="并发" value={settings.concurrency} min={1} max={8} onChange={(v) => store.updateSettings({ concurrency: v })} />
                        </div>
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">单任务分段连接数</div>
                            <div className="dsk-note-line">每段独立续传 · 过高可能触发上游限流</div>
                          </div>
                          <Stepper label="分段" value={settings.segments} min={1} max={8} onChange={(v) => store.updateSettings({ segments: v })} />
                        </div>
                        {showWifiOnly && <div className="dsk-row-between" style={{ borderTop: '1px solid var(--color-line-subtle)', paddingTop: 10 }}>
                          <div>
                            <div className="dsk-label">仅 Wi-Fi 下载</div>
                            <div className="dsk-note-line">流量环境下任务自动暂停，恢复 Wi-Fi 后继续</div>
                          </div>
                          <Switch on={settings.onlyWifi} label="仅 Wi-Fi 下载" onClick={() => store.updateSettings({ onlyWifi: !settings.onlyWifi })} />
                        </div>}
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">下载完成通知</div>
                            <div className="dsk-note-line">完成后在系统通知区提示，可一键打开文件</div>
                          </div>
                          <Switch on={settings.downloadNotifications} label="下载完成通知" onClick={() => store.updateSettings({ downloadNotifications: !settings.downloadNotifications })} />
                        </div>
                      </div>
                    </section>

                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="cloud" />线路池与镜像</div>
                        <div className="mirror-head-actions">
                          <button className="btn btn--sm" type="button" onClick={() => setEditor({ mirror: null })}>
                            <Icon name="plus" />新增线路
                          </button>
                          <button className="btn btn--sm btn--ghost" type="button" disabled={testing} onClick={() => void store.refreshMirrors()}>
                            <Icon name="refresh" />{testing ? '测速中…' : '测速'}
                          </button>
                          <button className="btn btn--sm btn--ghost" type="button" onClick={() => setConfirmResetMirrors(true)}>
                            恢复默认
                          </button>
                        </div>
                      </div>
                      <div className="dsk-card-body">
                        <p className="dsk-note-line" style={{ marginTop: -2 }}>测速会实际请求公开 Release 测试文件（直连探测 GitHub API）并更新延迟与可用状态；自动选路按延迟从低到高并保留直连回退。可增删改线路，失败任务会按当前线路池换源重试。部分线路来自 MirrorHub（节点由 MirrorHub 提供，mihsian77.github.io/MirrorHub），可用性以本地测速为准。</p>
                        <div className="dsk-mirrors">
                          {mirrors.map((m, idx) => {
                            const isFixed = effectiveFixed === m.id;
                            const isTesting = Boolean(mirrorTesting[m.id]);
                            const slow = m.lastTestOk === true && m.latencyMs > 320;
                            const barValue = m.lastTestOk === true ? mirrorBarValue(m) : 0;
                            return (
                              <div className={`dsk-mrow${isFixed ? ' is-fixed' : ''}`} key={m.id}>
                                <span className="dsk-mrank">{String(idx + 1).padStart(2, '0')}</span>
                                <div className="dsk-mname">
                                  <strong>{m.name}{m.preferred ? <span className="dsk-tagline" style={{ color: 'var(--color-primary)' }}> 首选</span> : null}</strong>
                                  <span>{m.host} · {m.note}{m.lastTestOk === false && m.lastTestError ? ` · ${m.lastTestError}` : ''}</span>
                                </div>
                                <span className="dsk-mbar"><b style={{ width: `${barValue}%`, background: slow ? 'var(--color-warning)' : m.lastTestOk === false ? 'var(--color-danger)' : undefined }} /></span>
                                <span className="dsk-mlat" style={slow ? { color: 'var(--color-warning)' } : m.lastTestOk === false ? { color: 'var(--color-danger)' } : undefined}>
                                  {isTesting
                                    ? '测速中'
                                    : m.lastTestOk === false
                                      ? '不可用'
                                      : m.lastTestOk === true
                                        ? <>{m.latencyMs} ms<small>P50 {m.p50Ms} ms</small></>
                                        : '未测速'}
                                </span>
                                <span className="dsk-mactions">
                                  <button className="dsk-mact" type="button" onClick={() => toggleFixed(m)}>{fixedLabel(m)}</button>
                                  <button className="dsk-mact" type="button" onClick={() => setEditor({ mirror: m })}>编辑</button>
                                  {m.id !== 'direct' && (
                                    <button
                                      className="dsk-mact dsk-mact--danger"
                                      type="button"
                                      onClick={() => {
                                        if (confirmDeleteId === m.id) {
                                          store.removeMirror(m.id);
                                          setConfirmDeleteId(null);
                                        } else {
                                          setConfirmDeleteId(m.id);
                                        }
                                      }}
                                    >
                                      {confirmDeleteId === m.id ? '确认删除' : '删除'}
                                    </button>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="dsk-mirror-transfer">
                          <div className="mirror-transfer-actions">
                            <button className="btn btn--sm" type="button" onClick={() => void store.exportMirrors()}>
                              <Icon name="download" />导出 JSON
                            </button>
                            <button className="btn btn--sm btn--ghost" type="button" onClick={() => importInputRef.current?.click()}>
                              <Icon name="upload" />导入 JSON
                            </button>
                            <input
                              ref={importInputRef}
                              className="sr-only"
                              type="file"
                              accept=".json,application/json"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                void file.text().then((text) => store.importMirrors(text));
                              }}
                            />
                          </div>
                          <span className="dsk-note-line">导出文件可直接编辑 name / prefix / note 后再导入；导入会替换当前代理线路并自动保留直连回退。</span>
                        </div>
                        <div className="dsk-field">
                          <label className="dsk-field-label" htmlFor="dsk-mirror-source">在线线路源</label>
                          <div className="dsk-mirror-source">
                            <input
                              id="dsk-mirror-source"
                              className="dsk-input mono"
                              type="url"
                              placeholder={DEFAULT_MIRROR_SOURCE_URL}
                              value={settings.mirrorSourceUrl}
                              onChange={(e) => store.updateSettings({ mirrorSourceUrl: e.target.value })}
                              onBlur={() => {
                                if (!settings.mirrorSourceUrl.trim()) {
                                  store.updateSettings({ mirrorSourceUrl: DEFAULT_MIRROR_SOURCE_URL });
                                }
                              }}
                            />
                            <button
                              className="btn btn--sm btn--primary"
                              type="button"
                              disabled={mirrorSourceLoading}
                              onClick={() => void store.refreshRemoteMirrors()}
                            >
                              <Icon name="refresh" />{mirrorSourceLoading ? '更新中…' : '更新'}
                            </button>
                          </div>
                          <div className="dsk-row-between">
                            <span className="dsk-note-line">从 GitHub Pages / raw 自动回退，也会尝试通过当前镜像线路获取并校验签名的 JSON；只替换内置线路，自定义线路与直连保留。</span>
                            <Switch
                              on={settings.mirrorAutoUpdate}
                              label="启动时自动更新线路源"
                              onClick={() => {
                                store.updateSettings({ mirrorAutoUpdate: !settings.mirrorAutoUpdate });
                                store.pushToast(settings.mirrorAutoUpdate ? '已关闭线路源自动更新' : '已开启线路源自动更新');
                              }}
                            />
                          </div>
                          <span className="dsk-note-line">启动自动更新 · 每 24 小时最多一次 · 上次更新 {sourceUpdatedText}</span>
                          {mirrorSourceError && <span className="dsk-note-line" style={{ color: 'var(--color-danger)' }}>更新失败：{mirrorSourceError}</span>}
                        </div>
                        <div className="dsk-row2">
                          <div className="dsk-field">
                            <span className="dsk-field-label">固定线路</span>
                            <Segment
                              value={settings.fixedMirror}
                              options={[
                                { value: 'auto', label: '自动选路' },
                                ...mirrors.filter((m) => m.id !== 'direct').map((m) => ({ value: m.id, label: m.name })),
                                { value: 'direct', label: '直连' },
                              ]}
                              onChange={(value) => { store.updateSettings({ fixedMirror: value }); store.pushToast(value === 'auto' ? '已切换为自动选路' : '已固定线路'); }}
                            />
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="shield-check" />校验与安装</div>
                        <span className="dsk-card-sub">SHA-256 · 失败不删除</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">下载完成后自动校验</div>
                            <div className="dsk-note-line">优先读取资产 digest，其次同 Release 的 .sha256 / checksum 资产</div>
                          </div>
                          <Switch on={settings.autoVerify} label="自动校验" onClick={() => store.updateSettings({ autoVerify: !settings.autoVerify })} />
                        </div>
                        <div className="dsk-row-between">
                          <div>
                            <div className="dsk-label">Android APK 自动安装</div>
                            <div className="dsk-note-line">仅在 SHA-256 校验通过后拉起系统安装器</div>
                          </div>
                          <Switch on={settings.autoInstallApk} label="自动安装 APK" onClick={() => store.updateSettings({ autoInstallApk: !settings.autoInstallApk })} />
                        </div>
                        <p className="dsk-note-line">找不到可信摘要时标记为「无校验源」并可照常使用文件；计算值与摘要不符时标红并保留文件，不自动删除。</p>
                      </div>
                    </section>
                  </>
                )}

                {section === 'account' && (
                  <section className="dsk-card">
                    <div className="dsk-card-head">
                      <div className="dsk-card-title"><Icon name="key" />访问令牌</div>
                      <span className="dsk-card-sub">{rate && rate.remaining !== null && rate.limit !== null ? `API ${rate.remaining.toLocaleString()} / ${rate.limit.toLocaleString()}` : 'API 配额'}</span>
                    </div>
                    <div className="dsk-card-body">
                      <div className="dsk-field">
                        <label className="dsk-field-label" htmlFor="dsk-gh-token">GitHub 个人访问令牌</label>
                        <input className="dsk-input mono" id="dsk-gh-token" type="password" autoComplete="off" placeholder="ghp_…（留空使用匿名配额）" value={settings.githubToken} onChange={(e) => store.updateSettings({ githubToken: e.target.value.trim() })} />
                        <p className="dsk-note-line">当前 {tokenTail(settings.githubToken)} · 仅保存在本机安全存储；提升 API 配额并允许读取私有仓库 Release。</p>
                        <BrowserAuth provider="github" onToken={(token) => store.updateSettings({ githubToken: token })} />
                      </div>
                      <div className="dsk-field">
                        <label className="dsk-field-label" htmlFor="dsk-gitee-token">Gitee 私人令牌</label>
                        <input className="dsk-input mono" id="dsk-gitee-token" type="password" autoComplete="off" placeholder="Gitee 私人令牌" value={settings.giteeToken} onChange={(e) => store.updateSettings({ giteeToken: e.target.value.trim() })} />
                        <p className="dsk-note-line">当前 {tokenTail(settings.giteeToken)} · Gitee 公开搜索无需令牌；令牌用于 Star 与接口兜底，创建时勾选 projects 权限。</p>
                        <BrowserAuth provider="gitee" onToken={(token) => store.updateSettings({ giteeToken: token })} />
                      </div>
                    </div>
                  </section>
                )}

                {section === 'theme' && (
                  <section className="dsk-card">
                    <div className="dsk-card-head">
                      <div className="dsk-card-title"><Icon name="palette" />外观与布局</div>
                      <span className="dsk-card-sub">即时生效</span>
                    </div>
                    <div className="dsk-card-body">
                      <div className="dsk-row-between">
                        <div><div className="dsk-label">主题</div><div className="dsk-note-line">浅色 / 深色 / 跟随系统</div></div>
                        <Segment
                          value={settings.theme}
                          options={[{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }]}
                          onChange={(value) => { store.updateSettings({ theme: value }); store.pushToast(`主题已切换为 ${value === 'system' ? '跟随系统' : value === 'light' ? '浅色' : '深色'}`); }}
                        />
                      </div>
                      <div className="dsk-row-between">
                        <div><div className="dsk-label">大屏双栏</div><div className="dsk-note-line">折叠屏展开时左列表右详情</div></div>
                        <Switch on={settings.splitPane} label="大屏双栏" onClick={() => store.updateSettings({ splitPane: !settings.splitPane })} />
                      </div>
                    </div>
                  </section>
                )}

                {section === 'subscription' && (
                  <>
                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="bell" />订阅</div>
                        <span className="dsk-card-sub">{subUpdates} 条有新版本 · 共 {subscriptions.length} 条</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">自动检查间隔</div><div className="dsk-note-line">每小时检查一次订阅仓库的新 Release</div></div>
                          <Stepper label="检查间隔" value={settings.subscriptionIntervalHours} min={1} max={24} onChange={(v) => store.updateSettings({ subscriptionIntervalHours: v })} />
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">通知新版本</div><div className="dsk-note-line">发现新 Release 时在桌面通知并标记红点</div></div>
                          <Switch on={settings.downloadNotifications} label="通知新版本" onClick={() => store.updateSettings({ downloadNotifications: !settings.downloadNotifications })} />
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">订阅列表</div><div className="dsk-note-line">查看全部订阅与待更新版本</div></div>
                          <button className="btn btn--sm" type="button" onClick={() => store.navigate('/subscriptions')}><Icon name="bell" />管理订阅</button>
                        </div>
                      </div>
                    </section>

                  </>
                )}

                {section === 'backup' && (
                  <section className="dsk-card">
                    <div className="dsk-card-head">
                      <div className="dsk-card-title"><Icon name="cloud" />WebDAV 同步</div>
                      <span className="dsk-card-sub">{settings.webdavUrl ? '已配置' : '未配置'}</span>
                    </div>
                    <div className="dsk-card-body">
                      <div className="dsk-field">
                        <label className="dsk-field-label" htmlFor="dsk-webdav-url">WebDAV 地址</label>
                        <input className="dsk-input mono" id="dsk-webdav-url" type="url" placeholder="https://dav.jianguoyun.com/dav/" value={settings.webdavUrl} onChange={(e) => store.updateSettings({ webdavUrl: e.target.value })} />
                      </div>
                      <div className="dsk-row2">
                        <div className="dsk-field">
                          <label className="dsk-field-label" htmlFor="dsk-webdav-user">用户名</label>
                          <input className="dsk-input mono" id="dsk-webdav-user" autoComplete="off" value={settings.webdavUser} onChange={(e) => store.updateSettings({ webdavUser: e.target.value })} />
                        </div>
                        <div className="dsk-field">
                          <label className="dsk-field-label" htmlFor="dsk-webdav-pass">应用密码</label>
                          <input className="dsk-input mono" id="dsk-webdav-pass" type="password" autoComplete="off" value={settings.webdavPassword} onChange={(e) => store.updateSettings({ webdavPassword: e.target.value })} />
                        </div>
                      </div>
                      <p className="dsk-note-line">配置仅保存在本机；WebDAV 自动同步尚未启用，可先用下方本地 JSON 备份导出。</p>
                      <div className="dsk-row-between">
                        <span className="dsk-note-line" style={{ marginTop: 0 }}>移除已保存的 WebDAV 连接信息</span>
                        <button className="btn btn--sm btn--ghost" type="button" onClick={() => { store.updateSettings({ webdavUrl: '', webdavUser: '', webdavPassword: '' }); store.pushToast('已清除 WebDAV 配置'); }}>清除配置</button>
                      </div>
                    </div>
                  </section>
                )}

                {section === 'backup' && (
                  <section className="dsk-card">
                    <div className="dsk-card-head">
                      <div className="dsk-card-title"><Icon name="download" />本地 JSON 备份</div>
                      <span className="dsk-card-sub">配置 · 收藏 · 订阅</span>
                    </div>
                    <div className="dsk-card-body">
                      <div className="dsk-row-between">
                        <div>
                          <div className="dsk-label">导出本地 JSON</div>
                          <div className="dsk-note-line">{favorites.length} 个收藏 · {subscriptions.length} 条订阅 · 不含 GitHub / Gitee 令牌与 WebDAV 密码</div>
                        </div>
                        <button className="btn btn--sm btn--primary" type="button" onClick={() => setConfirmExport(true)}><Icon name="download" />导出 JSON</button>
                      </div>
                      <div className="dsk-row-between">
                        <div>
                          <div className="dsk-label">导入本地 JSON</div>
                          <div className="dsk-note-line">合并收藏与订阅并去重；保留当前设置、令牌与下载目录。</div>
                        </div>
                        <button className="btn btn--sm" type="button" onClick={() => backupInputRef.current?.click()}><Icon name="upload" />导入 JSON</button>
                        <input
                          ref={backupInputRef}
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
                      </div>
                    </div>
                  </section>
                )}

                {section === 'logs' && (
                  <section className="dsk-card">
                    <div className="dsk-card-head">
                      <div className="dsk-card-title"><Icon name="terminal" />运行日志</div>
                      <span className="dsk-card-sub">环形缓冲 {settings.logLimit} 条</span>
                    </div>
                    <div className="dsk-card-body">
                      <div className="dsk-row-between">
                        <div><div className="dsk-label">日志保留条数</div><div className="dsk-note-line">超出后自动丢弃最旧的记录 · 100–5000 条</div></div>
                        <Stepper label="日志条数" value={settings.logLimit} min={100} max={5000} onChange={(v) => store.updateSettings({ logLimit: v })} />
                      </div>
                      <div className="dsk-row-between">
                        <div><div className="dsk-label">当前日志</div><div className="dsk-note-line">{logs.length} 条记录 · {warnings} 条警告 · {errors} 条错误</div></div>
                        <button className="btn btn--sm" type="button" onClick={() => store.navigate('/logs')}><Icon name="terminal" />打开日志</button>
                      </div>
                    </div>
                  </section>
                )}

                {section === 'about' && (
                  <>
                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><AppLogo size={18} />GH Release Downloader</div>
                        <span className="dsk-card-sub">v{APP_VERSION} ({APP_VERSION_CODE})</span>
                      </div>
                      <div className="dsk-card-body">
                        <p className="dsk-note-line">跨平台 GitHub / Gitee Release 搜索与断点续传下载器，支持 Android、折叠屏与桌面端。</p>
                        <div className="dsk-info-strip">
                          <div><span>协议</span><strong>GPL-3.0</strong></div>
                          <div><span>数据目录</span><strong>{formatBytes(logs.length * 256)} 日志缓存</strong></div>
                          <div><span>线路池</span><strong>{mirrorStatusText}</strong></div>
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">更新日志</div><div className="dsk-note-line">查看每个版本的新增、修复与变更</div></div>
                          <button className="btn btn--sm" type="button" onClick={() => setChangelogOpen(true)}>
                            <Icon name="book" />查看更新日志
                          </button>
                        </div>
                      </div>
                    </section>

                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="users" />原作者</div>
                        <span className="dsk-card-sub">{APP_REPO_OWNER}</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">QQ 群</div><div className="dsk-note-line">{APP_QQ_GROUP} · 点击打开 QQ 群名片并申请加群</div></div>
                          <button className="btn btn--sm" type="button" onClick={() => store.joinAuthorQQGroup()}>
                            <Icon name="users" />加入 QQ 群
                          </button>
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">软件官网</div><div className="dsk-note-line">{APP_WEBSITE_LABEL} · 在外部浏览器打开</div></div>
                          <button className="btn btn--sm" type="button" onClick={() => store.openAuthorWebsite()}>
                            <Icon name="world" />访问官网
                          </button>
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">GitHub 仓库</div><div className="dsk-note-line">{APP_REPO_LABEL} · 在软件内查看仓库详情</div></div>
                          <button className="btn btn--sm" type="button" onClick={() => store.openAuthorRepository()}>
                            <Icon name="link" />查看仓库
                          </button>
                        </div>
                      </div>
                    </section>

                    <section className="dsk-card">
                      <div className="dsk-card-head">
                        <div className="dsk-card-title"><Icon name="package" />应用更新</div>
                        <span className="dsk-card-sub">当前版本 v{update.currentVersion || APP_VERSION} ({APP_VERSION_CODE})</span>
                      </div>
                      <div className="dsk-card-body">
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">自动检查更新</div><div className="dsk-note-line">启动后及每 6 小时静默检查一次</div></div>
                          <Switch on={settings.autoCheckUpdates} label="自动检查更新" onClick={() => store.updateSettings({ autoCheckUpdates: !settings.autoCheckUpdates })} />
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">自动下载更新</div><div className="dsk-note-line">发现新版本后立即下载：桌面与 Android 优先尝试镜像线路，失败自动切换来源并校验 SHA-256</div></div>
                          <Switch on={settings.autoDownloadUpdates} label="自动下载更新" onClick={() => store.updateSettings({ autoDownloadUpdates: !settings.autoDownloadUpdates })} />
                        </div>
                        <div className="dsk-row-between">
                          <div><div className="dsk-label">检查应用更新</div><div className="dsk-note-line">{update.message || '从 GitHub Releases 获取最新版本'}{update.error ? ` · ${update.error}` : ''}</div></div>
                          <button className="btn btn--sm btn--primary" type="button" disabled={update.phase === 'checking'} onClick={() => void store.checkAppUpdate({ manual: true })}>
                            <Icon name="refresh" />{update.phase === 'checking' ? '检查中…' : update.hasUpdate && update.latest ? `查看 v${update.latest.version}` : '检查更新'}
                          </button>
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </div>

              <div className="dsk-foot-actions">
                <span>设置即时保存 · 最近保存 {savedAt} · 线路池 {mirrorStatusText}</span>
                <div className="acts">
                  <button className="btn btn--ghost" type="button" onClick={() => setConfirmReset(true)}>恢复默认</button>
                  <a className="btn btn--primary" href="#/home" onClick={(e) => { e.preventDefault(); store.navigate('/home'); }}>
                    <Icon name="check" />完成
                  </a>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      <DskStatusbar left={`设置 / ${meta.title} · 已保存`} right={`v${APP_VERSION} (${APP_VERSION_CODE})`} />
      {editor && <MirrorEditor mirror={editor.mirror} onClose={() => setEditor(null)} />}
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} />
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
      <ConfirmDialog
        open={confirmReset}
        title="恢复默认设置？"
        confirmLabel="恢复默认"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          store.resetSettings();
          setConfirmReset(false);
          store.pushToast('设置已恢复默认');
        }}
      >
        <p>下载、并发、镜像池、校验、通知、主题、自动更新、订阅间隔与日志上限将恢复默认值；下载目录、账户令牌、收藏、已下载文件与日志记录不会改变。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmResetMirrors}
        title="恢复默认镜像线路？"
        confirmLabel="恢复默认"
        onCancel={() => setConfirmResetMirrors(false)}
        onConfirm={() => {
          store.resetMirrors();
          setConfirmResetMirrors(false);
        }}
      >
        <p>镜像池将恢复为内置的已校验线路，自定义与导入的线路会被移除；直连回退始终保留。</p>
      </ConfirmDialog>
    </div>
  );
}
