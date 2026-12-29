export type ApiErrorKind = 'network' | 'not-found' | 'rate-limit' | 'auth' | 'server' | 'timeout' | 'cancelled' | 'bad-request' | 'too-large';

export class ApiError extends Error {
  status: number;
  kind: ApiErrorKind;

  constructor(message: string, kind: ApiErrorKind, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

export interface RequestOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** return raw text instead of JSON */
  text?: boolean;
  /** Inspect response headers, e.g. Gitee's exposed total_count. */
  onHeaders?: (headers: Headers) => void;
}

export interface BinaryResponse {
  bytes: Uint8Array;
  contentType: string;
}

const DEFAULT_TIMEOUT = 20_000;

export async function requestText(url: string, options: RequestOptions = {}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), options.timeoutMs ?? DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new ApiError('请求已取消', 'cancelled');
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: options.headers,
      signal: controller.signal,
    });
    options.onHeaders?.(res.headers);
    if (!res.ok) {
      throw await toApiError(res);
    }
    return await res.text();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (options.signal?.aborted) throw new ApiError('请求已取消', 'cancelled');
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('请求超时，请检查网络或更换线路', 'timeout');
    }
    if (err instanceof TypeError) {
      throw new ApiError('无法连接服务器，请检查网络或线路', 'network');
    }
    throw new ApiError(err instanceof Error ? err.message : '请求失败', 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Send a request whose response has no useful JSON body (204 / empty).
 * `okStatuses` lets callers treat expected non-2xx answers as data, e.g. a
 * 404 from "is this repository starred?" means "not starred".
 */
export async function requestEmpty(
  url: string,
  options: RequestOptions & {
    method?: 'GET' | 'PUT' | 'DELETE';
    okStatuses?: number[];
  } = {},
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), options.timeoutMs ?? DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new ApiError('请求已取消', 'cancelled');
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      headers: options.headers,
      signal: controller.signal,
    });
    const accepted = (options.okStatuses ?? []).includes(res.status);
    if (!res.ok && !accepted) throw await toApiError(res);
    void res.body?.cancel();
    return res.status;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (options.signal?.aborted) throw new ApiError('请求已取消', 'cancelled');
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('请求超时，请检查网络或更换线路', 'timeout');
    }
    if (err instanceof TypeError) {
      throw new ApiError('无法连接服务器，请检查网络或线路', 'network');
    }
    throw new ApiError(err instanceof Error ? err.message : '请求失败', 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export async function requestJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const text = await requestText(url, options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('服务器返回了无法解析的内容', 'server');
  }
}

export async function requestBinary(
  url: string,
  options: RequestOptions & { maxBytes?: number } = {},
): Promise<BinaryResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), options.timeoutMs ?? DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new ApiError('请求已取消', 'cancelled');
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: options.headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw await toApiError(res);
    }
    const maxBytes = options.maxBytes;
    const declared = Number(res.headers.get('content-length') ?? '');
    if (maxBytes && Number.isFinite(declared) && declared > maxBytes) {
      void res.body?.cancel();
      throw new ApiError('文件过大，暂不支持在线预览（最大 8 MB）', 'too-large', 413);
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (maxBytes && total > maxBytes) {
            await reader.cancel();
            throw new ApiError('文件过大，暂不支持在线预览（最大 8 MB）', 'too-large', 413);
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock?.();
      }
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return {
      bytes,
      contentType: res.headers.get('content-type') ?? '',
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (options.signal?.aborted) throw new ApiError('请求已取消', 'cancelled');
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('请求超时，请检查网络或更换线路', 'timeout');
    }
    if (err instanceof TypeError) {
      throw new ApiError('无法连接服务器，请检查网络或线路', 'network');
    }
    throw new ApiError(err instanceof Error ? err.message : '请求失败', 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  let message = '';
  let apiMessage = '';
  try {
    const text = await res.text();
    if (text) {
      message = text.slice(0, 300);
      const parsed = JSON.parse(text) as { message?: string; error?: string };
      apiMessage = parsed.message || parsed.error || '';
    }
  } catch {
    // ignore
  }
  const remaining = res.headers.get('x-ratelimit-remaining');
  if (res.status === 403 && remaining === '0') {
    return new ApiError('API 速率已用尽，请稍后再试或配置 Token', 'rate-limit', 403);
  }
  if (res.status === 429) return new ApiError('请求过于频繁，请稍后再试', 'rate-limit', 429);
  if (res.status === 404) return new ApiError('仓库或资源不存在（可能为私有仓库或已删除）', 'not-found', 404);
  if (res.status === 401) return new ApiError('Token 无效或已过期，请在设置中更新', 'auth', 401);
  if (res.status === 403) return new ApiError(apiMessage || '没有权限访问该资源', 'auth', 403);
  if (res.status === 422) return new ApiError(apiMessage || '请求参数无效', 'bad-request', 422);
  if (res.status >= 500) return new ApiError('服务器暂时不可用，请稍后重试', 'server', res.status);
  return new ApiError(apiMessage || message || `请求失败（${res.status}）`, 'bad-request', res.status);
}

export function buildUrl(base: string, path: string, params?: Record<string, string | number | boolean | undefined | null>): string {
  const url = new URL(path.startsWith('http') ? path : `${base}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

export interface HostAuth {
  token?: string;
}
