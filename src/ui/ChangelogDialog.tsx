import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { APP_CHANGELOG_MARKDOWN } from '../lib/changelog';
import { renderMarkdown } from '../lib/markdown';
import { APP_VERSION } from '../state/settings';
import { Icon } from './Icon';
import { registerModalClose } from '../lib/modalStack';

export function ChangelogDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const html = useMemo(() => renderMarkdown(APP_CHANGELOG_MARKDOWN), []);

  useEffect(() => {
    if (!open) return;
    const release = registerModalClose(onClose);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();
    return () => {
      release();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="changelog-layer">
      <button className="dialog-scrim" type="button" aria-label="关闭更新日志" onClick={onClose} />
      <section className="dialog changelog-dialog" role="dialog" aria-modal="true" aria-label="更新日志">
        <div className="changelog-dialog-head">
          <div>
            <h2>更新日志</h2>
            <span className="section-meta">CHANGELOG · 当前 v{APP_VERSION}</span>
          </div>
          <button ref={closeRef} className="icon-btn" type="button" aria-label="关闭更新日志" onClick={onClose}>
            <Icon name="x" size={24} />
          </button>
        </div>
        <div
          className="changelog-dialog-body md-body"
          tabIndex={0}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </section>
    </div>,
    document.body,
  );
}
