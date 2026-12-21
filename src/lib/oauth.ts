import { getBridge } from '../platform/bridge';

export const GITHUB_DEVICE_SCOPE = 'public_repo';
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
export const GITHUB_ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
export const GITHUB_TOKEN_PAGE_URL =
  'https://github.com/settings/tokens/new?scopes=public_repo&description=GH%20Release%20Downloader';
export const GITEE_TOKEN_PAGE_URL = 'https://gitee.com/profile/personal_access_tokens';

export interface GithubDeviceSession {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  intervalSec: number;
}

export interface GithubDeviceFlowOptions {
  clientId: string;
  scope?: string;
  signal?: AbortSignal;
  onSession?: (session: GithubDeviceSession) => void;
}

interface DeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  error_description?: string;
}

interface AccessTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  interval?: number;
}

/**
 * GitHub OAuth App Client ID。
 * 通过 VITE_GITHUB_CLIENT_ID 在构建时注入；也可以在本地调试时写入 localStorage。
 * Client ID 不是密钥，可以安全地随客户端分发。
 */
export function getGithubOAuthClientId(): string {
  const fromEnv = (import.meta.env.VITE_GITHUB_CLIENT_ID as string | undefined)?.trim();
  if (fromEnv) return fromEnv;
  try {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem('ghrd.githubClientId') || '').trim();
    }
  } catch {
    // localStorage 不可用时按未配置处理
  }
  return '';
}

async function postFormJson(
  url: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw abortError();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(params),
      signal: controller.signal,
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(response.ok ? '授权服务返回了无法解析的响应' : `授权服务请求失败（HTTP ${response.status}）`);
    }
    if (!data || typeof data !== 'object') {
      throw new Error('授权服务返回了空响应');
    }
    return data as Record<string, unknown>;
  } catch (err) {
    if (signal?.aborted) throw abortError();
    if (err instanceof DOMException && err.name === 'AbortError') throw new Error('GitHub 授权请求超时，请检查网络后重试');
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function requestDeviceCode(clientId: string, scope: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const bridge = getBridge();
  if (bridge.oauthGithubDeviceCode) {
    return (await bridge.oauthGithubDeviceCode(clientId, scope)) as Record<string, unknown>;
  }
  return postFormJson(GITHUB_DEVICE_CODE_URL, { client_id: clientId, scope }, signal);
}

async function requestAccessToken(clientId: string, deviceCode: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const bridge = getBridge();
  if (bridge.oauthGithubAccessToken) {
    return (await bridge.oauthGithubAccessToken(clientId, deviceCode)) as Record<string, unknown>;
  }
  return postFormJson(GITHUB_ACCESS_TOKEN_URL, {
    client_id: clientId,
    device_code: deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  }, signal);
}

function abortError(): Error {
  const err = new Error('已取消授权');
  err.name = 'AbortError';
  return err;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function describeGithubError(code: string, description?: string): string {
  switch (code) {
    case 'device_flow_disabled':
      return '该 GitHub OAuth App 尚未启用 Device Flow';
    case 'incorrect_client_credentials':
      return 'GitHub OAuth Client ID 无效';
    case 'slow_down':
      return '请求过于频繁，请稍后重试';
    case 'expired_token':
      return '设备码已过期，请重新发起授权';
    case 'access_denied':
      return '已取消 GitHub 授权';
    case 'unsupported_grant_type':
      return '授权类型不受支持，请检查 Client ID 配置';
    default:
      return description?.trim() || `GitHub 授权失败（${code}）`;
  }
}

/**
 * GitHub OAuth Device Flow：
 * 获取一次性设备码 → 打开浏览器 → 轮询 access_token。
 * 成功后返回访问令牌，由调用方写入本地设置。
 */
export async function authorizeGithubDevice(options: GithubDeviceFlowOptions): Promise<string> {
  const { clientId, scope = GITHUB_DEVICE_SCOPE, signal, onSession } = options;
  if (!clientId) throw new Error('未配置 GitHub OAuth Client ID');

  const rawStart = (await requestDeviceCode(clientId, scope, signal)) as DeviceCodeResponse;
  if (!rawStart.device_code || !rawStart.user_code || !rawStart.verification_uri) {
    throw new Error(describeGithubError(rawStart.error || 'invalid_response', rawStart.error_description));
  }

  const session: GithubDeviceSession = {
    deviceCode: rawStart.device_code,
    userCode: rawStart.user_code,
    verificationUri: rawStart.verification_uri,
    expiresIn: Math.max(60, Number(rawStart.expires_in) || 900),
    intervalSec: Math.max(5, Number(rawStart.interval) || 5),
  };
  onSession?.(session);

  // 打开系统默认浏览器；即使被拦截组件里也会展示可点击的验证链接。
  void getBridge().openExternal(session.verificationUri).catch(() => {});

  const deadline = Date.now() + session.expiresIn * 1000;
  let intervalSec = session.intervalSec;
  while (Date.now() < deadline) {
    await wait(intervalSec * 1000, signal);
    const raw = (await requestAccessToken(clientId, session.deviceCode, signal)) as AccessTokenResponse;
    if (raw.access_token) return raw.access_token;
    if (raw.error === 'authorization_pending') continue;
    if (raw.error === 'slow_down') {
      intervalSec = Math.max(intervalSec + 5, Number(raw.interval) || 0);
      continue;
    }
    throw new Error(describeGithubError(raw.error || 'invalid_response', raw.error_description));
  }
  throw new Error('设备码已过期，请重新发起授权');
}

export async function openGithubTokenPage(): Promise<void> {
  await getBridge().openExternal(GITHUB_TOKEN_PAGE_URL);
}

export async function openGiteeTokenPage(): Promise<void> {
  await getBridge().openExternal(GITEE_TOKEN_PAGE_URL);
}
