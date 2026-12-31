import type { MedicalCore, MedicalDocumentSummary } from '@localmed/contracts';
import { createTimeSlicer } from '@localmed/search-lexical';
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { ClinicalGlyph, documentClinicalSignals } from '@/components/ClinicalGlyph';
import { ClinicalTags } from '@/components/ClinicalTags';
import { IcdText } from '@/components/IcdText';
import { LayoutVirtualizedGrid } from '@/components/LayoutVirtualizedGrid';
import { OverlayDialog } from '@/components/OverlayDialog';
import { Page } from '@/components/Page';
import { PageSkeletonBody } from '@/components/PageSkeleton';
import { Heading } from '@/components/Text';
import { displayDocumentTitle } from '@/features/library/document-display';
import { KnowledgeGraph } from '@/features/library/KnowledgeGraph';
import { selectGraphNeighborhood } from '@/features/library/knowledge-graph-model';
import { audienceLabel } from '@/features/search/condition-clusters';
import { prepareNavigationDocuments } from '@/features/search/navigation-documents';
import { searchResultDocumentKind } from '@/features/search/ScopedMedicalCore';
import { RESULT_KIND_VISUALS } from '@/features/search/searchResultKindVisuals';
import { formatCount } from '@/i18n/format-count';
import { documentCountLabel, sourceTypeLibraryLabel, specialtyLabels } from '@/i18n/labels';
import { openDocumentOverlay } from '@/state/document-navigation';
import { experimentalModulesEnabled } from '@/state/experimental-modules';
import { prepareFuzzyQueryScore } from '@/state/fuzzy-text';
import { findSpecialtyProfile, specialtyProfileSummary } from '@/state/specialty-profiles';

interface DocumentLibraryProps {
  readonly core: MedicalCore;
  readonly embedded?: boolean;
  readonly hideGraphControl?: boolean;
  readonly query?: string;
  readonly documents?: readonly MedicalDocumentSummary[];
  readonly specialtyProfiles?: readonly string[] | undefined;
  readonly onEditSpecialty?: (() => void) | undefined;
}

type LibraryMode = 'list' | 'graph';

async function orderDocuments(
  documents: readonly MedicalDocumentSummary[],
  query: string,
  signal: AbortSignal,
): Promise<readonly MedicalDocumentSummary[] | undefined> {
  const slice = createTimeSlicer();
  const score = prepareFuzzyQueryScore(query);
  const byRank = new Map<number, MedicalDocumentSummary[]>();
  for (const document of documents) {
    const rank = query
      ? score(documentSearchValues(document))
      : /^\p{L}/u.test(displayDocumentTitle(document).trim())
        ? 2
        : 1;
    if (rank > 0) {
      let bucket = byRank.get(rank);
      if (!bucket) {
        bucket = [];
        byRank.set(rank, bucket);
      }
      bucket.push(document);
    }
    const due = slice();
    if (due) await due;
    if (signal.aborted) return undefined;
  }
  return [...byRank.keys()]
    .sort((left, right) => right - left)
    .flatMap((rank) => byRank.get(rank) ?? []);
}

function documentSearchValues(document: MedicalDocumentSummary): readonly string[] {
  return [
    document.title,
    document.shortTitle ?? '',
    sourceTypeLibraryLabel(document.sourceType),
    document.versionLabel,
    ...document.specialties,
    ...specialtyLabels(document.specialties),
  ];
}

export function DocumentLibrary(props: DocumentLibraryProps): JSX.Element {
  const [loadedDocuments, setDocuments] = createSignal<readonly MedicalDocumentSummary[]>();
  const documents = createMemo(() => props.documents ?? loadedDocuments());
  const [mode, setMode] = createSignal<LibraryMode>('list');
  const [graphShowAll, setGraphShowAll] = createSignal(false);
  const openGraph = (): void => {
    setGraphShowAll(false);
    setMode('graph');
  };
  const [filter, setFilter] = createSignal('');
  const [error, setError] = createSignal<string>();
  const [filteredDocuments, setFilteredDocuments] =
    createSignal<readonly MedicalDocumentSummary[]>();
  const activeProfiles = createMemo(() =>
    (props.specialtyProfiles ?? []).flatMap((id) => {
      const profile = findSpecialtyProfile(id);
      return profile ? [profile] : [];
    }),
  );

  createEffect(() => {
    const query = (props.query ?? filter()).trim();
    const source = documents();
    if (!source) return;
    const pending = new AbortController();
    const apply = async () => {
      const ordered = await orderDocuments(source, query, pending.signal);
      if (ordered && !pending.signal.aborted) {
        setFilteredDocuments(ordered);
      }
    };
    const timer = query ? window.setTimeout(() => void apply(), 120) : undefined;
    if (!query) void apply();
    onCleanup(() => {
      pending.abort();
      window.clearTimeout(timer);
    });
  });

  const graphSelection = createMemo(() => {
    if (mode() !== 'graph' || !experimentalModulesEnabled()) return { documents: [], total: 0 };
    const filtered = filteredDocuments() ?? [];
    return graphShowAll()
      ? { documents: filtered, total: filtered.length, focused: false }
      : selectGraphNeighborhood(filtered);
  });

  createEffect(() => {
    if (props.documents !== undefined) return;
    const core = props.core;
    const pending = new AbortController();
    setError(undefined);
    void (async () => {
      const result = await (core.listNavigationDocuments?.('lookup') ?? core.listDocuments());
      if (pending.signal.aborted) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      const readable = await prepareNavigationDocuments(result.value, pending.signal);
      if (readable && !pending.signal.aborted) setDocuments(readable);
    })();
    onCleanup(() => pending.abort());
  });

  return (
    <section
      class="archive-page"
      classList={{ 'page-surface': !props.embedded, 'page-grain': !props.embedded }}
      aria-label="Архив документов"
    >
      <Show when={!props.embedded}>
        <Page
          hero={PAGE_HEROES.library}
          class="archive-library-page-header"
          icon={<AppGlyph name="book-open" class="page__icon-glyph" />}
          title={<Heading depth={1}>Документы</Heading>}
          headerSearch={
            props.query === undefined
              ? {
                  value: filter(),
                  onInput: setFilter,
                  onClear: () => setFilter(''),
                  placeholder: 'Документы',
                  ariaLabel: 'Поиск по документам',
                }
              : undefined
          }
          description="Рекомендации, лекарства и нормативные документы."
          actions={
            <fieldset class="library-mode-tabs library-mode-tabs--page-header">
              <legend class="sr-only">Представление библиотеки</legend>
              <button
                classList={{ active: mode() === 'list' }}
                type="button"
                onClick={() => setMode('list')}
              >
                <AppGlyph name="list" /> Список
              </button>
              <Show when={experimentalModulesEnabled()}>
                <button
                  classList={{ active: mode() === 'graph' }}
                  type="button"
                  disabled={!documents()?.length}
                  onClick={() => openGraph()}
                >
                  <AppGlyph name="graph" /> Карта связей
                </button>
              </Show>
            </fieldset>
          }
        />
      </Show>

      <Show when={props.embedded && !props.hideGraphControl && experimentalModulesEnabled()}>
        <div class="library-embedded-toolbar">
          <Button
            class="library-embedded-graph-button"
            variant="primary"
            type="button"
            disabled={!documents()?.length}
            onClick={() => openGraph()}
            icon={<AppGlyph name="graph" class="library-embedded-graph-button__icon" />}
          >
            Карта связей
          </Button>
        </div>
      </Show>

      <Show when={error()}>{(message) => <div class="error-card">{message()}</div>}</Show>

      <Show when={mode() === 'graph' && experimentalModulesEnabled()}>
        <Show
          when={props.embedded}
          fallback={
            <KnowledgeGraph
              documents={graphSelection().documents}
              total={graphSelection().total}
              onShowAll={() => setGraphShowAll(true)}
              selectedId={undefined}
              onSelect={(id) => {
                setMode('list');
                openDocumentOverlay(id);
              }}
            />
          }
        >
          <OverlayDialog
            open
            title="Карта связей"
            subtitle={documentCountLabel(graphSelection().total)}
            class="knowledge-graph-dialog"
            presentation="screen"
            onClose={() => setMode('list')}
          >
            <KnowledgeGraph
              variant="dialog"
              documents={graphSelection().documents}
              total={graphSelection().total}
              onShowAll={() => setGraphShowAll(true)}
              selectedId={undefined}
              onSelect={(id) => {
                setMode('list');
                openDocumentOverlay(id);
              }}
            />
          </OverlayDialog>
        </Show>
      </Show>

      <Show when={mode() === 'list'}>
        <div
          class="document-library-grid"
          classList={{ 'document-library-grid--embedded': props.embedded }}
        >
          <Show when={!filteredDocuments() && !error()}>
            <div
              class="document-library-grid__loading"
              role="status"
              aria-label="Открываем список документов"
            >
              <PageSkeletonBody lines={6} />
            </div>
          </Show>
          <Show when={filteredDocuments()}>
            <div class="document-library-grid__header" data-testid="document-library-header">
              <span class="document-library-grid__count-pill">
                <AppGlyph name="books" class="document-library-grid__count-icon" />
                <span class="document-library-grid__total">
                  {filteredDocuments()?.length === documents()?.length
                    ? documentCountLabel(documents()?.length ?? 0)
                    : `${formatCount(filteredDocuments()?.length ?? 0)} из ${documentCountLabel(documents()?.length ?? 0)}`}
                </span>
              </span>
              <Show when={activeProfiles().length > 0}>
                <Show
                  when={props.onEditSpecialty}
                  fallback={
                    <span
                      class="document-library-grid__profile-pill"
                      data-testid="document-library-profile-pill"
                    >
                      <span class="document-library-grid__profile-icons" aria-hidden="true">
                        <For each={activeProfiles().slice(0, 3)}>
                          {(profile) => (
                            <ClinicalGlyph
                              name={profile.glyph}
                              class="document-library-grid__profile-glyph"
                            />
                          )}
                        </For>
                      </span>
                      <span class="document-library-grid__profile-label">
                        Сначала: {specialtyProfileSummary(props.specialtyProfiles ?? [])}
                      </span>
                    </span>
                  }
                >
                  {(editSpecialty) => (
                    <button
                      type="button"
                      class="document-library-grid__profile-pill document-library-grid__profile-pill--interactive"
                      data-testid="document-library-profile-pill"
                      aria-label={`Изменить профиль поиска: ${specialtyProfileSummary(props.specialtyProfiles ?? [])}`}
                      onClick={() => editSpecialty()()}
                    >
                      <span class="document-library-grid__profile-icons" aria-hidden="true">
                        <For each={activeProfiles().slice(0, 3)}>
                          {(profile) => (
                            <ClinicalGlyph
                              name={profile.glyph}
                              class="document-library-grid__profile-glyph"
                            />
                          )}
                        </For>
                      </span>
                      <span class="document-library-grid__profile-label">
                        Сначала: {specialtyProfileSummary(props.specialtyProfiles ?? [])}
                      </span>
                      <AppGlyph
                        name="caret-down"
                        class="document-library-grid__profile-caret"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </Show>
              </Show>
            </div>
          </Show>
          <Show when={filteredDocuments()?.length}>
            <div
              class={
                props.embedded
                  ? 'document-library-grid__virtual-list'
                  : 'document-library-grid__virtual-cards'
              }
            >
              <LayoutVirtualizedGrid
                data={filteredDocuments() ?? []}
                {...(props.embedded ? { columns: 1 } : {})}
                rowSize={props.embedded ? 68 : 136}
              >
                {(document, index) => {
                  const kind = searchResultDocumentKind(document);
                  const visual = RESULT_KIND_VISUALS[kind];
                  if (props.embedded) {
                    const signal = documentClinicalSignals(document).find(
                      (item) => item.icon !== 'overview',
                    );
                    const detail =
                      specialtyLabels(document.specialties).join(' · ') || visual.label;
                    const audience =
                      kind === 'clinical-recommendation'
                        ? audienceLabel(document.metadata, {
                            ageGroups: document.ageGroups,
                            title: document.title,
                          })
                        : undefined;
                    return (
                      <button
                        type="button"
                        class="source-document-row"
                        title={displayDocumentTitle(document)}
                        onClick={() =>
                          openDocumentOverlay(document.id, null, {
                            title: displayDocumentTitle(document),
                          })
                        }
                      >
                        <span class="source-document-row__icon">
                          {signal ? (
                            <ClinicalGlyph name={signal.icon} />
                          ) : (
                            <AppGlyph name={visual.icon} />
                          )}
                        </span>
                        <strong class="source-document-row__title">
                          <IcdText text={displayDocumentTitle(document)} />
                          <Show when={audience === 'дети'}>
                            <span class="source-document-row__audience">Дети</span>
                          </Show>
                        </strong>
                        <span class="source-document-row__detail">{detail}</span>
                      </button>
                    );
                  }
                  return (
                    <button
                      class="document-library-card catalog-card paper-card"
                      type="button"
                      onClick={() =>
                        openDocumentOverlay(document.id, null, {
                          title: displayDocumentTitle(document),
                        })
                      }
                    >
                      <span class="catalog-card__tags">
                        <span class="catalog-card__index">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <AppGlyph name={visual.icon} class="unified-catalog__icon" />
                        <ClinicalTags title={document.title} specialties={document.specialties} />
                      </span>
                      <strong class="catalog-card__title">
                        <IcdText text={document.title} />
                      </strong>
                      <span class="catalog-card__description">{visual.label}</span>
                    </button>
                  );
                }}
              </LayoutVirtualizedGrid>
            </div>
          </Show>
          <Show when={filteredDocuments()?.length === 0}>
            <div class="reader-empty library-empty paper-card">
              <h2 class="library-empty__title">Документы не найдены</h2>
              <p class="library-empty__description">
                Попробуйте название заболевания, специальность или тип источника.
              </p>
            </div>
          </Show>
        </div>
      </Show>
    </section>
  );
}
