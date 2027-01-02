import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { registerModalClose } from '../lib/modalStack';

export interface RepoDescriptionProps {
  /** Raw repository description. Newlines and very long tokens are preserved safely. */
  text: string;
  className?: string;
  emptyText?: string;
  dialogTitle?: string;
}

/** Clamped repository description with a scrollable full-text dialog. */
export function RepoDescription({
  text,
  className = '',
  emptyText = '暂无描述',
  dialogTitle = '仓库说明',
}: RepoDescriptionProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const value = text.trim();

  useEffect(() => {
    if (!open) return;
    const release = registerModalClose(() => setOpen(false));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();
    return () => {
      release();
      window.removeEventListener('keydown', onKeyDown);
      triggerRef.current?.focus();
    };
  }, [open]);

  if (!value || value === emptyText) return <div className={className}>{emptyText}</div>;

  const close = () => setOpen(false);
  const dialog = (
    <div className="description-layer">
      <button className="dialog-scrim" type="button" aria-label={`关闭${dialogTitle}`} onClick={close} />
      <section className="dialog description-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="description-dialog-head">
          <h2 id={titleId}>{dialogTitle}</h2>
          <button ref={closeRef} className="icon-btn" type="button" aria-label={`关闭${dialogTitle}`} onClick={close}>
            <Icon name="x" size={24} />
          </button>
        </div>
        <div className="description-dialog-body" tabIndex={0}>{value}</div>
      </section>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`repo-desc-trigger ${className}`.trim()}
        aria-haspopup="dialog"
        aria-label={`查看完整${dialogTitle}`}
        title={`查看完整${dialogTitle}`}
        onClick={() => setOpen(true)}
      >
        {value}
      </button>
      {open && typeof document !== 'undefined' ? createPortal(dialog, document.body) : null}
    </>
  );
}
