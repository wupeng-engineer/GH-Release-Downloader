import type { Settings } from '../lib/types';
import { DEFAULT_MIRRORS, cloneMirrors, normalizeMirrors } from '../lib/mirror';
import { loadStored, saveStored } from '../lib/storage';

export const APP_VERSION = '2.4.4';
export const APP_VERSION_CODE = 32;
export const MIRROR_POOL_DATE = '2026-12';

export const DEFAULT_SETTINGS: Settings = {
  githubToken: '',
  giteeToken: '',
  downloadDir: 'Download/GHReleaseDownloader',
  defaultPlatform: 'all',
  includePrerelease: false,
  includeSource: true,
  includeChecksum: true,
  concurrency: 4,
  segments: 8,
  onlyWifi: false,
  downloadNotifications: true,
  autoVerify: true,
  autoInstallApk: false,
  mirrorSourceUrl: '',
  fixedMirror: 'auto',
  mirrors: cloneMirrors(DEFAULT_MIRRORS),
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

export function loadCredentials(): StoredTokens {
  return loadStored<StoredTokens>('ghrd.credentials', {
    githubToken: '',
    giteeToken: '',
    webdavPassword: '',
  });
}

export function saveCredentials(settings: Settings): void {
  saveStored('ghrd.credentials', {
    githubToken: settings.githubToken,
    giteeToken: settings.giteeToken,
    webdavPassword: settings.webdavPassword,
  } satisfies StoredTokens);
}

export function loadSettings(): Settings {
  const stored = loadStored<Partial<Settings>>('ghrd.settings', {});
  const creds = loadCredentials();
  const merged: Settings = { ...DEFAULT_SETTINGS, ...stored };
  merged.mirrors = normalizeMirrors(stored.mirrors ?? DEFAULT_MIRRORS);
  if (merged.fixedMirror !== 'auto' && !merged.mirrors.some((m) => m.id === merged.fixedMirror)) {
    merged.fixedMirror = 'auto';
  }
  // credentials always come from the credentials bucket
  merged.githubToken = creds.githubToken || stored.githubToken || '';
  merged.giteeToken = creds.giteeToken || stored.giteeToken || '';
  merged.webdavPassword = creds.webdavPassword || stored.webdavPassword || '';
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
