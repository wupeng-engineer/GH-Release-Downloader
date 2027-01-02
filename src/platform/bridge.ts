import { registerPlugin } from '@capacitor/core';
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';
import { APP_VERSION } from '../lib/version';
import type { UpdateMode } from '../lib/types';

export type RuntimePlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web';

export interface NativeDownloadOptions {
  taskId: string;
  url: string;
  fileName: string;
  directory: string;
  relativePath: string;
  resume?: boolean;
}

export interface StoredCredentials {
  githubToken: string;
  giteeToken: string;
  webdavPassword: string;
}

export interface NativeDownloadEvent {
  taskId: string;
  type: 'progress' | 'done' | 'error' | 'paused' | 'cancelled';
  received?: number;
  total?: number;
  speedBps?: number;
  filePath?: string;
  digest?: string;
  message?: string;
  statusCode?: number;
}

export interface DesktopUpdateEvent {
  type: 'available' | 'progress' | 'downloaded' | 'error' | 'installing' | 'not-available';
  percent?: number;
  transferred?: number;
  total?: number;
  version?: string;
  filePath?: string;
  message?: string;
  mode?: 'incremental' | 'full';
}

export interface AndroidUpdateEvent {
  type: 'progress' | 'downloaded' | 'error';
  percent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  message?: string;
  path?: string;
}

interface TauriBootData {
  version: string;
  updateMode: UpdateMode;
  platform: RuntimePlatform;
}

interface NativeAppUpdaterPlugin {
  download(options: {
    url: string;
    fileName: string;
    version: string;
    urls?: string[];
    expectedDigest?: string;
  }): Promise<{ path: string }>;
  install(options: { path: string }): Promise<{ needsPermission?: boolean }>;
  addListener(eventName: 'progress', listener: (data: AndroidUpdateEvent) => void): Promise<{ remove: () => Promise<void> }>;
}

interface NativeFileSaverPlugin {
  saveText(options: { fileName: string; content: string; mimeType?: string }): Promise<{ path?: string; fileName?: string; uri?: string }>;
  beginWrite(options: { fileName: string; relativePath: string; mimeType?: string }): Promise<{ sessionId: string }>;
  appendWrite(options: { sessionId: string; data: string }): Promise<void>;
  finishWrite(options: { sessionId: string }): Promise<{ path?: string; fileName?: string; uri?: string; digest?: string }>;
  abortWrite(options: { sessionId: string }): Promise<{ aborted?: boolean }>;
  appendLog(options: { line: string }): Promise<void>;
  readLog(): Promise<{ text?: string }>;
  clearLog(): Promise<void>;
  openFile(options: { target: string; fileName?: string }): Promise<void>;
  deleteFile(options: { target: string }): Promise<void>;
  showNotification(options: { title: string; body: string }): Promise<void>;
}

interface NativeExternalLinkPlugin {
  openQQGroup(options: { group: string }): Promise<void>;
}

export interface GhdrBridge {
  /** 桌面壳（Tauri）。保留统一接口供下载/密钥/更新等原生能力判断。 */
  isDesktop: boolean;
  isCapacitor: boolean;
  platform: RuntimePlatform;
  openExternal(url: string): Promise<void>;
  openQQGroup?(group: string): Promise<void>;
  pickDirectory(current: string): Promise<string | null>;
  downloadStart?(options: NativeDownloadOptions): Promise<void>;
  downloadPause?(taskId: string): Promise<boolean | void>;
  downloadCancel?(taskId: string): Promise<boolean | void>;
  onDownloadEvent?(cb: (event: NativeDownloadEvent) => void): () => void;
  /** 由主进程代发 GitHub OAuth 请求，避免渲染进程受 CORS 限制。 */
  oauthGithubDeviceCode?(clientId: string, scope: string): Promise<Record<string, unknown>>;
  oauthGithubAccessToken?(clientId: string, deviceCode: string): Promise<Record<string, unknown>>;
  saveBlob(options: { fileName: string; relativePath: string; directory: string; blob: Blob }): Promise<{ path?: string; saved: boolean }>;
  /** Android 原生流式保存，避免整文件 base64/ArrayBuffer 占用 WebView 内存，并返回增量 SHA-256。 */
  saveBlobStream?(options: {
    fileName: string;
    relativePath: string;
    directory: string;
    chunks: Blob[];
    onProgress?: (written: number) => void;
  }): Promise<{ path?: string; uri?: string; digest?: string; saved: boolean }>;
  saveLog?(text: string, fileName: string): Promise<{ path?: string; saved: boolean }>;
  /** Crash-safe persistent log storage provided by the native shell. */
  appendNativeLog?(line: string): Promise<void> | void;
  readNativeLogs?(): Promise<string>;
  clearNativeLogs?(): Promise<void>;
  notify(title: string, body: string): Promise<void>;
  openFile?(path: string, fileName?: string): Promise<void>;
  deleteFile?(target: string): Promise<void>;
  deleteDownloadFiles?(options: { directory: string; relativePath: string; fileName: string; deleteFinal?: boolean }): Promise<void>;
  showItemInFolder?(path: string): Promise<void>;
  shareFile?(path: string): Promise<void>;
  readSecrets?(): (StoredCredentials & { available?: boolean });
  readSecretsAsync?(): Promise<StoredCredentials & { available?: boolean }>;
  writeSecrets?(credentials: StoredCredentials): boolean | Promise<boolean>;
  getVersion(): string;
  /** 桌面端由原生壳返回更新模式（当前为完整安装包）；Web 返回 web。 */
  getUpdateMode?(): UpdateMode;
  desktopUpdateDownload?(options: {
    mode: 'incremental' | 'full';
    url?: string;
    urls?: string[];
  }): Promise<void>;
  desktopUpdateInstall?(): Promise<void>;
  onDesktopUpdateEvent?(cb: (event: DesktopUpdateEvent) => void): () => void;
  androidUpdateDownload?(options: {
    url: string;
    fileName: string;
    version: string;
    urls?: string[];
    expectedDigest?: string;
  }): Promise<{ path: string }>;
  androidUpdateInstall?(path: string): Promise<{ needsPermission?: boolean }>;
  onAndroidUpdateEvent?(cb: (event: AndroidUpdateEvent) => void): () => void;
  window?: {
    minimize(): void;
    maximize(): void;
    close(): void;
    isMaximized(): boolean | Promise<boolean>;
  };
}

function detectWebPlatform(): RuntimePlatform {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'web';
}

function getCapacitor(): {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
} | undefined {
  return (globalThis as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
}

function createTauriBridge(boot: TauriBootData): GhdrBridge {
  const subscribe = <T>(event: string, cb: (payload: T) => void): (() => void) => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void tauriListen<T>(event, (payload) => cb(payload.payload))
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  };

  return {
    isDesktop: true,
    isCapacitor: false,
    platform: boot.platform,
    async openExternal(url) {
      await tauriInvoke('shell_open_external', { url });
    },
    async openQQGroup(group) {
      await tauriInvoke('shell_open_qq_group', { group });
    },
    async pickDirectory(current) {
      return tauriInvoke<string | null>('dialog_pick_directory', { current });
    },
    downloadStart: (options) => tauriInvoke<void>('download_start', { options }),
    downloadPause: (taskId) => tauriInvoke<boolean>('download_pause', { taskId }),
    downloadCancel: (taskId) => tauriInvoke<boolean>('download_cancel', { taskId }),
    onDownloadEvent: (cb) => subscribe<NativeDownloadEvent>('download:event', cb),
    oauthGithubDeviceCode: (clientId, scope) =>
      tauriInvoke<Record<string, unknown>>('oauth_github_device_code', { clientId, scope }),
    oauthGithubAccessToken: (clientId, deviceCode) =>
      tauriInvoke<Record<string, unknown>>('oauth_github_access_token', { clientId, deviceCode }),
    async saveBlob({ fileName, relativePath, directory, blob }) {
      const data = await blobToBase64(blob);
      return tauriInvoke<{ saved: boolean; path?: string }>('file_save_blob', {
        payload: { fileName, relativePath, directory, data },
      });
    },
    notify: (title, body) => tauriInvoke<void>('app_notify', { title, body }),
    appendNativeLog: (line) => tauriInvoke<void>('log_append', { line }),
    readNativeLogs: () => tauriInvoke<string>('log_read'),
    clearNativeLogs: () => tauriInvoke<void>('log_clear'),
    openFile: (target) => tauriInvoke<void>('shell_open_file', { target }),
    deleteFile: (target) => tauriInvoke<void>('shell_delete_file', { target }),
    deleteDownloadFiles: (options) => tauriInvoke<void>('download_delete_files', { payload: options }),
    showItemInFolder: (target) => tauriInvoke<void>('shell_show_in_folder', { target }),
    readSecretsAsync: () => tauriInvoke('secrets_get'),
    writeSecrets: (credentials) => tauriInvoke<boolean>('secrets_set', { credentials }),
    getVersion: () => boot.version,
    getUpdateMode: () => boot.updateMode,
    desktopUpdateDownload: (options) => tauriInvoke<void>('update_download', { options }),
    desktopUpdateInstall: () => tauriInvoke<void>('update_install'),
    onDesktopUpdateEvent: (cb) => subscribe<DesktopUpdateEvent>('update:event', cb),
    window: {
      minimize: () => {
        void tauriInvoke('window_minimize').catch(() => undefined);
      },
      maximize: () => {
        void tauriInvoke('window_toggle_maximize').catch(() => undefined);
      },
      close: () => {
        void tauriInvoke('window_close').catch(() => undefined);
      },
      isMaximized: () => tauriInvoke<boolean>('window_is_maximized'),
    },
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(blob);
  });
}

async function webSaveBlob(fileName: string, blob: Blob): Promise<{ saved: boolean }> {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { saved: true };
}

async function capacitorSaveBlob(fileName: string, relativePath: string, blob: Blob): Promise<{ path?: string; saved: boolean }> {
  const filesystem = await import('@capacitor/filesystem');
  const path = `GHReleaseDownloader/${relativePath || fileName}`;
  // Ensure parent directory exists
  const parts = path.split('/');
  parts.pop();
  try {
    await filesystem.Filesystem.requestPermissions?.();
  } catch {
    // not supported on all platforms
  }
  try {
    await filesystem.Filesystem.mkdir({
      path: parts.join('/'),
      directory: filesystem.Directory.Documents,
      recursive: true,
    });
  } catch {
    // directory may already exist
  }
  const data = await blobToBase64(blob);
  const res = await filesystem.Filesystem.writeFile({
    path,
    data,
    directory: filesystem.Directory.Documents,
    recursive: true,
  });
  return { path: res.uri || path, saved: true };
}

const NATIVE_STREAM_CHUNK = 512 * 1024;

async function ensureAndroidStoragePermission(): Promise<void> {
  try {
    const filesystem = await import('@capacitor/filesystem');
    const status = await filesystem.Filesystem.checkPermissions();
    if (status.publicStorage !== 'granted') {
      await filesystem.Filesystem.requestPermissions();
    }
  } catch {
    // Not supported on every Android version; the native layer reports real failures.
  }
}

function guessMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.apk')) return 'application/vnd.android.package-archive';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.7z')) return 'application/x-7z-compressed';
  if (lower.endsWith('.exe')) return 'application/vnd.microsoft.portable-executable';
  if (lower.endsWith('.deb')) return 'application/vnd.debian.binary-package';
  if (lower.endsWith('.dmg')) return 'application/x-apple-diskimage';
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'application/gzip';
  return 'application/octet-stream';
}

async function capacitorStreamSaveBlob(options: {
  fileName: string;
  relativePath: string;
  chunks: Blob[];
  onProgress?: (written: number) => void;
}): Promise<{ path?: string; uri?: string; digest?: string; saved: boolean }> {
  await ensureAndroidStoragePermission();
  const plugin = registerPlugin<NativeFileSaverPlugin>('FileSaver');
  const { sessionId } = await plugin.beginWrite({
    fileName: options.fileName,
    relativePath: options.relativePath,
    mimeType: guessMimeType(options.fileName),
  });
  let written = 0;
  try {
    for (const chunk of options.chunks) {
      for (let offset = 0; offset < chunk.size; offset += NATIVE_STREAM_CHUNK) {
        const slice = chunk.slice(offset, Math.min(chunk.size, offset + NATIVE_STREAM_CHUNK));
        const data = await blobToBase64(slice);
        await plugin.appendWrite({ sessionId, data });
        written += slice.size;
        options.onProgress?.(written);
      }
    }
    const result = await plugin.finishWrite({ sessionId });
    return { path: result.path, uri: result.uri, digest: result.digest, saved: true };
  } catch (error) {
    try {
      await plugin.abortWrite({ sessionId });
    } catch {
      // ignore cleanup errors
    }
    throw error;
  }
}

let cachedBridge: GhdrBridge | null = null;

function getNativeUpdater(): NativeAppUpdaterPlugin {
  return registerPlugin<NativeAppUpdaterPlugin>('AppUpdater');
}

export function getBridge(): GhdrBridge {
  if (cachedBridge) return cachedBridge;
  const tauriBoot = (globalThis as { __GHRD_BOOT__?: TauriBootData }).__GHRD_BOOT__;
  if (tauriBoot && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    const tauriBridge = createTauriBridge(tauriBoot);
    // DesktopShell 通过 window.ghrd.window 调用最小化/最大化/关闭。
    (globalThis as { ghrd?: GhdrBridge }).ghrd = tauriBridge;
    cachedBridge = tauriBridge;
    return tauriBridge;
  }
  const cap = getCapacitor();
  const isCapacitor = Boolean(cap?.isNativePlatform?.());
  const capPlatform = cap?.getPlatform?.();
  const platform: RuntimePlatform = isCapacitor
    ? capPlatform === 'ios'
      ? 'ios'
      : 'android'
    : detectWebPlatform();
  const nativeFileSaver = isCapacitor && platform === 'android'
    ? registerPlugin<NativeFileSaverPlugin>('FileSaver')
    : null;
  const nativeExternalLink = isCapacitor && platform === 'android'
    ? registerPlugin<NativeExternalLinkPlugin>('ExternalLink')
    : null;

  const bridge: GhdrBridge = {
    isDesktop: false,
    isCapacitor,
    platform,
    async openExternal(url: string) {
      if (!/^https?:\/\//i.test(url)) throw new Error('仅支持打开 http/https 链接');
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    async pickDirectory(current: string) {
      return current;
    },
    async saveBlob({ fileName, relativePath, blob }) {
      if (isCapacitor) return capacitorSaveBlob(fileName, relativePath, blob);
      return webSaveBlob(fileName, blob);
    },
    async saveLog(text: string, fileName: string) {
      if (isCapacitor && platform === 'android') {
        await ensureAndroidStoragePermission();
        const res = await registerPlugin<NativeFileSaverPlugin>('FileSaver').saveText({
          fileName,
          content: text,
          mimeType: fileName.toLowerCase().endsWith('.json') ? 'application/json' : 'text/plain',
        });
        return { saved: true, path: res.path };
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      return capacitorSaveBlob(fileName, '', blob);
    },
    async notify(title: string, body: string) {
      try {
        if (isCapacitor && platform === 'android' && nativeFileSaver) {
          await nativeFileSaver.showNotification({ title, body });
          return;
        }
        if (typeof Notification === 'undefined') return;
        if (Notification.permission === 'granted') {
          new Notification(title, { body });
        } else if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          if (permission === 'granted') new Notification(title, { body });
        }
      } catch {
        // notification is best-effort
      }
    },
    getVersion() {
      return APP_VERSION;
    },
    async androidUpdateDownload(options) {
      return getNativeUpdater().download(options);
    },
    async androidUpdateInstall(path: string) {
      return getNativeUpdater().install({ path });
    },
    onAndroidUpdateEvent(cb) {
      let disposed = false;
      let handle: { remove: () => Promise<void> } | null = null;
      const plugin = getNativeUpdater();
      const attach = async () => {
        const h = await plugin.addListener('progress', cb);
        if (disposed) void h.remove();
        else handle = h;
      };
      void attach().catch(() => undefined);
      return () => {
        disposed = true;
        if (handle) void handle.remove();
        handle = null;
      };
    },
  };
  if (isCapacitor && platform === 'android') {
    bridge.saveBlobStream = (options) => capacitorStreamSaveBlob(options);
    if (nativeExternalLink) {
      bridge.openQQGroup = (group) => nativeExternalLink.openQQGroup({ group });
    }
    if (nativeFileSaver) {
      bridge.appendNativeLog = (line) => nativeFileSaver.appendLog({ line });
      bridge.readNativeLogs = async () => (await nativeFileSaver.readLog()).text ?? '';
      bridge.clearNativeLogs = () => nativeFileSaver.clearLog();
      bridge.openFile = (target, fileName) => nativeFileSaver.openFile({ target, fileName: fileName ?? '' });
      bridge.deleteFile = (target) => nativeFileSaver.deleteFile({ target });
    }
  }
  cachedBridge = bridge;
  return bridge;
}

export function isBrowserRuntime(): boolean {
  const b = getBridge();
  return !b.isDesktop && !b.isCapacitor;
}
