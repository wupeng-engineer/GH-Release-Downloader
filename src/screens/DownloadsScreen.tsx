import { useState } from 'react';
import { store, useAppState } from '../state/store';
import type { DownloadTask, TaskStatus } from '../lib/types';
import { AppNav, AppStatusBar, AppTopBar, EmptyHint } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { formatBytes, formatClock, formatSpeed } from '../lib/format';
import { shortDigest } from '../lib/verify';
import { MirrorPicker } from '../ui/MirrorPicker';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { getBridge } from '../platform/bridge';

const TASK_STATUS: Record<TaskStatus, { label: string; cls: string; seal: string; sealCls: string; labelCls: string }> = {
  queued: { label: '排队中', cls: 'st--paused', seal: '候', sealCls: 'seal--none', labelCls: 'verify-label--none' },
  running: { label: '下载中', cls: 'st--run', seal: '待', sealCls: 'seal--none', labelCls: 'verify-label--none' },
  paused: { label: '已暂停', cls: 'st--paused', seal: '停', sealCls: 'seal--none', labelCls: 'verify-label--none' },
  verifying: { label: '校验中', cls: 'st--verify', seal: '验', sealCls: 'seal--pend', labelCls: 'verify-label--pend' },
  'verify-pending': { label: '待校验', cls: 'st--verify', seal: '待', sealCls: 'seal--pend', labelCls: 'verify-label--pend' },
  completed: { label: '已完成', cls: 'st--done', seal: '通过', sealCls: 'seal--pass', labelCls: 'verify-label--pass' },
  'verify-failed': { label: '校验失败', cls: 'st--fail', seal: '失败', sealCls: 'seal--fail', labelCls: 'verify-label--fail' },
  failed: { label: '失败', cls: 'st--fail', seal: '失败', sealCls: 'seal--fail', labelCls: 'verify-label--fail' },
  cancelled: { label: '已取消', cls: 'st--paused', seal: '止', sealCls: 'seal--none', labelCls: 'verify-label--none' },
};

interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel: string;
  icon?: string;
  onConfirm: () => void;
}

function TaskCard({ task, requestConfirm }: { task: DownloadTask; requestConfirm: (req: ConfirmRequest) => void }) {
  const [pickingMirror, setPickingMirror] = useState(false);
  const st = TASK_STATUS[task.status] ?? TASK_STATUS.queued;
  const percent = Math.max(0, Math.min(100, task.percent));
  const fillCls = task.status === 'verifying' || task.status === 'verify-pending' ? 'progress-fill--verify' : task.status === 'completed' ? 'progress-fill--done' : task.status === 'paused' ? 'progress-fill--paused' : task.status === 'failed' || task.status === 'verify-failed' ? 'progress-fill--fail' : '';
  const verified = task.status === 'completed' && task.verified;
  const verifyLabel = task.status === 'completed'
    ? verified
      ? '校验通过 · SHA-256 一致'
      : task.expectedDigest
        ? '下载完成 · 未校验'
        : '下载完成 · 无校验源'
    : task.status === 'verify-failed'
      ? '校验失败 · 摘要不一致'
      : task.status === 'verifying'
        ? '正在计算 SHA-256'
        : task.status === 'verify-pending'
          ? '下载完成，等待继续校验'
        : task.status === 'failed'
          ? '下载失败，未完成校验'
          : task.expectedDigest
            ? '待下载完成后校验'
            : '无校验源';
  const verifyIcon = verified ? 'circle-check' : 'shield';
  const verifyClass = task.status === 'completed' && !verified ? 'verify-label--none' : st.labelCls;
  const seal = task.status === 'completed' && !verified ? '完成' : st.seal;
  const sealClass = task.status === 'completed' && !verified ? 'seal--none' : st.sealCls;
  const sealText = task.status === 'completed'
    ? (verified ? 'SHA-256' : 'UNVERIFIED')
    : task.status === 'verify-failed' || task.status === 'failed'
      ? 'FAILED'
      : task.status === 'verifying'
        ? 'CHECKING'
        : 'PENDING';
  const canDeleteSavedFile = getBridge().isDesktop || getBridge().isCapacitor;
  const showActions = task.status === 'running' || task.status === 'paused' || task.status === 'queued' || task.status === 'failed' || task.status === 'verify-failed' || task.status === 'verify-pending' || task.status === 'cancelled' || task.status === 'completed';
  const cancelWithConfirm = () => requestConfirm({
    title: '取消下载？',
    text: '取消后会清理该任务已下载的临时分片，之后需要重新下载。',
    confirmLabel: '取消下载',
    onConfirm: () => store.cancelTask(task.id),
  });
  const deleteWithConfirm = () => requestConfirm({
    title: '删除任务？',
    text: task.status === 'completed'
      ? canDeleteSavedFile
        ? '将从列表中移除该任务记录，并删除已下载到本地的文件。'
        : '将从列表中移除该任务记录；浏览器端无法删除浏览器下载的文件。'
      : canDeleteSavedFile
        ? '将从列表中移除该任务，并清理未完成的临时分片/文件；已下载到本地的文件也会一并删除。'
        : '将从列表中移除该任务，并清理应用内未完成的临时分片；浏览器端无法删除浏览器下载的文件。',
    confirmLabel: '删除',
    icon: 'trash',
    onConfirm: () => store.removeTask(task.id),
  });

  return (
    <article className="manifest" aria-label={`下载任务 ${task.owner}/${task.repo}`}>
      <div className="manifest-top">
        <span className="manifest-glyph" aria-hidden="true"><Icon name="file" size={24} /></span>
        <div className="manifest-id">
          <div className="manifest-repo">{task.owner} / {task.repo} <span className="rr-ver">{task.tag}</span></div>
          <div className="manifest-file">{task.assetName}</div>
        </div>
        <span className={`status-pill ${st.cls}`}><i />{task.demo ? `${st.label} · 演示` : st.label}</span>
      </div>
      <div className="perf" />
      <div className="manifest-body">
        {task.totalBytes > 0 && (
          <div className="progress-row">
            <div className="progress-size">{formatBytes(task.receivedBytes)} <em>/ {formatBytes(task.totalBytes)}</em></div>
            <div className="progress-speed">{task.status === 'running' ? formatSpeed(task.speedBps) : task.status === 'paused' ? '已暂停' : task.status === 'completed' ? '已完成' : task.status === 'verifying' ? '校验中' : task.status === 'verify-pending' ? '待校验' : ''}</div>
          </div>
        )}
        <div className="progress-track"><div className={`progress-fill ${fillCls}`} style={{ width: `${task.status === 'completed' ? 100 : percent}%` }} /></div>
        <div className="progress-meta">
          <span>线路 {task.mirrorHost || 'GH-Proxy'} · {task.status === 'paused' || task.status === 'verify-pending' ? '断点已保留' : task.status === 'running' ? '断点续传' : `${task.segments ?? 8} 段连接`}</span>
          <span className="mono">{task.status === 'running' ? `剩余约 ${task.etaSeconds == null ? '--' : formatClock(task.etaSeconds)}` : task.status === 'paused' ? '恢复网络后自动继续' : ''}</span>
        </div>
        {(task.status === 'failed' || task.status === 'verify-pending') && task.error && (
          <div className="task-error">
            <Icon name="alert-triangle" size={24} />
            <div><strong>{task.error}</strong><span>{task.errorDetail || '可换源继续，断点不会丢失'}</span></div>
          </div>
        )}
        {task.status === 'cancelled' && (
          <div className="section-meta">下载已取消 · 断点文件已清理，可重新下载或切换线路后重新开始。</div>
        )}
        <div className="verify-line">
          <div className="verify-text">
            <span className={`verify-label ${verifyClass}`}><Icon name={verifyIcon} size={24} />{verifyLabel}</span>
            <span className="verify-hash">
              {task.expectedDigest ? `${shortDigest(task.expectedDigest)} · 来源 ${task.digestSource === 'checksums' ? 'checksum 资产' : task.digestSource === 'sha256' ? '.sha256 文件' : '资产 digest'}` : 'SHA-256 · 无 digest'}
            </span>
          </div>
          <div className={`seal ${sealClass}`} aria-hidden="true"><strong>{seal}</strong><span>{sealText}</span></div>
        </div>
        {showActions && (
          <div className="task-actions">
            {task.status === 'running' && (
              <>
                <button className="btn btn--soft" type="button" onClick={() => store.pauseTask(task.id)}><Icon name="player-pause" size={24} />暂停</button>
                <button className="btn btn--ghost" type="button" onClick={cancelWithConfirm}>取消</button>
              </>
            )}
            {task.status === 'paused' && (
              <>
                <button className="btn btn--primary" type="button" onClick={() => store.resumeTask(task.id)}><Icon name="player-play" size={24} />继续</button>
                <button className="btn btn--ghost" type="button" onClick={cancelWithConfirm}>取消</button>
              </>
            )}
            {task.status === 'queued' && (
              <button className="btn btn--ghost" type="button" onClick={cancelWithConfirm}>取消</button>
            )}
            {(task.status === 'failed' || task.status === 'verify-failed') && (
              <>
                <button className="btn btn--primary" type="button" onClick={() => store.retryTask(task.id)}><Icon name="refresh" size={24} />重试</button>
                <button className="btn btn--soft" type="button" onClick={() => setPickingMirror(true)}><Icon name="server" size={24} />换源</button>
                <button className="btn btn--soft" type="button" onClick={() => store.openTaskFile(task.id)}><Icon name="folder-open" size={24} />打开文件</button>
              </>
            )}
            {task.status === 'cancelled' && (
              <>
                <button className="btn btn--primary" type="button" onClick={() => store.retryTask(task.id)}><Icon name="refresh" size={24} />重新下载</button>
                <button className="btn btn--soft" type="button" onClick={() => setPickingMirror(true)}><Icon name="server" size={24} />换源</button>
              </>
            )}
            {task.status === 'verify-pending' && (
              <>
                <button className="btn btn--primary" type="button" onClick={() => store.verifyPendingTask(task.id)}><Icon name="shield" size={24} />继续校验</button>
                <button className="btn btn--ghost btn--danger" type="button" onClick={deleteWithConfirm}>删除</button>
              </>
            )}
            {task.status === 'completed' && (
              <>
                <button className="btn btn--primary" type="button" onClick={() => store.openTaskFile(task.id)}><Icon name="folder-open" size={24} />打开文件</button>
                <button className="btn btn--icon" type="button" aria-label="复制下载链接" onClick={() => { void navigator.clipboard?.writeText(task.assetUrl); store.pushToast('下载链接已复制'); }}><Icon name="link" size={24} /></button>
              </>
            )}
            {task.status !== 'verify-pending' && (
              <button className="btn btn--icon btn--danger" type="button" aria-label="删除任务" onClick={deleteWithConfirm}><Icon name="trash" size={24} /></button>
            )}
          </div>
        )}
      </div>
      {pickingMirror && (
        <MirrorPicker
          title={`为 ${task.assetName} 选择线路`}
          current={task.requestedMirror || task.mirrorId}
          onPick={(mirrorId) => {
            store.retryTask(task.id, mirrorId ?? null);
            setPickingMirror(false);
          }}
          onClose={() => setPickingMirror(false)}
        />
      )}
    </article>
  );
}

function BatchSheet() {
  const { batch, settings } = useAppState();
  const totalSelected = batch.items.reduce((n, it) => n + it.checked.length, 0);
  const selectedBytes = batch.items.reduce((n, it) => n + it.assets.filter((a) => it.checked.includes(a.id)).reduce((s, a) => s + a.size, 0), 0);
  return (
    <div className="sheet-layer sheet-layer--batch" aria-label="批量扫描">
      <button className="sheet-scrim" type="button" aria-label="关闭批量扫描" onClick={() => store.closeOverlay()} />
      <section className="sheet">
        <span className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <div className="sheet-title">批量扫描</div>
            <div className="sheet-sub">多仓库 Release 资产 · 勾选后统一下载</div>
          </div>
          <button className="icon-btn" type="button" aria-label="关闭批量扫描" onClick={() => store.closeOverlay()}><Icon name="chevron-down" size={24} /></button>
        </div>
        <div className="sheet-scroll">
          <div className="field">
            <label className="field-label" htmlFor="batch-repos">仓库列表（每行一个 owner/repo）</label>
            <textarea className="textarea input mono" id="batch-repos" value={batch.input} onChange={(e) => store.setBatchInput(e.target.value)} rows={4} />
          </div>
          <div className="chips" aria-label="批量扫描选项">
            <span className={`chip ${settings.includePrerelease ? 'is-on' : ''}`}>含预发布</span>
            <span className={`chip ${settings.defaultPlatform === 'all' ? 'is-on' : ''}`}>全部平台</span>
            <span className={`chip ${settings.defaultPlatform === 'windows' ? 'is-on' : ''}`}>Windows</span>
            <span className={`chip ${settings.defaultPlatform === 'android' ? 'is-on' : ''}`}>Android</span>
          </div>
          {batch.error && <div className="task-error"><Icon name="alert-triangle" size={24} /><div><strong>{batch.error}</strong></div></div>}
          {batch.scanning && <div className="section-meta">正在扫描 {batch.scanned} / {batch.total}…</div>}
          {!batch.scanning && batch.items.length === 0 && !batch.error && <div className="section-meta">输入仓库列表后点击「扫描」。也支持粘贴完整 GitHub 链接。</div>}
          {batch.items.length > 0 && (
            <div className="scan-result">
              {batch.items.map((it) => (
                <div key={it.id} style={{ display: 'contents' }}>
                  <div className="scan-repo">
                    <Icon name="package" size={24} />
                    {it.repo.owner} / {it.repo.name}
                    <span className="tag">{it.tag} · {it.checked.length} 项</span>
                  </div>
                  {it.assets.map((a) => (
                    <label className="scan-asset" key={a.id}>
                      <input type="checkbox" checked={it.checked.includes(a.id)} onChange={() => store.toggleBatchItem(it.id, a.id)} />
                      <span className="check-box" aria-hidden="true" />
                      <span className="scan-asset-main">
                        <span className="scan-asset-name" style={{ display: 'block' }}>{a.name}</span>
                        <span className="scan-asset-sub"><span>{a.platformLabel || a.platform}</span><span>{formatBytes(a.size)}</span></span>
                      </span>
                      <span className="scan-asset-size">{a.digest ? 'SHA-256' : '无摘要'}</span>
                    </label>
                  ))}
                </div>
              ))}
              {batch.notFound.length > 0 && <div className="section-meta">未找到：{batch.notFound.join('、')}</div>}
            </div>
          )}
        </div>
        <div className="sheet-foot">
          <div style={{ flex: 1 }}>
            <div className="section-meta">{batch.items.length > 0 ? `已选 ${totalSelected} 项 · ${formatBytes(selectedBytes)}` : '等待扫描'}</div>
          </div>
          {batch.items.length === 0 ? (
            <button className="btn btn--primary" type="button" disabled={batch.scanning} onClick={() => void store.scanBatch()}>{batch.scanning ? '扫描中…' : '扫描仓库'}</button>
          ) : (
            <>
              <button className="btn btn--ghost" type="button" onClick={() => store.toggleAllBatchItems()}>全选</button>
              <button className="btn btn--primary" type="button" disabled={totalSelected === 0} onClick={() => { store.addBatchToDownloads(); store.closeOverlay(); }}>下载所选 {totalSelected} 项</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default function DownloadsScreen() {
  const { tasks, taskFilter, overlay, subscriptions, batch } = useAppState();
  const [showAll, setShowAll] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const running = tasks.filter((t) => t.status === 'running' || t.status === 'verifying' || t.status === 'verify-pending' || t.status === 'queued').length;
  const done = tasks.filter((t) => t.status === 'completed').length;
  const failed = tasks.filter((t) => t.status === 'failed' || t.status === 'verify-failed' || t.status === 'cancelled').length;
  const paused = tasks.filter((t) => t.status === 'paused').length;
  const totalDoneBytes = tasks.filter((t) => t.status === 'completed').reduce((s, t) => s + t.totalBytes, 0);
  const filtered = tasks.filter((t) => {
    if (taskFilter === 'running') return t.status === 'running' || t.status === 'verifying' || t.status === 'verify-pending' || t.status === 'queued';
    if (taskFilter === 'done') return t.status === 'completed';
    if (taskFilter === 'failed') return t.status === 'failed' || t.status === 'verify-failed' || t.status === 'cancelled';
    return true;
  });
  const newSubs = subscriptions.filter((s) => s.hasUpdate).length;

  const filters: { key: typeof taskFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: tasks.length },
    { key: 'running', label: '进行中', count: running },
    { key: 'done', label: '已完成', count: done },
    { key: 'failed', label: '失败', count: failed },
  ];

  return (
    <div className="screen">
      <AppStatusBar />
      <AppTopBar
        title="下载"
        eyebrow="TRANSFER · TASKS"
        right={
          <>
            <button className="sub-btn" type="button" onClick={() => store.navigate('/subscriptions')} aria-label="打开订阅页面">
              <Icon name="bell" size={24} />订阅 {subscriptions.length} {newSubs > 0 ? <span className="new">{newSubs} 新</span> : null}
            </button>
            <button className="icon-btn" type="button" aria-label="批量扫描" onClick={() => store.openOverlay('batch')}><Icon name="plus" size={24} /></button>
          </>
        }
      />
      <main className="content">
        <div className="tally" aria-label="下载概览">
          <div className="tally-item tally-item--hot"><div className="tally-num">{running}</div><div className="tally-label">进行中</div></div>
          <div className="tally-item"><div className="tally-num">{done}</div><div className="tally-label">已完成</div></div>
          <div className="tally-item"><div className="tally-num">{formatBytes(totalDoneBytes, 0)}</div><div className="tally-label">已完成流量</div></div>
        </div>

        <div className="section-head">
          <div>
            <div className="section-title">下载任务</div>
            <div className="section-meta">{running} 进行中 · {done} 已完成 · {paused} 暂停 · {failed} 失败</div>
          </div>
          <button className="section-meta" type="button" style={{ color: 'var(--color-primary)', fontWeight: 600, background: 'none', border: 0, cursor: 'pointer' }} onClick={() => store.navigate('/logs')}>运行日志</button>
        </div>

        <div className="chips" aria-label="任务筛选">
          {filters.map((f) => (
            <button key={f.key} type="button" className={`chip ${taskFilter === f.key ? 'is-on' : ''}`} onClick={() => store.setTaskFilter(f.key)}>{f.label} {f.count}</button>
          ))}
          {done > 0 && <button type="button" className="chip" onClick={() => setConfirm({ title: '清理已完成任务？', text: `将移除 ${done} 个已完成任务和已取消任务记录，已下载到本地的文件不会被删除。`, confirmLabel: '清理', icon: 'trash', onConfirm: () => store.clearCompletedTasks() })}>清理已完成</button>}
        </div>

        {filtered.length === 0 ? (
          <EmptyHint
            icon="download"
            title={tasks.length === 0 ? '还没有下载任务' : '当前筛选下没有任务'}
            text={tasks.length === 0 ? '去仓库详情页挑一个 Release 资产开始下载吧。' : '切换筛选条件，或回到详情页添加新任务。'}
            action={<button className="btn btn--primary" type="button" onClick={() => store.navigate('/home')}>去搜索台</button>}
          />
        ) : (
          filtered.slice(0, showAll ? filtered.length : 4).map((t) => <TaskCard key={t.id} task={t} requestConfirm={setConfirm} />)
        )}
        {filtered.length > 4 && !showAll && (
          <button className="btn btn--soft" type="button" onClick={() => setShowAll(true)}>显示全部 {filtered.length} 个任务</button>
        )}
        {batch && overlay === 'batch' && null}
      </main>
      <AppNav />
      {overlay === 'batch' && <BatchSheet />}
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
