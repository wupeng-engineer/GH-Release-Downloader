import { useEffect, useRef, useState } from 'react';
import {
  authorizeGithubDevice,
  getGithubOAuthClientId,
  openGiteeTokenPage,
  openGithubTokenPage,
  type GithubDeviceSession,
} from '../lib/oauth';
import { getBridge } from '../platform/bridge';
import { store } from '../state/store';
import { Icon } from './Icon';

export interface BrowserAuthProps {
  provider: 'github' | 'gitee';
  onToken: (token: string) => void;
}

type Phase = 'idle' | 'starting' | 'waiting' | 'error';

/**
 * 浏览器授权入口：
 * - GitHub 配置了 OAuth Client ID 时走 Device Flow（浏览器输入一次性码，自动回填）；
 *   未配置时打开 GitHub 令牌创建页，由用户粘贴令牌。
 * - Gitee 没有无密钥的设备授权流程，打开个人访问令牌页由用户粘贴。
 */
export function BrowserAuth({ provider, onToken }: BrowserAuthProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [session, setSession] = useState<GithubDeviceSession | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const clientId = provider === 'github' ? getGithubOAuthClientId() : '';

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const openTokenPage = async () => {
    try {
      if (provider === 'github') await openGithubTokenPage();
      else await openGiteeTokenPage();
      store.pushToast('已打开浏览器授权页，创建令牌后粘贴到上方输入框', 'info');
    } catch (err) {
      setPhase('error');
      setError((err as Error).message || '无法打开浏览器');
    }
  };

  const startGithubDevice = async () => {
    if (!clientId) {
      await openTokenPage();
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('starting');
    setError('');
    setSession(null);
    setCopied(false);
    try {
      const token = await authorizeGithubDevice({
        clientId,
        signal: controller.signal,
        onSession: (next) => {
          setSession(next);
          setPhase('waiting');
        },
      });
      if (controller.signal.aborted) return;
      setPhase('idle');
      setSession(null);
      onToken(token);
      store.pushToast('GitHub 浏览器授权成功，令牌已保存', 'ok');
    } catch (err) {
      if (controller.signal.aborted || (err as Error).name === 'AbortError') {
        setPhase('idle');
        setSession(null);
        return;
      }
      setPhase('error');
      setError((err as Error).message || 'GitHub 授权失败');
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
    setSession(null);
    setError('');
  };

  const copyCode = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.userCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      store.pushToast('复制失败，请手动复制设备码', 'warn');
    }
  };

  const openVerification = () => {
    if (!session) return;
    void getBridge().openExternal(session.verificationUri).catch((err: Error) => {
      setError(err.message || '无法打开浏览器');
    });
  };

  const busy = phase === 'starting' || phase === 'waiting';
  const label =
    provider === 'github'
      ? clientId
        ? '浏览器授权'
        : '在浏览器创建令牌'
      : '在浏览器创建令牌';

  return (
    <div className="browser-auth">
      <div className="browser-auth-row">
        <button
          className="btn btn--soft btn--sm"
          type="button"
          disabled={busy}
          onClick={() => {
            if (provider === 'github' && clientId) void startGithubDevice();
            else void openTokenPage();
          }}
        >
          <Icon name="world" size={16} />
          {phase === 'starting' ? '正在请求授权…' : label}
        </button>
        {provider === 'github' && clientId && phase === 'idle' && (
          <button className="btn btn--ghost btn--sm" type="button" onClick={() => void openTokenPage()}>
            改为手动创建令牌
          </button>
        )}
        {phase === 'waiting' && (
          <button className="btn btn--ghost btn--sm" type="button" onClick={cancel}>
            取消授权
          </button>
        )}
      </div>

      {phase === 'waiting' && session && (
        <div className="browser-auth-session" role="status" aria-live="polite">
          <div className="browser-auth-session-line">
            在浏览器中打开
            <button className="browser-auth-link" type="button" onClick={openVerification}>
              GitHub 设备授权页
            </button>
            并输入下面的设备码：
          </div>
          <div className="browser-auth-code">
            <code>{session.userCode}</code>
            <button className="btn btn--ghost btn--sm" type="button" onClick={() => void copyCode()}>
              <Icon name={copied ? 'circle-check' : 'copy'} size={15} />
              {copied ? '已复制' : '复制设备码'}
            </button>
          </div>
          <div className="browser-auth-status">等待在浏览器中完成授权，授权成功后会自动保存令牌…</div>
        </div>
      )}

      {phase === 'error' && error && (
        <p className="browser-auth-error" role="alert">
          <Icon name="alert-triangle" size={15} />
          {error}
        </p>
      )}

      {phase === 'idle' && (
        <p className="browser-auth-hint">
          {provider === 'github'
            ? clientId
              ? '将打开 GitHub 设备授权页；输入一次性设备码并确认后，令牌会自动保存，无需粘贴。'
              : '将打开 GitHub 令牌创建页；创建带 public_repo 权限的令牌后，复制粘贴到上方输入框（如需读取私有仓库可自行添加 repo 权限）。（如需一键设备授权，可配置 OAuth Client ID。）'
            : '将打开 Gitee 个人访问令牌页；创建时勾选 projects 权限，复制到上方输入框。Gitee 公开搜索可直接使用，令牌用于 Star 与接口兜底，目前不支持无密钥的设备授权。'}
        </p>
      )}

      {phase === 'error' && (
        <button className="browser-auth-link browser-auth-retry" type="button" onClick={() => setPhase('idle')}>
          重新选择授权方式
        </button>
      )}
    </div>
  );
}
