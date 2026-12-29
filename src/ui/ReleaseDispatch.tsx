import { useCallback, useEffect, useState } from 'react';
import { APP_VERSION } from '../lib/version';
import { loadStored, saveStored } from '../lib/storage';
import { getBridge } from '../platform/bridge';
import { store, useAppState } from '../state/store';
import { AppLogo, Icon } from './Icon';

const INTRO_SEEN_KEY = 'ghrd.dispatch.seen';

function platformLabel(): string {
  const platform = getBridge().platform;
  if (platform === 'windows') return 'Windows x64';
  if (platform === 'android') return 'Android';
  if (platform === 'ios') return 'iOS';
  if (platform === 'macos') return 'macOS';
  if (platform === 'linux') return 'Linux';
  return 'Web';
}

function useMirrorSummary() {
  const { settings } = useAppState();
  const configured = settings.fixedMirror !== 'auto'
    ? settings.mirrors.find((mirror) => mirror.id === settings.fixedMirror)
    : undefined;
  const fastest = [...settings.mirrors].sort((a, b) => a.latencyMs - b.latencyMs)[0];
  const mirror = configured ?? fastest;
  if (!mirror || mirror.id === 'direct') {
    return {
      node: settings.fixedMirror === 'auto' ? '自动选路' : '直连',
      detail: '直连 GitHub',
    };
  }
  const status = mirror.lastTestOk === false
    ? '不可用'
    : mirror.lastTestOk
      ? `${mirror.latencyMs} ms`
      : '待测速';
  return {
    node: settings.fixedMirror === 'auto' ? '自动选路' : mirror.name,
    detail: `${settings.fixedMirror === 'auto' ? '自动' : '固定'} · ${mirror.name} · ${status}`,
  };
}

function useUpdateLabel(): string | null {
  const { update } = useAppState();
  if (update.hasUpdate && update.latest) return `发现新版本 v${update.latest.version}`;
  if (update.phase === 'checking') return '正在检查更新';
  if (update.phase === 'not-available') return '当前已是最新版本';
  return null;
}

function DispatchTicket({ compact = false }: { compact?: boolean }) {
  const platform = platformLabel();
  const mirror = useMirrorSummary();
  const updateLabel = useUpdateLabel();

  return (
    <article className={`dispatch-ticket${compact ? ' dispatch-ticket--compact' : ''}`}>
      <div className="dispatch-ticket__head">
        <div className="dispatch-brand">
          <AppLogo size={36} />
          <span>
            <strong>GH Release</strong>
            <em>RELEASE SHEET</em>
          </span>
        </div>
        <div className="dispatch-no">
          <b>NO. GHRD-{APP_VERSION}</b>
          <span>RELEASE 概览</span>
        </div>
      </div>
      <div className="dispatch-rule" aria-hidden="true" />

      <div className="dispatch-meta">
        <div><span>版本 / VERSION</span><strong>v{APP_VERSION}</strong></div>
        <div><span>平台 / PLATFORM</span><strong>{platform}</strong></div>
        <div><span>校验 / CHECKSUM</span><strong>SHA-256</strong></div>
      </div>

      <div className="dispatch-route">
        <div className="dispatch-route__head">
          <span>线路 / ROUTE</span>
          <strong>{mirror.detail}</strong>
        </div>
        <div className="dispatch-route__line" aria-hidden="true">
          <span className="dispatch-node">GitHub</span>
          <i />
          <span className="dispatch-node dispatch-node--mirror">{mirror.node}</span>
          <i />
          <span className="dispatch-node">本机</span>
        </div>
        {updateLabel && (
          <div className="dispatch-update">
            <Icon name="refresh" size={14} />
            <span>{updateLabel}</span>
          </div>
        )}
      </div>

      <div className="dispatch-ticket__foot">
        <div className="dispatch-barcode" aria-hidden="true">
          <i />
          <span>GHRD · {APP_VERSION} · {platform}</span>
        </div>
        <div className="dispatch-stamp">
          <Icon name="shield-check" size={16} />
          <b>SHA-256</b>
          <span>校验就绪</span>
        </div>
      </div>
    </article>
  );
}

/** 首页常驻调度条；展开后显示完整 Release 票据。 */
export function ReleaseDispatch() {
  const [open, setOpen] = useState(false);
  const mirror = useMirrorSummary();

  return (
    <section className={`release-dispatch${open ? ' is-open' : ''}`} aria-label="Release 调度台">
      <button
        className="release-dispatch__bar"
        type="button"
        aria-expanded={open}
        aria-controls={open ? 'release-dispatch-ticket' : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="release-dispatch__brand">
          <AppLogo size={28} />
          <span>
            <strong>RELEASE SHEET</strong>
            <em>发布调度台</em>
          </span>
        </span>
        <span className="release-dispatch__summary">
          <b>v{APP_VERSION}</b>
          <span>{mirror.detail}</span>
        </span>
        <span className="release-dispatch__stamp">
          <Icon name="shield-check" size={14} />
          SHA-256
        </span>
        <Icon name="chevron-down" size={16} className="icon release-dispatch__chevron" />
      </button>
      {open && (
        <div className="release-dispatch__ticket" id="release-dispatch-ticket">
          <DispatchTicket compact />
        </div>
      )}
    </section>
  );
}

/** 桌面端空详情面板中的大幅调度台票据。 */
export function ReleaseDispatchHero() {
  return (
    <section className="release-dispatch release-dispatch--hero" aria-label="Release 调度台">
      <DispatchTicket />
    </section>
  );
}

function shouldShowIntro(): boolean {
  if (typeof window === 'undefined') return false;
  if (loadStored<string>(INTRO_SEEN_KEY, '') === APP_VERSION) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  return store.getState().route === 'home';
}

/** 启动首屏：每个应用版本只展示一次，点击或按键可跳过。 */
export function ReleaseDispatchIntro() {
  const [visible, setVisible] = useState(shouldShowIntro);
  const dismiss = useCallback(() => {
    setVisible(false);
    saveStored(INTRO_SEEN_KEY, APP_VERSION);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(dismiss, 1900);
    const onKeyDown = () => dismiss();
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [visible, dismiss]);

  if (!visible) return null;

  return (
    <div
      className="dispatch-intro"
      role="dialog"
      aria-modal="true"
      aria-label="Release 调度台"
      onClick={dismiss}
    >
      <button
        className="dispatch-intro__skip"
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          dismiss();
        }}
      >
        跳过
      </button>
      <div className="dispatch-intro__stage">
        <span className="dispatch-intro__eyebrow">GHRD · RELEASE DISPATCH</span>
        <DispatchTicket />
      </div>
    </div>
  );
}
