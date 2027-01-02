import { useSyncExternalStore } from 'react';
import { createEngine, downloadFetch, type DownloadEngine } from '../downloads/engine';
import {
  fetchFileContent,
  fetchOwnerRepos,
  fetchRate,
  fetchReleases,
  fetchRepo,
  fetchRepoStarred,
  fetchTree,
  searchRepos,
  setRepoStarred,
} from '../api';
import { listGiteeOrgRepos, listGiteeUserRepos, verifyGiteeRepoAccess } from '../api/gitee';
import { ApiError } from '../api/http';
import {
  DEFAULT_MIRRORS,
  buildMirrorFromDraft,
  cloneMirrors,
  exportMirrorsJson,
  isValidMirrorPrefix,
  parseMirrorsImport,
  probeMirror,
  normalizeMirrorPrefix,
  normalizeMirrors,
  type MirrorDraft,
} from '../lib/mirror';
import {
  DEFAULT_MIRROR_SOURCE_URL,
  MIRROR_SOURCE_TTL_MS,
  fetchMirrorSource,
  mergeRemoteMirrors,
} from '../lib/mirrorSource';
import {
  compactNumber,
  formatDate,
  formatTime,
} from '../lib/format';
import { parseRepoInput, planSearch, repoKey } from '../lib/parse';
import {
  backupFileName,
  exportBackupJson,
  mergeBackupData,
  parseBackupJson,
} from '../lib/backup';
import { resolveVisibleReleases } from '../lib/releases';
import { loadStored, removeStored, saveStored } from '../lib/storage';
import type {
  AccountPlatform,
  AppUpdateAsset,
  AppUpdateRelease,
  Asset,
  BatchScanItem,
  DetailState,
  DetailTab,
  DownloadTask,
  Favorite,
  Host,
  LogEntry,
  LogLevel,
  Mirror,
  OwnerRepoPage,
  OverlayName,
  OwnerReposState,
  RankList,
  RateInfo,
  Release,
  Repo,
  RepoTreeEntry,
  RouteName,
  Scope,
  Settings,
  Subscription,
  UpdateMode,
  UpdateState,
} from '../lib/types';
import { getBridge, type AndroidUpdateEvent, type DesktopUpdateEvent, type GhdrBridge } from '../platform/bridge';
import {
  APP_QQ_GROUP,
  APP_QQ_GROUP_SCHEME,
  APP_RELEASE_PAGE_URL,
  APP_REPO_NAME,
  APP_REPO_OWNER,
  APP_VERSION,
  APP_WEBSITE_URL,
} from '../lib/version';
import {
  buildUpdateDownloadUrls,
  fetchLatestAppRelease,
  isNewerVersion,
  selectUpdateAsset,
  type UpdatePlatform,
} from '../lib/update';

import { inferAssetKind, inferPlatform, platformSummary } from '../lib/platform';
import { pickAssetForPlatform, resolveDownloadPlatform } from '../lib/assetSelection';
import { digestSourceLabel, findChecksumSibling } from '../lib/verify';
import { closeTopModal } from '../lib/modalStack';
import { DEFAULT_SETTINGS, loadSettings, persistSettings } from './settings';

export type SettingsSection =
  | 'account'
  | 'download'
  | 'theme'
  | 'subscription'
  | 'backup'
  | 'logs'
  | 'about';

export type ViewportMode = 'mobile' | 'tablet' | 'desktop';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'error' | 'info';
}

export interface RecentEntry {
  host: Host;
  query: string;
}

export interface BatchState {
  open: boolean;
  input: string;
  scanning: boolean;
  scanned: number;
  total: number;
  items: BatchScanItem[];
  notFound: string[];
  error: string | null;
}

export interface AppState {
  route: RouteName;
  host: Host;
  params: {
    repoHost: Host;
    owner: string;
    name: string;
    tab: DetailTab;
    section: SettingsSection;
    origin?: 'home' | 'discover' | 'favorites' | 'subscriptions' | 'owner';
  };
  overlay: OverlayName;
  viewport: ViewportMode;

  query: string;
  scope: Scope;
  results: Repo[];
  total: number;
  elapsedMs: number;
  resultsIncomplete: boolean;
  resultsSource: 'demo' | 'live';
  searchLoading: boolean;
  searchError: string | null;
  searchDone: boolean;
  searchPage: number;
  activeQuery: string;
  offlineDemo: boolean;
  recent: RecentEntry[];
  rate: RateInfo | null;

  detail: DetailState;
  detailDemo: boolean;
  detailLoadingSeq: number;
  ownerRepos: OwnerReposState;
  batch: BatchState;

  favorites: Favorite[];
  subscriptions: Subscription[];
  showAllSubs: boolean;
  subscriptionsChecking: boolean;
  lastSubCheckAt: number | null;

  tasks: DownloadTask[];
  activeTaskId: string | null;
  taskFilter: 'all' | 'running' | 'done' | 'failed';
  logs: LogEntry[];
  logFilter: 'all' | 'e' | 'w' | 'i';
  logLimit: number;

  settings: Settings;
  settingsSection: SettingsSection;

  toasts: Toast[];
  rankLists: RankList[];
  activeRankKey: string | null;
  discoverLoading: boolean;
  discoverError: string | null;
  rankPages: Record<string, number>;
  rankLoading: Record<string, boolean>;
  rankErrors: Record<string, string | null>;
  update: UpdateState;
  mirrorTesting: Record<string, boolean>;
  mirrorSourceLoading: boolean;
  mirrorSourceError: string | null;
}

const APP_KEY = {
  favorites: 'ghrd.favorites.v1',
  subscriptions: 'ghrd.subscriptions.v1',
  tasks: 'ghrd.tasks.v1',
  recent: 'ghrd.recent.v1',
  releasePref: 'ghrd.releasePref.v1',
  updateDismissed: 'ghrd.update.dismissed.v1',
  logs: 'ghrd.logs.v1',
};

const LOG_LIMIT_MIN = 100;

function sanitizeLogEntry(raw: unknown, index = 0): LogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const level: LogLevel = value.level === 'e' || value.level === 'w' ? value.level : 'i';
  const message = typeof value.message === 'string' ? value.message.slice(0, 8000) : '';
  const tag = typeof value.tag === 'string' && value.tag ? value.tag.slice(0, 64) : 'App';
  if (!message) return null;
  const ts = typeof value.ts === 'number' && Number.isFinite(value.ts) ? value.ts : undefined;
  const time = typeof value.time === 'string' && value.time
    ? value.time.slice(0, 32)
    : formatTime(ts ?? Date.now());
  const id = typeof value.id === 'string' && value.id
    ? value.id.slice(0, 160)
    : `log-restored-${ts ?? Date.now()}-${index}`;
  const sub = typeof value.sub === 'string' && value.sub ? value.sub.slice(0, 16000) : undefined;
  return { id, time, ts, level, tag, message, ...(sub ? { sub } : {}) };
}

function parseLogLines(text: string): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw) continue;
    try {
      const entry = sanitizeLogEntry(JSON.parse(raw), entries.length);
      if (entry) entries.push(entry);
    } catch {
      // ignore malformed/corrupted log lines
    }
  }
  return entries;
}

function loadPersistedLogs(limit: number): LogEntry[] {
  try {
    const raw = loadStored<unknown>(APP_KEY.logs, []);
    if (!Array.isArray(raw)) return [];
    const entries = raw
      .map((item, index) => sanitizeLogEntry(item, index))
      .filter((entry): entry is LogEntry => entry !== null);
    return entries.length > limit ? entries.slice(-limit) : entries;
  } catch {
    return [];
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function emptyDetail(tab: DetailTab = 'releases'): DetailState {
  return {
    repo: null,
    releases: [],
    selectedTag: null,
    expandedTag: null,
    loading: false,
    error: null,
    prereleaseFallback: false,
    tree: [],
    treeRef: '',
    treeLoaded: false,
    treeLoading: false,
    treeError: null,
    treeTruncated: false,
    codePath: null,
    codeFile: null,
    codeFileLoading: false,
    codeFileError: null,
    platformFilter: 'all',
    assetPlatformFilter: 'all',
    selectedAssets: [],
    starred: null,
    starLoading: false,
  };
}

function emptyOwnerRepos(host: Host = 'github', owner = ''): OwnerReposState {
  return {
    host,
    owner,
    items: [],
    total: null,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: null,
    page: 0,
  };
}

function emptyUpdateState(): UpdateState {
  return {
    phase: 'idle',
    currentVersion: APP_VERSION,
    checkedAt: null,
    latest: null,
    hasUpdate: false,
    asset: null,
    mode: 'full',
    modalOpen: false,
    dismissedTag: null,
    progress: null,
    downloadedBytes: 0,
    totalBytes: null,
    readyPath: null,
    error: null,
    message: null,
  };
}

function parseDetailTab(value: string | null | undefined, fallback: DetailTab = 'releases'): DetailTab {
  if (value === 'code' || value === 'readme') return 'code';
  if (value === 'info' || value === 'releases') return value;
  return fallback;
}

function defaultBatch(): BatchState {
  return {
    open: false,
    input: '',
    scanning: false,
    scanned: 0,
    total: 0,
    items: [],
    notFound: [],
    error: null,
  };
}

function parseLocation(): {
  route: RouteName;
  host: Host;
  params: AppState['params'];
  overlay: OverlayName;
  query: string;
  stateParam: string;
  hasHostParam: boolean;
  hasQueryParam: boolean;
} {
  const rawHash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
  const [rawPath, rawQuery = ''] = rawHash.split('?');
  const searchParams = new URLSearchParams(rawQuery);
  const hasHostParam = searchParams.has('host');
  const hasQueryParam = searchParams.has('q');
  const path = rawPath || '/home';
  const stateParam = searchParams.get('state') ?? '';
  const tabParam = searchParams.get('tab');
  const sectionParam = (searchParams.get('section') ?? 'account') as SettingsSection;
  const segments = path.split('/').filter(Boolean);

  const base: AppState['params'] = {
    repoHost: 'github',
    owner: '',
    name: '',
    tab: 'info',
    section: sectionParam,
  };
  let route: RouteName = 'home';
  let overlay: OverlayName = 'none';
  let host: Host = searchParams.get('host') === 'gitee' ? 'gitee' : 'github';
  let query = searchParams.get('q') ?? '';

  if (segments[0] === 'discover') {
    route = 'discover';
  } else if (segments[0] === 'owner' && segments.length >= 3) {
    route = 'owner';
    const h: Host = segments[1] === 'gitee' ? 'gitee' : 'github';
    host = h;
    base.repoHost = h;
    base.owner = decodeURIComponent(segments[2]);
    base.name = '';
    base.tab = parseDetailTab(tabParam, 'releases');
    const repoParam = searchParams.get('repo');
    if (repoParam) {
      const parts = repoParam.split('/').filter(Boolean);
      if (
        parts.length >= 3
        && (parts[0] === 'gitee' ? 'gitee' : 'github') === h
        && decodeURIComponent(parts[1]).toLowerCase() === base.owner.toLowerCase()
      ) {
        base.name = decodeURIComponent(parts[2]);
      }
    }
  } else if (segments[0] === 'favorites' || (segments[0] === 'home' && stateParam === 'fav')) {
    route = 'favorites';
  } else if (segments[0] === 'subscriptions' || (segments[0] === 'downloads' && stateParam === 'subs')) {
    route = 'subscriptions';
  } else if (segments[0] === 'repo' && segments.length >= 3) {
    route = 'detail';
    const h: Host = segments[1] === 'gitee' ? 'gitee' : 'github';
    host = h;
    base.repoHost = h;
    base.owner = decodeURIComponent(segments[2]);
    base.name = decodeURIComponent(segments[3] ?? '');
    const tab = tabParam ?? stateParam;
    base.tab = parseDetailTab(tab, 'releases');
    const from = searchParams.get('from');
    if (from === 'home' || from === 'discover' || from === 'favorites' || from === 'subscriptions' || from === 'owner') {
      base.origin = from;
    }
  } else if (segments[0] === 'downloads') {
    route = 'downloads';
    if (stateParam === 'batch') overlay = 'batch';
  } else if (segments[0] === 'settings' && segments[1] === 'download') {
    route = 'settings-download';
    base.section = 'download';
  } else if (segments[0] === 'settings' && segments[1] === 'about') {
    route = 'settings-about';
    base.section = 'about';
  } else if (segments[0] === 'settings') {
    route = 'settings';
    base.section = sectionParam;
  } else if (segments[0] === 'logs') {
    route = 'logs';
    if (stateParam === 'clear') overlay = 'clearLogs';
  } else if ((segments[0] === 'code' || segments[0] === 'readme') && segments.length >= 4) {
    route = 'desktop-code';
    const h: Host = segments[1] === 'gitee' ? 'gitee' : 'github';
    base.repoHost = h;
    base.owner = decodeURIComponent(segments[2]);
    base.name = decodeURIComponent(segments[3]);
    base.tab = 'code';
    host = h;
  } else {
    route = 'home';
    query = searchParams.get('q') ?? '';
  }
  if ((route === 'home' || route === 'discover') && searchParams.get('repo')) {
    const parts = (searchParams.get('repo') ?? '').split('/').filter(Boolean);
    if (parts.length >= 3) {
      const h: Host = parts[0] === 'gitee' ? 'gitee' : 'github';
      host = h;
      base.repoHost = h;
      base.owner = decodeURIComponent(parts[1]);
      base.name = decodeURIComponent(parts[2]);
      base.tab = parseDetailTab(tabParam, 'releases');
      base.origin = route;
    }
  }
  return { route, host, params: base, overlay, query, stateParam, hasHostParam, hasQueryParam };
}

export function sectionFromHash(raw: string): SettingsSection | null {
  if (!raw.startsWith('#/settings')) return null;
  const [path, query = ''] = raw.slice(1).split('?');
  if (path.startsWith('/settings/download')) return 'download';
  if (path.startsWith('/settings/about')) return 'about';
  return (new URLSearchParams(query).get('section') as SettingsSection | null) ?? 'account';
}

export function routeLabel(route: RouteName): string {
  switch (route) {
    case 'home':
      return '首页';
    case 'discover':
      return '发现';
    case 'owner':
      return '作者';
    case 'detail':
      return '仓库';
    case 'favorites':
      return '收藏';
    case 'subscriptions':
      return '订阅';
    case 'downloads':
      return '下载';
    case 'settings':
    case 'settings-download':
    case 'settings-about':
      return '设置';
    case 'logs':
      return '日志';
    case 'desktop-code':
      return '代码';
    default:
      return '';
  }
}

export function viewportForWidth(width: number): ViewportMode {
  if (width >= 1180) return 'desktop';
  if (width >= 760) return 'tablet';
  return 'mobile';
}

function uid(prefix: string): string {
  const rand = Math.random().toString(16).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${rand}`;
}

function taskFromAsset(
  repo: Pick<Repo, 'host' | 'owner' | 'name'>,
  release: Release,
  asset: Asset,
  siblings: Asset[],
  demo = false,
): DownloadTask {
  const checksumSibling = findChecksumSibling(
    asset.name,
    siblings.filter((a) => a.id !== asset.id && a.kind === 'checksum'),
  );
  const hasDigest = Boolean(asset.digest);
  const digestSource = hasDigest ? asset.digestSource ?? 'digest' : checksumSibling ? 'checksums' : 'none';
  return {
    id: uid('dl'),
    host: repo.host,
    owner: repo.owner,
    repo: repo.name,
    tag: release.tag,
    assetName: asset.name,
    assetUrl: asset.downloadUrl,
    platform: asset.platform,
    totalBytes: asset.size,
    receivedBytes: 0,
    status: 'queued',
    percent: 0,
    speedBps: 0,
    createdAt: Date.now(),
    expectedDigest: asset.digest,
    digestSource,
    checksumUrl: checksumSibling?.downloadUrl,
    checksumName: checksumSibling?.name,
    retries: 0,
    demo,
  };
}

function assetTaskKey(task: Pick<DownloadTask, 'host' | 'owner' | 'repo' | 'tag' | 'assetName'>): string {
  return `${task.host}:${task.owner}/${task.repo}:${task.tag}:${task.assetName}`.toLowerCase();
}

interface DiscoverDef {
  key: string;
  title: string;
  sub: string;
  glyph: string;
  glyphTone?: 'green' | 'ink';
  query?: string;
  repos?: string[];
  sources?: Array<{ kind: 'org' | 'user'; name: string }>;
  languages?: string[];
  keywords?: string[];
  footLeft: string;
}

const GITHUB_DISCOVER_DEFS: DiscoverDef[] = [
  { key: 'trending', title: '热门项目', sub: 'TRENDING · 近 24 小时', glyph: 'star', query: 'stars:>10000', footLeft: '30 天发布 · 下载热度加权' },
  { key: 'android', title: 'Android 工具', sub: 'DROID · 21 个应用', glyph: 'device-mobile', glyphTone: 'green', query: 'topic:android stars:>1000', footLeft: '近 7 天更新 · Android 构建优先' },
  { key: 'kmp', title: 'KMP & Compose', sub: 'KOTLIN · 跨平台 UI', glyph: 'code', glyphTone: 'ink', query: 'topic:kotlin-multiplatform stars:>300', footLeft: '星标增长 · 近 30 天更新' },
  { key: 'chinese', title: '中文项目', sub: 'CHINESE · 中文文档', glyph: 'terminal', query: 'topic:chinese stars:>500', footLeft: '中文文档优先 · 近期活跃' },
];

const GITEE_DISCOVER_DEFS: DiscoverDef[] = [
  {
    key: 'base',
    title: '国产基础软件',
    sub: 'OPEN SOURCE · 基础软件',
    glyph: 'server',
    glyphTone: 'green',
    repos: [
      'openeuler/kernel',
      'openharmony/kernel_liteos_a',
      'opengauss/openGauss-server',
      'openharmony/docs',
      'openeuler/stratovirt',
      'openeuler/iSulad',
      'openeuler/bishengjdk-8',
      'openeuler/A-Tune',
      'openharmony/kernel_liteos_m',
      'openharmony/arkui_ace_engine_lite',
      'opengauss/openGauss-workbench',
      'opengauss/openGauss-connector-jdbc',
      'opengauss/openGauss-OM',
      'opengauss/debezium',
      'openeuler/community',
      'openharmony/applications_app_samples',
    ],
    sources: [
      { kind: 'org', name: 'openkylin' },
      { kind: 'org', name: 'anolis' },
    ],
    footLeft: 'Gitee 精选 · 基础软件',
  },
  {
    key: 'ai',
    title: 'AI 与大模型',
    sub: 'MINDSPORE · PADDLE',
    glyph: 'code',
    glyphTone: 'ink',
    repos: [
      'mindspore/mindspore',
      'mindspore/mindformers',
      'mindspore/mindspore-lite',
      'mindspore/vllm-mindspore',
      'mindspore/mindquantum',
    ],
    sources: [{ kind: 'org', name: 'paddlepaddle' }],
    footLeft: 'Gitee 精选 · AI',
  },
  {
    key: 'java',
    title: 'Java 生态',
    sub: 'HUTOOL · MYBATIS',
    glyph: 'terminal',
    sources: [
      { kind: 'org', name: 'dromara' },
      { kind: 'org', name: 'baomidou' },
      { kind: 'user', name: 'macrozheng' },
      { kind: 'user', name: 'chinabugotech' },
      { kind: 'org', name: 'sofastack' },
    ],
    languages: ['Java', 'Kotlin', 'Groovy', 'Scala'],
    footLeft: 'Gitee 精选 · Java',
  },
  {
    key: 'cloud',
    title: '云原生与中间件',
    sub: 'SOFA · DUBBO · DROMARA',
    glyph: 'server',
    glyphTone: 'green',
    sources: [
      { kind: 'org', name: 'apache' },
      { kind: 'org', name: 'sofastack' },
      { kind: 'org', name: 'dromara' },
    ],
    keywords: [
      'cloud',
      'serverless',
      'rpc',
      'dubbo',
      'rocketmq',
      'kafka',
      'flink',
      'iotdb',
      'hbase',
      'hive',
      'nifi',
      'gateway',
      'kubernetes',
      'docker',
      'container',
      'microservice',
      'middleware',
      'distributed',
      'spring cloud',
      'sofa',
      'service mesh',
      'jraft',
      'registry',
      'message',
      'mq',
      'redis',
      'zookeeper',
      'shardingsphere',
      'dynamic',
      'ops',
      'jpom',
      'hmily',
      'lamp',
      'open-capacity',
      'thread pool',
      'big data',
      'stream',
      'database',
      'sql',
      'storage',
      'raft',
      'monitor',
      'metrics',
      'trace',
      'scheduler',
      'job',
      'api gateway',
    ],
    footLeft: 'Gitee 精选 · 中间件',
  },
];

const DISCOVER_DEFS: Record<Host, DiscoverDef[]> = {
  github: GITHUB_DISCOVER_DEFS,
  gitee: GITEE_DISCOVER_DEFS,
};

interface SearchSnapshot {
  query: string;
  scope: Scope;
  results: Repo[];
  total: number;
  elapsedMs: number;
  resultsIncomplete: boolean;
  resultsSource: 'demo' | 'live';
  searchError: string | null;
  searchDone: boolean;
  searchPage: number;
  activeQuery: string;
  offlineDemo: boolean;
}

const DISCOVER_PAGE_SIZE = 5;
const GITEE_DISCOVER_PAGE_SIZE = 12;

export class Store {
  private state: AppState;
  private listeners = new Set<() => void>();
  private engine: DownloadEngine;
  private detailKey = '';
  private detailDemo = false;
  private detailSeq = 0;
  private ownerSeq = 0;
  private ownerKey = '';
  private ownerBackPath = '/home';
  private starSeq = 0;
  private codeTreeSeq = 0;
  private codeFileSeq = 0;
  private searchAbort: AbortController | null = null;
  private demoInterval: number | null = null;
  private toastSeq = 0;
  private persistTimer: number | null = null;
  private logSeq = 0;
  private nativeLogQueue: Promise<void> = Promise.resolve();
  private routeBusy = false;
  private discoverSeq = 0;
  private mirrorSourceSeq = 0;
  private discoverCache: Partial<Record<Host, {
    rankLists: RankList[];
    activeRankKey: string | null;
    rankPages: Record<string, number>;
  }>> = {};
  private discoverPools: Partial<Record<Host, Record<string, Repo[]>>> = {};
  private searchCache: Partial<Record<Host, SearchSnapshot>> = {};
  private rateSeq = 0;
  private updateSeq = 0;
  private updateTimer: number | null = null;
  private updateEventsBound = false;
  private updateBridge: GhdrBridge | null = null;
  private updatePlatform: UpdatePlatform = 'web';
  private initialBoot: () => void = () => undefined;

  constructor() {
    const settings = loadSettings();
    const loc = parseLocation();
    const viewport = typeof window !== 'undefined' ? viewportForWidth(window.innerWidth) : 'mobile';
    const favorites = this.loadList<Favorite>(APP_KEY.favorites, []);
    const subscriptions = this.loadList<Subscription>(APP_KEY.subscriptions, []);
    const tasks = this.loadList<DownloadTask>(APP_KEY.tasks, []);
    const recent = loadStored<RecentEntry[]>(APP_KEY.recent, []);
    const dismissedTag = loadStored<string>(APP_KEY.updateDismissed, '');
    const persistedLogs = loadPersistedLogs(Math.max(LOG_LIMIT_MIN, settings.logLimit || 600));
    const route = loc.route;
    const initialEmpty = loc.route === 'home' && loc.stateParam === 'empty';
    const query = loc.query;

    this.state = {
      route,
      host: loc.host,
      params: loc.params,
      overlay: loc.overlay,
      viewport,
      query,
      scope: 'all',
      results: [],
      total: 0,
      elapsedMs: 0,
      resultsIncomplete: false,
      resultsSource: 'live',
      searchLoading: false,
      searchError: null,
      searchDone: false,
      searchPage: 1,
      activeQuery: query,
      offlineDemo: false,
      recent,
      rate: null,
      detail: emptyDetail(loc.params.tab),
      detailDemo: false,
      detailLoadingSeq: 0,
      ownerRepos: emptyOwnerRepos(loc.params.repoHost, loc.params.owner),
      batch: defaultBatch(),
      favorites,
      subscriptions,
      showAllSubs: false,
      subscriptionsChecking: false,
      lastSubCheckAt: null,
      tasks,
      activeTaskId: tasks.find((t) => t.status === 'running')?.id ?? tasks[0]?.id ?? null,
      taskFilter: 'all',
      logs: persistedLogs,
      logFilter: 'all',
      logLimit: settings.logLimit,
      settings,
      settingsSection: loc.params.section,
      toasts: [],
      rankLists: [],
      activeRankKey: null,
      discoverLoading: false,
      discoverError: null,
      rankPages: {},
      rankLoading: {},
      rankErrors: {},
      update: { ...emptyUpdateState(), dismissedTag: dismissedTag || null },
      mirrorTesting: {},
      mirrorSourceLoading: false,
      mirrorSourceError: null,
    };

    this.engine = createEngine(
      {
        update: (taskId, patch) => this.patchTask(taskId, patch),
        log: (level, tag, message, sub) => this.addLog(level, tag, message, sub),
        notify: (title, body) => {
          this.pushToast(`${title} · ${body}`, 'ok');
          void this.notifyUser(title, body);
        },
      },
      settings,
      (id) => this.state.tasks.find((t) => t.id === id),
    );

    this.applyHtmlState();
    void this.hydrateLogs();

    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', () => this.applyRouteFromHash());
      window.addEventListener('resize', () => {
        const next = viewportForWidth(window.innerWidth);
        if (next !== this.state.viewport) {
          this.setState({ viewport: next });
          this.applyHtmlState();
        }
      });
    }

    this.initialBoot = () => {
      this.restoreUnfinished();
      void this.bootstrapUpdate();
      void this.refreshRemoteMirrors({ auto: true });
      if (route === 'owner') {
        void this.ensureOwnerRepos(loc.params.repoHost, loc.params.owner);
        if (loc.params.name) void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, loc.params.tab);
      } else if (route === 'detail' || route === 'desktop-code') {
        const tab: DetailTab = route === 'desktop-code' ? 'code' : loc.params.tab;
        this.detailKey = '';
        void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, tab);
      } else if (route === 'home' || (route === 'discover' && viewport !== 'mobile')) {
        const repoParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('repo') : null;
        if (repoParam) {
          const [h, slug] = repoParam.split('/');
          const pair = (slug ?? '').split('/');
          if (pair[0] && pair[1]) {
            const hHost: Host = h === 'gitee' ? 'gitee' : 'github';
            const tabParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('tab') : null;
            const tab: DetailTab = parseDetailTab(tabParam, 'releases');
            void this.loadDetail(hHost, decodeURIComponent(pair[0]), decodeURIComponent(pair[1]), tab);
          }
        }
      }
    };
  }

  /** Run initial route/data bootstrapping after async credentials are hydrated. */
  start(): void {
    const boot = this.initialBoot;
    this.initialBoot = () => undefined;
    boot();
  }

  private loadList<T>(key: string, fallback: T[]): T[] {
    const loaded = loadStored<T[] | null>(key, null);
    if (Array.isArray(loaded) && loaded.length > 0) return loaded;
    return clone(fallback);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): AppState => this.state;

  private setState(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private mutate(fn: (draft: AppState) => void): void {
    const detail = this.state.detail;
    const draft: AppState = {
      ...this.state,
      detail: {
        ...detail,
        tree: [...detail.tree],
        selectedAssets: [...detail.selectedAssets],
        releases: [...detail.releases],
      },
    };
    fn(draft);
    this.state = draft;
    for (const l of this.listeners) l();
  }

  private applyHtmlState(): void {
    if (typeof document === 'undefined') return;
    const { route, overlay, detail, viewport } = this.state;
    let attr = '';
    if (route === 'detail') attr = detail.repo ? this.state.params.tab : '';
    else if (route === 'discover') attr = 'discover';
    else if (overlay === 'batch') attr = 'batch';
    else if (overlay === 'clearLogs') attr = 'clear';
    if (route === 'desktop-code') attr = '';
    document.documentElement.dataset.state = attr;
    document.documentElement.dataset.route = route;
  }

  private applyRouteFromHash(): void {
    if (this.routeBusy) return;
    const loc = parseLocation();
    this.setState({
      route: loc.route,
      host: loc.hasHostParam ? loc.host : this.state.host,
      params: loc.params,
      overlay: loc.overlay,
      query: loc.route === 'home' && loc.hasQueryParam ? loc.query : this.state.query,
      settingsSection: loc.params.section,
    });
    this.applyHtmlState();
    if (loc.route === 'detail') {
      const key = repoKey(loc.params.repoHost, loc.params.owner, loc.params.name);
      if (key !== this.detailKey) {
        void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, loc.params.tab);
      } else {
        this.setState({ detail: { ...this.state.detail }, detailDemo: false });
        this.applyHtmlState();
        this.ensureCode(loc.params.tab);
      }
    } else if (loc.route === 'desktop-code') {
      const key = repoKey(loc.params.repoHost, loc.params.owner, loc.params.name);
      if (key !== this.detailKey) {
        void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, 'code');
      } else {
        this.setState({
          params: { ...this.state.params, tab: 'code' },
          detail: { ...this.state.detail },
        });
        this.applyHtmlState();
        this.ensureCode('code');
      }
    } else if (loc.route === 'owner') {
      this.applyHtmlState();
      void this.ensureOwnerRepos(loc.params.repoHost, loc.params.owner);
      if (loc.params.name) {
        const key = repoKey(loc.params.repoHost, loc.params.owner, loc.params.name);
        if (key !== this.detailKey) {
          void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, loc.params.tab);
        }
      }
    } else if (loc.route === 'home' || loc.route === 'discover') {
      this.applyHtmlState();
      if (loc.params.owner && loc.params.name) {
        const key = repoKey(loc.params.repoHost, loc.params.owner, loc.params.name);
        if (key !== this.detailKey) {
          void this.loadDetail(loc.params.repoHost, loc.params.owner, loc.params.name, loc.params.tab);
        }
      }
    }
  }

  navigate(path: string): void {
    const target = `#${path.startsWith('/') ? path : `/${path}`}`;
    if (typeof window === 'undefined') return;
    if (window.location.hash === target) {
      this.applyRouteFromHash();
    } else {
      this.routeBusy = true;
      window.location.hash = target;
      window.setTimeout(() => {
        this.routeBusy = false;
        this.applyRouteFromHash();
      }, 0);
    }
  }

  private replaceLocation(path: string): void {
    if (typeof window === 'undefined') return;
    const target = `#${path}`;
    if (window.location.hash !== target) {
      try {
        window.history.replaceState(null, '', target);
      } catch {
        window.location.hash = target;
      }
    }
  }

  setViewport(mode: ViewportMode): void {
    this.setState({ viewport: mode });
    this.applyHtmlState();
  }

  openRepo(host: Host, owner: string, name: string, tab: DetailTab = 'releases'): void {
    this.detailKey = '';
    this.detailDemo = false;
    const currentRoute = this.state.route;
    if (
      this.state.viewport === 'desktop'
      && (currentRoute === 'home' || currentRoute === 'discover' || currentRoute === 'favorites' || currentRoute === 'subscriptions' || currentRoute === 'owner')
    ) {
      const baseRoute: RouteName = currentRoute === 'discover'
        ? 'discover'
        : currentRoute === 'owner'
          ? 'owner'
          : 'home';
      const author = currentRoute === 'owner' ? this.state.params.owner : '';
      const repoPath = `${host}/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
      const path = currentRoute === 'owner'
        ? `/owner/${host}/${encodeURIComponent(author)}?repo=${repoPath}&tab=${tab}`
        : baseRoute === 'discover'
          ? `/discover?repo=${repoPath}&tab=${tab}`
          : `/home?repo=${repoPath}&tab=${tab}`;
      this.setState({
        route: baseRoute,
        params: {
          ...this.state.params,
          repoHost: host,
          owner: currentRoute === 'owner' ? author : owner,
          name,
          tab,
        },
        overlay: 'none',
      });
      this.replaceLocation(path);
      this.applyHtmlState();
      void this.loadDetail(host, owner, name, tab);
      return;
    }
    const origin = currentRoute === 'home'
      || currentRoute === 'discover'
      || currentRoute === 'favorites'
      || currentRoute === 'subscriptions'
      || currentRoute === 'owner'
      ? currentRoute
      : undefined;
    this.navigate(`/repo/${host}/${encodeURIComponent(owner)}/${encodeURIComponent(name)}?tab=${tab}${origin ? `&from=${origin}` : ''}`);
  }

  /** Open the public repository list for a repository owner (user or org). */
  openOwner(host: Host, owner: string): void {
    const author = owner.trim();
    if (!author) return;
    const alreadyHere = this.state.route === 'owner'
      && this.state.params.repoHost === host
      && this.state.params.owner.toLowerCase() === author.toLowerCase();
    if (alreadyHere) return;
    if (typeof window !== 'undefined') {
      this.ownerBackPath = window.location.hash.replace(/^#/, '') || '/home';
    }
    this.navigate(`/owner/${host}/${encodeURIComponent(author)}`);
  }

  returnFromOwner(): void {
    this.navigate(this.ownerBackPath || '/home');
  }

  ensureOwnerRepos(host: Host, owner: string): void {
    if (!owner) return;
    const key = repoKey(host, owner, '');
    const current = this.state.ownerRepos;
    if (this.ownerKey === key && (current.loading || current.loadingMore)) return;
    if (this.ownerKey === key && !current.error && current.page > 0) return;
    void this.loadOwnerRepos(host, owner, 1, false);
  }

  loadMoreOwnerRepos(): void {
    const current = this.state.ownerRepos;
    if (!current.owner || current.loading || current.loadingMore || !current.hasMore) return;
    void this.loadOwnerRepos(current.host, current.owner, current.page + 1, true);
  }

  retryOwnerRepos(): void {
    const current = this.state.ownerRepos;
    if (!current.owner || current.loading) return;
    void this.loadOwnerRepos(current.host, current.owner, 1, false);
  }

  private async loadOwnerRepos(host: Host, owner: string, page: number, append: boolean): Promise<void> {
    const key = repoKey(host, owner, '');
    const current = this.state.ownerRepos;
    if (append && (current.loading || current.loadingMore)) return;
    if (!append && current.loading && this.ownerKey === key) return;
    const seq = append ? this.ownerSeq : ++this.ownerSeq;
    if (!append) this.ownerKey = key;
    this.setState({
      ownerRepos: {
        host,
        owner,
        items: append ? current.items : [],
        total: append ? current.total : null,
        hasMore: append ? current.hasMore : false,
        loading: !append,
        loadingMore: append,
        error: null,
        page: append ? current.page : 0,
      },
    });
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    const read = (value?: string) => fetchOwnerRepos(host, owner, page, 100, { token: value });
    try {
      let result: OwnerRepoPage;
      try {
        result = await read(token);
      } catch (error) {
        const retryAnonymously = token.trim()
          && error instanceof ApiError
          && (error.kind === 'auth' || (host === 'gitee' && error.kind === 'not-found'));
        if (retryAnonymously) result = await read(undefined);
        else throw error;
      }
      if (seq !== this.ownerSeq) return;
      const seen = new Set(append ? current.items.map((repo) => repo.id) : []);
      const items = [...(append ? current.items : [])];
      for (const repo of result.items) {
        if (seen.has(repo.id)) continue;
        seen.add(repo.id);
        items.push(repo);
      }
      this.setState({
        ownerRepos: {
          host,
          owner,
          items,
          total: result.total ?? (append ? current.total : null),
          hasMore: result.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
          page,
        },
      });
    } catch (error) {
      if (seq !== this.ownerSeq) return;
      const message = error instanceof Error ? error.message : String(error);
      const friendly = this.describeOwnerError(error, host);
      this.setState({
        ownerRepos: {
          host,
          owner,
          items: append ? current.items : [],
          total: append ? current.total : null,
          hasMore: append ? current.hasMore : false,
          loading: false,
          loadingMore: false,
          error: friendly,
          page: append ? current.page : 0,
        },
      });
      if (!append) this.ownerKey = '';
      this.addLog('w', 'Author', `读取 ${owner} 的公开仓库失败`, `${host === 'gitee' ? 'Gitee' : 'GitHub'} · ${message}`);
    }
  }

  private describeOwnerError(error: unknown, host: Host): string {
    if (error instanceof ApiError) {
      if (error.kind === 'not-found') return '没有找到该用户或组织，请检查作者名。';
      if (error.kind === 'rate-limit') return `当前接口配额受限，请稍后重试${host === 'gitee' ? '' : '，或在设置中配置访问令牌'}。`;
      if (error.kind === 'auth') return '访问令牌无效或没有权限，请检查设置后重试。';
      if (error.kind === 'server') {
        return host === 'gitee'
          ? 'Gitee 暂时无法返回该用户或组织的仓库列表，可前往 Gitee 查看全部公开仓库。'
          : 'GitHub 暂时无法返回仓库列表，请稍后重试。';
      }
      if (error.kind === 'network' || error.kind === 'timeout') return error.message;
    }
    return error instanceof Error && error.message ? error.message : '加载公开仓库失败，请稍后重试。';
  }

  /** 在收藏/订阅等自有路由内加载仓库详情，不修改当前路由或地址栏。 */
  previewRepo(host: Host, owner: string, name: string, tab: DetailTab = 'releases', initialTag?: string): void {
    this.detailKey = '';
    void this.loadDetail(host, owner, name, tab, initialTag);
  }

  closeRepoDesktop(): void {
    this.detailKey = '';
    ++this.starSeq;
    this.setState({ detail: emptyDetail('releases'), detailDemo: false });
  }

  returnFromDetail(): void {
    const origin = this.state.params.origin;
    this.navigate(
      origin === 'discover'
        ? '/discover'
        : origin === 'favorites'
          ? '/favorites'
          : origin === 'subscriptions'
            ? '/subscriptions'
            : origin === 'owner'
              ? `/owner/${this.state.params.repoHost}/${encodeURIComponent(this.state.params.owner)}`
              : '/home',
    );
  }

  private async loadDetail(host: Host, owner: string, name: string, tab: DetailTab, initialTag?: string): Promise<void> {
    if (!owner || !name) return;
    const key = repoKey(host, owner, name);
    const seq = ++this.detailSeq;
    ++this.codeTreeSeq;
    ++this.codeFileSeq;
    ++this.starSeq;
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    this.detailKey = key;
    this.detailDemo = false;
    this.setState({
      detail: { ...emptyDetail(tab), loading: true },
      detailDemo: this.detailDemo,
      params: { ...this.state.params, repoHost: host, owner, name, tab },
    });
    this.applyHtmlState();

    const applyBundle = (repo: Repo, releases: Release[], releaseError?: string) => {
      if (seq !== this.detailSeq) return;
      const { releases: filtered, prereleaseFallback } = resolveVisibleReleases(
        releases,
        this.state.settings.includePrerelease,
      );
      const requested = initialTag
        ? filtered.find((release) => release.tag === initialTag)
        : undefined;
      const latest = filtered[0] ?? null;
      const selected = requested ?? latest;
      const repoWithLatest: Repo = {
        ...repo,
        latestVersion: latest?.tag ?? repo.latestVersion,
      };
      const detail: DetailState = {
        ...emptyDetail(tab),
        repo: repoWithLatest,
        releases: filtered,
        prereleaseFallback,
        selectedTag: selected?.tag ?? null,
        expandedTag: selected?.tag ?? null,
        loading: false,
        error: releaseError ?? null,
        selectedAssets: [],
      };
      this.detailDemo = false;
      this.setState({ detail, detailDemo: false });
      this.applyHtmlState();
      void this.refreshStarStatus();
      if (latest) {
        const favorite = this.state.favorites.find(
          (item) => item.host === repo.host && item.owner === repo.owner && item.name === repo.name,
        );
        if (favorite && favorite.version !== latest.tag) {
          const favorites = this.state.favorites.map((item) =>
            item.id === favorite.id ? { ...item, version: latest.tag } : item,
          );
          saveStored(APP_KEY.favorites, favorites);
          this.setState({ favorites });
        }
        const target = resolveDownloadPlatform(
          this.state.settings.defaultPlatform,
          getBridge().platform,
        );
        const asset =
          (target ? pickAssetForPlatform(latest, target) : null)
          ?? latest.assets.find((a) => a.kind === 'main' && a.platform === this.state.settings.defaultPlatform)
          ?? latest.assets.find((a) => a.kind === 'main')
          ?? latest.assets[0];
        this.syncSubscription(host, owner, name, latest.tag, {
          icon: repo.icon,
          avatarUrl: repo.avatarUrl,
          homepage: repo.homepage,
          platform: asset?.platformLabel ?? asset?.platform,
          assetName: asset?.name,
          assetSize: asset?.size,
        });
      }
      if (tab === 'code') void this.loadCodeTree(repo);
      void this.refreshRate(host);
    };

    try {
      const ctx = { token, signal: undefined as AbortSignal | undefined };
      const repo = await this.readWithGiteeFallback(
        host,
        token,
        (value) => fetchRepo(host, owner, name, { token: value, signal: ctx.signal }),
      );
      let releases: Release[] = [];
      let releaseError: string | undefined;
      try {
        releases = await this.readWithGiteeFallback(host, token, (value) => fetchReleases(host, owner, name, {
          token: value,
          signal: ctx.signal,
          includeSource: this.state.settings.includeSource,
        }));
      } catch (releaseErr) {
        if (seq !== this.detailSeq) return;
        if (releaseErr instanceof ApiError && releaseErr.kind === 'not-found') {
          releases = [];
        } else {
          const releaseMessage = releaseErr instanceof Error ? releaseErr.message : String(releaseErr);
          releaseError = this.describeError(releaseMessage);
          this.addLog('w', 'Detail', `Release 加载失败 ${owner}/${name}`, releaseMessage);
        }
      }
      applyBundle(repo, releases, releaseError);
    } catch (err) {
      if (seq !== this.detailSeq) return;
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        detail: {
          ...emptyDetail(tab),
          loading: false,
          error: this.describeError(message),
        },
        detailDemo: false,
      });
      this.addLog(
        'e',
        'Detail',
        `打开 ${owner}/${name} 失败`,
        `${host === 'gitee' ? 'Gitee' : 'GitHub'} · ${token.trim() ? '已携带令牌' : '未携带令牌'} · ${message}`,
      );
    } finally {
      if (seq === this.detailSeq) this.setState({ detailLoadingSeq: this.state.detailLoadingSeq + 1 });
    }
  }

  private describeError(message: string): string {
    const lower = message.toLowerCase();
    if (message.includes('过大') || message.includes('暂不支持在线预览')) return message;
    if (lower.includes('rate') || lower.includes('403') || lower.includes('limit')) {
      return '当前接口配额受限：请在「账户与令牌」填入个人访问令牌后重试。';
    }
    if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('load failed')) {
      return '网络不可达或接口被浏览器跨域策略拦截；桌面与移动原生会使用系统通道。';
    }
    return `加载失败：${message}`;
  }

  setDetailTab(tab: DetailTab): void {
    const mobile = this.state.viewport === 'mobile';
    this.setState({
      params: { ...this.state.params, tab },
      detail: { ...this.state.detail },
      ...(mobile ? { route: 'detail' as const } : {}),
    });
    this.applyHtmlState();
    this.syncDetailPath(tab);
    this.ensureCode(tab);
  }

  setDetailTabDirect(tab: DetailTab): void {
    this.setDetailTab(tab);
  }

  private syncDetailPath(tab: DetailTab): void {
    const { repoHost, owner, name } = this.state.params;
    if (!owner || !name) return;
    const ownerRoute = this.state.route === 'owner';
    const base =
      this.state.viewport === 'mobile' || this.state.route === 'detail'
        ? '/repo'
        : this.state.route === 'discover'
          ? '/discover'
      : '/home';
    const repoParam = encodeURIComponent(owner) + '/' + encodeURIComponent(name);
    if (base === '/repo') {
      const from = this.state.params.origin ? `&from=${this.state.params.origin}` : '';
      this.replaceLocation(`/repo/${repoHost}/${repoParam}?tab=${tab}${from}`);
    } else if (ownerRoute) {
      this.replaceLocation(`/owner/${repoHost}/${encodeURIComponent(this.state.params.owner)}?repo=${repoHost}/${repoParam}&tab=${tab}`);
    } else {
      this.replaceLocation(`${base}?repo=${repoHost}/${repoParam}&tab=${tab}`);
    }
  }

  private ensureCode(tab: DetailTab): void {
    if (tab !== 'code') return;
    const repo = this.state.detail.repo;
    if (!repo) return;
    const detail = this.state.detail;
    if (!detail.treeLoaded) {
      if (!detail.treeLoading) void this.loadCodeTree(repo);
      return;
    }
    if (!detail.codePath && !detail.codeFileLoading) this.autoOpenReadme(detail.tree);
  }

  private findRootReadme(entries: RepoTreeEntry[]): RepoTreeEntry | undefined {
    const rootFiles = entries.filter((e) => e.type === 'file' && !e.path.includes('/'));
    const exact = rootFiles.find((e) => /^readme(\.(md|markdown|mdown|mkd|txt|rst))?$/i.test(e.path));
    if (exact) return exact;
    return rootFiles.find((e) => /^readme/i.test(e.path));
  }

  private autoOpenReadme(entries: RepoTreeEntry[]): void {
    if (this.state.detail.codePath) return;
    const readme = this.findRootReadme(entries);
    if (readme) void this.openCodeFile(readme.path);
  }

  async loadCodeTree(repo: Repo, force = false): Promise<void> {
    const { repoHost: host, owner, name } = this.state.params;
    if (!owner || !name) return;
    const current = this.state.detail;
    if (!force && current.treeLoaded && current.treeRef === repo.defaultBranch) {
      this.autoOpenReadme(current.tree);
      return;
    }
    const seq = ++this.codeTreeSeq;
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    this.setState({
      detail: {
        ...this.state.detail,
        tree: force ? [] : this.state.detail.tree,
        treeLoaded: force ? false : this.state.detail.treeLoaded,
        treeLoading: true,
        treeError: null,
      },
    });
    try {
      const res = await this.readWithGiteeFallback(
        host,
        token,
        (value) => fetchTree(host, owner, name, repo.defaultBranch, { token: value }),
      );
      if (seq !== this.codeTreeSeq) return;
      if (this.state.params.repoHost !== host || this.state.params.owner !== owner || this.state.params.name !== name) return;
      this.setState({
        detail: {
          ...this.state.detail,
          tree: res.entries,
          treeRef: res.ref || repo.defaultBranch,
          treeLoaded: true,
          treeLoading: false,
          treeError: null,
          treeTruncated: res.truncated,
        },
      });
      this.autoOpenReadme(res.entries);
      this.addLog('i', 'Code', `载入 ${owner}/${name} 文件树`, `${res.entries.length} 个条目 · 分支 ${res.ref || repo.defaultBranch}`);
    } catch (err) {
      if (seq !== this.codeTreeSeq) return;
      const message = this.describeError(err instanceof Error ? err.message : String(err));
      this.setState({
        detail: {
          ...this.state.detail,
          treeLoaded: false,
          treeLoading: false,
          treeError: message,
        },
      });
    }
  }

  async reloadCodeTree(): Promise<void> {
    const repo = this.state.detail.repo;
    if (!repo) return;
    ++this.codeFileSeq;
    this.setState({
      detail: {
        ...this.state.detail,
        codePath: null,
        codeFile: null,
        codeFileError: null,
        codeFileLoading: false,
      },
    });
    await this.loadCodeTree(repo, true);
  }

  async openCodeFile(path: string, force = false): Promise<void> {
    const repo = this.state.detail.repo;
    if (!repo) return;
    const { repoHost: host, owner, name } = this.state.params;
    if (!owner || !name) return;
    if (!force && this.state.detail.codeFile?.path === path && !this.state.detail.codeFileError) {
      this.setState({ detail: { ...this.state.detail, codePath: path } });
      return;
    }
    const seq = ++this.codeFileSeq;
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    const branch = this.state.detail.treeRef || repo.defaultBranch;
    this.setState({
      detail: {
        ...this.state.detail,
        codePath: path,
        codeFile: force && this.state.detail.codePath === path ? this.state.detail.codeFile : null,
        codeFileLoading: true,
        codeFileError: null,
      },
    });
    try {
      const file = await this.readWithGiteeFallback(
        host,
        token,
        (value) => fetchFileContent(host, owner, name, path, branch, {
          token: value,
          maxBytes: 8 * 1024 * 1024,
        }),
      );
      if (seq !== this.codeFileSeq) return;
      if (this.state.params.repoHost !== host || this.state.params.owner !== owner || this.state.params.name !== name) return;
      if (this.state.detail.codePath !== path) return;
      this.setState({
        detail: { ...this.state.detail, codeFile: file, codeFileLoading: false, codeFileError: null },
      });
      this.addLog('i', 'Code', `查看 ${owner}/${name} 的 ${path}`, `${file.binary ? '二进制' : '文本'} · ${file.size} 字节`);
    } catch (err) {
      if (seq !== this.codeFileSeq) return;
      if (this.state.detail.codePath !== path) return;
      this.setState({
        detail: {
          ...this.state.detail,
          codeFile: null,
          codeFileLoading: false,
          codeFileError: this.describeError(err instanceof Error ? err.message : String(err)),
        },
      });
    }
  }

  refreshCodeFile(): void {
    const path = this.state.detail.codePath;
    if (path) void this.openCodeFile(path, true);
  }

  async refreshRate(host: Host = this.state.host): Promise<void> {
    if (host !== this.state.host) return;
    const seq = ++this.rateSeq;
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    try {
      const rate = await fetchRate(host, token);
      if (seq !== this.rateSeq || this.state.host !== host) return;
      if (rate.limit != null) this.setState({ rate });
    } catch {
      /* rate is optional */
    }
  }

  setPlatformFilter(filter: AccountPlatform): void {
    this.mutate((s) => {
      s.detail.platformFilter = filter;
      s.detail.selectedAssets = [];
    });
  }

  setAssetPlatformFilter(filter: AccountPlatform): void {
    this.mutate((s) => {
      s.detail.assetPlatformFilter = filter;
      s.detail.selectedAssets = [];
    });
  }

  setSelectedTag(tag: string): void {
    this.mutate((s) => {
      s.detail.selectedTag = tag;
      s.detail.expandedTag = tag;
      s.detail.selectedAssets = [];
    });
  }

  toggleExpandedTag(tag: string): void {
    this.mutate((s) => {
      s.detail.expandedTag = s.detail.expandedTag === tag ? null : tag;
    });
  }

  toggleAsset(assetId: string): void {
    this.mutate((s) => {
      const list = s.detail.selectedAssets;
      s.detail.selectedAssets = list.includes(assetId) ? list.filter((id) => id !== assetId) : [...list, assetId];
    });
  }

  clearSelectedAssets(): void {
    this.mutate((s) => {
      s.detail.selectedAssets = [];
    });
  }

  selectRecommendedAssets(): void {
    const { detail } = this.state;
    const release = detail.releases.find((r) => r.tag === detail.selectedTag) ?? detail.releases[0];
    if (!release) return;
    const picked = release.assets
      .filter((a) => a.kind === 'main' && (a.platform === 'windows' || a.platform === 'android'))
      .slice(0, 2)
      .map((a) => a.id);
    this.mutate((s) => {
      s.detail.selectedAssets = picked.length ? picked : release.assets.slice(0, 2).map((a) => a.id);
    });
  }

  selectedRelease(): Release | null {
    const { detail } = this.state;
    return detail.releases.find((r) => r.tag === detail.selectedTag) ?? detail.releases[0] ?? null;
  }

  setHost(host: Host): void {
    if (host === this.state.host) return;
    this.searchAbort?.abort();
    this.searchAbort = null;
    this.searchCache[this.state.host] = {
      query: this.state.query,
      scope: this.state.scope,
      results: this.state.results,
      total: this.state.total,
      elapsedMs: this.state.elapsedMs,
      resultsIncomplete: this.state.resultsIncomplete,
      resultsSource: this.state.resultsSource,
      searchError: this.state.searchError,
      searchDone: this.state.searchDone,
      searchPage: this.state.searchPage,
      activeQuery: this.state.activeQuery,
      offlineDemo: this.state.offlineDemo,
    };
    this.discoverCache[this.state.host] = {
      rankLists: this.state.rankLists,
      activeRankKey: this.state.activeRankKey,
      rankPages: this.state.rankPages,
    };
    ++this.discoverSeq;
    const cachedDiscover = this.discoverCache[host];
    const freshScope = host === 'gitee' && (this.state.scope === 'repo' || this.state.scope === 'content')
      ? 'all'
      : this.state.scope;
    const nextSearch: SearchSnapshot = this.searchCache[host] ?? {
      query: this.state.query,
      scope: freshScope,
      results: [],
      total: 0,
      elapsedMs: 0,
      resultsIncomplete: false,
      resultsSource: 'live',
      searchError: null,
      searchDone: false,
      searchPage: 1,
      activeQuery: '',
      offlineDemo: false,
    };
    this.setState({
      host,
      rate: null,
      query: nextSearch.query,
      scope: nextSearch.scope,
      results: nextSearch.results,
      total: nextSearch.total,
      elapsedMs: nextSearch.elapsedMs,
      resultsIncomplete: nextSearch.resultsIncomplete,
      resultsSource: nextSearch.resultsSource,
      searchLoading: false,
      searchError: nextSearch.searchError,
      searchDone: nextSearch.searchDone,
      searchPage: nextSearch.searchPage,
      activeQuery: nextSearch.activeQuery,
      offlineDemo: nextSearch.offlineDemo,
      overlay: 'none',
      rankLists: cachedDiscover?.rankLists ?? [],
      activeRankKey: cachedDiscover?.activeRankKey ?? null,
      rankPages: cachedDiscover?.rankPages ?? {},
      rankLoading: {},
      rankErrors: {},
      discoverLoading: false,
      discoverError: null,
    });
    void this.refreshRate(host);
    if (this.state.route === 'discover' && (cachedDiscover?.rankLists.length ?? 0) === 0) {
      void this.loadDiscover();
    }
  }

  setQuery(query: string): void {
    this.setState({ query });
  }

  setScope(scope: Scope): void {
    this.setState({ scope });
  }

  setSearchPage(page: number): void {
    this.setState({ searchPage: page });
  }

  recordRecent(host: Host, query: string): void {
    const next = [{ host, query }, ...this.state.recent.filter((r) => !(r.host === host && r.query === query))].slice(0, 8);
    saveStored(APP_KEY.recent, next);
    this.setState({ recent: next });
  }

  pushToast(text: string, tone: Toast['tone'] = 'ok'): void {
    const toast: Toast = { id: ++this.toastSeq, text, tone };
    this.setState({ toasts: [...this.state.toasts.slice(-2), toast] });
    window.setTimeout(() => {
      this.setState({ toasts: this.state.toasts.filter((t) => t.id !== toast.id) });
    }, 3200);
  }

  dismissToast(id: number): void {
    this.setState({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  async search(
    input?: string,
    opts: { append?: boolean; page?: number; scope?: Scope; forceKeyword?: boolean } = {},
  ): Promise<void> {
    const raw = (input ?? this.state.query).trim();
    const host = this.state.host;
    const scope = opts.scope ?? this.state.scope;
    const plan = planSearch(raw, host, scope, opts.forceKeyword);
    if (plan.kind === 'open-repo') {
      this.navigate(`/repo/${plan.host}/${encodeURIComponent(plan.owner)}/${encodeURIComponent(plan.name)}?tab=releases`);
      return;
    }
    const query = plan.query;
    if (!query) {
      this.setState({
        results: [],
        total: 0,
        elapsedMs: 0,
        resultsIncomplete: false,
        searchDone: true,
        searchError: null,
        searchLoading: false,
        resultsSource: 'live',
        offlineDemo: false,
      });
      return;
    }
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    if (this.state.route !== 'home' && this.state.viewport === 'mobile') {
      this.navigate('/home');
    }
    this.searchAbort?.abort();
    const abort = new AbortController();
    this.searchAbort = abort;
    const page = opts.page ?? 1;
    const append = opts.append ?? false;
    this.setState({
      searchLoading: true,
      searchError: null,
      overlay: 'none',
      query: raw,
      activeQuery: query,
      scope,
      searchPage: page,
    });
    this.applyHtmlState();
    const started = performance.now();
    if (host === 'gitee') {
      this.addLog(
        'i',
        'Search',
        '开始 Gitee 搜索',
        `q=${query} · ${scopeLabelText(scope)} · 优先 Gitee 公开索引 · access_token=${token.trim() ? '已携带' : '未配置'}`,
      );
    }
    try {
      const res = await searchRepos(host, query, scope, page, 20, { token, signal: abort.signal });
      if (abort.signal.aborted) return;
      const items = append ? [...this.state.results, ...res.items] : res.items;
      const giteeEmpty = host === 'gitee' && res.items.length === 0;
      const giteeIndex = res.source === 'gitee-index';
      const giteeApiFallback = res.source === 'gitee-api';
      let giteeAccess: boolean | null = null;
      if (giteeEmpty && !append && giteeApiFallback && token.trim() && scope !== 'user') {
        giteeAccess = await this.giteeTokenCanRead(token, abort.signal);
        if (abort.signal.aborted) return;
      }
      const permissionError = giteeEmpty && !append && giteeAccess === false
        ? 'Gitee 令牌缺少 projects 权限或无法读取仓库；请重新创建令牌并勾选 projects 后重试。'
        : null;
      this.setState({
        results: items,
        total: res.total,
        elapsedMs: res.elapsedMs || Math.round(performance.now() - started),
        resultsIncomplete: res.incomplete,
        resultsSource: 'live',
        searchLoading: false,
        searchDone: true,
        offlineDemo: false,
        searchError: permissionError,
      });
      if (permissionError) {
        this.addLog(
          'w',
          'Search',
          'Gitee 令牌权限不足',
          `q=${query} · /user/repos 校验失败；请确认令牌已勾选 projects 权限`,
        );
        this.pushToast('Gitee 令牌缺少 projects 权限或已失效', 'warn');
        return;
      }
      this.recordRecent(host, raw);
      const sourceLabel = res.source === 'gitee-index'
        ? 'Gitee 公开索引'
        : res.source === 'gitee-api'
          ? 'Gitee 开放 API 兜底'
          : res.source === 'gitee-user'
            ? 'Gitee 用户仓库'
            : 'GitHub API';
      this.addLog(
        'i',
        'Search',
        `搜索 ${raw} · ${res.total} 匹配`,
        `${sourceLabel} · ${scopeLabelText(scope)} · ${res.elapsedMs} ms`,
      );
      if (giteeEmpty) {
        if (giteeIndex) {
          this.addLog(
            'w',
            'Search',
            'Gitee 公开索引返回空结果',
            `q=${query} · 公开索引未返回匹配；可尝试更短或更具体的关键词`,
          );
        } else if (giteeApiFallback) {
          this.addLog(
            'w',
            'Search',
            giteeAccess === true
              ? 'Gitee 开放 API 返回空（令牌权限正常）'
              : 'Gitee 开放 API 返回空（令牌权限校验未完成）',
            giteeAccess === true
              ? `q=${query} · 公开索引不可用，API 兜底为空；令牌仓库权限正常`
              : `q=${query} · 公开索引不可用，API 兜底为空；未能确认令牌仓库权限`,
          );
        } else {
          this.addLog('w', 'Search', 'Gitee 搜索返回空结果', `q=${query}`);
        }
      }
    } catch (err) {
      if (abort.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      const giteeAuthError = host === 'gitee' && err instanceof ApiError && err.kind === 'auth';
      const readable = giteeAuthError
        ? 'Gitee 令牌无效、已过期或缺少 projects 权限；请在「设置 → 账户与令牌」更新后重试。'
        : this.describeError(message);
      this.setState({
        results: append ? this.state.results : [],
        total: append ? this.state.total : 0,
        elapsedMs: Math.round(performance.now() - started),
        resultsIncomplete: false,
        searchLoading: false,
        searchDone: true,
        searchError: readable,
        resultsSource: 'live',
        offlineDemo: false,
      });
      this.addLog(
        'e',
        'Search',
        `搜索 ${raw} 失败`,
        `${host === 'github' ? 'GitHub' : 'Gitee'} · ${scopeLabelText(scope)} · ${message}`,
      );
      this.pushToast('搜索失败，请检查网络或访问令牌', 'error');
    }
  }

  async loadMore(): Promise<void> {
    if (this.state.searchLoading) return;
    if (!this.state.searchDone) return;
    await this.search(this.state.activeQuery, { append: true, page: this.state.searchPage + 1 });
  }

  openOverlay(overlay: OverlayName): void {
    this.setState({ overlay });
    this.applyHtmlState();
  }

  closeOverlay(): void {
    this.setState({ overlay: 'none' });
    this.applyHtmlState();
  }

  /**
   * Android 系统返回键/返回手势前端处理。
   * 返回 true 表示已消费（关闭弹窗/浮层或返回上一层路由），false 则允许系统退出应用。
   */
  handleBackGesture(): boolean {
    if (closeTopModal()) return true;
    if (this.state.update.modalOpen) {
      this.dismissUpdateModal();
      return true;
    }
    if (this.state.overlay !== 'none') {
      this.closeOverlay();
      return true;
    }
    const { route, params } = this.state;
    if (route === 'owner') {
      this.returnFromOwner();
      return true;
    }
    if (route === 'detail') {
      this.returnFromDetail();
      return true;
    }
    if (
      (route === 'home' || route === 'discover' || route === 'favorites' || route === 'subscriptions') &&
      params.owner &&
      params.name
    ) {
      this.detailKey = '';
      this.setState({ detail: emptyDetail(params.tab || 'releases'), detailDemo: false });
      this.navigate(route === 'discover' ? '/discover' : route === 'home' ? '/home' : `/${route}`);
      return true;
    }
    if (route !== 'home') {
      this.navigate('/home');
      return true;
    }
    return false;
  }

  toggleBatch(): void {
    const next: OverlayName = this.state.overlay === 'batch' ? 'none' : 'batch';
    this.setState({ overlay: next });
    this.applyHtmlState();
  }

  setBatchInput(input: string): void {
    this.setState({ batch: { ...this.state.batch, input } });
  }

  async scanBatch(): Promise<void> {
    const lines = this.state.batch.input
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const host = this.state.host;
    if (!lines.length) {
      this.setState({ batch: { ...this.state.batch, error: '请粘贴至少一个仓库地址（owner/repo）', items: [], notFound: [] } });
      return;
    }
    const total = lines.length;
    this.setState({
      batch: { ...this.state.batch, scanning: true, scanned: 0, total, items: [], notFound: [], error: null },
    });
    const items: BatchScanItem[] = [];
    const notFound: string[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const parsed = parseRepoInput(line, host, 'repo');
      if (parsed.kind !== 'repo') {
        notFound.push(line);
      } else {
        try {
          const parsedToken = parsed.host === 'github'
            ? this.state.settings.githubToken
            : this.state.settings.giteeToken;
          const [repo, releases] = await Promise.all([
            this.readWithGiteeFallback(parsed.host, parsedToken, (value) => fetchRepo(
              parsed.host,
              parsed.owner,
              parsed.name,
              { token: value },
            )),
            this.readWithGiteeFallback(parsed.host, parsedToken, (value) => fetchReleases(
              parsed.host,
              parsed.owner,
              parsed.name,
              { token: value, includeSource: this.state.settings.includeSource },
            )),
          ]);
          const latest = resolveVisibleReleases(releases, this.state.settings.includePrerelease).releases[0];
          if (!latest) {
            notFound.push(line);
          } else {
            const assets = latest.assets.filter((a) => a.kind === 'main');
            items.push({
              id: `${parsed.host}:${parsed.owner}/${parsed.name}`,
              repo,
              tag: latest.tag,
              assets,
              checked: assets.filter((a) => a.platform === 'windows' || a.platform === 'android').slice(0, 2).map((a) => a.id),
            });
          }
        } catch {
          notFound.push(line);
        }
      }
      this.setState({
        batch: { ...this.state.batch, scanning: true, scanned: i + 1, total, items: [...items], notFound: [...notFound] },
      });
    }
    this.setState({ batch: { ...this.state.batch, scanning: false, scanned: total, total, items, notFound } });
    this.addLog('i', 'Batch', `批量扫描完成 · ${items.length} 个可下载 / ${notFound.length} 个未找到`, lines.join(' · '));
  }

  toggleBatchItem(itemId: string, assetId: string): void {
    const items = this.state.batch.items.map((item) => {
      if (item.id !== itemId) return item;
      const checked = item.checked.includes(assetId)
        ? item.checked.filter((id) => id !== assetId)
        : [...item.checked, assetId];
      return { ...item, checked };
    });
    this.setState({ batch: { ...this.state.batch, items } });
  }

  toggleAllBatchItems(): void {
    const all = this.state.batch.items.flatMap((item) => item.checked);
    const count = this.state.batch.items.reduce((sum, item) => sum + item.assets.length, 0);
    const items = this.state.batch.items.map((item) => ({
      ...item,
      checked: all.length === count && all.length > 0 ? [] : item.assets.map((a) => a.id),
    }));
    this.setState({ batch: { ...this.state.batch, items } });
  }

  addBatchToDownloads(): void {
    const tasks: DownloadTask[] = [];
    for (const item of this.state.batch.items) {
      const release = { tag: item.tag, assets: item.assets } as Release;
      for (const asset of item.assets) {
        if (!item.checked.includes(asset.id)) continue;
        tasks.push(this.createTask(item.repo, release, asset));
      }
    }
    if (!tasks.length) {
      this.pushToast('请先勾选至少一个资产', 'warn');
      return;
    }
    const added = this.enqueueTasks(tasks);
    if (added === 0) return;
    this.setState({ overlay: 'none', route: 'downloads' });
    this.navigate('/downloads');
    this.addLog('i', 'Batch', `已加入下载队列 · ${added} 个`, tasks.map((t) => t.assetName).join(' · '));
  }

  private createTask(
    repo: Pick<Repo, 'host' | 'owner' | 'name'>,
    release: Release,
    asset: Asset,
  ): DownloadTask {
    return {
      ...taskFromAsset(repo, release, asset, release.assets, false),
      downloadDir: this.state.settings.downloadDir,
    };
  }

  downloadSelected(): number {
    const detail = this.state.detail;
    const repo = detail.repo;
    const release = this.selectedRelease();
    if (!repo || !release) return 0;
    const assets = release.assets.filter((a) => detail.selectedAssets.includes(a.id));
    if (!assets.length) {
      this.pushToast('请先勾选要下载的资产', 'warn');
      return 0;
    }
    const tasks = assets.map((asset) => this.createTask(repo, release, asset));
    const added = this.enqueueTasks(tasks);
    if (added > 0) {
      this.pushToast(`已加入下载队列 · ${added} 个文件`);
      this.addLog('i', 'DownloadManager', `已创建 ${added} 个下载任务`, `${repo.owner}/${repo.name} · ${release.tag}`);
    }
    return added;
  }

  downloadSingle(assetId: string): void {
    const detail = this.state.detail;
    const repo = detail.repo;
    const release = this.selectedRelease();
    if (!repo || !release) return;
    const asset = release.assets.find((a) => a.id === assetId);
    if (!asset) return;
    const task = this.createTask(repo, release, asset);
    const added = this.enqueueTasks([task]);
    if (added === 0) return;
    this.pushToast(`已开始下载 ${asset.name}`);
    this.navigate('/downloads');
  }

  private enqueueTasks(tasks: DownloadTask[]): number {
    const existingKeys = new Set(
      this.state.tasks
        .filter((task) => !task.demo && task.status !== 'cancelled')
        .map(assetTaskKey),
    );
    const seen = new Set<string>();
    const accepted = tasks.filter((task) => {
      const key = assetTaskKey(task);
      if (existingKeys.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const skipped = tasks.length - accepted.length;
    if (skipped > 0) {
      this.pushToast(`已跳过 ${skipped} 个重复任务；删除原任务后可重新下载`, 'warn');
    }
    if (accepted.length === 0) return 0;
    const nextTasks = [...accepted, ...this.state.tasks];
    const active = this.state.activeTaskId ?? nextTasks[0]?.id ?? null;
    this.setState({ tasks: nextTasks, activeTaskId: active, taskFilter: 'all' });
    this.schedulePersist();
    this.applyHtmlState();
    window.setTimeout(() => {
      for (const task of accepted) {
        if (!task.demo) this.engine.startQueued(task.id);
      }
    }, 0);
    return accepted.length;
  }

  private restoreUnfinished(): void {
    const resumed = this.state.tasks.map((t) => {
      if (!t.demo && t.status === 'verifying') {
        return { ...t, status: 'verify-pending' as const, speedBps: 0 };
      }
      if (!t.demo && ['running', 'queued'].includes(t.status)) {
        return { ...t, status: 'queued' as const, speedBps: 0 };
      }
      return t;
    });
    this.setState({ tasks: resumed });
    for (const t of resumed) {
      if (!t.demo && t.status === 'queued') this.engine.startQueued(t.id);
    }
  }


  private schedulePersist(): void {
    if (typeof window === 'undefined') return;
    if (this.persistTimer !== null) window.clearTimeout(this.persistTimer);
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      saveStored(
        APP_KEY.tasks,
        this.state.tasks.map((t) => ({ ...t, logs: t.logs?.slice(-20) })),
      );
    }, 350);
  }

  private patchTask(taskId: string, patch: Partial<DownloadTask>): void {
    let found = false;
    const tasks = this.state.tasks.map((t) => {
      if (t.id !== taskId) return t;
      found = true;
      return { ...t, ...patch };
    });
    if (!found) return;
    this.setState({ tasks });
    this.schedulePersist();
    if (patch.status && patch.status !== this.state.taskFilter) {
      /* task filter is independent */
    }
  }

  setActiveTask(taskId: string): void {
    this.setState({ activeTaskId: taskId });
  }

  setTaskFilter(filter: AppState['taskFilter']): void {
    this.setState({ taskFilter: filter });
  }

  pauseTask(taskId: string): void {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.demo) {
      this.patchTask(taskId, { status: 'paused', speedBps: 0 });
      this.pushToast('已暂停演示任务');
      return;
    }
    this.engine.pause(taskId);
  }

  resumeTask(taskId: string): void {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.demo) {
      this.patchTask(taskId, { status: 'running', speedBps: task.speedBps || 8.3 * 1024 * 1024 });
      return;
    }
    this.engine.resume(taskId);
  }

  retryTask(taskId: string, mirrorId?: string | null): void {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.demo) {
      const mirror = mirrorId ? this.getMirrors().find((m) => m.id === mirrorId) : undefined;
      this.patchTask(taskId, {
        status: 'running',
        receivedBytes: 0,
        percent: 0,
        speedBps: task.speedBps || 8.3 * 1024 * 1024,
        error: undefined,
        errorDetail: undefined,
        retries: task.retries + 1,
        actualDigest: undefined,
        verified: false,
        requestedMirror: mirror?.id,
        mirrorId: mirror?.id,
        mirrorHost: mirror?.host,
        mirrorLatency: mirror?.latencyMs,
      });
      return;
    }
    this.engine.retry(taskId, mirrorId);
  }

  verifyPendingTask(taskId: string): void {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task || task.demo || task.status !== 'verify-pending') return;
    this.engine.verifyPending(taskId);
  }

  cancelTask(taskId: string): void {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.demo) {
      this.patchTask(taskId, { status: 'cancelled', speedBps: 0 });
      return;
    }
    this.engine.cancel(taskId);
  }

  async removeTask(taskId: string): Promise<void> {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.demo) {
      this.removeTaskState(taskId);
      return;
    }
    const cleaned = await this.engine.remove(taskId);
    if (!cleaned) {
      this.pushToast('任务仍在停止或本地文件未能清理，已保留记录，请稍后重试', 'warn');
      return;
    }
    this.removeTaskState(taskId);
  }

  private removeTaskState(taskId: string): void {
    const tasks = this.state.tasks.filter((t) => t.id !== taskId);
    const activeTaskId = this.state.activeTaskId === taskId ? tasks[0]?.id ?? null : this.state.activeTaskId;
    this.setState({ tasks, activeTaskId });
    this.schedulePersist();
  }

  async openTaskFile(taskId: string): Promise<void> {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const target = task.localHandle ?? task.filePath;
    if (!target) {
      this.pushToast('该任务尚未保存到本地文件', 'info');
      return;
    }
    const { getBridge } = await import('../platform/bridge');
    const bridge = getBridge();
    try {
      if (/^https?:\/\//i.test(target)) {
        await bridge.openExternal(target);
        return;
      }
      if (bridge.openFile) {
        await bridge.openFile(target, task.assetName);
        return;
      }
      this.pushToast('当前环境无法直接打开本地文件，请到下载目录中查看', 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.pushToast(`无法打开文件：${message || '没有可用的文件打开方式'}`, 'error');
    }
  }

  clearCompletedTasks(): void {
    const kept = this.state.tasks.filter((t) => !['completed', 'cancelled'].includes(t.status) || t.demo);
    const removed = this.state.tasks.length - kept.length;
    this.setState({
      tasks: kept,
      activeTaskId: kept.find((t) => t.id === this.state.activeTaskId) ? this.state.activeTaskId : kept[0]?.id ?? null,
    });
    this.schedulePersist();
    if (removed) this.pushToast(`已清理 ${removed} 个已完成任务`);
  }

  addLog(level: LogLevel, tag: string, message: string, sub?: string): void {
    const now = Date.now();
    const entry: LogEntry = {
      id: `log-${now.toString(36)}-${++this.logSeq}`,
      ts: now,
      time: formatTime(now),
      level,
      tag,
      message,
      sub,
    };
    const next = [...this.state.logs, entry];
    const limit = Math.max(LOG_LIMIT_MIN, this.state.settings.logLimit || 600);
    const logs = next.length > limit ? next.slice(-limit) : next;
    this.setState({ logs });
    saveStored(APP_KEY.logs, logs);
    this.appendNativeLog(entry);
  }

  private enqueueNativeLog(operation: () => Promise<void> | void): void {
    this.nativeLogQueue = this.nativeLogQueue.then(async () => {
      try {
        await operation();
      } catch {
        // native log persistence is best-effort and must never break the app
      }
    });
  }

  private appendNativeLog(entry: LogEntry): void {
    const bridge = getBridge();
    const append = bridge.appendNativeLog;
    if (!append) return;
    const line = JSON.stringify(entry);
    this.enqueueNativeLog(() => append(line));
  }

  private async hydrateLogs(): Promise<void> {
    const bridge = getBridge();
    const read = bridge.readNativeLogs;
    if (!read) return;
    await this.nativeLogQueue;
    let text = '';
    try {
      text = await read();
    } catch {
      return;
    }
    const nativeLogs = parseLogLines(text || '');
    const currentLogs = this.state.logs;
    if (nativeLogs.length === 0) {
      for (const entry of currentLogs) this.appendNativeLog(entry);
      return;
    }
    const merged = new Map<string, LogEntry>();
    for (const entry of nativeLogs) merged.set(entry.id, entry);
    for (const entry of currentLogs) {
      if (!merged.has(entry.id)) merged.set(entry.id, entry);
    }
    const all = [...merged.values()].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
    const limit = Math.max(LOG_LIMIT_MIN, this.state.settings.logLimit || 600);
    const next = all.length > limit ? all.slice(-limit) : all;
    saveStored(APP_KEY.logs, next);
    const nativeIds = new Set(nativeLogs.map((entry) => entry.id));
    for (const entry of next) {
      if (!nativeIds.has(entry.id)) this.appendNativeLog(entry);
    }
    this.setState({ logs: next });
  }

  setLogFilter(filter: AppState['logFilter']): void {
    this.setState({ logFilter: filter });
  }

  clearLogs(): void {
    saveStored(APP_KEY.logs, []);
    this.setState({ logs: [], overlay: 'none' });
    this.applyHtmlState();
    const bridge = getBridge();
    const clear = bridge.clearNativeLogs;
    if (clear) this.enqueueNativeLog(() => clear());
    this.pushToast('日志已清空');
  }

  async exportLogs(): Promise<void> {
    const text = this.state.logs
      .map((l) => `${l.time} ${l.level.toUpperCase()} [${l.tag}] ${l.message}${l.sub ? `\n  ${l.sub}` : ''}`)
      .join('\n');
    const fileName = `ghrd-logs-${formatDate(new Date().toISOString())}.txt`;
    try {
      const { getBridge } = await import('../platform/bridge');
      const bridge = getBridge();
      if (bridge.isCapacitor && bridge.saveLog) {
        const saved = await bridge.saveLog(text, fileName);
        this.pushToast(saved.path ? `日志已保存到 ${saved.path}` : '日志已保存到设备');
        return;
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const result = await bridge.saveBlob({
        fileName,
        relativePath: fileName,
        directory: this.state.settings.downloadDir,
        blob,
      });
      if (result.saved && (bridge.isDesktop || bridge.isCapacitor)) {
        this.pushToast(`日志已保存${result.path ? `：${result.path}` : ''}`);
      } else {
        this.pushToast('日志已开始下载，请查看浏览器下载目录');
      }
    } catch {
      this.pushToast('导出日志失败', 'error');
    }
  }

  copyLogs(): void {
    const text = this.state.logs
      .map((l) => `${l.time} ${l.level.toUpperCase()} [${l.tag}] ${l.message}${l.sub ? `\n  ${l.sub}` : ''}`)
      .join('\n');
    void navigator.clipboard?.writeText(text).then(
      () => this.pushToast('日志已复制'),
      () => this.pushToast('复制失败，查剪贴板权限', 'warn'),
    );
  }

  logToDiagnostics(): void {
    this.navigate('/logs');
    this.addLog('i', 'Diagnostics', '打开日志与诊断', `共 ${this.state.logs.length} 条 · 上限 ${this.state.settings.logLimit}`);
  }

  isFavorite(host: Host, owner: string, name: string): boolean {
    return this.state.favorites.some((f) => f.host === host && f.owner === owner && f.name === name);
  }

  toggleFavorite(repo: Pick<Repo, 'host' | 'owner' | 'name' | 'latestVersion' | 'platformText' | 'icon'>): void {
    const exists = this.isFavorite(repo.host, repo.owner, repo.name);
    let favorites: Favorite[];
    if (exists) {
      favorites = this.state.favorites.filter((f) => !(f.host === repo.host && f.owner === repo.owner && f.name === repo.name));
      this.pushToast('已取消收藏');
    } else {
      const fav: Favorite = {
        id: `${repo.host}:${repo.owner}/${repo.name}`,
        host: repo.host,
        owner: repo.owner,
        name: repo.name,
        version: repo.latestVersion,
        platforms: repo.platformText,
        icon: repo.icon,
        addedAt: Date.now(),
      };
      favorites = [fav, ...this.state.favorites];
      this.pushToast('已加入收藏');
    }
    saveStored(APP_KEY.favorites, favorites);
    this.setState({ favorites });
  }

  /** Read the signed-in account's Star state without failing the repository page. */
  private async refreshStarStatus(): Promise<void> {
    const repo = this.state.detail.repo;
    if (!repo) return;
    const key = repoKey(repo.host, repo.owner, repo.name);
    const seq = ++this.starSeq;
    const token = repo.host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    if (!token.trim()) {
      if (this.state.detail.starred !== null || this.state.detail.starLoading) {
        this.setState({ detail: { ...this.state.detail, starred: null, starLoading: false } });
      }
      return;
    }
    this.setState({ detail: { ...this.state.detail, starLoading: true } });
    try {
      const starred = await fetchRepoStarred(repo.host, repo.owner, repo.name, token);
      if (seq !== this.starSeq) return;
      const current = this.state.detail.repo;
      if (!current || repoKey(current.host, current.owner, current.name) !== key) return;
      this.setState({ detail: { ...this.state.detail, starred, starLoading: false } });
    } catch {
      if (seq !== this.starSeq) return;
      const current = this.state.detail.repo;
      if (!current || repoKey(current.host, current.owner, current.name) !== key) return;
      this.setState({ detail: { ...this.state.detail, starred: null, starLoading: false } });
    }
  }

  /** Star or unstar the currently opened repository on GitHub / Gitee. */
  async toggleStar(): Promise<void> {
    const repo = this.state.detail.repo;
    if (!repo) return;
    const hostLabel = repo.host === 'github' ? 'GitHub' : 'Gitee';
    const token = repo.host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    if (!token.trim()) {
      this.pushToast(`请先在「设置 → 账户与令牌」配置 ${hostLabel} 令牌`, 'warn');
      this.addLog('w', 'Star', '缺少访问令牌', `${repo.owner}/${repo.name} · ${hostLabel}`);
      return;
    }
    if (this.state.detail.starLoading) return;
    const key = repoKey(repo.host, repo.owner, repo.name);
    const seq = ++this.starSeq;
    this.setState({ detail: { ...this.state.detail, starLoading: true } });
    try {
      let starred = this.state.detail.starred;
      if (starred === null) {
        starred = await fetchRepoStarred(repo.host, repo.owner, repo.name, token);
        if (seq !== this.starSeq) return;
      }
      const next = !starred;
      await setRepoStarred(repo.host, repo.owner, repo.name, next, token);
      if (seq !== this.starSeq) return;
      const current = this.state.detail.repo;
      if (!current || repoKey(current.host, current.owner, current.name) !== key) return;
      const stars = Math.max(0, current.stars + (next ? 1 : -1));
      this.setState({
        detail: {
          ...this.state.detail,
          repo: { ...current, stars, starsText: compactNumber(stars) },
          starred: next,
          starLoading: false,
        },
      });
      this.pushToast(next ? `已 Star ${repo.owner}/${repo.name}` : `已取消 Star ${repo.owner}/${repo.name}`, 'ok');
      this.addLog('i', 'Star', next ? 'Star 仓库' : '取消 Star 仓库', `${repo.owner}/${repo.name} · ${hostLabel}`);
    } catch (error) {
      if (seq !== this.starSeq) return;
      const current = this.state.detail.repo;
      if (!current || repoKey(current.host, current.owner, current.name) !== key) return;
      this.setState({ detail: { ...this.state.detail, starLoading: false } });
      const message = error instanceof Error ? error.message : '操作失败';
      this.pushToast(`Star 操作失败：${message}`, 'error');
      this.addLog('e', 'Star', 'Star 操作失败', `${repo.owner}/${repo.name} · ${message}`);
    }
  }

  removeFavorite(id: string): void {
    const favorites = this.state.favorites.filter((f) => f.id !== id);
    saveStored(APP_KEY.favorites, favorites);
    this.setState({ favorites });
    this.pushToast('已取消收藏');
  }

  isSubscribed(host: Host, owner: string, name: string): boolean {
    return this.state.subscriptions.some((s) => s.host === host && s.owner === owner && s.name === name);
  }

  toggleSubscription(repo: Pick<Repo, 'host' | 'owner' | 'name' | 'icon' | 'latestVersion' | 'avatarUrl' | 'homepage'>, latestTag: string, meta?: { platform?: string; assetName?: string; assetSize?: number }): void {
    const exists = this.isSubscribed(repo.host, repo.owner, repo.name);
    let subscriptions: Subscription[];
    if (exists) {
      subscriptions = this.state.subscriptions.filter((s) => !(s.host === repo.host && s.owner === repo.owner && s.name === repo.name));
      this.pushToast('已取消订阅');
    } else {
      const sub: Subscription = {
        id: `${repo.host}:${repo.owner}/${repo.name}`,
        host: repo.host,
        owner: repo.owner,
        name: repo.name,
        icon: repo.icon,
        avatarUrl: repo.avatarUrl,
        homepage: repo.homepage,
        trackedTag: latestTag,
        latestTag,
        hasUpdate: false,
        addedAt: Date.now(),
        platform: meta?.platform,
        assetName: meta?.assetName,
        assetSize: meta?.assetSize,
      };
      subscriptions = [sub, ...this.state.subscriptions];
      this.pushToast('已订阅仓库更新');
      this.addLog('i', 'Subscription', `订阅 ${repo.owner}/${repo.name}`, `跟踪版本 ${latestTag}`);
    }
    saveStored(APP_KEY.subscriptions, subscriptions);
    this.setState({ subscriptions });
  }

  async checkSubscriptions(): Promise<void> {
    if (this.state.subscriptionsChecking) return;
    this.setState({ subscriptionsChecking: true });
    const snapshot = [...this.state.subscriptions];
    let updated = 0;
    for (const sub of snapshot) {
      const currentBeforeCheck = this.state.subscriptions.find((item) => item.id === sub.id);
      if (!currentBeforeCheck) continue;
      let latestTag = currentBeforeCheck.latestTag;
      let latestAsset: Asset | undefined;
      let fetchedAvatar: string | undefined;
      let fetchedHomepage: string | undefined;
      const token = sub.host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
      try {
        const rel = await fetchReleases(sub.host, sub.owner, sub.name, { token, includeSource: false });
        const latest = resolveVisibleReleases(rel, this.state.settings.includePrerelease).releases[0];
        if (latest) {
          latestTag = latest.tag;
          const assets = latest.assets.filter((a) => a.kind !== 'checksum' && a.kind !== 'source');
          const target = resolveDownloadPlatform(
            this.state.settings.defaultPlatform,
            getBridge().platform,
          );
          latestAsset =
            (target ? pickAssetForPlatform(latest, target) : null) ??
            assets.find((a) => a.platformLabel === sub.platform) ??
            assets.find((a) => a.kind === 'main') ??
            assets[0];
        }
      } catch {
        /* keep previous tag */
      }
      if (!currentBeforeCheck.avatarUrl || !currentBeforeCheck.homepage) {
        try {
          const repo = await this.readWithGiteeFallback(
            sub.host,
            token,
            (value) => fetchRepo(sub.host, sub.owner, sub.name, { token: value }),
          );
          fetchedAvatar = repo.avatarUrl;
          fetchedHomepage = repo.homepage;
        } catch {
          /* avatar is optional; keep the local fallback glyph */
        }
      }
      // The user may remove, ignore or add subscriptions while this async
      // check is running. Merge only this item into the latest state instead
      // of replacing the whole list at the end.
      const currentAfterFetch = this.state.subscriptions.find((item) => item.id === sub.id);
      if (!currentAfterFetch) continue;
      const merged: Subscription = {
        ...currentAfterFetch,
        latestTag,
        hasUpdate: latestTag !== currentAfterFetch.trackedTag && latestTag !== currentAfterFetch.ignoredTag,
        lastCheckedAt: Date.now(),
        avatarUrl: fetchedAvatar || currentAfterFetch.avatarUrl,
        homepage: fetchedHomepage || currentAfterFetch.homepage,
        ...(latestAsset
          ? {
              platform: latestAsset.platformLabel,
              assetName: latestAsset.name,
              assetSize: latestAsset.size,
            }
          : {}),
      };
      if (merged.hasUpdate !== currentAfterFetch.hasUpdate || merged.latestTag !== currentAfterFetch.latestTag) updated += 1;
      const subscriptions = this.state.subscriptions.map((item) => (
        item.id === merged.id ? merged : item
      ));
      saveStored(APP_KEY.subscriptions, subscriptions);
      this.setState({ subscriptions });
    }
    const current = this.state.subscriptions;
    this.setState({ subscriptionsChecking: false, lastSubCheckAt: Date.now() });
    this.addLog('i', 'Subscription', `检查 ${current.length} 条订阅`, `更新 ${updated} 条 · 间隔 ${this.state.settings.subscriptionIntervalHours}h`);
    this.pushToast(`订阅检查完成 · ${current.filter((s) => s.hasUpdate).length} 个新版本`);
  }

  /** Load all public releases for a subscription without opening its detail page. */
  async fetchSubscriptionReleases(sub: Pick<Subscription, 'host' | 'owner' | 'name'>): Promise<Release[]> {
    const token = sub.host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    return this.readWithGiteeFallback(
      sub.host,
      token,
      (value) => fetchReleases(sub.host, sub.owner, sub.name, {
        token: value,
        includeSource: false,
      }),
    );
  }

  /** Queue one asset picked from a subscription without changing the active detail view. */
  queueSubscriptionDownload(
    sub: Pick<Subscription, 'host' | 'owner' | 'name'>,
    release: Release,
    asset: Asset,
  ): boolean {
    const added = this.enqueueTasks([this.createTask(sub, release, asset)]);
    if (added === 0) return false;
    this.pushToast(`已开始下载 ${asset.name}`);
    this.addLog(
      'i',
      'DownloadManager',
      `已创建 ${added} 个下载任务`,
      `${sub.owner}/${sub.name} · ${release.tag}`,
    );
    return true;
  }

  markSubscriptionViewed(id: string): void {
    const subscriptions = this.state.subscriptions.map((s) =>
      s.id === id ? { ...s, hasUpdate: false, trackedTag: s.latestTag, lastCheckedAt: Date.now() } : s,
    );
    saveStored(APP_KEY.subscriptions, subscriptions);
    this.setState({ subscriptions });
  }

  /** 打开仓库详情后，把订阅的最新版本同步为当前展示的最新 Release。 */
  syncSubscription(
    host: Host,
    owner: string,
    name: string,
    latestTag: string,
    meta?: { icon?: string; avatarUrl?: string; homepage?: string; platform?: string; assetName?: string; assetSize?: number },
  ): void {
    const existing = this.state.subscriptions.find((s) => s.host === host && s.owner === owner && s.name === name);
    if (!existing) return;
    const next: Subscription = {
      ...existing,
      latestTag,
      trackedTag: latestTag,
      hasUpdate: false,
      lastCheckedAt: Date.now(),
      icon: meta?.icon || existing.icon,
      avatarUrl: meta?.avatarUrl || existing.avatarUrl,
      homepage: meta?.homepage || existing.homepage,
      platform: meta?.platform ?? existing.platform,
      assetName: meta?.assetName ?? existing.assetName,
      assetSize: meta?.assetSize ?? existing.assetSize,
    };
    const subscriptions = this.state.subscriptions.map((s) => (s.id === existing.id ? next : s));
    saveStored(APP_KEY.subscriptions, subscriptions);
    this.setState({ subscriptions });
  }

  ignoreSubscription(id: string): void {
    const subscriptions = this.state.subscriptions.map((s) =>
      s.id === id ? { ...s, hasUpdate: false, ignoredTag: s.latestTag } : s,
    );
    saveStored(APP_KEY.subscriptions, subscriptions);
    this.setState({ subscriptions });
  }

  removeSubscription(id: string): void {
    const subscriptions = this.state.subscriptions.filter((s) => s.id !== id);
    saveStored(APP_KEY.subscriptions, subscriptions);
    this.setState({ subscriptions });
    this.pushToast('已移除订阅');
  }

  setShowAllSubs(value: boolean): void {
    this.setState({ showAllSubs: value });
  }

  updateSettings(patch: Partial<Settings>): void {
    const previous = this.state.settings;
    const settings: Settings = { ...previous, ...patch };
    if (
      patch.mirrorSourceUrl !== undefined
      && patch.mirrorSourceUrl.trim() !== previous.mirrorSourceUrl.trim()
      && patch.mirrorSourceUpdatedAt === undefined
    ) {
      settings.mirrorSourceUpdatedAt = 0;
      this.mirrorSourceSeq += 1;
      if (this.state.mirrorSourceLoading) {
        this.setState({ mirrorSourceLoading: false, mirrorSourceError: null });
      }
    }
    const tokenChanged =
      settings.githubToken !== previous.githubToken
      || settings.giteeToken !== previous.giteeToken;
    const refreshReleases =
      Boolean(this.state.detail.repo)
      && ((patch.includePrerelease !== undefined && patch.includePrerelease !== previous.includePrerelease)
        || (patch.includeSource !== undefined && patch.includeSource !== previous.includeSource));
    persistSettings(settings);
    this.engine.setSettings(settings);
    this.setState({ settings, logLimit: settings.logLimit });
    const logs = this.state.logs.length > settings.logLimit ? this.state.logs.slice(-settings.logLimit) : this.state.logs;
    saveStored(APP_KEY.logs, logs);
    this.setState({ logs });
    this.applyTheme(settings.theme);
    if (refreshReleases) {
      const repo = this.state.detail.repo;
      if (repo) void this.loadDetail(repo.host, repo.owner, repo.name, this.state.params.tab);
    }
    if (tokenChanged && this.state.detail.repo) void this.refreshStarStatus();
  }

  /** Tauri 的原生密钥存储是异步的：首屏渲染前从系统凭据库载入令牌。 */
  async hydrateDesktopCredentials(): Promise<void> {
    const bridge = getBridge();
    if (!bridge.isDesktop || !bridge.readSecretsAsync) return;
    try {
      const secure = await bridge.readSecretsAsync();
      if (!secure || !secure.available) return;
      const current = this.state.settings;
      const merged = {
        githubToken: secure.githubToken || current.githubToken,
        giteeToken: secure.giteeToken || current.giteeToken,
        webdavPassword: secure.webdavPassword || current.webdavPassword,
      };
      if (
        merged.githubToken !== current.githubToken
        || merged.giteeToken !== current.giteeToken
        || merged.webdavPassword !== current.webdavPassword
      ) {
        // Keep hydrated credentials in memory; they already live in the keyring.
        // Writing settings here would unnecessarily persist plaintext fallback copies.
        this.setState({ settings: { ...current, ...merged } });
        if (this.state.detail.repo) void this.refreshStarStatus();
      }
      const covered = (value: string, secureValue: string | undefined) =>
        !value || Boolean(secureValue);
      const secureCoversCurrent =
        covered(merged.githubToken, secure.githubToken)
        && covered(merged.giteeToken, secure.giteeToken)
        && covered(merged.webdavPassword, secure.webdavPassword);
      if (secureCoversCurrent) {
        removeStored('ghrd.credentials');
      } else if (bridge.writeSecrets) {
        // The keyring is available but lacks some legacy values; migrate them
        // directly and remove the plaintext copy only after a successful write.
        void Promise.resolve(bridge.writeSecrets(merged))
          .then((ok) => {
            if (ok) removeStored('ghrd.credentials');
          })
          .catch(() => undefined);
      }
    } catch {
      // 原生密钥不可用时继续使用本地存储的令牌
    }
  }

  private applyTheme(theme: Settings['theme']): void {
    if (typeof document === 'undefined') return;
    const resolved =
      theme === 'system'
        ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : theme;
    document.documentElement.dataset.theme = resolved;
  }

  setSettingsSection(section: SettingsSection): void {
    this.setState({ settingsSection: section });
  }

  openSettingsSection(section: SettingsSection): void {
    if (section === 'about') {
      this.setState({ settingsSection: 'about', route: 'settings-about' });
      if (this.state.viewport === 'desktop') {
        this.replaceLocation('/settings/about');
        this.applyHtmlState();
      } else {
        this.navigate('/settings/about');
      }
      return;
    }
    if (this.state.viewport === 'mobile') {
      if (section === 'download') {
        this.navigate('/settings/download');
      } else {
        this.navigate(`/settings?section=${section}`);
      }
      return;
    }
    this.setState({ settingsSection: section, route: 'settings' });
    if (this.state.viewport === 'desktop') {
      this.replaceLocation(`/settings?section=${section}`);
      this.applyHtmlState();
    } else {
      this.navigate(`/settings?section=${section}`);
    }
  }

  pickDirectory(): void {
    void (async () => {
      try {
        const { getBridge } = await import('../platform/bridge');
        const dir = await getBridge().pickDirectory(this.state.settings.downloadDir);
        if (dir) {
          this.updateSettings({ downloadDir: dir });
          this.pushToast(`下载目录已设为 ${dir}`);
        }
      } catch {
      this.pushToast('无法打开目录选择器', 'warn');
      }
    })();
  }

  resetSettings(): void {
    const defaults = DEFAULT_SETTINGS;
    const reset: Settings = {
      ...this.state.settings,
      defaultPlatform: defaults.defaultPlatform,
      includePrerelease: defaults.includePrerelease,
      includeSource: defaults.includeSource,
      concurrency: defaults.concurrency,
      segments: defaults.segments,
      onlyWifi: defaults.onlyWifi,
      downloadNotifications: defaults.downloadNotifications,
      autoVerify: defaults.autoVerify,
      autoInstallApk: defaults.autoInstallApk,
      fixedMirror: defaults.fixedMirror,
      mirrors: cloneMirrors(DEFAULT_MIRRORS),
      mirrorSourceUrl: defaults.mirrorSourceUrl,
      mirrorAutoUpdate: defaults.mirrorAutoUpdate,
      mirrorSourceUpdatedAt: defaults.mirrorSourceUpdatedAt,
      theme: defaults.theme,
      autoCheckUpdates: defaults.autoCheckUpdates,
      autoDownloadUpdates: defaults.autoDownloadUpdates,
      splitPane: defaults.splitPane,
      subscriptionIntervalHours: defaults.subscriptionIntervalHours,
      logLimit: defaults.logLimit,
    };
    this.updateSettings(reset);
    this.pushToast('设置已恢复默认');
  }

  setMirrors(mirrors: Mirror[]): void {
    const next = normalizeMirrors(mirrors);
    const fixedMirror =
      this.state.settings.fixedMirror !== 'auto' && !next.some((m) => m.id === this.state.settings.fixedMirror)
        ? 'auto'
        : this.state.settings.fixedMirror;
    this.updateSettings({ mirrors: next, fixedMirror });
  }

  /** Restore the built-in, live-verified mirror pool (direct fallback is always kept). */
  resetMirrors(): void {
    const defaults = cloneMirrors(DEFAULT_MIRRORS);
    this.updateSettings({ mirrors: defaults, fixedMirror: 'auto' });
    const proxies = defaults.filter((mirror) => mirror.id !== 'direct').length;
    this.pushToast(`已恢复默认线路（${proxies} 条代理）`, 'ok');
    this.addLog('i', 'MirrorPool', '已恢复默认镜像线路', `${proxies} 条代理 + 直连回退`);
  }

  /**
   * Fetch the subscribed mirror list from GitHub (or its mirror fallback).
   * Remote entries replace built-in entries; user-created lines and the direct
   * fallback are preserved.
   */
  async refreshRemoteMirrors(options: { auto?: boolean } = {}): Promise<boolean> {
    if (this.state.mirrorSourceLoading) return false;
    const settings = this.state.settings;
    if (options.auto) {
      if (!settings.mirrorAutoUpdate) return false;
      if (settings.mirrorSourceUpdatedAt > 0 && Date.now() - settings.mirrorSourceUpdatedAt < MIRROR_SOURCE_TTL_MS) return false;
    }
    const sourceUrl = settings.mirrorSourceUrl.trim() || DEFAULT_MIRROR_SOURCE_URL;
    const seq = ++this.mirrorSourceSeq;
    this.setState({ mirrorSourceLoading: true, mirrorSourceError: null });
    try {
      const fetched = await fetchMirrorSource(sourceUrl, this.getMirrors());
      if (seq !== this.mirrorSourceSeq) return false;
      const current = this.state.settings;
      const currentSource = current.mirrorSourceUrl.trim() || DEFAULT_MIRROR_SOURCE_URL;
      if (currentSource !== sourceUrl) {
        this.setState({ mirrorSourceLoading: false, mirrorSourceError: null });
        return false;
      }
      const merged = mergeRemoteMirrors(this.getMirrors(), fetched.mirrors);
      const mirrors = normalizeMirrors(merged.mirrors);
      const fixedMirror = current.fixedMirror !== 'auto' && !mirrors.some((mirror) => mirror.id === current.fixedMirror)
        ? 'auto'
        : current.fixedMirror;
      this.updateSettings({
        mirrors,
        fixedMirror,
        mirrorSourceUpdatedAt: Date.now(),
      });
      this.setState({ mirrorSourceLoading: false, mirrorSourceError: null });
      this.addLog('i', 'MirrorSource', `在线线路源已更新 · ${merged.count} 条`, `${fetched.url} · 自定义线路保留`);
      if (!options.auto) this.pushToast(`在线线路已更新：${merged.count} 条内置线路`, 'ok');
      return true;
    } catch (err) {
      if (seq !== this.mirrorSourceSeq) return false;
      const currentSource = this.state.settings.mirrorSourceUrl.trim() || DEFAULT_MIRROR_SOURCE_URL;
      if (currentSource !== sourceUrl) {
        this.setState({ mirrorSourceLoading: false, mirrorSourceError: null });
        return false;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.setState({ mirrorSourceLoading: false, mirrorSourceError: message });
      this.addLog('w', 'MirrorSource', '在线线路源更新失败', `${sourceUrl} · ${message}`);
      if (!options.auto) this.pushToast(`线路源更新失败：${message}`, 'error');
      return false;
    }
  }

  getMirrors(): Mirror[] {
    const mirrors = this.state.settings.mirrors;
    return cloneMirrors(Array.isArray(mirrors) && mirrors.length > 0 ? mirrors : DEFAULT_MIRRORS);
  }

  saveMirror(draft: MirrorDraft, id?: string): boolean {
    const mirrors = this.getMirrors();
    const existing = id ? mirrors.find((m) => m.id === id) : undefined;
    if (id && !existing) {
      this.pushToast('线路不存在或已被删除', 'warn');
      return false;
    }
    const direct = existing?.id === 'direct';
    const prefix = direct ? '' : normalizeMirrorPrefix(draft.prefix);
    if (!direct && !isValidMirrorPrefix(prefix)) {
      this.pushToast('请输入有效的镜像前缀地址（http/https）', 'warn');
      return false;
    }
    if (prefix && mirrors.some((m) => m.id !== id && normalizeMirrorPrefix(m.prefix) === prefix)) {
      this.pushToast('已存在相同前缀的镜像线路', 'warn');
      return false;
    }
    const nextMirror = buildMirrorFromDraft(
      { ...draft, prefix },
      existing && existing.id !== 'direct' ? { ...existing, builtin: false } : existing,
    );
    const next = existing
      ? mirrors.map((m) => (m.id === id ? nextMirror : m))
      : [...mirrors, nextMirror];
    this.setMirrors(next);
    this.pushToast(existing ? '镜像线路已更新' : '已添加镜像线路', 'ok');
    this.addLog('i', 'MirrorPool', existing ? '镜像线路已更新' : '已添加镜像线路', `${nextMirror.name} · ${nextMirror.prefix || '直连'}`);
    return true;
  }

  removeMirror(id: string): boolean {
    const mirrors = this.getMirrors();
    const target = mirrors.find((m) => m.id === id);
    if (!target) return false;
    if (target.id === 'direct') {
      this.pushToast('直连回退线路不可删除', 'warn');
      return false;
    }
    if (mirrors.length <= 2) {
      this.pushToast('至少保留一条代理线路和直连回退线路', 'warn');
      return false;
    }
    this.setMirrors(mirrors.filter((m) => m.id !== id));
    this.pushToast(`已删除镜像线路：${target.name}`, 'ok');
    this.addLog('w', 'MirrorPool', '已删除镜像线路', `${target.name} · ${target.host}`);
    return true;
  }

  importMirrors(text: string): boolean {
    try {
      const { mirrors, count } = parseMirrorsImport(text, this.getMirrors());
      this.setMirrors(mirrors.map((mirror) => (
        mirror.id === 'direct' ? mirror : { ...mirror, builtin: false }
      )));
      this.pushToast(`已导入 ${count} 条镜像线路`, 'ok');
      this.addLog('i', 'MirrorPool', '已导入镜像线路', `共 ${count} 条`);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : '文件内容无效';
      this.pushToast(`导入失败：${message}`, 'error');
      return false;
    }
  }

  async exportMirrors(): Promise<void> {
    const text = exportMirrorsJson(this.getMirrors());
    const fileName = 'ghrd-mirrors.json';
    try {
      const { getBridge } = await import('../platform/bridge');
      const bridge = getBridge();
      if (bridge.isCapacitor && bridge.saveLog) {
        const saved = await bridge.saveLog(text, fileName);
        this.pushToast(saved.path ? `镜像列表已导出到 ${saved.path}` : '镜像列表已导出', 'ok');
        return;
      }
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const result = await bridge.saveBlob({
        fileName,
        relativePath: fileName,
        directory: this.state.settings.downloadDir,
        blob,
      });
      if (result.saved && (bridge.isDesktop || bridge.isCapacitor)) {
        this.pushToast(`镜像列表已导出${result.path ? `：${result.path}` : ''}`, 'ok');
      } else {
        this.pushToast('镜像列表已开始下载，请查看浏览器下载目录', 'ok');
      }
      this.addLog('i', 'MirrorPool', '已导出镜像列表', `${fileName} · ${this.getMirrors().length} 条`);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误';
      this.pushToast(`导出镜像列表失败：${message}`, 'error');
      this.addLog('e', 'MirrorPool', '导出镜像列表失败', `${fileName} · ${message}`);
    }
  }

  /** Export settings, favorites and subscriptions as a local JSON backup (credentials excluded). */
  async exportBackup(): Promise<void> {
    const text = exportBackupJson({
      settings: this.state.settings,
      favorites: this.state.favorites,
      subscriptions: this.state.subscriptions,
    });
    const fileName = backupFileName();
    const summary = `${fileName} · 收藏 ${this.state.favorites.length} 条 · 订阅 ${this.state.subscriptions.length} 条`;
    try {
      const { getBridge } = await import('../platform/bridge');
      const bridge = getBridge();
      if (bridge.isCapacitor && bridge.saveLog) {
        const saved = await bridge.saveLog(text, fileName);
        this.pushToast(saved.path ? `本地备份已导出到 ${saved.path}` : '本地备份已导出', 'ok');
        this.addLog('i', 'Backup', '已导出本地备份', summary);
        return;
      }
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const result = await bridge.saveBlob({
        fileName,
        relativePath: fileName,
        directory: this.state.settings.downloadDir,
        blob,
      });
      if (result.saved && (bridge.isDesktop || bridge.isCapacitor)) {
        this.pushToast(`本地备份已导出${result.path ? `：${result.path}` : ''}`, 'ok');
      } else {
        this.pushToast('本地备份已开始下载，请查看浏览器下载目录', 'ok');
      }
      this.addLog('i', 'Backup', '已导出本地备份', summary);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误';
      this.pushToast(`导出本地备份失败：${message}`, 'error');
      this.addLog('e', 'Backup', '导出本地备份失败', `${summary} · ${message}`);
    }
  }

  /** Merge favorites and subscriptions from an exported backup; keep local settings and credentials. */
  importBackup(text: string): boolean {
    try {
      const imported = parseBackupJson(text);
      const merged = mergeBackupData({
        favorites: this.state.favorites,
        subscriptions: this.state.subscriptions,
      }, imported);
      const added = merged.addedFavorites + merged.addedSubscriptions;
      const skipped = merged.skippedFavorites + merged.skippedSubscriptions;
      if (added === 0) {
        const message = skipped > 0
          ? `没有新增收藏或订阅，跳过 ${skipped} 条重复或无效数据`
          : '备份中没有可导入的收藏或订阅';
        this.pushToast(message, 'info');
        this.addLog('i', 'Backup', '导入本地备份：无新增', message);
        return false;
      }
      saveStored(APP_KEY.favorites, merged.favorites);
      saveStored(APP_KEY.subscriptions, merged.subscriptions);
      this.setState({
        favorites: merged.favorites,
        subscriptions: merged.subscriptions,
      });
      const summary = `收藏 +${merged.addedFavorites} · 订阅 +${merged.addedSubscriptions}${skipped > 0 ? ` · 跳过 ${skipped} 条` : ''}`;
      this.pushToast(`已导入本地备份：${summary}`, 'ok');
      this.addLog('i', 'Backup', '已导入本地备份', summary);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : '备份文件无效';
      this.pushToast(`导入本地备份失败：${message}`, 'error');
      this.addLog('e', 'Backup', '导入本地备份失败', message);
      return false;
    }
  }

  /** Curated Gitee lists are public; retry anonymously if the saved token is invalid. */
  private async fetchCuratedRepo(host: Host, slug: string, token?: string): Promise<Repo> {
    const [owner, name] = slug.split('/');
    if (!owner || !name) throw new Error(`无效仓库 ${slug}`);
    try {
      return await fetchRepo(host, owner, name, { token });
    } catch (error) {
      if (
        host === 'gitee'
        && token?.trim()
        && error instanceof ApiError
        && (error.kind === 'auth' || error.kind === 'not-found')
      ) {
        return fetchRepo(host, owner, name, {});
      }
      throw error;
    }
  }

  private async fetchGiteeSourceRepos(
    source: { kind: 'org' | 'user'; name: string },
    token?: string,
  ): Promise<Repo[]> {
    const load = (value?: string) => source.kind === 'org'
      ? listGiteeOrgRepos(source.name, 1, 100, value)
      : listGiteeUserRepos(source.name, 1, 100, value);
    try {
      return (await load(token)).items;
    } catch (error) {
      if (
        token?.trim()
        && error instanceof ApiError
        && (error.kind === 'auth' || error.kind === 'not-found')
      ) {
        return (await load()).items;
      }
      throw error;
    }
  }

  private async giteeTokenCanRead(token: string, signal?: AbortSignal): Promise<boolean | null> {
    const value = token.trim();
    if (!value) return false;
    try {
      return await verifyGiteeRepoAccess(value, signal);
    } catch {
      return null;
    }
  }

  private async readWithGiteeFallback<T>(
    host: Host,
    token: string,
    read: (token?: string) => Promise<T>,
  ): Promise<T> {
    try {
      return await read(token);
    } catch (error) {
      if (
        host === 'gitee'
        && token.trim()
        && error instanceof ApiError
        && (error.kind === 'auth' || error.kind === 'not-found')
      ) {
        return read(undefined);
      }
      throw error;
    }
  }

  private async loadGiteeDiscoverPool(def: DiscoverDef, token?: string): Promise<Repo[]> {
    const [sourceResults, staticResults] = await Promise.all([
      Promise.allSettled((def.sources ?? []).map((source) => this.fetchGiteeSourceRepos(source, token))),
      Promise.allSettled((def.repos ?? []).map((slug) => this.fetchCuratedRepo('gitee', slug, token))),
    ]);
    const candidates: Repo[] = [];
    for (const result of sourceResults) {
      if (result.status === 'fulfilled') candidates.push(...result.value);
    }
    for (const result of staticResults) {
      if (result.status === 'fulfilled') candidates.push(result.value);
    }
    const languages = def.languages
      ? new Set(def.languages.map((language) => language.toLowerCase()))
      : null;
    const keywords = def.keywords?.map((keyword) => keyword.toLowerCase());
    const seen = new Set<string>();
    const filtered: Repo[] = [];
    for (const repo of candidates) {
      if (seen.has(repo.id)) continue;
      seen.add(repo.id);
      if (languages && repo.language !== '—' && !languages.has(repo.language.toLowerCase())) continue;
      if (keywords?.length) {
        const haystack = `${repo.owner} ${repo.name} ${repo.desc} ${repo.topics.join(' ')}`.toLowerCase();
        if (!keywords.some((keyword) => haystack.includes(keyword))) continue;
      }
      filtered.push(repo);
    }
    return filtered.sort((a, b) => b.stars - a.stars);
  }

  async loadDiscover(force = false): Promise<void> {
    if (this.state.discoverLoading) return;
    if (!force && this.state.rankLists.length > 0) return;
    const host = this.state.host;
    const definitions = DISCOVER_DEFS[host];
    const seq = ++this.discoverSeq;
    this.setState({ discoverLoading: true, discoverError: null, rankErrors: {} });
    let token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    if (host === 'gitee' && token.trim()) {
      const canRead = await this.giteeTokenCanRead(token);
      if (canRead === false) {
        this.addLog('w', 'Discover', 'Gitee 令牌无法读取仓库，发现页改用匿名接口', '请确认令牌已勾选 projects 权限');
        token = '';
      }
    }
    if (seq !== this.discoverSeq || host !== this.state.host) return;
    const pools: Record<string, Repo[]> = {};
    try {
      const lists: RankList[] = await Promise.all(
        definitions.map(async (d) => {
          if (host === 'gitee') {
            const pool = await this.loadGiteeDiscoverPool(d, token);
            pools[d.key] = pool;
            const repos = pool.slice(0, GITEE_DISCOVER_PAGE_SIZE);
            return {
              key: d.key,
              title: d.title,
              sub: d.sub,
              glyph: d.glyph,
              glyphTone: d.glyphTone,
              allCount: pool.length,
              footLeft: d.footLeft,
              footRight: 'GITEE / LIVE',
              items: repos.map((repo) => ({
                owner: repo.owner,
                name: repo.name,
                delta: `+${repo.starsText}`,
                version: repo.latestVersion,
                repo,
              })),
            };
          }
          const res = await searchRepos(host, d.query ?? '', 'all', 1, DISCOVER_PAGE_SIZE, { token });
          return {
            key: d.key,
            title: d.title,
            sub: d.sub,
            glyph: d.glyph,
            glyphTone: d.glyphTone,
            allCount: res.total,
            footLeft: d.footLeft,
            footRight: 'GH / GITEE',
            items: res.items.map((repo) => ({
              owner: repo.owner,
              name: repo.name,
              delta: `+${repo.starsText}`,
              version: repo.latestVersion,
              repo,
            })),
          };
        }),
      );
      if (seq !== this.discoverSeq || host !== this.state.host) return;
      if (host === 'gitee' && lists.every((list) => list.items.length === 0)) {
        throw new Error('Gitee 精选项目加载失败');
      }
      if (host === 'gitee') this.discoverPools[host] = pools;
      const prevKey = this.state.activeRankKey;
      const activeKey = lists.some((list) => list.key === prevKey) ? prevKey : (lists[0]?.key ?? null);
      this.setState({
        rankLists: lists,
        activeRankKey: activeKey,
        discoverLoading: false,
        discoverError: null,
        rankPages: Object.fromEntries(lists.map((list) => [list.key, 1])),
        rankLoading: {},
        rankErrors: {},
      });
    } catch (err) {
      if (seq !== this.discoverSeq || host !== this.state.host) return;
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        discoverLoading: false,
        discoverError: this.describeError(message),
      });
    }
  }

  async refreshMirrors(): Promise<void> {
    if (Object.keys(this.state.mirrorTesting).length > 0) {
      this.pushToast('线路池正在测速，请稍候…', 'info');
      return;
    }
    const mirrors = this.getMirrors();
    const testing: Record<string, boolean> = {};
    for (const mirror of mirrors) testing[mirror.id] = true;
    this.setState({ mirrorTesting: testing });
    this.pushToast('正在实测各镜像线路延迟…', 'info');
    this.addLog('i', 'MirrorPool', '开始线路池测速', `共 ${mirrors.length} 条线路 · 实际请求 Release 测试文件/GitHub API`);

    try {
      const testedAt = Date.now();
      const testedPrefixes = new Map(mirrors.map((m) => [m.id, m.prefix]));
      const results = await Promise.all(
        mirrors.map(async (mirror) => ({
          id: mirror.id,
          result: await probeMirror(mirror, {
            fetchImpl: downloadFetch,
            githubToken: this.state.settings.githubToken || undefined,
          }),
        })),
      );
      const resultById = new Map(results.map((item) => [item.id, item.result]));
      const next = this.getMirrors().map((mirror) => {
        const result = resultById.get(mirror.id);
        if (!result || testedPrefixes.get(mirror.id) !== mirror.prefix) return mirror;
        if (!result.ok) {
          return {
            ...mirror,
            lastTestedAt: testedAt,
            lastTestOk: false,
            lastTestError: result.error || '不可用',
          };
        }
        return {
          ...mirror,
          latencyMs: result.latencyMs ?? mirror.latencyMs,
          p50Ms: result.p50Ms ?? mirror.p50Ms,
          lastTestedAt: testedAt,
          lastTestOk: true,
          lastTestError: undefined,
        };
      });
      this.setState({ mirrorTesting: {} });
      this.setMirrors(next);
      const okCount = results.filter((item) => item.result.ok).length;
      const failedCount = results.length - okCount;
      this.pushToast(
        `测速完成：${okCount} 条可用${failedCount > 0 ? `，${failedCount} 条不可用` : ''}`,
        okCount > 0 ? 'ok' : 'error',
      );
      this.addLog(
        okCount > 0 ? 'i' : 'w',
        'MirrorPool',
        '线路池测速完成',
        results
          .map((item) =>
            item.result.ok
              ? `${item.id} ${item.result.latencyMs} ms`
              : `${item.id} 不可用(${item.result.error || '未知错误'})`,
          )
          .join('；'),
      );
    } catch (err) {
      this.setState({ mirrorTesting: {} });
      const message = err instanceof Error ? err.message : String(err);
      this.pushToast(`测速失败：${message}`, 'error');
      this.addLog('e', 'MirrorPool', '线路池测速失败', message);
    }
  }

  setActiveRankKey(key: string | null): void {
    this.setState({ activeRankKey: key });
  }

  async loadMoreRank(key = this.state.activeRankKey ?? undefined): Promise<void> {
    if (!key) return;
    const host = this.state.host;
    const def = DISCOVER_DEFS[host].find((item) => item.key === key);
    const list = this.state.rankLists.find((item) => item.key === key);
    if (!def || !list || this.state.rankLoading[key]) return;
    if (list.items.length >= list.allCount) return;
    const page = (this.state.rankPages[key] ?? 1) + 1;
    this.setState({
      rankLoading: { ...this.state.rankLoading, [key]: true },
      rankErrors: { ...this.state.rankErrors, [key]: null },
    });
    const token = host === 'github' ? this.state.settings.githubToken : this.state.settings.giteeToken;
    try {
      if (host === 'gitee') {
        const pool = this.discoverPools[host]?.[key];
        if (!pool) throw new Error('榜单缓存已失效，请点击刷新重试');
        const items = pool.slice(0, page * GITEE_DISCOVER_PAGE_SIZE).map((repo) => ({
          owner: repo.owner,
          name: repo.name,
          delta: `+${repo.starsText}`,
          version: repo.latestVersion,
          repo,
        }));
        this.setState({
          rankLists: this.state.rankLists.map((item) => item.key === key
            ? { ...item, allCount: pool.length, items }
            : item),
          rankPages: { ...this.state.rankPages, [key]: page },
          rankLoading: { ...this.state.rankLoading, [key]: false },
        });
        return;
      }
      if (!def.query) return;
      const res = await searchRepos(host, def.query, 'all', page, DISCOVER_PAGE_SIZE, { token });
      if (host !== this.state.host) return;
      const seen = new Set(list.items.map((item) => `${item.owner}/${item.name}`.toLowerCase()));
      const fresh = res.items
        .filter((repo) => {
          const id = `${repo.owner}/${repo.name}`.toLowerCase();
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .map((repo) => ({
          owner: repo.owner,
          name: repo.name,
          delta: `+${repo.starsText}`,
          version: repo.latestVersion,
          repo,
        }));
      this.setState({
        rankLists: this.state.rankLists.map((item) => item.key === key
          ? { ...item, allCount: res.total, items: [...item.items, ...fresh] }
          : item),
        rankPages: { ...this.state.rankPages, [key]: page },
        rankLoading: { ...this.state.rankLoading, [key]: false },
      });
    } catch (err) {
      if (host !== this.state.host) return;
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        rankLoading: { ...this.state.rankLoading, [key]: false },
        rankErrors: { ...this.state.rankErrors, [key]: this.describeError(message) },
      });
    }
  }

  toggleShowAllSubs(): void {
    this.setState({ showAllSubs: !this.state.showAllSubs });
  }

  firstRunSettings(patch: Partial<Settings>): void {
    this.updateSettings(patch);
  }

  private patchUpdate(patch: Partial<UpdateState>): void {
    this.setState({ update: { ...this.state.update, ...patch } });
  }

  private async ensureUpdateReady(): Promise<GhdrBridge> {
    if (this.updateBridge) return this.updateBridge;
    const { getBridge } = await import('../platform/bridge');
    const bridge = getBridge();
    this.updateBridge = bridge;
    this.updatePlatform = bridge.platform;
    const mode: UpdateMode =
      bridge.platform === 'android' && bridge.isCapacitor
        ? 'android'
        : bridge.isDesktop
          ? (bridge.getUpdateMode?.() ?? 'full')
          : 'web';
    const currentVersion = bridge.getVersion?.() || APP_VERSION;
    this.patchUpdate({ mode, currentVersion });
    if (!this.updateEventsBound) {
      this.updateEventsBound = true;
      if (bridge.isDesktop && bridge.onDesktopUpdateEvent) {
        bridge.onDesktopUpdateEvent((event) => this.handleDesktopUpdateEvent(event));
      }
      if (mode === 'android' && bridge.onAndroidUpdateEvent) {
        bridge.onAndroidUpdateEvent((event) => this.handleAndroidUpdateEvent(event));
      }
    }
    return bridge;
  }

  private async bootstrapUpdate(): Promise<void> {
    try {
      await this.ensureUpdateReady();
    } catch {
      return;
    }
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      if (this.state.settings.autoCheckUpdates) void this.checkAppUpdate({ manual: false });
    }, 4000);
    if (this.updateTimer === null) {
      this.updateTimer = window.setInterval(() => {
        if (this.state.settings.autoCheckUpdates) void this.checkAppUpdate({ manual: false });
      }, 6 * 60 * 60 * 1000);
    }
  }

  private handleDesktopUpdateEvent(event: DesktopUpdateEvent): void {
    const current = this.state.update;
    if (event.type === 'available') {
      if (current.phase !== 'downloading' && current.phase !== 'ready' && current.phase !== 'installing') {
        this.patchUpdate({
          phase: 'available',
          hasUpdate: true,
          message: `发现新版本${event.version ? ` v${event.version}` : ''}`,
        });
      }
    } else if (event.type === 'progress') {
      const percent = typeof event.percent === 'number'
        ? Math.min(100, Math.max(0, event.percent))
        : event.total && event.transferred
          ? Math.min(100, (event.transferred / event.total) * 100)
          : current.progress;
      this.patchUpdate({
        phase: 'downloading',
        progress: percent,
        downloadedBytes: event.transferred ?? current.downloadedBytes,
        totalBytes: event.total ?? current.totalBytes,
        error: null,
        message: '正在下载更新包…',
      });
    } else if (event.type === 'downloaded') {
      this.patchUpdate({
        phase: 'ready',
        progress: 100,
        downloadedBytes: event.transferred ?? current.downloadedBytes,
        totalBytes: event.total ?? current.totalBytes,
        readyPath: event.filePath ?? current.readyPath,
        error: null,
        message: '更新包已下载，确认后安装',
      });
    } else if (event.type === 'not-available') {
      if (current.phase === 'checking' || current.phase === 'available') {
        this.patchUpdate({
          phase: 'not-available',
          hasUpdate: false,
          asset: null,
          message: `已是最新版本 v${current.currentVersion}`,
        });
      }
    } else if (event.type === 'installing') {
      this.patchUpdate({ phase: 'installing', message: '正在安装更新…', error: null });
    } else if (event.type === 'error') {
      this.patchUpdate({
        phase: 'error',
        error: event.message ?? '更新失败',
        message: '更新失败',
        modalOpen: true,
      });
    }
  }

  private handleAndroidUpdateEvent(event: AndroidUpdateEvent): void {
    const current = this.state.update;
    if (event.type === 'progress') {
      const percent = typeof event.percent === 'number'
        ? Math.min(100, Math.max(0, event.percent))
        : event.totalBytes && event.downloadedBytes
          ? Math.min(100, (event.downloadedBytes / event.totalBytes) * 100)
          : current.progress;
      this.patchUpdate({
        phase: 'downloading',
        progress: percent,
        downloadedBytes: event.downloadedBytes ?? current.downloadedBytes,
        totalBytes: event.totalBytes ?? current.totalBytes,
        error: null,
        message: '正在下载 APK…',
      });
    } else if (event.type === 'downloaded') {
      this.patchUpdate({
        phase: 'ready',
        progress: 100,
        readyPath: event.path ?? current.readyPath,
        error: null,
        message: '更新包已下载，确认后安装',
      });
    } else if (event.type === 'error') {
      this.patchUpdate({
        phase: 'error',
        error: event.message ?? '更新下载失败',
        message: '更新下载失败',
        modalOpen: true,
      });
    }
  }

  async checkAppUpdate(options: { manual?: boolean } = {}): Promise<void> {
    const manual = Boolean(options.manual);
    const phase = this.state.update.phase;
    if (phase === 'checking' || phase === 'downloading' || phase === 'installing') {
      if (manual) this.patchUpdate({ modalOpen: true });
      return;
    }
    const seq = ++this.updateSeq;
    this.patchUpdate({
      phase: 'checking',
      error: null,
      message: manual ? '正在检查更新…' : null,
      modalOpen: manual ? true : this.state.update.modalOpen,
    });
    try {
      const bridge = await this.ensureUpdateReady();
      const release: AppUpdateRelease = await fetchLatestAppRelease({
        token: this.state.settings.githubToken || undefined,
      });
      if (seq !== this.updateSeq) return;
      const checkedAt = Date.now();
      const currentVersion = bridge.getVersion?.() || this.state.update.currentVersion || APP_VERSION;
      if (!isNewerVersion(release.version, currentVersion)) {
        this.patchUpdate({
          phase: 'not-available',
          checkedAt,
          currentVersion,
          latest: release,
          hasUpdate: false,
          asset: null,
          error: null,
          message: `已是最新版本 v${currentVersion}`,
          progress: null,
          downloadedBytes: 0,
          totalBytes: null,
          readyPath: null,
        });
        if (manual) this.pushToast(`当前已是最新版本 v${currentVersion}`, 'ok');
        return;
      }
      const mode = this.state.update.mode;
      if (this.state.update.hasUpdate && this.state.update.latest?.version === release.version && this.state.update.phase === 'ready') {
        this.patchUpdate({
          checkedAt,
          latest: release,
          modalOpen: manual || this.state.update.modalOpen,
        });
        return;
      }
      const asset = selectUpdateAsset(
        release,
        this.updatePlatform,
        mode === 'incremental' ? 'incremental' : mode === 'android' ? 'android' : mode === 'web' ? 'web' : 'full',
      );
      this.patchUpdate({
        phase: 'available',
        checkedAt,
        currentVersion,
        latest: release,
        hasUpdate: true,
        asset,
        error: null,
        message: asset ? `发现新版本 v${release.version}` : `发现新版本 v${release.version}，但当前平台暂无可用安装包`,
        progress: null,
        downloadedBytes: 0,
        totalBytes: asset?.size ?? null,
        readyPath: null,
        modalOpen: manual || this.state.update.dismissedTag !== release.tag,
      });
      if (this.state.settings.autoDownloadUpdates && mode !== 'web' && asset) {
        void this.downloadAppUpdate();
      }
    } catch (err) {
      if (seq !== this.updateSeq) return;
      const raw = err instanceof Error ? err.message : String(err);
      const message = this.describeError(raw);
      this.patchUpdate({
        phase: 'error',
        checkedAt: Date.now(),
        error: message,
        message: '检查更新失败',
        modalOpen: manual ? true : this.state.update.modalOpen,
      });
    }
  }

  async downloadAppUpdate(): Promise<void> {
    let bridge: GhdrBridge;
    try {
      bridge = await this.ensureUpdateReady();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.patchUpdate({ phase: 'error', error: raw, message: '更新准备失败', modalOpen: true });
      return;
    }
    const update = this.state.update;
    if (!update.latest || !update.hasUpdate || !update.asset) {
      if (update.mode === 'web') this.openUpdatePage();
      return;
    }
    if (update.phase === 'downloading' || update.phase === 'installing') return;
    if (update.mode === 'web') {
      this.openUpdatePage();
      this.patchUpdate({ message: '已打开下载页面，请在浏览器中完成下载' });
      return;
    }
    const mode = update.mode;
    const asset = update.asset;
    const latest = update.latest;
    // 第三方镜像只有在发布包带 SHA-256 摘要时才参与更新下载，由原生端逐个尝试并校验。
    const updateUrls = asset.digest
      ? buildUpdateDownloadUrls(asset.url, this.state.settings.mirrors, this.state.settings.fixedMirror)
      : [asset.url];
    this.patchUpdate({
      phase: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: asset.size || null,
      error: null,
      readyPath: null,
      message: mode === 'incremental'
        ? '正在下载增量更新…'
        : mode === 'android'
          ? '正在下载 APK…'
          : '正在下载完整安装包…',
    });
    try {
      if ((mode === 'android' || mode === 'full') && !asset.digest) {
        throw new Error('更新包缺少 SHA-256 摘要，无法校验');
      }
      if (mode === 'incremental') {
        if (!bridge.desktopUpdateDownload) throw new Error('当前平台不支持增量更新');
        await bridge.desktopUpdateDownload({ mode: 'incremental' });
        if (this.state.update.phase === 'downloading') {
          this.patchUpdate({
            phase: 'ready',
            progress: 100,
            message: '更新包已下载，确认后安装',
          });
        }
      } else if (mode === 'android') {
        if (!bridge.androidUpdateDownload) throw new Error('当前平台不支持应用内更新');
        const result = await bridge.androidUpdateDownload({
          url: asset.url,
          fileName: asset.name,
          version: latest.version,
          urls: updateUrls,
          expectedDigest: asset.digest,
        });
        if (result && result.path) {
          this.patchUpdate({
            phase: 'ready',
            progress: 100,
            readyPath: result.path,
            downloadedBytes: asset.size,
            totalBytes: asset.size || this.state.update.totalBytes,
            message: '更新包已下载，确认后安装',
          });
        }
      } else {
        if (!bridge.desktopUpdateDownload) throw new Error('当前平台不支持自动更新下载');
        await bridge.desktopUpdateDownload({
          mode: 'full',
          url: asset.url,
          urls: updateUrls,
        });
      }
    } catch (err) {
      if (this.state.update.phase !== 'error') {
        const raw = err instanceof Error ? err.message : String(err);
        this.patchUpdate({
          phase: 'error',
          error: raw,
          message: '更新下载失败',
          modalOpen: true,
        });
        this.pushToast(`更新下载失败：${raw}`, 'warn');
      }
    }
  }

  async installAppUpdate(): Promise<void> {
    let bridge: GhdrBridge;
    try {
      bridge = await this.ensureUpdateReady();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.patchUpdate({ phase: 'error', error: raw, message: '更新准备失败', modalOpen: true });
      return;
    }
    const update = this.state.update;
    if (update.mode === 'web') {
      this.openUpdatePage();
      return;
    }
    if (update.phase !== 'ready') return;
    try {
      if (update.mode === 'android') {
        if (!bridge.androidUpdateInstall || !update.readyPath) throw new Error('更新包路径无效');
        this.patchUpdate({ phase: 'installing', error: null, message: '正在打开系统安装器…' });
        const result = await bridge.androidUpdateInstall(update.readyPath);
        if (result && result.needsPermission) {
          this.patchUpdate({
            phase: 'ready',
            message: '请先允许“安装未知应用”，授权后返回并再次点击安装',
          });
        } else {
          this.patchUpdate({
            phase: 'ready',
            message: '已打开系统安装器，请按系统提示完成安装',
          });
        }
        return;
      }
      if (!bridge.desktopUpdateInstall) throw new Error('当前平台不支持自动安装');
      this.patchUpdate({ phase: 'installing', error: null, message: '正在安装更新…' });
      await bridge.desktopUpdateInstall();
      if (update.mode === 'incremental') {
        this.patchUpdate({ message: '正在退出并安装更新…' });
      } else {
        this.patchUpdate({
          phase: 'ready',
          error: null,
          message: '安装程序已启动，请按系统提示完成安装',
        });
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.patchUpdate({ phase: 'error', error: raw, message: '安装更新失败', modalOpen: true });
    }
  }

  openUpdateModal(): void {
    this.patchUpdate({ modalOpen: true });
  }

  dismissUpdateModal(): void {
    const tag = this.state.update.latest?.tag ?? null;
    if (tag) saveStored(APP_KEY.updateDismissed, tag);
    this.patchUpdate({
      modalOpen: false,
      dismissedTag: tag ?? this.state.update.dismissedTag,
    });
  }

  openUpdatePage(): void {
    const url = this.state.update.latest?.htmlUrl || APP_RELEASE_PAGE_URL;
    void import('../platform/bridge')
      .then(({ getBridge }) => getBridge().openExternal(url))
      .catch(() => {
        if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
      });
  }

  openGiteeSearch(query: string): void {
    const q = encodeURIComponent(query.trim());
    const url = `https://search.gitee.com/?q=${q}&type=repository`;
    void import('../platform/bridge')
      .then(({ getBridge }) => getBridge().openExternal(url))
      .catch(() => {
        if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
      });
  }

  openAuthorWebsite(): void {
    void import('../platform/bridge')
      .then(({ getBridge }) => getBridge().openExternal(APP_WEBSITE_URL))
      .catch(() => {
        if (typeof window !== 'undefined') window.open(APP_WEBSITE_URL, '_blank', 'noopener,noreferrer');
        else this.pushToast('无法打开软件官网', 'warn');
      });
  }

  openAuthorRepository(): void {
    this.openRepo('github', APP_REPO_OWNER, APP_REPO_NAME, 'releases');
  }

  joinAuthorQQGroup(): void {
    const fallback = () => {
      const copied = typeof navigator !== 'undefined' && navigator.clipboard
        ? navigator.clipboard.writeText(APP_QQ_GROUP)
        : null;
      if (!copied) {
        this.pushToast(`QQ 群号：${APP_QQ_GROUP}`, 'info');
        return;
      }
      void copied.then(
        () => this.pushToast(`已复制 QQ 群号 ${APP_QQ_GROUP}，请在 QQ 中搜索加入`, 'info'),
        () => this.pushToast(`QQ 群号：${APP_QQ_GROUP}`, 'warn'),
      );
    };
    void import('../platform/bridge').then(async ({ getBridge }) => {
      const bridge = getBridge();
      if (bridge.openQQGroup) {
        try {
          await bridge.openQQGroup(APP_QQ_GROUP);
          return;
        } catch {
          fallback();
          return;
        }
      }
      if (typeof window === 'undefined') {
        fallback();
        return;
      }
      // Browsers can hand the custom scheme to QQ; if nothing takes over,
      // copying the group number keeps the action useful on devices without QQ.
      window.location.href = APP_QQ_GROUP_SCHEME;
      window.setTimeout(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        fallback();
      }, 900);
    }).catch(fallback);
  }

  private async notifyUser(title: string, body: string): Promise<void> {
    try {
      const { getBridge } = await import('../platform/bridge');
      await getBridge().notify(title, body);
    } catch {
      /* optional */
    }
  }
}

function scopeLabelText(scope: Scope): string {
  switch (scope) {
    case 'repo':
      return '仓库名';
    case 'user':
      return '用户';
    case 'content':
      return '内容';
    default:
      return '全部';
  }
}

export const store = new Store();

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
