import type { Favorite, Settings, Subscription } from './types';
import { normalizeAvatarUrl } from './platform';
import { APP_VERSION } from './version';

export const BACKUP_FORMAT = 'ghrd-backup';
export const BACKUP_VERSION = 1;

export type BackupSettings = Omit<Settings, 'githubToken' | 'giteeToken' | 'webdavPassword'>;

export interface BackupSource {
  settings: Settings;
  favorites: Favorite[];
  subscriptions: Subscription[];
}

/** Remove credentials before the configuration leaves the app (local file or future WebDAV sync). */
export function stripSettingsSecrets(settings: Settings): BackupSettings {
  const {
    githubToken: _githubToken,
    giteeToken: _giteeToken,
    webdavPassword: _webdavPassword,
    ...rest
  } = settings;
  return rest;
}

export function exportBackupJson(source: BackupSource, now: Date = new Date()): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now.toISOString(),
      help: 'settings 为应用配置，已排除 GitHub / Gitee 令牌与 WebDAV 密码；favorites 与 subscriptions 为本地收藏与订阅。',
      settings: stripSettingsSecrets(source.settings),
      favorites: source.favorites,
      subscriptions: source.subscriptions,
    },
    null,
    2,
  );
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `ghrd-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

export interface BackupImport {
  favorites: unknown[];
  subscriptions: unknown[];
}

export interface BackupImportSummary {
  favorites: Favorite[];
  subscriptions: Subscription[];
  addedFavorites: number;
  skippedFavorites: number;
  addedSubscriptions: number;
  skippedSubscriptions: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function hostOf(value: unknown): Favorite['host'] | null {
  return value === 'github' || value === 'gitee' ? value : null;
}

function collectionKey(host: Favorite['host'], owner: string, name: string): string {
  return `${host}:${owner}/${name}`.toLowerCase();
}

function normalizeFavorite(raw: unknown): Favorite | null {
  if (!isRecord(raw)) return null;
  const host = hostOf(raw.host);
  const owner = asText(raw.owner);
  const name = asText(raw.name);
  if (!host || !owner || !name) return null;
  return {
    id: `${host}:${owner}/${name}`,
    host,
    owner,
    name,
    version: asText(raw.version),
    platforms: asText(raw.platforms),
    icon: asText(raw.icon) || 'package',
    addedAt: asFiniteNumber(raw.addedAt) ?? Date.now(),
  };
}

function normalizeSubscription(raw: unknown): Subscription | null {
  if (!isRecord(raw)) return null;
  const host = hostOf(raw.host);
  const owner = asText(raw.owner);
  const name = asText(raw.name);
  if (!host || !owner || !name) return null;
  const trackedTag = asText(raw.trackedTag);
  const latestTag = asText(raw.latestTag) || trackedTag;
  const ignoredTag = asText(raw.ignoredTag) || undefined;
  const hasUpdate = typeof raw.hasUpdate === 'boolean'
    ? raw.hasUpdate
    : latestTag !== trackedTag && latestTag !== ignoredTag;
  return {
    id: `${host}:${owner}/${name}`,
    host,
    owner,
    name,
    icon: asText(raw.icon) || 'package',
    avatarUrl: normalizeAvatarUrl(asText(raw.avatarUrl)),
    homepage: asText(raw.homepage) || undefined,
    trackedTag,
    latestTag,
    hasUpdate,
    ignoredTag,
    lastCheckedAt: asFiniteNumber(raw.lastCheckedAt),
    addedAt: asFiniteNumber(raw.addedAt) ?? Date.now(),
    platform: asText(raw.platform) || undefined,
    assetName: asText(raw.assetName) || undefined,
    assetSize: asFiniteNumber(raw.assetSize),
  };
}

/** Parse an exported local backup without reading credentials or applying settings. */
export function parseBackupJson(text: string): BackupImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    throw new Error('不是 GH Release Downloader 的本地备份文件');
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`不支持的备份版本：${String(parsed.version ?? '未知')}`);
  }
  if (!Array.isArray(parsed.favorites) && !Array.isArray(parsed.subscriptions)) {
    throw new Error('备份中没有收藏或订阅数据');
  }
  return {
    favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
    subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
  };
}

/** Merge imported favorites and subscriptions into local data, skipping existing repositories. */
export function mergeBackupData(
  current: Pick<BackupSource, 'favorites' | 'subscriptions'>,
  imported: BackupImport,
): BackupImportSummary {
  const favorites = [...current.favorites];
  const favoriteKeys = new Set(favorites.map((item) => collectionKey(item.host, item.owner, item.name)));
  let addedFavorites = 0;
  let skippedFavorites = 0;
  for (const raw of imported.favorites) {
    const item = normalizeFavorite(raw);
    if (!item) {
      skippedFavorites += 1;
      continue;
    }
    const key = collectionKey(item.host, item.owner, item.name);
    if (favoriteKeys.has(key)) {
      skippedFavorites += 1;
      continue;
    }
    favoriteKeys.add(key);
    favorites.push(item);
    addedFavorites += 1;
  }

  const subscriptions = [...current.subscriptions];
  const subscriptionKeys = new Set(
    subscriptions.map((item) => collectionKey(item.host, item.owner, item.name)),
  );
  let addedSubscriptions = 0;
  let skippedSubscriptions = 0;
  for (const raw of imported.subscriptions) {
    const item = normalizeSubscription(raw);
    if (!item) {
      skippedSubscriptions += 1;
      continue;
    }
    const key = collectionKey(item.host, item.owner, item.name);
    if (subscriptionKeys.has(key)) {
      skippedSubscriptions += 1;
      continue;
    }
    subscriptionKeys.add(key);
    subscriptions.push(item);
    addedSubscriptions += 1;
  }

  return {
    favorites,
    subscriptions,
    addedFavorites,
    skippedFavorites,
    addedSubscriptions,
    skippedSubscriptions,
  };
}
