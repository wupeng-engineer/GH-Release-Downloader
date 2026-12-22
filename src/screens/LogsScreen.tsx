import { useEffect, useMemo, useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppStatusBar } from '../ui/Shell';
import { Icon } from '../ui/Icon';

const LEVEL_LABEL = { e: 'ERROR', w: 'WARN', i: 'INFO' } as const;

export default function LogsScreen() {
  const { logs, logFilter, logLimit, overlay, settings } = useAppState();
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setShowAll(false);
  }, [logFilter]);

  const counts = useMemo(() => {
    const e = logs.filter((l) => l.level === 'e').length;
    const w = logs.filter((l) => l.level === 'w').length;
    return { all: logs.length, e, w, i: logs.length - e - w };
  }, [logs]);

  const filtered = useMemo(() => {
    if (logFilter === 'all') return logs;
    return logs.filter((l) => l.level === logFilter);
  }, [logs, logFilter]);
  const visible = showAll ? filtered : filtered.slice(-40);

  const filters: { key: typeof logFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: counts.all },
    { key: 'e', label: '错误', count: counts.e },
    { key: 'w', label: '警告', count: counts.w },
    { key: 'i', label: '信息', count: counts.i },
  ];

  return (
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button className="icon-btn" type="button" aria-label="返回设置" onClick={() => store.navigate('/settings')}><Icon name="chevron-left" size={24} /></button>
        <div className="detail-title">
          <h1>日志与诊断</h1>
          <div className="eyebrow">LOGGER · 持久保存 · {logLimit} 条</div>
        </div>
        <button className="icon-btn" type="button" aria-label="下载与镜像设置" onClick={() => store.navigate('/settings/download')}><Icon name="server" size={24} /></button>
      </div>

      <main className="content">
        <div className="log-summary" aria-label="日志统计">
          <div className="log-stat"><strong>{counts.all}</strong><span>当前条数</span></div>
          <div className="log-stat log-stat--warn"><strong>{counts.w}</strong><span>警告</span></div>
          <div className="log-stat log-stat--err"><strong>{counts.e}</strong><span>错误</span></div>
        </div>

        <div className="chips chips--scroll" role="tablist" aria-label="日志级别筛选">
          {filters.map((f) => (
            <button key={f.key} className={`chip chip--sm ${logFilter === f.key ? 'is-on' : ''}`} type="button" role="tab" aria-selected={logFilter === f.key} onClick={() => store.setLogFilter(f.key)}>{f.label} {f.count}</button>
          ))}
        </div>

        <section className="card" aria-label="日志列表">
          <div className="log-list">
            {visible.length === 0 && (
              <div className="log-line">
                <span className="log-msg">暂无日志记录。搜索、下载与校验过程会显示在这里。</span>
              </div>
            )}
            {visible.map((l) => (
              <div className="log-line" key={l.id}>
                <span className="log-time">{l.time}</span>
                <span className={`log-lv log-lv--${l.level}`}>{LEVEL_LABEL[l.level]}</span>
                <span className="log-msg">[{l.tag}] {l.message}
                  {l.sub ? <span className="sub">{l.sub}</span> : null}
                </span>
              </div>
            ))}
          </div>
        </section>

        {filtered.length > 40 && !showAll && (
          <button className="btn btn--soft btn--sm" type="button" onClick={() => setShowAll(true)}>显示全部 {filtered.length} 条</button>
        )}
        {filtered.length > 0 && (
          <button className="btn btn--ghost btn--sm" type="button" onClick={() => store.copyLogs()}>复制可见日志</button>
        )}

        <div className="log-actions">
          <button className="btn btn--sm" type="button" onClick={() => void store.exportLogs()}><Icon name="download" size={24} />导出日志</button>
          <button className="btn btn--sm" type="button" onClick={() => store.openOverlay('clearLogs')}><Icon name="trash" size={24} />清空日志</button>
        </div>

        <p className="section-meta" style={{ textAlign: 'center', padding: '0 6px 10px' }}>
          日志在本机持久保存，应用关闭或异常退出后仍可查看，最多保留 {Math.max(100, settings.logLimit || logLimit)} 条；自动脱敏令牌与账户信息，导出为 .txt 文本，Android 保存在 下载/GHReleaseDownloader/
        </p>
      </main>

      {overlay === 'clearLogs' && (
        <div className="dialog-layer">
          <button className="dialog-scrim" type="button" aria-label="取消清空日志" onClick={() => store.closeOverlay()} />
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="clear-log-title">
            <span className="dialog-icon" aria-hidden="true"><Icon name="trash" size={24} /></span>
            <h2 id="clear-log-title">清空全部日志？</h2>
            <p>将移除当前设备上的 {logs.length} 条日志记录（含 {counts.e} 条错误），此操作不可撤销。已导出的日志文件不受影响。</p>
            <div className="dialog-actions">
              <button className="btn btn--ghost" type="button" onClick={() => store.closeOverlay()}>保留日志</button>
              <button className="btn btn--danger" type="button" onClick={() => store.clearLogs()}>清空</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
