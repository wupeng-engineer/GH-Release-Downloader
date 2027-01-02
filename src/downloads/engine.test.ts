import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DownloadTask, Mirror, Settings } from '../lib/types';
import { createEngine, type EngineEvents } from './engine';

const mockState = vi.hoisted(() => ({
  blobs: [] as Blob[],
  bridge: null as any,
  partial: null as any,
  deleted: [] as string[],
}));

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
  loadPartial: async () => mockState.partial,
  savePartial: async () => undefined,
  deletePartial: async (taskId: string) => {
    mockState.deleted.push(taskId);
    mockState.partial = null;
  },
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
  mockState.partial = null;
  mockState.deleted = [];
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

  it('restarts from zero when a mirror rejects the saved range', async () => {
    const mirror = fixtureMirror();
    const body = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i += 1) body[i] = i % 251;
    const prior = body.subarray(0, 300 * 1024);
    mockState.partial = {
      taskId: 'resume-416',
      totalBytes: SIZE,
      savedAt: Date.now(),
      routeId: mirror.id,
      segments: [{
        index: 0,
        start: 0,
        end: SIZE - 1,
        received: prior.length,
        chunks: [new Blob([prior])],
      }],
    };
    const ranges: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const range = headers.Range ?? '';
      ranges.push(range);
      if (range === 'bytes=0-0') {
        return new Response(body.subarray(0, 1), {
          status: 206,
          headers: { 'content-range': `bytes 0-0/${SIZE}`, 'content-length': '1' },
        });
      }
      if (range.startsWith('bytes=307200-')) {
        return new Response('range not satisfiable', { status: 416 });
      }
      if (range === `bytes=0-${SIZE - 1}`) {
        return new Response(body, {
          status: 206,
          headers: { 'content-range': `bytes 0-${SIZE - 1}/${SIZE}`, 'content-length': String(SIZE) },
        });
      }
      return new Response(body, {
        status: 200,
        headers: { 'content-length': String(SIZE) },
      });
    }));

    const task = fixtureTask('resume-416', { totalBytes: SIZE, receivedBytes: prior.length });
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const events: EngineEvents = {
      update: (_id, patch) => {
        Object.assign(task, patch);
        if (patch.status === 'completed' || patch.status === 'failed') finish();
      },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, { ...fixtureSettings(mirror), segments: 1 }, () => task);
    engine.startQueued(task.id);
    await done;

    expect(task.status).toBe('completed');
    expect(mockState.deleted).toContain(task.id);
    expect(ranges.some((range) => range.startsWith('bytes=307200-'))).toBe(true);
    expect(mockState.blobs).toHaveLength(1);
    expect(new Uint8Array(await mockState.blobs[0].arrayBuffer())).toEqual(body);
    engine.dispose();
  });

  it('downloads from the beginning when the source no longer supports Range', async () => {
    const mirror = fixtureMirror();
    const body = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i += 1) body[i] = i % 251;
    const prior = body.subarray(0, 300 * 1024);
    mockState.partial = {
      taskId: 'resume-no-range',
      totalBytes: SIZE,
      savedAt: Date.now(),
      segments: [{
        index: 0,
        start: 0,
        end: SIZE - 1,
        received: prior.length,
        chunks: [new Blob([prior])],
      }],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, {
      status: 200,
      headers: { 'content-length': String(SIZE) },
    })));

    const task = fixtureTask('resume-no-range', { totalBytes: SIZE, receivedBytes: prior.length });
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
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
    expect(mockState.blobs[0].size).toBe(SIZE);
    expect(new Uint8Array(await mockState.blobs[0].arrayBuffer())).toEqual(body);
    engine.dispose();
  });

  it('does not reuse partial bytes from a different untrusted mirror', async () => {
    const mirror = fixtureMirror();
    const other = { ...mirror, id: 'other-mirror', name: 'other', host: 'other.example', prefix: 'https://other.example/' };
    const body = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i += 1) body[i] = i % 251;
    const prior = body.subarray(0, 300 * 1024);
    mockState.partial = {
      taskId: 'cross-source-no-digest',
      totalBytes: SIZE,
      savedAt: Date.now(),
      routeId: mirror.id,
      segments: [{
        index: 0,
        start: 0,
        end: SIZE - 1,
        received: prior.length,
        chunks: [new Blob([prior])],
      }],
    };
    const ranges: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const range = ((init?.headers ?? {}) as Record<string, string>).Range ?? '';
      ranges.push(range);
      if (range === 'bytes=0-0') {
        return new Response(body.subarray(0, 1), {
          status: 206,
          headers: { 'content-range': `bytes 0-0/${SIZE}` },
        });
      }
      const start = Number(range.match(/^bytes=(\d+)-/)?.[1] ?? 0);
      return new Response(body.subarray(start), {
        status: 206,
        headers: { 'content-range': `bytes ${start}-${SIZE - 1}/${SIZE}` },
      });
    }));

    const task = fixtureTask('cross-source-no-digest', {
      totalBytes: SIZE,
      receivedBytes: prior.length,
      status: 'queued',
    });
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const events: EngineEvents = {
      update: (_id, patch) => {
        Object.assign(task, patch);
        if (patch.status === 'completed' || patch.status === 'failed') finish();
      },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, { ...fixtureSettings(other), segments: 1 }, () => task);
    engine.startQueued(task.id);
    await done;

    expect(task.status).toBe('completed');
    expect(ranges.some((range) => range.startsWith('bytes=307200-'))).toBe(false);
    expect(ranges.some((range) => range.startsWith('bytes=0-'))).toBe(true);
    engine.dispose();
  });

  it('skips verification when auto verification is disabled', async () => {
    const mirror = fixtureMirror();
    const body = new Uint8Array(SIZE);
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const range = ((init?.headers ?? {}) as Record<string, string>).Range ?? '';
      if (range === 'bytes=0-0') {
        return new Response(body.subarray(0, 1), {
          status: 206,
          headers: { 'content-range': `bytes 0-0/${SIZE}` },
        });
      }
      return new Response(body, {
        status: 206,
        headers: { 'content-range': `bytes 0-${SIZE - 1}/${SIZE}` },
      });
    }));

    const expectedDigest = 'a'.repeat(64);
    const task = fixtureTask('auto-verify-off', {
      totalBytes: SIZE,
      expectedDigest,
      status: 'queued',
    });
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const events: EngineEvents = {
      update: (_id, patch) => {
        Object.assign(task, patch);
        if (patch.status === 'completed' || patch.status === 'failed') finish();
      },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, { ...fixtureSettings(mirror), segments: 1, autoVerify: false }, () => task);
    engine.startQueued(task.id);
    await done;

    expect(task.status).toBe('completed');
    expect(task.verified).toBe(false);
    expect(task.expectedDigest).toBe(expectedDigest);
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

describe('download retry progress', () => {
  it('clears the pinned source when retrying with auto routing', async () => {
    const mirror = fixtureMirror();
    const task = fixtureTask('retry-auto', {
      status: 'failed',
      receivedBytes: 300 * 1024,
      totalBytes: SIZE,
      requestedMirror: mirror.id,
      mirrorId: mirror.id,
      mirrorHost: mirror.host,
    });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const engine = createEngine(events, fixtureSettings(mirror), () => task);

    engine.retry(task.id, null);

    expect(task.requestedMirror).toBeUndefined();
    expect(task.receivedBytes).toBe(300 * 1024);
    engine.dispose();
  });

  it('keeps the partial progress when retrying a failed download without changing source', async () => {
    const mirror = fixtureMirror();
    const task = fixtureTask('retry-resume', {
      status: 'failed',
      receivedBytes: 300 * 1024,
      totalBytes: SIZE,
      requestedMirror: mirror.id,
      mirrorId: mirror.id,
    });
    const updates: Array<Partial<DownloadTask>> = [];
    const events: EngineEvents = {
      update: (_id, patch) => {
        updates.push(patch);
        Object.assign(task, patch);
      },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const engine = createEngine(events, fixtureSettings(mirror), () => task);

    engine.retry(task.id);

    expect(updates[0].receivedBytes).toBe(300 * 1024);
    expect(updates[0].percent).toBe(50);
    expect(task.receivedBytes).toBe(300 * 1024);
    expect(task.requestedMirror).toBe(mirror.id);
    expect(mockState.deleted).toEqual([]);
    engine.dispose();
  });

  it('keeps queued progress when switching source with a trusted digest', async () => {
    const mirror = fixtureMirror();
    const other = {
      ...mirror,
      id: 'other-mirror',
      name: 'other mirror',
      host: 'other.example',
      prefix: 'https://other.example/',
    };
    const eventsFor = (task: DownloadTask): EngineEvents => ({
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    });
    stubBrowserWindow();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));

    const switchTask = fixtureTask('retry-switch', {
      status: 'failed',
      receivedBytes: 300 * 1024,
      totalBytes: SIZE,
      requestedMirror: mirror.id,
      expectedDigest: 'a'.repeat(64),
    });
    const settings = { ...fixtureSettings(mirror), mirrors: [mirror, other] } as Settings;
    const switchEngine = createEngine(eventsFor(switchTask), settings, () => switchTask);
    switchEngine.retry(switchTask.id, other.id);
    expect(switchTask.receivedBytes).toBe(300 * 1024);
    expect(switchTask.percent).toBe(50);
    expect(switchTask.requestedMirror).toBe(other.id);
    expect(mockState.deleted).toEqual([]);
    switchEngine.dispose();
  });

  it('restarts after a verification failure', async () => {
    const mirror = fixtureMirror();
    const eventsFor = (task: DownloadTask): EngineEvents => ({
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    });
    stubBrowserWindow();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const verifyTask = fixtureTask('retry-verify', {
      status: 'verify-failed',
      receivedBytes: SIZE,
      totalBytes: SIZE,
    });
    const verifyEngine = createEngine(eventsFor(verifyTask), fixtureSettings(mirror), () => verifyTask);
    verifyEngine.retry(verifyTask.id);
    await vi.waitFor(() => expect(mockState.deleted).toContain(verifyTask.id));
    expect(verifyTask.receivedBytes).toBe(0);
    verifyEngine.dispose();
  });

  it('removes the retained verify-failed file before retrying', async () => {
    const mirror = fixtureMirror();
    const removed: string[] = [];
    mockState.bridge = {
      isDesktop: false,
      isCapacitor: true,
      platform: 'android',
      saveBlob: async () => ({ saved: true }),
      deleteFile: async (target: string) => { removed.push(target); },
    };
    stubBrowserWindow();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const task = fixtureTask('retry-verify-file', {
      status: 'verify-failed',
      receivedBytes: SIZE,
      totalBytes: SIZE,
      expectedDigest: 'a'.repeat(64),
      localHandle: 'content://media/external/downloads/1',
      filePath: 'Download/GHReleaseDownloader/repo/fixture.bin',
    });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    const engine = createEngine(events, fixtureSettings(mirror), () => task);
    engine.retry(task.id);
    await vi.waitFor(() => expect(removed).toContain('content://media/external/downloads/1'));
    expect(task.localHandle).toBeUndefined();
    engine.dispose();
  });
});

describe('download task cleanup', () => {
  it('pauses an in-flight range probe instead of ignoring the pause', async () => {
    const mirror = fixtureMirror();
    const task = fixtureTask('pause-probe', { status: 'queued' });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);
    engine.startQueued(task.id);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    engine.pause(task.id);

    expect(task.status).toBe('paused');
    engine.dispose();
  });

  it('cancels an in-flight range probe and does not hang while removing', async () => {
    const mirror = fixtureMirror();
    const task = fixtureTask('remove-probe', { status: 'queued' });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);
    engine.startQueued(task.id);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    await expect(engine.remove(task.id)).resolves.toBe(true);
    expect(task.status).toBe('cancelled');
    engine.dispose();
  });

  it('removes the saved file and partial data when deleting a task', async () => {
    const mirror = fixtureMirror();
    const removed: string[] = [];
    mockState.bridge = {
      isDesktop: false,
      isCapacitor: true,
      platform: 'android',
      saveBlob: async () => ({ saved: true }),
      deleteFile: async (target: string) => { removed.push(target); },
    };
    const task = fixtureTask('remove-file', {
      status: 'completed',
      filePath: '下载/GHReleaseDownloader/fixture.bin',
      localHandle: 'content://media/external/downloads/1',
    });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);

    await expect(engine.remove(task.id)).resolves.toBe(true);
    expect(removed).toEqual(['content://media/external/downloads/1']);
    expect(mockState.deleted).toContain(task.id);
    engine.dispose();
  });

  it('falls back to the stored file path when the Android content URI cannot be deleted', async () => {
    const mirror = fixtureMirror();
    const attempts: string[] = [];
    mockState.bridge = {
      isDesktop: false,
      isCapacitor: true,
      platform: 'android',
      saveBlob: async () => ({ saved: true }),
      deleteFile: async (target: string) => {
        attempts.push(target);
        if (target.startsWith('content://')) throw new Error('media row missing');
      },
    };
    const task = fixtureTask('remove-file-fallback', {
      status: 'completed',
      filePath: '下载/GHReleaseDownloader/fixture.bin',
      localHandle: 'content://media/external/downloads/1',
    });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);

    await expect(engine.remove(task.id)).resolves.toBe(true);
    expect(attempts).toEqual([
      'content://media/external/downloads/1',
      '下载/GHReleaseDownloader/fixture.bin',
    ]);
    expect(mockState.deleted).toContain(task.id);
    engine.dispose();
  });

  it('removes only staging files for an incomplete desktop task', async () => {
    const mirror = fixtureMirror();
    const cleanup = vi.fn(async () => undefined);
    mockState.bridge = {
      isDesktop: true,
      isCapacitor: false,
      platform: 'windows',
      saveBlob: async () => ({ saved: true }),
      deleteDownloadFiles: cleanup,
    };
    const task = fixtureTask('remove-part', {
      status: 'failed',
      downloadDir: 'Download/GHReleaseDownloader',
    });
    const events: EngineEvents = {
      update: (_id, patch) => { Object.assign(task, patch); },
      log: () => undefined,
      notify: () => undefined,
    };
    stubBrowserWindow();
    const engine = createEngine(events, fixtureSettings(mirror), () => task);

    await expect(engine.remove(task.id)).resolves.toBe(true);
    expect(cleanup).toHaveBeenCalledWith({
      directory: 'Download/GHReleaseDownloader',
      relativePath: 'github/owner/repo/v1.0.0',
      fileName: 'fixture.bin',
      deleteFinal: false,
    });
    engine.dispose();
  });
});
