import { useEffect, useState } from 'react';
import { store, useAppState } from '../state/store';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';
import { Icon } from '../ui/Icon';
import { formatBytes, displayHost, timeAgo } from '../lib/format';
import { InlineRepoDetail } from '../ui/InlineRepoDetail';
import { RepoIcon } from '../ui/RepoIcon';
import { SubscriptionDownloadActions } from '../ui/SubscriptionDownloadActions';

export default function DesktopSubscriptionsScreen() {
  const { subscriptions, subscriptionsChecking, lastSubCheckAt, settings } = useAppState();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const newCount = subscriptions.filter((s) => s.hasUpdate).length;
  const selected = selectedId ? subscriptions.find((s) => s.id === selectedId) ?? null : null;

  useEffect(() => {
    if (selectedId && !subscriptions.some((s) => s.id === selectedId)) {
      setSelectedId(null);
      setSelectedTag(null);
    }
  }, [selectedId, subscriptions]);

  const closeDetail = () => {
    setSelectedId(null);
    setSelectedTag(null);
    store.closeRepoDesktop();
  };

  const openSub = (id: string, tag: string | null = null) => {
    store.markSubscriptionViewed(id);
    setConfirmRemove(null);
    setSelectedTag(tag);
    setSelectedId(id);
  };

  return (
    <div className="dsk-screen">
      <DskTitlebar
        crumb={selected ? '我的 / 订阅 / 查看' : '我的 / 订阅'}
        back={{ label: selected ? '返回订阅列表' : '返回首页', onClick: () => (selected ? closeDetail() : store.navigate('/home')) }}
      />
      <div className="dsk-body">
        <DskSidebar active="subscriptions" />
        <main className="dsk-main">
          <div className="dsk-page dsk-sub-page dsk-mine-page">
            <div className="dsk-page-head">
              <div>
                <div className="dsk-h1">我的订阅</div>
                <div className="dsk-sub">
                  {subscriptions.length} 条订阅{newCount > 0 ? ` · ${newCount} 条有更新` : ''} · {lastSubCheckAt ? `${timeAgo(lastSubCheckAt)}检查` : '手动检查'} · 每 {settings.subscriptionIntervalHours} 小时自动检查
                </div>
              </div>
              <button className="btn btn--sm btn--primary" type="button" disabled={subscriptionsChecking} onClick={() => void store.checkSubscriptions()}>
                <Icon name="refresh" size={15} />{subscriptionsChecking ? '检查中…' : '检查更新'}
              </button>
            </div>

            {subscriptions.length === 0 ? (
              <div className="dsk-empty dsk-page-empty">
                <Icon name="bell" size={32} />
                <strong>还没有订阅</strong>
                <span>打开仓库详情页，点「订阅」即可跟踪最新 Release。</span>
                <button className="btn btn--primary" type="button" onClick={() => store.navigate('/discover')}>去发现页</button>
              </div>
            ) : (
              <div className="dsk-mine-layout">
                <div className="dsk-mine-list">
                  <div className="dsk-sub-grid">
                    {subscriptions.map((s) => {
                      const updated = s.hasUpdate && s.ignoredTag !== s.latestTag;
                      return (
                        <article className={`dsk-sub-card ${selectedId === s.id ? 'is-active' : ''}`} key={s.id}>
                          <div className="dsk-sub-main-row">
                            <button
                              className="dsk-sub-main"
                              type="button"
                              aria-label={`查看 ${s.owner}/${s.name}`}
                              onClick={() => openSub(s.id)}
                            >
                              <RepoIcon owner={s.owner} name={s.name} homepage={s.homepage} icon={s.icon} avatarUrl={s.avatarUrl} className="dsk-fav-glyph" size={20} />
                              <span className="dsk-sub-info">
                                <span className="dsk-sub-name">{s.owner} / {s.name}</span>
                                <span className="dsk-sub-track">
                                  <span>{displayHost(s.host)}</span>
                                  <span>·</span>
                                  <span>最新 {s.latestTag || s.trackedTag || '等待版本信息'}</span>
                                  {updated ? <span className="dsk-tag">有更新</span> : <span className="dsk-tag dsk-tag--muted">已同步</span>}
                                </span>
                                {(s.assetName || s.platform) && (
                                  <span className="dsk-sub-asset">{s.assetName ?? s.platform}{s.assetSize ? ` · ${formatBytes(s.assetSize)}` : ''}</span>
                                )}
                              </span>
                              <Icon name="chevron-right" size={18} />
                            </button>
                            <button
                              className={`dsk-icon-btn ${confirmRemove === s.id ? 'is-danger' : ''}`}
                              type="button"
                              aria-label={confirmRemove === s.id ? `确认移除订阅 ${s.owner}/${s.name}` : `移除订阅 ${s.owner}/${s.name}`}
                              title={confirmRemove === s.id ? '再次点击确认移除' : '移除订阅'}
                              onClick={() => {
                                if (confirmRemove === s.id) { store.removeSubscription(s.id); setConfirmRemove(null); }
                                else setConfirmRemove(s.id);
                              }}
                            >
                              <Icon name={confirmRemove === s.id ? 'alert-triangle' : 'trash'} size={16} />
                            </button>
                          </div>
                          <SubscriptionDownloadActions sub={s} onOpenDetail={(tag) => openSub(s.id, tag ?? null)} />
                          <div className="dsk-sub-foot">
                            <span className="dsk-sub-note">
                              {updated ? `可查看最新版本 ${s.latestTag}` : `已跟踪 ${s.trackedTag || s.latestTag || '最新版本'}`}
                            </span>
                            {updated && (
                              <button className="btn btn--sm btn--ghost" type="button" onClick={() => store.ignoreSubscription(s.id)}>忽略此版本</button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <div className="dsk-page-note">{confirmRemove ? '再次点击删除按钮确认移除订阅' : '可直接下载当前平台的最新版或历史版本；点击条目在右侧查看版本日志并手动挑选资产。移除订阅需点击两次确认。'}</div>
                </div>
                <div className="dsk-mine-preview">
                  {selected ? (
                    <InlineRepoDetail host={selected.host} owner={selected.owner} name={selected.name} onClose={closeDetail} initialTag={selectedTag ?? undefined} />
                  ) : (
                    <div className="dsk-mine-placeholder">
                      <Icon name="bell" size={32} />
                      <strong>选择一个订阅查看</strong>
                      <span>在左侧点击条目，最新 Release 和资产会显示在这里。</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      <DskStatusbar left={`订阅 ${subscriptions.length} 条 · 新版本 ${newCount} 条`} />
    </div>
  );
}
