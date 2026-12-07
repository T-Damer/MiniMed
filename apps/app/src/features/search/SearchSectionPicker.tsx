import type { MedicalDocumentSummary } from '@localmed/contracts';
import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  type JSX,
  onCleanup,
  Show,
} from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { ClinicalGlyph } from '@/components/ClinicalGlyph';
import { SearchField } from '@/components/SearchField';
import { SheetPopover } from '@/components/SheetPopover';
import type { SearchScope } from '@/features/search/ScopedMedicalCore';
import { SearchSectionDownload } from '@/features/search/SearchSectionDownload';
import type { SearchCatalogSection, SearchCatalogTool } from '@/features/search/searchCatalog';
import { RESULT_KIND_VISUALS } from '@/features/search/searchResultKindVisuals';
import {
  EMPTY_SEARCH_DOWNLOAD_BLOCK,
  NO_DOWNLOAD_BLOCKS,
  type SearchDownloadBlock,
  searchSectionDownloadBlocksSliced,
} from '@/features/search/searchSectionDownloads';
import type { SearchSectionDownloads } from '@/features/search/useSearchSectionDownloads';
import { formatCount } from '@/i18n/format-count';
import { matchesFuzzyQuery } from '@/state/fuzzy-text';
import { afterLayersClosed } from '@/state/history-layer';
import { findSpecialtyProfile, specialtyProfileSummary } from '@/state/specialty-profiles';

export function SpecialtyProfileBadges(props: {
  readonly specialtyProfiles: readonly string[];
  readonly onEdit?: (() => void) | undefined;
}): JSX.Element {
  const activeProfiles = createMemo(() =>
    props.specialtyProfiles.flatMap((id) => {
      const profile = findSpecialtyProfile(id);
      return profile ? [profile] : [];
    }),
  );
  const visibleProfileIcons = createMemo(() => activeProfiles().slice(0, 4));
  const extraProfileCount = () => Math.max(0, activeProfiles().length - 4);
  const profileSummary = () => specialtyProfileSummary(props.specialtyProfiles);
  return (
    <Show when={activeProfiles().length > 0}>
      <button
        type="button"
        class="search-section-picker__profiles"
        data-testid="section-picker-profile-badges"
        aria-label={`Профиль специальностей: ${profileSummary()}. Изменить`}
        title={`Специальности: ${profileSummary()}`}
        onClick={() => props.onEdit?.()}
      >
        <For each={visibleProfileIcons()}>
          {(profile) => (
            <span
              class={`search-section-picker__profile-dot search-section-picker__profile-dot--${profile.tone}`}
              title={profile.shortTitle}
            >
              <ClinicalGlyph name={profile.glyph} class="search-section-picker__profile-glyph" />
            </span>
          )}
        </For>
        <Show when={extraProfileCount() > 0}>
          <span class="search-section-picker__profile-more">+{extraProfileCount()}</span>
        </Show>
      </button>
    </Show>
  );
}

export function SearchSectionPicker(props: {
  readonly loading: boolean;
  readonly onOpen?: () => void;
  readonly compact?: boolean;
  readonly documents: readonly MedicalDocumentSummary[];
  readonly tools: readonly SearchCatalogTool[];
  readonly downloads: SearchSectionDownloads;
  readonly sections: readonly SearchCatalogSection[];
  readonly scope: SearchScope;
  readonly group: string | undefined;
  readonly specialtyProfiles?: readonly string[] | undefined;
  readonly onEditSpecialtyProfiles?: (() => void) | undefined;
  readonly onSelect: (scope: SearchScope, group?: string) => void;
}): JSX.Element {
  let menu: HTMLElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  const [open, setOpen] = createSignal(false);
  const downloads = props.downloads;
  // Deferred like the search home's own pass, so both ask with the same list and share one answer.
  const downloadDocuments = createDeferred(() => props.documents, { timeoutMs: 2000 });
  const [downloadBlocks, setDownloadBlocks] =
    createSignal<ReadonlyMap<string, SearchDownloadBlock>>(NO_DOWNLOAD_BLOCKS);
  createEffect(() => {
    downloads.preferenceRevision();
    const pending = searchSectionDownloadBlocksSliced(
      downloadDocuments(),
      props.tools,
      downloads.catalog(),
    );
    let current = true;
    onCleanup(() => {
      current = false;
    });
    void pending.then((blocks) => {
      if (current) setDownloadBlocks(() => blocks);
    });
  });
  const block = (scope: SearchScope, group = '') =>
    downloadBlocks().get(`${scope}/${group}`) ?? EMPTY_SEARCH_DOWNLOAD_BLOCK;
  const [query, setQuery] = createSignal('');
  const [expanded, setExpanded] = createSignal<SearchScope>();
  const selected = () => props.sections.find((section) => section.id === props.scope);
  const selectedGroup = () => selected()?.groups.find((group) => group.id === props.group);
  const rows = createMemo(() =>
    props.sections.flatMap((section) => {
      const matchesSection = matchesFuzzyQuery(query(), [section.label]);
      const groups = section.groups.filter(
        (group) => matchesSection || matchesFuzzyQuery(query(), [group.label]),
      );
      return matchesSection || groups.length ? [{ section, groups }] : [];
    }),
  );
  // A popover whose trigger has scrolled away floats over unrelated content; close it. Scrolling
  // that keeps the trigger on screen (reaching a lower row, scroll restoration) keeps it open.
  createEffect(() => {
    if (!open()) return;
    const close = (): void => {
      const rect = trigger?.getBoundingClientRect();
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) setOpen(false);
    };
    window.addEventListener('scroll', close, { passive: true });
    onCleanup(() => window.removeEventListener('scroll', close));
  });
  const select = (scope: SearchScope, group?: string): void => {
    // The sheet closes first (its history layer comes off); the section then changes the page's
    // own address, not the closed layer's.
    setOpen(false);
    afterLayersClosed(() => props.onSelect(scope, group));
  };
  const activeProfiles = createMemo(() =>
    (props.specialtyProfiles ?? []).flatMap((id) => {
      const profile = findSpecialtyProfile(id);
      return profile ? [profile] : [];
    }),
  );
  const profileSummary = () => specialtyProfileSummary(props.specialtyProfiles ?? []);
  return (
    <div class="search-section-picker-anchor">
      <SpecialtyProfileBadges
        specialtyProfiles={props.specialtyProfiles ?? []}
        onEdit={props.onEditSpecialtyProfiles}
      />
      <SheetPopover
        open={open()}
        onOpenChange={(value) => {
          setOpen(value);
          if (value) {
            setQuery('');
            setExpanded(props.group ? props.scope : undefined);
            props.onOpen?.();
            requestAnimationFrame(() => downloads.refresh());
          }
        }}
        title="Разделы поиска"
        triggerClass={
          props.compact
            ? 'search-source-picker search-source-picker--pending'
            : 'search-source-picker'
        }
        triggerLabel="Раздел поиска"
        triggerRef={(element) => {
          trigger = element;
          // The onboarding tour points at this control.
          element.dataset['tour'] = 'section-picker';
        }}
        contentClass="search-section-menu"
        contentRef={(element) => {
          menu = element;
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // Focusing without preventScroll scrolled the page (smoothly), which the scroll
          // handler above read as the user leaving and closed the menu right after opening.
          menu?.focus({ preventScroll: true });
        }}
        trigger={
          <>
            <AppGlyph
              name={
                selectedGroup()?.kinds.length === 1
                  ? RESULT_KIND_VISUALS[selectedGroup()?.kinds[0] ?? 'reference'].icon
                  : (selected()?.icon ?? 'book-open')
              }
              class="search-source-picker__icon"
            />
            <span
              class="search-source-picker__label"
              title={selectedGroup()?.label ?? selected()?.label}
            >
              {selectedGroup()?.label ?? selected()?.label}{' '}
              {/* Until documents load only tools are counted, so the total would jump (71 → 24 819). */}
              <Show
                when={!props.loading && (selectedGroup()?.count ?? selected()?.count) !== undefined}
              >
                ({formatCount(selectedGroup()?.count ?? selected()?.count ?? 0)})
              </Show>
            </span>
            <AppGlyph name="caret-down" class="search-source-picker__icon" />
          </>
        }
      >
        <Show when={props.onEditSpecialtyProfiles}>
          {(editProfiles) => (
            <button
              type="button"
              class="search-section-menu__profile"
              classList={{ 'search-section-menu__profile--active': activeProfiles().length > 0 }}
              data-testid="section-menu-profile-button"
              onClick={() => {
                setOpen(false);
                afterLayersClosed(() => editProfiles()());
              }}
            >
              <span class="search-section-menu__profile-icons" aria-hidden="true">
                <Show
                  when={activeProfiles().length > 0}
                  fallback={
                    <AppGlyph
                      name="sliders-horizontal"
                      class="search-section-menu__profile-glyph"
                    />
                  }
                >
                  <For each={activeProfiles().slice(0, 3)}>
                    {(profile) => (
                      <ClinicalGlyph
                        name={profile.glyph}
                        class="search-section-menu__profile-glyph"
                      />
                    )}
                  </For>
                </Show>
              </span>
              <span class="search-section-menu__profile-copy">
                <span class="search-section-menu__profile-title">Специальности профиля</span>
                <span class="search-section-menu__profile-value">{profileSummary()}</span>
              </span>
              <AppGlyph name="caret-right" class="search-section-menu__profile-caret" />
            </button>
          )}
        </Show>
        <SearchField
          class="search-section-menu__search"
          label="Найти раздел или подраздел"
          hideLabel
          placeholder="Найти раздел или подраздел…"
          value={query()}
          onInput={setQuery}
          onClear={() => setQuery('')}
        />
        <div class="search-section-menu__list scrollbar-themed">
          <div class="search-section-menu__items">
            <Index each={rows()}>
              {(row) => {
                const section = () => row().section;
                const groups = () => row().groups;
                const sectionSelected = () =>
                  props.scope === section().id &&
                  !props.group &&
                  !(
                    groups().length > 0 &&
                    (Boolean(query().trim()) || expanded() === section().id)
                  );
                return (
                  <div
                    class="search-section-menu__section"
                    classList={{
                      'search-section-menu__section--expanded':
                        groups().length > 0 &&
                        (Boolean(query().trim()) || expanded() === section().id),
                    }}
                  >
                    <div
                      class="search-section-menu__row"
                      classList={{
                        // The whole row carries the selection, not only the label button.
                        'search-section-menu__row--selected': sectionSelected(),
                      }}
                    >
                      <button
                        class="search-section-menu__option search-section-menu__option--top"
                        type="button"
                        aria-label={
                          section().count === undefined
                            ? section().label
                            : `${section().label} (${formatCount(section().count ?? 0)})`
                        }
                        onClick={() => select(section().id)}
                      >
                        <AppGlyph name={section().icon} class="search-section-menu__icon" />
                        <span class="search-section-menu__label">{section().label}</span>
                      </button>
                      <SearchSectionDownload
                        label={section().label}
                        block={block(section().id)}
                        downloads={downloads}
                        loading={props.loading}
                        noDownload={section().id === 'diagnosis' || section().id === 'personal'}
                      />
                      <span class="search-section-menu__count">
                        {section().count === undefined
                          ? ''
                          : props.loading
                            ? '…'
                            : formatCount(section().count ?? 0)}
                      </span>
                      <Show when={groups().length > 0}>
                        <button
                          class="search-section-menu__expand"
                          type="button"
                          aria-label={`Подразделы: ${section().label}`}
                          aria-expanded={Boolean(query().trim()) || expanded() === section().id}
                          onClick={() =>
                            setExpanded(expanded() === section().id ? undefined : section().id)
                          }
                        >
                          <AppGlyph
                            name={
                              query().trim() || expanded() === section().id
                                ? 'caret-up'
                                : 'caret-down'
                            }
                            class="search-section-menu__icon"
                          />
                        </button>
                      </Show>
                    </div>
                    <Show when={query().trim() || expanded() === section().id}>
                      <Index each={groups()}>
                        {(group) => {
                          const groupSelected = () =>
                            props.scope === section().id && props.group === group().id;
                          return (
                            <div
                              class="search-section-menu__row search-section-menu__row--child"
                              classList={{
                                'search-section-menu__row--selected': groupSelected(),
                              }}
                            >
                              <button
                                class="search-section-menu__option search-section-menu__option--child"
                                type="button"
                                aria-label={`${group().label} (${formatCount(group().count)})`}
                                onClick={() => select(section().id, group().id)}
                              >
                                <span class="search-section-menu__kinds">
                                  <For each={group().kinds}>
                                    {(kind) => (
                                      <span
                                        class="search-section-menu__kind"
                                        title={RESULT_KIND_VISUALS[kind].label}
                                      >
                                        <AppGlyph
                                          name={RESULT_KIND_VISUALS[kind].icon}
                                          class="search-section-menu__kind-icon"
                                        />
                                      </span>
                                    )}
                                  </For>
                                </span>
                                <span class="search-section-menu__label">{group().label}</span>
                              </button>
                              <SearchSectionDownload
                                label={group().label}
                                block={block(section().id, group().id)}
                                downloads={downloads}
                                loading={props.loading}
                              />
                              <span class="search-section-menu__count">
                                {props.loading ? '…' : formatCount(group().count)}
                              </span>
                            </div>
                          );
                        }}
                      </Index>
                    </Show>
                  </div>
                );
              }}
            </Index>
            <Show when={rows().length === 0}>
              <p class="search-section-menu__empty">Разделы не найдены</p>
            </Show>
          </div>
        </div>
      </SheetPopover>
    </div>
  );
}
