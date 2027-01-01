import type { Settings } from '../lib/types';
import {
  DEFAULT_MIRRORS,
  MIRROR_DEFAULTS_REVISION,
  MIRROR_REVISION_STORAGE_KEY,
  cloneMirrors,
  normalizeMirrors,
  refreshBuiltinMirrors,
} from '../lib/mirror';
import { DEFAULT_MIRROR_SOURCE_URL } from '../lib/mirrorSource';
import { loadStored, removeStored, saveStored } from '../lib/storage';
import { getBridge } from '../platform/bridge';

export { APP_VERSION, APP_VERSION_CODE } from '../lib/version';

export const DEFAULT_SETTINGS: Settings = {
  githubToken: '',
  giteeToken: '',
  downloadDir: 'Download/GHReleaseDownloader',
  defaultPlatform: 'all',
  includePrerelease: false,
  includeSource: true,
  concurrency: 4,
  segments: 8,
  onlyWifi: false,
  downloadNotifications: true,
  autoVerify: true,
  autoInstallApk: false,
  autoCheckUpdates: true,
  autoDownloadUpdates: true,
  fixedMirror: 'auto',
  mirrors: cloneMirrors(DEFAULT_MIRRORS),
  mirrorSourceUrl: DEFAULT_MIRROR_SOURCE_URL,
  mirrorAutoUpdate: true,
  mirrorSourceUpdatedAt: 0,
  theme: 'system',
  splitPane: true,
  subscriptionIntervalHours: 6,
  webdavUrl: '',
  webdavUser: '',
  webdavPassword: '',
  logLimit: 600,
};

interface StoredTokens {
  githubToken: string;
  giteeToken: string;
  webdavPassword: string;
}

function cleanCredentials(value: Partial<StoredTokens> | null | undefined): StoredTokens {
  const input = value && typeof value === 'object' ? value : {};
  const pick = (key: keyof StoredTokens) => (typeof input[key] === 'string' ? input[key] as string : '');
  return {
    githubToken: pick('githubToken'),
    giteeToken: pick('giteeToken'),
    webdavPassword: pick('webdavPassword'),
  };
}

export function loadCredentials(): StoredTokens {
  const legacy = cleanCredentials(loadStored<Partial<StoredTokens>>('ghrd.credentials', {}));
  const bridge = getBridge();
  if (bridge.isDesktop && bridge.readSecrets) {
    const secure = bridge.readSecrets();
    if (secure && secure.available) {
      const current = cleanCredentials(secure);
      const merged = cleanCredentials({
        githubToken: current.githubToken || legacy.githubToken,
        giteeToken: current.giteeToken || legacy.giteeToken,
        webdavPassword: current.webdavPassword || legacy.webdavPassword,
      });
      const hasLegacy = Boolean(legacy.githubToken || legacy.giteeToken || legacy.webdavPassword);
      if (hasLegacy) {
        const changed = merged.githubToken !== current.githubToken
          || merged.giteeToken !== current.giteeToken
          || merged.webdavPassword !== current.webdavPassword;
        if (changed) bridge.writeSecrets?.(merged);
        removeStored('ghrd.credentials');
      }
      return merged;
    }
  }
  return legacy;
}

export function saveCredentials(settings: Pick<Settings, 'githubToken' | 'giteeToken' | 'webdavPassword'>): void {
  const data: StoredTokens = cleanCredentials(settings);
  const bridge = getBridge();
  if (bridge.isDesktop && bridge.writeSecrets) {
    const result = bridge.writeSecrets(data);
    if (result === true) {
      removeStored('ghrd.credentials');
      return;
    }
    if (result instanceof Promise) {
      // 原生密钥写回是异步的：先保留本地副本，写入成功后再移除，失败时不丢令牌。
      saveStored('ghrd.credentials', data);
      void result
        .then((ok) => {
          if (ok) removeStored('ghrd.credentials');
        })
        .catch(() => undefined);
      return;
    }
  }
  saveStored('ghrd.credentials', data);
}

export function loadSettings(): Settings {
  const stored = loadStored<Partial<Settings>>('ghrd.settings', {});
  const creds = loadCredentials();
  const merged: Settings = { ...DEFAULT_SETTINGS, ...stored };
  merged.mirrors = normalizeMirrors(stored.mirrors ?? DEFAULT_MIRRORS);
  merged.mirrorSourceUrl = typeof merged.mirrorSourceUrl === 'string' && merged.mirrorSourceUrl.trim()
    ? merged.mirrorSourceUrl.trim()
    : DEFAULT_MIRROR_SOURCE_URL;
  merged.mirrorAutoUpdate = merged.mirrorAutoUpdate !== false;
  merged.mirrorSourceUpdatedAt = Number.isFinite(Number(merged.mirrorSourceUpdatedAt))
    ? Math.max(0, Number(merged.mirrorSourceUpdatedAt))
    : 0;
  const storedMirrorRevision = loadStored<number>(MIRROR_REVISION_STORAGE_KEY, 0);
  const mirrorRevisionOutdated =
    !Number.isFinite(storedMirrorRevision) || storedMirrorRevision < MIRROR_DEFAULTS_REVISION;
  let mirrorsRefreshed = false;
  if (mirrorRevisionOutdated) {
    if (stored.mirrors !== undefined) {
      const next = refreshBuiltinMirrors(merged.mirrors);
      mirrorsRefreshed = JSON.stringify(next) !== JSON.stringify(merged.mirrors);
      merged.mirrors = next;
    }
  }
  if (merged.fixedMirror !== 'auto' && !merged.mirrors.some((m) => m.id === merged.fixedMirror)) {
    merged.fixedMirror = 'auto';
  }
  // credentials always come from the credentials bucket
  merged.githubToken = creds.githubToken || stored.githubToken || '';
  merged.giteeToken = creds.giteeToken || stored.giteeToken || '';
  merged.webdavPassword = creds.webdavPassword || stored.webdavPassword || '';
  const hasLegacySettingsTokens = Boolean(stored.githubToken || stored.giteeToken || stored.webdavPassword);
  if (hasLegacySettingsTokens) {
    saveCredentials(merged);
    const { githubToken: _g, giteeToken: _t, webdavPassword: _w, ...rest } = stored;
    saveStored('ghrd.settings', rest);
  }
  if (mirrorsRefreshed) {
    const { githubToken: _gm, giteeToken: _gt, webdavPassword: _gw, ...rest } = merged;
    saveStored('ghrd.settings', rest);
  }
  if (mirrorRevisionOutdated) {
    saveStored(MIRROR_REVISION_STORAGE_KEY, MIRROR_DEFAULTS_REVISION);
  }
  merged.concurrency = Math.min(8, Math.max(1, Number(merged.concurrency) || 4));
  merged.segments = Math.min(8, Math.max(1, Number(merged.segments) || 8));
  merged.subscriptionIntervalHours = Math.min(24, Math.max(1, Number(merged.subscriptionIntervalHours) || 6));
  merged.logLimit = Math.min(5000, Math.max(100, Number(merged.logLimit) || 600));
  merged.theme = merged.theme === 'dark' || merged.theme === 'light' ? merged.theme : 'system';
  return merged;
}

export function persistSettings(settings: Settings): void {
  const { githubToken: _g, giteeToken: _t, webdavPassword: _w, ...rest } = settings;
  saveStored('ghrd.settings', rest);
  saveCredentials(settings);
}

export function maskSecret(value: string, visible = 4): string {
  if (!value) return '';
  if (value.length <= visible) return '•'.repeat(value.length);
  return '•'.repeat(Math.min(12, Math.max(4, value.length - visible))) + value.slice(-visible);
}

export function tokenFingerprint(value: string): string {
  if (!value) return '未设置';
  return `•••••••• ${value.slice(-4)}`;
}
