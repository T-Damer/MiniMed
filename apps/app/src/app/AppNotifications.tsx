import { type JSX, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import { Toaster, toast } from 'solid-sonner';
import { afterBootReveal } from '@/app/boot-surface';
import { onboardingOnScreen } from '@/features/onboarding/onboarding-state';
import {
  APP_UPDATE_READY_EVENT,
  type AppUpdateReadyDetail,
  activateAppUpdate,
  takeAppUpdateNotice,
} from '@/state/app-update';

export const UPDATE_TOAST_ID = 'app-update-ready';

export function showWebUpdate(activate: () => void): void {
  toast('Новая версия готова', {
    id: UPDATE_TOAST_ID,
    description: 'Обновление установится при следующем запуске.',
    duration: Number.POSITIVE_INFINITY,
    action: { label: 'Обновить сейчас', onClick: activate },
  });
}

/** The standalone sign-in loads before the app session and its Settings controls exist. */
export function AppNotifications(props: { readonly beforeSession?: boolean }): JSX.Element {
  onMount(() => {
    if (props.beforeSession) {
      const ready = (event: Event): void => {
        if (!props.beforeSession) return;
        const { worker } = (event as CustomEvent<AppUpdateReadyDetail>).detail;
        showWebUpdate(() => activateAppUpdate(worker));
      };
      window.addEventListener(APP_UPDATE_READY_EVENT, ready);
      onCleanup(() => window.removeEventListener(APP_UPDATE_READY_EVENT, ready));
    }
    if (window.top !== window || !('serviceWorker' in navigator)) return;
    const showReceipt = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', showReceipt);
      if ((await takeAppUpdateNotice()) && !onboardingOnScreen())
        toast.success('Приложение обновлено');
    };
    let disposed = false;
    onCleanup(() => {
      disposed = true;
      document.removeEventListener('visibilitychange', showReceipt);
    });
    void afterBootReveal().then(() => {
      if (disposed) return;
      document.addEventListener('visibilitychange', showReceipt);
      void showReceipt();
    });
  });
  return (
    <Portal>
      <Toaster
        class="app-notification-host"
        position="top-center"
        swipeDirections={['top', 'left', 'right']}
        closeButton
        duration={4200}
        containerAriaLabel="Уведомления"
        toastOptions={{
          className: 'app-notification',
          classNames: { actionButton: 'app-notification__action' },
          closeButtonAriaLabel: 'Закрыть уведомление',
        }}
      />
    </Portal>
  );
}
