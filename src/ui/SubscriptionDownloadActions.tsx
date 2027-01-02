import { useEffect, useMemo, useState } from 'react';
import { store, useAppState } from '../state/store';
import type { Release, Subscription } from '../lib/types';
import { getBridge } from '../platform/bridge';
import { pickAssetForPlatform, resolveDownloadPlatform } from '../lib/assetSelection';
import { resolveVisibleReleases } from '../lib/releases';
import { PLATFORM_LABELS } from '../lib/platform';
import { formatBytes, formatDate } from '../lib/format';
import { Icon } from './Icon';

interface SubscriptionDownloadActionsProps {
  sub: Subscription;
  /** Open the secondary detail view, optionally on a specific release tag. */
  onOpenDetail?: (tag?: string) => void;
  /** Footer note shown at the left of the action row. */
  note: string;
  /** Show the ignore-update icon when the repository has an update. */
  onIgnore?: () => void;
  /** Remove the subscription; the parent owns the two-click confirmation. */
  onRemove?: () => void;
  removeConfirm?: boolean;
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error);
}

/**
 * One-click download actions shown inside subscription cards. The device
 * platform (Android / Windows / Linux ...) is matched automatically; an
 * explicit default platform in settings wins. The secondary detail page remains
 * available for release notes and manual asset selection.
 */
export function SubscriptionDownloadActions({
  sub,
  onOpenDetail,
  note,
  onIgnore,
  onRemove,
  removeConfirm = false,
}: SubscriptionDownloadActionsProps) {
  const { settings } = useAppState();
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const target = resolveDownloadPlatform(settings.defaultPlatform, getBridge().platform);
  const targetLabel = target ? PLATFORM_LABELS[target] : '';
  const targetSource = settings.defaultPlatform !== 'all' ? '默认平台' : '自动匹配';

  useEffect(() => {
    setReleases(null);
    setError(null);
    setHistoryOpen(false);
  }, [sub.host, sub.owner, sub.name, sub.latestTag]);

  const resolved = useMemo(
    () => (releases ? resolveVisibleReleases(releases, settings.includePrerelease) : null),
    [releases, settings.includePrerelease],
  );
  const versions = resolved?.releases ?? [];
  const latest = versions[0] ?? null;
  const latestAsset = target && latest ? pickAssetForPlatform(latest, target) : null;

  const loadReleases = async (force = false): Promise<Release[] | null> => {
    if (!force && releases) return releases;
    if (loading) return null;
    setLoading(true);
    setError(null);
    try {
      const list = await store.fetchSubscriptionReleases(sub);
      setReleases(list);
      return list;
    } catch (err) {
      const message = errorText(err);
      setError(message);
      store.pushToast(`读取订阅版本失败：${message}`, 'error');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleLatest = async () => {
    if (!target) {
      onOpenDetail?.();
      return;
    }
    if (loading) return;
    let list = releases;
    if (!list) {
      list = await loadReleases();
      if (!list) return;
    }
    const visible = resolveVisibleReleases(list, settings.includePrerelease).releases;
    const release = visible[0];
    if (!release) {
      store.pushToast('该仓库没有可下载的版本', 'warn');
      return;
    }
    const asset = pickAssetForPlatform(release, target);
    if (!asset) {
      store.pushToast(`最新版本 ${release.tag} 没有 ${targetLabel} 资产`, 'warn');
      onOpenDetail?.(release.tag);
      return;
    }
    store.queueSubscriptionDownload(sub, release, asset);
  };

  const toggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next && !releases && !loading) void loadReleases();
  };

  const loadingVersions = loading && !releases;
  let latestLabel = target ? `下载最新 · ${targetLabel}` : '去详情选择';
  let latestDisabled = loading && !releases;
  if (loading && !releases) latestLabel = '正在读取版本';
  if (releases) {
    if (!latest) {
      latestLabel = '暂无可用版本';
      latestDisabled = true;
    } else if (target && !latestAsset) {
      latestLabel = '去详情选择';
    }
  }

  return (
    <div className="sub-dl">
      <div className="sub-dl-foot">
        <div className="sub-dl-foot-info">
          <span className="sub-dl-note" title={note}>{note}</span>
        </div>
        <div className="sub-dl-actions">
          <button
            className="btn btn--primary btn--sm btn--icon"
            type="button"
            disabled={latestDisabled}
            aria-label={latestLabel}
            title={latestLabel}
            onClick={() => void handleLatest()}
          >
            {loading && !releases
              ? <span className="spinner" aria-hidden="true" />
              : <Icon name="download" size={16} />}
          </button>
          <button
            className={`btn btn--soft btn--sm btn--icon${historyOpen ? ' is-on' : ''}`}
            type="button"
            aria-label="下载历史版本"
            title={versions.length > 0 ? `下载历史版本（${versions.length}）` : '下载历史版本'}
            aria-expanded={historyOpen}
            onClick={toggleHistory}
          >
            <Icon name="clock" size={16} />
          </button>
          {onIgnore && (
            <button
              className="btn btn--ghost btn--sm btn--icon"
              type="button"
              aria-label="忽略此版本"
              title="忽略此版本"
              onClick={onIgnore}
            >
              <Icon name="x" size={16} />
            </button>
          )}
          {onRemove && (
            <button
              className={`btn btn--sm btn--icon ${removeConfirm ? 'btn--danger' : 'btn--ghost'}`}
              type="button"
              aria-label={removeConfirm ? `确认移除订阅 ${sub.owner}/${sub.name}` : `移除订阅 ${sub.owner}/${sub.name}`}
              title={removeConfirm ? '再次点击确认移除' : '移除订阅'}
              onClick={onRemove}
            >
              <Icon name={removeConfirm ? 'alert-triangle' : 'trash'} size={16} />
            </button>
          )}
        </div>
      </div>

      {historyOpen && (
        <div className="sub-dl-history">
          <div className="sub-dl-history-head">
            <span><Icon name="clock" size={14} />版本列表</span>
            {releases && <span>{versions.length} 个 · {target ? `${targetSource} ${targetLabel}` : '手动选择'}</span>}
          </div>

          {resolved?.prereleaseFallback && (
            <div className="sub-dl-state">该仓库仅有预发布版本，已展示 pre-release。</div>
          )}

          {loadingVersions ? (
            <div className="sub-dl-state"><span className="spinner" aria-hidden="true" />正在读取版本与资产…</div>
          ) : error && !releases ? (
            <div className="sub-dl-error">
              <span>读取失败：{error}</span>
              <button className="btn btn--soft btn--sm" type="button" onClick={() => void loadReleases(true)}>
                重试
              </button>
            </div>
          ) : versions.length === 0 ? (
            <div className="sub-dl-state">该仓库没有可展示的版本。</div>
          ) : (
            <ul className="sub-dl-versions">
              {versions.map((release, index) => {
                const asset = target ? pickAssetForPlatform(release, target) : null;
                return (
                  <li className="sub-dl-version" key={release.id}>
                    <div className="sub-dl-version-main">
                      <div className="sub-dl-version-tag">
                        <span>{release.tag}</span>
                        {index === 0 && <span className="sub-dl-mini">最新</span>}
                        {release.prerelease && <span className="sub-dl-mini sub-dl-mini--warn">预发布</span>}
                      </div>
                      <div className="sub-dl-version-meta">
                        {formatDate(release.publishedAt)}
                        {' · '}
                        {asset
                          ? `${asset.platformLabel || targetLabel} · ${formatBytes(asset.size)}`
                          : target
                            ? `无 ${targetLabel} 资产`
                            : '需要在详情中选择平台'}
                      </div>
                    </div>
                    <div className="sub-dl-version-actions">
                      {onOpenDetail && (
                        <button
                          className="btn btn--ghost btn--sm"
                          type="button"
                          aria-label={`查看 ${sub.owner}/${sub.name} ${release.tag}`}
                          onClick={() => onOpenDetail(release.tag)}
                        >
                          查看
                        </button>
                      )}
                      {asset && (
                        <button
                          className="btn btn--primary btn--sm"
                          type="button"
                          aria-label={`下载 ${sub.owner}/${sub.name} ${release.tag} ${asset.name}`}
                          onClick={() => store.queueSubscriptionDownload(sub, release, asset)}
                        >
                          <Icon name="download" size={13} />下载
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
