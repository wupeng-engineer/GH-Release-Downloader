import { useEffect } from 'react';
import { store, useAppState } from '../state/store';
import { Icon } from './Icon';
import { EmptyHint } from './Shell';
import { formatBytes, formatDate, timeAgo } from '../lib/format';
import { RepoDescription } from './RepoDescription';
import { RepoIcon } from './RepoIcon';
import { ReleaseNotes } from './ReleaseNotes';
import { getBridge } from '../platform/bridge';
import { pickAssetForPlatform, resolveDownloadPlatform } from '../lib/assetSelection';

export interface InlineRepoDetailProps {
  host: 'github' | 'gitee';
  owner: string;
  name: string;
  onClose: () => void;
  /** Optional release tag requested from a subscription history row. */
  initialTag?: string;
}

/**
 * 收藏/订阅路由内的仓库查看视图：
 * 复用 store 的详情数据，但只调用 previewRepo，不修改当前路由或地址栏。
 */
export function InlineRepoDetail({ host, owner, name, onClose, initialTag }: InlineRepoDetailProps) {
  const { detail, favorites, subscriptions, settings } = useAppState();

  useEffect(() => {
    store.previewRepo(host, owner, name, 'releases', initialTag);
  }, [host, owner, name, initialTag]);

  const repo = detail.repo;
  const matched =
    repo &&
    repo.host === host &&
    repo.owner.toLowerCase() === owner.toLowerCase() &&
    repo.name.toLowerCase() === name.toLowerCase();

  if (detail.error && !detail.loading) {
    return (
      <div className="mine-detail">
        <EmptyHint
          icon="alert-triangle"
          title="仓库详情读取失败"
          text={detail.error}
          action={
            <button className="btn btn--soft" type="button" onClick={() => store.previewRepo(host, owner, name, 'releases', initialTag)}>
              重试
            </button>
          }
        />
      </div>
    );
  }

  if (detail.loading || !matched || !repo) {
    return (
      <div className="mine-detail">
        <div className="card mine-detail-state">
          <span className="spinner" aria-hidden="true" />
          <div>
            <div className="mine-detail-state-title">正在加载 {owner} / {name}</div>
            <div className="mine-detail-state-sub">读取仓库信息与最新 Release…</div>
          </div>
        </div>
        <div className="card mine-detail-skeleton">
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-line--short" />
        </div>
      </div>
    );
  }

  const releases = detail.releases;
  const release = releases.find((r) => r.tag === detail.selectedTag) ?? releases[0] ?? null;
  const assets = release?.assets ?? [];
  const selected = assets.filter((a) => detail.selectedAssets.includes(a.id));
  const selectedSize = selected.reduce((sum, a) => sum + a.size, 0);
  const favored = favorites.some((f) => f.host === repo.host && f.owner === repo.owner && f.name === repo.name);
  const subscribed = subscriptions.some((s) => s.host === repo.host && s.owner === repo.owner && s.name === repo.name);
  const target = resolveDownloadPlatform(settings.defaultPlatform, getBridge().platform);
  const latestRelease = releases[0] ?? null;
  const latestAssets = latestRelease?.assets ?? [];
  const mainAsset =
    (latestRelease && target ? pickAssetForPlatform(latestRelease, target) : null)
    ?? latestAssets.find((a) => a.kind === 'main')
    ?? latestAssets[0];

  const toggleSub = () => {
    store.toggleSubscription(repo, latestRelease?.tag ?? repo.latestVersion, {
      platform: mainAsset?.platformLabel,
      assetName: mainAsset?.name,
      assetSize: mainAsset?.size,
    });
  };

  return (
    <div className="mine-detail">
      <div className="mine-detail-head">
        <button className="icon-btn" type="button" aria-label="返回列表" onClick={onClose}>
          <Icon name="chevron-left" size={24} />
        </button>
        <div className="mine-detail-head-main">
          <div className="eyebrow">本页查看 · {repo.host === 'github' ? 'GITHUB' : 'GITEE'}</div>
          <div className="mine-detail-head-title">{repo.owner} / {repo.name}</div>
        </div>
      </div>

      <section className="card mine-repo-card">
        <div className="mine-repo-top">
          <RepoIcon
            owner={repo.owner}
            name={repo.name}
            homepage={repo.homepage}
            icon={repo.icon}
            avatarUrl={repo.avatarUrl}
            fallback={<span>{repo.avatar}</span>}
            className="hero-avatar"
          />
          <div className="mine-repo-title">
            <h2>{repo.owner} / {repo.name}</h2>
            <div className="mine-repo-meta">
              {repo.host === 'github' ? 'GitHub' : 'Gitee'} · {repo.license || '未声明许可证'} · {repo.language || '—'}
            </div>
          </div>
        </div>
        {repo.desc && <RepoDescription text={repo.desc} className="mine-repo-desc" />}
        <div className="mine-repo-stats">
          <span><Icon name="star" size={14} />{repo.starsText} Star</span>
          <span><Icon name="clock" size={14} />{timeAgo(repo.updatedAt)}</span>
          <span><Icon name="package" size={14} />{releases.length} 个版本</span>
        </div>
        <div className="mine-repo-actions">
          <button
            className={`btn btn--sm ${detail.starred ? 'btn--soft' : 'btn--ghost'}`}
            type="button"
            disabled={detail.starLoading}
            onClick={() => void store.toggleStar()}
          >
            <Icon name="star" size={15} />{detail.starLoading ? '同步中…' : detail.starred ? '已 Star' : 'Star'}
          </button>
          <button
            className={`btn btn--sm ${favored ? 'btn--soft' : 'btn--ghost'}`}
            type="button"
            onClick={() => store.toggleFavorite(repo)}
          >
            <Icon name="star" size={15} />{favored ? '已收藏' : '收藏'}
          </button>
          <button
            className={`btn btn--sm ${subscribed ? 'btn--soft' : 'btn--primary'}`}
            type="button"
            onClick={toggleSub}
          >
            <Icon name="bell" size={15} />{subscribed ? '已订阅' : '订阅'}
          </button>
        </div>
      </section>

      {release ? (
        <section className="card mine-release-card">
          <div className="mine-release-head">
            <div>
              <h3>{release.tag}</h3>
              <div className="section-meta">
                {release.name || release.tag} · {timeAgo(release.publishedAt)} · {assets.length} 个资产
              </div>
            </div>
          </div>

          {releases.length > 1 && (
            <label className="mine-release-picker">
              <span className="mine-release-picker-label"><Icon name="clock" size={14} />历史版本</span>
              <select
                className="select"
                value={release.tag}
                aria-label="选择历史版本"
                onChange={(event) => store.setSelectedTag(event.target.value)}
              >
                {releases.map((r, index) => (
                  <option key={r.tag} value={r.tag}>
                    {r.tag}{index === 0 ? '（最新）' : ''}{r.prerelease ? ' · 预发布' : ''} · {formatDate(r.publishedAt)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <ReleaseNotes body={release.body} baseUrl={release.htmlUrl || repo.htmlUrl} />

          <div className="asset-list">
            {assets.map((asset) => {
              const isSelected = detail.selectedAssets.includes(asset.id);
              return (
                <label className={`asset-row ${isSelected ? 'is-selected' : ''}`} key={asset.id}>
                  <span className="asset-check">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => store.toggleAsset(asset.id)}
                      aria-label={`选择 ${asset.name}`}
                    />
                    <span className="check-box" aria-hidden="true" />
                  </span>
                  <span className="asset-main">
                    <span className="asset-name" title={asset.name}>{asset.name}</span>
                    <span className="asset-sub">
                      <span className="asset-kind">{asset.platformLabel || asset.platform}</span>
                      <span className="asset-digest">{asset.kind === 'checksum' ? '校验文件' : asset.kind === 'source' ? '源码包' : asset.digest ? 'SHA-256 摘要' : '无校验源'}</span>
                    </span>
                  </span>
                  <span className="asset-size">{formatBytes(asset.size)}</span>
                </label>
              );
            })}
          </div>

          <div className="mine-release-foot">
            <span>已选 {selected.length} 项{selected.length > 0 ? ` · ${formatBytes(selectedSize)}` : ''}</span>
            <button
              className="btn btn--primary btn--sm"
              type="button"
              disabled={selected.length === 0}
              onClick={() => store.downloadSelected()}
            >
              <Icon name="download" size={15} />下载所选
            </button>
          </div>
        </section>
      ) : (
        <div className="card mine-detail-empty">
          该仓库没有可用 Release 版本。
        </div>
      )}
    </div>
  );
}
