import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DownloadTask, Mirror, Settings } from '../lib/types';
import { createEngine, type EngineEvents } from './engine';

const mockState = vi.hoisted(() => ({ blobs: [] as Blob[], bridge: null as any }));

vi.mock('../platform/bridge', () => ({
  getBridge: () => mockState.bridge ?? {
    isDesktop: false,
    isCapacitor: false,
    saveBlob: async ({ blob }: { blob: Blob }) => {
      mockState.blobs.push(blob);
      return { saved: true, path: '/tmp/test/fixture.bin' };
    },
  },
}));

vi.mock('../lib/storage', () => ({
  loadPartial: async () => null,
  savePartial: async () => undefined,
  deletePartial: async () => undefined,
}));

const SIZE = 600 * 1024;

function fixtureSettings(mirror: Mirror): Settings {
  return {
    downloadDir: 'Download/GHReleaseDownloader',
    downloadNotifications: false,
    autoInstallApk: false,
    autoVerify: true,
    concurrency: 1,
    segments: 4,
    onlyWifi: false,
    fixedMirror: 'auto',
    mirrors: [mirror],
  } as unknown as Settings;
}

function fixtureMirror(): Mirror {
  return {
    id: 'gh-proxy-org',
    name: 'gh-proxy.org',
    host: 'gh-proxy.org',
    note: 'test mirror',
    prefix: 'https://gh-proxy.org/',
    latencyMs: 1,
    p50Ms: 1,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  mockState.blobs = [];
  mockState.bridge = null;
});

function stubBrowserWindow(): void {
  vi.stubGlobal('window', {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
}

function fixtureTask(id: string, overrides: Partial<DownloadTask> = {}): DownloadTask {
  return {
    id,
    host: 'github',
    owner: 'owner',
    repo: 'repo',
    tag: 'v1.0.0',
    assetName: 'fixture.bin',
    assetUrl: 'https://github.com/owner/repo/releases/download/v1.0.0/fixture.bin',
    platform: 'linux',
    totalBytes: 1024,
    receivedBytes: 0,
    status: 'queued',
    percent: 0,
    speedBps: 0,
    createdAt: Date.now(),
    retries: 0,
    ...overrides,
  };
}

describe('download engine range fallback', () => {
  it('retries as a single stream when a segment request ignores Range', async () => {
    const mirror = fixtureMirror();
    const body = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i += 1) body[i] = i % 251;
    const calls: Array<RequestInit | undefined> = [];

    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const range = headers.Range;
      if (range === 'bytes=0-0') {
        return new Response(body.subarray(0, 1), {
          status: 206,
          headers: { 'content-range': `bytes 0-0/${SIZE}`, 'content-length': '1' },
        });
      }
      // Both multi-segment requests ignore the Range header and return the
      // complete body. The engine must abandon segmentation and restart as one stream.
      if (range) {
        return new Response(body, {
          status: 200,
          headers: { 'content-length': String(SIZE) },
        });
      }
      return new Response(body, {
        status: 200,
        headers: { 'content-length': String(SIZE) },
      });
    });

    const task = fixtureTask('range-fallback', { totalBytes: SIZE });

    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const events: EngineEvents = {
      update: (_id, patch) => {
        Object.assign(task, patch);
        if (patch.status === 'completed' || patch.status === 'failed') finish();
      },
      log: () => undefined,
      notify: () => undefined,
    };

    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);
    engine.startQueued(task.id);
    await done;

    expect(task.status).toBe('completed');
    expect(mockState.blobs).toHaveLength(1);
    const blob = mockState.blobs[0];
    expect(blob.size).toBe(SIZE);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(body);
    // The last request must be the un-ranged single-stream restart.
    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect((calls[calls.length - 1]?.headers as Record<string, string> | undefined)?.Range).toBeUndefined();
    engine.dispose();
  });

  it('waits for the native pause/done events before changing task state', async () => {
    const starts: any[] = [];
    let listener: ((event: any) => void) | undefined;
    mockState.bridge = {
      isDesktop: true,
      isCapacitor: false,
      downloadStart: vi.fn(async (options: any) => {
        starts.push(options);
      }),
      onDownloadEvent: vi.fn((cb: (event: any) => void) => {
        listener = cb;
        return () => undefined;
      }),
      downloadPause: vi.fn(async () => true),
      downloadCancel: vi.fn(async () => true),
      saveBlob: async () => ({ saved: true }),
    };
    const task = fixtureTask('native-pause');
    const events: EngineEvents = {
      update: (_id, patch) => {
        Object.assign(task, patch);
      },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(fixtureMirror()), () => task);
    engine.startQueued(task.id);
    await vi.waitFor(() => expect(starts).toHaveLength(1));
    expect(task.status).toBe('running');

    engine.pause(task.id);
    await vi.waitFor(() => expect(mockState.bridge.downloadPause).toHaveBeenCalledWith(task.id));
    // The task must stay running until the native side confirms the pause.
    expect(task.status).toBe('running');

    listener?.({ taskId: task.id, type: 'paused', received: 0, total: 1024 });
    await vi.waitFor(() => expect(task.status).toBe('paused'));
    expect(listener).toBeTypeOf('function');

    engine.resume(task.id);
    await vi.waitFor(() => expect(starts).toHaveLength(2));
    expect(task.status).toBe('running');

    listener?.({
      taskId: task.id,
      type: 'done',
      received: 1024,
      total: 1024,
      filePath: '/tmp/test/fixture.bin',
      digest: 'abc',
    });
    await vi.waitFor(() => expect(task.status).toBe('completed'));
    engine.dispose();
  });
});
