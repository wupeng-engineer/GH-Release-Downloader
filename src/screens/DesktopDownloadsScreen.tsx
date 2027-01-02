import { store, useAppState } from '../state/store';
import { useState } from 'react';
import type { DownloadTask, TaskStatus } from '../lib/types';
import { formatBytes, formatClock, formatSpeed, formatTime } from '../lib/format';
import { Icon } from '../ui/Icon';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';
import { MirrorPicker } from '../ui/MirrorPicker';
import { APP_VERSION } from '../state/settings';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { getBridge } from '../platform/bridge';

interface TaskMeta {
  label: string;
  pill: string;
  seal: string;
  sealCls: string;
  verifyCls: string;
  verify: string;
}

const META: Record<TaskStatus, TaskMeta> = {
  queued: { label: '排队中', pill: 'st--paused', seal: '候', sealCls: 'seal--none', verifyCls: 'verify-inline--none', verify: '等待校验' },
  running: { label: '下载中', pill: 'st--run', seal: '待', sealCls: 'seal--none', verifyCls: 'verify-inline--pend', verify: 'SHA-256 待下载完成' },
  verifying: { label: '校验中', pill: 'st--verify', seal: '验', sealCls: 'seal--pend', verifyCls: 'verify-inline--pend', verify: '正在计算 SHA-256' },
  'verify-pending': { label: '待校验', pill: 'st--verify', seal: '待', sealCls: 'seal--pend', verifyCls: 'verify-inline--pend', verify: '下载完成，等待继续校验' },
  paused: { label: '已暂停', pill: 'st--paused', seal: '停', sealCls: 'seal--none', verifyCls: 'verify-inline--none', verify: '已暂停' },
  completed: { label: '已完成', pill: 'st--done', seal: '通过', sealCls: 'seal--pass', verifyCls: 'verify-inline--pass', verify: 'SHA-256 校验通过' },
  'verify-failed': { label: '校验失败', pill: 'st--fail', seal: '失败', sealCls: 'seal--fail', verifyCls: 'verify-inline--fail', verify: '校验失败' },
  failed: { label: '失败', pill: 'st--fail', seal: '失败', sealCls: 'seal--fail', verifyCls: 'verify-inline--fail', verify: '下载失败' },
  cancelled: { label: '已取消', pill: 'st--paused', seal: '止', sealCls: 'seal--none', verifyCls: 'verify-inline--none', verify: '已取消' },
};

const DIGEST_SOURCE: Record<string, string> = {
  digest: 'github.com release asset digest',
  sha256: '.sha256 校验文件',
  checksums: 'checksum 资产',
  none: '无校验源',
};

function glyphOf(task: DownloadTask): string {
  if (task.platform === 'android' || task.platform === 'ios') return 'device-mobile';
  if (task.platform === 'windows' || task.platform === 'macos' || task.platform === 'linux') return 'device-desktop';
  return 'file';
}

function fillClass(status: TaskStatus): string {
  if (status === 'verifying' || status === 'verify-pending') return 'progress-fill--verify';
  if (status === 'completed') return 'progress-fill--done';
  if (status === 'paused' || status === 'queued' || status === 'cancelled') return 'progress-fill--paused';
  if (status === 'failed' || status === 'verify-failed') return 'progress-fill--fail';
  return '';
}

function isActiveStatus(status: TaskStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'paused' || status === 'verifying' || status === 'verify-pending';
}

interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel: string;
  icon?: string;
  onConfirm: () => void;
}

function FilterTab({ value, label, count, active }: { value: 'all' | 'running' | 'done' | 'failed'; label: string; count: number; active: boolean }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={active ? 'is-on' : ''}
      onClick={() => store.setTaskFilter(value)}
    >{label} <span className="n">{count}</span></button>
  );
}

export default function DesktopDownloadsScreen() {
  const { tasks, activeTaskId, taskFilter, overlay, settings } = useAppState();
  const [pickingMirror, setPickingMirror] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const canDeleteSavedFile = getBridge().isDesktop || getBridge().isCapacitor;
  const active = tasks.find((t) => t.id === activeTaskId) ?? tasks[0] ?? null;
  const runningCount = tasks.filter((t) => t.status === 'running' || t.status === 'verifying' || t.status === 'verify-pending').length;
  const doneCount = tasks.filter((t) => t.status === 'completed').length;
  const pausedCount = tasks.filter((t) => t.status === 'paused' || t.status === 'queued').length;
  const failCount = tasks.filter((t) => t.status === 'failed' || t.status === 'verify-failed' || t.status === 'cancelled').length;
  const activeCount = tasks.filter((t) => isActiveStatus(t.status)).length;
  const visible = tasks.filter((t) => {
    if (taskFilter === 'running') return t.status === 'running' || t.status === 'verifying' || t.status === 'verify-pending' || t.status === 'queued';
    if (taskFilter === 'done') return t.status === 'completed';
    if (taskFilter === 'failed') return t.status === 'failed' || t.status === 'verify-failed' || t.status === 'cancelled';
    return true;
  });
  const speed = tasks.filter((t) => t.status === 'running').reduce((sum, t) => sum + t.speedBps, 0);
  const taskLogs = (active?.logs ?? []).slice(-4);
  const fallbackLogs = taskLogs.length > 0 ? taskLogs : (active ? [] : []);
  const allLogsCount = active?.logs?.length ?? 0;

  const pauseAll = () => {
    const running = tasks.filter((t) => t.status === 'running');
    for (const t of running) store.pauseTask(t.id);
    store.pushToast(running.length > 0 ? `已暂停 ${running.length} 个任务` : '没有正在下载的任务', running.length > 0 ? 'ok' : 'info');
  };

  const taskAction = (task: DownloadTask | null) => {
    if (!task) return null;
    if (task.status === 'running' || task.status === 'queued') {
      return (
        <button className="btn" type="button" onClick={() => store.pauseTask(task.id)}>
          <Icon name="player-pause" size={15} />暂停
        </button>
      );
    }
    if (task.status === 'paused') {
      return (
        <button className="btn" type="button" onClick={() => store.resumeTask(task.id)}>
          <Icon name="player-play" size={15} />继续
        </button>
      );
    }
    if (task.status === 'verify-pending') {
      return (
        <button className="btn" type="button" onClick={() => store.verifyPendingTask(task.id)}>
          <Icon name="shield-check" size={15} />继续校验
        </button>
      );
    }
    if (task.status === 'failed' || task.status === 'verify-failed' || task.status === 'cancelled') {
      return (
        <button className="btn" type="button" onClick={() => store.retryTask(task.id)}>
          <Icon name="refresh" size={15} />{task.status === 'cancelled' ? '重新下载' : '重试'}
        </button>
      );
    }
    if (task.status === 'completed') {
      return (
        <button className="btn" type="button" onClick={() => store.openTaskFile(task.id)}>
          <Icon name="folder-open" size={15} />打开文件
        </button>
      );
    }
    return null;
  };

  const activeMeta = active ? META[active.status] ?? META.queued : null;

  return (
    <div className="dsk-screen">
      <DskTitlebar crumb="下载 / 任务队列" back={{ label: '返回首页', onClick: () => store.navigate('/home') }} />
      <div className="dsk-body">
        <DskSidebar active="downloads" />
        <main className="dsk-main">
          <div className="dsk-downloads">
            <section className="dsk-tasks" aria-label="任务列表">
              <div className="dsk-tasks-head">
                <div className="dsk-tasks-title">
                  <div>
                    <div className="dsk-h1">下载队列</div>
                    <div className="dsk-sub">
                      {runningCount} 下载中 · {doneCount} 已完成 · {pausedCount} 暂停 · {failCount} 失败
                    </div>
                  </div>
                  <div className="dsk-tasks-actions">
                    <a className="btn btn--sm dsk-btn-new" href="#/home" onClick={(e) => { e.preventDefault(); store.navigate('/home'); }}>
                      <Icon name="plus" size={15} />新建 {activeCount > 0 ? <span className="new">{activeCount}</span> : null}
                    </a>
                    <button className="icon-btn" type="button" aria-label="全部暂停" onClick={pauseAll}>
                      <Icon name="player-pause" size={18} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="dsk-filter-tabs" role="tablist" aria-label="任务筛选">
                <FilterTab value="all" label="全部" count={tasks.length} active={taskFilter === 'all'} />
                <FilterTab value="running" label="进行中" count={runningCount} active={taskFilter === 'running'} />
                <FilterTab value="done" label="已完成" count={doneCount} active={taskFilter === 'done'} />
                <FilterTab value="failed" label="失败" count={failCount} active={taskFilter === 'failed'} />
              </div>

              <div className="dsk-task-list">
                {visible.map((task) => {
                  const meta = META[task.status] ?? META.queued;
                  const verified = task.status === 'completed' && task.verified;
                  const displayMeta = task.status === 'completed' && !verified
                    ? {
                      ...meta,
                      verify: task.expectedDigest ? '下载完成 · 未校验' : '下载完成 · 无校验源',
                      verifyCls: 'verify-inline--none',
                      seal: '完成',
                      sealCls: 'seal--none',
                    }
                    : meta;
                  const percent = task.status === 'completed' ? 100 : Math.max(0, Math.min(100, task.percent));
                  const hasSeal = verified || task.status === 'verify-failed' || task.status === 'failed';
                  const verifyIcon = verified ? 'circle-check' : task.status === 'completed' || task.status === 'running' || task.status === 'verifying' || task.status === 'verify-pending' || task.status === 'queued' ? 'shield' : 'alert-triangle';
                  return (
                    <article
                      key={task.id}
                      className={`dsk-task${active?.id === task.id ? ' is-on' : ''}${hasSeal ? ' has-seal' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => store.setActiveTask(task.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter') store.setActiveTask(task.id); }}
                    >
                      {hasSeal && (
                        <span className={`seal ${displayMeta.sealCls}`} aria-hidden="true"><strong>{displayMeta.seal}</strong><span>{task.status === 'completed' ? 'SHA-256' : 'FAILED'}</span></span>
                      )}
                      <div className="dsk-task-top">
                        <span className="dsk-task-glyph" aria-hidden="true"><Icon name={glyphOf(task)} size={16} /></span>
                        <span className="dsk-task-id">
                          <span className="dsk-task-repo">{task.owner} / {task.repo}</span>
                          <span className="dsk-task-file">{task.assetName}</span>
                        </span>
                        <span className={`status-pill ${meta.pill}`}><i />{meta.label}</span>
                      </div>
                      <div className="progress-row">
                        <span className="progress-size">{formatBytes(task.receivedBytes)} <em>/ {formatBytes(task.totalBytes)}</em></span>
                        <span className="progress-speed" style={{ color: task.status === 'completed' ? 'var(--color-success)' : task.status === 'failed' || task.status === 'verify-failed' ? 'var(--color-danger)' : task.status === 'paused' ? 'var(--color-warning)' : undefined }}>
                          {task.status === 'running' ? formatSpeed(task.speedBps) : task.status === 'completed' ? '完成' : task.status === 'paused' ? '仅 Wi-Fi' : task.status === 'failed' || task.status === 'verify-failed' ? '已停止' : task.status === 'verifying' ? '校验中' : task.status === 'verify-pending' ? '待校验' : ''}
                        </span>
                      </div>
                      <div className="progress-track"><div className={`progress-fill ${fillClass(task.status)}`} style={{ width: `${percent}%` }} /></div>
                      <div className="progress-meta">
                        <span>
                          {task.status === 'running' ? `剩余 ${task.etaSeconds == null ? '--' : formatClock(task.etaSeconds)}` : task.status === 'paused' ? '恢复网络后自动继续' : task.status === 'completed' ? `用时 ${task.startedAt && task.finishedAt ? formatClock(Math.max(0, Math.round((task.finishedAt - task.startedAt) / 1000))) : '—'}` : task.status === 'queued' ? '等待空闲连接' : task.status === 'verify-pending' ? '分片已保留，可继续校验' : ''}
                        </span>
                        <span className="mono">{task.status === 'running' ? `${task.segments ?? 8} 段连接 · HTTP Range` : task.status === 'paused' ? '0 段连接' : task.mirrorHost || 'GH-Proxy'}</span>
                      </div>
                      {task.status === 'running' && (
                        <div className="routeline">
                          <span className="route-node route-node--live"><Icon name="server" size={13} /><strong>{task.mirrorHost || 'GH-Proxy'}</strong></span>
                          <span className="route-line" />
                          <span className="route-node">{task.segments ?? 8} 段并行</span>
                        </div>
                      )}
                      {(task.status === 'failed' || task.status === 'verify-failed' || task.status === 'verify-pending') && task.error && (
                        <div className="task-error">
                          <Icon name="alert-triangle" size={18} />
                          <span><strong>{task.error}</strong><span>{task.errorDetail || '文件已保留，可重新下载或忽略并继续使用'}</span></span>
                        </div>
                      )}
                      <div className="dsk-task-foot">
                        <span className={`verify-inline ${displayMeta.verifyCls}`}>
                          <Icon name={verifyIcon} size={13} />{displayMeta.verify}
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--color-muted)' }}>{task.id}</span>
                      </div>
                    </article>
                  );
                })}
                {visible.length === 0 && (
                  <div className="dsk-empty">这里还没有任务，去搜索台选一个 Release 开始下载吧。</div>
                )}
              </div>
            </section>

            <section className="dsk-task-detail" aria-label="任务详情">
              {active && activeMeta ? (
                <>
                  <div className="dsk-td-head">
                    <div>
                      <h1>{active.assetName}</h1>
                      <div className="dsk-td-sub">任务 {active.id} · {active.owner}/{active.repo} · Release {active.tag}</div>
                    </div>
                    <div className="dsk-td-actions">
                      {taskAction(active)}
                      {(active.status === 'cancelled' || active.status === 'failed' || active.status === 'verify-failed') && (
                        <button className="btn" type="button" onClick={() => setPickingMirror(true)}>
                          <Icon name="server" size={15} />换源
                        </button>
                      )}
                      <button className="btn btn--icon" type="button" aria-label="打开下载目录" onClick={() => store.openTaskFile(active.id)}>
                        <Icon name="folder-open" size={18} />
                      </button>
                      <button className="btn btn--icon" type="button" aria-label="移除任务" onClick={() => setConfirm({
                        title: '移除任务？',
                        text: active.status === 'completed'
                          ? canDeleteSavedFile
                            ? '将从列表中移除该任务记录，并删除已下载到本地的文件。'
                            : '将从列表中移除该任务记录；浏览器端无法删除浏览器下载的文件。'
                          : canDeleteSavedFile
                            ? '将从列表中移除该任务，并清理未完成的临时分片/文件；已下载到本地的文件也会一并删除。'
                            : '将从列表中移除该任务，并清理应用内未完成的临时分片；浏览器端无法删除浏览器下载的文件。',
                        confirmLabel: '移除',
                        icon: 'trash',
                        onConfirm: () => store.removeTask(active.id),
                      })}>
                        <Icon name="trash" size={18} />
                      </button>
                    </div>
                  </div>

                  <div className="dsk-td-scroll">
                    <section className="dsk-waybill">
                      <div className="dsk-waybill-head">
                        <span className="dsk-waybill-glyph" aria-hidden="true"><Icon name={glyphOf(active)} size={16} /></span>
                        <span className="dsk-waybill-id">
                          <span className="dsk-waybill-repo">{active.owner} / {active.repo}</span>
                          <span className="dsk-waybill-file">{active.assetName} · {active.platform}</span>
                        </span>
                        <span className={`status-pill ${activeMeta.pill}`}><i />{activeMeta.label}</span>
                      </div>
                      <div className="perf" />
                      <div className="dsk-waybill-body">
                        <div className="dsk-progress-head dsk-waybill-progress">
                          <span className="big">{active.status === 'completed' ? 100 : Math.max(0, Math.min(100, active.percent))}%</span>
                          <span className="size"><em>{formatBytes(active.receivedBytes)}</em> / {formatBytes(active.totalBytes)} · {active.status === 'running' ? formatSpeed(active.speedBps) : activeMeta.label}</span>
                        </div>
                        <div className="progress-track dsk-waybill-progress">
                          <div className={`progress-fill ${fillClass(active.status)}`} style={{ width: `${active.status === 'completed' ? 100 : Math.max(0, Math.min(100, active.percent))}%` }} />
                        </div>
                        <div className="dsk-waybill-route">
                          <span className="route-node"><Icon name="cloud" size={13} />{active.mirrorHost || 'gh-proxy.com'}</span>
                          <span className="route-line" />
                          <span className="route-node route-node--live"><strong>{active.mirrorId || 'GH-Proxy'}</strong> {active.mirrorLatency ?? 128} ms</span>
                          <span className="route-line" />
                          <span className="route-node">{active.segments ?? 8} 段续传</span>
                        </div>
                      </div>
                    </section>

                    <section className="dsk-box dsk-verify" aria-label="校验信息">
                      <div className="dsk-box-head">
                        <div className="dsk-box-title"><Icon name="shield-check" size={15} />SHA-256 校验</div>
                        <span className="dsk-box-sub">{settings.autoVerify ? '下载完成后自动进行' : '自动校验已关闭'}</span>
                      </div>
                      <div className="dsk-verify-grid">
                        <div className="dsk-verify-cell">
                          <div className="lbl">预期摘要 · Release digest</div>
                          <div className="val">{active.expectedDigest || '— 无校验源'}</div>
                        </div>
                        <div className="dsk-verify-cell">
                          <div className="lbl">计算值 · 本地</div>
                          <div className="val">
                            {active.actualDigest || (active.status === 'completed' ? '— 未计算' : active.status === 'verify-pending' ? '— 等待继续校验' : '— 等待下载完成')}
                            {active.status !== 'completed' ? <small>{active.status === 'verify-pending' ? '点击继续校验重新计算' : '下载至 100% 后自动计算'}</small> : null}
                          </div>
                        </div>
                        <div className="dsk-verify-cell">
                          <div className="lbl">摘要来源</div>
                          <div className="val">{DIGEST_SOURCE[active.digestSource ?? 'none'] ?? '无校验源'}<small>{active.digestSource === 'digest' ? '优先于 .sha256 文件' : active.digestSource === 'none' ? '仅记录，不拦截下载' : '校验失败不删除文件'}</small></div>
                        </div>
                        <div className="dsk-verify-cell">
                          <div className="lbl">算法</div>
                          <div className="val">SHA-256 · 64 位十六进制<small>流式计算 · 不额外占用磁盘</small></div>
                        </div>
                      </div>
                      <div className="dsk-verify-foot">
                        <span><strong>校验失败不会自动删除文件</strong>，仅标记任务并保留供复核</span>
                        <span className="mono">v{APP_VERSION}</span>
                      </div>
                    </section>

                    <section className="dsk-box" aria-label="任务日志">
                      <div className="dsk-box-head">
                        <div className="dsk-box-title"><Icon name="terminal" size={15} />任务日志</div>
                        <span className="dsk-box-sub">最近 {fallbackLogs.length} 条</span>
                      </div>
                      <div className="dsk-logtail">
                        {fallbackLogs.map((log) => (
                          <div className="dsk-log-line" key={log.id}>
                            <span className="t">{log.time}</span>
                            <span className={`lv lv--${log.level}`}>{log.level === 'e' ? 'ERR' : log.level === 'w' ? 'WARN' : 'INFO'}</span>
                            <span className="m">{log.message}<small>{log.sub || log.tag}</small></span>
                          </div>
                        ))}
                        {fallbackLogs.length === 0 && <div className="dsk-empty">这个任务还没有可显示的日志。</div>}
                      </div>
                      <a className="dsk-log-more" href="#/logs" onClick={(e) => { e.preventDefault(); store.navigate('/logs'); }}>
                        <Icon name="terminal" size={14} />查看全部日志（{allLogsCount || 0} 条）
                      </a>
                    </section>
                  </div>
                </>
              ) : (
                <div className="dsk-detail-empty">
                  <Icon name="download" size={32} />
                  <strong>还没有下载任务</strong>
                  <span>去搜索台或发现页挑一个 Release 开始下载。</span>
                  <button className="btn btn--primary" type="button" onClick={() => store.navigate('/home')}>去搜索</button>
                </div>
              )}
            </section>
          </div>
        </main>
      </div>

      <DskStatusbar
        left={`队列 ${tasks.length} · 下载中 ${runningCount} · 速度 ${formatSpeed(speed)}`}
        right={`下载目录 ${settings.downloadDir || 'Download/GHReleaseDownloader/'}`}
      />
      {pickingMirror && active && (
        <MirrorPicker
          title={`为 ${active.assetName} 选择线路`}
          current={active.requestedMirror || active.mirrorId}
          onPick={(mirrorId) => {
            store.retryTask(active.id, mirrorId ?? null);
            setPickingMirror(false);
            store.pushToast(mirrorId ? '已切换线路并重新开始下载' : '已按自动选路重新开始下载', 'ok');
          }}
          onClose={() => setPickingMirror(false)}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title || ''}
        confirmLabel={confirm?.confirmLabel || '确认'}
        icon={confirm?.icon || 'alert-triangle'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm?.onConfirm;
          setConfirm(null);
          action?.();
        }}
      >
        <p>{confirm?.text}</p>
      </ConfirmDialog>
    </div>
  );
}
