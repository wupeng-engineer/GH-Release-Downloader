export type Host = 'github' | 'gitee';

export type Scope = 'all' | 'repo' | 'user' | 'content';

export type Platform =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'android'
  | 'ios'
  | 'source'
  | 'checksum'
  | 'other';

export type AccountPlatform = 'all' | 'windows' | 'macos' | 'linux' | 'android';

/** Built-in ids are documented in mirror.ts; users can also add custom ids. */
export type MirrorId = string;

export interface Mirror {
  id: MirrorId;
  name: string;
  host: string;
  note: string;
  prefix: string;
  latencyMs: number;
  p50Ms: number;
  /** Timestamp of the last completed live probe. */
  lastTestedAt?: number;
  /** true = reachable in last probe, false = failed/unavailable, undefined = never tested. */
  lastTestOk?: boolean;
  /** Short error reason from the last failed probe. */
  lastTestError?: string;
  preferred?: boolean;
  auto?: boolean;
  /** true for entries shipped with the app; built-ins (except direct) can still be edited/deleted */
  builtin?: boolean;
}

export interface Repo {
  id: string;
  host: Host;
  owner: string;
  name: string;
  fullName: string;
  desc: string;
  stars: number;
  starsText: string;
  language: string;
  license: string;
  defaultBranch: string;
  updatedAt: string;
  createdAt?: string;
  topics: string[];
  htmlUrl: string;
  homepage?: string;
  latestVersion: string;
  latestUpdatedAt?: string;
  assetCount?: number;
  platforms: AccountPlatform[];
  platformText: string;
  icon: string;
  avatar: string;
  /** Owner/org avatar URL returned by GitHub or Gitee. */
  avatarUrl?: string;
  archived?: boolean;
}

export interface Asset {
  id: string;
  name: string;
  size: number;
  platform: Platform;
  platformLabel: string;
  kind: 'main' | 'source' | 'checksum' | 'other';
  digest?: string;
  digestSource?: 'digest' | 'sha256' | 'checksums' | 'none';
  downloadUrl: string;
  htmlUrl?: string;
  prerelease?: boolean;
}

export interface Release {
  id: string;
  tag: string;
  name: string;
  publishedAt: string;
  prerelease: boolean;
  draft: boolean;
  body: string;
  htmlUrl: string;
  assets: Asset[];
  sourceUrl?: string;
}

export interface RepoBundle {
  repo: Repo;
  releases: Release[];
  readme?: { name: string; html: string; markdown: string; branch: string };
}

export interface ReadmeDoc {
  name: string;
  content: string;
  html: string;
  branch: string;
  updatedAt?: string;
}

export type RepoTreeEntryType = 'file' | 'dir' | 'submodule';

export interface RepoTreeEntry {
  path: string;
  type: RepoTreeEntryType;
  size?: number;
  sha?: string;
}

export interface RepoTree {
  entries: RepoTreeEntry[];
  truncated: boolean;
  ref: string;
}

export interface RepoFileData {
  path: string;
  name: string;
  size: number;
  mime: string;
  /** decoded utf-8 text for textual files */
  text?: string;
  /** base64 bytes for binary files (also present when a text file is small and binary is needed) */
  base64?: string;
  binary: boolean;
}

export interface SearchResult {
  total: number;
  items: Repo[];
  incomplete: boolean;
  elapsedMs: number;
  source?: 'github' | 'gitee-index' | 'gitee-api' | 'gitee-user';
}

export interface OwnerRepoPage {
  items: Repo[];
  total: number | null;
  hasMore: boolean;
}

export type LogLevel = 'i' | 'w' | 'e';

export interface LogEntry {
  id: string;
  time: string;
  /** Unix timestamp in milliseconds; kept so persisted logs survive restarts in order. */
  ts?: number;
  level: LogLevel;
  tag: string;
  message: string;
  sub?: string;
}

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'verifying'
  | 'verify-pending'
  | 'completed'
  | 'verify-failed'
  | 'failed'
  | 'cancelled';

export interface DownloadTask {
  id: string;
  host: Host;
  owner: string;
  repo: string;
  tag: string;
  assetName: string;
  assetUrl: string;
  /** Download directory captured when the task was created, used for cleanup. */
  downloadDir?: string;
  platform: Platform;
  totalBytes: number;
  receivedBytes: number;
  status: TaskStatus;
  /** 0-100, derived from bytes for real tasks */
  percent: number;
  speedBps: number;
  etaSeconds?: number;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  errorDetail?: string;
  filePath?: string;
  expectedDigest?: string;
  actualDigest?: string;
  digestSource?: 'digest' | 'sha256' | 'checksums' | 'none';
  checksumUrl?: string;
  checksumName?: string;
  mirrorId?: MirrorId;
  mirrorHost?: string;
  mirrorLatency?: number;
  /** explicit source chosen for the next run (used by "换源") */
  requestedMirror?: MirrorId;
  segments?: number;
  retries: number;
  /** in-memory count of route attempts for the current run */
  attempts?: number;
  /** seeded design showcase task: interactive but not a real transfer */
  demo?: boolean;
  /** local file saved by browser/electron/capacitor, used for open */
  localHandle?: string;
  notificationSent?: boolean;
  verified?: boolean;
  logs?: LogEntry[];
}

export interface Favorite {
  id: string;
  host: Host;
  owner: string;
  name: string;
  version: string;
  platforms: string;
  icon: string;
  addedAt: number;
}

export interface Subscription {
  id: string;
  host: Host;
  owner: string;
  name: string;
  icon: string;
  /** Cached owner/org avatar URL; absent for data saved before avatars were stored. */
  avatarUrl?: string;
  /** Repository homepage, used to find the app/site icon. */
  homepage?: string;
  trackedTag: string;
  latestTag: string;
  hasUpdate: boolean;
  ignoredTag?: string;
  lastCheckedAt?: number;
  addedAt: number;
  platform?: string;
  assetName?: string;
  assetSize?: number;
}

export interface Settings {
  githubToken: string;
  giteeToken: string;
  downloadDir: string;
  defaultPlatform: AccountPlatform;
  includePrerelease: boolean;
  includeSource: boolean;
  concurrency: number;
  segments: number;
  onlyWifi: boolean;
  downloadNotifications: boolean;
  autoVerify: boolean;
  autoInstallApk: boolean;
  autoCheckUpdates: boolean;
  autoDownloadUpdates: boolean;
  fixedMirror: MirrorId | 'auto';
  mirrors: Mirror[];
  mirrorSourceUrl: string;
  mirrorAutoUpdate: boolean;
  mirrorSourceUpdatedAt: number;
  theme: 'system' | 'light' | 'dark';
  splitPane: boolean;
  subscriptionIntervalHours: number;
  webdavUrl: string;
  webdavUser: string;
  webdavPassword: string;
  logLimit: number;
}

export interface RateInfo {
  remaining: number | null;
  limit: number | null;
  resetAt?: number;
}

export type RouteName =
  | 'home'
  | 'owner'
  | 'discover'
  | 'detail'
  | 'favorites'
  | 'subscriptions'
  | 'downloads'
  | 'settings'
  | 'settings-download'
  | 'settings-about'
  | 'logs'
  | 'desktop-code';

export type OverlayName =
  | 'none'
  | 'batch'
  | 'clearLogs';

export type DetailTab = 'info' | 'code' | 'releases';

export interface DetailState {
  repo: Repo | null;
  releases: Release[];
  selectedTag: string | null;
  expandedTag: string | null;
  loading: boolean;
  error: string | null;
  prereleaseFallback: boolean;
  tree: RepoTreeEntry[];
  treeRef: string;
  treeLoaded: boolean;
  treeLoading: boolean;
  treeError: string | null;
  treeTruncated: boolean;
  codePath: string | null;
  codeFile: RepoFileData | null;
  codeFileLoading: boolean;
  codeFileError: string | null;
  platformFilter: AccountPlatform;
  assetPlatformFilter: AccountPlatform;
  selectedAssets: string[];
  /** Whether the signed-in account has starred the repository; null when unknown. */
  starred: boolean | null;
  starLoading: boolean;
}

export interface OwnerReposState {
  host: Host;
  owner: string;
  items: Repo[];
  total: number | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  page: number;
}

export interface BatchScanItem {
  id: string;
  repo: Repo;
  tag: string;
  assets: Asset[];
  checked: string[];
}

export interface RankItem {
  owner: string;
  name: string;
  delta: string;
  version: string;
  repo?: Repo;
}

export interface RankList {
  key: string;
  title: string;
  sub: string;
  glyph: string;
  glyphTone?: 'green' | 'ink';
  allCount: number;
  footLeft: string;
  footRight: string;
  items: RankItem[];
}

export interface AppUpdateAsset {
  name: string;
  url: string;
  size: number;
  /** GitHub Release asset SHA-256 digest, e.g. "sha256:…". */
  digest?: string;
}

export interface AppUpdateRelease {
  tag: string;
  version: string;
  title: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  assets: AppUpdateAsset[];
}

export type UpdatePhase = 'idle' | 'checking' | 'not-available' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';

export type UpdateMode = 'incremental' | 'full' | 'web' | 'android';

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  checkedAt: number | null;
  latest: AppUpdateRelease | null;
  hasUpdate: boolean;
  asset: AppUpdateAsset | null;
  mode: UpdateMode;
  modalOpen: boolean;
  dismissedTag: string | null;
  progress: number | null;
  downloadedBytes: number;
  totalBytes: number | null;
  readyPath: string | null;
  error: string | null;
  message: string | null;
}
