import { useEffect, useMemo } from 'react';
import { store, useAppState } from '../state/store';
import { formatBytes } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';
import { updateModeText } from '../lib/update';
import { Icon } from './Icon';

function formatDate(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export default function UpdateModal() {
  const { update } = useAppState();
  const notesHtml = useMemo(
    () => (update.latest?.notes ? renderMarkdown(update.latest.notes) : ''),
    [update.latest?.notes],
  );

  useEffect(() => {
    if (!update.modalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && update.phase !== 'installing') store.dismissUpdateModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [update.modalOpen, update.phase]);

  if (!update.modalOpen) return null;

  const latest = update.latest;
  const busy = update.phase === 'checking' || update.phase === 'installing';
  const downloading = update.phase === 'downloading';
  const progress = update.progress !== null ? Math.min(100, Math.max(0, Math.round(update.progress))) : 0;
  const modeLabel = updateModeText(update.mode);
  const checkedLabel = update.checkedAt
    ? new Date(update.checkedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : '';

  const title =
    update.phase === 'checking'
      ? '检查更新'
      : update.phase === 'not-available'
        ? '已是最新版本'
        : update.phase === 'downloading'
          ? `正在下载 v${latest?.version ?? ''}`
          : update.phase === 'ready' || update.phase === 'installing'
            ? '更新已准备就绪'
            : update.phase === 'error'
              ? (update.message || '检查更新失败')
              : latest
                ? `发现新版本 v${latest.version}`
                : '应用更新';

  const showRelease = Boolean(latest) && !busy && update.phase !== 'not-available' && update.phase !== 'error';
  const canInstall = update.phase === 'ready' && Boolean(latest);
  const canDownload = update.phase === 'available' && update.mode !== 'web' && Boolean(update.asset);

  return (
    <div className="update-layer" role="presentation">
      <button type="button" className="update-scrim" aria-label="关闭更新窗口" onClick={() => { if (!busy) store.dismissUpdateModal(); }} />
      <section className="update-card" role="dialog" aria-modal="true" aria-label="应用更新">
        <header className="update-head">
          <div className="update-head-main">
            <span className={`update-glyph${update.hasUpdate ? ' is-new' : ''}`} aria-hidden="true">
              <Icon name={update.phase === 'error' ? 'alert-triangle' : 'download'} size={20} />
            </span>
            <div>
              <div className="update-title">{title}</div>
              <div className="update-sub">
                {busy || downloading
                  ? (update.message || '请稍候…')
                  : update.phase === 'not-available'
                    ? `当前版本 v${update.currentVersion} 已是最新`
                    : latest
                      ? `当前 v${update.currentVersion} → 最新 v${latest.version}`
                      : `当前版本 v${update.currentVersion}`}
              </div>
            </div>
          </div>
          <button className="icon-btn" type="button" aria-label="关闭" onClick={() => store.dismissUpdateModal()} disabled={update.phase === 'installing'}>
            <Icon name="chevron-down" size={20} />
          </button>
        </header>

        <div className="update-body">
          {update.phase === 'checking' && (
            <div className="update-state">
              <span className="spinner" />
              <span>{update.message || '正在检查最新版本…'}</span>
            </div>
          )}

          {update.phase === 'installing' && (
            <div className="update-state">
              <span className="spinner" />
              <span>{update.message || '正在安装更新…'}</span>
            </div>
          )}

          {update.phase === 'error' && (
            <div className="update-error">
              <strong>{update.message || '更新失败'}</strong>
              <p>{update.error || '无法完成更新，请稍后重试或前往发布页面手动下载。'}</p>
            </div>
          )}

          {downloading && (
            <div className="update-progress-block">
              <div className="update-progress-top">
                <strong>{progress}%</strong>
                <span>{update.message || '正在下载更新包…'}</span>
              </div>
              <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <span style={{ width: `${progress}%` }} />
              </div>
              <div className="update-progress-meta">
                <span>
                  {update.totalBytes
                    ? `${formatBytes(update.downloadedBytes)} / ${formatBytes(update.totalBytes)}`
                    : update.downloadedBytes
                      ? formatBytes(update.downloadedBytes)
                      : '准备下载…'}
                </span>
                <span>{modeLabel}</span>
              </div>
            </div>
          )}

          {showRelease && latest && (
            <>
              <div className="update-meta">
                <div><span>最新版本</span><strong>v{latest.version}</strong></div>
                <div><span>更新方式</span><strong>{modeLabel}</strong></div>
                <div><span>安装包</span><strong title={update.asset?.name ?? ''}>{update.asset ? `${update.asset.name}${update.asset.size ? ` · ${formatBytes(update.asset.size)}` : ''}` : '暂无可用安装包'}</strong></div>
                <div><span>发布时间</span><strong>{formatDate(latest.publishedAt) || '—'}</strong></div>
              </div>
              <div className="update-notes-label">更新日志</div>
              <div className="md-body update-notes" dangerouslySetInnerHTML={{ __html: notesHtml }} />
            </>
          )}

          {update.phase === 'not-available' && (
            <div className="update-state">
              <span className="update-ok" aria-hidden="true"><Icon name="circle-check" size={26} /></span>
              <span>{update.message || `当前已是最新版本 v${update.currentVersion}`}</span>
            </div>
          )}
        </div>

        <footer className="update-foot">
          <span className="update-foot-meta">
            {modeLabel}{checkedLabel ? ` · 检查于 ${checkedLabel}` : ''}
          </span>
          <div className="update-actions">
            {update.phase === 'error' && (
              <button
                className="btn btn--primary"
                type="button"
                onClick={() => {
                  if (update.latest && update.hasUpdate && update.asset && update.mode !== 'web') void store.downloadAppUpdate();
                  else void store.checkAppUpdate({ manual: true });
                }}
              >重试</button>
            )}
            {update.phase === 'not-available' && (
              <button className="btn" type="button" onClick={() => void store.checkAppUpdate({ manual: true })}>重新检查</button>
            )}
            {update.phase === 'available' && (
              <>
                <button className="btn" type="button" onClick={() => store.dismissUpdateModal()}>稍后提醒</button>
                {canDownload ? (
                  <button className="btn btn--primary" type="button" onClick={() => void store.downloadAppUpdate()}>
                    <Icon name="download" size={16} />下载更新
                  </button>
                ) : (
                  <button className="btn btn--primary" type="button" onClick={() => { store.openUpdatePage(); store.dismissUpdateModal(); }}>
                    前往发布页
                  </button>
                )}
              </>
            )}
            {downloading && (
              <button className="btn" type="button" onClick={() => store.dismissUpdateModal()}>后台下载</button>
            )}
            {canInstall && (
              <>
                <button className="btn" type="button" onClick={() => store.dismissUpdateModal()}>稍后安装</button>
                <button className="btn btn--primary" type="button" onClick={() => void store.installAppUpdate()}>
                  {update.mode === 'incremental' ? '立即重启并安装' : update.mode === 'android' ? '安装 APK' : '运行安装程序'}
                </button>
              </>
            )}
            {(update.phase === 'idle' || update.phase === 'checking') && (
              <>
                <button className="btn" type="button" onClick={() => store.dismissUpdateModal()}>关闭</button>
                {update.phase === 'idle' && (
                  <button className="btn btn--primary" type="button" onClick={() => void store.checkAppUpdate({ manual: true })}>检查更新</button>
                )}
              </>
            )}
            {update.phase === 'not-available' && (
              <button className="btn btn--primary" type="button" onClick={() => store.dismissUpdateModal()}>完成</button>
            )}
            {update.phase === 'error' && (
              <button className="btn" type="button" onClick={() => store.dismissUpdateModal()}>关闭</button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
