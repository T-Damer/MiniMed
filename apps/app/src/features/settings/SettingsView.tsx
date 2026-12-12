import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { DownloadsPage } from '@/features/downloads/DownloadsPage';
import { ClinicianProfileSettings } from '@/features/settings/ClinicianProfileSettings';
import { NotificationSettings } from '@/features/settings/NotificationSettings';
import { ReferenceImagesPage } from '@/features/settings/ReferenceImagesPage';
import { SettingsAiHelp, SettingsAiPage } from '@/features/settings/SettingsAiPage';
import { SettingsAppearancePage } from '@/features/settings/SettingsAppearancePage';
import { SettingsDataHelp, SettingsDataPage } from '@/features/settings/SettingsDataPage';
import {
  SettingsGeneralPage,
  type SettingsGeneralPageProps,
} from '@/features/settings/SettingsGeneralPage';
import { SettingsImagesPage } from '@/features/settings/SettingsImagesPage';
import { SettingsList } from '@/features/settings/SettingsList';
import { SettingsSubpage } from '@/features/settings/SettingsSubpage';
import { type SettingsPageId, settingsPage } from '@/features/settings/settings-pages';
import {
  consumeRequestedSettingsPage,
  readSettingsRoute,
  SETTINGS_ROOT_HASH,
  type SettingsRoute,
  settingsPageHash,
  settingsParentHash,
} from '@/features/settings/settings-routing';
import { useWideLayout } from '@/features/settings/use-wide-layout';
import { motion } from '@/registry/motion';
import { motionRate } from '@/state/motion';
import { peekReturnTo, RETURN_TO_EVENT } from '@/state/return-navigation';
import '@/styles/settings-list.css';

const DETAIL_ITEM_DURATION_MS = motion.base;
const DETAIL_ITEM_STAGGER_MS = 18;
const DETAIL_MAX_ITEMS = 6;
const DETAIL_ENTER_KEYFRAMES: Keyframe[] = [
  { opacity: 0.78, transform: 'translate3d(0, 6px, 0)' },
  { opacity: 1, transform: 'none' },
];

function cancelElementAnimations(element: HTMLElement | undefined): void {
  if (!element || typeof element.getAnimations !== 'function') return;
  for (const animation of element.getAnimations()) animation.cancel();
}

/** Collects visible top-level elements inside the active settings subpage for staggered entrance. */
function detailEnterTargets(detailContainer: HTMLElement): HTMLElement[] {
  const subpage =
    detailContainer.querySelector<HTMLElement>('.settings-subpage') ?? detailContainer;
  const direct = Array.from(subpage.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  // Keep the route header stationary and opaque; animate only the content blocks below it.
  const expanded: HTMLElement[] = [];
  for (const child of direct) {
    if (child.matches('header.page')) continue;
    if (
      child.children.length > 1 &&
      !child.matches('section.settings-section, .paper-card, ul, ol')
    ) {
      for (const nested of Array.from(child.children)) {
        if (nested instanceof HTMLElement) expanded.push(nested);
      }
    } else {
      expanded.push(child);
    }
  }
  return expanded.slice(0, DETAIL_MAX_ITEMS);
}

function animateSettingsDetailEnter(detailContainer: HTMLElement | undefined): void {
  if (!detailContainer || typeof Element.prototype.animate !== 'function') return;
  if (motionRate() === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const items = detailEnterTargets(detailContainer);
  items.forEach((item, index) => {
    item.animate(DETAIL_ENTER_KEYFRAMES, {
      duration: DETAIL_ITEM_DURATION_MS,
      delay: index * DETAIL_ITEM_STAGGER_MS,
      easing: motion.easeOut,
      fill: 'backwards',
    });
  });
}

interface SettingsViewProps extends SettingsGeneralPageProps {
  readonly active: boolean;
  readonly onUpdatePanelChange: (visible: boolean) => void;
  /** Connects freshly downloaded packages to the search core. */
  readonly onContentChanged?: () => Promise<void>;
}

/** A page opened by the one-shot request (the home update notice) replaces the list entry. */
function resolveRoute(): SettingsRoute {
  const route = readSettingsRoute();
  if (route !== 'index') return route;
  const requested = consumeRequestedSettingsPage();
  if (!requested) return route;
  window.history.replaceState({ view: 'settings' }, '', settingsPageHash(requested));
  return requested;
}

/**
 * Settings in the style of the system settings of macOS and iOS: a list of large rows, each
 * opening a sub-page (`#/settings/<id>`) with the cards of that area. From 900 px the list stays
 * on the left and the open page is shown on the right.
 */
export function SettingsView(props: SettingsViewProps): JSX.Element {
  const [route, setRoute] = createSignal<SettingsRoute>(resolveRoute());
  const [returnTo, setReturnTo] = createSignal(peekReturnTo());
  const wide = useWideLayout();
  let listContainer: HTMLDivElement | undefined;
  let detailContainer: HTMLDivElement | undefined;

  const refreshRoute = (): void => {
    const next = window.location.hash.replace(/^#\/?/u, '');
    if (next !== '' && next !== 'settings' && !next.startsWith('settings/')) return;
    const previous = route();
    const resolved = resolveRoute();
    setRoute(resolved);
    if (resolved !== previous) window.scrollTo({ top: 0, behavior: 'instant' });
  };

  onMount(() => {
    const syncReturnTo = () => {
      setReturnTo(peekReturnTo());
    };
    window.addEventListener('hashchange', refreshRoute);
    window.addEventListener(RETURN_TO_EVENT, syncReturnTo);
    onCleanup(() => {
      window.removeEventListener('hashchange', refreshRoute);
      window.removeEventListener(RETURN_TO_EVENT, syncReturnTo);
    });
  });

  /** The page shown on the right; next to the list the first page stands in for the bare list. */
  const detail = createMemo((): Exclude<SettingsRoute, 'index'> | undefined => {
    const current = route();
    if (current !== 'index') return current;
    return wide() ? 'general' : undefined;
  });
  // Settings stays mounted across tabs. On a wide screen General also opens at the list URL.
  createEffect(() => {
    props.onUpdatePanelChange(props.active && detail() === 'general');
  });
  onCleanup(() => props.onUpdatePanelChange(false));
  const listVisible = () => wide() || route() === 'index';
  const selected = (): SettingsPageId | undefined => {
    const current = detail();
    if (current === undefined) return undefined;
    return current === 'reference-images' ? 'images' : current;
  };
  const pageHeading = (): 'h1' | 'h2' => (wide() ? 'h2' : 'h1');

  // Switching items in wide master-detail mode animates only the right pane element-by-element;
  // the left sidebar stays completely still (owner 2026-12-02).
  createEffect(
    on(
      detail,
      (current, previous) => {
        if (!current || !previous || current === previous || !wide()) return;
        let cancelled = false;
        const cancelShellAnimations = (): void => {
          cancelElementAnimations(listContainer);
          cancelElementAnimations(detailContainer);
        };
        cancelShellAnimations();
        queueMicrotask(() => {
          if (cancelled) return;
          cancelShellAnimations();
          animateSettingsDetailEnter(detailContainer);
        });
        const frame = requestAnimationFrame(() => {
          if (!cancelled) cancelShellAnimations();
        });
        onCleanup(() => {
          cancelled = true;
          cancelAnimationFrame(frame);
        });
      },
      { defer: true },
    ),
  );

  const frame = (
    id: SettingsPageId,
    children: () => JSX.Element,
    testId?: string,
    help?: () => JSX.Element,
  ): JSX.Element => {
    const page = settingsPage(id);
    return (
      <SettingsSubpage
        icon={page.icon}
        tone={page.tone}
        title={page.title}
        description={page.description}
        showBack={!wide()}
        backHash={SETTINGS_ROOT_HASH}
        backLabel="Назад"
        headingLevel={pageHeading()}
        compact={wide()}
        {...(testId ? { testId } : {})}
        {...(help ? { help: help() } : {})}
      >
        {children()}
      </SettingsSubpage>
    );
  };

  return (
    <section
      class="settings-page settings-shell page-surface page-grain"
      classList={{ 'settings-shell--wide': wide() }}
    >
      <Show when={listVisible()}>
        {/* Not sticky: list and page scroll as one surface (owner 2026-10-30). */}
        <div ref={listContainer} class="settings-shell__list">
          <SettingsList
            selected={selected()}
            returnTo={returnTo()}
            compact={wide()}
            statusInputs={{
              updateReady: () => props.appUpdateReady && detail() !== 'general',
              updating: () => props.appUpdating,
              checking: () => props.appUpdateChecking,
              upToDate: () => props.appUpdateUpToDate,
            }}
          />
        </div>
      </Show>
      <Show when={detail()}>
        {(current) => (
          <div
            ref={detailContainer}
            class="settings-shell__detail"
            data-settings-detail={current()}
          >
            <Switch>
              <Match when={current() === 'general'}>
                {frame('general', () => (
                  <SettingsGeneralPage {...props} />
                ))}
              </Match>
              <Match when={current() === 'notifications'}>
                {frame('notifications', () => (
                  <NotificationSettings />
                ))}
              </Match>
              <Match when={current() === 'clinician'}>
                {frame('clinician', () => (
                  <ClinicianProfileSettings />
                ))}
              </Match>
              <Match when={current() === 'downloads'}>
                {frame(
                  'downloads',
                  () => (
                    <DownloadsPage
                      {...(props.onContentChanged
                        ? { onContentChanged: props.onContentChanged }
                        : {})}
                    />
                  ),
                  'downloads-page',
                )}
              </Match>
              <Match when={current() === 'ai'}>
                {frame(
                  'ai',
                  () => (
                    <SettingsAiPage />
                  ),
                  undefined,
                  () => (
                    <SettingsAiHelp />
                  ),
                )}
              </Match>
              <Match when={current() === 'images'}>
                {frame('images', () => (
                  <SettingsImagesPage />
                ))}
              </Match>
              <Match when={current() === 'reference-images'}>
                <SettingsSubpage
                  icon="image-fill"
                  tone="orange"
                  title="Справочные изображения"
                  description="Иллюстрации к статьям справочника."
                  showBack
                  backHash={settingsParentHash('settings/images/reference') ?? SETTINGS_ROOT_HASH}
                  backLabel="К разделу «Изображения»"
                  headingLevel={pageHeading()}
                  compact={wide()}
                  testId="reference-images-page"
                >
                  <ReferenceImagesPage />
                </SettingsSubpage>
              </Match>
              <Match when={current() === 'appearance'}>
                {frame('appearance', () => (
                  <SettingsAppearancePage />
                ))}
              </Match>
              <Match when={current() === 'data'}>
                {frame(
                  'data',
                  () => (
                    <SettingsDataPage />
                  ),
                  undefined,
                  () => (
                    <SettingsDataHelp />
                  ),
                )}
              </Match>
            </Switch>
          </div>
        )}
      </Show>
    </section>
  );
}
