import { store, useAppState } from '../state/store';
import { AppStatusBar, EmptyHint, RepoRow } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { formatNumber } from '../lib/format';

export default function OwnerScreen() {
  const { params, ownerRepos } = useAppState();
  const host = params.repoHost;
  const owner = params.owner;
  const hostLabel = host === 'gitee' ? 'Gitee' : 'GitHub';
  const profileUrl = `https://${host === 'gitee' ? 'gitee.com' : 'github.com'}/${encodeURIComponent(owner)}`;
  const loadedLabel = ownerRepos.total !== null
    ? `共 ${formatNumber(ownerRepos.total)} 个公开仓库`
    : `已加载 ${formatNumber(ownerRepos.items.length)} 个公开仓库`;
  const hasItems = ownerRepos.items.length > 0;

  return (
    <div className="screen owner-screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button className="icon-btn" type="button" aria-label="返回" onClick={() => store.returnFromOwner()}>
          <Icon name="chevron-left" size={24} />
        </button>
        <div className="detail-title">
          <h1>{owner}</h1>
          <div className="eyebrow">{hostLabel.toUpperCase()} · PUBLIC REPOS</div>
        </div>
        <a className="icon-btn" href={profileUrl} target="_blank" rel="noreferrer" aria-label={`在 ${hostLabel} 打开作者主页`}>
          <Icon name="link" size={24} />
        </a>
      </div>

      <main className="content owner-content">
        <section className="card owner-hero">
          <div className="hero-top">
            <span className="hero-avatar" aria-hidden="true">{(owner.slice(0, 2) || '?').toUpperCase()}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="hero-name">{owner}</div>
              <div className="hero-fullname">{host === 'gitee' ? 'gitee.com' : 'github.com'}/{owner}</div>
            </div>
          </div>
          <p className="owner-hero-desc">这里汇总 {hostLabel} 上该用户或组织公开的仓库，点击任意仓库查看 Release 与可下载资产。</p>
        </section>

        {ownerRepos.loading && !hasItems && (
          <div className="loading-state" role="status" aria-live="polite">
            <div className="loading-state-head"><span className="spinner" />正在读取 {owner} 的公开仓库…</div>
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

        {ownerRepos.error && !hasItems && (
          <EmptyHint
            icon="alert-triangle"
            title="无法读取公开仓库"
            text={ownerRepos.error}
            action={(
              <div className="owner-error-actions">
                <button className="btn btn--primary" type="button" onClick={() => store.retryOwnerRepos()}>重试</button>
                <a className="btn btn--ghost" href={profileUrl} target="_blank" rel="noreferrer">在 {hostLabel} 查看</a>
              </div>
            )}
          />
        )}

        {!ownerRepos.loading && !ownerRepos.error && !hasItems && (
          <EmptyHint
            icon="package"
            title="没有公开仓库"
            text={`${owner} 在 ${hostLabel} 上没有可展示的公开仓库。`}
            action={<a className="btn btn--ghost" href={profileUrl} target="_blank" rel="noreferrer">打开 {hostLabel} 主页</a>}
          />
        )}

        {hasItems && (
          <>
            <div className="section-head owner-list-head">
              <div>
                <div className="section-title">公开仓库</div>
                <div className="section-meta">{hostLabel} · {loadedLabel}</div>
              </div>
            </div>
            <article className="card list">
              {ownerRepos.items.map((repo) => (
                <RepoRow key={repo.id} repo={repo} />
              ))}
            </article>
            {ownerRepos.error && (
              <div className="owner-more-error" role="alert">
                <span>{ownerRepos.error}</span>
                <button type="button" onClick={() => store.loadMoreOwnerRepos()}>重试加载</button>
              </div>
            )}
            {ownerRepos.hasMore && !ownerRepos.error && (
              <div className="owner-more">
                <button
                  className="btn btn--soft"
                  type="button"
                  disabled={ownerRepos.loadingMore}
                  onClick={() => store.loadMoreOwnerRepos()}
                >
                  {ownerRepos.loadingMore ? <><span className="spinner" />加载中…</> : '加载更多公开仓库'}
                </button>
              </div>
            )}
            {!ownerRepos.hasMore && !ownerRepos.error && (
              <div className="owner-end">已显示全部公开仓库</div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
