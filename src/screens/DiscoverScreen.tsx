import { useEffect } from 'react';
import { store, useAppState } from '../state/store';
import type { Host, Repo } from '../lib/types';
import { AppNav, AppStatusBar, AppTopBar, EmptyHint, RepoRow } from '../ui/Shell';
import { Icon } from '../ui/Icon';

function rankRepo(repo: Repo | undefined, owner: string, name: string, delta: string, version: string, glyph: string): Repo {
  if (repo) return repo;
  return {
    id: `rank:${owner}/${name}`,
    host: 'github',
    owner,
    name,
    fullName: `${owner}/${name}`,
    desc: '',
    stars: 0,
    starsText: delta,
    language: '',
    license: '',
    defaultBranch: 'main',
    updatedAt: new Date().toISOString(),
    topics: [],
    htmlUrl: `https://github.com/${owner}/${name}`,
    latestVersion: version,
    platforms: [],
    platformText: '',
    icon: glyph === 'device-mobile' ? 'device-mobile' : glyph === 'star' ? 'star' : 'package',
    avatar: `${owner.slice(0, 1)}${name.slice(0, 1)}`.toUpperCase(),
  };
}

export default function DiscoverScreen() {
  const { host, rankLists, activeRankKey, rankLoading, rankErrors, discoverLoading, discoverError } = useAppState();
  useEffect(() => {
    void store.loadDiscover();
  }, [host]);
  const switchHost = (next: Host) => {
    if (next !== host) store.setHost(next);
  };
  const activeList = rankLists.find((list) => list.key === activeRankKey) ?? rankLists[0] ?? null;
  const loadingMore = activeList ? Boolean(rankLoading[activeList.key]) : false;
  const loadMoreError = activeList ? rankErrors[activeList.key] : '';
  return (
    <div className="screen">
      <AppStatusBar />
      <AppTopBar
        title="发现"
        eyebrow="DISCOVER · 4 LISTS"
        right={
          <>
            <button className="icon-btn" type="button" aria-label="回到搜索台" onClick={() => store.navigate('/home')}><Icon name="search" size={24} /></button>
            <button className="icon-btn" type="button" aria-label="换一批榜单" onClick={() => void store.loadDiscover(true)}><Icon name="refresh" size={24} /></button>
          </>
        }
      />
      <main className="content">
        <section className="discover-lead">
          <div>
            <span className="eyebrow">{host === 'github' ? 'GITHUB' : 'GITEE'} · DISCOVER</span>
            <h1>发现榜单</h1>
            <p>{host === 'gitee' ? '按主题从 Gitee 公开仓库实时整理，可继续加载更多。点开直达仓库，挑版本下资产。' : '四组榜单，按下载热度与更新频率选取。点开直达仓库，挑版本下资产。'}</p>
            <div className="seg seg--dark discover-host-switch" role="group" aria-label="发现来源">
              <button type="button" className={host === 'github' ? 'is-on' : ''} onClick={() => switchHost('github')}>GitHub</button>
              <button type="button" className={host === 'gitee' ? 'is-on' : ''} onClick={() => switchHost('gitee')}>Gitee</button>
            </div>
          </div>
          <span className="lead-mark" aria-hidden="true"><Icon name="compass" size={24} /></span>
        </section>

        {rankLists.length > 0 && (
          <div className="chips chips--scroll discover-tabs" role="tablist" aria-label="榜单分类">
            {rankLists.map((list) => (
              <button
                key={list.key}
                type="button"
                role="tab"
                aria-selected={activeList?.key === list.key}
                className={`chip${activeList?.key === list.key ? ' is-on' : ''}`}
                onClick={() => store.setActiveRankKey(list.key)}
              >
                {list.title}
              </button>
            ))}
          </div>
        )}

        {discoverLoading && rankLists.length === 0 && (
          <div className="loading-state" role="status" aria-live="polite">
            <div className="loading-state-head"><span className="spinner" />正在加载开源榜单…</div>
            <div className="loading-list" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div className="skeleton-card" key={i}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="skeleton-line" style={{ width: 40, height: 40, borderRadius: 12 }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span className="skeleton-line skeleton-line--title" />
                      <span className="skeleton-line skeleton-line--short" />
                      <span className="skeleton-line skeleton-line--meta" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {discoverError && rankLists.length === 0 && (
          <EmptyHint
            icon="alert-triangle"
            title="榜单暂时加载失败"
            text={discoverError}
            action={<button className="btn btn--primary" type="button" onClick={() => void store.loadDiscover(true)}>重新加载</button>}
          />
        )}

        {!discoverLoading && !discoverError && rankLists.length === 0 && (
          <EmptyHint icon="compass" title="还没有榜单" text={`点击右上角刷新，从 ${host === 'github' ? 'GitHub' : 'Gitee'} 获取开源项目。`} />
        )}

        {activeList && (
          <section className="card rank-card" key={activeList.key} aria-label={activeList.title}>
            <div className="rank-card-head">
              <span className={`rank-glyph ${activeList.glyphTone === 'green' ? 'rank-glyph--green' : activeList.glyphTone === 'ink' ? 'rank-glyph--ink' : ''}`} aria-hidden="true">
                <Icon name={activeList.glyph} size={24} />
              </span>
              <div>
                <div className="rank-title">{activeList.title}</div>
                <div className="rank-sub">{activeList.sub}</div>
              </div>
              <span className="rank-total">共 {activeList.allCount}</span>
            </div>
            <div className="list">
              {activeList.items.map((item, i) => (
                <RepoRow
                  key={`${activeList.key}-${item.owner}-${item.name}`}
                  repo={rankRepo(item.repo, item.owner, item.name, item.delta, item.version, activeList.glyph)}
                  rank={String(i + 1).padStart(2, '0')}
                />
              ))}
            </div>
            {loadMoreError && (
              <div className="rank-error" role="alert">
                <span>{loadMoreError}</span>
                <button className="text-btn" type="button" onClick={() => void store.loadMoreRank(activeList.key)}>重试</button>
              </div>
            )}
            <div className="rank-foot">
              <span>{activeList.footLeft}</span>
              <button
                className="text-btn rank-more"
                type="button"
                disabled={loadingMore || activeList.items.length >= activeList.allCount}
                onClick={() => void store.loadMoreRank(activeList.key)}
              >
                {loadingMore
                  ? <><span className="spinner" />加载中…</>
                  : activeList.items.length >= activeList.allCount
                    ? '已全部加载'
                    : '查看更多'}
              </button>
            </div>
          </section>
        )}
      </main>
      <AppNav />
    </div>
  );
}
