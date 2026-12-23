import { children, createMemo, createSignal, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import {
  HEADER_ROW_ATTRIBUTE,
  HEADER_TITLE_ATTRIBUTE,
  type HeaderAction,
  HeaderActions,
} from '@/components/HeaderActions';
import { type HelpSource, HelpSources } from '@/components/HelpSources';
import type { HeaderActionPriority } from '@/components/header-actions';
import { type PageHero, PageHeroBand, useHeroBleed, useHeroScroll } from '@/components/PageHero';
import { SheetPopover } from '@/components/SheetPopover';
import { visitRoute } from '@/state/app-back';

import '@/components/Page.css';

export interface PageHeaderSearch {
  readonly value: string;
  readonly onInput: (value: string) => void;
  readonly placeholder: string;
  readonly ariaLabel?: string;
  readonly onClear?: () => void;
  readonly inputRef?: (el: HTMLInputElement) => void;
  readonly testId?: string;
}

export interface PageHeaderFilter {
  readonly title?: string | undefined;
  readonly ariaLabel?: string | undefined;
  /** True (or count > 0) when a non-default filter is active. */
  readonly active?: boolean | undefined;
  readonly activeCount?: number | undefined;
  readonly testId?: string | undefined;
  readonly content: JSX.Element;
}

export interface PageProps {
  readonly class?: string;
  readonly navigation?: JSX.Element;
  readonly navigationClass?: string;
  readonly breadcrumbs?: JSX.Element;
  readonly icon?: JSX.Element;
  readonly title?: JSX.Element;
  readonly headerSearch?: PageHeaderSearch | undefined;
  readonly headerFilter?: PageHeaderFilter | undefined;
  /** The title takes the row's free width (a search field standing in for the title). */
  readonly titleFill?: boolean;
  /**
   * The section this page belongs to, as a small link above the title: a doctor who returns to a
   * tab and lands on one of its inner pages sees where they are («Лента › Источники»).
   */
  readonly parent?: { readonly label: string; readonly href: string } | undefined;
  readonly description?: JSX.Element;
  readonly actions?: JSX.Element;
  /**
   * Header buttons that fold into a «⋯» menu when the row runs out of width, lowest priority first
   * (`HeaderActions`). The «?» help takes part as a priority-1 action. Memoise the array.
   */
  readonly headerActions?: readonly HeaderAction[] | undefined;
  /** «Как это работает» and other explanations: a round «?» in the header opens it. */
  readonly help?: JSX.Element;
  /** Heading of the help panel; «Как это работает» by default. */
  readonly helpTitle?: string;
  /**
   * The sources behind the page's tool: folded under «Источники» at the end of the «?» help
   * (owner 2026-11-08). Pass them here rather than inside `help`, so every «?» lists them alike.
   */
  readonly helpSources?: readonly HelpSource[] | undefined;
  /**
   * How soon the «?» folds into «⋯» among `headerActions` (1 by default). A page whose main tool
   * must stay on top (the patient page's pencil) lets the «?» fold first.
   */
  readonly helpPriority?: HeaderActionPriority;
  /**
   * The page's band: the header sits on it, the page slides over it, and the header shrinks into a
   * bar that keeps its row (`app/page-heroes.ts`). Readers, forms and editors have none.
   */
  readonly hero?: PageHero | undefined;
  /**
   * A compact row in the band's own room, under the description (the header does not grow): the
   * doctor's counters on the patient list. Fades with the description as the header shrinks. Only
   * on a page with a `hero`.
   */
  readonly room?: JSX.Element;
  /** A compact control that stays directly below the hero header as it pins. */
  readonly pinnedFooter?: JSX.Element;
}

/**
 * Route header. With a back button or header tools the title sits in the same row between them
 * (AGENTS.md «Interface rules»); the description is one quiet line under that row.
 */
export function Page(props: PageProps): JSX.Element {
  const className = (base: string, extra?: string): string => (extra ? `${base} ${extra}` : base);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [filterOpen, setFilterOpen] = createSignal(false);
  const filterTitle = () => props.headerFilter?.title ?? 'Фильтры';
  const filterActive = () =>
    props.headerFilter?.active === true || (props.headerFilter?.activeCount ?? 0) > 0;
  // Each slot is built once: reading a JSX prop builds its elements again, and the header reads
  // them in several places (a search field or a menu in the row was rebuilt, losing its state).
  const slot = {
    title: children(() => props.title),
    navigation: children(() => props.navigation),
    actions: children(() => props.actions),
    breadcrumbs: children(() => props.breadcrumbs),
    description: children(() => props.description),
    icon: children(() => props.icon),
    room: children(() => props.room),
    pinnedFooter: children(() => props.pinnedFooter),
  };
  let headerElement: HTMLElement | undefined;
  let rowElement: HTMLDivElement | undefined;
  useHeroScroll(
    () => headerElement,
    () => rowElement,
    () => props.hero !== undefined && props.hero.ambient !== 'clouds',
  );
  useHeroBleed(
    () => headerElement,
    () => props.hero !== undefined,
  );
  const inline = (): boolean =>
    props.headerSearch !== undefined ||
    (slot.title() !== undefined &&
      slot.breadcrumbs() === undefined &&
      (slot.navigation() !== undefined ||
        slot.actions() !== undefined ||
        props.headerActions !== undefined ||
        props.headerFilter !== undefined ||
        props.help !== undefined));
  const helpTitle = (): string => props.helpTitle ?? 'Как это работает';
  const helpBody = (): JSX.Element => (
    <div class="page__help-body">
      {props.help}
      <Show when={props.helpSources}>{(sources) => <HelpSources sources={sources()} />}</Show>
    </div>
  );
  /** With `headerActions` the «?» is one of them (priority 1, first), so it folds into «⋯» too. */
  const foldableActions = createMemo((): readonly HeaderAction[] | undefined => {
    const own = props.headerActions;
    if (own === undefined) return undefined;
    if (props.help === undefined) return own;
    return [
      {
        id: 'help',
        label: helpTitle(),
        icon: 'question',
        priority: props.helpPriority ?? 1,
        panel: {
          content: helpBody,
          contentClass: 'page__help-panel',
        },
      },
      ...own,
    ];
  });

  const titleRow = (): JSX.Element => (
    <div
      class="page__title-row"
      classList={{
        'page__title-row--inline': inline(),
      }}
      {...(inline() ? { [HEADER_TITLE_ATTRIBUTE]: '' } : {})}
    >
      <Show when={slot.icon() !== undefined && !inline()}>
        <div class="page__icon" classList={{ 'page__icon--hero': props.hero !== undefined }}>
          {slot.icon()}
        </div>
      </Show>
      <div class="page__title" classList={{ 'page__title--fill': props.titleFill === true }}>
        <Show when={props.parent}>
          {(parent) => (
            <a
              class="page__parent"
              classList={{ 'page__parent--hero': props.hero !== undefined }}
              href={parent().href}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                visitRoute(parent().href);
              }}
            >
              {parent().label}
              <AppGlyph name="caret-right" class="page__parent-icon" />
            </a>
          )}
        </Show>
        {slot.title()}
      </div>
    </div>
  );

  return (
    <header
      ref={(element) => {
        headerElement = element;
      }}
      class={`page ${props.class ?? ''}`}
      classList={{
        'page--inline': inline(),
        'page--header-search': props.headerSearch !== undefined,
        'page--hero': props.hero !== undefined,
        'page--hero-trace': props.hero?.ambient === 'ecg',
        'page--hero-clouds': props.hero?.ambient === 'clouds',
        'page--hero-marble':
          props.hero !== undefined &&
          props.hero.ambient !== 'clouds' &&
          props.hero.ambient !== 'ink',
      }}
    >
      <Show when={props.hero}>{(hero) => <PageHeroBand hero={hero()} />}</Show>
      <Show
        when={
          props.headerSearch !== undefined ||
          props.headerFilter !== undefined ||
          slot.navigation() !== undefined ||
          slot.breadcrumbs() !== undefined ||
          slot.actions() !== undefined ||
          props.headerActions !== undefined ||
          props.help !== undefined
        }
      >
        <div
          ref={(element) => {
            rowElement = element;
          }}
          class="page__above-header"
          classList={{
            'page__above-header--hero': props.hero !== undefined,
            'page__above-header--search': props.headerSearch !== undefined,
          }}
          {...{ [HEADER_ROW_ATTRIBUTE]: '' }}
        >
          {/* The route's emblem: large and faint on the band at rest, cut at the band's edges, and
              gone by the time the header is a bar (components/PageHero.css). */}
          <Show when={props.hero?.emblem}>
            {(name) => (
              <span class="page-hero__emblem-clip" aria-hidden="true">
                <AppGlyph name={name()} class="page-hero__emblem" />
              </span>
            )}
          </Show>
          <Show when={slot.navigation() !== undefined}>
            <div class={className('page__left-actions', props.navigationClass)}>
              {slot.navigation()}
            </div>
          </Show>
          <Show when={slot.breadcrumbs() !== undefined}>
            <div class="page__breadcrumbs">{slot.breadcrumbs()}</div>
          </Show>
          <Show when={props.headerSearch} fallback={<Show when={inline()}>{titleRow()}</Show>}>
            <Show when={slot.title() !== undefined}>
              <div class="sr-only">{slot.title()}</div>
            </Show>
            <div class="page-header-search" {...{ [HEADER_TITLE_ATTRIBUTE]: '' }}>
              <AppGlyph name="search" class="page-header-search__icon" />
              <input
                class="page-header-search__input"
                type="search"
                size={1}
                value={props.headerSearch?.value ?? ''}
                placeholder={props.headerSearch?.placeholder}
                aria-label={props.headerSearch?.ariaLabel ?? props.headerSearch?.placeholder}
                autocomplete="off"
                data-fuzzy="true"
                data-search-focus-target="true"
                data-testid={props.headerSearch?.testId}
                ref={(element) => props.headerSearch?.inputRef?.(element)}
                onInput={(event) => props.headerSearch?.onInput(event.currentTarget.value)}
              />
              <button
                class="page-header-search__clear"
                classList={{
                  'page-header-search__clear--hidden': !props.headerSearch?.value.length,
                }}
                type="button"
                disabled={!props.headerSearch?.value.length}
                aria-label="Очистить поиск"
                title="Очистить поиск"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const search = props.headerSearch;
                  if (search?.onClear) search.onClear();
                  else search?.onInput('');
                }}
              >
                <AppGlyph name="close" class="page-header-search__clear-icon" />
              </button>
            </div>
          </Show>
          <Show when={props.headerFilter}>
            <SheetPopover
              open={filterOpen()}
              onOpenChange={setFilterOpen}
              alwaysPopover
              title={filterTitle()}
              triggerClass="page-header-filter"
              triggerClassList={{ 'page-header-filter--active': filterActive() }}
              triggerLabel={props.headerFilter?.ariaLabel ?? filterTitle()}
              triggerTitle={filterTitle()}
              triggerTestId={props.headerFilter?.testId ?? 'page-header-filter'}
              trigger={<AppGlyph name="funnel" class="page-header-filter__icon" />}
              contentClass="page-header-filter__panel"
              placement="bottom-end"
            >
              {props.headerFilter?.content}
            </SheetPopover>
          </Show>
          <Show
            when={
              slot.actions() !== undefined ||
              props.headerActions !== undefined ||
              props.help !== undefined
            }
          >
            <div class="page__right-actions">
              <Show when={foldableActions()}>
                {(actions) => <HeaderActions actions={actions()} />}
              </Show>
              <Show when={props.help !== undefined && props.headerActions === undefined}>
                <SheetPopover
                  open={helpOpen()}
                  onOpenChange={setHelpOpen}
                  title={helpTitle()}
                  triggerClass="page__help-button"
                  triggerLabel={helpTitle()}
                  triggerTitle={helpTitle()}
                  trigger={<AppGlyph name="question" class="page__help-icon" />}
                  contentClass="page__help-panel"
                  placement="bottom-end"
                >
                  {helpBody()}
                </SheetPopover>
              </Show>
              {slot.actions()}
            </div>
          </Show>
        </div>
      </Show>
      <Show
        when={
          (!inline() && (slot.icon() !== undefined || slot.title() !== undefined)) ||
          slot.description() !== undefined
        }
      >
        <div class="page__header" classList={{ 'page__header--hero': props.hero !== undefined }}>
          <Show when={!inline() && (slot.icon() !== undefined || slot.title() !== undefined)}>
            {titleRow()}
          </Show>
          <Show when={slot.description() !== undefined}>
            <p
              class="page__description"
              classList={{
                'page__description--inline': inline(),
                'page__description--hero': props.hero !== undefined,
              }}
            >
              {slot.description()}
            </p>
          </Show>
        </div>
      </Show>
      <Show when={props.hero}>
        {(hero) => (
          <div
            class="page__hero-room"
            classList={{
              'page__hero-room--trace': hero().ambient === 'ecg',
              'page__hero-room--clouds': hero().ambient === 'clouds',
              'page__hero-room--filled': slot.room() !== undefined,
            }}
            aria-hidden={slot.room() === undefined ? 'true' : undefined}
          >
            <Show when={slot.room() !== undefined}>
              <div class="page__hero-room-content">{slot.room()}</div>
            </Show>
          </div>
        )}
      </Show>
      <Show when={slot.pinnedFooter() !== undefined}>
        <div class="page__pinned-footer">{slot.pinnedFooter()}</div>
      </Show>
    </header>
  );
}
