import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import { registerModalClose } from '../lib/modalStack';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 统一的二次确认弹窗：用于取消/删除下载、清理任务和恢复默认设置等操作。 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = '取消',
  danger = true,
  icon = 'alert-triangle',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const release = registerModalClose(() => onCancelRef.current());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      release();
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  const titleId = `confirm-${Math.abs(hash(title))}-title`;
  return (
    <div className="dialog-layer is-open">
      <button className="dialog-scrim" type="button" aria-label={cancelLabel} onClick={onCancel} />
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <span className={`dialog-icon${danger ? '' : ' dialog-icon--info'}`} aria-hidden="true"><Icon name={icon} size={24} /></span>
        <h2 id={titleId}>{title}</h2>
        {children ? <div className="dialog-body">{children}</div> : null}
        <div className="dialog-actions">
          <button ref={cancelRef} className="btn btn--ghost" type="button" onClick={onCancel}>{cancelLabel}</button>
          <button className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`} type="button" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
  return h;
}
