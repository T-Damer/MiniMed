import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { asrDownloadId } from '@/features/asr/asr-download-protocol';
import {
  ASR_MODELS,
  AsrCancelledError,
  activateAsrModel,
  isAsrModelCached,
  isModelReady,
  pauseAsrDownloads,
  subscribeAsr,
} from '@/features/asr/asr-models';
import {
  nativeRecordingPlatform,
  observeNativeSettingsReturn,
  openAndroidNotificationSettings,
  readAndroidNotificationSettings,
  requestAndroidNotifications,
} from '@/features/conversations/native-recording-activity';
import { isDownloadActive } from '@/features/downloads/download-queue';
import { getDownloadQueue } from '@/features/downloads/download-service';
import { SectionDownloads } from '@/features/sections/SectionDownloads';
import { downloadPercent } from '@/features/setup/setup-state';
import { setNotificationsEnabled } from '@/state/app-preferences';
import { MriSliceViewer } from './MriSliceViewer';
import type { OnboardingExtra } from './onboarding-steps';

/** The extra content a tour step brings into its card. */
export function OnboardingExtraContent(props: {
  readonly kind: OnboardingExtra;
  readonly onContentChanged: () => Promise<void>;
}): JSX.Element {
  switch (props.kind) {
    case 'sections-download':
      return <SectionDownloads variant="onboarding" onContentChanged={props.onContentChanged} />;
    case 'notifications-permission':
      return <NotificationsPermissionAction />;
    case 'speech-download':
      return <SpeechModelAction />;
    case 'mri-viewer':
      return <MriSliceViewer variant="badge" />;
  }
}

function notificationLocationHint(platform: 'android' | 'ios' | 'web'): string {
  if (platform === 'android') {
    return 'Где выдать позже: Настройки устройства → Приложения → MiniMed → Уведомления (в приложении: «? → Настройки → Уведомления»).';
  }
  if (platform === 'ios') {
    return 'Где выдать позже: Настройки → Уведомления → MiniMed (в приложении: «? → Настройки → Уведомления»).';
  }
  return 'Где выдать позже: значок замка в адресной строке браузера → «Уведомления» → «Разрешить» (в приложении: «? → Настройки → Уведомления»).';
}

function NotificationsPermissionAction(): JSX.Element {
  const native = Capacitor.isNativePlatform();
  const recordingPlatform = nativeRecordingPlatform();
  const android = recordingPlatform === 'android';
  const platform: 'android' | 'ios' | 'web' = android ? 'android' : native ? 'ios' : 'web';
  const supported = native || (typeof window !== 'undefined' && 'Notification' in window);
  const [permission, setPermission] = createSignal<string>('prompt');
  const [busy, setBusy] = createSignal(false);
  const [requested, setRequested] = createSignal(false);
  let disposed = false;

  const refresh = async (): Promise<void> => {
    if (!supported || disposed) return;
    try {
      if (android) {
        const next = await readAndroidNotificationSettings();
        if (disposed) return;
        setPermission(
          next.notificationsEnabled
            ? 'granted'
            : next.permission === 'granted'
              ? 'denied'
              : next.permission,
        );
      } else if (native) {
        const next = (await LocalNotifications.checkPermissions()).display;
        if (disposed) return;
        setPermission(next);
      } else {
        setPermission(Notification.permission === 'default' ? 'prompt' : Notification.permission);
      }
    } catch (cause) {
      console.warn('Unable to inspect notification permission during onboarding.', cause);
    }
  };

  onMount(() => {
    const sync = (): void => {
      void refresh();
    };
    sync();
    const stopNative = native ? observeNativeSettingsReturn(sync) : undefined;
    if (!native) window.addEventListener('focus', sync);
    onCleanup(() => {
      disposed = true;
      stopNative?.();
      if (!native) window.removeEventListener('focus', sync);
    });
  });

  const granted = (): boolean => permission() === 'granted';
  const canRequest = (): boolean =>
    supported &&
    !requested() &&
    (permission() === 'prompt' || permission() === 'prompt-with-rationale');

  const requestOrOpenSettings = async (): Promise<void> => {
    if (!supported || busy() || granted()) return;
    setBusy(true);
    try {
      if (canRequest()) {
        setRequested(true);
        if (android) await requestAndroidNotifications();
        else if (native) await LocalNotifications.requestPermissions();
        else await Notification.requestPermission();
        await refresh();
        if (permission() === 'granted') setNotificationsEnabled(true);
      } else if (android) {
        await openAndroidNotificationSettings('app');
      }
    } catch (cause) {
      console.warn('Unable to request notification permission during onboarding.', cause);
    } finally {
      if (!disposed) setBusy(false);
    }
  };

  const buttonLabel = (): string => {
    if (granted()) return 'Уведомления разрешены';
    if (!supported) return 'Уведомления недоступны в этом браузере';
    if (canRequest()) return 'Разрешить уведомления';
    if (android) return 'Открыть настройки уведомлений';
    return 'Разрешите в настройках устройства';
  };

  return (
    <div class="onboarding-extra">
      <Button
        class="onboarding-extra__action"
        classList={{ 'onboarding-extra__action--done': granted() }}
        variant="secondary"
        disabled={!supported || busy() || granted() || (!canRequest() && !android)}
        icon={<AppGlyph name={granted() ? 'check' : 'bell'} />}
        onClick={() => void requestOrOpenSettings()}
      >
        {buttonLabel()}
      </Button>
      <p class="onboarding-extra__hint">{notificationLocationHint(platform)}</p>
    </div>
  );
}

const SPEECH_MODEL = ASR_MODELS.find((model) => model.runtimeReady);

/** Downloads and enables the local speech model through the same ASR feature Settings uses. */
function SpeechModelAction(): JSX.Element {
  const [ready, setReady] = createSignal(SPEECH_MODEL ? isModelReady(SPEECH_MODEL.id) : false);
  const [percent, setPercent] = createSignal<number>();
  const [busy, setBusy] = createSignal(false);
  const [cached, setCached] = createSignal(false);
  // The failure is told in the card itself: a toast would land on top of the tour.
  const [failure, setFailure] = createSignal<string>();
  const refreshCached = async (): Promise<void> => {
    if (SPEECH_MODEL) setCached(await isAsrModelCached(SPEECH_MODEL.id));
  };

  onMount(() => {
    const model = SPEECH_MODEL;
    if (!model) return;
    void refreshCached();
    const queue = getDownloadQueue();
    const update = (): void => {
      setReady(isModelReady(model.id));
      const task = queue.get(asrDownloadId(model.id));
      setBusy(task !== undefined && isDownloadActive(task));
      setPercent(task ? downloadPercent(task.downloadedBytes, task.totalBytes) : undefined);
    };
    update();
    onCleanup(queue.subscribe(update));
    onCleanup(
      subscribeAsr(() => {
        update();
        void refreshCached();
      }),
    );
  });

  const start = async (): Promise<void> => {
    const model = SPEECH_MODEL;
    if (!model || busy() || ready()) return;
    setBusy(true);
    setFailure(undefined);
    pauseAsrDownloads();
    try {
      await activateAsrModel(model.id);
    } catch (cause) {
      if (!(cause instanceof AsrCancelledError)) {
        setFailure(cause instanceof Error ? cause.message : 'Не удалось скачать модель.');
      }
    } finally {
      setBusy(false);
      void refreshCached();
    }
  };

  const label = (): string => {
    if (!SPEECH_MODEL) return 'Модель недоступна';
    if (ready()) return 'Модель готова';
    if (busy()) {
      const value = percent();
      return value === undefined
        ? 'Скачиваем модель…'
        : `Скачиваем модель · ${Math.floor(value)} %`;
    }
    if (failure()) return 'Повторить';
    return cached() ? 'Включить модель' : 'Скачать модель (в фоне)';
  };

  return (
    <div class="onboarding-extra">
      <Button
        class="onboarding-extra__action"
        classList={{ 'onboarding-extra__action--done': ready() }}
        variant="secondary"
        disabled={!SPEECH_MODEL || busy() || ready()}
        icon={<AppGlyph name={ready() ? 'check' : 'microphone'} />}
        onClick={() => void start()}
      >
        {label()}
      </Button>
      <Show when={failure()}>
        {(message) => (
          <p class="onboarding-extra__hint onboarding-extra__hint--error" role="alert">
            {message()}
          </p>
        )}
      </Show>
    </div>
  );
}
