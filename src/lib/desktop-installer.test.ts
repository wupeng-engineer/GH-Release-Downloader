import { describe, expect, it } from 'vitest';
import configRaw from '../../src-tauri/tauri.conf.json?raw';
import template from '../../src-tauri/windows/installer.nsi?raw';

describe('Windows NSIS installer', () => {
  it('installs over the previous version without running the old uninstaller', () => {
    const config = JSON.parse(configRaw) as { bundle?: { windows?: { nsis?: { template?: string } } } };
    expect(config.bundle?.windows?.nsis?.template).toBe('windows/installer.nsi');

    // The stock NSIS reinstall page prefers "Uninstall before installing" and
    // invokes the old uninstaller, which can remove favorites and subscriptions
    // stored in WebView2's local data.
    expect(template).not.toContain('Page custom PageReinstall PageLeaveReinstall');
    expect(template).toContain('Installing in place preserves user data');
  });
});
