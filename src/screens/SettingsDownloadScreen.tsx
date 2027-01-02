import { useRef, useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppStatusBar } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import type { AccountPlatform, Mirror, MirrorId } from '../lib/types';
import { APP_VERSION } from '../state/settings';
import { MirrorEditor } from '../ui/MirrorEditor';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { formatDateTime } from '../lib/format';
import { DEFAULT_MIRROR_SOURCE_URL } from '../lib/mirrorSource';
import { getBridge } from '../platform/bridge';

const PLATFORM_OPTIONS: { value: AccountPlatform; label: string }[] = [
  { value: 'all', label: '全部平台' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
  { value: 'android', label: 'Android' },
];

const DEFAULT_DIR = '/storage/emulated/0/Download/GHReleaseDownloader/';

function signalClass(mirror: Mirror): 'good' | 'mid' | 'bad' {
  if (mirror.lastTestOk === false) return 'bad';
  if (mirror.lastTestOk === undefined) return 'mid';
  if (mirror.latencyMs <= 250) return 'good';
  if (mirror.latencyMs <= 400) return 'mid';
  return 'bad';
}

export default function SettingsDownloadScreen() {
  const { settings, mirrorTesting, mirrorSourceLoading, mirrorSourceError } = useAppState();
  const showWifiOnly = !getBridge().isDesktop;
  const [editor, setEditor] = useState<{ mirror: Mirror | null } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState<'dir' | 'all' | 'mirrors' | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const mirrors = store.getMirrors();
  const testing = Object.keys(mirrorTesting).length > 0;
  const sourceUpdatedLabel = settings.mirrorSourceUpdatedAt > 0
    ? formatDateTime(settings.mirrorSourceUpdatedAt)
    : '尚未更新';
  const fixedOptions: { value: MirrorId | 'auto'; label: string }[] = [
    { value: 'auto', label: '自动选路' },
    ...mirrors.filter((m) => m.id !== 'direct').map((m) => ({ value: m.id, label: m.name })),
    { value: 'direct', label: '直连' },
  ];

  const update = (patch: Parameters<typeof store.updateSettings>[0]) => store.updateSettings(patch);

  return (
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button className="icon-btn" type="button" aria-label="返回设置" onClick={() => store.navigate('/settings')}><Icon name="chevron-left" size={24} /></button>
        <div className="detail-title">
          <h1>下载与镜像</h1>
          <div className="eyebrow">DOWNLOAD · MIRROR &amp; VERIFY</div>
        </div>
        <button className="icon-btn" type="button" aria-label="查看运行日志" onClick={() => store.navigate('/logs')}><Icon name="terminal" size={24} /></button>
      </div>

      <main className="content">
        <section className="card form-card" aria-label="默认下载">
          <div className="form-block">
            <div className="form-block-head">
              <div className="form-block-title"><Icon name="device-desktop" size={24} />默认下载</div>
              <span className="section-meta">仅影响新任务</span>
            </div>
            <div className="field">
              <span className="field-label">默认平台</span>
              <div className="chips">
                {PLATFORM_OPTIONS.map((p) => (
                  <button key={p.value} className={`chip ${settings.defaultPlatform === p.value ? 'is-on' : ''}`} type="button" onClick={() => update({ defaultPlatform: p.value })}>{p.label}</button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="field-label">资产类型</span>
              <div className="chips">
                <button className={`chip ${settings.includePrerelease ? 'is-on' : ''}`} type="button" onClick={() => update({ includePrerelease: !settings.includePrerelease })}>含预发布</button>
                <button className={`chip ${settings.includeSource ? 'is-on' : ''}`} type="button" onClick={() => update({ includeSource: !settings.includeSource })}>源码包</button>
              </div>
              <p className="form-hint">开启「含预发布」后，Release 列表会同时展示 pre-release 版本；若仓库只有预发布版本则始终显示。</p>
            </div>
            <div className="field">
              <span className="field-label">下载目录</span>
              <div className="path-field">
                <Icon name="folder" size={24} />
                <span>{settings.downloadDir || DEFAULT_DIR}</span>
              </div>
              <div className="inline-field" style={{ marginTop: 2 }}>
                <button className="btn btn--sm" type="button" style={{ flex: 1 }} onClick={() => store.pickDirectory()}>选择目录</button>
                <button className="btn btn--sm btn--ghost" type="button" style={{ flex: 1 }} onClick={() => setResetConfirm('dir')}>恢复默认</button>
              </div>
              <p className="form-hint">默认隔离在 Download/GHReleaseDownloader/，避免与系统下载目录混在一起。</p>
            </div>
          </div>
        </section>

        <section className="card form-card" aria-label="并发与连接">
          <div className="form-block">
            <div className="form-block-head">
              <div className="form-block-title"><Icon name="server" size={24} />并发与连接</div>
              <span className="section-meta">断点续传已开启</span>
            </div>
            <div className="step-row">
              <div>
                <div className="step-label">同时下载任务数</div>
                <div className="step-note">队列中最多并行 {settings.concurrency} 个任务</div>
              </div>
              <span className="step">
                <button type="button" aria-label="减少并发" onClick={() => update({ concurrency: Math.max(1, settings.concurrency - 1) })}>−</button>
                <output>{settings.concurrency}</output>
                <button type="button" aria-label="增加并发" onClick={() => update({ concurrency: Math.min(8, settings.concurrency + 1) })}>+</button>
              </span>
            </div>
            <div className="step-row">
              <div>
                <div className="step-label">单任务分段连接数</div>
                <div className="step-note">每段独立续传 · 过高可能触发限流</div>
              </div>
              <span className="step">
                <button type="button" aria-label="减少分段" onClick={() => update({ segments: Math.max(1, settings.segments - 1) })}>−</button>
                <output>{settings.segments}</output>
                <button type="button" aria-label="增加分段" onClick={() => update({ segments: Math.min(16, settings.segments + 1) })}>+</button>
              </span>
            </div>
            {showWifiOnly && <div className="switch-row">
              <div className="switch-main">
                <div className="switch-title">仅 Wi-Fi 下载</div>
                <div className="switch-sub">流量环境下任务自动暂停，恢复 Wi-Fi 后继续</div>
              </div>
              <button className={`switch ${settings.onlyWifi ? 'is-on' : ''}`} type="button" role="switch" aria-checked={settings.onlyWifi} aria-label="仅 Wi-Fi 下载" onClick={() => update({ onlyWifi: !settings.onlyWifi })} />
            </div>}
            <div className="switch-row">
              <div className="switch-main">
                <div className="switch-title">下载完成通知</div>
                <div className="switch-sub">完成后在通知栏提示，可一键打开文件</div>
              </div>
              <button className={`switch ${settings.downloadNotifications ? 'is-on' : ''}`} type="button" role="switch" aria-checked={settings.downloadNotifications} aria-label="下载完成通知" onClick={() => update({ downloadNotifications: !settings.downloadNotifications })} />
            </div>
          </div>
        </section>

        <section className="card form-card" aria-label="线路池与镜像">
          <div className="form-block">
            <div className="form-block-head">
              <div className="form-block-title"><Icon name="cloud" size={24} />线路池与镜像</div>
              <div className="mirror-head-actions">
                <button className="btn btn--sm" type="button" onClick={() => setEditor({ mirror: null })}><Icon name="plus" size={24} />新增线路</button>
                <button className="btn btn--sm btn--ghost" type="button" disabled={testing} onClick={() => void store.refreshMirrors()}><Icon name="refresh" size={24} />{testing ? '测速中…' : '测速'}</button>
                <button className="btn btn--sm btn--ghost" type="button" onClick={() => setResetConfirm('mirrors')}>恢复默认</button>
              </div>
            </div>
            <p className="form-hint">测速会实际请求公开 Release 测试文件（直连探测 GitHub API）并更新延迟与可用状态；自动选路按延迟从低到高并保留直连回退。部分线路来自 MirrorHub（节点由 MirrorHub 提供，mihsian77.github.io/MirrorHub），可用性以本地测速为准。</p>
            <div className="mirror-list">
              {mirrors.map((m, i) => {
                const sig = signalClass(m);
                const picked = settings.fixedMirror === m.id;
                return (
                  <div key={m.id} className={`mirror-row ${picked ? 'is-picked' : ''}`}>
                    <span className="mirror-rank">{String(i + 1).padStart(2, '0')}</span>
                    <div className="mirror-name">
                      <strong>{m.name}{m.preferred ? <span className="section-meta" style={{ color: 'var(--color-primary)' }}>首选</span> : null}</strong>
                      <span>{m.host} · {m.note}{m.lastTestOk === false && m.lastTestError ? ` · ${m.lastTestError}` : ''}</span>
                    </div>
                    <div className={`mirror-lat ${sig === 'bad' ? 'mirror-lat--bad' : ''}`}>
                      <span className={`signal-bars signal-bars--${sig}`} aria-hidden="true"><i /><i /><i /><i /></span>
                      <strong>{mirrorTesting[m.id] ? '测速中' : m.lastTestOk === false ? '不可用' : m.lastTestOk ? `${m.latencyMs} ms` : '未测速'}</strong>
                    </div>
                    <button className="mirror-pick" type="button" aria-label={`${picked ? '取消固定' : '固定使用'} ${m.name}`} aria-pressed={picked} onClick={() => { update({ fixedMirror: picked ? 'auto' : m.id }); store.pushToast(picked ? '已恢复自动选路' : `已固定使用 ${m.name}`); }}>
                      {picked ? <Icon name="check" size={24} /> : null}
                    </button>
                    <div className="mirror-row-actions">
                      <button className="mirror-mini-btn" type="button" onClick={() => setEditor({ mirror: m })}>编辑</button>
                      {m.id !== 'direct' && (
                        <button
                          className="mirror-mini-btn mirror-mini-btn--danger"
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
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="field">
              <span className="field-label">线路列表 JSON</span>
              <div className="mirror-transfer-actions">
                <button className="btn btn--sm" type="button" onClick={() => void store.exportMirrors()}><Icon name="download" size={24} />导出 JSON</button>
                <button className="btn btn--sm btn--ghost" type="button" onClick={() => importInputRef.current?.click()}><Icon name="upload" size={24} />导入 JSON</button>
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
              <p className="form-hint">先导出 JSON 再编辑：name 是名称，prefix 是镜像前缀（需 https://，通常以 / 结尾），note 是备注；可复制条目添加线路后导入，导入会替换当前代理列表并自动保留直连回退。</p>
            </div>
            <div className="field">
              <span className="field-label">在线线路源</span>
              <div className="inline-field">
                <input
                  className="input mono"
                  type="url"
                  aria-label="在线线路源地址"
                  placeholder={DEFAULT_MIRROR_SOURCE_URL}
                  value={settings.mirrorSourceUrl}
                  onChange={(e) => update({ mirrorSourceUrl: e.target.value })}
                  onBlur={() => {
                    if (!settings.mirrorSourceUrl.trim()) update({ mirrorSourceUrl: DEFAULT_MIRROR_SOURCE_URL });
                  }}
                />
                <button
                  className="btn btn--sm btn--primary"
                  type="button"
                  disabled={mirrorSourceLoading}
                  onClick={() => void store.refreshRemoteMirrors()}
                >
                  <Icon name="refresh" size={24} />{mirrorSourceLoading ? '更新中…' : '更新'}
                </button>
              </div>
              <div className="mirror-source-meta">
                <button
                  className={`chip chip--sm ${settings.mirrorAutoUpdate ? 'is-on' : ''}`}
                  type="button"
                  aria-pressed={settings.mirrorAutoUpdate}
                  onClick={() => {
                    update({ mirrorAutoUpdate: !settings.mirrorAutoUpdate });
                    store.pushToast(settings.mirrorAutoUpdate ? '已关闭线路源自动更新' : '已开启线路源自动更新');
                  }}
                >
                  启动自动更新 · {settings.mirrorAutoUpdate ? '开' : '关'}
                </button>
                <span className="section-meta">上次更新 {sourceUpdatedLabel}</span>
              </div>
              {mirrorSourceError && (
                <p className="form-hint" style={{ color: 'var(--color-danger)' }}>更新失败：{mirrorSourceError}</p>
              )}
              <p className="form-hint">从 GitHub Pages / raw 自动回退，也会尝试通过当前镜像线路获取并校验签名的 JSON。更新只替换内置线路，自定义线路和直连回退保留；自动更新每 24 小时最多一次。</p>
            </div>
            <div className="field">
              <span className="field-label">固定线路</span>
              <div className="chips">
                {fixedOptions.map((o) => (
                  <button key={o.value} className={`chip ${settings.fixedMirror === o.value ? 'is-on' : ''}`} type="button" onClick={() => update({ fixedMirror: o.value })}>{o.label}</button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="card form-card" aria-label="校验与安装">
          <div className="form-block">
            <div className="form-block-head">
              <div className="form-block-title"><Icon name="shield-check" size={24} />校验与安装</div>
              <span className="section-meta">v{APP_VERSION}</span>
            </div>
            <div className="switch-row">
              <div className="switch-main">
                <div className="switch-title">下载完成后自动校验</div>
                <div className="switch-sub">优先读取资产 digest，其次同 Release 的 .sha256 / checksum 资产</div>
              </div>
              <button className={`switch ${settings.autoVerify ? 'is-on' : ''}`} type="button" role="switch" aria-checked={settings.autoVerify} aria-label="自动校验" onClick={() => update({ autoVerify: !settings.autoVerify })} />
            </div>
            <div className="switch-row">
              <div className="switch-main">
                <div className="switch-title">Android APK 自动安装</div>
                <div className="switch-sub">仅在 SHA-256 校验通过后拉起系统安装器</div>
              </div>
              <button className={`switch ${settings.autoInstallApk ? 'is-on' : ''}`} type="button" role="switch" aria-checked={settings.autoInstallApk} aria-label="自动安装 APK" onClick={() => update({ autoInstallApk: !settings.autoInstallApk })} />
            </div>
            <div className="platform-note">
              <Icon name="shield" size={24} />
              <div>
                <strong>校验策略说明</strong>
                <p>找不到可信摘要时标记为「无校验源」并可照常使用文件；若计算值与摘要不符，卡片标红并保留文件，不自动删除。</p>
              </div>
            </div>
          </div>
        </section>

        <div className="inline-field">
          <button className="btn btn--ghost" type="button" style={{ flex: 1 }} onClick={() => setResetConfirm('all')}>恢复默认</button>
          <button className="btn btn--primary" type="button" style={{ flex: 1 }} onClick={() => { store.pushToast('设置已保存'); store.navigate('/settings'); }}><Icon name="check" size={24} />保存并返回</button>
        </div>
      </main>
      {editor && <MirrorEditor mirror={editor.mirror} onClose={() => setEditor(null)} />}
      <ConfirmDialog
        open={resetConfirm !== null}
        title={resetConfirm === 'dir' ? '恢复默认下载目录？' : resetConfirm === 'mirrors' ? '恢复默认镜像线路？' : '恢复默认设置？'}
        confirmLabel="恢复默认"
        onCancel={() => setResetConfirm(null)}
        onConfirm={() => {
          if (resetConfirm === 'dir') {
            update({ downloadDir: DEFAULT_DIR });
            store.pushToast('已恢复默认下载目录');
          } else if (resetConfirm === 'mirrors') {
            store.resetMirrors();
          } else {
            store.resetSettings();
            store.pushToast('设置已恢复默认');
          }
          setResetConfirm(null);
        }}
      >
        <p>{resetConfirm === 'dir' ? '下载目录将恢复为默认的 Download/GHReleaseDownloader/，已下载的文件不会被移动或删除。' : resetConfirm === 'mirrors' ? '镜像池将恢复为内置的已校验线路，自定义与导入的线路会被移除；直连回退始终保留。' : '下载、并发、镜像池、校验、通知、主题、自动更新、订阅间隔与日志上限都将恢复默认值，自定义镜像线路也会被重置；下载目录、账户令牌、收藏与已下载文件不会改变。'}</p>
      </ConfirmDialog>
    </div>
  );
}
