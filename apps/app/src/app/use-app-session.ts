import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import type { MedicalCore } from '@localmed/contracts';
import { createEffect, createSignal, onCleanup, onMount, untrack } from 'solid-js';
import { toast } from 'solid-sonner';
import { showWebUpdate, UPDATE_TOAST_ID } from '@/app/AppNotifications';
import { afterBootReveal } from '@/app/boot-surface';
import { BULK_INSTALL_RECONNECT_GAP_MS } from '@/app/reconnect-pacer';
import { countPublishedCatalogModules } from '@/app/root-view';
import { createBrowserCore, readInstalledModuleDocument } from '@/composition/create-browser-core';
import { warmDeferredModuleStores } from '@/composition/deferred-module-store';
import {
  type InitializedMedicalCore,
  initializeMedicalCore,
  swapMedicalCore,
} from '@/composition/medical-core-lifecycle';
import { getModuleShelf } from '@/composition/module-shelf';
import { RetirableMedicalCore } from '@/composition/retirable-medical-core';
import {
  cancelQueuedAndroidApkDownload,
  startQueuedAndroidApkDownload,
} from '@/features/downloads/native-apk-download';
import type { InstalledMountProgress } from '@/features/modules/browser-module-runtime';
import { recordInstallPhase } from '@/features/modules/install-timing';
import { onboardingOnScreen } from '@/features/onboarding/onboarding-state';
import { WorkerSearchMedicalCore } from '@/features/search/WorkerSearchMedicalCore';
import {
  grantCoreDownloadConsent,
  isCoreDownloadConsented,
  isCoreStartHeld,
  whenCoreStartReleased,
} from '@/features/setup/setup-state';
import { backgroundManager } from '@/managers/background-manager';
import { activeProfile, profileHidesNavigation } from '@/state/app-profile';
import {
  APP_UPDATE_READY_EVENT,
  type AppUpdateProgress,
  type AppUpdateReadyDetail,
  type AvailableApkUpdate,
  activateAppUpdate,
  appUpdateVersionFromWorker,
  checkNativeApkUpdate,
  checkWebAppUpdate,
  pendingWebUpdate,
} from '@/state/app-update';
import { notifyContentChanged } from '@/state/content-events';
import { getMemoryPolicy, installMemoryBudgetWatch } from '@/state/memory-budget';
import {
  type ApkTaskStatus,
  getAndroidApkTaskStatus,
  getLatestAndroidApkTaskStatus,
  installAndroidApk,
  watchAndroidApkTasks,
} from '@/state/native-update';
import { dueReminderNotes, loadPatientNotes, PATIENT_NOTES_EVENT } from '@/state/patient-notes';
import {
  coreServesInstalledSet,
  publishCoreDataVersion,
  readInstalledDataVersion,
} from '@/state/search-data-version';
import { installTakeoverListener } from '@/state/tab-takeover';
import { installUiFeedback } from '@/state/ui-feedback';

const SLOW_BOOT_DELAY_MS = 10_000;
const APP_UPDATE_MIN_CHECK_MS = 650;
const APP_UPDATE_UP_TO_DATE_VISIBLE_MS = 2_800;

type ModuleRuntimeService = typeof import('@/features/modules/module-runtime-service');

const FINISHED_INSTALL_STATES: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);
type ContentModuleRuntime = ReturnType<ModuleRuntimeService['getContentModuleRuntime']>;

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function scheduleIdle<T>(work: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = (): void => {
      void work().then(resolve, reject);
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(run, { timeout: 1000 });
    } else {
      setTimeout(run, 0);
    }
  });
}

function sameApkUpdate(
  left: AvailableApkUpdate | undefined,
  right: AvailableApkUpdate | undefined,
): boolean {
  return (
    left?.version === right?.version &&
    left?.url === right?.url &&
    left?.expectedSha256 === right?.expectedSha256 &&
    left?.expectedBytes === right?.expectedBytes
  );
}

type AppSession = ReturnType<typeof createAppSession>;
type AppSessionHost = {
  readonly session: AppSession;
  readonly listeners: Set<() => void>;
};
type AppSessionWindow = Window & { minimedAppSession?: AppSessionHost };

function parentSession(): AppSessionHost | undefined {
  if (
    window.parent === window ||
    !new URLSearchParams(window.location.search).has('minimed-floating')
  ) {
    return undefined;
  }
  try {
    return (window.parent as AppSessionWindow).minimedAppSession;
  } catch (cause) {
    // This app can be visited inside a third-party iframe as well.
    if (!(cause instanceof DOMException) || cause.name !== 'SecurityError') throw cause;
    return undefined;
  }
}

export function useAppSession(updatePanelOpen: () => boolean): AppSession {
  const parent = parentSession();
  if (parent) {
    const [revision, setRevision] = createSignal(0);
    const refresh = () => setRevision((previous) => previous + 1);
    parent.listeners.add(refresh);
    onCleanup(() => parent.listeners.delete(refresh));
    const tracked =
      <T>(read: () => T) =>
      () => {
        revision();
        return read();
      };
    const session = parent.session;
    return {
      ...session,
      ready: tracked(session.ready),
      searchCore: tracked(session.searchCore),
      error: tracked(session.error),
      installedProgress: tracked(session.installedProgress),
      coreProgress: tracked(session.coreProgress),
      coreDownloading: tracked(session.coreDownloading),
      coreDownloadRequired: tracked(session.coreDownloadRequired),
      coreDownloadDeferred: tracked(session.coreDownloadDeferred),
      coreWaitingForNetwork: tracked(session.coreWaitingForNetwork),
      coreWaitingForOtherTab: tracked(session.coreWaitingForOtherTab),
      stagedModuleReader: tracked(session.stagedModuleReader),
    };
  }

  const session = createAppSession(updatePanelOpen);
  if (window === window.parent) {
    const host: AppSessionHost = { session, listeners: new Set() };
    const owner = window as AppSessionWindow;
    owner.minimedAppSession = host;
    // A frame has a different Solid runtime. Relay changes without opening another OPFS owner.
    createEffect(() => {
      session.ready();
      session.searchCore();
      session.error();
      session.installedProgress();
      session.coreProgress();
      session.coreDownloading();
      session.coreDownloadRequired();
      session.coreDownloadDeferred();
      session.coreWaitingForNetwork();
      session.coreWaitingForOtherTab();
      untrack(() => {
        for (const listener of host.listeners) listener();
      });
    });
    onCleanup(() => {
      if (owner.minimedAppSession === host) delete owner.minimedAppSession;
      host.listeners.clear();
    });
  }
  return session;
}

const INSTALLED_MODULES_STORAGE_KEY = 'localmed.installed-modules.v1';
const PENDING_MODULE_INSTALLS_STORAGE_KEY = 'minimed.pending-module-installs.v1';

/** Reads the installed module count from localStorage without parsing the 10 MB full catalog. */
function readCachedInstalledModuleCount(): number {
  try {
    const raw = window.localStorage.getItem(INSTALLED_MODULES_STORAGE_KEY);
    if (!raw) return 0;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !('entries' in parsed)) return 0;
    const entries = (parsed as { readonly entries?: unknown }).entries;
    if (!Array.isArray(entries)) return 0;
    return entries.filter(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        'active' in entry &&
        (entry as { readonly active?: unknown }).active != null,
    ).length;
  } catch {
    return 0;
  }
}

/** True only when an interrupted download queue needs the full module catalog at startup. */
function hasPendingModuleInstallsAtStartup(): boolean {
  try {
    const raw = window.localStorage.getItem(PENDING_MODULE_INSTALLS_STORAGE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

function createAppSession(updatePanelOpen: () => boolean) {
  const isNativeShell = Capacitor.getPlatform() !== 'web';
  const [ready, setReady] = createSignal<InitializedMedicalCore>();
  const [error, setError] = createSignal<string>();
  const [coreDownloadRequired, setCoreDownloadRequired] = createSignal(false);
  const [coreDownloading, setCoreDownloading] = createSignal(false);
  const [coreProgress, setCoreProgress] = createSignal<{
    readonly loaded: number;
    readonly total: number;
    readonly phase?: 'downloading' | 'verifying' | 'installing';
  }>();
  const [installedProgress, setInstalledProgress] = createSignal<InstalledMountProgress>();
  let beginCoreDownload: (() => void) | undefined;
  // The download was asked for while the device is offline: it begins when the network returns.
  const [coreWaitingForNetwork, setCoreWaitingForNetwork] = createSignal(false);
  const untilOnline = async (): Promise<void> => {
    if (navigator.onLine !== false) return;
    setCoreWaitingForNetwork(true);
    await new Promise<void>((resolve) =>
      window.addEventListener('online', () => resolve(), { once: true }),
    );
    setCoreWaitingForNetwork(false);
  };
  // True only while a metered connection holds the first core download for the user's tap.
  const [coreDownloadDeferred, setCoreDownloadDeferred] = createSignal(false);
  const downloadCore = (): void => {
    // The person asked for it: later launches continue without asking again.
    grantCoreDownloadConsent();
    setCoreDownloadDeferred(false);
    setCoreDownloading(true);
    beginCoreDownload?.();
  };
  const [bootSlow, setBootSlow] = createSignal(false);
  const [coreWaitingForOtherTab, setCoreWaitingForOtherTab] = createSignal(false);
  // True only while a missing core's download is held back for the onboarding: nothing runs then.
  const [coreWaitingToStart, setCoreWaitingToStart] = createSignal(false);
  const [availableModuleCount, setAvailableModuleCount] = createSignal(0);
  const [downloadedModuleCount, setDownloadedModuleCount] = createSignal(0);
  const [dueReminderCount, setDueReminderCount] = createSignal(0);
  const [appUpdateWorker, setAppUpdateWorker] = createSignal<ServiceWorker>();
  const [availableApk, setAvailableApk] = createSignal<AvailableApkUpdate>();
  const [appUpdating, setAppUpdating] = createSignal(false);
  const [appUpdateChecking, setAppUpdateChecking] = createSignal(false);
  const [appUpdateUpToDate, setAppUpdateUpToDate] = createSignal(false);
  const [appUpdateProgress, setAppUpdateProgress] = createSignal<AppUpdateProgress>();
  const [appUpdateError, setAppUpdateError] = createSignal<string>();
  const [apkTask, setApkTask] = createSignal<ApkTaskStatus>();
  const [searchCore, setSearchCore] = createSignal<WorkerSearchMedicalCore>();

  let coreToClose: MedicalCore | undefined;
  let moduleRuntimeService: ModuleRuntimeService | undefined;
  let unsubscribeInstalledModules: (() => void) | undefined;
  let unsubscribeModuleRuntime: (() => void) | undefined;
  let unsubscribeRecoveredInstalls: (() => void) | undefined;
  let stopButtonHaptics: (() => void) | undefined;
  let stopTakeoverListener: (() => void) | undefined;
  let bootTimer: ReturnType<typeof setTimeout> | undefined;
  let reminderTimer: ReturnType<typeof setInterval> | undefined;
  let updateFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
  let apkTaskListener: PluginListenerHandle | undefined;
  let observedApkTaskId: string | undefined;
  let disposed = false;

  // A new web build was installed in the background: say so once, quietly. On the web it applies
  // itself when the page is next hidden (state/app-update.ts), so the notice only offers «now»;
  // the APK build waits for «Обновить» here or in Settings.
  createEffect(() => {
    if (updatePanelOpen()) toast.dismiss(UPDATE_TOAST_ID);
  });
  let announcedUpdateWorker: ServiceWorker | undefined;
  let activateAnnouncedUpdate: () => void = () => undefined;
  const handleAppUpdate = (event: Event): void => {
    const { worker } = (event as CustomEvent<AppUpdateReadyDetail>).detail;
    setAppUpdateWorker(worker);
    setAppUpdateUpToDate(false);
    if (announcedUpdateWorker === worker) return;
    announcedUpdateWorker = worker;
    if (updatePanelOpen() || onboardingOnScreen()) return;
    if (Capacitor.getPlatform() === 'web') {
      showWebUpdate(() => activateAnnouncedUpdate());
      return;
    }
    toast('Доступно обновление', {
      id: UPDATE_TOAST_ID,
      duration: profileHidesNavigation(activeProfile()) ? Number.POSITIVE_INFINITY : 12_000,
      action: { label: 'Обновить', onClick: () => activateAnnouncedUpdate() },
    });
  };

  const describeUpdateError = (cause: unknown, fallback: string): string =>
    cause instanceof Error ? cause.message : fallback;

  const describeApkTaskError = (status: ApkTaskStatus): string => {
    switch (status.errorCode) {
      case 'checksum_mismatch':
        return 'Контрольная сумма обновления не совпала.';
      case 'size_mismatch':
        return 'Размер обновления не совпал с ожидаемым.';
      case 'cancelled':
        return 'Загрузка обновления отменена.';
      case 'interrupted':
      case 'download_failed':
        return 'Загрузка была прервана. Нажмите «Обновить», чтобы продолжить.';
      case 'insufficient_storage':
        return 'Недостаточно места для обновления.';
      default:
        return 'Не удалось загрузить обновление.';
    }
  };

  const applyApkTaskStatus = (status: ApkTaskStatus): void => {
    if (observedApkTaskId && status.taskId !== observedApkTaskId) return;
    setApkTask(status);
    switch (status.state) {
      case 'downloading':
        setAppUpdating(true);
        setAppUpdateProgress({
          phase: 'download',
          loaded: status.downloadedBytes,
          total: status.totalBytes,
        });
        return;
      case 'verifying':
        setAppUpdating(true);
        setAppUpdateProgress({
          phase: 'verifying',
          loaded: status.downloadedBytes,
          total: status.totalBytes,
        });
        return;
      case 'ready':
        setAppUpdating(false);
        setAppUpdateProgress({
          phase: 'ready',
          loaded: status.downloadedBytes,
          total: status.totalBytes,
        });
        return;
      case 'failed':
      case 'cancelled':
        setAppUpdating(false);
        setAppUpdateProgress(undefined);
        setAppUpdateError(describeApkTaskError(status));
    }
  };

  const observeApkTask = async (taskId: string): Promise<void> => {
    observedApkTaskId = taskId;
    await apkTaskListener?.remove();
    apkTaskListener = await watchAndroidApkTasks(applyApkTaskStatus);
    applyApkTaskStatus(await getAndroidApkTaskStatus(taskId));
  };

  const refreshApkTask = (): void => {
    if (document.visibilityState !== 'visible' || !observedApkTaskId) return;
    void getAndroidApkTaskStatus(observedApkTaskId)
      .then(applyApkTaskStatus)
      .catch(() => undefined);
  };

  const recoverApkTask = (update: AvailableApkUpdate): void => {
    if (observedApkTaskId || Capacitor.getPlatform() !== 'android') return;
    void getLatestAndroidApkTaskStatus({
      url: update.url,
      releaseVersion: update.version,
      ...(update.expectedSha256 ? { expectedSha256: update.expectedSha256 } : {}),
      ...(update.expectedBytes ? { expectedBytes: update.expectedBytes } : {}),
    })
      .then((task) => {
        if (disposed || !task || !sameApkUpdate(availableApk(), update)) return;
        const observation = observeApkTask(task.taskId);
        if (task.state === 'downloading' || task.state === 'verifying') {
          void startQueuedAndroidApkDownload(
            {
              url: update.url,
              releaseVersion: update.version,
              ...(update.expectedSha256 ? { expectedSha256: update.expectedSha256 } : {}),
              ...(update.expectedBytes ? { expectedBytes: update.expectedBytes } : {}),
            },
            observeApkTask,
            task,
          ).catch(() => setAppUpdateError('Не удалось восстановить загрузку обновления.'));
        }
        return observation;
      })
      .catch(() => undefined);
  };

  const setNextAvailableApk = (update: AvailableApkUpdate | undefined): void => {
    if (!sameApkUpdate(availableApk(), update)) {
      observedApkTaskId = undefined;
      setApkTask(undefined);
      setAppUpdateProgress(undefined);
      void apkTaskListener?.remove();
      apkTaskListener = undefined;
    }
    setAvailableApk(update);
    if (update) recoverApkTask(update);
  };

  const showUpToDateFeedback = (): void => {
    if (updateFeedbackTimer) clearTimeout(updateFeedbackTimer);
    setAppUpdateUpToDate(true);
    updateFeedbackTimer = setTimeout(() => {
      updateFeedbackTimer = undefined;
      setAppUpdateUpToDate(false);
    }, APP_UPDATE_UP_TO_DATE_VISIBLE_MS);
  };

  const checkAvailableUpdate = (): void => {
    if (appUpdateChecking() || appUpdating()) return;
    const startedAt = performance.now();
    if (updateFeedbackTimer) {
      clearTimeout(updateFeedbackTimer);
      updateFeedbackTimer = undefined;
    }
    setAppUpdateUpToDate(false);
    setAppUpdateChecking(true);
    setAppUpdateError();
    const pending =
      Capacitor.getPlatform() === 'android'
        ? checkNativeApkUpdate().then((update) => {
            setNextAvailableApk(update ?? undefined);
            return Boolean(update);
          })
        : checkWebAppUpdate();
    void pending
      .then((available) => {
        if (!available && !appUpdateWorker() && !availableApk()) showUpToDateFeedback();
      })
      .catch((cause: unknown) => {
        setAppUpdateUpToDate(false);
        setAppUpdateError(describeUpdateError(cause, 'Не удалось проверить обновление.'));
      })
      .finally(async () => {
        await delay(APP_UPDATE_MIN_CHECK_MS - (performance.now() - startedAt));
        setAppUpdateChecking(false);
      });
  };

  const activateAvailableUpdate = (): void => {
    if (appUpdating()) return;
    const task = apkTask();
    if (task?.state === 'downloading' || task?.state === 'verifying') {
      applyApkTaskStatus(task);
      return;
    }
    setAppUpdateUpToDate(false);
    setAppUpdating(true);
    setAppUpdateProgress(undefined);
    setAppUpdateError();
    const apkUrl = availableApk()?.url;
    if (apkUrl) {
      if (task?.state === 'ready') {
        setAppUpdateProgress({ phase: 'install' });
        void installAndroidApk(task.taskId)
          .catch((cause: unknown) => {
            setAppUpdateError(describeUpdateError(cause, 'Не удалось открыть установщик.'));
          })
          .finally(() => {
            setAppUpdating(false);
            setAppUpdateProgress({
              phase: 'ready',
              loaded: task.downloadedBytes,
              total: task.totalBytes,
            });
          });
        return;
      }
      const available = availableApk();
      if (!available) return;
      setAppUpdateProgress({
        phase: 'download',
        loaded: 0,
        total: available.expectedBytes ?? null,
      });
      void startQueuedAndroidApkDownload(
        {
          url: apkUrl,
          releaseVersion: available.version,
          ...(available.expectedSha256 ? { expectedSha256: available.expectedSha256 } : {}),
          ...(available.expectedBytes ? { expectedBytes: available.expectedBytes } : {}),
        },
        observeApkTask,
      ).catch((cause: unknown) => {
        setAppUpdateError(describeUpdateError(cause, 'Не удалось загрузить обновление.'));
        setAppUpdating(false);
        setAppUpdateProgress(undefined);
      });
      return;
    }
    const worker = appUpdateWorker();
    if (worker) {
      setAppUpdateProgress({ phase: 'activate' });
      activateAppUpdate(worker);
      return;
    }
    setAppUpdating(false);
    setAppUpdateProgress(undefined);
  };

  activateAnnouncedUpdate = activateAvailableUpdate;

  const cancelAvailableUpdate = (): void => {
    const update = availableApk();
    if (!update) return;
    void cancelQueuedAndroidApkDownload({
      url: update.url,
      releaseVersion: update.version,
      ...(update.expectedSha256 ? { expectedSha256: update.expectedSha256 } : {}),
    }).catch((cause: unknown) =>
      setAppUpdateError(describeUpdateError(cause, 'Не удалось отменить загрузку обновления.')),
    );
  };

  const createSessionCore = async (onDiscoveryReady?: () => void) =>
    new RetirableMedicalCore(
      await createBrowserCore(
        {
          requestDownload: async (resuming) => {
            // The first launch's onboarding introduces the app before anything is downloaded.
            if (isCoreStartHeld()) {
              setCoreWaitingToStart(true);
              try {
                await whenCoreStartReleased();
              } finally {
                setCoreWaitingToStart(false);
              }
            }
            return new Promise<void>((resolve, reject) => {
              if (ready()) {
                reject(
                  new Error(
                    'Установленная основная база больше не доступна. Перезапустите приложение для повторной загрузки.',
                  ),
                );
                return;
              }
              setCoreDownloadRequired(true);
              if (resuming || isCoreDownloadConsented()) {
                setCoreDownloading(true);
                void untilOnline().then(resolve);
              } else {
                setCoreDownloadDeferred(true);
                beginCoreDownload = () => void untilOnline().then(resolve);
              }
            });
          },
          onProgress: setCoreProgress,
          onModuleProgress: setInstalledProgress,
          onWaitingForOtherTab: setCoreWaitingForOtherTab,
        },
        onDiscoveryReady,
      ),
    );

  let servesBaseOnly = false;
  let baseAttachmentVersion: string | undefined;

  function warmModuleFiles(): void {
    // Only high-RAM desktops warm every shelf shard and large OPFS module in the background;
    // phones and constrained/minimal tiers open modules strictly on demand inside the RAM budget.
    if (!getMemoryPolicy().eagerWarmModules) return;
    void Promise.resolve(getModuleShelf()?.warm())
      .then(() => warmDeferredModuleStores())
      .catch((cause: unknown) => {
        console.warn('Module files were not opened ahead of the first query.', cause);
      });
  }

  const reconnectInstalledModules = async (contentChanged: boolean): Promise<void> => {
    const current = ready();
    if (!current) throw new Error('Локальный поиск ещё не готов.');
    // The installed set the next core is built from; saved searches are labelled with it once
    // that core is the one searching, never earlier.
    const dataVersion = readInstalledDataVersion();
    const attachingDiscovery = servesBaseOnly;
    if (attachingDiscovery) baseAttachmentVersion = dataVersion;
    const reloadStartedAt = performance.now();
    await swapMedicalCore(current, createSessionCore, (candidate) => {
      if (disposed) {
        void candidate.core.close().catch((cause: unknown) => {
          console.warn('Unable to close the unused MedicalCore instance.', cause);
        });
        return;
      }
      recordInstallPhase('core-reload-open', reloadStartedAt);
      // Publish the new core before the previous one closes: readers must never be handed a core
      // that is shutting down («DB has been closed» right after an install).
      const previousSearchCore = searchCore();
      const nextSearchCore = new WorkerSearchMedicalCore(candidate.core);
      publishCoreDataVersion(dataVersion);
      servesBaseOnly = false;
      setSearchCore(nextSearchCore);
      coreToClose = candidate.core;
      setReady(candidate);
      if (previousSearchCore) void previousSearchCore.close();
      if (attachingDiscovery) {
        performance.mark('minimed:installed-search-ready');
      } else {
        void scheduleIdle(() => candidate.core.warmUp?.() ?? Promise.resolve()).catch(
          (cause: unknown) => {
            console.warn('Search indexes were not prepared after the core reload.', cause);
          },
        );
      }
    }).finally(() => setInstalledProgress(undefined));
    if (disposed) return;
    // The data version names the installed set the new core serves; the install e2e waits on it.
    recordInstallPhase('core-reload', reloadStartedAt, { dataVersion });
    setDownloadedModuleCount(
      moduleRuntimeService?.peekContentModuleRuntime()?.listInstalled().length ?? 0,
    );
    if (contentChanged) notifyContentChanged();
  };

  let reconnecting: Promise<void> | undefined;
  let reconnectRequested = false;
  let contentChangedWhileConnecting = false;
  const requestInstalledModules = (contentChanged: boolean): Promise<void> => {
    if (reconnecting && servesBaseOnly && baseAttachmentVersion === readInstalledDataVersion()) {
      return reconnecting;
    }
    if (!contentChanged && !reconnecting && ready() && !servesBaseOnly && coreServesInstalledSet())
      return Promise.resolve();
    reconnectRequested = true;
    contentChangedWhileConnecting ||= contentChanged;
    if (!ready() || disposed) return Promise.resolve();
    if (reconnecting) return reconnecting;
    reconnecting = (async () => {
      while (reconnectRequested && !disposed) {
        reconnectRequested = false;
        const changed = contentChangedWhileConnecting;
        contentChangedWhileConnecting = false;
        if (changed || servesBaseOnly || !coreServesInstalledSet())
          await reconnectInstalledModules(changed);
      }
    })().finally(() => {
      reconnecting = undefined;
      baseAttachmentVersion = undefined;
    });
    return reconnecting;
  };
  const connectInstalledModules = (): Promise<void> => requestInstalledModules(true);
  const ensureInstalledModules = (): Promise<void> =>
    servesBaseOnly || !coreServesInstalledSet()
      ? requestInstalledModules(false)
      : Promise.resolve();

  const refreshDueReminders = (): void => {
    setDueReminderCount(dueReminderNotes(loadPatientNotes()).length);
  };

  let stopMemoryBudgetWatch: (() => void) | undefined;
  let stopReminderVisibility: (() => void) | undefined;

  const syncReminderTimer = (): void => {
    const shouldPoll =
      backgroundManager.visible() &&
      loadPatientNotes().notes.some((note) => note.reminder?.completedAt === null);
    if (shouldPoll && reminderTimer === undefined) {
      reminderTimer = setInterval(refreshDueReminders, 30_000);
    } else if (!shouldPoll && reminderTimer !== undefined) {
      clearInterval(reminderTimer);
      reminderTimer = undefined;
    }
  };

  const handleRemindersChanged = (): void => {
    refreshDueReminders();
    syncReminderTimer();
  };

  onMount(async () => {
    stopMemoryBudgetWatch = installMemoryBudgetWatch();
    stopButtonHaptics = installUiFeedback();
    // Another tab asking for the database: this tab lets go of it (state/tab-takeover.ts).
    stopTakeoverListener = installTakeoverListener({ isWaiting: coreWaitingForOtherTab });
    document.documentElement.classList.toggle(
      'platform-android',
      Capacitor.getPlatform() === 'android',
    );
    if (Capacitor.getPlatform() === 'android') {
      void checkNativeApkUpdate()
        .then((update) => {
          if (update) setNextAvailableApk(update);
        })
        .catch((cause: unknown) => {
          setAppUpdateError(describeUpdateError(cause, 'Не удалось проверить обновление.'));
        });
    }
    window.addEventListener(PATIENT_NOTES_EVENT, handleRemindersChanged);
    window.addEventListener(APP_UPDATE_READY_EVENT, handleAppUpdate);
    // The update may have arrived while only the lightweight sign-in was mounted.
    const pending = pendingWebUpdate();
    if (pending) setAppUpdateWorker(pending);
    document.addEventListener('visibilitychange', refreshApkTask);
    handleRemindersChanged();
    stopReminderVisibility = backgroundManager.subscribe((visible) => {
      if (visible) handleRemindersChanged();
      else syncReminderTimer();
    });
    // Pending OCR of personal files resumes after the first screen: the ingest brings tesseract
    // and pdf.js, which kept ~0.5 MB of code in front of the search screen (PERF5).
    void afterBootReveal()
      .then(() => import('@/state/user-library-ingest'))
      .then(({ ensureUserLibraryIngestRunning }) => ensureUserLibraryIngestRunning())
      .catch((cause: unknown) => {
        console.error('Фоновая обработка личных документов не запустилась.', cause);
      });
    void afterBootReveal()
      .then(() => scheduleIdle(() => import('@/features/downloads/restore-downloads')))
      .then(({ restoreDownloadIntents }) => restoreDownloadIntents())
      .catch(() => setAppUpdateError('Не удалось восстановить очередь загрузок.'));
    setDownloadedModuleCount(readCachedInstalledModuleCount());
    const bindModuleRuntime = (runtime: ContentModuleRuntime): void => {
      unsubscribeInstalledModules?.();
      const syncInstalledCount = (): void => {
        setDownloadedModuleCount(runtime.listInstalled().length);
      };
      syncInstalledCount();
      unsubscribeInstalledModules = runtime.subscribeInstalled(syncInstalledCount);
      setAvailableModuleCount(countPublishedCatalogModules(runtime.getCatalog().modules));
      unsubscribeRecoveredInstalls?.();
      // A download resumed after a reload has no screen waiting on it: connect it here.
      // One rebuild per finished module of a long queue kept the phone stuttering.
      let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
      const reconnect = (): void => {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
        void connectInstalledModules().catch((cause: unknown) => {
          console.warn('Продолженная загрузка не подключилась к поиску.', cause);
        });
      };
      const requestReconnect = (): void => {
        if (!runtime.listTasks().some((task) => !FINISHED_INSTALL_STATES.has(task.state))) {
          reconnect();
          return;
        }
        // Recovered batches have no reader waiting: attach once when they settle, or at the
        // bounded quiet window if downloads are long-running or paused.
        reconnectTimer ??= setTimeout(reconnect, BULK_INSTALL_RECONNECT_GAP_MS);
      };
      const unsubscribe = runtime.subscribeRecoveredInstalls(requestReconnect);
      unsubscribeRecoveredInstalls = () => {
        unsubscribe();
        clearTimeout(reconnectTimer);
      };
    };
    // A profile that never searches (the doctors' diaries) opens no core and reads no module
    // catalog: its screens do not need them, and the first would fetch a database it never uses.
    if (activeProfile()?.skipSearchCore) return;
    bootTimer = setTimeout(() => setBootSlow(true), SLOW_BOOT_DELAY_MS);
    const initialVersion = readInstalledDataVersion();
    const initializedPromise = initializeMedicalCore(() =>
      createSessionCore(() => {
        servesBaseOnly = true;
      }),
    );
    try {
      const initialized = await initializedPromise;
      if (disposed) {
        await initialized.core.close();
        return;
      }
      const startedWithDiscovery = servesBaseOnly;
      const initializedSearchCore = new WorkerSearchMedicalCore(
        initialized.core,
        startedWithDiscovery ? ensureInstalledModules : undefined,
        searchCore,
      );
      coreToClose = initialized.core;
      publishCoreDataVersion(initialVersion, servesBaseOnly);
      setSearchCore(initializedSearchCore);
      setReady(initialized);
      performance.mark('minimed:search-ready');
      setCoreDownloading(false);
      if (reconnectRequested) await connectInstalledModules();
      // The discovery core warms only its catalog's names. Never open all installed packs
      // to give the first typo a chance of answering; the full core still warms after boot.
      void afterBootReveal()
        .then(() => scheduleIdle(() => initialized.core.warmUp?.() ?? Promise.resolve()))
        .catch((cause: unknown) => {
          console.warn('Search indexes were not prepared ahead of the first query.', cause);
        });
      if (!startedWithDiscovery) warmModuleFiles();
      // Defer the 10 MB full release catalog until either interrupted downloads need resuming or a
      // modules/settings/pointer screen explicitly opens it. Subscribing to module-runtime-service
      // stays cheap and picks up counts + reconnect pacing the moment any caller loads the catalog.
      const needsStartupCatalog = hasPendingModuleInstallsAtStartup();
      void afterBootReveal()
        .then(() => scheduleIdle(() => import('@/features/modules/module-runtime-service')))
        .then(async (runtimeService) => {
          if (disposed) return;
          moduleRuntimeService = runtimeService;
          unsubscribeModuleRuntime =
            runtimeService.subscribeContentModuleRuntime(bindModuleRuntime);
          if (!needsStartupCatalog) return;
          const { loadModuleCatalog } = await import('@/features/modules/module-catalog-state');
          const catalog = await loadModuleCatalog();
          if (disposed) return;
          runtimeService.getContentModuleRuntime(catalog);
          const { refreshContentModuleCatalog } = await import(
            '@/features/modules/catalog-service'
          );
          const result = await refreshContentModuleCatalog();
          if (disposed) return;
          setAvailableModuleCount(countPublishedCatalogModules(result.catalog.modules));
        })
        .catch((cause: unknown) => {
          console.warn('Optional content module runtime could not be loaded.', cause);
        });
    } catch (cause) {
      const initialized = await initializedPromise.catch(() => undefined);
      if (initialized) await initialized.core.close();
      setError(
        cause instanceof Error ? cause.message : 'Не удалось открыть локальную базу знаний.',
      );
    } finally {
      setInstalledProgress(undefined);
      if (bootTimer) clearTimeout(bootTimer);
      bootTimer = undefined;
    }
  });

  // A start-up failure that happened offline (the main database could not be fetched) heals itself
  // when the network returns: the page reloads once instead of asking for a manual «Повторить».
  createEffect(() => {
    if (!error() || navigator.onLine !== false) return;
    const reload = (): void => window.location.reload();
    window.addEventListener('online', reload, { once: true });
    onCleanup(() => window.removeEventListener('online', reload));
  });

  onCleanup(() => {
    disposed = true;
    document.documentElement.classList.remove('platform-android');
    window.removeEventListener(PATIENT_NOTES_EVENT, handleRemindersChanged);
    window.removeEventListener(APP_UPDATE_READY_EVENT, handleAppUpdate);
    document.removeEventListener('visibilitychange', refreshApkTask);
    stopReminderVisibility?.();
    if (reminderTimer) clearInterval(reminderTimer);
    if (bootTimer) clearTimeout(bootTimer);
    if (updateFeedbackTimer) clearTimeout(updateFeedbackTimer);
    void apkTaskListener?.remove();
    unsubscribeInstalledModules?.();
    unsubscribeModuleRuntime?.();
    unsubscribeRecoveredInstalls?.();
    stopButtonHaptics?.();
    stopTakeoverListener?.();
    stopMemoryBudgetWatch?.();
    if (coreToClose) void coreToClose.close();
    const activeSearchCore = searchCore();
    if (activeSearchCore) void activeSearchCore.close();
  });

  return {
    isNativeShell,
    coreDownloadRequired,
    coreDownloadDeferred,
    coreDownloading,
    installedProgress,
    coreWaitingForNetwork,
    coreProgress,
    downloadCore,
    ready,
    error,
    bootSlow,
    coreWaitingForOtherTab,
    coreWaitingToStart,
    availableModuleCount,
    setAvailableModuleCount,
    downloadedModuleCount,
    dueReminderCount,
    appUpdateWorker,
    availableApkUrl: () => availableApk()?.url,
    availableUpdateVersion: () =>
      availableApk()?.version ?? appUpdateVersionFromWorker(appUpdateWorker()),
    appUpdating,
    appUpdateChecking,
    appUpdateUpToDate,
    appUpdateProgress,
    appUpdateError,
    appUpdateCancellable: () => {
      const state = apkTask()?.state;
      return state === 'downloading' || state === 'verifying';
    },
    searchCore,
    activateAvailableUpdate,
    cancelAvailableUpdate,
    checkAvailableUpdate,
    connectInstalledModules,
    ensureInstalledModules,
    stagedModuleReader: () => readInstalledModuleDocument,
  };
}
