import { useEffect, useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppNav, AppStatusBar, EmptyHint } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { formatBytes, displayHost, timeAgo } from '../lib/format';
import { InlineRepoDetail } from '../ui/InlineRepoDetail';
import { RepoIcon } from '../ui/RepoIcon';
import { SubscriptionDownloadActions } from '../ui/SubscriptionDownloadActions';

export default function SubscriptionsScreen() {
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
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button
          className="icon-btn"
          type="button"
          aria-label={selected ? '返回订阅列表' : '返回首页'}
          onClick={() => (selected ? closeDetail() : store.navigate('/home'))}
        >
          <Icon name="chevron-left" size={24} />
        </button>
        <div className="detail-title">
          <h1>订阅</h1>
          <div className="eyebrow">SUBSCRIPTION · RELEASE WATCH</div>
        </div>
        <button
          className="icon-btn"
          type="button"
          aria-label="检查更新"
          disabled={subscriptionsChecking}
          onClick={() => void store.checkSubscriptions()}
        >
          <Icon name="refresh" size={24} />
        </button>
      </div>

      <main className="content">
        {selected ? (
          <InlineRepoDetail
            host={selected.host}
            owner={selected.owner}
            name={selected.name}
            onClose={closeDetail}
            initialTag={selectedTag ?? undefined}
          />
        ) : subscriptions.length === 0 ? (
          <EmptyHint
            icon="bell"
            title="还没有订阅"
            text="打开仓库详情页，点「订阅」即可跟踪最新 Release。"
            action={<button className="btn btn--primary" type="button" onClick={() => store.navigate('/discover')}>去发现页</button>}
          />
        ) : (
          <>
            <div className="page-hero">
              <span className="page-hero-icon" aria-hidden="true"><Icon name="bell" size={24} /></span>
              <div className="page-hero-main">
                <div className="page-hero-title">{subscriptions.length} 条订阅{newCount > 0 ? ` · ${newCount} 条有更新` : ''}</div>
                <div className="page-hero-sub">
                  {lastSubCheckAt ? `${timeAgo(lastSubCheckAt)}检查` : '手动检查'} · 每 {settings.subscriptionIntervalHours} 小时自动检查
                </div>
              </div>
              <button className="btn btn--sm btn--soft" type="button" disabled={subscriptionsChecking} onClick={() => void store.checkSubscriptions()}>
                {subscriptionsChecking ? '检查中…' : '检查更新'}
              </button>
            </div>

            <div className="sub-page-list">
              {subscriptions.map((s) => {
                const updated = s.hasUpdate && s.ignoredTag !== s.latestTag;
                return (
                  <article className="sub-card" key={s.id}>
                    <button
                      className="sub-card-main"
                      type="button"
                      aria-label={`查看 ${s.owner}/${s.name}`}
                      onClick={() => openSub(s.id)}
                    >
                      <RepoIcon owner={s.owner} name={s.name} homepage={s.homepage} icon={s.icon} avatarUrl={s.avatarUrl} className="rr-icon" size={24} />
                      <span className="sub-card-body">
                        <span className="sub-card-name">{s.owner} / {s.name}</span>
                        <span className="sub-card-track">
                          <span>{displayHost(s.host)}</span>
                          <span>·</span>
                          <span>{s.latestTag || s.trackedTag || '等待版本信息'}</span>
                        </span>
                        {(s.assetName || s.platform) && (
                          <span className="sub-card-asset">{s.assetName ?? s.platform}{s.assetSize ? ` · ${formatBytes(s.assetSize)}` : ''}</span>
                        )}
                      </span>
                      {updated ? <span className="sub-update">新版本</span> : <span className="status-pill st--done">已同步</span>}
                      <Icon name="chevron-right" size={24} />
                    </button>
                    <SubscriptionDownloadActions sub={s} onOpenDetail={(tag) => openSub(s.id, tag ?? null)} />
                    <div className="sub-card-foot">
                      <span className="sub-card-note">
                        {updated ? `可查看最新版本 ${s.latestTag}` : `已跟踪 ${s.trackedTag || s.latestTag || '最新版本'}`}
                      </span>
                      <div className="sub-card-actions">
                        {updated && (
                          <button className="btn btn--sm btn--ghost" type="button" onClick={() => store.ignoreSubscription(s.id)}>忽略此版本</button>
                        )}
                        <button
                          className={`btn btn--sm btn--danger ${confirmRemove === s.id ? 'is-confirm' : ''}`}
                          type="button"
                          onClick={() => {
                            if (confirmRemove === s.id) { store.removeSubscription(s.id); setConfirmRemove(null); }
                            else setConfirmRemove(s.id);
                          }}
                        >
                          {confirmRemove === s.id ? '确认移除' : '移除'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="page-foot-note">可直接下载当前平台的最新版或历史版本；点击条目可查看版本日志并手动挑选资产。</div>
          </>
        )}
      </main>
      <AppNav />
    </div>
  );
}
