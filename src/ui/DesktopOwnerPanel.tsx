import { store, useAppState } from '../state/store';
import { formatNumber, timeAgo } from '../lib/format';
import { Icon } from './Icon';

export default function DesktopOwnerPanel() {
  const { params, ownerRepos } = useAppState();
  const host = params.repoHost;
  const owner = params.owner;
  const hostLabel = host === 'gitee' ? 'Gitee' : 'GitHub';
  const profileUrl = `https://${host === 'gitee' ? 'gitee.com' : 'github.com'}/${encodeURIComponent(owner)}`;
  const loadedLabel = ownerRepos.total !== null
    ? `共 ${formatNumber(ownerRepos.total)} 个公开仓库`
    : `已加载 ${formatNumber(ownerRepos.items.length)} 个`;
  const hasItems = ownerRepos.items.length > 0;

  return (
    <section className="dsk-left-panel dsk-left-owner" aria-label={`${owner} 的公开仓库`}>
      <div className="dsk-home-head dsk-owner-head">
        <div className="dsk-head-row">
          <div>
            <div className="dsk-h1">{owner}</div>
            <div className="dsk-sub">{hostLabel.toUpperCase()} · PUBLIC REPOS · {loadedLabel}</div>
          </div>
          <div className="dsk-owner-actions">
            <button className="icon-btn" type="button" aria-label="返回上一个页面" onClick={() => store.returnFromOwner()}>
              <Icon name="chevron-left" size={18} />
            </button>
            <a className="icon-btn" href={profileUrl} target="_blank" rel="noreferrer" aria-label={`在 ${hostLabel} 打开作者主页`}>
              <Icon name="link" size={18} />
            </a>
          </div>
        </div>
        <p className="dsk-owner-desc">该用户或组织公开的仓库；点击仓库在右侧查看 Release 与资产。</p>
      </div>

      <div className="dsk-scroll">
        {ownerRepos.loading && !hasItems && (
          <div className="dsk-empty"><span className="spinner" />正在读取 {owner} 的公开仓库…</div>
        )}
        {ownerRepos.error && !hasItems && (
          <div className="dsk-empty">
            <span>{ownerRepos.error}</span>
            <div className="dsk-owner-empty-actions">
              <button className="btn btn--sm btn--primary" type="button" onClick={() => store.retryOwnerRepos()}>重试</button>
              <a className="btn btn--sm btn--ghost" href={profileUrl} target="_blank" rel="noreferrer">在 {hostLabel} 查看</a>
            </div>
          </div>
        )}
        {!ownerRepos.loading && !ownerRepos.error && !hasItems && (
          <div className="dsk-empty">
            <span>没有可展示的公开仓库。</span>
            <a className="btn btn--sm btn--ghost" href={profileUrl} target="_blank" rel="noreferrer">打开 {hostLabel} 主页</a>
          </div>
        )}
        {hasItems && (
          <div className="dsk-list">
            {ownerRepos.items.map((repo) => (
              <a
                key={repo.id}
                className="dr-row"
                href={`#/owner/${repo.host}/${encodeURIComponent(owner)}?repo=${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}&tab=releases`}
                onClick={(e) => {
                  e.preventDefault();
                  store.openRepo(repo.host, repo.owner, repo.name, 'releases');
                }}
              >
                <span className="dr-icon" aria-hidden="true"><Icon name={repo.icon || 'package'} size={20} /></span>
                <span className="dr-main">
                  <span className="dr-name">{repo.owner} / <span>{repo.name}</span></span>
                  <span className="dr-desc">{repo.desc}</span>
                  <span className="dr-meta">
                    <span className="ico"><Icon name="star" size={12} />{repo.starsText}</span>
                    <span>{repo.language}</span>
                    <span>{timeAgo(repo.updatedAt)}更新</span>
                  </span>
                </span>
                <Icon name="chevron-right" size={18} className="icon dr-chev" />
              </a>
            ))}
          </div>
        )}
        {ownerRepos.error && hasItems && (
          <div className="dsk-owner-more-error" role="alert">
            <span>{ownerRepos.error}</span>
            <button type="button" onClick={() => store.loadMoreOwnerRepos()}>重试加载</button>
          </div>
        )}
        <div className="dsk-list-foot">
          <span>{loadedLabel}</span>
          {ownerRepos.hasMore && !ownerRepos.error && (
            <button
              className="dsk-owner-more"
              type="button"
              disabled={ownerRepos.loadingMore}
              onClick={() => store.loadMoreOwnerRepos()}
            >
              {ownerRepos.loadingMore ? <><span className="spinner" />加载中…</> : '加载更多'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
