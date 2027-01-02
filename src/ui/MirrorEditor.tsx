import { useEffect, useState, type FormEvent } from 'react';
import type { Mirror } from '../lib/types';
import { isValidMirrorPrefix } from '../lib/mirror';
import { store } from '../state/store';
import { Icon } from './Icon';
import { registerModalClose } from '../lib/modalStack';

export interface MirrorEditorProps {
  mirror: Mirror | null;
  onClose: () => void;
}

/** Add / edit a mirror route. Built-in proxy routes are editable; direct has no prefix. */
export function MirrorEditor({ mirror, onClose }: MirrorEditorProps) {
  const direct = mirror?.id === 'direct';
  const [name, setName] = useState(mirror?.name ?? '');
  const [prefix, setPrefix] = useState(mirror?.prefix ?? '');
  const [note, setNote] = useState(mirror?.note ?? '');
  const [latency, setLatency] = useState(String(mirror?.latencyMs ?? 260));
  const [error, setError] = useState('');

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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!direct && !isValidMirrorPrefix(prefix)) {
      setError('请输入有效的 HTTPS 镜像前缀地址（仅本机回环地址允许 HTTP）');
      return;
    }
    const latencyMs = Math.max(1, Math.min(99999, Math.round(Number(latency) || 260)));
    const ok = store.saveMirror(
      { name, prefix, note, latencyMs, p50Ms: Math.max(latencyMs, mirror?.p50Ms ?? latencyMs + 30) },
      mirror?.id,
    );
    if (ok) onClose();
    else setError('保存失败，请检查线路名称和前缀是否有效');
  };

  return (
    <div
      className="mirror-editor-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form className="mirror-editor-card" role="dialog" aria-modal="true" aria-label={mirror ? '编辑镜像线路' : '添加镜像线路'} onSubmit={submit}>
        <header className="mirror-editor-head">
          <div>
            <h2>{mirror ? '编辑镜像线路' : '添加镜像线路'}</h2>
            <p>{direct ? '直连线路无需前缀，始终作为回退线路保留。' : '填写镜像前缀，下载时会把原始 GitHub 资产地址拼在其后。'}</p>
          </div>
          <button className="icon-btn" type="button" aria-label="关闭" onClick={onClose}><Icon name="chevron-down" size={24} /></button>
        </header>
        <div className="mirror-editor-body">
          <div className="mirror-editor-field">
            <label htmlFor="mirror-editor-name">线路名称</label>
            <input
              id="mirror-editor-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 GHFast"
              autoFocus
            />
          </div>
          <div className="mirror-editor-field">
            <label htmlFor="mirror-editor-prefix">镜像前缀地址</label>
            <input
              id="mirror-editor-prefix"
              className="input mono"
              value={direct ? '' : prefix}
              disabled={direct}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="https://ghfast.top/"
              inputMode="url"
            />
            <p className="form-hint">仅支持 HTTPS 前缀（本机回环地址除外），不补全路径时自动以 / 结尾；直连线路不可修改。</p>
            {error ? <p className="form-hint form-hint--error">{error}</p> : null}
          </div>
          <div className="mirror-editor-field">
            <label htmlFor="mirror-editor-note">备注</label>
            <input
              id="mirror-editor-note"
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如 备用加速线路"
            />
          </div>
          <div className="mirror-editor-field">
            <label htmlFor="mirror-editor-latency">排序延迟（ms）</label>
            <input
              id="mirror-editor-latency"
              className="input mono"
              type="number"
              min={1}
              max={99999}
              value={latency}
              onChange={(e) => setLatency(e.target.value)}
            />
            <p className="form-hint">仅用于测速前的排序估计；保存后会在下次测速时更新为真实延迟。</p>
          </div>
        </div>
        <footer className="mirror-editor-foot">
          <button className="btn btn--ghost" type="button" onClick={onClose}>取消</button>
          <button className="btn btn--primary" type="submit"><Icon name="check" size={20} />保存线路</button>
        </footer>
      </form>
    </div>
  );
}
