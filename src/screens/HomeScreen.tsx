import type { FormEvent } from 'react';
import { store, useAppState } from '../state/store';
import type { Host, Scope } from '../lib/types';
import { AppNav, AppStatusBar, AppTopBar, EmptyHint, RepoRow } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { ReleaseDispatch } from '../ui/ReleaseDispatch';
import { formatNumber } from '../lib/format';

const SCOPE_LABELS: { scope: Scope; label: string }[] = [
  { scope: 'all', label: '全部' },
  { scope: 'repo', label: '仓库名' },
  { scope: 'user', label: '用户' },
  { scope: 'content', label: '内容' },
];
const GITEE_SCOPE_LABELS = SCOPE_LABELS.filter((item) => item.scope === 'all' || item.scope === 'user');

export default function HomeScreen() {
  const { query, scope, host, results, total, elapsedMs, searchLoading, searchError, searchDone, activeQuery, recent, favorites, rate, settings } = useAppState();
  const scopeLabels = host === 'gitee' ? GITEE_SCOPE_LABELS : SCOPE_LABELS;
  const giteeNeedsToken = host === 'gitee' && !settings.giteeToken.trim() && scope !== 'user';
  const rateText = rate && rate.remaining !== null && rate.limit !== null
    ? `API 剩余 ${formatNumber(rate.remaining)} / ${formatNumber(rate.limit)}`
    : host === 'gitee'
      ? 'Gitee 未提供配额'
      : 'API 配额未知';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void store.search(query);
  };

  const switchHost = (h: Host) => {
    if (h === host) return;
    store.setHost(h);
    const next = store.getState();
    if (!next.searchDone && next.query.trim()) void store.search(next.query);
  };

  return (
    <div className="screen">
      <AppStatusBar />
      <AppTopBar
        title="GH Release"
        eyebrow="GHRD · 下载器"
        right={
          <>
            <button className="icon-btn" type="button" aria-label="发现" onClick={() => store.navigate('/discover')}>
              <Icon name="book" size={24} />
            </button>
            <button className="icon-btn" type="button" aria-label="下载通知" onClick={() => store.navigate('/downloads')}>
              <Icon name="bell" size={24} />
              <span className="dot" />
            </button>
          </>
        }
      />

      <main className="content">
        <ReleaseDispatch />
        <section className="lookup" aria-label="仓库搜索">
          <div className="lookup-top">
            <span className="eyebrow">搜索台 · Repo lookup</span>
            <div className="seg seg--dark" role="group" aria-label="搜索主机">
              <button type="button" className={host === 'github' ? 'is-on' : ''} onClick={() => switchHost('github')}>GitHub</button>
              <button type="button" className={host === 'gitee' ? 'is-on' : ''} onClick={() => switchHost('gitee')}>Gitee</button>
            </div>
          </div>
          <form className="lookup-field" onSubmit={submit}>
            <Icon name="search" size={24} />
            <input
              type="search"
              value={query}
              onChange={(e) => store.setQuery(e.target.value)}
              aria-label="仓库名、链接或关键词"
              placeholder={host === 'gitee' ? 'Gitee 仓库名 / 用户名 / 粘贴 Gitee 链接' : '仓库名 / owner/repo / 粘贴 GitHub 链接'}
            />
            <button className="lookup-go" type="submit" disabled={searchLoading}>{searchLoading ? '搜索中' : '搜索'}</button>
          </form>
          <div className="lookup-scopes" role="group" aria-label="搜索维度">
            {scopeLabels.map((s) => (
              <button
                key={s.scope}
                type="button"
                className={`scope ${scope === s.scope ? 'is-on' : ''}`}
                onClick={() => {
                  store.setScope(s.scope);
                  if (searchDone) void store.search(undefined, { scope: s.scope, forceKeyword: true });
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
          {host === 'gitee' && (
            <p className="form-hint" style={{ marginTop: 6 }}>Gitee 仅支持关键词与用户维度；不提供按仓库名或 README 内容的限定搜索。</p>
          )}
          <div className="lookup-foot">
            <span className="rate"><i />{rateText}</span>
            <span>{elapsedMs} ms · GH-Proxy</span>
          </div>
        </section>

        {recent.length > 0 && (
          <div className="history" aria-label="最近搜索">
            <span className="history-label">最近</span>
            <div className="history-track">
              {recent.map((r, i) => (
                <button
                  key={`${r.host}-${r.query}`}
                  type="button"
                  className="history-chip"
                  title={r.query}
                  onClick={() => {
                    if (r.host !== host) store.setHost(r.host);
                    store.setQuery(r.query);
                    void store.search(r.query);
                  }}
                >
                  {i === 0 ? <Icon name="clock" size={24} /> : null}
                  <span className="history-chip-text">{r.query}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="results-block">
          <div className="section-head">
            <div>
              <div className="section-title">搜索结果</div>
              {searchDone && (
                <div className="section-meta">
                  {host === 'gitee' ? 'Gitee' : 'GitHub'} · {results.length} 条 · {elapsedMs} ms
                </div>
              )}
            </div>
            <button className="fav-btn" type="button" onClick={() => store.navigate('/favorites')}>
              <Icon name="star" size={24} />收藏 <span className="count">{favorites.length}</span>
            </button>
          </div>
          {searchDone && results.length > 0 && (
            <>
              <article className="card list">
                {results.map((repo) => (
                  <RepoRow key={repo.id} repo={repo} />
                ))}
              </article>
              <div className="section-head" style={{ marginTop: 10 }}>
                <span className="section-meta">共 {total} 个匹配 · 已加载 {results.length} 条</span>
                {results.length < total && (
                  <button className="section-meta" type="button" style={{ color: 'var(--color-primary)', fontWeight: 600, background: 'none', border: 0, cursor: 'pointer' }} onClick={() => void store.loadMore()}>
                    {searchLoading ? '加载中…' : '加载更多'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {searchLoading && results.length === 0 && (
          <div className="loading-state" role="status" aria-live="polite">
            <div className="loading-state-head"><span className="spinner" />正在检索 {host === 'gitee' ? 'Gitee' : 'GitHub'}…</div>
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

        {!searchDone && !searchLoading && results.length === 0 && !searchError && (
          giteeNeedsToken ? (
            <EmptyHint
              icon="key"
              title="需要配置 Gitee 令牌"
              text="Gitee 全部仓库搜索需要个人访问令牌；切换到「用户」维度可匿名查看某个用户的公开仓库。"
              action={<button className="btn btn--primary" type="button" onClick={() => store.openSettingsSection('account')}>配置 Gitee 令牌</button>}
            />
          ) : (
            <EmptyHint
              icon="search"
              title="搜索需要的 Release"
              text="输入仓库名、owner/repo 或粘贴仓库链接，直接找到安装包并校验 SHA-256。"
            />
          )
        )}

        {searchError && (
          <div className="empty-state" role="alert">
            <div className="empty-illustration" aria-hidden="true">
              <span className="empty-orbit empty-orbit--one" />
              <span className="empty-orbit empty-orbit--two" />
              <span className="empty-art"><Icon name="alert-triangle" size={24} /></span>
              <span className="empty-spark empty-spark--a" />
              <span className="empty-spark empty-spark--b" />
              <span className="empty-spark empty-spark--c" />
            </div>
            <strong>搜索未完成</strong>
            <p>{searchError}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn--primary" type="button" onClick={() => void store.search(activeQuery)}>重试</button>
              {host === 'gitee' && (
                <button className="btn btn--ghost" type="button" onClick={() => store.openSettingsSection('account')}>配置 Gitee 令牌</button>
              )}
              {host === 'gitee' && (
                <button className="btn btn--ghost" type="button" onClick={() => store.openGiteeSearch(activeQuery)}>在 Gitee 网页搜索</button>
              )}
            </div>
          </div>
        )}

        {searchDone && results.length === 0 && !searchError && (
          <EmptyHint
            title={host === 'gitee' ? 'Gitee 搜索没有返回结果' : '没有找到匹配的仓库'}
            text={host === 'gitee'
              ? '换个关键词试试；若令牌已含 projects 权限仍为空，可能是 Gitee 搜索接口当前返回空，可到 Gitee 网页搜索确认。'
              : '换个关键词试试，或直接粘贴 owner/repo 与完整仓库链接。'}
            action={host === 'gitee' ? (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn--primary" type="button" onClick={() => store.openGiteeSearch(activeQuery)}>在 Gitee 网页搜索</button>
                <button className="btn btn--ghost" type="button" onClick={() => { store.setQuery(''); store.setScope('all'); store.navigate('/home'); }}>清空搜索</button>
              </div>
            ) : (
              <button className="btn btn--primary" type="button" onClick={() => { store.setQuery(''); store.setScope('all'); store.navigate('/home'); }}>清空搜索</button>
            )}
          />
        )}
      </main>

      <AppNav />
    </div>
  );
}
