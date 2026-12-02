import { type JSX, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { claimPageEnter } from '@/app/page-enter';
import { PAGE_HEROES } from '@/app/page-heroes';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import type { SettingsTileTone } from '@/features/settings/settings-pages';
import { visitRoute } from '@/state/app-back';

export interface SettingsSubpageProps {
  readonly icon: AppGlyphName;
  readonly tone: SettingsTileTone;
  readonly title: string;
  readonly description: string;
  /** The back arrow is hidden when the list is visible next to the page. */
  readonly showBack: boolean;
  readonly backHash: string;
  readonly backLabel: string;
  /** `h1` when the page fills the screen, `h2` next to the list that owns the `h1`. */
  readonly headingLevel: 'h1' | 'h2';
  /**
   * Next to the list (wide screens): a compact header row without the hero cover, so the list and
   * the page read as one surface that scrolls as one (owner 2026-10-30).
   */
  readonly compact?: boolean;
  readonly testId?: string;
  /** Explanations of the page: a round «?» in the header opens them. */
  readonly help?: JSX.Element;
  readonly children: JSX.Element;
}

/** Shared frame of a settings sub-page: back arrow, tile, title and the page's cards. */
export function SettingsSubpage(props: SettingsSubpageProps): JSX.Element {
  return (
    <section class="settings-subpage" data-testid={props.testId}>
      <Page
        hero={props.compact ? undefined : PAGE_HEROES.settings}
        class="settings-page__heading settings-page__heading--subroute"
        navigation={
          <Show when={props.showBack}>
            <NavBack
              class="knowledge-back-button"
              aria-label={props.backLabel}
              onClick={() => {
                if (props.compact) claimPageEnter();
                visitRoute(props.backHash, '', 'replace');
              }}
              icon={<AppGlyph name="arrow-left" class="settings-page__back-icon" />}
            />
          </Show>
        }
        parent={props.showBack ? { label: 'Настройки', href: props.backHash } : undefined}
        icon={
          <span class={`settings-tile settings-tile--small settings-tile--${props.tone}`}>
            <AppGlyph name={props.icon} class="settings-tile__glyph" />
          </span>
        }
        title={
          <Dynamic component={props.headingLevel} class="settings-page__title">
            {props.title}
          </Dynamic>
        }
        description={props.description || undefined}
        {...(props.help !== undefined ? { help: props.help } : {})}
      />
      {props.children}
    </section>
  );
}
