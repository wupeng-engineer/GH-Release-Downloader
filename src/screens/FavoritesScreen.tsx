import { useEffect, useState } from 'react';
import { store, useAppState } from '../state/store';
import { AppNav, AppStatusBar, EmptyHint } from '../ui/Shell';
import { Icon } from '../ui/Icon';
import { formatDate, displayHost } from '../lib/format';
import { InlineRepoDetail } from '../ui/InlineRepoDetail';

export default function FavoritesScreen() {
  const { favorites } = useAppState();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? favorites.find((f) => f.id === selectedId) ?? null : null;

  useEffect(() => {
    if (selectedId && !favorites.some((f) => f.id === selectedId)) setSelectedId(null);
  }, [favorites, selectedId]);

  const closeDetail = () => {
    setSelectedId(null);
    store.closeRepoDesktop();
  };

  return (
    <div className="screen">
      <AppStatusBar />
      <div className="detail-bar">
        <button
          className="icon-btn"
          type="button"
          aria-label={selected ? '返回收藏列表' : '返回首页'}
          onClick={() => (selected ? closeDetail() : store.navigate('/home'))}
        >
          <Icon name="chevron-left" size={24} />
        </button>
        <div className="detail-title">
          <h1>收藏</h1>
          <div className="eyebrow">FAVORITES · LOCAL</div>
        </div>
        <button className="icon-btn" type="button" aria-label="搜索仓库" onClick={() => store.navigate('/home')}>
          <Icon name="search" size={24} />
        </button>
      </div>

      <main className="content">
        {selected ? (
          <InlineRepoDetail
            host={selected.host}
            owner={selected.owner}
            name={selected.name}
            onClose={closeDetail}
          />
        ) : favorites.length === 0 ? (
          <EmptyHint
            icon="star"
            title="还没有收藏"
            text="在仓库详情页点亮星标，仓库就会出现在这里。"
            action={<button className="btn btn--primary" type="button" onClick={() => store.navigate('/home')}>去搜索仓库</button>}
          />
        ) : (
          <>
            <div className="page-hero">
              <span className="page-hero-icon" aria-hidden="true"><Icon name="star" size={24} /></span>
              <div className="page-hero-main">
                <div className="page-hero-title">{favorites.length} 个收藏</div>
                <div className="page-hero-sub">保存在本机 · 点击在本页查看仓库详情</div>
              </div>
              <button className="btn btn--sm btn--soft" type="button" onClick={() => store.navigate('/home')}>找仓库</button>
            </div>

            <div className="fav-page-list">
              {favorites.map((f) => (
                <article className="fav-card" key={f.id}>
                  <button
                    className="fav-card-main"
                    type="button"
                    aria-label={`查看 ${f.owner}/${f.name}`}
                    onClick={() => { setConfirmRemove(null); setSelectedId(f.id); }}
                  >
                    <span className="rr-icon" aria-hidden="true"><Icon name={f.icon} size={24} /></span>
                    <span className="fav-card-body">
                      <span className="fav-card-name">{f.owner} / {f.name}</span>
                      <span className="fav-card-sub">
                        {displayHost(f.host)}{f.version ? ` · ${f.version}` : ''}{f.platforms ? ` · ${f.platforms}` : ''}
                      </span>
                      <span className="fav-card-date">收藏于 {formatDate(f.addedAt)}</span>
                    </span>
                    <Icon name="chevron-right" size={24} />
                  </button>
                  <button
                    className={`icon-btn fav-remove ${confirmRemove === f.id ? 'is-danger' : ''}`}
                    type="button"
                    aria-label={confirmRemove === f.id ? `确认取消收藏 ${f.owner}/${f.name}` : `取消收藏 ${f.owner}/${f.name}`}
                    onClick={() => {
                      if (confirmRemove === f.id) { store.removeFavorite(f.id); setConfirmRemove(null); }
                      else setConfirmRemove(f.id);
                    }}
                  >
                    <Icon name={confirmRemove === f.id ? 'alert-triangle' : 'trash'} size={24} />
                  </button>
                </article>
              ))}
            </div>
            <div className="page-foot-note">
              {confirmRemove ? '再次点击删除按钮确认取消收藏' : '取消收藏需点击两次确认'}
            </div>
          </>
        )}
      </main>
      <AppNav />
    </div>
  );
}
