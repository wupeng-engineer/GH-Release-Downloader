import { useEffect } from 'react';
import { store, useAppState } from './state/store';
import HomeScreen from './screens/HomeScreen';
import DiscoverScreen from './screens/DiscoverScreen';
import DetailScreen from './screens/DetailScreen';
import OwnerScreen from './screens/OwnerScreen';
import DownloadsScreen from './screens/DownloadsScreen';
import SettingsScreen from './screens/SettingsScreen';
import SettingsDownloadScreen from './screens/SettingsDownloadScreen';
import SettingsAboutScreen from './screens/SettingsAboutScreen';
import LogsScreen from './screens/LogsScreen';
import FoldScreen from './screens/FoldScreen';
import DesktopHomeScreen from './screens/DesktopHomeScreen';
import DesktopDownloadsScreen from './screens/DesktopDownloadsScreen';
import DesktopCodeScreen from './screens/DesktopCodeScreen';
import DesktopSettingsScreen from './screens/DesktopSettingsScreen';
import FavoritesScreen from './screens/FavoritesScreen';
import SubscriptionsScreen from './screens/SubscriptionsScreen';
import DesktopFavoritesScreen from './screens/DesktopFavoritesScreen';
import DesktopSubscriptionsScreen from './screens/DesktopSubscriptionsScreen';
import UpdateModal from './ui/UpdateModal';
import { ReleaseDispatchIntro } from './ui/ReleaseDispatch';

function DesktopLogsRedirect() {
  useEffect(() => {
    store.openSettingsSection('logs');
  }, []);
  return <DesktopSettingsScreen />;
}

function SelectedScreen() {
  const { viewport, route, settings } = useAppState();

  if (viewport === 'desktop') {
    if (route === 'desktop-code') return <DesktopCodeScreen />;
    if (route === 'favorites') return <DesktopFavoritesScreen />;
    if (route === 'subscriptions') return <DesktopSubscriptionsScreen />;
    if (route === 'downloads') return <DesktopDownloadsScreen />;
    if (route === 'settings' || route === 'settings-download' || route === 'settings-about') return <DesktopSettingsScreen />;
    if (route === 'logs') return <DesktopLogsRedirect />;
    return <DesktopHomeScreen />;
  }

  if (viewport === 'tablet' && route === 'home' && settings.splitPane) return <FoldScreen />;

  switch (route) {
    case 'discover':
      return <DiscoverScreen />;
    case 'detail':
      return <DetailScreen />;
    case 'owner':
      return <OwnerScreen />;
    case 'favorites':
      return <FavoritesScreen />;
    case 'subscriptions':
      return <SubscriptionsScreen />;
    case 'downloads':
      return <DownloadsScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'settings-download':
      return <SettingsDownloadScreen />;
    case 'settings-about':
      return <SettingsAboutScreen />;
    case 'logs':
      return <LogsScreen />;
    default:
      return <HomeScreen />;
  }
}

function ToastLayer() {
  const { toasts } = useAppState();
  if (toasts.length === 0) return null;
  return (
    <div className="toast-layer" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const { settings } = useAppState();

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const resolved =
        settings.theme === 'system'
          ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : settings.theme;
      root.dataset.theme = resolved;
    };
    apply();
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', apply);
    return () => mq?.removeEventListener?.('change', apply);
  }, [settings.theme]);

  return (
    <>
      <SelectedScreen />
      <UpdateModal />
      <ToastLayer />
      <ReleaseDispatchIntro />
    </>
  );
}
