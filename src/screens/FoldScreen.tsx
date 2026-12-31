import { useEffect, useMemo, useState } from 'react';
import { store, useAppState } from '../state/store';
import type { AccountPlatform, Asset } from '../lib/types';
import { formatBytes, timeAgo } from '../lib/format';
import { AppLogo, Icon } from '../ui/Icon';
import { RepoRow } from '../ui/Shell';
import { ReleaseDispatchHero } from '../ui/ReleaseDispatch';

function assetGlyph(asset: Asset): string {
  if (asset.kind === 'checksum') return 'shield';
  if (asset.kind === 'source') return 'code';
  if (asset.platform === 'windows' || asset.platform === 'macos' || asset.platform === 'linux') return 'device-desktop';
  if (asset.platform === 'android' || asset.platform === 'ios') return 'device-mobile';
  return 'file';
}

function countByPlatform(list: { platforms: AccountPlatform[] }[], p: AccountPlatform): number {
  if (p === 'all') return list.length;
  return list.filter((r) => r.platforms.includes(p)).length;
}

export default function FoldScreen() {
  const state = useAppState();
  const { host, query, results, detail, settings, tasks, route } = state;
  const [input, setInput] = useState(query);
  const [filter, setFilter] = useState<AccountPlatform>('all');

  useEffect(() => {
    setInput(query);
  }, [query]);

  useEffect(() => {
    if (!state.searchDone && store.getState().results.length === 0) {
      void store.search();
    }
    if (!store.getState().detail.repo && state.params.owner && state.params.name) {
      store.openRepo(state.params.repoHost, state.params.owner, state.params.name, 'releases');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = useMemo(() => {
    const base = results;
    if (filter === 'all') return base;
    return base.filter((r) => r.platforms.includes(filter));
  }, [results, host, query, filter]);

  const repo = detail.repo;
  const release = store.selectedRelease();
  const assets = release?.assets ?? [];
  const selectedAssets = assets.filter((a) => detail.selectedAssets.includes(a.id));
  const selectedBytes = selectedAssets.reduce((n, a) => n + a.size, 0);
  const selectedPlatforms = Array.from(new Set(selectedAssets.map((a) => a.platformLabel || a.platform))).join(' / ');
  const latestTag = detail.releases[0]?.tag ?? repo?.latestVersion ?? '';
  const activeTasks = tasks.filter((t) => ['queued', 'running', 'verify-pending', 'verifying'].includes(t.status)).length;
  const sub = (p: AccountPlatform) => ({ all: '全部', windows: 'Windows', macos: 'macOS', linux: 'Linux', android: 'Android' }[p] ?? p);

  const submit = () => {
    store.setQuery(input);
    void store.search(input);
  };

  const open = (idx: number) => {
    const r = list[idx];
    if (!r) return;
    store.openRepo(r.host, r.owner, r.name, 'releases');
  };

  return (
    <div className="fold-shell">
      <header className="fold-header">
        <a className="brand" href="#/home" onClick={(e) => { e.preventDefault(); store.navigate('/home'); }}>
          <span className="brand-mark" aria-hidden="true"><AppLogo size={36} /></span>
          <span className="brand-text">
            <span className="brand-name">GH Release</span>
            <span className="brand-sub">GHRD · 下载器 · 折叠屏双栏</span>
          </span>
        </a>
        <form className="inline-field" style={{ flex: 1, maxWidth: 340 }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input className="input" type="search" placeholder="搜索 owner/repo 或链接" aria-label="搜索仓库" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn btn--sm btn--primary" type="submit">搜索</button>
        </form>
        <nav className="fold-tabs" aria-label="主导航">
          <a className={route === 'home' || route === 'detail' ? 'is-on' : ''} href="#/home" onClick={(e) => { e.preventDefault(); store.navigate('/home'); }}><Icon name="search" size={24} />搜索台</a>
          <a className={route === 'discover' ? 'is-on' : ''} href="#/discover" onClick={(e) => { e.preventDefault(); store.navigate('/discover'); }}><Icon name="star" size={24} />我的仓库</a>
          <a href="#/downloads" onClick={(e) => { e.preventDefault(); store.navigate('/downloads'); }}><Icon name="download" size={24} />下载{activeTasks > 0 ? <span className="nav-badge">{activeTasks}</span> : null}</a>
          <a href="#/settings" onClick={(e) => { e.preventDefault(); store.navigate('/settings'); }}><Icon name="settings" size={24} />设置</a>
        </nav>
      </header>

      <div className="fold-body">
        <section className="fold-list" aria-label="仓库列表">
          <div className="fold-list-head">
            <div className="fold-list-title">
              <h1>{state.offlineDemo ? '搜索结果 · 离线演示' : '搜索结果'}</h1>
              <span className="section-meta">{host === 'github' ? 'GitHub' : 'Gitee'} · {list.length} 条{state.searchLoading ? ' · 搜索中…' : ''}</span>
            </div>
            <div className="inline-field">
              <div className="chips chips--scroll" style={{ flex: 1 }} aria-label="平台筛选">
                {(['all', 'windows', 'android', 'linux'] as AccountPlatform[]).map((p) => (
                  <button key={p} className={`chip chip--sm ${filter === p ? 'is-on' : ''}`} type="button" onClick={() => setFilter(p)}>{sub(p)} {countByPlatform(list, p)}</button>
                ))}
              </div>
            </div>
          </div>

          <div className="fold-list-scroll">
            {list.length === 0 && (
              <div className="section-meta" style={{ padding: '18px 4px' }}>{state.searchError ? state.searchError : '没有匹配的仓库。换个关键词试试。'}</div>
            )}
            {list.map((r, i) => (
              <RepoRow key={`${r.host}:${r.owner}/${r.name}`} repo={r} rank={String(i + 1)} showDesc onClick={() => open(i)} />
            ))}
          </div>
        </section>

        <section className="fold-detail" aria-label="仓库详情">
          {!detail.loading && !detail.error && !repo && (
            <div className="dsk-detail-dispatch fold-detail-dispatch">
              <ReleaseDispatchHero />
              <span>从左侧选择仓库，查看版本与资产。</span>
            </div>
          )}
          {detail.loading && !repo && <div className="section-meta" style={{ padding: 28 }}>正在加载仓库详情…</div>}
          {detail.error && !repo && (
            <div className="section-meta" style={{ padding: 28 }}>
              {detail.error}
              <div style={{ marginTop: 12 }}>
                <button className="btn btn--sm btn--primary" type="button" onClick={() => store.openRepo(state.params.repoHost, state.params.owner, state.params.name, 'releases')}>重试</button>
              </div>
            </div>
          )}
          {repo && (
            <>
              <div className="fold-detail-head">
                <span className="hero-avatar" aria-hidden="true">{(repo.name.slice(0, 2)).toUpperCase()}</span>
                <div>
                  <h1>{repo.name}</h1>
                  <div className="hero-fullname">
                    <button
                      className="repo-owner-link"
                      type="button"
                      title={`查看 ${repo.owner} 的公开仓库`}
                      onClick={() => store.openOwner(repo.host, repo.owner)}
                    >{repo.owner}</button>/{repo.name} · {repo.license || '未声明许可'} · {repo.language || '多语言'}
                  </div>
                </div>
                <div className="fold-detail-actions">
                  <button
                    className={`btn btn--sm ${detail.starred ? 'btn--soft' : 'btn--ghost'}`}
                    type="button"
                    disabled={detail.starLoading}
                    aria-label={detail.starred ? '取消 Star 仓库' : 'Star 仓库'}
                    title={detail.starred ? '取消 Star' : 'Star 仓库'}
                    onClick={() => void store.toggleStar()}
                  >
                    <Icon name="star" size={15} />{detail.starLoading ? '同步中…' : detail.starred ? '已 Star' : 'Star'}
                  </button>
                  <button className="icon-btn" type="button" aria-label="查看仓库代码" onClick={() => { store.setDetailTab('code'); store.navigate(`/repo/${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}?tab=code`); }}><Icon name="code" size={24} /></button>
                  <button className="icon-btn" type="button" aria-label={store.isFavorite(repo.host, repo.owner, repo.name) ? '取消收藏' : '添加到收藏'} onClick={() => store.toggleFavorite(repo)}><Icon name="star" size={24} /></button>
                </div>
              </div>

              <div className="fold-detail-scroll">
                {release ? (
                  <section className="fold-assets" aria-label="最新版资产">
                    <div className="fold-assets-head">
                      <span className="release-tag">LATEST</span>
                      <div className="release-name">{release.tag}</div>
                      <span className="section-meta" style={{ marginLeft: 'auto' }}>{timeAgo(release.publishedAt)}发布 · {assets.length} 个资产</span>
                    </div>
                    <div className="asset-list">
                      {assets.map((asset) => {
                        const checked = detail.selectedAssets.includes(asset.id);
                        return (
                          <label className={`asset-row ${checked ? 'is-selected' : ''}`} key={asset.id}>
                            <span className="asset-check">
                              <input type="checkbox" checked={checked} aria-label={`选择 ${asset.name}`} onChange={() => store.toggleAsset(asset.id)} />
                              <span className="check-box" aria-hidden="true" />
                            </span>
                            <span className="asset-icon" aria-hidden="true"><Icon name={assetGlyph(asset)} size={24} /></span>
                            <span className="asset-main">
                              <span className="asset-name" title={asset.name}>{asset.name}</span>
                              <span className="asset-sub">
                                <span className="asset-kind">{asset.platformLabel || asset.platform}</span>
                                {asset.digest ? (
                                  <span className="asset-digest"><Icon name="shield-check" size={24} />SHA-256</span>
                                ) : asset.kind === 'checksum' ? (
                                  <span className="asset-digest">SHA-256 摘要</span>
                                ) : (
                                  <span className="asset-digest asset-digest--none"><Icon name="alert-triangle" size={24} />无校验源</span>
                                )}
                              </span>
                            </span>
                            <span className="asset-size">{formatBytes(asset.size)}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="release-foot">
                      <span>{repo.owner}/{repo.name} · Release {release.tag}</span>
                      <span>LATEST</span>
                    </div>
                  </section>
                ) : (
                  <section className="fold-assets" aria-label="最新版资产">
                    <div className="fold-assets-head"><div className="release-name">暂无 Release</div></div>
                    <div className="section-meta" style={{ padding: '8px 4px 14px' }}>{detail.loading ? '正在读取版本与资产…' : '该仓库没有可下载的 Release 资产。'}</div>
                  </section>
                )}

                <div className="platform-note">
                  <Icon name="shield-check" size={24} />
                  <div>
                    <strong>校验与安装</strong>
                    <p>{settings.autoVerify ? '下载完成后自动校验 SHA-256；优先使用资产 digest，其次读取同版本 .sha256 或 checksum 资产。缺少可信摘要时标记为「无校验源」并可照常下载使用。' : '自动校验已关闭，下载完成后不会计算文件摘要，可在设置中重新开启。'}</p>
                  </div>
                </div>

                <section className="card settings-group" aria-label="仓库信息">
                  <div className="card-head">
                    <div className="card-title"><Icon name="package" size={24} />仓库信息</div>
                    <span className="section-meta">{repo.host === 'github' ? 'GitHub' : 'Gitee'}</span>
                  </div>
                  <div className="info-grid" style={{ margin: '0 14px 14px' }}>
                    <div className="info-cell"><span>仓库</span><strong>{repo.owner}/{repo.name}</strong></div>
                    <div className="info-cell"><span>许可证</span><strong>{repo.license || '未声明'}</strong></div>
                    <div className="info-cell"><span>语言</span><strong>{repo.language || '—'}</strong></div>
                    <div className="info-cell"><span>Star</span><strong>{repo.starsText}</strong></div>
                    <div className="info-cell"><span>最新版</span><strong>{latestTag || '—'}</strong></div>
                    <div className="info-cell"><span>预发布</span><strong>{detail.releases.filter((r) => r.prerelease).length} 个</strong></div>
                  </div>
                </section>
              </div>

              <footer className="fold-detail-bar">
                <div className="sum">
                  <strong>已选 {selectedAssets.length} 项{selectedAssets.length > 0 ? ` · ${formatBytes(selectedBytes)}` : ''}</strong>
                  <span>{selectedAssets.length > 0 ? `${selectedPlatforms} · 自动校验 SHA-256` : '勾选资产后开始下载'}</span>
                </div>
                <div className="bar-actions">
                  <button className="btn btn--ghost" type="button" onClick={() => { store.setDetailTab('releases'); store.navigate(`/repo/${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}?tab=releases`); }}>全部版本</button>
                  <button className="btn btn--primary" type="button" disabled={selectedAssets.length === 0} onClick={() => { const n = store.downloadSelected(); if (n > 0) store.navigate('/downloads'); }}><Icon name="download" size={24} />开始下载</button>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
