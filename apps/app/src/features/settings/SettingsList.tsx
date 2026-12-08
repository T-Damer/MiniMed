import { createSignal, For, type JSX, Show } from 'solid-js';
import { claimPageEnter } from '@/app/page-enter';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { Page } from '@/components/Page';
import { QueueProgressBadge } from '@/features/downloads/QueueProgressBadge';
import {
  filterSettingsPages,
  SETTINGS_GROUPS,
  type SettingsPageDefinition,
  type SettingsPageId,
  settingsPage,
} from '@/features/settings/settings-pages';
import { settingsPageHash } from '@/features/settings/settings-routing';
import type { SettingsStatuses } from '@/features/settings/settings-status';
import {
  type SettingsStatusInputs,
  useSettingsStatuses,
} from '@/features/settings/use-settings-statuses';
import { activeProfile } from '@/state/app-profile';
import { dismissIosInstallHint, showIosInstallHint } from '@/state/ios-install-hint';
import {
  consumeAndRestoreReturnTo,
  type ReturnToLocation,
  returnToControlIcon,
  returnToControlLabel,
} from '@/state/return-navigation';

export interface SettingsListProps {
  readonly selected: SettingsPageId | undefined;
  readonly returnTo: ReturnToLocation | null;
  readonly statusInputs: SettingsStatusInputs;
  /** Next to the open page (wide screens): a compact header row, no hero cover (owner 2026-10-30). */
  readonly compact?: boolean;
}

function SettingsRow(props: {
  readonly page: SettingsPageDefinition;
  readonly statuses: () => SettingsStatuses;
  readonly selected: boolean;
  readonly divided: boolean;
  readonly compact: boolean;
}): JSX.Element {
  const status = () => props.statuses()[props.page.id];
  const statusDot = () => (
    <span class={`settings-list__dot settings-list__dot--${status().tone}`} aria-hidden="true" />
  );
  return (
    <li class="settings-list__item">
      <a
        class="settings-list__row"
        classList={{
          'settings-list__row--selected': props.selected,
          'settings-list__row--divided': props.divided,
        }}
        href={settingsPageHash(props.page.id)}
        aria-current={props.selected ? 'page' : undefined}
        data-settings-page={props.page.id}
        onClick={() => {
          // In wide master-detail mode the left list stays still; SettingsView animates only the
          // right pane's elements instead of the global full-page entry transition.
          if (props.compact && !props.selected) claimPageEnter();
        }}
      >
        <span class={`settings-tile settings-tile--${props.page.tone}`}>
          <AppGlyph name={props.page.icon} class="settings-tile__glyph" />
        </span>
        <span class="settings-list__title">{props.page.title}</span>
        <span class={`settings-list__status settings-list__status--${status().tone}`}>
          <Show when={props.page.id === 'downloads'} fallback={statusDot()}>
            <QueueProgressBadge fallback={statusDot()} />
          </Show>
          <span class="settings-list__status-text" data-testid={`settings-status-${props.page.id}`}>
            {status().label}
          </span>
        </span>
        <AppGlyph name="caret-right" class="settings-list__chevron" aria-hidden="true" />
      </a>
    </li>
  );
}

/** The top level of Settings: inset groups of large rows with a coloured tile, a status and a chevron. */
export function SettingsList(props: SettingsListProps): JSX.Element {
  const statuses = useSettingsStatuses(props.statusInputs);
  const [query, setQuery] = createSignal('');
  const filtering = () => query().trim() !== '';
  // A narrowed app (`?profile=`) offers only the pages it declares.
  const offered = activeProfile()?.settingsPages;
  const isOffered = (id: SettingsPageId): boolean => offered === undefined || offered.includes(id);
  const groups = SETTINGS_GROUPS.map((group) => group.filter(isOffered)).filter(
    (group) => group.length > 0,
  );
  const matches = () => filterSettingsPages(query()).filter((page) => isOffered(page.id));
  return (
    <div class="settings-list">
      <Page
        class="settings-page__heading"
        navigation={
          <Show when={props.returnTo}>
            {(returnTo) => (
              <Button
                type="button"
                variant="icon"
                class="knowledge-back-button return-navigation-button settings-page__return"
                aria-label={returnToControlLabel(returnTo())}
                title={returnToControlLabel(returnTo())}
                onClick={() => consumeAndRestoreReturnTo()}
                icon={<AppGlyph name={returnToControlIcon(returnTo())} />}
              />
            )}
          </Show>
        }
        icon={<AppGlyph name="system" class="page__icon-glyph" />}
        title={<h1 class="settings-page__title">Настройки</h1>}
        headerSearch={{
          value: query(),
          onInput: setQuery,
          onClear: () => setQuery(''),
          placeholder: 'Настройки',
          ariaLabel: 'Найти настройку',
        }}
        hero={props.compact ? undefined : PAGE_HEROES.settings}
      />
      <Show
        when={!filtering()}
        fallback={
          <Show
            when={matches().length > 0}
            fallback={
              <p class="settings-list__empty">Ничего не нашлось. Попробуйте другое слово.</p>
            }
          >
            <ul class="settings-list__group" aria-label="Найденные разделы">
              <For each={matches()}>
                {(page, index) => (
                  <SettingsRow
                    page={page}
                    statuses={statuses}
                    selected={props.selected === page.id}
                    divided={index() > 0}
                    compact={Boolean(props.compact)}
                  />
                )}
              </For>
            </ul>
          </Show>
        }
      >
        <Show when={showIosInstallHint()}>
          <section
            class="settings-install-banner paper-card"
            data-testid="ios-pwa-install-banner"
            aria-label="Установите как приложение"
          >
            <span class="settings-tile settings-tile--blue settings-install-banner__tile">
              <AppGlyph name="share" class="settings-tile__glyph" />
            </span>
            <div class="settings-install-banner__copy">
              <strong class="settings-install-banner__title">Установите как приложение</strong>
              <p class="settings-install-banner__text">
                Нажмите «Поделиться» внизу Safari, затем «На экран „Домой“» — откроется на весь
                экран без панели браузера.
              </p>
            </div>
            <Button
              type="button"
              variant="icon"
              class="settings-install-banner__close"
              aria-label="Скрыть подсказку об установке"
              title="Скрыть"
              icon={<AppGlyph name="close" class="settings-install-banner__close-glyph" />}
              onClick={() => dismissIosInstallHint()}
            />
          </section>
        </Show>
        <For each={groups}>
          {(group) => (
            <ul class="settings-list__group">
              <For each={group}>
                {(id, index) => (
                  <SettingsRow
                    page={settingsPage(id)}
                    statuses={statuses}
                    selected={props.selected === id}
                    divided={index() > 0}
                    compact={Boolean(props.compact)}
                  />
                )}
              </For>
            </ul>
          )}
        </For>
      </Show>
    </div>
  );
}
