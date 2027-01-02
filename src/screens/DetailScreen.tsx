import { useMemo } from 'react';
import { store, useAppState } from '../state/store';
import type { AccountPlatform, Asset, DetailTab, Release } from '../lib/types';
import { AppStatusBar, EmptyHint } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { formatBytes, timeAgo, formatDate } from '../lib/format';
import { platformMatches } from '../lib/platform';
import { formatDigestLines } from '../lib/verify';
import { CodeBrowser } from '../ui/CodeBrowser';
import { RepoDescription } from '../ui/RepoDescription';
import { RepoIcon } from '../ui/RepoIcon';
import { ReleaseNotes } from '../ui/ReleaseNotes';
import { getBridge } from '../platform/bridge';
import { pickAssetForPlatform, resolveDownloadPlatform } from '../lib/assetSelection';

const PLATFORM_CHIPS: { value: AccountPlatform; label: string }[] = [
  { value: 'all', label: '全部平台' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
  { value: 'android', label: 'Android' },
];

const TABS: { tab: DetailTab; label: string; icon: string }[] = [
  { tab: 'info', label: '仓库信息', icon: 'package' },
  { tab: 'code', label: '代码', icon: 'code' },
  { tab: 'releases', label: '版本与构建', icon: 'download' },
];

function assetIconName(asset: Asset): string {
  if (asset.kind === 'checksum') return 'shield-check';
  if (asset.kind === 'source') return 'code';
  switch (asset.platform) {
    case 'windows':
    case 'macos':
    case 'linux':
      return 'device-desktop';
    case 'android':
    case 'ios':
      return 'device-mobile';
    default:
      return 'package';
  }
}

function assetDigestText(asset: Asset): string {
  if (!asset.digest) return '无 digest · 查找 .sha256';
  switch (asset.digestSource) {
    case 'digest':
      return 'SHA-256 digest';
    case 'sha256':
      return '.sha256 文件';
    case 'checksums':
      return 'checksums 资产';
    default:
      return 'SHA-256 摘要';
  }
}

function AssetRow({ asset }: { asset: Asset }) {
  const { detail } = useAppState();
  const selected = detail.selectedAssets.includes(asset.id);
  return (
    <label className={`asset-row ${selected ? 'is-selected' : ''}`} style={{ cursor: 'pointer' }}>
      <span className="asset-check">
        <input type="checkbox" checked={selected} onChange={() => store.toggleAsset(asset.id)} aria-label={`选择 ${asset.name}`} />
        <span className="check-box" aria-hidden="true" />
      </span>
      <span className="asset-icon" aria-hidden="true"><Icon name={assetIconName(asset)} size={24} /></span>
      <span className="asset-main">
        <span className="asset-name" title={asset.name}>{asset.name}</span>
        <span className="asset-sub">
          <span className="asset-kind">{asset.platformLabel || asset.platform}</span>
          <span className={`asset-digest ${asset.digest ? '' : 'asset-digest--none'}`}>
            <Icon name={asset.digest ? 'shield-check' : 'shield'} size={12} />{assetDigestText(asset)}
          </span>
        </span>
      </span>
      <span className="asset-size">{formatBytes(asset.size)}</span>
    </label>
  );
}

function ReleaseCard({ release, active }: { release: Release; active: boolean }) {
  const { detail } = useAppState();
  const assets = useMemo(() => {
    const f = detail.assetPlatformFilter;
    if (f === 'all') return release.assets;
    return release.assets.filter((a) => platformMatches(a.platform, f) || a.kind === 'checksum');
  }, [release.assets, detail.assetPlatformFilter]);

  if (!active) {
    return (
      <article className="card release-card">
        <button className="release-collapsed" type="button" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer' }} onClick={() => store.setSelectedTag(release.tag)}>
          <Icon name="package" size={24} />
          <span className="mono">{release.tag}</span>
          <span className="section-meta">{formatDate(release.publishedAt)} · {release.assets.length} 个资产</span>
          <Icon name="chevron-right" size={24} style={{ marginLeft: 'auto' }} />
        </button>
      </article>
    );
  }
  return (
    <article className="card release-card" aria-label={`Release ${release.tag}`}>
      <div className="release-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="release-tag">
            <Icon name="circle-check" size={24} />{release.tag}
          </span>
          <div className="release-name">{release.name || release.tag}{release.prerelease ? ' · 预发布' : ''}</div>
          <div className="release-date">发布于 {formatDate(release.publishedAt)} · {release.assets.length} 个资产</div>
        </div>
      </div>
      <ReleaseNotes body={release.body} baseUrl={release.htmlUrl} />
      <div className="release-filter">
        <div className="chips">
          {PLATFORM_CHIPS.slice(0, 4).map((p) => (
            <button
              key={p.value}
              type="button"
              className={`chip chip--sm ${detail.assetPlatformFilter === p.value ? 'is-on' : ''}`}
              onClick={() => store.setAssetPlatformFilter(p.value)}
            >
              {p.value === 'all' ? '平台 · 全部' : p.label}
            </button>
          ))}
        </div>
      </div>
      {assets.length === 0 ? (
        <div className="section-meta" style={{ padding: '14px 16px' }}>该平台暂无匹配资产，试试切换筛选。</div>
      ) : (
        <div className="asset-list">
          {assets.map((a) => <AssetRow key={a.id} asset={a} />)}
        </div>
      )}
      <div className="release-foot">
        <span>{assets.length} 个匹配资产 · {formatBytes(assets.reduce((s, a) => s + a.size, 0))}</span>
        <span>校验源 · {assets.some((a) => a.digest) ? 'digest' : '需查找'}</span>
      </div>
    </article>
  );
}

export default function DetailScreen() {
  const { detail, params, settings, viewport } = useAppState();
  const { repo, loading, error, releases, platformFilter, selectedAssets, assetPlatformFilter, starred, starLoading } = detail;
  const backLabel = params.origin === 'discover'
    ? '返回发现'
    : params.origin === 'owner'
      ? '返回作者仓库'
      : params.origin === 'favorites'
        ? '返回收藏'
        : params.origin === 'subscriptions'
          ? '返回订阅'
          : '返回搜索台';

  const selected = selectedAssets;
  const selectedInfos = useMemo(() => {
    const rel = releases.find((r) => r.tag === detail.selectedTag) ?? releases[0];
    const all = rel?.assets ?? [];
    return selected.map((id) => all.find((a) => a.id === id)).filter((a): a is Asset => Boolean(a));
  }, [releases, detail.selectedTag, selected]);
  const selectedBytes = selectedInfos.reduce((s, a) => s + a.size, 0);

  if (loading && !repo) {
    return (
      <div className="screen">
        <AppStatusBar />
        <div className="detail-bar">
          <button className="icon-btn" type="button" aria-label={backLabel} onClick={() => store.returnFromDetail()}><Icon name="chevron-left" size={24} /></button>
          <div className="detail-title"><h1>加载仓库…</h1><div className="eyebrow">{params.repoHost === 'gitee' ? 'GITEE' : 'GITHUB'} · RELEASE DETAIL</div></div>
        </div>
      <main className="content detail-content">
        <div className="loading-state">
          <div className="loading-state-head"><span className="spinner" />正在获取仓库与 Release 信息…</div>
          <div className="skeleton-card">
            <div className="skeleton-line skeleton-line--title" />
            <div className="skeleton-line" />
            <div className="skeleton-line skeleton-line--short" />
          </div>
          <div className="skeleton-card">
            <div className="skeleton-line skeleton-line--title" />
            <div className="skeleton-line" />
          </div>
        </div>
      </main>
      </div>
    );
  }

  if (!repo) {
    return (
      <div className="screen">
        <AppStatusBar />
        <div className="detail-bar">
          <button className="icon-btn" type="button" aria-label={backLabel} onClick={() => store.returnFromDetail()}><Icon name="chevron-left" size={24} /></button>
          <div className="detail-title"><h1>{params.owner ? `${params.owner} / ${params.name}` : '仓库详情'}</h1><div className="eyebrow">{params.repoHost === 'gitee' ? 'GITEE' : 'GITHUB'} · RELEASE DETAIL</div></div>
        </div>
        <main className="content detail-content">
          <EmptyHint icon="alert-triangle" title="无法打开该仓库" text={error ?? '请检查 owner/repo 是否正确。'} action={<button className="btn btn--primary" type="button" onClick={() => store.returnFromDetail()}>{backLabel}</button>} />
        </main>
      </div>
    );
  }

  const rel = releases.find((r) => r.tag === detail.selectedTag) ?? releases[0] ?? null;
  const activeTab = params.tab;
  const fav = store.isFavorite(repo.host, repo.owner, repo.name);
  const subscribed = store.isSubscribed(repo.host, repo.owner, repo.name);
  const hostLabel = repo.host === 'github' ? 'GitHub' : 'Gitee';
  const starToken = repo.host === 'github' ? settings.githubToken : settings.giteeToken;
  const latestRelease = releases[0] ?? null;
  const target = resolveDownloadPlatform(settings.defaultPlatform, getBridge().platform);
  const subAsset =
    (latestRelease && target ? pickAssetForPlatform(latestRelease, target) : null)
    ?? latestRelease?.assets.find((a) => a.kind === 'main')
    ?? latestRelease?.assets[0];
  const toggleSub = () => {
    store.toggleSubscription(repo, latestRelease?.tag ?? repo.latestVersion, {
      platform: subAsset?.platformLabel,
      assetName: subAsset?.name,
      assetSize: subAsset?.size,
    });
  };
  const platformFilters: AccountPlatform[] = ['all', 'windows', 'macos', 'linux', 'android'];
  const fallbackUrl = `https://${repo.host === 'gitee' ? 'gitee.com' : 'github.com'}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const externalUrl = (() => {
    try {
      const u = new URL(repo.htmlUrl);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : fallbackUrl;
    } catch {
      return fallbackUrl;
    }
  })();

  return (
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button className="icon-btn" type="button" aria-label={backLabel} onClick={() => store.returnFromDetail()}><Icon name="chevron-left" size={24} /></button>
        <div className="detail-title">
          <h1>
            <button
              className="owner-link"
              type="button"
              title={`查看 ${repo.owner} 的公开仓库`}
              onClick={() => store.openOwner(repo.host, repo.owner)}
            >{repo.owner}</button>
            {' / '}{repo.name}
          </h1>
          <div className="eyebrow">{repo.host === 'gitee' ? 'GITEE' : 'GITHUB'} · RELEASE DETAIL</div>
        </div>
        <button
          className={`icon-btn ${subscribed ? 'is-on' : ''}`}
          type="button"
          aria-label={subscribed ? '取消订阅此仓库' : '订阅此仓库'}
          title={subscribed ? '取消订阅' : '订阅 Release 更新'}
          onClick={toggleSub}
        >
          <Icon name="bell" size={24} />
        </button>
        <button className={`icon-btn ${fav ? 'is-on' : ''}`} type="button" aria-label={fav ? '取消收藏' : '收藏此仓库'} onClick={() => store.toggleFavorite(repo)}>
          <Icon name="star" size={24} />
        </button>
        <a className="icon-btn" href={externalUrl} target="_blank" rel="noreferrer" aria-label="在浏览器打开"><Icon name="link" size={24} /></a>
      </div>

      <main className="content detail-content">
        <section className="card hero-card">
          <div className="hero-top">
            <RepoIcon
              owner={repo.owner}
              name={repo.name}
              homepage={repo.homepage}
              icon={repo.icon}
              avatarUrl={repo.avatarUrl}
              fallback={<span>{(repo.avatar || repo.owner.slice(0, 2)).toUpperCase()}</span>}
              className="hero-avatar"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="hero-name">{repo.name}</div>
              <div className="hero-fullname">{repo.host === 'gitee' ? 'gitee.com' : 'github.com'}/{repo.owner}/{repo.name}</div>
            </div>
            {repo.latestVersion && repo.latestVersion !== '—' && <span className="rr-ver" style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, paddingTop: 4 }}>{repo.latestVersion}</span>}
          </div>
          <RepoDescription text={repo.desc} className="hero-desc" />
          <div className="hero-stats">
            <span><Icon name="star" /> <strong>{repo.starsText}</strong></span>
            <span><Icon name="code" />{repo.language || '—'}</span>
            <span><Icon name="key" />{repo.license || '未标注'}</span>
            <span><Icon name="clock" />{timeAgo(repo.updatedAt)}更新</span>
          </div>
          <div className="hero-actions">
            <a className="btn btn--primary" href={externalUrl} target="_blank" rel="noreferrer"><Icon name="link" size={24} />在浏览器打开</a>
            <button className="btn btn--soft" type="button" onClick={() => store.setDetailTab('releases')}><Icon name="download" size={24} />选资产下载</button>
          </div>
        </section>

        <div className="tabs" role="tablist" aria-label="仓库详情分区">
          {TABS.map((t) => (
            <a
              key={t.tab}
              href={`#/repo/${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}?tab=${t.tab}`}
              data-tab={t.tab}
              role="tab"
              aria-selected={activeTab === t.tab}
              onClick={(e) => { e.preventDefault(); store.setDetailTab(t.tab); }}
            >
              <Icon name={t.icon} />{t.label}
            </a>
          ))}
        </div>

        <section className="tab-panel tab-panel--info" aria-label="仓库信息">
          <div className="info-grid">
            <div className="info-cell"><span>平台</span><strong>{repo.platforms.filter((p) => p !== 'all').map((p) => PLATFORM_CHIPS.find((c) => c.value === p)?.label ?? p).join(' · ') || repo.platformText || '多平台'}</strong></div>
            <div className="info-cell"><span>许可证</span><strong>{repo.license || '未标注'}</strong></div>
            <div className="info-cell"><span>默认分支</span><strong>{repo.defaultBranch}</strong></div>
            <div className="info-cell"><span>最新版本</span><strong>{repo.latestVersion || '—'}</strong></div>
            <div className="info-cell"><span>最近更新</span><strong>{formatDate(repo.updatedAt)}</strong></div>
            <div className="info-cell"><span>Release 资产</span><strong>{releases[0]?.assets.length ?? 0} 个 · {formatBytes((releases[0]?.assets ?? []).reduce((s, a) => s + a.size, 0))}</strong></div>
          </div>
          <div className="platform-note">
            <Icon name="device-mobile" />
            <div>
              <strong>Android 支持自动安装</strong>
              <p>{settings.autoInstallApk ? '已开启「下载后自动安装 APK」，校验通过后拉起系统安装器。' : '在设置中开启「下载后自动安装 APK」后，APK 校验通过即拉起系统安装器；其他平台下载完成后打开文件即可。'}</p>
            </div>
          </div>
          <section className="card settings-group">
            <div className="card-head">
              <div className="card-title"><Icon name="folder-open" />仓库入口</div>
            </div>
            <button
              className="set-row"
              type="button"
              disabled={starLoading}
              onClick={() => void store.toggleStar()}
              aria-label={starred ? '取消 Star 仓库' : 'Star 仓库'}
            >
              <span className={`set-glyph ${starred ? 'set-glyph--warn' : ''}`}><Icon name="star" /></span>
              <span className="set-main">
                <span className="set-title">
                  {starLoading ? '正在同步 Star 状态…' : starred ? '已 Star' : 'Star 仓库'}
                </span>
                <span className="set-sub">
                  {starLoading
                    ? `正在读取 ${hostLabel} 账号的 Star 状态`
                    : starred
                      ? `点击取消 Star · ${repo.owner}/${repo.name}`
                      : starToken
                        ? `同步到 ${hostLabel} 账号 · 非本地收藏`
                        : `需先在设置 → 账户与令牌配置 ${hostLabel} 令牌`}
                </span>
              </span>
              <Icon name="chevron-right" className="set-chev" />
            </button>
            <a className="set-row" href={`${externalUrl.replace(/\/$/, '')}/releases`} target="_blank" rel="noreferrer">
              <span className="set-glyph set-glyph--primary"><Icon name="package" /></span>
              <span className="set-main"><span className="set-title">Release 页面</span><span className="set-sub">{releases.length} 个版本 · 最新 {repo.latestVersion}</span></span>
              <Icon name="chevron-right" className="set-chev" />
            </a>
            <a className="set-row" href={externalUrl} target="_blank" rel="noreferrer">
              <span className="set-glyph"><Icon name="code" /></span>
              <span className="set-main"><span className="set-title">源码与 Issues</span><span className="set-sub">{repo.defaultBranch} · {repo.starsText} stars</span></span>
              <Icon name="chevron-right" className="set-chev" />
            </a>
            <button className="set-row" type="button" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => store.setDetailTab('code')}>
              <span className="set-glyph"><Icon name="code" /></span>
              <span className="set-main"><span className="set-title">仓库代码与文件</span><span className="set-sub">浏览任意文件 · 图片 / 表格 / PDF 在线预览</span></span>
              <Icon name="chevron-right" className="set-chev" />
            </button>
          </section>
        </section>

        <section className="tab-panel tab-panel--code" aria-label="仓库代码与文件">
          <CodeBrowser compact={viewport === 'mobile'} />
        </section>

        <section className="tab-panel tab-panel--releases" aria-label="版本与构建">
          <div className="chips chips--scroll" aria-label="按平台筛选版本">
            {PLATFORM_CHIPS.map((p) => (
              <button
                key={p.value}
                type="button"
                className={`chip chip--sm ${platformFilter === p.value ? 'is-on' : ''}`}
                onClick={() => store.setPlatformFilter(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
          {detail.prereleaseFallback && (
            <div className="platform-note">
              <Icon name="alert-triangle" />
              <div>
                <strong>该仓库仅有预发布版本</strong>
                <p>已自动展示 pre-release 版本；可在设置 → 下载与镜像中开启「含预发布」，让所有预发布版本一并显示。</p>
              </div>
            </div>
          )}
          {loading && releases.length === 0 && <EmptyHint icon="clock" title="正在加载 Release…" />}
          {!loading && releases.length === 0 && <EmptyHint icon="package" title="暂无可展示的 Release" text={error ?? '该仓库还没有已发布的 Release（草稿版本不展示）。'} />}
          {releases.map((r, i) => (
            <ReleaseCard key={r.id} release={r} active={rel ? r.tag === rel.tag : i === 0} />
          ))}
          {rel && rel.assets.some((a) => a.digest) && rel.assets[0]?.digest && (
            <div className="platform-note">
              <Icon name="shield-check" />
              <div>
                <strong>SHA-256 校验已启用</strong>
                <p className="mono" style={{ fontSize: 10.5, wordBreak: 'break-all' }}>{formatDigestLines(rel.assets.find((a) => a.digest)?.digest ?? '').join('')}</p>
              </div>
            </div>
          )}
        </section>
      </main>

      {activeTab === 'releases' && selectedInfos.length > 0 && (
        <div className="download-bar" aria-label="下载选择">
          <div className="sum">
            <strong>已选 {selectedInfos.length} 项</strong>
            <span>{formatBytes(selectedBytes)} · {Array.from(new Set(selectedInfos.map((a) => a.platformLabel || a.platform))).join(' / ')}</span>
          </div>
          <button className="btn btn--primary" type="button" onClick={() => { const n = store.downloadSelected(); if (n > 0) store.navigate('/downloads'); }}>开始下载</button>
        </div>
      )}
    </div>
  );
}
