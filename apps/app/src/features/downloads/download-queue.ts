import { ProgressBroadcaster, subscribeRouteView } from '@/managers/performance-manager';

/** One app-wide admission queue. Feature owners still validate and atomically install their data. */
export type DownloadKind =
  | 'core'
  | 'module'
  | 'images'
  | 'ecg'
  | 'skin'
  | 'ocr'
  | 'speech'
  | 'model'
  | 'document'
  | 'app';
export type DownloadPhase =
  | 'queued'
  | 'downloading'
  | 'retrying'
  | 'verifying'
  | 'installing'
  | 'completed'
  | 'failed'
  | 'cancelling'
  | 'cancelled'
  | 'interrupted'
  /** Held by the person: nothing moves, the bytes already received are kept for «Продолжить». */
  | 'paused';

export interface DownloadResume {
  readonly kind:
    | 'reference-images'
    | 'ecg-package'
    | 'skin-pack'
    | 'ocr-language-pack'
    | 'speech'
    | 'semantic-model';
  readonly id: string;
  readonly version: string;
}

export interface DownloadDescriptor {
  /** Stable logical edition, not a URL, filename from a patient, or a native task id. */
  readonly id: string;
  readonly kind: DownloadKind;
  readonly title: string;
  readonly totalBytes?: number | null;
  readonly resume?: DownloadResume;
}

export interface DownloadTask extends DownloadDescriptor {
  readonly state: DownloadPhase;
  readonly downloadedBytes: number;
  readonly totalBytes: number | null;
  readonly completedFiles: number | null;
  readonly totalFiles: number | null;
  readonly attempt: number;
  readonly retryAt: number | null;
  readonly errorMessage: string | null;
  readonly canCancel: boolean;
  readonly canRetry: boolean;
  readonly updatedAt: number;
}

export interface DownloadContext {
  readonly id: string;
  readonly signal: AbortSignal;
  progress(
    downloadedBytes: number,
    totalBytes: number | null,
    completedFiles?: number,
    totalFiles?: number,
  ): void;
  phase(state: 'queued' | 'downloading' | 'verifying' | 'installing', cancellable?: boolean): void;
}

interface Controls {
  readonly cancel?: () => Promise<unknown> | void;
  readonly retry?: () => Promise<unknown> | void;
}
interface Entry {
  view: DownloadTask;
  controls: Controls;
  controller?: AbortController;
  promise?: Promise<unknown>;
  cancellation?: Promise<void>;
}
interface Transfer {
  readonly jobId: string;
  readonly key: string;
  readonly signal: AbortSignal;
  readonly start: () => void;
  readonly requiresNetwork: boolean;
  readonly abort: () => void;
  /** Stops a running attempt without failing its job; the transfer waits for «Продолжить». */
  interrupt?: () => void;
}
interface Persistence {
  load(): string | null;
  save(value: string): void;
}

const TERMINAL = new Set<DownloadPhase>(['completed', 'failed', 'cancelled', 'interrupted']);
const KINDS = new Set<DownloadKind>([
  'core',
  'module',
  'images',
  'ecg',
  'skin',
  'ocr',
  'speech',
  'model',
  'document',
  'app',
]);
const PHASES = new Set<DownloadPhase>([
  ...TERMINAL,
  'queued',
  'downloading',
  'retrying',
  'verifying',
  'installing',
  'cancelling',
  'paused',
]);
/** Only module downloads can be paused: they are the long, resumable, multi-file transfers. */
const PAUSABLE_KINDS = new Set<DownloadKind>(['module']);
const MAX_HISTORY = 100;
const MAX_RESTORED_TASKS = 2_000;
const isAbort = (cause: unknown): boolean => cause instanceof Error && cause.name === 'AbortError';
const abortError = (): DOMException => new DOMException('Загрузка отменена.', 'AbortError');
const bytesOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 8e12
    ? value
    : null;
const safeText = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  Array.from(value).every((character) => character.charCodeAt(0) >= 32);

const TITLE_LABEL_MAX = 180;
const hasNoControlCharacters = (value: string): boolean =>
  Array.from(value).every((character) => character.charCodeAt(0) >= 32);
/**
 * The title is a display label only: identity is `id`/`kind`, so a long document title must not
 * make a download invalid. Reject only empty or control-character titles; clip the label.
 */
export function downloadDisplayTitle(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || !hasNoControlCharacters(value)) {
    return null;
  }
  const characters = Array.from(value);
  if (characters.length <= TITLE_LABEL_MAX) return value;
  const head = characters.slice(0, TITLE_LABEL_MAX - 1).join('');
  // Cut at the last word boundary unless that would drop more than a quarter of the label.
  const boundary = head.search(/\s\S*$/u);
  const clipped = boundary >= (TITLE_LABEL_MAX * 3) / 4 ? head.slice(0, boundary) : head;
  return `${clipped.replace(/[\s,;:.([{–—-]+$/u, '')}…`;
}

export function isDownloadActive(task: Pick<DownloadTask, 'state'>): boolean {
  return !TERMINAL.has(task.state);
}
export function isDownloadDismissible(task: Pick<DownloadTask, 'state'>): boolean {
  return TERMINAL.has(task.state);
}

function parseSemver(value: string): readonly [number, number, number] | null {
  const match = /\bv?(\d+)\.(\d+)\.(\d+)\b/u.exec(value);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return [major, minor, patch];
}

function compareSemver(
  left: readonly [number, number, number],
  right: readonly [number, number, number],
): number {
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * True when a failed or interrupted app-update task targets a version already installed (or older),
 * so an upgrade never leaves a stale previous-version update failure stuck in the queue.
 */
export function isStaleAppUpdateTask(
  task: Pick<DownloadTask, 'id' | 'kind' | 'title' | 'state'>,
  currentAppVersion?: string,
): boolean {
  if (task.kind !== 'app') return false;
  if (task.state !== 'failed' && task.state !== 'interrupted') return false;
  if (!currentAppVersion) return false;
  const current = parseSemver(currentAppVersion);
  if (!current) return false;
  const target = parseSemver(task.id) ?? parseSemver(task.title);
  return target !== null && compareSemver(target, current) <= 0;
}
export function downloadTaskFraction(task: DownloadTask): number | null {
  if (task.state === 'completed') return 1;
  const fraction =
    task.totalBytes && task.totalBytes > 0
      ? task.downloadedBytes / task.totalBytes
      : task.totalFiles && task.totalFiles > 0 && task.completedFiles !== null
        ? task.completedFiles / task.totalFiles
        : null;
  // Bytes reaching 100% is NOT installation. Keep a real, named verification/commit phase.
  return fraction === null ? null : Math.max(0, Math.min(0.99, fraction));
}
export function aggregateDownloadFraction(tasks: readonly DownloadTask[]): number | null {
  const active = tasks.filter(isDownloadActive);
  if (active.length === 0 || active.some((task) => !task.totalBytes)) return null;
  const total = active.reduce((sum, task) => sum + (task.totalBytes ?? 0), 0);
  return total > 0
    ? active.reduce(
        (sum, task) => sum + (downloadTaskFraction(task) ?? 0) * (task.totalBytes ?? 0),
        0,
      ) / total
    : null;
}

/** No global storage, timers, UI, native SDK or automatic network activity in this class. */
export class DownloadQueue {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private readonly viewBroadcaster = new ProgressBroadcaster();
  private readonly waiting: Transfer[] = [];
  private readonly active = new Set<Transfer>();
  private readonly activeKeys = new Set<string>();
  private online = true;
  private paused = false;
  /**
   * «Скачать сейчас»: these module downloads run first and every other module download waits,
   * keeping its received bytes, until the last of them ends; then the queue goes on in its order.
   */
  private readonly priority = new Set<string>();
  private persistenceError: string | null = null;
  private lastSaved = 0;
  private progressTimer: ReturnType<typeof setTimeout> | undefined;
  private batchDepth = 0;
  private pendingEmit = false;
  private pendingDurable = false;

  private flushBatchEmit(): void {
    if (!this.pendingEmit) return;
    const durable = this.pendingDurable;
    this.pendingEmit = false;
    this.pendingDurable = false;
    this.emit(durable);
  }

  public batch<T>(fn: () => T): T {
    this.batchDepth += 1;
    try {
      return fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0) this.flushBatchEmit();
    }
  }

  public constructor(
    private readonly limit = 3,
    private readonly persistence?: Persistence,
    private readonly currentAppVersion?: string,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid download concurrency.');
    this.restore();
  }
  public list(): readonly DownloadTask[] {
    return [...this.entries.values()].map((entry) => entry.view);
  }
  public get(id: string): DownloadTask | undefined {
    return this.entries.get(id)?.view;
  }
  public getStorageError(): string | null {
    return this.persistenceError;
  }
  public get activeTransfers(): number {
    return this.active.size;
  }
  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  public subscribeProgress(listener: () => void): () => void {
    return this.viewBroadcaster.subscribe(listener);
  }
  public subscribeView(listener: () => void): () => void {
    return subscribeRouteView((sync) => this.viewBroadcaster.subscribe(sync), listener);
  }
  public setOnline(value: boolean): void {
    this.online = value;
    this.drain();
    this.emit(false);
  }
  public isOnline(): boolean {
    return this.online;
  }
  /** Pause holds every module download; the choice survives a reload (it is part of the journal). */
  public isPaused(): boolean {
    return this.paused;
  }
  /** At least one module download exists that a pause would hold, or the queue is already paused. */
  public canPause(): boolean {
    return this.paused || this.hasHoldableWork();
  }
  public setPaused(value: boolean): void {
    this.batch(() => this.applyPaused(value));
  }

  private applyPaused(value: boolean): void {
    if (this.paused === value) return;
    this.paused = value;
    if (value) {
      for (const transfer of this.active) {
        if (this.isHeld(transfer.jobId)) transfer.interrupt?.();
      }
    }
    for (const entry of this.entries.values()) {
      if (!PAUSABLE_KINDS.has(entry.view.kind) || this.priority.has(entry.view.id)) continue;
      if (value) {
        if (entry.view.state === 'queued' || entry.view.state === 'downloading')
          this.update(entry, { state: 'paused', retryAt: null }, false);
      } else if (entry.view.state === 'paused') {
        this.update(entry, { state: 'queued', retryAt: null }, false);
      }
    }
    if (!value) {
      this.drain();
      for (const entry of this.entries.values()) this.refreshTransferPhase(entry.view.id);
    }
    this.emit(true);
  }
  /** Downloads «Скачать сейчас» put first; empty while the queue runs in its own order. */
  public priorityIds(): ReadonlySet<string> {
    return this.priority;
  }
  /** A waiting module download that «Скачать сейчас» can move ahead of the others. */
  public canPrioritize(id: string): boolean {
    const entry = this.entries.get(id);
    return (
      entry !== undefined &&
      PAUSABLE_KINDS.has(entry.view.kind) &&
      !this.priority.has(id) &&
      ['queued', 'retrying', 'paused'].includes(entry.view.state)
    );
  }
  /**
   * Runs these module downloads before every other one, even while the queue is paused: the others'
   * running transfers stop (their bytes are kept, as with «Пауза») and continue in their previous
   * order once the last prioritized download ends.
   */
  public prioritize(ids: readonly string[]): void {
    this.batch(() => this.applyPriority(ids));
  }

  private applyPriority(ids: readonly string[]): void {
    const chosen = ids.filter((id) => {
      const entry = this.entries.get(id);
      return entry && PAUSABLE_KINDS.has(entry.view.kind) && !TERMINAL.has(entry.view.state);
    });
    if (chosen.length === 0) return;
    const previousPriority = [...this.priority];
    this.priority.clear();
    for (const id of chosen) this.priority.add(id);
    // Their waiting transfers go to the head of the line, the rest keep their order behind them.
    const first = this.waiting.filter((transfer) => this.priority.has(transfer.jobId));
    const rest = this.waiting.filter((transfer) => !this.priority.has(transfer.jobId));
    this.waiting.splice(0, this.waiting.length, ...first, ...rest);
    for (const transfer of this.active) {
      if (this.isHeld(transfer.jobId)) transfer.interrupt?.();
    }
    for (const id of new Set([...chosen, ...previousPriority])) {
      const entry = this.entries.get(id);
      if (entry)
        this.update(
          entry,
          entry.view.state === 'paused' && this.priority.has(id) ? { state: 'queued' } : {},
          false,
          true,
        );
      this.refreshTransferPhase(id);
    }
    this.drain();
    this.emit(true);
  }
  /** A module download that is not finished: waiting, moving, paused or cut by a reload. */
  private hasHoldableWork(): boolean {
    return [...this.entries.values()].some(
      (entry) =>
        PAUSABLE_KINDS.has(entry.view.kind) &&
        !['completed', 'cancelled', 'failed'].includes(entry.view.state),
    );
  }
  private isHeld(jobId: string): boolean {
    const entry = this.entries.get(jobId);
    if (entry === undefined || !PAUSABLE_KINDS.has(entry.view.kind)) return false;
    if (this.priority.has(jobId)) return false;
    return this.paused || this.priority.size > 0;
  }

  private create(descriptor: DownloadDescriptor, controls: Controls): Entry {
    const title = downloadDisplayTitle(descriptor.title);
    if (!safeText(descriptor.id, 512) || title === null || !KINDS.has(descriptor.kind)) {
      throw new Error('Invalid download descriptor.');
    }
    const entry: Entry = {
      view: {
        ...descriptor,
        title,
        state: 'queued',
        downloadedBytes: 0,
        totalBytes: descriptor.totalBytes ?? null,
        completedFiles: null,
        totalFiles: null,
        attempt: 0,
        retryAt: null,
        errorMessage: null,
        canCancel: true,
        canRetry: false,
        updatedAt: Date.now(),
      },
      controls,
    };
    this.entries.set(descriptor.id, entry);
    return entry;
  }
  private update(entry: Entry, patch: Partial<DownloadTask>, durable = true, force = false): void {
    const next = { ...entry.view, ...patch, updatedAt: Date.now() };
    // A held module download shows «на паузе» whatever its owner reports while it waits.
    if (
      this.paused &&
      PAUSABLE_KINDS.has(next.kind) &&
      !this.priority.has(next.id) &&
      (next.state === 'queued' || next.state === 'downloading')
    )
      next.state = 'paused';
    const before = entry.view;
    if (
      !force &&
      next.state === before.state &&
      Object.keys(patch).every((key) => {
        const field = key as keyof DownloadTask;
        return next[field] === before[field];
      })
    )
      return;
    entry.view = next;
    const priorityEnded =
      TERMINAL.has(next.state) && this.priority.delete(next.id) && this.priority.size === 0;
    if (!durable && next.state === before.state) {
      if (this.batchDepth > 0) this.emit(false);
      else
        this.progressTimer ??= setTimeout(() => {
          this.progressTimer = undefined;
          this.emit(false);
        }, 250);
    } else this.emit(durable);
    if (priorityEnded) this.releaseHeld();
  }
  /** The last prioritized download ended: the others go on from where they stopped. */
  private releaseHeld(): void {
    this.drain();
    for (const entry of this.entries.values()) this.refreshTransferPhase(entry.view.id);
  }

  public run<T>(
    descriptor: DownloadDescriptor,
    operation: (context: DownloadContext) => Promise<T>,
    options: {
      readonly signal?: AbortSignal;
      /** Full feature operation, never a transport-only replay that could bypass validation. */
      readonly retry?: () => Promise<unknown> | void;
    } = {},
  ): Promise<T> {
    const previous = this.entries.get(descriptor.id);
    if (previous?.promise) return previous.promise as Promise<T>;
    if (previous?.cancellation)
      return previous.cancellation.then(() => this.run(descriptor, operation, options));
    const controller = new AbortController();
    const entry = this.create(descriptor, { ...(options.retry ? { retry: options.retry } : {}) });
    entry.controller = controller;
    const onAbort = (): void => {
      // An atomic commit cannot be interrupted safely. Its observed result wins a late cancel.
      if (entry.view.canCancel) controller.abort();
    };
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener('abort', onAbort, { once: true });
    const context: DownloadContext = {
      id: descriptor.id,
      signal: controller.signal,
      progress: (downloadedBytes, totalBytes, completedFiles, totalFiles) =>
        this.update(
          entry,
          {
            downloadedBytes: bytesOrNull(downloadedBytes) ?? 0,
            totalBytes: bytesOrNull(totalBytes),
            ...(completedFiles === undefined ? {} : { completedFiles }),
            ...(totalFiles === undefined ? {} : { totalFiles }),
          },
          false,
        ),
      phase: (state, cancellable = state !== 'installing') => {
        controller.signal.throwIfAborted();
        this.update(entry, { state, retryAt: null, canCancel: cancellable });
      },
    };
    const promise = Promise.resolve()
      .then(async () => {
        try {
          controller.signal.throwIfAborted();
          const result = await operation(context);
          if (entry.view.state !== 'installing') controller.signal.throwIfAborted();
          this.update(entry, {
            state: 'completed',
            canCancel: false,
            canRetry: false,
            retryAt: null,
          });
          return result;
        } catch (cause) {
          this.update(entry, {
            state: isAbort(cause) ? 'cancelled' : 'failed',
            canCancel: false,
            canRetry: Boolean(entry.controls.retry),
            retryAt: null,
            errorMessage: isAbort(cause) ? null : 'Не удалось завершить загрузку или проверку.',
          });
          throw cause;
        }
      })
      .finally(() => {
        options.signal?.removeEventListener('abort', onAbort);
        delete entry.promise;
        delete entry.controller;
        this.emit(true);
      });
    entry.promise = promise;
    this.emit(true);
    return promise;
  }

  /** Existing content installer remains the authoritative owner of validation and installation. */
  public observe(
    descriptor: DownloadDescriptor,
    patch: Partial<DownloadTask>,
    controls: Controls,
  ): void {
    const existing = this.entries.get(descriptor.id);
    const entry = existing ?? this.create(descriptor, controls);
    entry.controls = controls;
    const state = patch.state ?? entry.view.state;
    this.update(
      entry,
      {
        ...patch,
        title: downloadDisplayTitle(descriptor.title) ?? entry.view.title,
        state: entry.cancellation ? 'cancelling' : state,
        canCancel:
          !entry.cancellation &&
          Boolean(controls.cancel) &&
          !TERMINAL.has(state) &&
          state !== 'installing',
        canRetry:
          Boolean(controls.retry) &&
          (state === 'failed' || state === 'cancelled' || state === 'interrupted'),
      },
      !existing || state !== entry.view.state,
      !existing,
    );
  }

  public progress(id: string, downloadedBytes: number, totalBytes: number | null): void {
    const entry = this.entries.get(id);
    if (entry && !TERMINAL.has(entry.view.state))
      this.update(
        entry,
        {
          downloadedBytes: bytesOrNull(downloadedBytes) ?? 0,
          totalBytes: bytesOrNull(totalBytes),
        },
        false,
      );
  }

  public retrying(id: string, attempt: number, delayMs: number): void {
    const entry = this.entries.get(id);
    if (entry && !entry.controller?.signal.aborted && !entry.cancellation) {
      this.update(entry, { state: 'retrying', attempt, retryAt: Date.now() + delayMs });
    }
  }

  /** Every transport attempt acquires here; retry backoff and parent jobs hold no transfer slot. */
  public transfer<T>(
    jobId: string,
    key: string,
    signal: AbortSignal,
    /** `attempt` is aborted by a pause: a pausable operation passes it on to its transport. */
    operation: (attempt: AbortSignal) => Promise<T>,
    requiresNetwork = true,
  ): Promise<T> {
    if (signal.aborted) return Promise.reject(abortError());
    return new Promise<T>((resolve, reject) => {
      const transfer: Transfer = {
        jobId,
        key,
        signal,
        requiresNetwork,
        abort: () => {
          const index = this.waiting.indexOf(transfer);
          if (index < 0) return; // An active transport must settle its own real cancellation first.
          this.waiting.splice(index, 1);
          signal.removeEventListener('abort', transfer.abort);
          reject(abortError());
          this.refreshTransferPhase(jobId);
          this.drain();
        },
        start: () => {
          this.active.add(transfer);
          this.activeKeys.add(key);
          this.refreshTransferPhase(jobId);
          const attempt = new AbortController();
          const forward = (): void => attempt.abort();
          signal.addEventListener('abort', forward, { once: true });
          let interrupted = false;
          transfer.interrupt = () => {
            interrupted = true;
            attempt.abort();
          };
          void Promise.resolve()
            .then(() => {
              signal.throwIfAborted();
              return operation(attempt.signal);
            })
            .then(
              (value) => ({ ok: true as const, value }),
              (error: unknown) => ({ ok: false as const, error }),
            )
            .then((outcome) => {
              this.active.delete(transfer);
              this.activeKeys.delete(key);
              signal.removeEventListener('abort', forward);
              delete transfer.interrupt;
              if (interrupted && !outcome.ok && !signal.aborted) {
                // Paused, not failed: the transport kept its partial bytes. Wait at the head of the
                // line; «Продолжить» starts the same operation again, which resumes from them.
                this.waiting.unshift(transfer);
                this.refreshTransferPhase(jobId);
                this.drain();
                return;
              }
              signal.removeEventListener('abort', transfer.abort);
              this.refreshTransferPhase(jobId);
              this.drain();
              if (outcome.ok) resolve(outcome.value);
              else reject(outcome.error);
            });
        },
      };
      signal.addEventListener('abort', transfer.abort, { once: true });
      this.waiting.push(transfer);
      this.refreshTransferPhase(jobId);
      this.drain();
    });
  }
  private drain(): void {
    while (this.active.size < this.limit) {
      const index = this.waiting.findIndex(
        (item) =>
          (!item.requiresNetwork || this.online) &&
          !this.activeKeys.has(item.key) &&
          !this.isHeld(item.jobId),
      );
      if (index < 0) return;
      const [next] = this.waiting.splice(index, 1);
      if (next) next.start();
    }
  }
  private refreshTransferPhase(id: string): void {
    const entry = this.entries.get(id);
    if (
      !entry ||
      TERMINAL.has(entry.view.state) ||
      entry.cancellation ||
      ['verifying', 'installing', 'cancelling'].includes(entry.view.state)
    )
      return;
    if ([...this.active].some((item) => item.jobId === id))
      this.update(entry, { state: 'downloading', retryAt: null });
    else if (this.waiting.some((item) => item.jobId === id))
      this.update(entry, { state: 'queued', retryAt: null });
  }

  public cancel(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.resolve();
    if (entry.cancellation) return entry.cancellation;
    if (!entry.view.canCancel) return Promise.resolve();
    this.update(entry, { state: 'cancelling', canCancel: false });
    entry.controller?.abort();
    const cancellation = Promise.resolve()
      .then(async () => {
        await entry.controls.cancel?.();
        // Consuming a rejected owner here is intentional: the caller still receives its rejection.
        await entry.promise?.then(
          () => undefined,
          (cause: unknown) => {
            if (!isAbort(cause)) throw cause;
          },
        );
        this.update(entry, {
          state: 'cancelled',
          canRetry: Boolean(entry.controls.retry),
          errorMessage: null,
          retryAt: null,
        });
      })
      .catch((cause: unknown) => {
        this.update(entry, {
          state: 'failed',
          errorMessage: 'Не удалось подтвердить отмену загрузки.',
          canRetry: false,
        });
        throw cause;
      })
      .finally(() => {
        delete entry.cancellation;
      });
    entry.cancellation = cancellation;
    return cancellation;
  }
  public async cancelAll(): Promise<void> {
    const cancellable = this.list().filter((task) => task.canCancel);
    if (cancellable.length === 0) return;
    // Coalesce both the synchronous transition to `cancelling` and the async settlement storm so
    // cancelling ~870 queued tasks emits twice instead of thousands of times.
    this.batchDepth += 1;
    let results: PromiseSettledResult<void>[];
    try {
      const promises = cancellable.map((task) => this.cancel(task.id));
      this.batchDepth -= 1;
      if (this.batchDepth === 0) this.flushBatchEmit();
      this.batchDepth += 1;
      results = await Promise.allSettled(promises);
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0) this.flushBatchEmit();
    }
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length)
      throw new AggregateError(
        failures.map((failure) => failure.reason),
        'Не все загрузки удалось отменить.',
      );
  }
  public async wait(id: string): Promise<DownloadTask | undefined> {
    const entry = this.entries.get(id);
    // The operation's caller owns its rejection. A lifecycle waiter reads the terminal snapshot.
    await entry?.promise?.then(
      () => undefined,
      () => undefined,
    );
    return entry?.view;
  }
  public async retry(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry?.view.canRetry || !entry.controls.retry)
      throw new Error('Откройте соответствующий раздел для повторной загрузки.');
    if (entry.cancellation) await entry.cancellation;
    await entry.promise?.then(
      () => undefined,
      () => undefined,
    );
    await entry.controls.retry();
  }
  public async retryFailed(): Promise<void> {
    const results = await Promise.allSettled(
      this.list()
        .filter((task) => task.canRetry && ['failed', 'interrupted'].includes(task.state))
        .map((task) => this.retry(task.id)),
    );
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length)
      throw new AggregateError(
        failures.map((failure) => failure.reason),
        'Некоторые загрузки не завершены.',
      );
  }
  public dismiss(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.promise || entry.cancellation || !TERMINAL.has(entry.view.state)) {
      return false;
    }
    this.entries.delete(id);
    this.emit(true);
    return true;
  }
  public clearAttention(): number {
    let removed = 0;
    for (const [id, entry] of this.entries) {
      if (
        (entry.view.state === 'failed' || entry.view.state === 'interrupted') &&
        !entry.promise &&
        !entry.cancellation
      ) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this.emit(true);
    return removed;
  }
  public pruneStaleFailures(currentAppVersion = this.currentAppVersion): number {
    let removed = 0;
    for (const [id, entry] of this.entries) {
      if (entry.promise || entry.cancellation) continue;
      const view = entry.view;
      const staleApp =
        isStaleAppUpdateTask(view, currentAppVersion) ||
        (view.kind === 'app' &&
          (view.state === 'failed' || view.state === 'interrupted') &&
          !entry.controls.retry &&
          !view.resume);
      if (staleApp) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this.emit(true);
    return removed;
  }
  public clearFinished(): void {
    for (const [id, entry] of this.entries)
      if (
        ['completed', 'cancelled'].includes(entry.view.state) &&
        !entry.promise &&
        !entry.cancellation
      )
        this.entries.delete(id);
    this.emit(true);
  }
  public setRestorer(id: string, restore: () => Promise<unknown>): void {
    const entry = this.entries.get(id);
    if (!entry || !['interrupted', 'failed', 'cancelled'].includes(entry.view.state)) return;
    entry.controls = { retry: restore };
    this.update(entry, { canRetry: true });
  }
  public rejectRestoration(id: string): void {
    const entry = this.entries.get(id);
    if (entry)
      this.update(entry, {
        state: 'failed',
        canCancel: false,
        canRetry: false,
        errorMessage: 'Эта версия больше недоступна. Выберите загрузку в соответствующем разделе.',
      });
  }
  private emit(durable: boolean): void {
    if (this.batchDepth > 0) {
      this.pendingEmit = true;
      if (durable) this.pendingDurable = true;
      return;
    }
    if (this.progressTimer !== undefined) {
      clearTimeout(this.progressTimer);
      this.progressTimer = undefined;
    }
    // A pause holds module downloads. With none left to hold (all done, failed or cancelled) it
    // ends by itself, so the next download the person starts is not silently held.
    if (this.paused && !this.hasHoldableWork()) this.paused = false;
    const history = [...this.entries.entries()].filter(
      ([, entry]) =>
        TERMINAL.has(entry.view.state) &&
        entry.view.state !== 'interrupted' &&
        !entry.promise &&
        !entry.cancellation,
    );
    for (const [id] of history.slice(0, Math.max(0, history.length - MAX_HISTORY)))
      this.entries.delete(id);
    if (this.persistence && (durable || Date.now() - this.lastSaved >= 1_000)) {
      try {
        this.persistence.save(
          JSON.stringify({ version: 1, paused: this.paused, tasks: this.list() }),
        );
        this.lastSaved = Date.now();
        this.persistenceError = null;
      } catch {
        this.persistenceError =
          'Очередь работает, но её состояние не удалось сохранить для следующего запуска.';
      }
    }
    this.viewBroadcaster.request();
    for (const listener of this.listeners) listener();
  }
  private restore(): void {
    if (!this.persistence) return;
    try {
      const raw = this.persistence.load();
      if (!raw) return;
      const value: unknown = JSON.parse(raw);
      if (
        !value ||
        typeof value !== 'object' ||
        !('version' in value) ||
        value.version !== 1 ||
        !('tasks' in value) ||
        !Array.isArray(value.tasks)
      )
        throw new Error('Invalid journal.');
      this.paused = 'paused' in value && value.paused === true;
      let pruned = false;
      for (const item of value.tasks.slice(0, MAX_RESTORED_TASKS)) {
        const displayTitle = downloadDisplayTitle(item?.title);
        if (
          !item ||
          typeof item !== 'object' ||
          !safeText(item.id, 512) ||
          displayTitle === null ||
          !KINDS.has(item.kind) ||
          !PHASES.has(item.state)
        )
          continue;
        const resume = item.resume;
        const safeResume: DownloadResume | undefined =
          resume &&
          typeof resume === 'object' &&
          [
            'reference-images',
            'ecg-package',
            'skin-pack',
            'ocr-language-pack',
            'speech',
            'semantic-model',
          ].includes(resume.kind) &&
          safeText(resume.id, 256) &&
          safeText(resume.version, 200)
            ? { kind: resume.kind, id: resume.id, version: resume.version }
            : undefined;
        const state: DownloadPhase = TERMINAL.has(item.state) ? item.state : 'interrupted';
        // Drop stale app-update failures/interruptions (previous/current version or unretryable
        // after restart) and any restored `failed` task without a `resume` recipe, which has no
        // automatic recovery path after a reload.
        if (
          isStaleAppUpdateTask(
            { id: item.id, kind: item.kind, title: displayTitle, state },
            this.currentAppVersion,
          ) ||
          (item.kind === 'app' && (state === 'failed' || state === 'interrupted') && !safeResume) ||
          (state === 'failed' && !safeResume)
        ) {
          pruned = true;
          continue;
        }
        const descriptor: DownloadDescriptor = {
          id: item.id,
          kind: item.kind,
          title: item.title,
          ...(safeResume ? { resume: safeResume } : {}),
        };
        const entry = this.create(descriptor, {});
        entry.view = {
          ...entry.view,
          state,
          downloadedBytes: bytesOrNull(item.downloadedBytes) ?? 0,
          totalBytes: bytesOrNull(item.totalBytes),
          completedFiles: bytesOrNull(item.completedFiles),
          totalFiles: bytesOrNull(item.totalFiles),
          canCancel: false,
          canRetry: false,
          updatedAt: bytesOrNull(item.updatedAt) ?? Date.now(),
          errorMessage:
            state === 'interrupted' ? 'Восстанавливаем состояние после перезапуска.' : null,
        };
      }
      if (pruned) {
        if (this.paused && !this.hasHoldableWork()) this.paused = false;
        try {
          this.persistence.save(
            JSON.stringify({ version: 1, paused: this.paused, tasks: this.list() }),
          );
          this.lastSaved = Date.now();
        } catch {
          this.persistenceError =
            'Очередь работает, но её состояние не удалось сохранить для следующего запуска.';
        }
      }
    } catch {
      this.persistenceError =
        'Сохранённая очередь повреждена или недоступна. Установленные данные не изменены.';
    }
  }
}
