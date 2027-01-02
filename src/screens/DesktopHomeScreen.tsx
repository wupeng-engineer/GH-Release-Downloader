import { useEffect, useRef, useState, type FormEvent } from 'react';
import { store, useAppState } from '../state/store';
import type { AccountPlatform, Asset, Repo, Scope } from '../lib/types';
import { formatBytes, formatNumber, timeAgo } from '../lib/format';
import { latestMirrorTestAt } from '../lib/mirror';
import { Icon } from '../ui/Icon';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';
import { EmptyHint } from '../ui/Shell';
import { CodeBrowser } from '../ui/CodeBrowser';
import { ReleaseDispatchHero } from '../ui/ReleaseDispatch';
import { RepoDescription } from '../ui/RepoDescription';
import { RepoIcon } from '../ui/RepoIcon';
import { ReleaseNotes } from '../ui/ReleaseNotes';
import DesktopOwnerPanel from '../ui/DesktopOwnerPanel';
import { getBridge } from '../platform/bridge';
import { pickAssetForPlatform, resolveDownloadPlatform } from '../lib/assetSelection';

const PLATFORM_OPTIONS: { value: AccountPlatform; label: string }[] = [
  { value: 'all', label: '全部平台' },
  { value: 'windows', label: 'Windows' },
  { value: 'android', label: 'Android' },
  { value: 'linux', label: 'Linux' },
  { value: 'macos', label: 'macOS' },
];

const ASSET_CHIPS: { value: AccountPlatform; label: string }[] = [
  { value: 'windows', label: 'Windows' },
  { value: 'android', label: 'Android' },
  { value: 'linux', label: 'Linux' },
  { value: 'macos', label: 'macOS' },
];

const SCOPE_TABS: { value: Scope; label: string }[] = [
  { value: 'repo', label: '仓库名' },
  { value: 'user', label: '用户' },
  { value: 'content', label: '内容' },
];

const GITEE_SCOPE_TABS: { value: Scope; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'user', label: '用户' },
];

function repoIcon(repo: Pick<Repo, 'icon'>): string {
  return repo.icon || 'package';
}

function platformOf(repo: Repo): string {
  if (repo.platformText) return repo.platformText;
  if (repo.platforms.length === 0) return '全平台';
  if (repo.platforms.length >= 4) return '全平台';
  return repo.platforms.map((p) => p[0].toUpperCase() + p.slice(1)).join(' · ');
}

function assetIcon(asset: Asset): string {
  if (asset.kind === 'checksum') return 'shield-check';
  if (asset.platform === 'windows') return 'device-desktop';
  if (asset.platform === 'android' || asset.platform === 'ios') return 'device-mobile';
  if (asset.platform === 'macos' || asset.platform === 'linux') return 'device-desktop';
  return 'file';
}

export default function DesktopHomeScreen() {
  const app = useAppState();
  const { route, host, query, scope, results, total, elapsedMs, searchLoading, searchDone, searchError, activeQuery, recent, rate, settings, detail, overlay, rankLists, activeRankKey, favorites, subscriptions, discoverLoading, discoverError, rankLoading, rankErrors, params } = app;

  const [q, setQ] = useState(query);
  const [platform, setPlatform] = useState<AccountPlatform>('all');
  const [platformOpen, setPlatformOpen] = useState(false);
  const [kindFilter, setKindFilter] = useState<'all' | 'checksum'>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const rankScrollRef = useRef<HTMLDivElement>(null);
  const preferredMirror = settings.fixedMirror !== 'auto'
    ? settings.mirrors.find((m) => m.id === settings.fixedMirror)
    : [...settings.mirrors].sort((a, b) => a.latencyMs - b.latencyMs)[0];
  const mirrorStatus = preferredMirror?.lastTestOk === false
    ? `${preferredMirror.name} 不可用`
    : preferredMirror?.lastTestOk
      ? `${preferredMirror.name} ${preferredMirror.latencyMs} ms`
      : latestMirrorTestAt(settings.mirrors) === null ? '未测速' : `${preferredMirror?.name ?? '线路'} 未测速`;
  const isDiscover = route === 'discover';
  const isOwner = route === 'owner';

  useEffect(() => {
    setQ(query);
  }, [query]);

  useEffect(() => {
    setPlatform('all');
    setPlatformOpen(false);
  }, [host]);

  useEffect(() => {
    if (rankScrollRef.current) rankScrollRef.current.scrollTop = 0;
  }, [activeRankKey]);

  useEffect(() => {
    if (isOwner) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOwner]);

  useEffect(() => {
    if (route === 'home' && query && !searchDone && !searchLoading) void store.search(query);
  }, [route, searchDone, searchLoading, query]);

  useEffect(() => {
    if (isDiscover) void store.loadDiscover();
  }, [isDiscover, host]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    store.setQuery(q);
    store.setScope(scope === 'all' ? 'all' : scope);
    void store.search(q);
  };

  const switchScope = (next: Scope) => {
    store.setScope(next);
    if (searchDone && activeQuery) void store.search(undefined, { scope: next, forceKeyword: true });
  };

  const pickRecent = (value: string, recentHost: 'github' | 'gitee') => {
    if (recentHost !== host) store.setHost(recentHost);
    setQ(value);
    store.setQuery(value);
    void store.search(value);
  };

  const repo = detail.repo;
  const releases = detail.releases;
  const release = store.selectedRelease();
  const selectedIds = new Set(detail.selectedAssets);
  const assets = release ? release.assets : [];
  const visibleAssets = assets.filter((a) => {
    if (kindFilter === 'checksum' && a.kind !== 'checksum') return false;
    if (detail.assetPlatformFilter !== 'all' && a.platform !== detail.assetPlatformFilter) return false;
    return a.kind !== 'source' || settings.includeSource;
  });
  const filteredResults = results.filter((r) => host === 'gitee' || platform === 'all' || r.platforms.includes(platform));
  const activeRankList = rankLists.find((list) => list.key === activeRankKey) ?? rankLists[0] ?? null;
  const selectedInRelease = assets.filter((a) => selectedIds.has(a.id));
  const selectedTotal = selectedInRelease.reduce((sum, a) => sum + a.size, 0);
  const selectedLabels = Array.from(new Set(selectedInRelease.map((a) => a.platformLabel || a.platform))).slice(0, 3);
  const assetCounts = new Map<string, number>();
  for (const a of assets) assetCounts.set(a.platform, (assetCounts.get(a.platform) ?? 0) + 1);
  const checksumCount = assets.filter((a) => a.kind === 'checksum').length;
  const latestTag = repo?.latestVersion ?? release?.tag ?? '';
  const selectedRepoHost = repo?.host ?? params.repoHost;
  const selectedOwner = repo?.owner ?? params.owner;
  const selectedName = repo?.name ?? params.name;
  const rateKnown = Boolean(rate && rate.remaining !== null && rate.limit !== null);
  const rateRemaining = rateKnown ? (rate?.remaining ?? 0) : null;
  const rateLimit = rateKnown ? (rate?.limit ?? 0) : null;
  const rateLabel = rateRemaining !== null && rateLimit !== null
    ? `API ${formatNumber(rateRemaining)} / ${formatNumber(rateLimit)}`
    : host === 'gitee'
      ? 'API 配额未提供'
      : 'API 配额未知';
  const rateBarWidth = rateRemaining !== null && rateLimit !== null
    ? Math.min(100, Math.round((rateRemaining / Math.max(1, rateLimit)) * 100))
    : 0;
  const hostLabel = host === 'github' ? 'GitHub' : 'Gitee';
  const scopeTabs = host === 'gitee' ? GITEE_SCOPE_TABS : SCOPE_TABS;

  const openRepo = (r: { host: 'github' | 'gitee'; owner: string; name: string }) => {
    store.openRepo(r.host, r.owner, r.name, 'releases');
  };

  const switchHost = (next: 'github' | 'gitee') => {
    if (next === host) return;
    store.setHost(next);
    store.pushToast(`已切换到 ${next === 'github' ? 'GitHub' : 'Gitee'} 主机`, 'info');
  };

  return (
    <div className="dsk-screen">
      <DskTitlebar
        crumb={isOwner
          ? `作者 / ${params.owner}${params.name ? ` / ${params.name}` : ''}`
          : isDiscover
            ? '发现 · 榜单'
            : `首页 / 搜索台 · ${hostLabel}`}
      />

      <div className="dsk-body">
        <DskSidebar active="home" />

        <main className="dsk-main">
          <div className="dsk-home">
            <section className="dsk-left" aria-label="仓库列表">
              {isOwner && <DesktopOwnerPanel />}
              <div className="dsk-left-panel" style={isOwner ? { display: 'none' } : undefined}>
                <div className="dsk-left-results">
                  <div className="dsk-home-head">
                    <div className="dsk-head-row">
                      <div>
                        <div className="dsk-h1">搜索台</div>
                        <div className="dsk-sub">{hostLabel.toUpperCase()} LOOKUP · {elapsedMs || 112} MS</div>
                      </div>
                      {host === 'github' && <div className="dsk-drop-wrap">
                        <button
                          className="dsk-drop"
                          type="button"
                          aria-haspopup="listbox"
                          aria-expanded={platformOpen}
                          aria-label="平台筛选"
                          onClick={() => setPlatformOpen((open) => !open)}
                        >
                          <Icon name="device-desktop" size={14} />
                          <span>{PLATFORM_OPTIONS.find((p) => p.value === platform)?.label ?? '全部平台'}</span>
                          <span className="cnt">{platform === 'all' ? filteredResults.length : filteredResults.filter((r) => r.platforms.includes(platform)).length}</span>
                          <Icon name="chevron-down" size={12} />
                        </button>
                        {platformOpen && (
                          <div className="dsk-drop-menu" role="listbox" aria-label="平台筛选">
                            {PLATFORM_OPTIONS.map((p) => {
                              const count = p.value === 'all' ? filteredResults.length : filteredResults.filter((r) => r.platforms.includes(p.value)).length;
                              return (
                                <button
                                  key={p.value}
                                  type="button"
                                  role="option"
                                  aria-selected={platform === p.value}
                                  className={platform === p.value ? 'is-on' : ''}
                                  onClick={() => { setPlatform(p.value); setPlatformOpen(false); }}
                                >
                                  <span className="drop-dot" aria-hidden="true" />
                                  <span>{p.label}</span>
                                  <span className="cnt">{count}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>}
                    </div>
                    <form className="dsk-search-row" onSubmit={submit}>
                      <label className="ds-search">
                        <Icon name="search" size={16} />
                        <input
                          ref={inputRef}
                          type="search"
                          value={q}
                          onChange={(e) => setQ(e.target.value)}
                          placeholder="仓库 / 用户 / Release 关键词"
                          aria-label="搜索仓库"
                        />
                        <span className="kbd">Ctrl K</span>
                      </label>
                      <button className="btn btn--primary btn--icon" type="submit" aria-label="搜索" disabled={searchLoading}>
                        <Icon name="search" size={16} />
                      </button>
                    </form>
                    <div className="dsk-tabs">
                      {scopeTabs.map((s) => (
                        <button
                          key={s.value}
                          type="button"
                          className={scope === s.value || (host === 'github' && scope === 'all' && s.value === 'repo') ? 'is-on' : ''}
                          onClick={() => switchScope(s.value)}
                        >{s.label}</button>
                      ))}
                    </div>
                    {host === 'gitee' && (
                      <p className="dsk-note-line">Gitee 仅支持关键词与用户维度，不支持按仓库名或 README 内容限定；公开搜索无需令牌。</p>
                    )}
                    <div className="dsk-filterbar">
                      <button className="dsk-sort" type="button" onClick={() => store.pushToast(activeQuery ? `当前搜索：${activeQuery}` : '输入关键词开始搜索', 'info')}>
                        <Icon name="filter" size={14} />全部结果<Icon name="chevron-down" size={12} />
                      </button>
                      <span className="dsk-rate">
                        <i />{rateLabel}
                        <span className="dsk-rate-bar"><b style={{ width: `${rateBarWidth}%` }} /></span>
                      </span>
                    </div>
                    <div className="dsk-history">
                      <span>最近</span>
                      {recent.slice(0, 3).map((r) => (
                        <a key={`${r.host}-${r.query}`} href="#/home" onClick={(e) => { e.preventDefault(); pickRecent(r.query, r.host); }}>{r.query}</a>
                      ))}
                    </div>
                  </div>

                  <div className="dsk-scroll">
                    <div className="dsk-list">
                      {filteredResults.map((r, i) => {
                        const isOn = Boolean(selectedOwner && selectedName && selectedRepoHost === r.host && selectedOwner === r.owner && selectedName === r.name);
                        return (
                          <a
                            key={r.id}
                            className={`dr-row${isOn ? ' is-on' : ''}`}
                            href="#/home"
                            onClick={(e) => { e.preventDefault(); openRepo(r); }}
                          >
                            <span className="dr-rank">{String(i + 1).padStart(2, '0')}</span>
                            <span className="dr-icon" aria-hidden="true"><Icon name={repoIcon(r)} size={20} /></span>
                            <span className="dr-main">
                              <span className="dr-name">{r.owner} / <span>{r.name}</span></span>
                              <span className="dr-desc">{r.desc}</span>
                              <span className="dr-meta">
                                <span className="ico"><Icon name="star" size={12} />{r.starsText}</span>
                                <span>{r.language}</span>
                                <span className="dr-ver">{r.latestVersion}</span>
                                <span className="dr-plat">{platformOf(r)}</span>
                              </span>
                            </span>
                            <Icon name="chevron-right" size={18} className="icon dr-chev" />
                          </a>
                        );
                      })}
                    </div>
                    {filteredResults.length === 0 && searchError && (
                      <EmptyHint
                        compact
                        icon="alert-triangle"
                        title="搜索未完成"
                        text={searchError}
                        action={(
                          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                            <button className="btn btn--sm btn--primary" type="button" onClick={() => void store.search(activeQuery)}>重试</button>
                            {host === 'gitee' && (
                              <button className="btn btn--sm btn--ghost" type="button" onClick={() => store.openSettingsSection('account')}>配置令牌</button>
                            )}
                            {host === 'gitee' && (
                              <button className="btn btn--sm btn--ghost" type="button" onClick={() => store.openGiteeSearch(activeQuery)}>网页搜索</button>
                            )}
                          </div>
                        )}
                      />
                    )}
                    {filteredResults.length === 0 && searchDone && !searchError && (
                      <EmptyHint
                        compact
                        icon="search"
                        title={host === 'gitee' ? 'Gitee 搜索没有返回结果' : '没有找到匹配的仓库'}
                        text={host === 'gitee'
                          ? `「${activeQuery}」没有返回结果；Gitee 公开索引没有返回匹配，也可以到 Gitee 网页搜索确认。`
                          : `没有找到「${activeQuery}」相关的仓库，换个关键词或平台试试。`}
                        action={host === 'gitee'
                          ? <button className="btn btn--sm btn--primary" type="button" onClick={() => store.openGiteeSearch(activeQuery)}>在 Gitee 网页搜索</button>
                          : undefined}
                      />
                    )}
                    {filteredResults.length === 0 && !searchDone && !searchLoading && !searchError && (
                      <EmptyHint
                        compact
                        icon="search"
                        title="搜索需要的 Release"
                        text={host === 'gitee'
                          ? '输入仓库名、用户名或关键词；Gitee 公开仓库搜索无需令牌。'
                          : '输入仓库名、owner/repo 或粘贴仓库链接，找到安装包并校验 SHA-256。'}
                      />
                    )}
                    <div className="dsk-list-foot">
                      <span>
                        {searchLoading
                          ? '搜索中…'
                          : filteredResults.length === 0
                            ? '0 个匹配'
                            : `共 ${formatNumber(total)} 个匹配 · 已加载 ${filteredResults.length} 条`}
                      </span>
                      <a href="#/home" onClick={(e) => { e.preventDefault(); void store.loadMore(); }}>加载更多</a>
                    </div>
                  </div>
                </div>

                <div className="dsk-left-discover" style={isOwner ? { display: 'none' } : undefined}>
                  <div className="dsk-disc-head">
                    <div className="dsk-disc-lead">
                      <div>
                        <div className="dsk-h1">发现榜单</div>
                        <div className="dsk-sub">DISCOVER · {rankLists.length} 个榜</div>
                        <p>{host === 'gitee' ? '按主题从 Gitee 公开组织与用户仓库实时整理，点开直达仓库。' : '按星标、最近活跃与平台构建整理的热门开源工具。'}</p>
                      </div>
                      <span className="dsk-disc-mark" aria-hidden="true"><Icon name="compass" size={24} /></span>
                    </div>
                    <div className="dsk-host">
                      <span className="dsk-host-label">发现来源</span>
                      <span className="seg dsk-seg" role="group" aria-label="发现来源">
                        <span
                          className={host === 'github' ? 'is-on' : ''}
                          role="button"
                          tabIndex={0}
                          onClick={() => switchHost('github')}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') switchHost('github'); }}
                        >GitHub</span>
                        <span
                          className={host === 'gitee' ? 'is-on' : ''}
                          role="button"
                          tabIndex={0}
                          onClick={() => switchHost('gitee')}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') switchHost('gitee'); }}
                        >Gitee</span>
                      </span>
                    </div>
                    <div className="dsk-tabs">
                      {rankLists.map((list) => (
                        <button
                          key={list.key}
                          type="button"
                          className={activeRankKey === list.key ? 'is-on' : ''}
                          aria-pressed={activeRankKey === list.key}
                          onClick={() => store.setActiveRankKey(list.key)}
                        >{list.title}</button>
                      ))}
                    </div>
                  </div>
                  <div className="dsk-disc-scroll" ref={rankScrollRef}>
                    {discoverLoading && rankLists.length === 0 && (
                      <div className="dsk-empty"><span className="spinner" /> 正在加载榜单…</div>
                    )}
                    {discoverError && rankLists.length === 0 && (
                      <div className="dsk-empty">
                        <span>{discoverError}</span>
                        <button className="btn btn--sm" type="button" onClick={() => void store.loadDiscover(true)}>重新加载</button>
                      </div>
                    )}
                    {!discoverLoading && !discoverError && rankLists.length === 0 && (
                      <div className="dsk-empty">暂无榜单，点击右上角刷新重试。</div>
                    )}
                    {activeRankList && (
                      <section className="dsk-rank" key={activeRankList.key}>
                        <div className="dsk-rank-head">
                          <span className={`dsk-rank-glyph${activeRankList.glyphTone === 'green' ? ' dsk-rank-glyph--green' : activeRankList.glyphTone === 'ink' ? ' dsk-rank-glyph--ink' : ''}`} aria-hidden="true">
                            <Icon name={activeRankList.glyph} size={18} />
                          </span>
                          <div>
                            <div className="dsk-rank-title">{activeRankList.title}</div>
                            <div className="dsk-rank-sub">{activeRankList.sub}</div>
                          </div>
                          <span className="dsk-rank-link">共 {formatNumber(activeRankList.allCount)} 个</span>
                        </div>
                        {activeRankList.items.map((item, i) => (
                          <a
                            className="dr-row"
                            key={`${activeRankList.key}-${item.owner}-${item.name}`}
                            href="#/discover"
                            onClick={(e) => { e.preventDefault(); const target = item.repo; openRepo(target ?? { host: 'github', owner: item.owner, name: item.name }); }}
                          >
                            <span className="dr-rank">{String(i + 1).padStart(2, '0')}</span>
                            <span className="dr-main">
                              <span className="dr-name">{item.owner} / <span>{item.name}</span></span>
                              <span className="dr-meta"><span className="ico">{item.delta}</span><span className="dr-ver">{item.version}</span></span>
                            </span>
                          </a>
                        ))}
                        <div className="dsk-rank-foot">
                          <span>{activeRankList.footLeft} · 已加载 {activeRankList.items.length}</span>
                          <button
                            className="dsk-rank-more"
                            type="button"
                            disabled={rankLoading[activeRankList.key] || activeRankList.items.length >= activeRankList.allCount}
                            onClick={() => void store.loadMoreRank(activeRankList.key)}
                          >
                            {rankLoading[activeRankList.key]
                              ? <><span className="spinner" />加载中…</>
                              : activeRankList.items.length >= activeRankList.allCount
                                ? '已全部加载'
                                : '加载更多'}
                          </button>
                        </div>
                        {rankErrors[activeRankList.key] && (
                          <div className="dsk-rank-error">
                            <span>{rankErrors[activeRankList.key]}</span>
                            <button type="button" onClick={() => void store.loadMoreRank(activeRankList.key)}>重试</button>
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section className="dsk-detail" aria-label="仓库详情">
              {!repo && detail.error ? (
                <div className="dsk-detail-empty dsk-detail-error" role="alert">
                  <Icon name="alert-triangle" size={32} />
                  <strong>仓库加载失败</strong>
                  <span>{detail.error}</span>
                  <button
                    className="btn btn--primary btn--sm"
                    type="button"
                    onClick={() => store.openRepo(params.repoHost, params.owner, params.name, params.tab)}
                  >重试</button>
                </div>
              ) : !repo && (detail.loading || (params.owner && params.name)) ? (
                <div className="dsk-detail-loading">
                  <span className="spinner" />
                  {params.owner && params.name ? `正在加载 ${params.owner}/${params.name}…` : '正在加载仓库详情…'}
                </div>
              ) : !repo ? (
                <div className="dsk-detail-dispatch">
                  <ReleaseDispatchHero />
                  <span>{isOwner ? '从左侧作者仓库中选择仓库，查看版本与资产。' : '从左侧搜索并选择仓库，查看版本与资产。'}</span>
                </div>
              ) : (
                <>
                  <div className="dsk-detail-head">
                    <RepoIcon
                      owner={repo.owner}
                      name={repo.name}
                      homepage={repo.homepage}
                      icon={repo.icon}
                      avatarUrl={repo.avatarUrl}
                      fallback={<span>{repo.avatar}</span>}
                      className="dsk-avatar"
                    />
                    <div className="dsk-detail-title">
                      <h1>{repo.name}</h1>
                      <div className="full">
                        <button
                          className="repo-owner-link"
                          type="button"
                          title={`查看 ${repo.owner} 的公开仓库`}
                          onClick={() => store.openOwner(repo.host, repo.owner)}
                        >{repo.owner}</button>/{repo.name} · {repo.license || '未声明许可证'} · {repo.language || '—'}
                      </div>
                      <RepoDescription text={repo.desc} className="dsk-detail-desc" />
                      <div className="dsk-detail-stats">
                        <span><Icon name="star" size={13} /><strong>{repo.starsText}</strong> Star</span>
                        <span><Icon name="package" size={13} /><strong>{assets.length}</strong> 个资产</span>
                        <span><Icon name="clock" size={13} />{timeAgo(repo.updatedAt)}</span>
                      </div>
                    </div>
                    <div className="dsk-detail-actions">
                      <button
                        className={`btn btn--sm ${detail.starred ? 'btn--soft' : 'btn--ghost'}`}
                        type="button"
                        disabled={detail.starLoading}
                        aria-label={detail.starred ? '取消 Star 仓库' : 'Star 仓库'}
                        title={detail.starred ? '取消 Star' : '同步 Star 到仓库平台账号'}
                        onClick={() => void store.toggleStar()}
                      >
                        <Icon name="star" size={14} />{detail.starLoading ? '同步中…' : detail.starred ? '已 Star' : 'Star'}
                      </button>
                      <button
                        className="icon-btn"
                        type="button"
                        aria-label={favorites.some((f) => f.host === repo.host && f.owner === repo.owner && f.name === repo.name) ? '取消收藏仓库' : '收藏仓库'}
                        onClick={() => store.toggleFavorite(repo)}
                      ><Icon name="star" size={18} /></button>
                      <button className="icon-btn" type="button" aria-label="查看仓库代码" onClick={() => store.setDetailTab('code')}>
                        <Icon name="code" size={18} />
                      </button>
                      <button
                        className="btn btn--primary"
                        type="button"
                        disabled={!release || assets.length === 0}
                        onClick={() => { store.downloadSelected(); store.navigate('/downloads'); }}
                      >
                        <Icon name="download" size={16} />下载 {latestTag}
                      </button>
                    </div>
                  </div>

                  <nav className="dsk-tabs-line" aria-label="仓库视图">
                    <a className={params.tab === 'releases' ? 'is-on' : ''} href={`#/home?repo=${repo.host}/${repo.owner}/${repo.name}`} onClick={(e) => { e.preventDefault(); store.setDetailTab('releases'); }}>
                      <Icon name="package" size={15} />版本与资产 <span className="tab-count">{releases.length}</span>
                    </a>
                    <a className={params.tab === 'code' ? 'is-on' : ''} href={`#/home?repo=${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}&tab=code`} onClick={(e) => { e.preventDefault(); store.setDetailTab('code'); }}>
                      <Icon name="code" size={15} />仓库代码
                    </a>
                  <button
                    type="button"
                    className={store.isSubscribed(repo.host, repo.owner, repo.name) ? 'is-on' : ''}
                    onClick={() => {
                      const latest = releases[0];
                      const target = resolveDownloadPlatform(settings.defaultPlatform, getBridge().platform);
                      const asset =
                        (latest && target ? pickAssetForPlatform(latest, target) : null)
                        ?? latest?.assets.find((a) => a.kind === 'main')
                        ?? latest?.assets[0];
                      store.toggleSubscription(repo, latest?.tag ?? repo.latestVersion, {
                        platform: asset?.platformLabel,
                        assetName: asset?.name,
                        assetSize: asset?.size,
                      });
                    }}
                  >
                    <Icon name="bell" size={15} />{store.isSubscribed(repo.host, repo.owner, repo.name) ? '已订阅' : '订阅'}
                  </button>
                  </nav>

                  <div className="dsk-detail-scroll">
                    {params.tab === 'code' ? (
                      <CodeBrowser compact />
                    ) : detail.error ? (
                      <section className="dsk-box"><div className="dsk-empty">{detail.error}</div></section>
                    ) : !release ? (
                      <section className="dsk-box"><div className="dsk-empty">该仓库没有可用 Release 版本。</div></section>
                    ) : (
                      <>
                        <section className="dsk-box">
                          <div className="dsk-box-head">
                          <div className="dsk-box-title"><Icon name="package" size={15} />{releases[0] && release.tag !== releases[0].tag ? '已选版本' : '最新版本'}</div>
                            <span className="dsk-box-sub">RELEASE · {assets.length} 个资产</span>
                          </div>
                          <div className="dsk-release-meta">
                            <span className="dsk-tag"><Icon name="circle-check" size={12} />{release.prerelease ? 'PRE-RELEASE' : 'LATEST'}</span>
                            <span className="dsk-release-name">{release.tag}{release.name && release.name !== release.tag ? ` · ${release.name}` : ''}</span>
                            <span className="dsk-release-date">{timeAgo(release.publishedAt)} · {repo.owner}/{repo.name}</span>
                          </div>
                          {detail.prereleaseFallback && (
                            <div className="dsk-note-line" style={{ padding: '0 16px 8px' }}>该仓库仅有预发布版本，已自动展示 pre-release 版本。</div>
                          )}
                          <ReleaseNotes body={release.body} baseUrl={release.htmlUrl} />
                          <div className="dsk-filter">
                            <span className="dsk-filter-label">筛选</span>
                            <button type="button" className={`chip${kindFilter === 'all' && detail.assetPlatformFilter === 'all' ? ' is-on' : ''}`} onClick={() => { setKindFilter('all'); store.setAssetPlatformFilter('all'); }}>全部 {assets.length}</button>
                            {ASSET_CHIPS.filter((c) => (assetCounts.get(c.value) ?? 0) > 0).map((c) => (
                              <button
                                key={c.value}
                                type="button"
                                className={`chip${kindFilter === 'all' && detail.assetPlatformFilter === c.value ? ' is-on' : ''}`}
                                onClick={() => { setKindFilter('all'); store.setAssetPlatformFilter(detail.assetPlatformFilter === c.value ? 'all' : c.value); }}
                              >{c.label} {assetCounts.get(c.value) ?? 0}</button>
                            ))}
                            {checksumCount > 0 && (
                              <button type="button" className={`chip${kindFilter === 'checksum' ? ' is-on' : ''}`} onClick={() => setKindFilter(kindFilter === 'checksum' ? 'all' : 'checksum')}>校验文件 {checksumCount}</button>
                            )}
                          </div>
                          <div className="asset-list">
                            {visibleAssets.map((a) => {
                              const checked = selectedIds.has(a.id);
                              return (
                                <label className={`asset-row${checked ? ' is-selected' : ''}`} key={a.id}>
                                  <span className="asset-check">
                                    <input type="checkbox" checked={checked} onChange={() => store.toggleAsset(a.id)} aria-label={`选择 ${a.name}`} />
                                    <span className="check-box" aria-hidden="true" />
                                  </span>
                                  <span className="asset-icon" aria-hidden="true"><Icon name={assetIcon(a)} size={16} /></span>
                                  <span className="asset-main">
                                    <span className="asset-name" title={a.name}>{a.name}</span>
                                    <span className="asset-sub">
                                      <span className="asset-kind">{a.platformLabel || a.kind}</span>
                                      {a.digest ? (
                                        <span className="asset-digest"><Icon name="shield-check" size={12} />SHA-256</span>
                                      ) : (
                                        <span className="asset-digest asset-digest--none"><Icon name="alert-triangle" size={12} />无校验源</span>
                                      )}
                                    </span>
                                  </span>
                                  <span className="asset-size">{formatBytes(a.size)}</span>
                                </label>
                              );
                            })}
                            {visibleAssets.length === 0 && <div className="dsk-empty">当前筛选下没有资产。</div>}
                          </div>
                          <div className="release-foot dsk-release-foot">
                            <span>SHA-256 摘要可用 {assets.filter((a) => a.digest).length} / {assets.length}</span>
                            <span>预发布 0 个 · 已选 {selectedInRelease.length} 项</span>
                          </div>
                        </section>

                        <section className="dsk-box">
                          <div className="dsk-box-head" style={{ paddingBottom: 11 }}>
                            <div className="dsk-box-title"><Icon name="clock" size={15} />历史版本</div>
                            <a href="#/home" style={{ fontSize: 11, color: 'var(--color-primary)', fontWeight: 600 }} onClick={(e) => { e.preventDefault(); store.setDetailTab('releases'); }}>查看全部 {releases.length} 个</a>
                          </div>
                          {releases.filter((r2) => r2.tag !== release.tag).slice(0, 2).map((r2) => (
                            <div className="asset-row" key={r2.id} style={{ borderTop: '1px solid var(--color-line-subtle)', borderBottom: 0 }}>
                              <span className="asset-icon" aria-hidden="true"><Icon name="package" size={16} /></span>
                              <span className="asset-main">
                                <span className="asset-name" style={{ fontFamily: 'var(--font-sans)', fontSize: 12 }}>{r2.tag}</span>
                                <span className="asset-sub"><span className="asset-kind">{r2.assets.length} 个资产</span>{timeAgo(r2.publishedAt)} · 预发布 {r2.prerelease ? 1 : 0}</span>
                              </span>
                              <button className="btn btn--sm" type="button" onClick={() => {
                                const isSelected = detail.selectedTag === r2.tag;
                                store.setSelectedTag(isSelected ? releases[0]?.tag ?? r2.tag : r2.tag);
                                store.setAssetPlatformFilter('all');
                                requestAnimationFrame(() => {
                                  document.querySelector('.dsk-detail-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
                                });
                              }}>
                                {detail.selectedTag === r2.tag ? '看最新' : '展开'}
                              </button>
                            </div>
                          ))}
                        </section>

                        <div className="dsk-info-strip">
                          <div><span>仓库</span><strong>{repo.owner}/{repo.name}</strong></div>
                          <div><span>许可证</span><strong>{repo.license || '未声明'}</strong></div>
                          <div><span>目标平台</span><strong>{platformOf(repo)}</strong></div>
                        </div>

                        <div className="dsk-note">
                          <Icon name="shield-check" size={16} />
                          <div>
                            <strong>校验策略</strong>
                            <p>优先使用 Release 资产的 digest 摘要，其次读取同版本的 .sha256 文件；找不到可信摘要时标记为「无校验源」，不主动拦截下载。</p>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <footer className="dsk-footbar">
                    <div className="sum">
                      <strong>已选 {selectedInRelease.length} 项 · {formatBytes(selectedTotal)}</strong>
                      <span>
                        {selectedLabels.length > 0 ? selectedLabels.join(' / ') : '尚未选择资产'} · 自动校验 SHA-256
                      </span>
                    </div>
                    <div className="acts">
                      <button className="btn btn--ghost" type="button" onClick={() => store.setDetailTab('code')}>查看仓库代码</button>
                      <button
                        className="btn btn--primary"
                        type="button"
                        disabled={selectedInRelease.length === 0}
                        onClick={() => { store.downloadSelected(); store.navigate('/downloads'); }}
                      >
                        <Icon name="download" size={16} />开始下载 {selectedInRelease.length} 项
                      </button>
                    </div>
                  </footer>
                </>
              )}
            </section>
          </div>
        </main>
      </div>

      <DskStatusbar
        left={`就绪 · ${hostLabel} · ${rateLabel} · 线路 ${mirrorStatus}`}
        right="SHA-256 校验已开启"
      />
    </div>
  );
}
