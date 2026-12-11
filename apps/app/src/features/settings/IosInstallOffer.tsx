import { createSignal, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { OverlayDialog } from '@/components/OverlayDialog';
import {
  dismissIosInstallHint,
  isIosNonPwaBrowser,
  showIosInstallHint,
} from '@/state/ios-install-hint';
import '@/styles/settings-list.css';

export function IosInstallOffer(props: { readonly settings?: boolean }): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <Show when={props.settings ? isIosNonPwaBrowser() : showIosInstallHint()}>
      <section
        class="settings-install-banner paper-card"
        data-testid="ios-pwa-install-banner"
        aria-label="Установите как приложение"
      >
        <button
          class="settings-install-banner__action"
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Установите как приложение"
        >
          <span class="settings-tile settings-tile--blue settings-install-banner__tile">
            <AppGlyph name="share" class="settings-tile__glyph" />
          </span>
          <span class="settings-install-banner__copy">
            <strong class="settings-install-banner__title">Установите как приложение</strong>
            <span class="settings-install-banner__text">Как добавить MiniMed на экран «Домой»</span>
          </span>
        </button>
        <Show when={!props.settings}>
          <Button
            type="button"
            variant="icon"
            class="settings-install-banner__close"
            aria-label="Скрыть подсказку об установке"
            title="Скрыть"
            icon={<AppGlyph name="close" class="settings-install-banner__close-glyph" />}
            onClick={() => dismissIosInstallHint()}
          />
        </Show>
      </section>
      <OverlayDialog open={open()} title="MiniMed на экране «Домой»" onClose={() => setOpen(false)}>
        <ol class="settings-install-banner__steps">
          <li>В Safari откройте меню страницы и нажмите «Поделиться».</li>
          <li>Выберите «На экран „Домой“». Если пункта нет, откройте «Редактировать действия».</li>
          <li>
            Включите «Открыть как веб-приложение», если такой переключатель есть, и нажмите
            «Добавить».
          </li>
        </ol>
        <Button variant="primary" onClick={() => setOpen(false)}>
          Понятно
        </Button>
      </OverlayDialog>
    </Show>
  );
}
