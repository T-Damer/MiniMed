import type {
  CompiledDrugRecord,
  CoreIdentityHit,
  LocalMedError,
  MedicalCore,
  Result,
  SearchResponse,
  SearchResultGroup,
} from '@localmed/contracts';
import { err, localMedError } from '@localmed/contracts';
import { createEffect, createSignal, For, type JSX, on, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import {
  loadDrugCodebook,
  normalizeLookupKey,
} from '@/features/medications/codebook/drug-codebook-load';
import {
  type LocalGlossaryEntry,
  lookupLocalGlossary,
} from '@/features/reader-dictionary/clinical-abbreviations';
import {
  type DocumentTerm,
  findDocumentTerm,
  parseDocumentTerms,
} from '@/features/reader-dictionary/document-terms';
import { loadEtymology } from '@/features/reader-dictionary/etymology';
import {
  closeReaderDictionary,
  readerDictionaryRequest,
} from '@/features/reader-dictionary/reader-dictionary-state';
import {
  resolveSelectionTerm,
  type SelectionLookup,
  selectionLookupQueries,
} from '@/features/reader-dictionary/selection-term';
import {
  CoreIdentityMatches,
  DefinitionDialog,
  type DefinitionSelection,
} from '@/features/search/CoreIdentityMatches';
import { selectDefinitionPreview } from '@/features/search/definition-preview';
import { openDocumentInArchive, openDocumentOverlay } from '@/state/document-navigation';
import { requestSearchEverywhere } from '@/state/search-history';
import '@/features/reader-dictionary/reader-dictionary.css';

const RESULTS_SHOWN = 5;
/** Hard cap per dictionary core search so a cold/busy store never leaves the dictionary spinning forever. */
const DICTIONARY_SEARCH_TIMEOUT_MS = 6_000;

function searchWithTimeout(
  run: () => Promise<Result<SearchResponse, LocalMedError>>,
  timeoutMs = DICTIONARY_SEARCH_TIMEOUT_MS,
): Promise<Result<SearchResponse, LocalMedError>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    run().finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    new Promise<Result<SearchResponse, LocalMedError>>((resolve) => {
      timer = setTimeout(
        () =>
          resolve(err(localMedError('DATABASE_UNAVAILABLE', 'Превышено время ожидания поиска.'))),
        timeoutMs,
      );
    }),
  ]);
}

type LookupState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly lookup: SelectionLookup }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'error'; readonly message: string };

const termsByDocument = new Map<string, Promise<readonly DocumentTerm[]>>();

/** The document's own terms, read once per document; a document that cannot be read has none. */
function documentTermsOf(core: MedicalCore, documentId: string): Promise<readonly DocumentTerm[]> {
  let terms = termsByDocument.get(documentId);
  if (!terms) {
    terms = core.getDocument(documentId).then(
      (result) => (result.ok ? parseDocumentTerms(result.value.sections) : []),
      () => [],
    );
    termsByDocument.set(documentId, terms);
    if (termsByDocument.size > 8) {
      const oldest = termsByDocument.keys().next().value;
      if (oldest !== undefined) termsByDocument.delete(oldest);
    }
  }
  return terms;
}

function firstAnchor(group: SearchResultGroup): string | null {
  return group.results[0]?.anchor ?? null;
}

/**
 * «Найти в словаре»: the definition preview of a word or phrase selected in a reader — the same
 * card search shows above its results (definition in the source's own words, its source, other
 * senses, «Подробнее») — with the entry's origin when the installed dictionary states one. A
 * selection no dictionary names shows the documents found for it and «Искать везде».
 */
export function ReaderDictionarySheet(props: {
  readonly core: MedicalCore | undefined;
  readonly onContentChanged: () => Promise<void>;
}): JSX.Element {
  const [definition, setDefinition] = createSignal<DefinitionSelection>();
  const [state, setState] = createSignal<LookupState>({ kind: 'loading' });
  // The last request stays on screen while the sheet plays its exit.
  const [shown, setShown] = createSignal(readerDictionaryRequest());
  const [origin, setOrigin] = createSignal<readonly string[]>([]);
  // What the document being read says about the selection itself; shown above everything else.
  const [ownTerm, setOwnTerm] = createSignal<DocumentTerm>();
  const [glossaryEntry, setGlossaryEntry] = createSignal<LocalGlossaryEntry>();
  const [matchedDrug, setMatchedDrug] = createSignal<CompiledDrugRecord>();
  const [originError, setOriginError] = createSignal(false);
  let generation = 0;

  createEffect(
    on(
      () => [readerDictionaryRequest(), props.core] as const,
      ([request, core]) => {
        if (!request) return;
        setShown(request);
        const token = ++generation;
        setState({ kind: 'loading' });
        setOrigin([]);
        setOriginError(false);
        setOwnTerm(undefined);
        const lookupCandidates = selectionLookupQueries(request.text);
        setGlossaryEntry(lookupLocalGlossary([request.text, ...lookupCandidates]));
        setMatchedDrug(undefined);
        void loadDrugCodebook()
          .then((loaded) => {
            if (token !== generation || !loaded) return;
            for (const cand of [request.text, ...lookupCandidates]) {
              const key = normalizeLookupKey(cand);
              const found =
                loaded.byInn.get(key) ?? loaded.byTradeName.get(key) ?? loaded.bySlug.get(key);
              if (found) {
                setMatchedDrug(found);
                return;
              }
            }
          })
          .catch(() => undefined);
        if (!core) {
          setState({ kind: 'error', message: 'Поиск ещё не готов.' });
          return;
        }
        if (request.documentId) {
          void documentTermsOf(core, request.documentId).then((terms) => {
            if (token === generation) setOwnTerm(findDocumentTerm(terms, request.text));
          });
        }
        void resolveSelectionTerm(
          request.text,
          (query) =>
            searchWithTimeout(() =>
              core.search({
                query,
                mode: 'lexical',
                analysisMode: 'lookup',
                filters: {},
                limit: 8,
                includeSuggestions: false,
                quick: true,
              }),
            ),
          { contextPhrase: request.contextPhrase },
        ).then(
          async (lookup) => {
            if (token !== generation) return;
            if (!lookup) {
              setState({ kind: 'invalid' });
              return;
            }
            setState({ kind: 'ready', lookup });
            const primary = selectDefinitionPreview(lookup.identities, lookup.matched)?.main
              .primary;
            if (!primary) return;
            try {
              const notes = await loadEtymology(core, primary);
              if (token === generation) setOrigin(notes.map((note) => note.statement));
            } catch {
              if (token === generation) setOriginError(true);
            }
          },
          (cause: unknown) => {
            if (token !== generation) return;
            setState({
              kind: 'error',
              message: cause instanceof Error ? cause.message : 'Не удалось выполнить поиск.',
            });
          },
        );
      },
    ),
  );

  const title = (): string => {
    const current = state();
    return current.kind === 'ready' ? current.lookup.text : (shown()?.text ?? 'Словарь');
  };
  const searchAll = (text: string): void => {
    closeReaderDictionary();
    requestSearchEverywhere(text);
  };
  const openGroup = (group: SearchResultGroup): void => {
    closeReaderDictionary();
    // Never force `preferSummary: true` on medication documents so full substance/drug cards open directly.
    const isDrugDoc =
      group.documentId.startsWith('esklp.mnn.') ||
      group.documentId.startsWith('drug.') ||
      group.documentId.startsWith('med.');
    if (isDrugDoc) {
      openDocumentInArchive(group.documentId, firstAnchor(group));
    } else {
      openDocumentOverlay(group.documentId, firstAnchor(group), { preferSummary: true });
    }
  };
  const openMatchedDrug = (drug: CompiledDrugRecord): void => {
    closeReaderDictionary();
    openDocumentInArchive(`esklp.mnn.${drug.slug}`, null);
  };

  return (
    <OverlayDialog
      open={readerDictionaryRequest() !== undefined}
      title={title()}
      onClose={closeReaderDictionary}
    >
      <div class="reader-dictionary" data-testid="reader-dictionary">
        <Show when={ownTerm()}>
          {(term) => (
            <section
              class="reader-dictionary__own"
              aria-label="В этом документе"
              data-testid="reader-dictionary-own"
            >
              <h3 class="reader-dictionary__own-title">В этом документе</h3>
              <p class="reader-dictionary__own-text">
                <span class="reader-dictionary__own-term">{term().term}</span> — {term().meaning}
              </p>
            </section>
          )}
        </Show>
        <Show when={glossaryEntry()}>
          {(entry) => (
            <section
              class="reader-dictionary__own"
              aria-label="Термин и сокращение"
              data-testid="reader-dictionary-glossary"
            >
              <h3 class="reader-dictionary__own-title">Значение</h3>
              <p class="reader-dictionary__own-text">
                <span class="reader-dictionary__own-term">{entry().term}</span> —{' '}
                {entry().expansion}
              </p>
              <Show when={entry().detail}>
                {(detail) => <p class="reader-dictionary__note">{detail()}</p>}
              </Show>
            </section>
          )}
        </Show>
        <Show when={matchedDrug()}>
          {(drug) => (
            <section
              class="reader-dictionary__own"
              aria-label="Препарат"
              data-testid="reader-dictionary-drug"
            >
              <h3 class="reader-dictionary__own-title">Препарат</h3>
              <button
                type="button"
                class="reader-dictionary__result"
                onClick={() => openMatchedDrug(drug())}
              >
                <span class="reader-dictionary__result-title">{drug().inn}</span>
                <Show when={drug().atc.length > 0}>
                  <span class="reader-dictionary__result-meta">{drug().atc.join(', ')}</span>
                </Show>
              </button>
            </section>
          )}
        </Show>
        <Show when={state().kind === 'loading'}>
          <p class="reader-dictionary__status" role="status" aria-label="Ищем в словаре">
            <span class="reader-dictionary__spinner" aria-hidden="true" />
          </p>
        </Show>
        <Show when={state().kind === 'invalid'}>
          <p class="reader-dictionary__status" role="status">
            Выделите слово или короткую фразу.
          </p>
        </Show>
        <Show
          when={(() => {
            const current = state();
            return current.kind === 'error' ? current.message : undefined;
          })()}
        >
          {(message) => (
            <p class="reader-dictionary__status reader-dictionary__status--error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <Show
          when={(() => {
            const current = state();
            return current.kind === 'ready' ? current.lookup : undefined;
          })()}
        >
          {(lookup) => (
            <>
              <Show when={lookup().correction}>
                {(correction) => (
                  <p class="reader-dictionary__note" data-testid="reader-dictionary-correction">
                    Показано по: {correction().correctedQuery}
                  </p>
                )}
              </Show>
              <Show
                when={lookup().identities.length > 0 && props.core}
                fallback={
                  <ResultsList
                    groups={
                      lookup().groups.length > 0 ? lookup().groups : (lookup().mentionGroups ?? [])
                    }
                    text={lookup().text}
                    onOpen={openGroup}
                    onSearchAll={searchAll}
                  />
                }
              >
                {(core) => (
                  <>
                    <CoreIdentityMatches
                      hits={lookup().identities as readonly CoreIdentityHit[]}
                      query={lookup().matched}
                      groups={lookup().groups}
                      core={core() as MedicalCore}
                      onOpenDefinition={setDefinition}
                    />
                    <Show when={origin().length > 0}>
                      <section class="reader-dictionary__origin" aria-label="Происхождение">
                        <h3 class="reader-dictionary__origin-title">Происхождение</h3>
                        <For each={origin()}>
                          {(statement) => (
                            <blockquote class="reader-dictionary__origin-text">
                              {statement}
                            </blockquote>
                          )}
                        </For>
                      </section>
                    </Show>
                    <Show when={originError()}>
                      <p class="reader-dictionary__note" role="alert">
                        Не удалось прочитать происхождение слова.
                      </p>
                    </Show>
                    <SearchAllButton text={lookup().text} onSearchAll={searchAll} />
                  </>
                )}
              </Show>
              <Show when={(lookup().wordBreakdowns?.length ?? 0) > 0}>
                <section
                  class="reader-dictionary__breakdown"
                  aria-label="Значения отдельных слов"
                  data-testid="reader-dictionary-breakdown"
                >
                  <h3 class="reader-dictionary__own-title">По словам</h3>
                  <For each={lookup().wordBreakdowns ?? []}>
                    {(part) => (
                      <div class="reader-dictionary__breakdown-item">
                        <strong class="reader-dictionary__own-term">{part.word}</strong>
                        <Show
                          when={part.identities.length > 0 && props.core}
                          fallback={
                            <Show when={part.groups[0]}>
                              {(first) => (
                                <button
                                  type="button"
                                  class="reader-dictionary__result"
                                  onClick={() => openGroup(first())}
                                >
                                  <span class="reader-dictionary__result-title">
                                    {first().title}
                                  </span>
                                </button>
                              )}
                            </Show>
                          }
                        >
                          {(core) => (
                            <CoreIdentityMatches
                              hits={part.identities.slice(0, 1) as readonly CoreIdentityHit[]}
                              query={part.matched}
                              groups={part.groups}
                              core={core() as MedicalCore}
                              onOpenDefinition={setDefinition}
                            />
                          )}
                        </Show>
                      </div>
                    )}
                  </For>
                </section>
              </Show>
            </>
          )}
        </Show>
      </div>
      <DefinitionDialog
        selection={definition()}
        core={props.core}
        onContentChanged={props.onContentChanged}
        onClose={() => setDefinition(undefined)}
      />
    </OverlayDialog>
  );
}

function SearchAllButton(props: {
  readonly text: string;
  readonly onSearchAll: (text: string) => void;
}): JSX.Element {
  return (
    <button
      type="button"
      class="reader-dictionary__action"
      data-testid="reader-dictionary-search-all"
      onClick={() => props.onSearchAll(props.text)}
    >
      <AppGlyph name="search" class="reader-dictionary__action-icon" />
      Искать везде
    </button>
  );
}

function ResultsList(props: {
  readonly groups: readonly SearchResultGroup[];
  readonly text: string;
  readonly onOpen: (group: SearchResultGroup) => void;
  readonly onSearchAll: (text: string) => void;
}): JSX.Element {
  return (
    <>
      <p class="reader-dictionary__note" data-testid="reader-dictionary-empty">
        В словаре нет определения.
      </p>
      <Show when={props.groups.length > 0}>
        <ul class="reader-dictionary__results" aria-label="Найдено в документах">
          <For each={props.groups.slice(0, RESULTS_SHOWN)}>
            {(group) => (
              <li class="reader-dictionary__result-item">
                <button
                  type="button"
                  class="reader-dictionary__result"
                  onClick={() => props.onOpen(group)}
                >
                  <span class="reader-dictionary__result-title">{group.title}</span>
                  <Show when={group.results[0]?.snippet}>
                    {(snippet) => (
                      <span class="reader-dictionary__result-snippet">
                        {snippet().replace(/^…\s*/u, '')}
                      </span>
                    )}
                  </Show>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <SearchAllButton text={props.text} onSearchAll={props.onSearchAll} />
    </>
  );
}
