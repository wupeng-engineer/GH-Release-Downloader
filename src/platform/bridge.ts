import { registerPlugin } from '@capacitor/core';
import { APP_VERSION } from '../lib/version';
import type { UpdateMode } from '../lib/types';

export type RuntimePlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web';

export interface ElectronDownloadOptions {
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

export interface ElectronDownloadEvent {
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

interface NativeAppUpdaterPlugin {
  download(options: { url: string; fileName: string; version: string }): Promise<{ path: string }>;
  install(options: { path: string }): Promise<{ needsPermission?: boolean }>;
  addListener(eventName: 'progress' | 'downloaded' | 'error', listener: (data: AndroidUpdateEvent) => void): Promise<{ remove: () => Promise<void> }>;
}

interface NativeFileSaverPlugin {
  saveText(options: { fileName: string; content: string; mimeType?: string }): Promise<{ path?: string; fileName?: string; uri?: string }>;
}

export interface GhdrBridge {
  isElectron: boolean;
  isCapacitor: boolean;
  platform: RuntimePlatform;
  openExternal(url: string): Promise<void>;
  pickDirectory(current: string): Promise<string | null>;
  downloadStart?(options: ElectronDownloadOptions): Promise<void>;
  downloadPause?(taskId: string): Promise<void>;
  downloadCancel?(taskId: string): Promise<void>;
  onDownloadEvent?(cb: (event: ElectronDownloadEvent) => void): () => void;
  /** 由主进程代发 GitHub OAuth 请求，避免渲染进程受 CORS 限制。 */
  oauthGithubDeviceCode?(clientId: string, scope: string): Promise<Record<string, unknown>>;
  oauthGithubAccessToken?(clientId: string, deviceCode: string): Promise<Record<string, unknown>>;
  saveBlob(options: { fileName: string; relativePath: string; directory: string; blob: Blob }): Promise<{ path?: string; saved: boolean }>;
  saveLog?(text: string, fileName: string): Promise<{ path?: string; saved: boolean }>;
  notify(title: string, body: string): Promise<void>;
  openFile?(path: string): Promise<void>;
  showItemInFolder?(path: string): Promise<void>;
  shareFile?(path: string): Promise<void>;
  readSecrets?(): (StoredCredentials & { available?: boolean });
  writeSecrets?(credentials: StoredCredentials): boolean;
  getVersion(): string;
  /** 桌面端由主进程判断是否支持 NSIS 增量更新；否则返回 full/web。 */
  getUpdateMode?(): UpdateMode;
  desktopUpdateDownload?(options: { mode: 'incremental' | 'full'; url?: string; fileName?: string }): Promise<void>;
  desktopUpdateInstall?(): Promise<void>;
  onDesktopUpdateEvent?(cb: (event: DesktopUpdateEvent) => void): () => void;
  androidUpdateDownload?(options: { url: string; fileName: string; version: string }): Promise<{ path: string }>;
  androidUpdateInstall?(path: string): Promise<{ needsPermission?: boolean }>;
  onAndroidUpdateEvent?(cb: (event: AndroidUpdateEvent) => void): () => void;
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

let cachedBridge: GhdrBridge | null = null;

function getNativeUpdater(): NativeAppUpdaterPlugin {
  return registerPlugin<NativeAppUpdaterPlugin>('AppUpdater');
}

export function getBridge(): GhdrBridge {
  if (cachedBridge) return cachedBridge;
  const electronBridge = (globalThis as { ghrd?: GhdrBridge }).ghrd;
  if (electronBridge) {
    cachedBridge = electronBridge;
    return electronBridge;
  }
  const cap = getCapacitor();
  const isCapacitor = Boolean(cap?.isNativePlatform?.());
  const capPlatform = cap?.getPlatform?.();
  const platform: RuntimePlatform = isCapacitor
    ? capPlatform === 'ios'
      ? 'ios'
      : 'android'
    : detectWebPlatform();

  const bridge: GhdrBridge = {
    isElectron: false,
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
        const res = await registerPlugin<NativeFileSaverPlugin>('FileSaver').saveText({
          fileName,
          content: text,
          mimeType: 'text/plain',
        });
        return { saved: true, path: res.path };
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      return capacitorSaveBlob(fileName, '', blob);
    },
    async notify(title: string, body: string) {
      try {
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
  cachedBridge = bridge;
  return bridge;
}

export function isBrowserRuntime(): boolean {
  const b = getBridge();
  return !b.isElectron && !b.isCapacitor;
}
