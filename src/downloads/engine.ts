import type { DownloadTask, Host, LogLevel, Mirror, MirrorId, Settings, TaskStatus } from '../lib/types';
import { DEFAULT_MIRRORS, buildRouteOrder, mirrorById, rewriteUrl } from '../lib/mirror';
import { percentOf, sanitizeFilename } from '../lib/format';
import { deletePartial, loadPartial, savePartial, type PartialRecord, type PartialSegment } from '../lib/storage';
import { parseChecksumFile, sha256OfBlob, verifyDigest } from '../lib/verify';
import { getBridge, type NativeDownloadEvent } from '../platform/bridge';

const PROBE_TIMEOUT_MS = 15_000;
const CHECKSUM_TIMEOUT_MS = 20_000;
const TASK_STOP_TIMEOUT_MS = 30_000;

export interface EngineEvents {
  update(taskId: string, patch: Partial<DownloadTask>): void;
  log(level: LogLevel, tag: string, message: string, sub?: string): void;
  notify(title: string, body: string, taskId?: string): void;
}

interface SegmentState {
  index: number;
  start: number;
  end: number;
  received: number;
  chunks: Blob[];
  controller?: AbortController;
  done: boolean;
}

interface RunState {
  id: string;
  segments: SegmentState[];
  received: number;
  total: number;
  paused: boolean;
  cancelled: boolean;
  timer: number | null;
  lastTickAt: number;
  lastReceived: number;
  smoothSpeed: number;
  routeId?: MirrorId;
  resolving?: (ok: boolean) => void;
  rangeSupported?: boolean;
}

class RangeUnsupportedError extends Error {
  constructor() {
    super('RANGE_UNSUPPORTED');
  }
}

class ResumeInvalidError extends Error {
  constructor() {
    super('RESUME_INVALID');
  }
}

/**
 * Capacitor 开启 CapacitorHttp 后会把 window.fetch 替换成原生整包缓冲请求，
 * 无法流式读取 Range 分片（移动端下载会全部失败）。
 * native-bridge 在打补丁前保留了原始 fetch 为 window.CapacitorWebFetch，
 * 下载引擎优先使用它，浏览器/桌面端则直接走原生 fetch。
 */
type CapacitorFetchWindow = Window & {
  CapacitorWebFetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
};

export function downloadFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (typeof window !== 'undefined') {
    const capFetch = (window as CapacitorFetchWindow).CapacitorWebFetch;
    if (typeof capFetch === 'function') return capFetch.call(window, input, init);
  }
  return fetch(input, init);
}

export class DownloadEngine {
  private runs = new Map<string, RunState>();
  private queue: string[] = [];
  private activeCount = 0;
  private settings: Settings;
  private events: EngineEvents;
  private getTask: (id: string) => DownloadTask | undefined;
  private unsubNative: (() => void) | null = null;
  private nativeWaiters = new Map<string, (ev: NativeDownloadEvent) => void>();
  private nativeCancelling = new Set<string>();
  private wifiListenerBound = false;
  private pendingVerifies = new Set<string>();
  private runningTasks = new Set<string>();
  private fetchControllers = new Map<string, AbortController>();
  private wifiPaused = new Set<string>();

  constructor(events: EngineEvents, settings: Settings, getTask: (id: string) => DownloadTask | undefined) {
    this.events = events;
    this.settings = settings;
    this.getTask = getTask;
    const bridge = getBridge();
    if (bridge.isDesktop && bridge.onDownloadEvent) {
      this.unsubNative = bridge.onDownloadEvent((ev) => {
        const waiter = this.nativeWaiters.get(ev.taskId);
        if (waiter) waiter(ev);
        else this.handleNativeIdle(ev);
      });
    }
    this.bindWifiWatch();
  }

  dispose(): void {
    if (this.unsubNative) this.unsubNative();
    this.unsubNative = null;
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
    for (const run of this.runs.values()) {
      if (run.timer !== null) window.clearInterval(run.timer);
      for (const s of run.segments) s.controller?.abort();
    }
    this.runs.clear();
    for (const controller of this.fetchControllers.values()) controller.abort();
    this.fetchControllers.clear();
    this.runningTasks.clear();
    this.nativeCancelling.clear();
    this.wifiPaused.clear();
  }

  setSettings(settings: Settings): void {
    this.settings = settings;
    if (!settings.onlyWifi) this.resumeWifiPausedTasks();
    this.scheduleQueue();
  }

  private activeMirrors(): Mirror[] {
    const mirrors = this.settings.mirrors;
    return Array.isArray(mirrors) && mirrors.length > 0 ? mirrors : DEFAULT_MIRRORS;
  }

  isRunning(taskId: string): boolean {
    return this.runs.has(taskId) || this.nativeWaiters.has(taskId);
  }

  /** Register an already-created task (persisted or newly created) for starting. */
  startQueued(taskId: string): void {
    if (!this.queue.includes(taskId) && !this.runs.has(taskId) && !this.nativeWaiters.has(taskId)) {
      this.queue.push(taskId);
      this.scheduleQueue();
    }
  }

  pause(taskId: string): void {
    const task = this.getTask(taskId);
    const run = this.runs.get(taskId);
    if (task?.demo) return;
    this.wifiPaused.delete(taskId);
    if (task?.status === 'queued') {
      this.queue = this.queue.filter((id) => id !== taskId);
      this.events.update(taskId, { status: 'paused', speedBps: 0 });
      return;
    }
    const bridge = getBridge();
    if (bridge.isDesktop && bridge.downloadPause) {
      if (this.nativeCancelling.has(taskId)) return;
      if (!this.nativeWaiters.has(taskId)) {
        this.fetchControllers.get(taskId)?.abort();
        const current = this.getTask(taskId);
        if (current && !['paused', 'cancelled', 'completed', 'failed'].includes(current.status)) {
          this.events.update(taskId, { status: 'paused', speedBps: 0 });
          this.events.log('i', 'DownloadManager', '任务已暂停', `任务 ${taskId}`);
        }
        void bridge.downloadPause(taskId);
        return;
      }
      // Wait for the native `paused` event before allowing resume, so the old
      // native task has fully finished and removed its registry entry.
      void bridge.downloadPause(taskId).then((signaled) => {
        if (signaled === false) {
          // The task may be between registry removal and its terminal event.
          // Give that event time to arrive before forcing a paused state.
          setTimeout(() => {
            const pending = this.nativeWaiters.get(taskId);
            pending?.({ taskId, type: 'paused' });
          }, 1500);
        }
      }).catch(() => {
        this.events.log('w', 'DownloadManager', '暂停请求失败', `任务 ${taskId}`);
      });
      return;
    }
    if (!run) {
      // Before the segmented run is created (probe / checksum lookup), the
      // request is tracked only by the fetch controller. Abort it so pause
      // takes effect instead of being silently ignored.
      const controller = this.fetchControllers.get(taskId);
      if (
        controller
        && task
        && !['paused', 'cancelled', 'completed', 'failed'].includes(task.status)
      ) {
        controller.abort();
        this.events.update(taskId, { status: 'paused', speedBps: 0 });
        this.events.log('i', 'DownloadManager', '任务已暂停', `任务 ${taskId}`);
      }
      return;
    }
    run.paused = true;
    for (const s of run.segments) s.controller?.abort();
    this.stopTimer(run);
    const patch: Partial<DownloadTask> = { status: 'paused', speedBps: 0, receivedBytes: run.received };
    this.events.update(taskId, patch);
    this.events.log('i', 'DownloadManager', '任务已暂停', `任务 ${taskId} · 已下载 ${(run.received / 1024 / 1024).toFixed(1)} MB，已保存分片`);
    void this.persistRun(taskId, run);
  }

  resume(taskId: string): void {
    const task = this.getTask(taskId);
    if (!task || task.demo) return;
    if (this.runs.has(taskId) || this.queue.includes(taskId) || this.nativeWaiters.has(taskId)) return;
    const bridge = getBridge();
    if (bridge.isDesktop && bridge.downloadStart) {
      this.events.update(taskId, { status: 'queued' as TaskStatus });
      this.queue.push(taskId);
      this.scheduleQueue();
      return;
    }
    this.queue.push(taskId);
    this.events.update(taskId, { status: 'queued' as TaskStatus });
    this.scheduleQueue();
  }

  cancel(taskId: string): void {
    const task = this.getTask(taskId);
    if (!task || task.demo) return;
    this.wifiPaused.delete(taskId);
    this.fetchControllers.get(taskId)?.abort();
    this.queue = this.queue.filter((id) => id !== taskId);
    const run = this.runs.get(taskId);
    if (run) {
      run.cancelled = true;
      this.stopTimer(run);
      for (const s of run.segments) s.controller?.abort();
      this.runs.delete(taskId);
    }
    const bridge = getBridge();
    if (bridge.isDesktop && bridge.downloadCancel) {
      const waiter = this.nativeWaiters.get(taskId);
      if (!waiter) {
        void bridge.downloadCancel(taskId);
        this.finishNativeCancel(taskId);
        return;
      }
      this.nativeCancelling.add(taskId);
      // Wait for the native terminal event so a new run with the same task id
      // cannot race with the cancelled one.
      void bridge.downloadCancel(taskId).then((signaled) => {
        if (signaled !== false) return;
        // A false result means the native task already left its registry; its
        // terminal event should arrive immediately. Fall back only if it does not.
        setTimeout(() => {
          const pending = this.nativeWaiters.get(taskId);
          pending?.({ taskId, type: 'cancelled' });
        }, 1500);
      }).catch(() => {
        const pending = this.nativeWaiters.get(taskId);
        pending?.({ taskId, type: 'cancelled' });
      });
      void deletePartial(taskId);
      this.events.log('w', 'DownloadManager', '正在取消任务', `任务 ${taskId} · 等待原生任务结束`);
      return;
    }
    void deletePartial(taskId);
    this.events.update(taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
    this.events.log('w', 'DownloadManager', '任务已取消', `任务 ${taskId} · 清理未完成文件`);
  }

  private finishNativeCancel(taskId: string): void {
    void deletePartial(taskId);
    this.events.update(taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
    this.events.log('w', 'DownloadManager', '任务已取消', `任务 ${taskId} · 清理未完成文件`);
  }

  async remove(taskId: string): Promise<boolean> {
    const task = this.getTask(taskId);
    if (!task) return true;
    const active = this.runningTasks.has(taskId)
      || this.runs.has(taskId)
      || this.queue.includes(taskId)
      || this.nativeWaiters.has(taskId)
      || this.nativeCancelling.has(taskId)
      || this.pendingVerifies.has(taskId);
    if (active) {
      this.cancel(taskId);
      if (!(await this.waitForTaskStop(taskId))) {
        this.events.log('w', 'DownloadManager', '取消任务超时，未删除本地文件', taskId);
        return false;
      }
    }
    await deletePartial(taskId);
    const latest = this.getTask(taskId) ?? task;
    try {
      await this.deleteTaskFiles(latest);
      return true;
    } catch (err) {
      this.events.log(
        'w',
        'DownloadManager',
        '删除任务本地文件失败',
        `${latest.assetName} · ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private async waitForTaskStop(taskId: string): Promise<boolean> {
    const deadline = Date.now() + TASK_STOP_TIMEOUT_MS;
    while (
      this.runningTasks.has(taskId)
      || this.pendingVerifies.has(taskId)
      || this.nativeWaiters.has(taskId)
      || this.nativeCancelling.has(taskId)
    ) {
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return true;
  }

  private completeTaskRun(taskId: string): void {
    this.runningTasks.delete(taskId);
  }

  private async deleteTaskFiles(task: DownloadTask): Promise<void> {
    const bridge = getBridge();
    const targets = [...new Set(
      [task.localHandle, task.filePath].filter((target): target is string => Boolean(target)),
    )];
    if (targets.length > 0 && bridge.deleteFile) {
      let lastError: unknown;
      for (const target of targets) {
        try {
          await bridge.deleteFile(target);
          return;
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError ?? '删除文件失败'));
    }
    if (bridge.isDesktop && bridge.deleteDownloadFiles) {
      await bridge.deleteDownloadFiles({
        directory: task.downloadDir ?? this.settings.downloadDir,
        relativePath: this.relativeDir(task.host, task.owner, task.repo, task.tag),
        fileName: sanitizeFilename(task.assetName),
        // No localHandle/filePath means this task never saved a final file.
        // Remove only its staging data so another task's completed file is safe.
        deleteFinal: false,
      });
    }
  }

  retry(taskId: string, mirrorId?: string | null): void {
    const task = this.getTask(taskId);
    if (!task || task.demo) return;
    if (this.nativeWaiters.has(taskId) || this.nativeCancelling.has(taskId)) return;
    // A failed network/source attempt still has its partial bytes on disk/IDB.
    // Retrying, including after choosing another mirror, can continue from
    // there: mirrors point at the same upstream asset and Range supports
    // resuming. Verification failures still restart from zero.
    const resume = task.status === 'failed';
    const oldFile = task.status === 'verify-failed' && (task.localHandle || task.filePath) ? { ...task } : null;
    const patch: Partial<DownloadTask> = {
      status: 'queued',
      receivedBytes: resume ? task.receivedBytes : 0,
      percent: resume ? percentOf(task.receivedBytes, task.totalBytes) : 0,
      speedBps: 0,
      retries: 0,
      attempts: 0,
      error: undefined,
      errorDetail: undefined,
      finishedAt: undefined,
      startedAt: undefined,
      filePath: undefined,
      localHandle: undefined,
      actualDigest: undefined,
      verified: false,
      notificationSent: false,
      requestedMirror: resume ? task.requestedMirror : undefined,
      mirrorId: resume ? task.mirrorId : undefined,
      mirrorHost: resume ? task.mirrorHost : undefined,
      mirrorLatency: resume ? task.mirrorLatency : undefined,
    };
    if (mirrorId === null) {
      patch.requestedMirror = undefined;
      patch.mirrorId = undefined;
      patch.mirrorHost = undefined;
      patch.mirrorLatency = undefined;
    } else if (mirrorId) {
      const mirror = mirrorById(mirrorId, this.activeMirrors());
      patch.requestedMirror = mirror.id;
      patch.mirrorId = mirror.id;
      patch.mirrorHost = mirror.host;
      patch.mirrorLatency = mirror.latencyMs;
    }
    this.events.update(taskId, patch);
    if (resume) {
      this.queue.push(taskId);
      this.scheduleQueue();
      return;
    }
    void (async () => {
      if (oldFile) {
        try {
          await this.deleteTaskFiles(oldFile);
        } catch (err) {
          this.events.log(
            'w',
            'DownloadManager',
            '重新下载前清理旧文件失败',
            `${oldFile.assetName} · ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      await deletePartial(taskId);
      const current = this.getTask(taskId);
      if (!current || current.status !== 'queued') return;
      this.queue.push(taskId);
      this.scheduleQueue();
    })();
  }

  private bindWifiWatch(): void {
    if (typeof window === 'undefined' || this.wifiListenerBound) return;
    this.wifiListenerBound = true;
    window.addEventListener('online', this.onOnline);
    const conn = (navigator as Navigator & { connection?: { addEventListener?: (t: string, cb: () => void) => void } }).connection;
    conn?.addEventListener?.('change', () => this.enforceWifiOnly());
  }

  private onOnline = (): void => {
    this.enforceWifiOnly();
    this.scheduleQueue();
  };

  private enforceWifiOnly(): void {
    if (!this.settings.onlyWifi) return;
    const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
    const cellular = conn?.type === 'cellular';
    if (!cellular) {
      // A manual user pause is not tracked in wifiPaused and stays paused.
      this.resumeWifiPausedTasks();
      return;
    }
    const active = new Set([...this.runs.keys(), ...this.runningTasks]);
    for (const id of active) {
      // Native desktop downloads do not expose connection type to this
      // renderer listener; leave their explicit controls untouched.
      if (this.nativeWaiters.has(id) || this.nativeCancelling.has(id)) continue;
      const task = this.getTask(id);
      if (!task || task.status === 'paused' || task.status === 'cancelled') continue;
      this.events.log('w', 'Network', '检测到蜂窝网络，仅 Wi-Fi 下载已开启', `任务 ${id} 自动暂停`);
      this.pause(id);
      this.wifiPaused.add(id);
    }
  }

  private resumeWifiPausedTasks(): void {
    if (this.wifiPaused.size === 0) return;
    const ids = [...this.wifiPaused];
    this.wifiPaused.clear();
    for (const id of ids) {
      const task = this.getTask(id);
      if (task?.status !== 'paused') continue;
      this.events.log('i', 'Network', '网络已恢复，继续仅 Wi-Fi 下载', `任务 ${id} 自动恢复`);
      this.resume(id);
    }
  }

  private scheduleQueue(): void {
    if (this.settings.onlyWifi) {
      const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
      if (conn?.type === 'cellular') return;
    }
    while (this.activeCount < Math.max(1, this.settings.concurrency) && this.queue.length > 0) {
      const id = this.queue.shift()!;
      const task = this.getTask(id);
      if (!task) continue;
      if (task.status !== 'queued' && task.status !== 'paused' && task.status !== 'running') continue;
      this.activeCount += 1;
      void this.runTask(id);
    }
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    this.scheduleQueue();
  }

  private stopTimer(run: RunState): void {
    if (run.timer !== null) {
      window.clearInterval(run.timer);
      run.timer = null;
    }
  }

  private relativeDir(host: Host, owner: string, repo: string, tag: string): string {
    return `${host}/${sanitizeFilename(owner)}/${sanitizeFilename(repo)}/${sanitizeFilename(tag)}`;
  }

  private async resolveExpectedDigest(
    task: DownloadTask,
    signal?: AbortSignal,
  ): Promise<{ digest?: string; source: DownloadTask['digestSource'] }> {
    if (task.expectedDigest) return { digest: task.expectedDigest, source: task.digestSource || 'digest' };
    if (task.checksumUrl) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CHECKSUM_TIMEOUT_MS);
      const onAbort = () => controller.abort();
      if (signal?.aborted) controller.abort();
      else signal?.addEventListener('abort', onAbort, { once: true });
      try {
        // Never fetch verification metadata through a download mirror:
        // a malicious mirror could serve a tampered file plus a matching checksum.
        const res = await fetch(task.checksumUrl, { signal: controller.signal });
        if (res.ok) {
          const text = await res.text();
          const digest = parseChecksumFile(text, task.assetName);
          if (digest) return { digest, source: 'checksums' };
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        // fall through to no-digest
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
    return { source: 'none' };
  }

  private async runTask(taskId: string): Promise<void> {
    const task = this.getTask(taskId);
    if (!task || task.demo) {
      this.releaseSlot();
      return;
    }
    if (task.downloadDir !== this.settings.downloadDir) {
      this.events.update(taskId, { downloadDir: this.settings.downloadDir });
    }
    this.runningTasks.add(taskId);
    const bridge = getBridge();
    try {
      if (bridge.isDesktop && bridge.downloadStart) {
        await this.runNative(task);
      } else {
        await this.runFetch(task);
      }
    } catch (err) {
      // Unexpected error outside attempt handling
      this.events.update(taskId, {
        status: 'failed',
        speedBps: 0,
        error: '下载失败',
        errorDetail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      const run = this.runs.get(taskId);
      if (run) {
        this.stopTimer(run);
        this.runs.delete(taskId);
      }
      this.completeTaskRun(taskId);
      this.releaseSlot();
    }
  }

  // ---------------------------------------------------------------------------
  // Fetch (web / Capacitor) implementation with Range segments + IDB partials
  // ---------------------------------------------------------------------------
  private async runFetch(task: DownloadTask): Promise<void> {
    const controller = new AbortController();
    this.fetchControllers.set(task.id, controller);
    try {
      await this.runFetchWithSignal(task, controller.signal);
    } finally {
      if (this.fetchControllers.get(task.id) === controller) this.fetchControllers.delete(task.id);
    }
  }

  private async runFetchWithSignal(task: DownloadTask, signal: AbortSignal): Promise<void> {
    const mirrors = this.activeMirrors();
    const pinned = task.requestedMirror && mirrors.some((m) => m.id === task.requestedMirror)
      ? task.requestedMirror
      : this.settings.fixedMirror;
    const route = buildRouteOrder(pinned, mirrors, Math.max(4, mirrors.length));
    let lastError: unknown = null;
    let attempts = 0;
    let expectedResolved = false;

    for (let routeIndex = 0; routeIndex < route.length; routeIndex += 1) {
      const mirror = route[routeIndex];
      let retriedAfterInvalidResume = false;
      attempts += 1;
      this.events.update(task.id, {
        status: 'running',
        startedAt: task.startedAt ?? Date.now(),
        mirrorId: mirror.id,
        mirrorHost: mirror.host,
        mirrorLatency: mirror.latencyMs,
        retries: attempts - 1,
        attempts,
        speedBps: 0,
      });
      this.events.log(
        attempts === 1 ? 'i' : 'w',
        'MirrorPool',
        attempts === 1 ? `${mirror.name} 线路已选用` : `${mirror.name} 线路建立连接（第 ${attempts} 次尝试）`,
        `${mirror.host} · ${mirror.note} · ${mirror.latencyMs} ms`,
      );
      try {
        if (!expectedResolved) {
          const expected = this.settings.autoVerify
            ? await this.resolveExpectedDigest(task, signal)
            : { digest: task.expectedDigest, source: task.digestSource || 'none' };
          expectedResolved = true;
          this.events.update(task.id, { expectedDigest: expected.digest, digestSource: expected.source });
        }
        if (signal.aborted) return;
        const beforeAttempt = this.getTask(task.id);
        if (!beforeAttempt || beforeAttempt.status === 'paused' || beforeAttempt.status === 'cancelled') return;
        await this.attemptWithMirror(task, mirror, false, signal);
        return;
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof RangeUnsupportedError) {
          // re-attempt same mirror as single stream
          try {
            await this.attemptWithMirror(task, mirror, true, signal);
            return;
          } catch (err2) {
            lastError = err2;
          }
        } else if (err instanceof ResumeInvalidError && !retriedAfterInvalidResume) {
          retriedAfterInvalidResume = true;
          this.events.update(task.id, { receivedBytes: 0, percent: 0 });
          try {
            await this.attemptWithMirror(task, mirror, false, signal);
            return;
          } catch (err2) {
            lastError = err2;
          }
        } else {
          lastError = err;
        }
        const current = this.getTask(task.id);
        if (current?.status === 'paused' || current?.status === 'cancelled') return;
        const message = lastError instanceof Error ? lastError.message : String(lastError);
        this.events.log('w', 'MirrorPool', `${mirror.name} 线路失败，切换下一候选`, message);
      }
    }

    if (signal.aborted) return;
    const finalTask = this.getTask(task.id);
    if (!finalTask || finalTask.status === 'paused' || finalTask.status === 'cancelled') return;
    const message = lastError instanceof Error ? lastError.message : '所有线路均失败';
    this.events.update(task.id, {
      status: 'failed',
      speedBps: 0,
      error: '下载失败，已尝试全部候选线路',
      errorDetail: message,
    });
    this.events.log('e', 'DownloadManager', '任务失败，已尝试全部候选线路', `${task.assetName} · ${message}`);
  }

  private async attemptWithMirror(
    task: DownloadTask,
    mirror: Mirror,
    forceSingle = false,
    signal?: AbortSignal,
  ): Promise<void> {
    let existing: PartialRecord | null = null;
    let total = task.totalBytes || 0;
    let rangeSupported = !forceSingle;
    let finalUrl = rewriteUrl(task.assetUrl, mirror.id, this.activeMirrors());

    if (!forceSingle) {
      const probeCtrl = new AbortController();
      const probeTimer = setTimeout(() => probeCtrl.abort(), PROBE_TIMEOUT_MS);
      const onAbort = () => probeCtrl.abort();
      if (signal?.aborted) probeCtrl.abort();
      else signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const probe = await downloadFetch(finalUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          signal: probeCtrl.signal,
        });
        if (probe.status === 206) {
          const cr = probe.headers.get('content-range') || '';
          const m = cr.match(/\/(\d+)$/);
          if (m) total = Number(m[1]);
          rangeSupported = true;
        } else if (probe.status === 200) {
          rangeSupported = false;
          const len = Number(probe.headers.get('content-length'));
          if (Number.isFinite(len) && len > 0) total = len;
        } else if (probe.status === 403 || probe.status === 404 || probe.status >= 500) {
          throw new Error(`HTTP ${probe.status}`);
        }
        try {
          await probe.body?.cancel();
        } catch {
          // ignore
        }
        probeCtrl.abort();
        clearTimeout(probeTimer);
        signal?.removeEventListener('abort', onAbort);
      } catch (err) {
        clearTimeout(probeTimer);
        signal?.removeEventListener('abort', onAbort);
        if (err instanceof TypeError) throw new Error('无法连接下载线路（可能被浏览器跨域策略拦截）');
        throw err;
      }
      if (signal?.aborted) return;
      const current = this.getTask(task.id);
      if (!current || current.status === 'paused' || current.status === 'cancelled') return;
    }

    // Without Range support we cannot append to a partial download; the
    // source must start from byte zero. With Range support, reuse the saved
    // segments only when their total size still matches and either the same
    // mirror wrote them or a trusted digest can validate cross-source bytes.
    if (rangeSupported) {
      existing = await loadPartial(task.id);
      if (existing) {
        const current = this.getTask(task.id);
        const trusted = Boolean(current?.expectedDigest);
        if (!trusted && existing.routeId !== mirror.id) existing = null;
      }
    }
    if (signal?.aborted) return;
    const beforeRun = this.getTask(task.id);
    if (!beforeRun || beforeRun.status === 'paused' || beforeRun.status === 'cancelled') return;
    const segmentCount = rangeSupported && total > 256 * 1024 ? Math.min(8, Math.max(1, this.settings.segments)) : 1;
    const segments = buildSegments(existing, total, segmentCount, rangeSupported);
    const run: RunState = {
      id: task.id,
      segments,
      received: segments.reduce((sum, s) => sum + s.received, 0),
      total,
      paused: false,
      cancelled: false,
      timer: null,
      lastTickAt: Date.now(),
      lastReceived: 0,
      smoothSpeed: 0,
      routeId: mirror.id,
      rangeSupported,
    };
    this.runs.set(task.id, run);
    this.events.update(task.id, { receivedBytes: run.received, totalBytes: total || task.totalBytes, percent: percentOf(run.received, total) });
    this.startTimer(task.id, run);

    const downloadOne = async (seg: SegmentState): Promise<void> => {
      if (seg.done) return;
      if (seg.received >= seg.end - seg.start + 1) {
        seg.done = true;
        return;
      }
      const controller = new AbortController();
      seg.controller = controller;
      const from = seg.start + seg.received;
      const headers: Record<string, string> = {};
      if (rangeSupported) headers.Range = `bytes=${from}-${seg.end}`;
      const res = await downloadFetch(finalUrl, { headers, signal: controller.signal });
      if (rangeSupported && res.status === 416 && from > 0) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new ResumeInvalidError();
      }
      if (!res.ok) {
        if (res.status === 403) throw new Error('线路返回 403（Token 无权限或线路已失效）');
        if (res.status === 404) throw new Error('资产不存在或版本已删除（404）');
        throw new Error(`HTTP ${res.status}`);
      }
      if (res.status === 200 && rangeSupported && from > 0) {
        // Probe reported Range support but this segment got the full body.
        // Abort the multi-segment attempt and retry this mirror as one stream.
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new RangeUnsupportedError();
      }
      if (rangeSupported && res.status === 206 && from > 0) {
        const contentRange = res.headers.get('content-range');
        if (contentRange) {
          const match = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
          if (!match || Number(match[1]) !== from) {
            try { await res.body?.cancel(); } catch { /* ignore */ }
            throw new ResumeInvalidError();
          }
          if (match[3] !== '*' && total > 0 && Number(match[3]) !== total) {
            try { await res.body?.cancel(); } catch { /* ignore */ }
            throw new ResumeInvalidError();
          }
        }
      }
      const readerTarget = seg;
      const reader = res.body?.getReader();
      if (!reader) throw new Error('响应不包含可读取的数据流');
      const windowEnd = rangeSupported ? seg.end : Number.POSITIVE_INFINITY;
      let absolute = seg.start + seg.received;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.length === 0) continue;
        const chunk: Uint8Array = value;
        const take = Math.min(chunk.length, Math.max(0, windowEnd - absolute + 1));
        if (take <= 0) break;
        const part = take === chunk.length ? chunk : chunk.slice(0, take);
        readerTarget.chunks.push(new Blob([part]));
        readerTarget.received += part.length;
        absolute += part.length;
        run.received = run.segments.reduce((sum, s) => sum + s.received, 0);
      }
      readerTarget.done = true;
      if (readerTarget.received >= readerTarget.end - readerTarget.start + 1) {
        readerTarget.done = true;
      }
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
    };

    try {
      if (rangeSupported) {
        await Promise.all(run.segments.map((seg) => downloadOne(seg)));
        if (run.segments.some((s) => s.received < s.end - s.start + 1 || s.received === 0)) {
          if (run.segments.some((s) => !s.done)) throw new Error('分片未完整下载');
        }
      } else {
        const only = run.segments[0];
        only.done = false;
        only.end = Math.max(0, total - 1);
        await downloadOne(only);
      }
    } catch (err) {
      if (run.paused || run.cancelled) return;
      for (const s of run.segments) s.controller?.abort();
      this.stopTimer(run);
      if (err instanceof ResumeInvalidError) {
        await deletePartial(task.id);
        this.events.update(task.id, { receivedBytes: 0, percent: 0 });
        throw err;
      }
      // Keep partial chunks for resume through next mirror or manual pause
      await this.persistRun(task.id, run);
      throw err;
    }

    this.stopTimer(run);
    const complete = rangeSupported
      ? run.segments.every((s) => s.received >= s.end - s.start + 1)
      : run.received >= Math.max(1, total) || total === 0;
    if (!complete && total > 0) {
      await this.persistRun(task.id, run);
      throw new Error('下载未完整完成');
    }
    await this.finishFetch(task, run);
  }

  private startTimer(taskId: string, run: RunState): void {
    run.timer = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0.001, (now - run.lastTickAt) / 1000);
      const delta = run.received - run.lastReceived;
      run.lastTickAt = now;
      run.lastReceived = run.received;
      if (delta <= 0) {
        // 速度为零时不要继续用衰减后的速度计算 ETA，否则剩余时间会无限增长
        run.smoothSpeed = 0;
        this.events.update(taskId, {
          receivedBytes: run.received,
          totalBytes: run.total || undefined,
          percent: percentOf(run.received, run.total),
          speedBps: 0,
          etaSeconds: undefined,
        });
        return;
      }
      const instant = delta / dt;
      run.smoothSpeed = run.smoothSpeed === 0 ? instant : run.smoothSpeed * 0.55 + instant * 0.45;
      const eta = run.total > 0 && run.smoothSpeed > 0 ? Math.max(0, (run.total - run.received) / run.smoothSpeed) : undefined;
      this.events.update(taskId, {
        receivedBytes: run.received,
        totalBytes: run.total || undefined,
        percent: percentOf(run.received, run.total),
        speedBps: run.smoothSpeed,
        etaSeconds: eta,
      });
    }, 500);
  }

  private async persistRun(taskId: string, run: RunState): Promise<void> {
    const segments: PartialSegment[] = run.segments.map((s) => ({
      index: s.index,
      start: s.start,
      end: s.end,
      received: s.received,
      chunks: s.chunks,
    }));
    const record: PartialRecord = {
      taskId,
      totalBytes: run.total,
      segments,
      savedAt: Date.now(),
      routeId: run.routeId,
    };
    try {
      await savePartial(record);
    } catch {
      // ignore partial save errors
    }
  }

  private async finishFetch(task: DownloadTask, run: RunState): Promise<void> {
    const ordered = [...run.segments].sort((a, b) => a.start - b.start);
    const chunks = ordered.flatMap((s) => s.chunks);
    const total = run.total || chunks.reduce((sum, c) => sum + c.size, 0);
    await this.persistRun(task.id, run);
    const keepPartial = await this.finishWithChunks(task, chunks, total);
    if (!keepPartial) await deletePartial(task.id);
  }

  /**
   * 安卓 WebView 在整文件 Blob/base64 校验大文件时容易内存不足闪退；
   * 优先通过原生流式保存并边写边计算 SHA-256，其他平台仍走内存 Blob。
   * 返回 true 表示需要保留本地分片，等待用户稍后继续校验。
   */
  private async finishWithChunks(
    task: DownloadTask,
    chunks: Blob[],
    total: number,
    resumed = false,
    verify = this.settings.autoVerify,
  ): Promise<boolean> {
    const current = this.getTask(task.id);
    if (!current || current.status === 'cancelled') return false;
    const expected = current?.expectedDigest || task.expectedDigest;
    const source = current?.digestSource || task.digestSource || 'none';
    const received = chunks.reduce((sum, c) => sum + c.size, 0) || total;
    this.events.update(task.id, { status: 'verifying', percent: 100, receivedBytes: received, speedBps: 0 });
    this.events.log(
      'i',
      'DownloadManager',
      `${task.assetName} ${resumed ? '重新校验' : '下载完成'}`,
      `${formatMB(received)} · ${verify ? '进入 SHA-256 校验' : '自动校验已关闭'}`,
    );
    const bridge = getBridge();
    const fileName = sanitizeFilename(task.assetName);
    const relativePath = this.relativeDir(task.host, task.owner, task.repo, task.tag);
    let savedPath: string | undefined;
    let savedUri: string | undefined;
    let actualDigest = '';
    let blob: Blob | null = null;
    try {
      if (bridge.saveBlobStream) {
        const saved = await bridge.saveBlobStream({
          fileName,
          relativePath,
          directory: this.settings.downloadDir,
          chunks,
          onProgress: (written) => {
            const latest = this.getTask(task.id);
            if (!latest || latest.status === 'cancelled') return;
            this.events.update(task.id, {
              status: 'verifying',
              receivedBytes: written,
              totalBytes: total || undefined,
              speedBps: 0,
            });
          },
        });
        savedPath = saved.path;
        savedUri = saved.uri;
        actualDigest = saved.digest || '';
      } else {
        blob = new Blob(chunks, { type: 'application/octet-stream' });
        const saved = await bridge.saveBlob({
          fileName,
          relativePath,
          directory: this.settings.downloadDir,
          blob,
        });
        savedPath = saved.path;
        savedUri = saved.path;
      }
      if (verify && expected && !actualDigest) {
        const digestBlob = blob ?? new Blob(chunks, { type: 'application/octet-stream' });
        actualDigest = await sha256OfBlob(digestBlob);
      }
    } catch (err) {
      const latest = this.getTask(task.id);
      if (!latest || latest.status === 'cancelled') {
        if (latest) this.events.update(task.id, { filePath: savedPath, localHandle: savedUri });
        return false;
      }
      this.events.update(task.id, {
        status: 'verify-pending',
        percent: 100,
        receivedBytes: received,
        totalBytes: total || undefined,
        speedBps: 0,
        error: '文件已下载，但保存或校验被中断',
        errorDetail: '本地分片已保留，可点击「继续校验」重试，或删除任务后重新下载。',
        actualDigest: actualDigest || undefined,
        filePath: savedPath,
        localHandle: savedUri,
      });
      this.events.log('e', 'Verify', '校验中断，已保留待校验分片', `${task.assetName} · ${err instanceof Error ? err.message : String(err)}`);
      return true;
    }
    const latest = this.getTask(task.id);
    if (!latest || latest.status === 'cancelled') {
      // Save completed just as the user cancelled/deleted the task. Record the
      // path so remove() can clean it instead of orphaning the file.
      if (latest) this.events.update(task.id, { filePath: savedPath, localHandle: savedUri });
      return false;
    }
    let pass = true;
    let reason = '无校验源';
    if (verify && expected) {
      const result = verifyDigest(expected, actualDigest);
      pass = result.pass;
      reason = result.reason;
    }
    const verified = Boolean(verify && expected && pass);

    if (!verify || passed(pass, expected)) {
      this.events.update(task.id, {
        status: 'completed',
        percent: 100,
        speedBps: 0,
        finishedAt: Date.now(),
        expectedDigest: expected,
        actualDigest: actualDigest || undefined,
        digestSource: source,
        verified,
        error: undefined,
        errorDetail: undefined,
        filePath: savedPath,
        localHandle: savedUri,
        etaSeconds: 0,
        notificationSent: true,
      });
      this.events.log(
        'i',
        'Verify',
        verify
          ? (expected ? 'SHA-256 校验通过' : '未找到可用校验源，已标记为「无校验源」')
          : '自动校验已关闭，文件已保存',
        `${task.assetName} · ${verify ? (expected ? reason : '继续保存并完成下载') : '未校验'}`,
      );
      if (this.settings.downloadNotifications) {
        this.events.notify('下载完成', `${task.owner}/${task.repo} · ${task.assetName}`, task.id);
      }
      const openTarget = savedUri ?? savedPath;
      if (verified && this.settings.autoInstallApk && task.platform === 'android' && /\.(apk|aab)$/i.test(task.assetName) && openTarget) {
        try {
          if (bridge.openFile) await bridge.openFile(openTarget, task.assetName);
          else if (bridge.shareFile && savedPath) await bridge.shareFile(savedPath);
        } catch {
          // ignore install prompt errors
        }
      }
    } else {
      this.events.update(task.id, {
        status: 'verify-failed',
        percent: 100,
        speedBps: 0,
        finishedAt: Date.now(),
        expectedDigest: expected,
        actualDigest,
        digestSource: source,
        verified: false,
        error: '校验失败 · 摘要不一致',
        errorDetail: 'SHA-256 校验失败，文件已保留，可重新下载。',
        filePath: savedPath,
        localHandle: savedUri,
      });
      this.events.log('e', 'Verify', 'SHA-256 校验失败，已保留文件', `${task.assetName} · 预期 ${short(expected)} · 实际 ${short(actualDigest)}`);
      if (this.settings.downloadNotifications) {
        this.events.notify('校验失败', `${task.owner}/${task.repo} · ${task.assetName}`, task.id);
      }
    }
    return false;
  }

  /** 从本地保存的分片继续校验（安卓待校验状态、以及校验中断后的重试入口）。 */
  verifyPending(taskId: string): void {
    const task = this.getTask(taskId);
    if (!task || task.demo || task.status !== 'verify-pending' || this.pendingVerifies.has(taskId)) return;
    void this.runVerifyPending(taskId);
  }

  private async runVerifyPending(taskId: string): Promise<void> {
    const task = this.getTask(taskId);
    if (!task || task.demo || task.status !== 'verify-pending') return;
    this.pendingVerifies.add(taskId);
    try {
      const partial = await loadPartial(taskId);
      const fresh = this.getTask(taskId);
      if (!fresh || fresh.status !== 'verify-pending') return;
      const ordered = partial
        ? [...partial.segments].sort((a, b) => a.start - b.start).filter((s) => s.chunks && s.chunks.length > 0)
        : [];
      if (ordered.length === 0) {
        this.events.update(taskId, {
          status: 'failed',
          speedBps: 0,
          error: '待校验分片不存在',
          errorDetail: '本地分片已丢失，请重新下载。',
        });
        this.events.log('e', 'Verify', '待校验分片不存在', `${task.assetName} · 请重新下载`);
        return;
      }
      const chunks = ordered.flatMap((s) => s.chunks);
      const received = chunks.reduce((sum, c) => sum + c.size, 0);
      const total = partial?.totalBytes || received;
      if (total > 0 && received < total) {
        this.events.log('i', 'Verify', `${task.assetName} 待校验分片未完整，继续下载`, `${formatMB(received)} / ${formatMB(total)}`);
        this.events.update(taskId, { status: 'queued', error: undefined, errorDetail: undefined, speedBps: 0 });
        this.queue.push(taskId);
        this.scheduleQueue();
        return;
      }
      const keepPartial = await this.finishWithChunks(fresh, chunks, total, true, true);
      if (!keepPartial) await deletePartial(taskId);
    } catch (err) {
      const latest = this.getTask(taskId);
      if (latest && latest.status !== 'cancelled') {
        this.events.update(taskId, {
          status: 'verify-pending',
          speedBps: 0,
          error: '继续校验失败',
          errorDetail: err instanceof Error ? err.message : String(err),
        });
        this.events.log('e', 'Verify', '继续校验失败', `${task.assetName} · ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      this.pendingVerifies.delete(taskId);
    }
  }

  // ---------------------------------------------------------------------------
  // Desktop shell (Tauri) delegated downloads (streaming to disk, Range resume)
  // ---------------------------------------------------------------------------
  private async runNative(task: DownloadTask): Promise<void> {
    const bridge = getBridge();
    if (!bridge.isDesktop || !bridge.downloadStart) {
      await this.runFetch(task);
      return;
    }
    const mirrors = this.activeMirrors();
    const pinned = task.requestedMirror && mirrors.some((m) => m.id === task.requestedMirror)
      ? task.requestedMirror
      : this.settings.fixedMirror;
    const route = buildRouteOrder(pinned, mirrors, Math.max(4, mirrors.length));
    let lastError = '所有线路均失败';
    let attempts = 0;
    let retriedFromZero = false;
    for (let pass = 0; pass < 2; pass += 1) {
      let resumeInvalid = false;
      for (const mirror of route) {
        const currentTask = this.getTask(task.id);
        const previousMirror = currentTask?.mirrorId;
        if (
          currentTask?.status === 'paused'
          || currentTask?.status === 'cancelled'
          || this.nativeCancelling.has(task.id)
        ) return;
        attempts += 1;
        this.events.update(task.id, {
          status: 'running',
          startedAt: task.startedAt ?? Date.now(),
          mirrorId: mirror.id,
          mirrorHost: mirror.host,
          mirrorLatency: mirror.latencyMs,
          retries: attempts - 1,
          attempts,
          speedBps: 0,
        });
        try {
          const url = rewriteUrl(task.assetUrl, mirror.id, mirrors);
          const fileName = sanitizeFilename(task.assetName);
          const relativePath = this.relativeDir(task.host, task.owner, task.repo, task.tag);
          const current = this.getTask(task.id);
          let expected = current?.expectedDigest;
          const event = await this.callNativeDownload({
            taskId: task.id,
            url,
            fileName,
            directory: this.settings.downloadDir,
            relativePath,
            resume: !retriedFromZero
              && (current?.receivedBytes ?? 0) > 0
              && (Boolean(current?.expectedDigest) || previousMirror === mirror.id),
          });
          const received = event.received ?? event.total ?? task.totalBytes;
          const total = event.total ?? task.totalBytes;
          let actualDigest = event.digest || '';
          let verified = false;
          let status: TaskStatus = 'completed';
          let error: string | undefined;
          let errorDetail: string | undefined;
          if (this.settings.autoVerify && expected) {
            const result = verifyDigest(expected, actualDigest);
            verified = result.pass;
            if (!result.pass) {
              status = 'verify-failed';
              error = '校验失败 · 摘要不一致';
              errorDetail = 'SHA-256 校验失败，文件已保留，可重新下载。';
            }
          } else if (this.settings.autoVerify && task.checksumUrl) {
            // Renderer couldn't pre-resolve; fetch the checksum directly (never via a mirror).
            const controller = new AbortController();
            this.fetchControllers.set(task.id, controller);
            let resolvedDigest: string | undefined;
            try {
              const resolved = await this.resolveExpectedDigest(
                { ...task, expectedDigest: undefined },
                controller.signal,
              );
              resolvedDigest = resolved.digest;
            } catch {
              // no digest source
            } finally {
              if (this.fetchControllers.get(task.id) === controller) {
                this.fetchControllers.delete(task.id);
              }
            }
            if (resolvedDigest) {
              expected = resolvedDigest;
              const result = verifyDigest(resolvedDigest, actualDigest);
              verified = result.pass;
              this.events.update(task.id, { expectedDigest: resolvedDigest, digestSource: 'checksums' });
              if (!result.pass) {
                status = 'verify-failed';
                error = '校验失败 · 摘要不一致';
                errorDetail = 'SHA-256 校验失败，文件已保留，可重新下载。';
              }
            }
          }
          const latest = this.getTask(task.id);
          if (!latest || latest.status === 'paused' || latest.status === 'cancelled') return;
          this.events.update(task.id, {
            status,
            percent: 100,
            receivedBytes: received,
            totalBytes: total,
            speedBps: 0,
            finishedAt: Date.now(),
            expectedDigest: expected,
            actualDigest: actualDigest || undefined,
            verified,
            error,
            errorDetail,
            filePath: event.filePath,
            localHandle: event.filePath,
            etaSeconds: 0,
            notificationSent: true,
          });
          this.events.log(
            status === 'completed' ? 'i' : 'e',
            'Verify',
            status === 'completed'
              ? (!this.settings.autoVerify
                ? '自动校验已关闭，文件已保存'
                : expected ? 'SHA-256 校验通过' : '下载完成（无校验源）')
              : 'SHA-256 校验失败，已保留文件',
            task.assetName,
          );
          if (this.settings.downloadNotifications) {
            this.events.notify(status === 'completed' ? '下载完成' : '校验失败', `${task.owner}/${task.repo} · ${task.assetName}`, task.id);
          }
          return;
        } catch (err) {
          const current = this.getTask(task.id);
          if (current?.status === 'paused' || current?.status === 'cancelled') return;
          const message = err instanceof Error ? err.message : String(err);
          const statusCode = (err as Error & { statusCode?: number }).statusCode;
          if (statusCode === 416 || /续传位置已失效|服务器续传范围无效|服务器续传内容已变化/.test(message)) resumeInvalid = true;
          lastError = message;
          this.events.log('w', 'MirrorPool', `${mirror.name} 线路失败，切换下一候选`, lastError);
        }
      }
      if (!retriedFromZero && resumeInvalid) {
        retriedFromZero = true;
        this.events.update(task.id, { receivedBytes: 0, percent: 0 });
        this.events.log('w', 'DownloadManager', '续传位置失效，改为从头下载', task.assetName);
        continue;
      }
      break;
    }
    this.events.update(task.id, { status: 'failed', speedBps: 0, error: '下载失败，已尝试全部候选线路', errorDetail: lastError });
    this.events.log('e', 'DownloadManager', '任务失败，已尝试全部候选线路', `${task.assetName} · ${lastError}`);
  }

  private callNativeDownload(options: Parameters<NonNullable<ReturnType<typeof getBridge>['downloadStart']>>[0]): Promise<NativeDownloadEvent> {
    const bridge = getBridge();
    return new Promise((resolve, reject) => {
      this.nativeWaiters.set(options.taskId, (ev) => {
        if (ev.type === 'progress') {
          this.events.update(options.taskId, {
            receivedBytes: ev.received,
            totalBytes: ev.total,
            percent: percentOf(ev.received ?? 0, ev.total ?? 0),
            speedBps: ev.speedBps ?? 0,
            etaSeconds: ev.speedBps && ev.total && ev.received !== undefined ? Math.max(0, (ev.total - ev.received) / ev.speedBps) : undefined,
          });
          return;
        }
        if (ev.type === 'paused') {
          if (this.nativeCancelling.has(options.taskId)) {
            this.events.update(options.taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
            void deletePartial(options.taskId);
            this.nativeCancelling.delete(options.taskId);
            reject(new Error('已取消'));
            this.nativeWaiters.delete(options.taskId);
            return;
          }
          const patch: Partial<DownloadTask> = { status: 'paused', speedBps: 0 };
          if (ev.received !== undefined) patch.receivedBytes = ev.received;
          if (ev.total !== undefined) patch.totalBytes = ev.total;
          this.events.update(options.taskId, patch);
          this.events.log('i', 'DownloadManager', '任务已暂停', `任务 ${options.taskId} · 已保存未完成文件`);
          reject(new Error('__paused__'));
          this.nativeWaiters.delete(options.taskId);
          return;
        }
        if (ev.type === 'done') {
          this.nativeCancelling.delete(options.taskId);
          resolve(ev);
          this.nativeWaiters.delete(options.taskId);
          return;
        }
        if (ev.type === 'cancelled') {
          this.nativeCancelling.delete(options.taskId);
          this.events.update(options.taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
          void deletePartial(options.taskId);
          this.events.log('w', 'DownloadManager', '任务已取消', `任务 ${options.taskId} · 清理未完成文件`);
          reject(new Error('已取消'));
          this.nativeWaiters.delete(options.taskId);
          return;
        }
        if (ev.type === 'error') {
          if (this.nativeCancelling.has(options.taskId)) {
            this.nativeCancelling.delete(options.taskId);
            this.events.update(options.taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
            void deletePartial(options.taskId);
            reject(new Error('已取消'));
            this.nativeWaiters.delete(options.taskId);
            return;
          }
          const error = new Error(ev.message || '主进程下载失败') as Error & { statusCode?: number };
          error.statusCode = ev.statusCode;
          reject(error);
          this.nativeWaiters.delete(options.taskId);
        }
      });
      bridge.downloadStart?.(options).catch((err) => {
        this.nativeWaiters.delete(options.taskId);
        if (this.nativeCancelling.has(options.taskId)) {
          this.nativeCancelling.delete(options.taskId);
          this.events.update(options.taskId, { status: 'cancelled', speedBps: 0, receivedBytes: 0, percent: 0 });
          void deletePartial(options.taskId);
          reject(new Error('已取消'));
        } else {
          reject(err);
        }
      });
    });
  }

  private handleNativeIdle(ev: NativeDownloadEvent): void {
    if (ev.type === 'progress') {
      this.events.update(ev.taskId, {
        receivedBytes: ev.received,
        totalBytes: ev.total,
        percent: percentOf(ev.received ?? 0, ev.total ?? 0),
        speedBps: ev.speedBps ?? 0,
      });
    }
  }
}

function passed(pass: boolean, expected?: string): boolean {
  return !expected || pass;
}

function short(hex?: string): string {
  if (!hex) return '—';
  return `${hex.slice(0, 8)}…${hex.slice(-6)}`;
}

function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}


function buildSegments(existing: PartialRecord | null, total: number, segmentCount: number, rangeSupported: boolean): SegmentState[] {
  const usable = existing && existing.totalBytes === total ? existing : null;
  if (!rangeSupported || total <= 0 || segmentCount <= 1) {
    const prev = usable?.segments?.find((s) => s.start === 0);
    if (prev && prev.end === Math.max(0, total - 1) && prev.received < total) {
      return [
        {
          index: 0,
          start: 0,
          end: Math.max(0, total - 1),
          received: prev.received,
          chunks: [...prev.chunks],
          done: false,
        },
      ];
    }
    return [{ index: 0, start: 0, end: Math.max(0, total - 1), received: 0, chunks: [], done: false }];
  }
  const count = usable && usable.segments.length > 1 ? usable.segments.length : segmentCount;
  const segSize = Math.ceil(total / count);
  const segments: SegmentState[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = i * segSize;
    const end = Math.min(total - 1, (i + 1) * segSize - 1);
    if (start > end) break;
    const prev = usable?.segments?.find((s) => s.start === start && s.end === end);
    const received = prev ? Math.min(prev.received, end - start + 1) : 0;
    segments.push({
      index: i,
      start,
      end,
      received,
      chunks: prev ? [...prev.chunks] : [],
      done: false,
    });
  }
  return segments;
}

export function createEngine(events: EngineEvents, settings: Settings, getTask: (id: string) => DownloadTask | undefined): DownloadEngine {
  return new DownloadEngine(events, settings, getTask);
}

export function mirrorLabelFor(id?: string, mirrors: Mirror[] = DEFAULT_MIRRORS): Mirror {
  return mirrorById(id, mirrors);
}
