import { useEffect } from 'react';
import type { Mirror } from '../lib/types';
import { store } from '../state/store';
import { Icon } from './Icon';
import { registerModalClose } from '../lib/modalStack';

export interface MirrorPickerProps {
  title?: string;
  current?: string;
  onPick: (mirrorId?: string) => void;
  onClose: () => void;
}

/** Pick a route for one task. Choosing auto calls onPick without an id. */
export function MirrorPicker({ title = '选择镜像线路', current, onPick, onClose }: MirrorPickerProps) {
  const mirrors: Mirror[] = store.getMirrors();

  useEffect(() => {
    const release = registerModalClose(onClose);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      release();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="mirror-editor-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="mirror-editor-card mirror-picker-card" role="dialog" aria-modal="true" aria-label={title}>
        <header className="mirror-editor-head">
          <div>
            <h2>{title}</h2>
            <p>选择后会尽量保留断点续传；若新线路无法续传或缺少可信校验，将从头下载。</p>
          </div>
          <button className="icon-btn" type="button" aria-label="关闭" onClick={onClose}><Icon name="chevron-down" size={24} /></button>
        </header>
        <div className="mirror-picker-list">
          <button
            className={`mirror-picker-row${!current ? ' is-on' : ''}`}
            type="button"
            onClick={() => onPick(undefined)}
          >
            <span className="mirror-picker-main">
              <strong>自动选路</strong>
              <span>按线路池延迟顺序尝试，直连兜底</span>
            </span>
            {!current ? <Icon name="check" size={20} /> : null}
          </button>
          {mirrors.map((m) => {
            const on = current === m.id;
            const latency = m.lastTestOk === false
              ? `不可用${m.lastTestError ? `（${m.lastTestError}）` : ''}`
              : m.lastTestOk === true
                ? `${m.latencyMs} ms`
                : '未测速';
            return (
              <button
                key={m.id}
                className={`mirror-picker-row${on ? ' is-on' : ''}`}
                type="button"
                onClick={() => onPick(m.id)}
              >
                <span className="mirror-picker-main">
                  <strong>{m.name}{m.id === 'direct' ? ' · 直连' : ''}</strong>
                  <span>{m.host} · {latency}{m.note ? ` · ${m.note}` : ''}</span>
                </span>
                {on ? <Icon name="check" size={20} /> : null}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
