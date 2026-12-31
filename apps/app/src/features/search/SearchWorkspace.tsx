import { Popover } from '@kobalte/core/popover';
import type {
  ChunkContext,
  CompiledKrBriefing,
  LocalMedError,
  MedicalCore,
  MedicalDocumentSummary,
  QueryAnalysis,
  QueryFact,
  Result,
  SearchFilters,
  SearchRequest,
  SearchResponse,
  SearchResult,
  SearchResultGroup,
  SearchSuggestion,
} from '@localmed/contracts';
import {
  exactMedicationPrimary,
  matchInformalMixtureQuery,
  sharesMedicationSubstance,
} from '@localmed/core';
import { classifyMedicalQueryIntent } from '@localmed/search-lexical';
import {
  batch,
  children,
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
  untrack,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { afterBootReveal } from '@/app/boot-surface';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { DocumentText } from '@/components/DocumentText';
import { ListGroup } from '@/components/ListRow';
import { QueryEmptyState } from '@/components/QueryEmptyState';
import { ScrollStripArrows } from '@/components/ScrollStripArrows';
import { isCoreReadFailure } from '@/composition/calm-core-errors';
import { saveCalculatorLaunchDraft } from '@/features/calculators/calculator-launch-draft';
import {
  CALCULATOR_PACKS_EVENT,
  loadCalculatorInstallationState,
  setDatabaseCalculatorIds,
} from '@/features/calculators/calculator-packs';
import {
  clearDownloadedCalculators,
  getCalculatorRegistry,
  registerDownloadedCalculator,
  searchCalculators,
} from '@/features/calculators/calculator-registry';
import { getCalculatorSchema } from '@/features/calculators/calculator-schema-catalog';
import type { AvailableCalculatorDefinition } from '@/features/calculators/calculator-types';
import { loadKrBriefing, peekKrBriefing } from '@/features/clinical/kr-briefings-load';
import { ComparisonSuggestionCard } from '@/features/drug-comparison/ComparisonSuggestionCard';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';

const LazyKrScheme = lazy(() =>
  import('@/features/clinical/KrScheme').then((mod) => ({ default: mod.KrScheme })),
);

import { parseComparisonQuery } from '@/features/drug-comparison/comparison-query';
import { InteractionSuggestionCard } from '@/features/drug-interactions/InteractionSuggestionCard';
import { parseInteractionQuery } from '@/features/drug-interactions/interaction-query';
import { isIcd11DocumentId } from '@/features/icd11/icd11-document';
import { DocumentLibrary } from '@/features/library/DocumentLibrary';
import {
  createDocumentLinkMatcher,
  type DocumentLinkMatcher,
  documentLinkMatcherFor,
  prepareDocumentLinkMatcher,
} from '@/features/library/document-medication-links';
import { MedicationSafetyCard } from '@/features/medication-safety/MedicationSafetyCard';
import { parseSafetyQuery } from '@/features/medication-safety/safety-query';
import { prepareInstalledSubstanceReader } from '@/features/medications/installed-substance-reader';
import { hasInstalledAddons } from '@/features/modules/browser-module-runtime';
import { CLINICAL_REGISTRY_URL } from '@/features/modules/clinical-registry-links';
import { loadedModuleCatalog, loadModuleCatalog } from '@/features/modules/module-catalog-state';
import { getContentModuleRuntime } from '@/features/modules/module-runtime-service';
import { PersonalNoteMatches } from '@/features/notes/PersonalNoteMatches';
import { DoseCard } from '@/features/prescription/DoseCard';
import type { DoseIndex } from '@/features/prescription/dose-index';
import { loadDoseIndex } from '@/features/prescription/dose-load';
import { parseDoseQuery } from '@/features/prescription/dose-query';
import { titleNamesWords } from '@/features/reader-dictionary/selection-term';
import { appendRefinedResponse, orderQuickAnswer } from '@/features/search/append-refined';
import { CalculatorSuggestionCard } from '@/features/search/CalculatorSuggestionCard';
import { ClinicalAnalysisNote } from '@/features/search/ClinicalAnalysisNote';
import {
  CoreIdentityMatches,
  DefinitionDialog,
  type DefinitionSelection,
} from '@/features/search/CoreIdentityMatches';
import {
  type CalculatorSchemaWithSearch,
  resolveCalculatorSuggestion,
} from '@/features/search/calculator-suggestion';
import {
  calculatorToolTrigger,
  parseCalculatorToolMention,
  replaceCalculatorToolTrigger,
} from '@/features/search/calculator-tool-mention';
import {
  type ParsedClinicalAspectQuery,
  parseClinicalAspectQuery,
} from '@/features/search/clinical-aspect-query';
import { clinicalStage } from '@/features/search/clinical-stages';
import {
  audienceLabel,
  clusterResultGroups,
  type ResultCluster,
  type ResultSections,
  splitResultSections,
} from '@/features/search/condition-clusters';
import { DrugClassCard } from '@/features/search/DrugClassCard';
import { DrugClassSafetyCard } from '@/features/search/DrugClassSafetyCard';
import { DrugSituationCard } from '@/features/search/DrugSituationCard';
import {
  clinicalSectionTarget,
  readDiscoveryClinicalTitles,
} from '@/features/search/discovery-clinical-titles';
import { parseDrugClassSafetyQuery } from '@/features/search/drug-class-safety-query';
import { parseDrugSituationQuery } from '@/features/search/drug-situation-query';
import { InformalMixtureCard } from '@/features/search/InformalMixtureCard';
import { icdParentCode, searchTitleForDocument } from '@/features/search/icd-result-title';
import {
  extractKrAspectBrief,
  type KrAspectBriefSnippet,
  krOfficialIdFromDocumentId,
} from '@/features/search/kr-aspect-brief';
import { OfflineCatalogResults } from '@/features/search/OfflineCatalogResults';
import {
  documentMatchesSearchScope,
  inferSearchScope,
  ScopedMedicalCore,
  type SearchScope,
  SOURCE_COLLECTIONS,
  searchModeForScope,
  searchResultDocumentKind,
  searchResultDocumentType,
} from '@/features/search/ScopedMedicalCore';
import { SearchCorrectionOverlay } from '@/features/search/SearchCorrectionOverlay';
import { SearchExamples } from '@/features/search/SearchExamples';
import {
  type SearchMeaning,
  SearchMeaningChoices,
  SearchTitleExtras,
} from '@/features/search/SearchMeaningChoices';
import { SearchMoreBelow } from '@/features/search/SearchMoreBelow';
import { type ResultSource, SearchResultGroupCard } from '@/features/search/SearchResultGroupCard';
import { SearchResultsSkeleton } from '@/features/search/SearchResultsSkeleton';
import { SearchScopeFallbackList } from '@/features/search/SearchScopeFallbackList';
import { SearchSourceNote } from '@/features/search/SearchSourceNote';
import { correctionPieces } from '@/features/search/search-correction';
import {
  meaningsBeyondResults,
  titleMatchesBeyondResults,
} from '@/features/search/search-meanings';
import {
  replaceSearchQueryInAddress,
  searchQueryFromHash,
} from '@/features/search/search-query-route';
import { hasNewSearchResults, sameSearchOutcome } from '@/features/search/search-refresh';
import {
  hasExcerptContext,
  presentSourceChunkText,
  repeatedResultTitles,
  resultQualifier,
  sourceContextKicker,
} from '@/features/search/search-result-presentation';
import {
  type StoredScopeFallback,
  scopedSearchFoundNothing,
  searchOtherSections,
} from '@/features/search/search-scope-fallback';
import {
  narrowSearchResponseForScope,
  resolveScopeSwitchQuery,
} from '@/features/search/search-scope-switch';
import { RESULT_TYPE_VISUALS, resultTypeVisual } from '@/features/search/searchResultKindVisuals';
import { prepareTitleIndex, readyTitleIndex, type TitleIndex } from '@/features/search/title-index';
import { SemanticModelOffer } from '@/features/semantic/SemanticModelOffer';
import '@/features/search/search-error.css';
import '@/features/search/search-refresh.css';
import '@/features/search/search-field.css';
import { createLingeringFlag } from '@/features/search/search-skeleton';
import { sourceCatalogOfSliced } from '@/features/search/source-names';
import '@/features/search/search-results-skeleton.css';
import { distinctNavigationDocuments } from '@/features/search/navigation-documents';
import { browserI18n } from '@/i18n';
import { pluralRu } from '@/i18n/labels';
import { getSpecialtyProfiles, subscribeAppPreferences } from '@/state/app-preferences';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { openDocumentInArchive } from '@/state/document-navigation';
import { motionMs, motionRate } from '@/state/motion';
import { perfMark, perfSpan } from '@/state/perf-log';
import { coreIsBaseOnly, searchDataVersion } from '@/state/search-data-version';
import {
  appendSearchHistory,
  SEARCH_REPLAY_EVENT,
  type SearchReplayDetail,
} from '@/state/search-history';
import {
  readCachedSearch,
  type SearchCacheIdentity,
  writeCachedSearch,
} from '@/state/search-result-cache';
import {
  inferSpecialtyProfilesFromResults,
  rankSearchGroupsByProfile,
  specialtyProfileSummary,
  titleRelevanceTier,
} from '@/state/specialty-profiles';

type ClinicalEditionsModule = typeof import('@/features/modules/clinical-editions');

interface SearchWorkspaceProps {
  /** Absent while the medical core opens; the field stays usable and a typed query runs once it arrives. */
  readonly core?: MedicalCore | undefined;
  readonly referenceCore?: MedicalCore | undefined;
  readonly onContentChanged?: () => Promise<void>;
  readonly scope: SearchScope;
  readonly autoRazborActive?: boolean;
  readonly active?: boolean;
  readonly hideSubmit?: boolean;
  readonly navigationDocuments?: readonly MedicalDocumentSummary[] | undefined;
  readonly searchAllowed?: boolean;
  /** The core is on its way (opening, downloading): the send button shows a spinner meanwhile. */
  readonly searchPending?: boolean;
  /** One small status line at the bottom of the search block, e.g. while the core opens. */
  readonly fieldStatus?: JSX.Element;
  readonly modePicker?: JSX.Element;
  readonly catalog?: JSX.Element;
  /** Tool cards that follow the results instead of leading them (a bare disease name). */
  readonly catalogAfterResults?: boolean;
  readonly catalogOnly?: boolean;
  readonly specialty?: string | undefined;
  readonly catalogResultCount?: number;
  readonly showExamples?: boolean;
  /** Greeting and shortcuts shown above an empty query; collapses once the user searches. */
  /** Receives the field's form, so the page can offer a way back to it once it scrolls away. */
  readonly onFieldElement?: (form: HTMLFormElement) => void;
  /** Empty-field content under the field (tools, capabilities); folds away once a search starts. */
  readonly intro?: JSX.Element;
  /** Replaces the bottom search controls row (e.g. single download CTA before the core is installed). */
  readonly controlsReplacement?: JSX.Element;
  /** A compact row right under the field that stays while results show (the doctor's tools). */
  readonly toolStrip?: JSX.Element;
  /** Document ids of the current result groups, e.g. to centre the knowledge graph on them. */
  readonly onResultDocuments?: (documentIds: readonly string[]) => void;
  readonly filters?: SearchFilters;
  readonly onQueryChange?: (query: string) => void;
  readonly placeholder?: string;
  readonly examples?: readonly string[];
  readonly onAnalysis?: (analysis: QueryAnalysis) => void;
  /** Collapse to a single-line bar until focused or typed into; used when embedded above a scrollable list. */
  readonly compact?: boolean;
  /** Next steps shown when a completed search has no document groups. */
  readonly emptyResults?: (query: string) => JSX.Element;
  /** Per-group action, e.g. downloading the full text behind a source pointer. */
  readonly groupAction?: (group: SearchResultGroup) => JSX.Element;
  /**
   * A search of the open section (or group) that finds nothing is repeated over all sources and
   * shown by section (roadmap item 23). Absent where the fallback does not apply.
   */
  readonly scopeFallback?:
    | {
        /** «Все источники» as a scoped core. */
        readonly core: MedicalCore;
        /** The section or group the doctor picked. */
        readonly missedLabel: string;
        readonly labelOf: (scope: SearchScope) => string;
        /** Opens a section from a subheader; the query stays. */
        readonly onOpenSection: (scope: SearchScope) => void;
      }
    | undefined;
}

const SearchInlineCalculatorWorkspace = lazy(async () => {
  const calculatorModule = await import('@/features/calculators/CalculatorsView');
  return { default: calculatorModule.InlineCalculatorWorkspace };
});

const SHOW_SEARCH_SUGGESTIONS = false;

const EXAMPLES_BY_SCOPE: Readonly<Record<SearchScope, readonly string[]>> = {
  conditions: ['J18', 'Головная боль', 'Отёк'],
  icd11: ['1A00', 'BA41', 'Холера'],
  calculators: [],
  assessments: [],
  diagnosis: [
    'Ребёнок часто дышит и температурит второй день',
    'Боль справа внизу живота, тошнота и рвота',
    'Лихорадка без очага и рези при мочеиспускании',
  ],
  guidelines: [
    'Внебольничная пневмония у детей: диагностика и лечение',
    'Клинические рекомендации по острому аппендициту',
    'Тактика при анафилактическом шоке',
  ],
  medications: [
    'Цефтриаксон: показания и противопоказания',
    'Ибупрофен: официальная инструкция',
    'Осельтамивир: лекарственные формы и ограничения',
  ],
  legal: [
    'Порядок оказания медицинской помощи детям',
    'Информированное добровольное согласие',
    'Правила выписки рецептов на лекарственные препараты',
  ],
  all: [
    'Внебольничная пневмония у детей',
    'Цефтриаксон: официальная инструкция',
    'Порядок оказания медицинской помощи',
  ],
  personal: [
    'Напоминание о контрольном осмотре',
    'Мои записи о пневмонии',
    'Загруженная книга: лечение отита',
  ],
};

const SEARCH_QUERY_EMPTY_ERROR = 'Search query has no searchable terms.';

const SEARCH_MODE_LABELS: Readonly<Record<SearchResponse['modeUsed'], string>> = {
  lexical: 'FTS5',
  semantic: 'VECTOR',
  hybrid: 'FTS5 + VECTOR',
};

const FACT_LABELS: Readonly<Record<QueryFact['kind'], string>> = {
  age: 'возраст',
  sex: 'пол',
  duration: 'срок',
  temperature: 't°',
  measurement: 'показатель',
  symptom: 'симптом',
  investigation: 'обследование',
  medication: 'препарат',
  location: 'локализация',
  epidemiology: 'эпиданамнез',
  'negative-finding': 'отрицается',
};

const INTENT_LABELS: Readonly<Record<NonNullable<QueryAnalysis['intent']>['primary'], string>> = {
  diagnosis: 'Диагностический запрос',
  treatment: 'Тактика лечения',
  medication: 'Запрос о препарате',
  'disease-reference': 'Справка о заболевании',
  'care-guidance': 'Уход и профилактика',
  'administrative-reference': 'Нормативный запрос',
  mixed: 'Смешанный клинический запрос',
  unknown: 'Свободный медицинский запрос',
};

function resizeTextarea(element: HTMLTextAreaElement): void {
  const maxHeight = 260;
  element.style.height = 'auto';
  // An empty field is one line: Chrome counts a wrapped placeholder in `scrollHeight`.
  const contentHeight = element.value ? Math.max(element.scrollHeight, 56) : 56;
  element.style.height = `${Math.min(contentHeight, maxHeight)}px`;
  element.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
}

function factDisplayValue(fact: QueryFact): string {
  if (fact.kind === 'sex') return fact.normalizedValue;
  if (fact.kind === 'temperature') return `${fact.normalizedValue} °C`;
  if (fact.kind === 'measurement' && fact.unit) return `${fact.normalizedValue} ${fact.unit}`;
  return fact.value;
}

function installedCalculatorSchemas(): readonly CalculatorSchemaWithSearch[] {
  const registry = getCalculatorRegistry();
  const installedIds = loadCalculatorInstallationState(registry).installedIds;
  return registry
    .filter((definition) => definition.state === 'available' && installedIds.has(definition.id))
    .map((definition) => getCalculatorSchema(definition.id))
    .filter((schema): schema is CalculatorSchemaWithSearch => schema !== undefined);
}

let downloadedCalculatorRefresh: Promise<void> | undefined;

/** A screen shown without the boot surface (a test, a frame) still refreshes after this wait. */
const CALCULATOR_REFRESH_LATEST_MS = 4000;

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => globalThis.setTimeout(resolve, ms));

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === 'function')
      window.requestIdleCallback(() => resolve(), { timeout: 1000 });
    else globalThis.setTimeout(resolve, 0);
  });
}

function refreshDownloadedCalculatorDefinitions(): Promise<void> {
  if (downloadedCalculatorRefresh) return downloadedCalculatorRefresh;
  downloadedCalculatorRefresh = (async () => {
    // Don't instantiate the entire release catalog to discover that no tools are installed.
    const runtime = hasInstalledAddons()
      ? getContentModuleRuntime(await loadModuleCatalog())
      : undefined;
    await runtime?.whenLocalPackagedModulesReady();
    const definitions = (await runtime?.listInstalledToolDefinitions()) ?? [];
    clearDownloadedCalculators();
    definitions.forEach(registerDownloadedCalculator);
    setDatabaseCalculatorIds(
      definitions
        .filter((definition) => definition.kind === 'calculator')
        .map((definition) => definition.id),
    );
  })().finally(() => {
    downloadedCalculatorRefresh = undefined;
  });
  return downloadedCalculatorRefresh;
}

/** Title matches looked up for a query; those the results do not list follow them. */
const TITLE_MATCH_LIMIT = 6;
/** Names shown the moment a search starts, before its results. */
const INSTANT_TITLE_LIMIT = 8;
const EMPTY_LINK_MATCHER = createDocumentLinkMatcher([]);

export function SearchWorkspace(props: SearchWorkspaceProps): JSX.Element {
  // Resolved once: reading a JSX slot prop in both a condition (`<Show when=…>` / `classList`)
  // and its output builds duplicate component trees — for `toolStrip` that mounted two stacked
  // `<OverlayDialog>` portals into `document.body`, making closing the tools modal flicker.
  const nativeFieldSizing =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('field-sizing', 'content');
  let resizeFrame: number | undefined;
  const resizeField = (element: HTMLTextAreaElement): void => {
    if (nativeFieldSizing || resizeFrame !== undefined) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = undefined;
      if (element.isConnected && props.active !== false && !document.hidden)
        resizeTextarea(element);
    });
  };
  onCleanup(() => {
    if (resizeFrame !== undefined) cancelAnimationFrame(resizeFrame);
  });
  const modePicker = children(() => props.modePicker);
  const toolStrip = children(() => props.toolStrip);
  const intro = children(() => props.intro);
  const catalog = children(() => props.catalog);
  const controlsReplacement = children(() => props.controlsReplacement);
  // The address may carry the query (`#/search?q=…`): a reload or a shared link restores it. It
  // waits here until the doctor types or the page has searched it, because opening a section
  // from the address changes the scope once after this component is built.
  let urlQuery: string | undefined = searchQueryFromHash(window.location.hash);
  let urlRestorePending = urlQuery !== undefined;
  const [query, setQuery] = createSignal(urlQuery ?? '');
  const [suggestionStrip, setSuggestionStrip] = createSignal<HTMLElement>();
  const [draftAnalysis, setDraftAnalysis] = createSignal<QueryAnalysis>();
  const [response, setResponse] = createSignal<SearchResponse>();
  // The all-sources hits of a section whose own search found nothing (roadmap item 23).
  const [fallbackResult, setFallbackResult] = createSignal<StoredScopeFallback>();
  const [context, setContext] = createSignal<ChunkContext>();
  const [contextDocuments, setContextDocuments] = createSignal<readonly MedicalDocumentSummary[]>(
    [],
  );
  const contextDocumentsById = createMemo(
    () => new Map(contextDocuments().map((document) => [document.id, document])),
  );
  // The words of the search now shown: documents whose titles carry them and that the results do
  // not list follow the results (SRCHDRUG1; until 2026-11-13 they were a «По названию» strip above
  // the results that, for a drug, repeated its first results).
  const [typedTitleQuery, setTitleQuery] = createSignal('');
  const correctedWordsFor = (typed: string): string => {
    const shown = response();
    return shown?.analysis.originalQuery === typed
      ? (shown.queryCorrection?.correctedQuery ?? typed)
      : typed;
  };
  const titleQuery = createMemo(() => correctedWordsFor(typedTitleQuery()));
  // Reuse the page's catalog once it is loaded. Without one, title indexing is deliberately
  // deferred until after the first answer: opening every module must not delay boot or a search.
  createEffect(() => {
    const core = props.core;
    const documents = props.navigationDocuments;
    if (
      props.active === false ||
      !core ||
      coreIsBaseOnly() ||
      props.searchAllowed === false ||
      props.catalogOnly ||
      (props.active !== undefined && !documents)
    )
      return;
    if (contextDocuments().length > 0) return;
    let current = true;
    const available = documents
      ? Promise.resolve({ ok: true as const, value: documents })
      : (core.listNavigationDocuments?.() ?? core.listDocuments());
    void available.then((result) => {
      if (!current || !result.ok || contextDocuments().length > 0) return;
      setContextDocuments(result.value);
    });
    onCleanup(() => {
      current = false;
    });
  });
  const [preparedTitleIndex, setPreparedTitleIndex] = createSignal<{
    readonly documents: readonly MedicalDocumentSummary[];
    readonly index: TitleIndex;
  }>();
  const titleIndex = () => {
    const prepared = preparedTitleIndex();
    return prepared?.documents === contextDocuments() ? prepared.index : undefined;
  };
  createEffect(() => {
    const documents = contextDocuments();
    setPreparedTitleIndex(undefined);
    if (!documents.length || props.active === false) return;
    let current = true;
    onCleanup(() => {
      current = false;
    });
    void prepareTitleIndex(documents)
      .then(() => {
        const index = readyTitleIndex(documents);
        if (current && index) setPreparedTitleIndex({ documents, index });
      })
      .catch((cause: unknown) => {
        console.warn('The title index could not be prepared.', cause);
      });
  });
  const [titleLookup, setTitleLookup] = createSignal<{
    readonly index: TitleIndex;
    readonly words: string;
    readonly scope: SearchScope;
    readonly core: MedicalCore | undefined;
    readonly hits: readonly MedicalDocumentSummary[];
  }>();
  const titleHits = () => {
    const lookup = titleLookup();
    return lookup &&
      lookup.words === titleQuery() &&
      lookup.scope === props.scope &&
      lookup.core === props.core &&
      lookup.index === titleIndex()
      ? lookup.hits
      : [];
  };
  createEffect(() => {
    const index = titleIndex();
    const words = titleQuery();
    const scope = props.scope;
    const core = props.core;
    if (!index || !words || scope === 'diagnosis' || scope === 'personal' || props.active === false)
      return;
    const pending = new AbortController();
    onCleanup(() => pending.abort());
    void index
      .lookupSliced(
        words,
        INSTANT_TITLE_LIMIT,
        (document) =>
          core instanceof ScopedMedicalCore
            ? core.acceptsDocument(document)
            : documentMatchesSearchScope(document, scope),
        pending.signal,
      )
      .then((hits) => {
        if (!pending.signal.aborted) setTitleLookup({ index, words, scope, core, hits });
      });
  });
  // The matcher over every document name is built when the browser is idle, not in the task that
  // receives the list: that task already builds the home catalog (1.7 s in one piece at phone speed).
  const linkDocuments = createDeferred(() => (response() ? contextDocuments() : undefined), {
    timeoutMs: 2000,
  });
  // Search only needs the shared matcher to disambiguate actual results.
  const [queryLinkMatcher, setQueryLinkMatcher] =
    createSignal<DocumentLinkMatcher>(EMPTY_LINK_MATCHER);
  const [preparedLinkDocuments, setPreparedLinkDocuments] =
    createSignal<readonly MedicalDocumentSummary[]>();
  createEffect(() => {
    const documents = linkDocuments();
    if (!documents?.length) {
      setPreparedLinkDocuments(undefined);
      setQueryLinkMatcher(() => EMPTY_LINK_MATCHER);
      return;
    }
    let current = true;
    onCleanup(() => {
      current = false;
    });
    void prepareDocumentLinkMatcher(documents).then(() => {
      if (current) {
        batch(() => {
          setPreparedLinkDocuments(documents);
          setQueryLinkMatcher(() => documentLinkMatcherFor(documents));
        });
      }
    });
  });
  const contextLinkMatcher = createMemo(() => {
    const document = context()?.document;
    const documents = preparedLinkDocuments();
    // Never fall back to a synchronous build for a newly arrived document list.
    return document && documents && documents === contextDocuments()
      ? documentLinkMatcherFor(documents, document.id)
      : EMPTY_LINK_MATCHER;
  });
  // A phrase that names several documents offers them as choices, but only those the results do
  // not already list (owner 2026-11-13: «Кветиапин» showed its card twice, above and in the list).
  const ambiguousMeanings = createMemo((): readonly SearchMeaning[] =>
    meaningsBeyondResults(
      [
        ...new Map(
          queryLinkMatcher()
            .segment(response()?.analysis.originalQuery ?? '')
            .flatMap((segment): [string, SearchMeaning][] =>
              segment.kind === 'link' && segment.alternatives && segment.alternatives.length > 1
                ? [[segment.value, { phrase: segment.value, alternatives: segment.alternatives }]]
                : [],
            ),
        ).values(),
      ],
      (response()?.groups ?? []).map((group) => group.documentId),
    ),
  );
  const [loading, setLoading] = createSignal(false);
  // A re-run of the query already on screen (after an install, a core swap or a history replay):
  // the current results stay usable, and a different outcome waits behind «Обновить».
  const [refreshing, setRefreshing] = createSignal(false);
  // The send button turns into a spinner while a search runs, a re-run checks the list on screen
  // (progress in place, nothing inserted into the page) or the core is still on its way.
  // Names found at once are the answer on screen: what is still being searched below them (the
  // text of every source, the meaning model) shows its own placeholder there and leaves this alone.
  const submitBusy = (): boolean =>
    (loading() && retainedTitles().length === 0) ||
    refreshing() ||
    (props.searchAllowed === false && props.searchPending === true);
  /** The second part of a search by meaning is running under the results on screen. */
  const [meaningPending, setMeaningPending] = createSignal(false);
  /** The full search is running after a quick first answer that is already on screen. */
  const [refinePending, setRefinePending] = createSignal(false);
  /** Documents a later answer added under the first results (`appendRefinedResponse`). */
  const [appended, setAppended] = createSignal<ReadonlySet<string>>(new Set());
  const [pendingResponse, setPendingResponse] = createSignal<SearchResponse>();
  // The query whose source name the doctor asked to search as plain words («Искать везде»).
  const [everywhereQuery, setEverywhereQuery] = createSignal<string>();
  // A typed query waits 500 ms before it searches; the skeleton shows through that wait too.
  const [searchQueued, setSearchQueued] = createSignal(false);
  const [analysisLoading, setAnalysisLoading] = createSignal(false);
  const [searchProgressText, setSearchProgressText] = createSignal<string | undefined>(undefined);
  const [error, setError] = createSignal<string>();
  const [focused, setFocused] = createSignal(false);
  const [toolPickerOpen, setToolPickerOpen] = createSignal(false);
  const [toolPickerQuery, setToolPickerQuery] = createSignal('');
  const [toolPickerActive, setToolPickerActive] = createSignal(0);
  const [calculatorPacksRevision, setCalculatorPacksRevision] = createSignal(0);
  const [requestedInlineCalculator, setRequestedInlineCalculator] = createSignal<{
    readonly id: string;
    readonly values: Readonly<Record<string, string | number>>;
  }>();
  const expanded = createMemo(() => !props.compact || focused() || query().length > 0);
  let textarea: HTMLTextAreaElement | undefined;
  let analysisTimer: ReturnType<typeof setTimeout> | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let contentRefreshPending = false;
  let searchGeneration = 0;
  // Last trimmed queries that completed, so whitespace-only edits skip the heavy work entirely.
  let lastSearchedQuery = '';
  let lastAnalyzedQuery = '';
  let searchWasAllowed = props.searchAllowed !== false;
  let activeScope = props.scope;
  let activeScopeKey = `${props.scope}:${props.specialty ?? ''}`;
  const sectionState = new Map<
    string,
    {
      query: string;
      response: SearchResponse | undefined;
      fallback: StoredScopeFallback | undefined;
      scrollTop: number;
    }
  >();
  // The next scope change is a tap on a subheader of the fallback list: the query goes along.
  let carryQuery = false;

  createEffect(() => props.onQueryChange?.(query()));
  createEffect(() => props.onResultDocuments?.(visibleGroups().map((group) => group.documentId)));

  createEffect(
    on(
      () => [props.filters, props.catalogOnly] as const,
      () => {
        lastSearchedQuery = '';
        if (query().trim()) scheduleSearch(query());
      },
      { defer: true },
    ),
  );

  const installedCalculatorDefinitions = createMemo(() => {
    calculatorPacksRevision();
    const registry = getCalculatorRegistry();
    const installedIds = loadCalculatorInstallationState(registry).installedIds;
    return registry.filter(
      (definition): definition is AvailableCalculatorDefinition =>
        definition.state === 'available' && installedIds.has(definition.id),
    );
  });
  const parsedToolMention = createMemo(() =>
    parseCalculatorToolMention(query(), installedCalculatorDefinitions()),
  );
  const searchableQuery = (value: string): string =>
    parseCalculatorToolMention(value, installedCalculatorDefinitions()).query;
  const presentationQuery = createMemo(() => correctedWordsFor(searchableQuery(query())));
  const aspectQuery = createMemo(() => parseClinicalAspectQuery(searchableQuery(query())));
  const explicitCalculator = createMemo(() => {
    const mentioned = installedCalculatorDefinitions().find(
      (definition) => definition.id === parsedToolMention().calculatorId,
    );
    if (mentioned) return mentioned;
    const aspect = aspectQuery();
    if (!aspect?.isCalculatorRequest) return undefined;
    const installed = installedCalculatorDefinitions();
    const installedById = new Map(installed.map((item) => [item.id, item]));
    const candidates = [
      ...searchCalculators(aspect.topic),
      ...(aspect.expandedTopic !== aspect.topic ? searchCalculators(aspect.expandedTopic) : []),
    ];
    for (const candidate of candidates) {
      const match = installedById.get(candidate.id);
      if (match) return match;
    }
    return undefined;
  });
  const toolSuggestions = createMemo(() => {
    const installedIds = new Set(
      installedCalculatorDefinitions().map((definition) => definition.id),
    );
    return searchCalculators(toolPickerQuery())
      .filter(
        (definition): definition is AvailableCalculatorDefinition =>
          definition.state === 'available' && installedIds.has(definition.id),
      )
      .slice(0, 8);
  });

  function applyCorrection(text: string): void {
    updateQuery(text, false);
    void runSearch(text, true);
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(text.length, text.length);
    resizeField(textarea);
  }

  const activeAnalysis = createMemo(() => {
    const searched = response();
    if (searched && searched.analysis.originalQuery === searchableQuery(query())) {
      return searched.analysis;
    }
    return draftAnalysis();
  });

  // The skeleton stands in for the groups from the first frame of a search (typed or submitted)
  // until the response, an error or an empty query replaces it.
  const resultsPending = createMemo(
    () =>
      props.scope !== 'personal' &&
      props.searchAllowed !== false &&
      !props.catalogOnly &&
      !response() &&
      !error() &&
      searchableQuery(query()).length > 0 &&
      (loading() || searchQueued()),
  );
  const skeletonMounted = createLingeringFlag(resultsPending, () => motionMs(180));
  const instantTitles = createMemo((): readonly MedicalDocumentSummary[] => {
    const words = titleQuery();
    if (!words || props.scope === 'diagnosis') return [];
    const documents = contextDocuments();
    if (resultsPending() && loading() && documents.length > 0) {
      const titles = titleHits();
      if (titles.length) return titles;
    }
    if (
      !coreIsBaseOnly() ||
      (props.scope !== 'all' && props.scope !== 'medications') ||
      props.specialty
    )
      return [];
    // The discovery base can omit an exact drug name. Show the installed ЕСКЛП card from its
    // verified catalogue membership while the search workers attach the rest of the library.
    const catalog = loadedModuleCatalog();
    if (!catalog) return [];
    const documentId = `esklp.mnn.${words.toLocaleLowerCase('ru')}`;
    for (const module of catalog.modules) {
      if (!module.id.startsWith('minimed.medications.')) continue;
      const entry = module.documents.find((item) => item.documentId === documentId && item.title);
      if (!entry?.title) continue;
      const installed = getContentModuleRuntime(catalog)
        .listInstalled()
        .some(
          (item) =>
            item.moduleId === module.id &&
            item.version === module.version &&
            item.enabled &&
            item.state === 'installed' &&
            item.activeSourceSetDigest === module.sourceSetDigest,
        );
      if (!installed) continue;
      return [
        {
          id: entry.documentId,
          title: entry.title,
          shortTitle: null,
          sourceType: 'official_registry_summary',
          status: entry.status,
          specialties: [],
          versionId: entry.documentVersionId,
          versionLabel: module.version,
          effectiveFrom: null,
        },
      ];
    }
    return [];
  });

  // Once a title answer is visible, keep that row and its position through both text passes.
  const [firstTitles, setFirstTitles] = createSignal<{
    readonly query: string;
    readonly scope: SearchScope;
    readonly specialty: string | undefined;
    readonly documents: readonly MedicalDocumentSummary[];
  }>();
  const resultIdentity = (id: string, document: MedicalDocumentSummary | undefined): string => {
    const target = document?.metadata?.['targetDocumentId'];
    const family = document?.metadata?.['catalogFamily'];
    return typeof target === 'string' &&
      target.trim() &&
      document?.sourceType === 'core_catalog_pointer' &&
      (family === 'reference' ||
        family === 'clinical' ||
        family === 'medication' ||
        family === 'legal')
      ? target
      : id;
  };
  const primaryMedication = createMemo(() => {
    const documents = contextDocumentsById();
    const matched = new Map(
      response()?.matchedDocuments?.map((document) => [document.id, document]),
    );
    const first = firstTitles();
    const words = presentationQuery();
    const candidates = [
      ...(response()?.groups.flatMap((group) => {
        const document = documents.get(group.documentId) ?? matched.get(group.documentId);
        return document ? [document] : [];
      }) ?? []),
      ...(first?.query === words &&
      first.scope === props.scope &&
      first.specialty === props.specialty
        ? first.documents
        : []),
    ];
    return exactMedicationPrimary(words, candidates);
  });
  const retainedTitles = createMemo(() => {
    const first = firstTitles();
    const retained =
      first?.query === titleQuery() &&
      first.query === presentationQuery() &&
      first.scope === props.scope &&
      first.specialty === props.specialty
        ? Array.from(
            new Map(first.documents.map((doc) => [resultIdentity(doc.id, doc), doc])).values(),
          )
        : [];
    const primary = primaryMedication();
    if (!primary) return retained;
    const summary =
      contextDocumentsById().get(primary.id) ?? retained.find((doc) => doc.id === primary.id);
    const others = retained.filter(
      (document) => document.id !== primary.id && !sharesMedicationSubstance(document, primary),
    );
    return summary ? [summary, ...others] : others;
  });
  createEffect(() => {
    if (retainedTitles().length > 0) return;
    const documents = instantTitles();
    const words = titleQuery();
    if (documents.length && words === presentationQuery()) {
      const substance = documents.find(
        (doc) => doc.id === `esklp.mnn.${words.toLocaleLowerCase('ru')}`,
      );
      if (substance) prepareInstalledSubstanceReader(substance.id);
      setFirstTitles({ query: words, scope: props.scope, specialty: props.specialty, documents });
    }
  });
  createEffect(() => {
    const first = firstTitles();
    if (
      first &&
      (first.query !== presentationQuery() ||
        first.scope !== props.scope ||
        first.specialty !== props.specialty)
    ) {
      setFirstTitles(undefined);
    }
  });
  const titleKeys = createMemo(
    () => new Set(retainedTitles().map((document) => resultIdentity(document.id, document))),
  );

  // Clinical recommendation editions: a replaced edition shares its successor's title, so results
  // keep only the newest edition found. The edition sidecar (~60 kB gzip) loads after the page,
  // off the start-up path; until then results show as the core returned them.
  const [editions, setEditions] = createSignal<ClinicalEditionsModule>();
  const [specialtyProfiles, setSpecialtyProfiles] = createSignal<readonly string[]>(
    getSpecialtyProfiles(),
  );
  onMount(() => {
    const unsubscribePreferences = subscribeAppPreferences((preferences) => {
      setSpecialtyProfiles(preferences.specialtyProfiles);
    });
    onCleanup(unsubscribePreferences);
    void import('@/features/modules/clinical-editions')
      .then((module) => setEditions(() => module))
      .catch((cause: unknown) => {
        console.error(
          `Clinical edition list did not load: ${cause instanceof Error ? cause.name : 'unknown'}`,
        );
      });
  });
  const activeQueryTopic = createMemo(() => aspectQuery()?.expandedTopic ?? presentationQuery());
  const inferredQueryProfiles = createMemo(() => {
    if (props.scope === 'personal' || props.specialty) return [] as readonly string[];
    return inferSpecialtyProfilesFromResults(
      response()?.groups ?? [],
      contextDocumentsById(),
      activeQueryTopic(),
    );
  });
  const effectiveSpecialtyProfiles = createMemo(() =>
    inferredQueryProfiles().length > 0 ? inferredQueryProfiles() : specialtyProfiles(),
  );
  // Reuse the debounced search for both retrieval and ranking, never scan on every keystroke.
  const requestedSection = createMemo(() => {
    const aspect = parseClinicalAspectQuery(typedTitleQuery());
    const catalog = loadedModuleCatalog();
    if (!aspect || !catalog || !['all', 'guidelines', 'diagnosis'].includes(props.scope)) return;
    return clinicalSectionTarget(catalog, aspect);
  });
  const requestedGuidelines = createMemo(() => {
    const target = requestedSection();
    return target && new Set(target.documentIds);
  });
  function groupsFor(value: SearchResponse | undefined) {
    const documents = contextDocumentsById();
    const matched = new Map(value?.matchedDocuments?.map((document) => [document.id, document]));
    const primary = primaryMedication();
    const rawGroups = (value?.groups ?? []).filter((group) => {
      const document = documents.get(group.documentId) ?? matched.get(group.documentId);
      return (
        !primary ||
        group.documentId === primary.id ||
        !document ||
        !sharesMedicationSubstance(document, primary)
      );
    });
    const module = editions();
    const deduped = !module
      ? rawGroups
      : module.withoutOlderEditions(rawGroups, (group) => {
          // A catalog pointer names the full record it stands for; the edition is in that id.
          const target = documents.get(group.documentId)?.metadata?.['targetDocumentId'];
          return module.clinicalEditionIdFromDocumentId(
            typeof target === 'string' ? target : group.documentId,
          );
        });
    if (props.scope === 'personal' || props.specialty) return deduped;
    const byProfile = rankSearchGroupsByProfile(
      deduped,
      documents,
      effectiveSpecialtyProfiles(),
      activeQueryTopic(),
    );
    // Installed recommendations and their catalog pointers outrank incidental mentions
    // even when cached and early results arrived in a different order.
    const requested = requestedGuidelines();
    const isRequested = (group: SearchResultGroup) => {
      const doc = documents.get(group.documentId) ?? matched.get(group.documentId);
      const target = doc?.metadata?.['targetDocumentId'];
      return Number(requested?.has(typeof target === 'string' ? target : group.documentId));
    };
    const ranked = requested
      ? byProfile.toSorted((left, right) => isRequested(right) - isRequested(left))
      : byProfile;
    const wantedAudience = aspectQuery()?.audience;
    if (!wantedAudience) return ranked;
    const wantedLabel = wantedAudience === 'children' ? 'дети' : 'взрослые';
    return ranked.toSorted((left, right) => {
      const leftLabel = audienceLabel(documents.get(left.documentId)?.metadata, {
        ageGroups: documents.get(left.documentId)?.ageGroups ?? left.ageGroups,
        title: left.title,
      });
      const rightLabel = audienceLabel(documents.get(right.documentId)?.metadata, {
        ageGroups: documents.get(right.documentId)?.ageGroups ?? right.ageGroups,
        title: right.title,
      });
      const leftMatch = leftLabel === wantedLabel || leftLabel === 'взрослые и дети' ? 1 : 0;
      const rightMatch = rightLabel === wantedLabel || rightLabel === 'взрослые и дети' ? 1 : 0;
      return rightMatch - leftMatch;
    });
  }
  const visibleGroups = createMemo(() => groupsFor(response()));
  const repeatedTitles = createMemo(() =>
    repeatedResultTitles(visibleGroups().map((group) => group.title)),
  );
  // Whom a result is written for; a name can be one recommendation for adults and another for
  // children, and the card has to say which.
  const audienceOf = (group: SearchResultGroup): string | undefined => {
    const document = contextDocumentsById().get(group.documentId);
    return audienceLabel(document?.metadata, {
      ageGroups: document?.ageGroups?.length ? document.ageGroups : group.ageGroups,
      title: group.title,
    });
  };
  const qualifierOf = (group: SearchResultGroup): string | undefined => {
    if (!repeatedTitles().has(group.title)) return undefined;
    return resultQualifier(contextDocumentsById().get(group.documentId));
  };
  function resultKey(group: SearchResultGroup) {
    return (
      group.targetDocumentId ??
      resultIdentity(group.documentId, contextDocumentsById().get(group.documentId))
    );
  }
  const refreshOffer = createMemo(() => {
    const pending = pendingResponse();
    if (!pending || pending.analysis.originalQuery !== searchableQuery(query())) return undefined;
    const titles = titleKeys();
    const next = groupsFor(pending).filter((group) => !titles.has(resultKey(group)));
    const leads = clusterResultGroups(next, audienceOf).map((cluster) => resultKey(cluster.lead));
    return hasNewSearchResults(visibleGroups().map(resultKey), leads) ? pending : undefined;
  });
  // One condition, one card: the sources of the same name fold under the recommendation.
  // What a later answer added is clustered on its own, after the first results: a card on screen
  // never gains a source or changes its lead. A cluster that did not change is the same object as
  // before, so its card (an unrolled fragment, an open menu) is not rebuilt when results are added.
  let previousClusters: readonly ResultCluster[] = [];
  const resultClusters = createMemo((): readonly ResultCluster[] => {
    const added = appended();
    const titles = titleKeys();
    const groups =
      titles.size === 0
        ? visibleGroups()
        : visibleGroups().filter((group) => !titles.has(resultKey(group)));
    const next =
      added.size === 0
        ? clusterResultGroups(groups, audienceOf)
        : [
            ...clusterResultGroups(
              groups.filter((group) => !added.has(group.documentId)),
              audienceOf,
            ),
            ...clusterResultGroups(
              groups.filter((group) => added.has(group.documentId)),
              audienceOf,
            ),
          ];
    const byLead = new Map(previousClusters.map((cluster) => [cluster.lead, cluster]));
    previousClusters = next.map((cluster) => {
      const before = byLead.get(cluster.lead);
      return before &&
        before.others.length === cluster.others.length &&
        before.others.every((other, index) => other === cluster.others[index])
        ? before
        : cluster;
    });
    return previousClusters;
  });
  // Match titles first, then text. New named results follow both parts of the first answer.
  const [identitiesLate, setIdentitiesLate] = createSignal(false);
  const resultSections = createMemo(
    (): ResultSections & { readonly added: readonly ResultCluster[] } => {
      const added = appended();
      const clusters = resultClusters();
      const initial = clusters.filter((cluster) => !added.has(cluster.lead.documentId));
      const late = clusters.filter((cluster) => added.has(cluster.lead.documentId));
      const shown = response();
      const words =
        shown?.queryCorrection?.correctedQuery ??
        searchableQuery(shown?.analysis.originalQuery ?? '');
      if (
        !words ||
        (shown?.drugClass && !identitiesLate()) ||
        props.scope === 'diagnosis' ||
        props.scope === 'personal'
      ) {
        return { named: initial, inText: [], added: late };
      }
      const matchTarget = aspectQuery()?.expandedTopic || words;
      const names = (title: string): boolean =>
        titleNamesWords(title, words) || titleNamesWords(title, matchTarget);
      const first = splitResultSections(initial, names);
      const more = splitResultSections(late, names);
      return { named: first.named, inText: [...first.inText, ...more.inText], added: more.named };
    },
  );
  const foundInTextLabel = () => browserI18n.getMessage('search_found_in_text');
  const [definition, setDefinition] = createSignal<DefinitionSelection>();
  const identityCard = (): JSX.Element => (
    <Show when={visibleIdentities().length ? props.referenceCore : undefined}>
      {(referenceCore) => (
        <CoreIdentityMatches
          hits={visibleIdentities()}
          query={presentationQuery()}
          groups={visibleGroups()}
          core={referenceCore()}
          onOpenDefinition={setDefinition}
        />
      )}
    </Show>
  );
  // What else the full answer brings for the top of the list: over a quick answer already on
  // screen these, too, go under the first results.
  const rewriteNote = (): JSX.Element => (
    <Show
      when={
        props.scope !== 'personal'
          ? (response()?.queryRewrite ?? scopeFallback()?.response.queryRewrite)
          : undefined
      }
    >
      {(rewrite) => (
        <div
          class="results-refreshing-note search-rewrite-note"
          role="status"
          data-testid="search-rewrite-note"
        >
          Показаны результаты по: «{rewrite().query}»
        </div>
      )}
    </Show>
  );
  const drugClassCard = (): JSX.Element => (
    <Show when={response()?.drugClass}>
      {(drugClass) => <DrugClassCard drugClass={drugClass()} />}
    </Show>
  );
  const titleResults = createMemo(() => {
    const keys = titleKeys();
    const documents = contextDocumentsById();
    const results = new Map<string, SearchResultGroup>();
    for (const group of visibleGroups()) {
      const key =
        group.targetDocumentId ?? resultIdentity(group.documentId, documents.get(group.documentId));
      if (keys.has(key) && !results.has(key)) results.set(key, group);
    }
    return results;
  });
  const titleCard = (document: MedicalDocumentSummary): JSX.Element => {
    const found = () => titleResults().get(resultIdentity(document.id, document));
    const group = (): SearchResultGroup => ({
      documentId: document.id,
      title: icdParentCode(document)
        ? (found()?.title ?? searchTitleForDocument(document))
        : searchTitleForDocument(document),
      documentKind: searchResultDocumentKind(document),
      documentType: searchResultDocumentType(document),
      ...(document.metadata?.['contentMode'] === 'module-pointer'
        ? { contentKind: 'pointer' }
        : {}),
      bestScore: found()?.bestScore ?? 0,
      categories: found()?.categories ?? [],
      results: found()?.results ?? [],
    });
    return (
      <SearchResultGroupCard
        group={group()}
        audience={audienceLabel(document.metadata, {
          ageGroups: document.ageGroups,
          title: document.title,
        })}
        selectedChunkId={context()?.focusChunkId}
        action={props.groupAction?.(group())}
        onOpenDocument={openDocumentInArchive}
      />
    );
  };
  const loadExcerptContext = async (hit: SearchResult): Promise<string | undefined> => {
    const core = props.core;
    if (!core) return undefined;
    const result = await (core.getSearchResultContext?.(hit, 1) ?? core.getContext(hit.chunkId, 1));
    if (!result.ok) return undefined;
    const { chunks, focusChunkId, section } = result.value;
    const focus = chunks.find((chunk) => chunk.id === focusChunkId);
    const text =
      focus && hasExcerptContext(focus.originalText)
        ? focus.originalText
        : chunks.map((chunk) => chunk.originalText).join('\n');
    const excerpt = presentSourceChunkText(text, section.sectionPath);
    if (!hasExcerptContext(excerpt)) return undefined;
    return excerpt.length > 600 ? `${excerpt.slice(0, 600).replace(/\s+\S*$/u, '')}…` : excerpt;
  };
  // Lazily loaded dose index used to recognize «<drug> <clinical situation>» queries (e.g.
  // «Диазепам судорожный припадок») immediately on the main search screen.
  const [doseIndex, setDoseIndex] = createSignal<DoseIndex | undefined>(undefined);
  let doseIndexLoading = false;
  createEffect(() => {
    const trimmed = searchableQuery(query());
    if (
      doseIndex() ||
      doseIndexLoading ||
      props.searchAllowed === false ||
      props.scope === 'personal' ||
      props.scope === 'legal' ||
      (trimmed.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) < 2
    ) {
      return;
    }
    doseIndexLoading = true;
    void loadDoseIndex()
      .then((loaded) => setDoseIndex(loaded))
      .catch(() => {
        doseIndexLoading = false;
      });
  });
  const drugSituationQuery = createMemo(() => {
    const index = doseIndex();
    if (
      !index ||
      (props.scope !== 'all' && props.scope !== 'medications' && props.scope !== 'diagnosis')
    ) {
      return null;
    }
    const trimmed = searchableQuery(query());
    if (!trimmed) return null;
    if (
      parseInteractionQuery(trimmed) ||
      parseComparisonQuery(trimmed) ||
      parseDoseQuery(trimmed) ||
      parseSafetyQuery(trimmed)
    ) {
      return null;
    }
    return parseDrugSituationQuery(trimmed, index);
  });

  // Per-document КР briefings (~15 KB each) hydrated non-blockingly for top КР hits when the
  // clinician asks for a specific aspect (e.g. «Лечение шизофрении» → «Шизофрения · Лечение»).
  const [krBriefings, setKrBriefings] = createSignal<ReadonlyMap<string, CompiledKrBriefing>>(
    new Map(),
  );
  const krOfficialIdOf = (group: SearchResultGroup): string | null =>
    krOfficialIdFromDocumentId(
      group.targetDocumentId ?? group.documentId,
      contextDocumentsById().get(group.documentId)?.metadata,
    );
  createEffect(() => {
    const aspect = aspectQuery();
    if (!aspect || aspect.isCalculatorRequest) return;
    const topGroups = resultSections()
      .named.slice(0, 4)
      .map((cluster) => cluster.lead);
    const officialIds = topGroups
      .map(krOfficialIdOf)
      .filter((id): id is string => id !== null)
      .slice(0, 3);
    if (officialIds.length === 0) return;
    const known = untrack(krBriefings);
    const missing: string[] = [];
    const syncHits = new Map<string, CompiledKrBriefing>();
    for (const officialId of officialIds) {
      if (known.has(officialId)) continue;
      const cached = peekKrBriefing(officialId);
      if (cached) syncHits.set(officialId, cached);
      else missing.push(officialId);
    }
    if (syncHits.size > 0) {
      setKrBriefings((previous) => {
        const next = new Map(previous);
        for (const [id, briefing] of syncHits) next.set(id, briefing);
        return next;
      });
    }
    if (missing.length === 0) return;
    let active = true;
    onCleanup(() => {
      active = false;
    });
    for (const officialId of missing) {
      void loadKrBriefing(officialId)
        .then((briefing) => {
          if (!active || !briefing) return;
          setKrBriefings((previous) => {
            if (previous.has(officialId)) return previous;
            const next = new Map(previous);
            next.set(officialId, briefing);
            return next;
          });
        })
        .catch(() => undefined);
    }
  });
  const krBriefForGroup = (group: SearchResultGroup): KrAspectBriefSnippet | undefined => {
    const aspect = aspectQuery();
    if (!aspect || aspect.isCalculatorRequest) return undefined;
    const officialId = krOfficialIdOf(group);
    if (!officialId) return undefined;
    const briefing = krBriefings().get(officialId) ?? peekKrBriefing(officialId);
    return briefing ? (extractKrAspectBrief(briefing, aspect.aspect) ?? undefined) : undefined;
  };

  const [activeKrScheme, setActiveKrScheme] = createSignal<{
    readonly documentId: string;
    readonly briefing: CompiledKrBriefing;
    readonly stage: string;
    readonly sectionAnchor: string;
  } | null>(null);
  const openKrBriefScheme = (documentId: string, brief: KrAspectBriefSnippet): void => {
    const briefing = krBriefings().get(brief.officialId) ?? peekKrBriefing(brief.officialId);
    if (!briefing) {
      openDocumentInArchive(documentId, brief.sectionAnchor);
      return;
    }
    setActiveKrScheme({
      documentId,
      briefing,
      stage: brief.stage,
      sectionAnchor: brief.sectionAnchor,
    });
  };

  const clusterCard = (cluster: ResultCluster, inText = false): JSX.Element => (
    <SearchResultGroupCard
      group={cluster.lead}
      selectedChunkId={context()?.focusChunkId}
      action={props.groupAction?.(cluster.lead)}
      audience={
        cluster.lead.documentKind === 'clinical-recommendation'
          ? audienceOf(cluster.lead)
          : undefined
      }
      qualifier={qualifierOf(cluster.lead)}
      source={
        inText ? resultQualifier(contextDocumentsById().get(cluster.lead.documentId)) : undefined
      }
      onOpenDocument={openDocumentInArchive}
      onOpenKrBrief={openKrBriefScheme}
      sources={sourcesOf(cluster)}
      krBrief={inText ? undefined : krBriefForGroup(cluster.lead)}
      inText={inText}
      loadContext={inText ? loadExcerptContext : undefined}
    />
  );
  const sourcesOf = (cluster: ResultCluster): readonly ResultSource[] =>
    cluster.others.map((other) => {
      const visual = isIcd11DocumentId(other.documentId)
        ? RESULT_TYPE_VISUALS.icd11
        : resultTypeVisual(other);
      const code = /^[A-ZА-Я]\d{2}(?:\.\d+)?/u.exec(other.title)?.[0];
      const detail =
        other.documentType === 'icd10' || other.documentType === 'icd11'
          ? code
          : [
              other.documentKind === 'clinical-recommendation' ? audienceOf(other) : undefined,
              resultQualifier(contextDocumentsById().get(other.documentId)),
            ]
              .filter((part): part is string => Boolean(part))
              .join(' · ') || undefined;
      return {
        documentId: other.documentId,
        icon: visual.icon,
        label: detail ? `${visual.label} · ${detail}` : visual.label,
      };
    });
  const titleExtras = createMemo((): readonly MedicalDocumentSummary[] => {
    const shown = response();
    const words = titleQuery();
    if (!shown || loading() || !words || props.catalogOnly) return [];
    if (props.scope === 'diagnosis' || props.scope === 'personal') return [];
    if (shown.analysis.originalQuery !== searchableQuery(query()) || words !== presentationQuery())
      return [];
    const documents = contextDocuments();
    if (documents.length === 0) return [];
    const primary = primaryMedication();
    return titleMatchesBeyondResults(
      titleHits()
        .filter((document) => !primary || !sharesMedicationSubstance(document, primary))
        .slice(0, TITLE_MATCH_LIMIT),
      searchTitleForDocument,
      [
        ...shown.groups,
        ...retainedTitles().map((document) => ({
          documentId: document.id,
          title: searchTitleForDocument(document),
        })),
      ],
    );
  });
  const resultCount = createMemo(() =>
    visibleGroups().reduce((total, group) => total + group.results.length, 0),
  );
  // The fallback belongs to the section, the group and the words it was searched for, and shows
  // only while the section's own list is empty.
  const scopeFallback = createMemo(() => {
    const stored = fallbackResult();
    const shown = response();
    return stored &&
      shown &&
      props.scopeFallback &&
      stored.scope === props.scope &&
      stored.specialty === props.specialty &&
      stored.query === shown.analysis.originalQuery &&
      visibleGroups().length === 0
      ? stored
      : undefined;
  });
  // A misspelt word the search corrected, drawn over the field while the box still holds it.
  // Tapping the field to edit hides it until the next search (`runSearch` shows it again).
  const [correctionDismissed, setCorrectionDismissed] = createSignal(false);
  const correction = createMemo(() => {
    const corrected =
      props.scope !== 'personal'
        ? (response()?.queryCorrection ?? scopeFallback()?.response.queryCorrection)
        : undefined;
    return corrected && !correctionDismissed()
      ? correctionPieces(query(), corrected.corrections)
      : null;
  });

  const visibleIdentities = createMemo(() =>
    (response()?.identities ?? []).filter((hit) => {
      const target = hit.target;
      const primary = primaryMedication();
      if (
        primary &&
        target.type === 'definition' &&
        hit.name.toLocaleLowerCase('ru').trim() ===
          presentationQuery().toLocaleLowerCase('ru').trim()
      )
        return false;
      if (target.type !== 'document') return true;
      const targetDocument = contextDocumentsById().get(target.documentId);
      if (primary && targetDocument && sharesMedicationSubstance(targetDocument, primary))
        return false;
      if (
        retainedTitles().some(
          (doc) =>
            resultIdentity(doc.id, doc) === target.documentId &&
            doc.versionId === target.documentVersionId,
        )
      )
        return false;
      const local = contextDocumentsById().get(target.documentId);
      return (
        local?.versionId !== target.documentVersionId ||
        local.sourceChecksum !== target.sourceChecksum ||
        !visibleGroups().some((group) => group.documentId === target.documentId)
      );
    }),
  );
  const visibleTitles = createMemo(() => {
    if (!props.referenceCore) return retainedTitles();
    const definitions = new Set(
      visibleIdentities()
        .filter((hit) => hit.target.type === 'definition')
        .map((hit) => hit.title.trim().toLocaleLowerCase('ru')),
    );
    return retainedTitles().filter(
      (doc) =>
        !doc.sourceType.startsWith('definition_reference') ||
        !definitions.has(doc.title.trim().toLocaleLowerCase('ru')),
    );
  });
  const calculatorSchemas = createMemo(() => {
    calculatorPacksRevision();
    return installedCalculatorSchemas();
  });
  // «варфарин взаимодействие с ибупрофеном»: the interaction tool opens with those drugs. Read from
  // the query the shown results were searched for, in the sections that hold drugs.
  const interactionQuery = createMemo(() => {
    const searched = response();
    if (!searched || (props.scope !== 'all' && props.scope !== 'medications')) return null;
    return parseInteractionQuery(searched.analysis.originalQuery);
  });
  // «ибупрофен или парацетамол», «чем отличается X от Y»: the comparison tool opens with those drugs.
  const comparisonQuery = createMemo(() => {
    const searched = response();
    if (!searched || (props.scope !== 'all' && props.scope !== 'medications')) return null;
    return parseComparisonQuery(searched.analysis.originalQuery);
  });
  // «ибупрофен при беременности», «X ребёнку 3 лет»: the instruction's own sentences on the topic.
  const safetyQuery = createMemo(() => {
    const searched = response();
    if (!searched || (props.scope !== 'all' && props.scope !== 'medications')) return null;
    return parseSafetyQuery(searched.analysis.originalQuery);
  });
  // «амоксициллин ребёнок 20 кг», «ибупрофен 3 года»: the dose sentences of the instruction that fit.
  const doseQuery = createMemo(() => {
    const searched = response();
    if (!searched || (props.scope !== 'all' && props.scope !== 'medications')) return null;
    return parseDoseQuery(searched.analysis.originalQuery);
  });
  const calculatorSuggestion = createMemo(() => {
    const searched = response();
    if (
      !SHOW_SEARCH_SUGGESTIONS ||
      explicitCalculator() ||
      !searched ||
      props.scope === 'personal' ||
      props.scope === 'legal'
    ) {
      return undefined;
    }
    return resolveCalculatorSuggestion(searched.analysis, calculatorSchemas());
  });
  const explicitCalculatorDraft = createMemo(() => {
    const calculator = explicitCalculator();
    const analysis = activeAnalysis();
    if (!calculator || !analysis) return {};
    const suggestion = resolveCalculatorSuggestion(analysis, calculatorSchemas());
    return (
      suggestion?.candidates.find((candidate) => candidate.calculatorId === calculator.id)
        ?.draftInputs ?? {}
    );
  });
  const inlineCalculatorDefinition = createMemo(
    () =>
      explicitCalculator() ??
      installedCalculatorDefinitions().find(
        (definition) => definition.id === requestedInlineCalculator()?.id,
      ),
  );
  const inlineCalculatorValues = createMemo(() =>
    explicitCalculator() ? explicitCalculatorDraft() : (requestedInlineCalculator()?.values ?? {}),
  );

  const visibleContextChunks = createMemo(() => {
    const resolved = context();
    if (!resolved) return [];
    return resolved.chunks.filter((chunk) => chunk.id === resolved.focusChunkId);
  });

  createEffect(() => {
    const allowed = props.searchAllowed !== false;
    const scopeKey = `${props.scope}:${props.specialty ?? ''}`;
    const scopeChanged = activeScope !== props.scope || activeScopeKey !== scopeKey;
    if (scopeChanged) {
      const previousScope = activeScope;
      const previousKey = activeScopeKey;
      sectionState.set(previousKey, {
        query: query(),
        response: response(),
        fallback: fallbackResult(),
        scrollTop: window.scrollY,
      });
      const saved = sectionState.get(scopeKey);
      const clinicalToggle = (previousScope === 'diagnosis') !== (props.scope === 'diagnosis');
      activeScope = props.scope;
      activeScopeKey = scopeKey;
      searchGeneration += 1;
      if (searchTimer) clearTimeout(searchTimer);
      setSearchQueued(false);
      if (analysisTimer) clearTimeout(analysisTimer);
      // A subheader of the fallback list opens its section with the words just searched; switching
      // sections while an active query is typed also keeps that query and narrows existing results
      // in place instead of wiping them (Wave 1.3).
      const previousQuery = query();
      const previousResponse = response();
      const carried = carryQuery;
      carryQuery = false;
      const keepActiveQuery = carried || searchableQuery(previousQuery).length >= 2;
      const nextQuery = resolveScopeSwitchQuery({
        previousQuery,
        keepActiveQuery,
        clinicalToggle,
        savedQuery: saved?.query,
        urlQuery,
      });
      if (clinicalToggle && !nextQuery.trim()) {
        sectionState.delete(scopeKey);
        sectionState.delete(previousKey);
      }
      const savedMatchesNextQuery =
        !props.catalogOnly &&
        saved &&
        searchableQuery(saved.query) === searchableQuery(nextQuery) &&
        saved.response?.analysis.originalQuery === searchableQuery(nextQuery)
          ? saved
          : undefined;
      const narrowedPreview =
        !props.catalogOnly && !savedMatchesNextQuery && keepActiveQuery
          ? narrowSearchResponseForScope(
              previousResponse,
              props.scope,
              untrack(() => contextDocumentsById()),
            )
          : undefined;
      setQuery(nextQuery);
      setResponse(
        props.catalogOnly ? undefined : (savedMatchesNextQuery?.response ?? narrowedPreview),
      );
      setFallbackResult(props.catalogOnly ? undefined : savedMatchesNextQuery?.fallback);
      setDraftAnalysis(
        props.catalogOnly
          ? undefined
          : (savedMatchesNextQuery?.response ?? narrowedPreview)?.analysis,
      );
      setContext(undefined);
      setLoading(false);
      setError(undefined);
      lastAnalyzedQuery = '';
      scheduleAnalysis(query());
      // Opening a section from the list and returning to it is a page change: SearchHome keeps the
      // list's scroll and starts the section at the top, so only the other switches restore here.
      const pageChange = !clinicalToggle && (previousScope === 'all' || props.scope === 'all');
      if (!pageChange && !clinicalToggle)
        requestAnimationFrame(() =>
          window.scrollTo({
            top: saved?.scrollTop ?? 0,
            behavior: motionRate() === 0 ? 'auto' : 'smooth',
          }),
        );
    }
    activeScope = props.scope;
    activeScopeKey = scopeKey;
    const trimmed = searchableQuery(query());
    if (allowed && !props.catalogOnly && trimmed.length >= 2) {
      const cached = response();
      const hasMatchingCache = Boolean(cached && cached.analysis.originalQuery === trimmed);
      if (hasMatchingCache && !cached?.partial) {
        lastSearchedQuery = trimmed;
      } else if (scopeChanged || !searchWasAllowed || urlRestorePending) {
        urlRestorePending = false;
        lastSearchedQuery = '';
        // A query typed while the core was still opening gets its analysis now as well.
        if (!searchWasAllowed) untrack(() => scheduleAnalysis(query()));
        scheduleSearch(query());
      }
    }
    searchWasAllowed = allowed;
  });

  createEffect(() => {
    if (props.active !== false && expanded() && textarea) resizeField(textarea);
  });

  const handleReplaySearch = (event: Event): void => {
    const replay = event as CustomEvent<SearchReplayDetail>;
    const replayQuery = replay.detail?.entry.query;
    if (!replayQuery?.trim() || replay.detail.entry.scope !== props.scope) return;
    if (searchTimer) clearTimeout(searchTimer);
    updateQuery(replayQuery, false);
    // A history entry asks its query again. Passing `apply: true` ensures an explicit history
    // switch is never dropped behind an earlier in-flight search.
    requestAnimationFrame(() => {
      if (textarea) resizeField(textarea);
      void runSearch(replayQuery, false, {
        specialty: replay.detail.entry.specialty,
        apply: true,
      });
    });
  };

  // Installed content changed (a module, the core): what is on screen stays — the open source
  // fragment, the link labels and the list itself — while the query re-runs behind it. The new
  // outcome replaces the list silently when identical, otherwise waits behind «Обновить».
  const handleContentChanged = (): void => {
    if (!query().trim()) return;
    contentRefreshPending = true;
    scheduleSearch(query());
  };
  const handleCalculatorPacksChanged = (): void => {
    setCalculatorPacksRevision((revision) => revision + 1);
  };
  const showCalculatorInline = (
    calculatorId: string,
    values: Readonly<Record<string, string | number>>,
  ): void => {
    if (!installedCalculatorDefinitions().some((definition) => definition.id === calculatorId)) {
      return;
    }
    setRequestedInlineCalculator({ id: calculatorId, values });
  };
  const openCalculatorPage = (
    calculatorId: string,
    values: Readonly<Record<string, string | number>>,
  ): void => {
    const definition = installedCalculatorDefinitions().find(
      (candidate) => candidate.id === calculatorId,
    );
    if (!definition) return;
    saveCalculatorLaunchDraft(calculatorId, values);
    window.location.hash = `#/calculators/${definition.slug}`;
  };
  const handleReaderKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && context()) closeContext();
  };

  onMount(() => {
    // The page above has opened the section of the address by now (same tick): later scope changes
    // are the doctor's, and start with an empty field.
    setTimeout(() => {
      urlQuery = undefined;
    }, 0);
    // Installed calculators come from the ~10 MB release catalog: it is parsed after the first
    // screen is revealed and the main thread is idle, not ahead of the reveal (PERF5).
    void Promise.race([afterBootReveal(), delay(CALCULATOR_REFRESH_LATEST_MS)])
      .then(whenIdle)
      .then(refreshDownloadedCalculatorDefinitions)
      .then(handleCalculatorPacksChanged)
      .catch((cause: unknown) => {
        console.warn(
          'Installed calculator definitions are unavailable for search suggestions.',
          cause,
        );
      });
    window.addEventListener(SEARCH_REPLAY_EVENT, handleReplaySearch);
    window.addEventListener(CONTENT_CHANGED_EVENT, handleContentChanged);
    window.addEventListener(CALCULATOR_PACKS_EVENT, handleCalculatorPacksChanged);
    window.addEventListener('keydown', handleReaderKeyDown);
  });

  onCleanup(() => {
    window.removeEventListener(SEARCH_REPLAY_EVENT, handleReplaySearch);
    window.removeEventListener(CONTENT_CHANGED_EVENT, handleContentChanged);
    window.removeEventListener(CALCULATOR_PACKS_EVENT, handleCalculatorPacksChanged);
    window.removeEventListener('keydown', handleReaderKeyDown);
    if (analysisTimer) clearTimeout(analysisTimer);
    if (searchTimer) clearTimeout(searchTimer);
    searchGeneration += 1;
  });

  function scheduleAnalysis(value: string): void {
    if (analysisTimer) clearTimeout(analysisTimer);
    const trimmed = searchableQuery(value);
    if (trimmed.length < 2) {
      lastAnalyzedQuery = '';
      setDraftAnalysis(undefined);
      setAnalysisLoading(false);
      return;
    }
    // Clinical parsing is opt-in; ordinary source lookup never schedules the analyzer.
    if (props.scope !== 'diagnosis') {
      lastAnalyzedQuery = '';
      setDraftAnalysis(undefined);
      setAnalysisLoading(false);
      return;
    }
    // Whitespace-only edits (a trailing space, a newline) must not re-run the analyzer.
    if (trimmed === lastAnalyzedQuery) return;

    setAnalysisLoading(true);
    const core = props.core;
    if (!core) {
      setAnalysisLoading(false);
      return;
    }
    analysisTimer = setTimeout(async () => {
      try {
        const result = await core.analyzeQuery({
          query: trimmed,
          includeSuggestions: SHOW_SEARCH_SUGGESTIONS,
        });
        if (searchableQuery(query()) !== trimmed) return;
        if (result.ok) {
          lastAnalyzedQuery = trimmed;
          setDraftAnalysis(result.value);
          props.onAnalysis?.(result.value);
        }
      } catch (cause: unknown) {
        console.warn('Query analysis failed.', cause);
      } finally {
        if (searchableQuery(query()) === trimmed) setAnalysisLoading(false);
      }
    }, 180);
  }

  function scheduleSearch(value: string): void {
    if (searchTimer) clearTimeout(searchTimer);
    const trimmed = searchableQuery(value);
    if (trimmed.length < 2) {
      searchGeneration += 1;
      lastSearchedQuery = '';
      setResponse(undefined);
      setLoading(false);
      setSearchQueued(false);
      return;
    }
    // A trailing space used to schedule a full second search for the identical query — the whole
    // FTS5 + vector pass ran again on the main thread just to produce the same results.
    if (trimmed === lastSearchedQuery && !contentRefreshPending) {
      setSearchQueued(false);
      return;
    }
    setSearchQueued(true);
    performance.mark('minimed:search:queued');
    searchTimer = setTimeout(() => {
      performance.mark('minimed:search:debounced');
      const reload = contentRefreshPending;
      void runSearch(trimmed, false, {
        autoRecord: !reload || trimmed !== lastSearchedQuery,
        reloadContextDocuments: reload,
      });
    }, 500);
  }

  function updateQuery(value: string, debounce = true): void {
    urlQuery = undefined;
    urlRestorePending = false;
    const trimmed = searchableQuery(value);
    // An emptied field leaves no query in the address; a half-typed one keeps the last committed.
    if (!trimmed) replaceSearchQueryInAddress(undefined);
    batch(() => {
      if (trimmed !== searchableQuery(query())) setRequestedInlineCalculator();
      // «Искать везде» belongs to the words it was asked for; an edited query names sources again.
      if (trimmed !== everywhereQuery()) setEverywhereQuery(undefined);
      setQuery(value);
      if (response()?.analysis.originalQuery !== trimmed) {
        setResponse(undefined);
        setPendingResponse(undefined);
        setRefreshing(false);
        setContext(undefined);
      }
    });
    scheduleAnalysis(value);
    if (debounce) scheduleSearch(value);
  }

  function cacheIdentity(trimmed: string, specialty = props.specialty): SearchCacheIdentity {
    return { query: trimmed, scope: props.scope, specialty, filters: props.filters ?? {} };
  }

  /**
   * The copy of `trimmed` made with the data installed now (`search-result-cache.ts`), shown at
   * once; an unfinished copy stays on screen while the detailed search runs.
   */
  async function showSavedSearch(
    trimmed: string,
    generation: number,
    specialty: string | undefined,
    dataVersion: string,
  ): Promise<SearchResponse | undefined> {
    const saved = await readCachedSearch(cacheIdentity(trimmed, specialty), dataVersion).catch(
      (cause: unknown) => {
        console.error('Сохранённые результаты поиска недоступны.', cause);
        return null;
      },
    );
    if (!saved || generation !== searchGeneration || searchableQuery(query()) !== trimmed) {
      return undefined;
    }
    if (response()?.analysis.originalQuery !== trimmed) {
      setResponse(saved.response);
      setDraftAnalysis(saved.response.analysis);
      setContext(undefined);
    }
    setLoading(false);
    if (!saved.response.partial) {
      // Only a completed empty search of a section can have an all-sources fallback.
      const widened = await searchOtherSectionsFor(trimmed, saved.response);
      if (generation !== searchGeneration || searchableQuery(query()) !== trimmed) return undefined;
      setFallbackResult(widened);
    }
    return saved.response;
  }

  let inFlightSearch:
    | {
        readonly key: string;
        readonly core: MedicalCore;
        readonly generation: number;
        readonly promise: Promise<void>;
      }
    | undefined;

  async function runSearch(
    nextQuery = query(),
    recordHistory = true,
    options: {
      /** The specialty of a replayed history entry. */
      readonly specialty?: string | undefined;
      /** Installed content changed: read the document list again, replacing the one on screen. */
      readonly reloadContextDocuments?: boolean;
      /** The doctor asked for this outcome: it replaces the list on screen at once. */
      readonly apply?: boolean;
      /** Typing paused on these words: they are remembered, and replaced if the typing goes on. */
      readonly autoRecord?: boolean;
    } = {},
  ): Promise<void> {
    const rawQuery = nextQuery.trim();
    const trimmed = searchableQuery(nextQuery);
    if (
      trimmed &&
      props.core &&
      props.searchAllowed !== false &&
      !props.catalogOnly &&
      contentRefreshPending
    ) {
      contentRefreshPending = false;
      options = { ...options, reloadContextDocuments: true };
    }
    const specialty = options.specialty ?? props.specialty;
    const core = props.core;
    const everywhere = everywhereQuery() === trimmed;
    const searchKey = JSON.stringify([
      trimmed,
      props.scope,
      specialty ?? '',
      everywhere,
      props.filters ?? {},
    ]);
    if (
      trimmed &&
      core &&
      !options.reloadContextDocuments &&
      !options.apply &&
      inFlightSearch &&
      inFlightSearch.key === searchKey &&
      inFlightSearch.core === core &&
      inFlightSearch.generation === searchGeneration
    ) {
      return inFlightSearch.promise;
    }
    const run = executeSearch(rawQuery, trimmed, recordHistory, options);
    if (trimmed && core) {
      const active = { key: searchKey, core, generation: searchGeneration, promise: run };
      inFlightSearch = active;
      void run.finally(() => {
        if (inFlightSearch === active) inFlightSearch = undefined;
      });
    }
    return run;
  }

  async function executeSearch(
    rawQuery: string,
    trimmed: string,
    recordHistory: boolean,
    options: {
      readonly specialty?: string | undefined;
      readonly reloadContextDocuments?: boolean;
      readonly apply?: boolean;
      readonly autoRecord?: boolean;
      readonly retriedAfterSwap?: boolean;
    },
  ): Promise<void> {
    setSearchQueued(false);
    setCorrectionDismissed(false);
    if (props.catalogOnly) {
      if (recordHistory && rawQuery)
        appendSearchHistory(rawQuery, props.scope, props.catalogResultCount ?? 0, props.specialty);
      setResponse(undefined);
      setLoading(false);
      setSearchProgressText(undefined);
      return;
    }
    setTitleQuery(trimmed);
    // Local timing marks for the performance harness (`e2e/perf-baseline.spec.ts`); no query text.
    performance.mark('minimed:search:run');
    if (!trimmed) {
      setResponse(undefined);
      setDraftAnalysis(undefined);
      setLoading(false);
      setSearchProgressText(undefined);
      return;
    }
    // An instant title can be opened while the SQLite answer or a cached copy is still arriving.
    // Commit the query to this history entry before the reader can push its own.
    if (recordHistory || options.autoRecord || options.apply) replaceSearchQueryInAddress(rawQuery);
    const core = props.core;
    if (props.searchAllowed === false || !core) {
      setLoading(false);
      setSearchProgressText(undefined);
      return;
    }
    if (searchTimer) clearTimeout(searchTimer);

    const generation = ++searchGeneration;
    const specialty = options.specialty ?? props.specialty;
    const isCurrent = () => generation === searchGeneration && searchableQuery(query()) === trimmed;
    const knownDocCount = contextDocuments().length || props.navigationDocuments?.length || 0;
    const docCountText =
      knownDocCount > 0
        ? `${knownDocCount.toLocaleString('ru-RU')} ${pluralRu(knownDocCount, 'источник', 'источника', 'источников')}`
        : 'источники';
    const aspect = parseClinicalAspectQuery(trimmed);
    const activeDoseIndex = doseIndex();
    const drugSituation =
      !aspect && activeDoseIndex ? parseDrugSituationQuery(trimmed, activeDoseIndex) : null;
    const queryForCore = aspect?.searchQuery ?? trimmed;
    const alignAspectResponse = (
      value: SearchResponse,
      parsed: ParsedClinicalAspectQuery | undefined,
    ): SearchResponse => {
      if (!parsed) return value;
      const preferredSection = parsed.preferredSectionType;
      const groups = value.groups.map((group) => {
        if (!preferredSection || group.results.length <= 1) return group;
        const sorted = group.results.toSorted(
          (left, right) =>
            Number(right.sectionType === preferredSection) -
            Number(left.sectionType === preferredSection),
        );
        return { ...group, results: sorted };
      });
      const rankedGroups = parsed.isCalculatorRequest
        ? groups.toSorted(
            (left, right) =>
              Number(right.documentKind === 'calculator') -
              Number(left.documentKind === 'calculator'),
          )
        : groups;
      return {
        ...value,
        groups: rankedGroups,
        analysis:
          value.analysis.originalQuery === trimmed
            ? value.analysis
            : { ...value.analysis, originalQuery: trimmed },
      };
    };

    // The skeleton covers the (short) read of a saved copy for a query not yet on screen.
    if (response()?.analysis.originalQuery !== trimmed) setLoading(true);
    setSearchProgressText(aspect ? `Ищем «${aspect.aspectLabel}»…` : `Ищем · ${docCountText}…`);

    let result: Result<SearchResponse, LocalMedError> | undefined;
    let startedWithDiscovery = coreIsBaseOnly();
    let dataVersion = '';
    let everywhere = false;
    let quickShown: SearchResponse | undefined;
    let refreshOfShown = false;
    let scopeMode: SearchRequest['mode'] = 'lexical';
    let request: Omit<SearchRequest, 'mode'> | undefined;
    let endSearchSpan:
      | ((fields?: Readonly<Record<string, string | number | boolean>>) => void)
      | undefined;

    try {
      startedWithDiscovery = coreIsBaseOnly();
      dataVersion = await searchDataVersion();
      performance.mark('minimed:search:version');
      if (!isCurrent()) return;
      // A search of the plain words is neither read from nor saved to the copies of source searches.
      everywhere = everywhereQuery() === trimmed;
      const saved = everywhere
        ? undefined
        : await showSavedSearch(trimmed, generation, specialty, dataVersion);
      if (saved && !saved.partial) {
        performance.mark('minimed:search:saved');
        lastSearchedQuery = trimmed;
        setSearchProgressText(undefined);
        const shownResponse = response();
        if (shownResponse && (recordHistory || options.autoRecord))
          appendSearchHistory(rawQuery, props.scope, shownResponse, specialty, {
            auto: !recordHistory,
          });
        if (
          !coreIsBaseOnly() &&
          isCurrent() &&
          (options.reloadContextDocuments || contextDocuments().length === 0)
        ) {
          await loadContextDocuments(core, generation, trimmed);
        }
        return;
      }
      if (!isCurrent()) return;
      let recordedEarly = false;
      const rememberEarlySearch = (count: number): void => {
        if (!(recordHistory || options.autoRecord) || recordedEarly) return;
        recordedEarly = true;
        appendSearchHistory(rawQuery, props.scope, count, specialty, { auto: !recordHistory });
      };
      const scope = props.scope;
      if (
        (startedWithDiscovery || (!aspect && !Object.keys(props.filters ?? {}).length)) &&
        !everywhere &&
        (scope === 'all' || scope === 'guidelines' || scope === 'diagnosis') &&
        !specialty
      ) {
        void readDiscoveryClinicalTitles(queryForCore, isCurrent, aspect?.audience)
          .then((documents) => {
            if (isCurrent() && documents.length > 0 && retainedTitles().length === 0) {
              if (presentationQuery() !== trimmed) return;
              setFirstTitles({ query: trimmed, scope, specialty, documents });
              rememberEarlySearch(documents.length);
            }
          })
          .catch((cause: unknown) => {
            console.warn('Clinical titles could not be read ahead of full search.', cause);
          });
      }
      const shown = response();
      refreshOfShown = shown?.analysis.originalQuery === trimmed && !shown.partial;
      // Search normalizes its own input; writing the trimmed text back into the field deleted the
      // space or newline the doctor had just typed mid-sentence.
      if (refreshOfShown) setRefreshing(true);
      else if (!shown?.partial) setLoading(true);
      setError(undefined);
      if (!refreshOfShown) setContext(undefined);

      performance.mark('minimed:search:core-start');
      // Performance log: the core's search time and the section searched (never the words).
      endSearchSpan = perfSpan('search.core', { scope: props.scope });
      // Text results first: the meaning model (119 MB, seconds to load on a phone) joins only a
      // query that no result names — a drug typed by its name never waits for it.
      scopeMode = searchModeForScope(props.scope);
      request = {
        query: queryForCore,
        analysisMode: props.scope === 'diagnosis' ? ('clinical' as const) : ('lookup' as const),
        filters: props.filters ?? {},
        limit: 20,
        includeSuggestions: SHOW_SEARCH_SUGGESTIONS && props.scope === 'diagnosis',
        ...(everywhere ? { sourceNames: false } : {}),
      };
      quickShown = shown?.partial && shown.analysis.originalQuery === trimmed ? shown : undefined;
      const showEarly = (value: SearchResponse): void => {
        if (quickShown || refreshOfShown || value.groups.length === 0) return;
        const aligned = alignAspectResponse(value, aspect);
        const ordered = orderQuickAnswer(
          { ...aligned, partial: true },
          aligned.queryCorrection?.correctedQuery ?? trimmed,
        );
        quickShown = ordered;
        batch(() => {
          setIdentitiesLate(false);
          setAppended(new Set<string>());
          setPendingResponse(undefined);
          setResponse(ordered);
          setDraftAnalysis(aligned.analysis);
          setLoading(false);
          setRefinePending(true);
          setSearchProgressText(`Найдено ${ordered.groups.length} · уточняем…`);
        });
        rememberEarlySearch(ordered.groups.length);
        if (!everywhere) void saveSearch(cacheIdentity(trimmed, specialty), dataVersion, ordered);
        perfMark('search.quick', { groups: value.groups.length });
      };
      if (quickShown) setRefinePending(true);

      if (aspect && !loadedModuleCatalog()) await loadModuleCatalog();
      if (!isCurrent()) return;
      const target =
        aspect &&
        !everywhere &&
        !specialty &&
        (scope === 'all' || scope === 'guidelines' || scope === 'diagnosis') &&
        !request.filters.documentIds?.length &&
        !request.filters.sectionTypes?.length
          ? requestedSection()
          : undefined;
      if (target) {
        const focused = await core.search({
          ...request,
          query: target.query,
          mode: 'lexical',
          filters: {
            ...request.filters,
            documentIds: target.documentIds,
            sectionTypes: [target.section],
          },
        });
        if (!isCurrent()) return;
        if (
          focused.ok &&
          focused.value.groups.some(
            (group) =>
              target.documentIds.includes(group.documentId) &&
              group.results.some((hit) => hit.sectionType === target.section),
          )
        )
          result = focused;
      }
      if (!result) {
        const preferred =
          !refreshOfShown &&
          !quickShown &&
          !everywhere &&
          !specialty &&
          !startedWithDiscovery &&
          core instanceof ScopedMedicalCore
            ? props.scope === 'all'
              ? inferSearchScope(classifyMedicalQueryIntent(trimmed))
              : props.scope === 'diagnosis'
                ? aspect?.isCalculatorRequest
                  ? 'calculators'
                  : 'guidelines'
                : undefined
            : undefined;
        if (preferred && core instanceof ScopedMedicalCore) {
          const scoped = core.forScope(preferred);
          const first = await scoped.search({ ...request, mode: 'lexical', quick: true });
          if (!isCurrent()) return;
          if (first.ok) showEarly(first.value);
        }

        // Discovery and cached partial answers keep the top rows while the full library is ranked.
        result = await core.search(
          quickShown
            ? { ...request, mode: 'lexical' }
            : { ...request, mode: 'lexical', quick: true },
        );
        if (result.ok && result.value.partial) {
          if (!isCurrent()) return;
          showEarly(result.value);
          setSearchProgressText(
            result.value.groups.length > 0
              ? `Найдено ${result.value.groups.length} · проверяем остальные…`
              : `Проверяем полные тексты…`,
          );
          result = await core.search({ ...request, mode: 'lexical' });
        }
      }
      // When a clinician searches «<drug> <clinical situation>» (e.g. «Диазепам судорожный
      // припадок») and the strict multi-word query misses the drug itself, merge the drug's own
      // lookup hits to the front so the substance and its instructions are always reachable.
      if (result.ok && drugSituation && isCurrent()) {
        const drugIds = new Set([`esklp.mnn.${drugSituation.slug}`, ...drugSituation.documentIds]);
        const hasDrug = result.value.groups.some(
          (group) =>
            drugIds.has(group.documentId) ||
            (group.targetDocumentId ? drugIds.has(group.targetDocumentId) : false),
        );
        if (!hasDrug) {
          const lookup = {
            ...request,
            query: drugSituation.drugLabel,
            analysisMode: 'lookup' as const,
            mode: 'lexical' as const,
            limit: 6,
          };
          const allowedDocumentIds = lookup.filters.documentIds;
          const documentIds = [...drugIds].filter(
            (id) => !allowedDocumentIds?.length || allowedDocumentIds.includes(id),
          );
          let drugResult = documentIds.length
            ? await core.search({ ...lookup, filters: { ...lookup.filters, documentIds } })
            : undefined;
          if (!isCurrent()) return;
          if (!drugResult?.ok || !drugResult.value.groups.length) {
            drugResult = await core.search(lookup);
          }
          if (drugResult.ok && drugResult.value.groups.length > 0 && isCurrent()) {
            const seenIds = new Set(drugResult.value.groups.map((group) => group.documentId));
            result = {
              ok: true,
              value: {
                ...result.value,
                groups: [
                  ...drugResult.value.groups,
                  ...result.value.groups.filter((group) => !seenIds.has(group.documentId)),
                ].slice(0, 20),
                analysis: { ...result.value.analysis, originalQuery: trimmed },
              },
            };
          }
        }
      }
      if (isCurrent()) setRefinePending(false);
      performance.mark('minimed:search:core');
      // Where the time went inside the core: its own total, the query model and the text branches.
      endSearchSpan?.(
        result.ok
          ? {
              ok: true,
              coreMs: result.value.elapsedMs,
              mode: result.value.modeUsed,
              semantic: result.value.diagnostics.semantic.status,
              semanticMs: result.value.diagnostics.semantic.elapsedMs,
              semanticHits: result.value.diagnostics.semantic.candidateCount,
              branches: result.value.diagnostics.branches.length,
              branchMs: result.value.diagnostics.branches.reduce(
                (total, branch) => total + branch.elapsedMs,
                0,
              ),
              slowestBranchMs: result.value.diagnostics.branches.reduce(
                (slowest, branch) => Math.max(slowest, branch.elapsedMs),
                0,
              ),
              groups: result.value.groups.length,
              // The size of the query, never its words.
              words: trimmed.match(/[\p{L}\p{N}]+/gu)?.length ?? 0,
              chars: trimmed.length,
            }
          : { ok: false },
      );
      endSearchSpan = undefined;

      if (!isCurrent()) return;
      // A section that found nothing: the same words over all sources, before the list is shown, so
      // the empty state never flashes (one loading state).
      const widened = result.ok ? await searchOtherSectionsFor(trimmed, result.value) : undefined;
      if (!isCurrent()) return;
      setFallbackResult(widened);
      setLoading(false);
      setRefreshing(false);
      if (!result.ok) {
        if (props.core && props.core !== core && !options.retriedAfterSwap) {
          // Core swapped from discovery to full installed packs mid-flight: retry once immediately.
          void executeSearch(rawQuery, trimmed, recordHistory, {
            ...options,
            retriedAfterSwap: true,
          });
          return;
        }
        if (recordHistory || options.autoRecord) {
          appendSearchHistory(rawQuery, props.scope, 0, specialty, { auto: !recordHistory });
        }
        setSearchProgressText(undefined);
        setError(result.error.message);
        return;
      }

      lastSearchedQuery = trimmed;
      const finalResponse = alignAspectResponse(result.value, aspect);
      setSearchProgressText(undefined);
      // Keep the current list stable during a background refresh, even if matches disappear.
      // Only refreshOffer can promote a new visible result to a user action.
      const current = response();
      if (
        refreshOfShown &&
        !recordHistory &&
        !options.apply &&
        options.reloadContextDocuments &&
        current
      ) {
        setPendingResponse(sameSearchOutcome(current, finalResponse) ? undefined : finalResponse);
      } else if (quickShown && response() === quickShown) {
        const quickTopTier = quickShown.groups[0]
          ? titleRelevanceTier(
              quickShown.groups[0].title,
              quickShown.queryCorrection?.correctedQuery ?? queryForCore,
            )
          : 0;
        const finalTopTier = finalResponse.groups[0]
          ? titleRelevanceTier(
              finalResponse.groups[0].title,
              finalResponse.queryCorrection?.correctedQuery ?? queryForCore,
            )
          : 0;
        const shouldReplaceWithBetterLead =
          finalResponse.groups.length > 0 &&
          (Boolean(quickShown.queryCorrection || finalResponse.queryCorrection) ||
            finalTopTier > quickTopTier ||
            (Boolean(aspect) &&
              finalResponse.groups[0]?.documentId !== quickShown.groups[0]?.documentId &&
              finalTopTier >= 2));
        if (shouldReplaceWithBetterLead) {
          setPendingResponse(undefined);
          batch(() => {
            setAppended(new Set<string>());
            setIdentitiesLate(false);
            setResponse(finalResponse);
          });
        } else {
          // The quick answer is on screen: the full one never reshuffles it, its other results follow.
          const merged = appendRefinedResponse(quickShown, finalResponse);
          setPendingResponse(undefined);
          batch(() => {
            setAppended(merged.appended);
            setIdentitiesLate(true);
            setResponse(merged.response);
          });
        }
      } else {
        setPendingResponse(undefined);
        setAppended(new Set<string>());
        setIdentitiesLate(false);
        setResponse(finalResponse);
      }
      setDraftAnalysis(finalResponse.analysis);
      const resultDataVersion = startedWithDiscovery ? await searchDataVersion() : dataVersion;
      if (!isCurrent()) return;
      if (!everywhere)
        void saveSearch(cacheIdentity(trimmed, specialty), resultDataVersion, finalResponse);
      if (recordHistory || options.autoRecord) {
        appendSearchHistory(rawQuery, props.scope, finalResponse, specialty, {
          auto: !recordHistory,
        });
      }
      // One word is a name (a trade name finds its substance card through an alias, not a title),
      // and so is a query some result's title carries: neither is a question for the model.
      if (
        scopeMode === 'auto' &&
        (trimmed.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) > 1 &&
        !finalResponse.groups.some(
          (group) =>
            titleNamesWords(
              group.title,
              finalResponse.queryCorrection?.correctedQuery ?? trimmed,
            ) || (aspect ? titleNamesWords(group.title, aspect.expandedTopic) : false),
        )
      ) {
        setSearchProgressText(
          `Найдено ${finalResponse.groups.length} · добираем совпадения по смыслу…`,
        );
        void addMeaningResults(
          core,
          request,
          generation,
          trimmed,
          specialty,
          resultDataVersion,
          everywhere,
        );
      }
      if (options.reloadContextDocuments || contextDocuments().length === 0) {
        await loadContextDocuments(core, generation, trimmed);
      }
    } catch (cause: unknown) {
      console.warn('Search execution failed.', cause);
      if (!isCurrent()) return;
      if (props.core && props.core !== core && !options.retriedAfterSwap) {
        void executeSearch(rawQuery, trimmed, recordHistory, {
          ...options,
          retriedAfterSwap: true,
        });
        return;
      }
      if (recordHistory || options.autoRecord) {
        appendSearchHistory(rawQuery, props.scope, 0, specialty, { auto: !recordHistory });
      }
      setError('Не удалось выполнить поиск. Попробуйте ещё раз.');
      setSearchProgressText(undefined);
    } finally {
      endSearchSpan?.({ cancelled: true });
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
        setRefinePending(false);
      }
    }
  }

  /**
   * The second part of a search by meaning: the same words with the query model, after the text
   * results are on screen. The list is replaced only when the model was used and changed it.
   */
  async function addMeaningResults(
    core: MedicalCore,
    request: Omit<SearchRequest, 'mode'>,
    generation: number,
    trimmed: string,
    specialty: string | undefined,
    dataVersion: string,
    everywhere: boolean,
  ): Promise<void> {
    setMeaningPending(true);
    const endSpan = perfSpan('search.meaning', { scope: props.scope });
    try {
      const result = await core.search({ ...request, mode: 'auto' });
      endSpan(
        result.ok
          ? {
              ok: true,
              mode: result.value.modeUsed,
              semantic: result.value.diagnostics.semantic.status,
              semanticMs: result.value.diagnostics.semantic.elapsedMs,
            }
          : { ok: false },
      );
      if (generation !== searchGeneration || searchableQuery(query()) !== trimmed) return;
      if (!result.ok || result.value.modeUsed === 'lexical') {
        const count = response()?.groups.length ?? 0;
        setSearchProgressText(
          `Найдено ${count} ${pluralRu(count, 'документ', 'документа', 'документов')}`,
        );
        return;
      }
      const shown = response();
      if (shown && sameSearchOutcome(shown, result.value)) {
        setSearchProgressText(
          `Найдено ${shown.groups.length} ${pluralRu(shown.groups.length, 'документ', 'документа', 'документов')}`,
        );
        return;
      }
      if (!shown) {
        setResponse(result.value);
      } else {
        // Found by meaning: added under the text results, which stay where they are.
        const merged = appendRefinedResponse(shown, result.value, appended());
        batch(() => {
          setAppended(merged.appended);
          setResponse(merged.response);
        });
      }
      const total = response()?.groups.length ?? result.value.groups.length;
      setSearchProgressText(
        `Найдено ${total} ${pluralRu(total, 'документ', 'документа', 'документов')} (с учётом смысла)`,
      );
      setDraftAnalysis(result.value.analysis);
      if (!everywhere)
        void saveSearch(cacheIdentity(trimmed, specialty), dataVersion, result.value);
    } catch (cause: unknown) {
      console.warn('Semantic search enrichment failed.', cause);
    } finally {
      if (generation === searchGeneration && searchableQuery(query()) === trimmed) {
        setMeaningPending(false);
      }
    }
  }

  /**
   * Item 23: when the section's search found nothing, the words are searched over all sources and
   * grouped by section. Undefined where the section found something or the fallback does not apply.
   */
  async function searchOtherSectionsFor(
    trimmed: string,
    scoped: SearchResponse,
  ): Promise<StoredScopeFallback | undefined> {
    const config = props.scopeFallback;
    if (!config || props.scope === 'personal' || !scopedSearchFoundNothing(scoped))
      return undefined;
    const widened = await searchOtherSections({
      allSourcesCore: config.core,
      request: {
        query: trimmed,
        mode: 'lexical',
        analysisMode: 'lookup',
        filters: {},
        limit: 20,
        includeSuggestions: false,
      },
      missedLabel: config.missedLabel,
      labelOf: config.labelOf,
    });
    return widened
      ? {
          ...widened,
          query: scoped.analysis.originalQuery,
          scope: props.scope,
          specialty: props.specialty,
        }
      : undefined;
  }

  function openFallbackSection(scope: SearchScope): void {
    carryQuery = true;
    props.scopeFallback?.onOpenSection(scope);
    // A section that stayed closed (not allowed yet) must not claim a later, unrelated change.
    queueMicrotask(() => {
      carryQuery = false;
    });
  }

  /** The words as typed, without reading the first of them as the name of a source. */
  function searchEverywhere(): void {
    setEverywhereQuery(searchableQuery(query()));
    void runSearch(query(), false, { apply: true });
  }

  // A bare source name lists the source instead of searching it.
  const [sourceListing, setSourceListing] = createSignal<readonly MedicalDocumentSummary[]>([]);
  createEffect(() => {
    const source = response()?.sourceScope;
    const documents = contextDocuments();
    const scope = props.scope;
    setSourceListing([]);
    if (!source || source.remainder || !documents.length) return;
    let current = true;
    onCleanup(() => {
      current = false;
    });
    void sourceCatalogOfSliced(documents, SOURCE_COLLECTIONS)
      .then((catalog) => {
        if (!current) return;
        const sourceIds = new Set(source.id.split('+'));
        const ids = new Set(
          catalog.sources
            .filter((entry) => sourceIds.has(entry.id))
            .flatMap((entry) => entry.documentIds),
        );
        setSourceListing(
          distinctNavigationDocuments(
            documents.filter(
              (document) => ids.has(document.id) && documentMatchesSearchScope(document, scope),
            ),
          ),
        );
      })
      .catch((cause: unknown) => {
        console.warn('The source listing could not be prepared.', cause);
      });
  });

  /** Saves a finished search unless the installed data moved on while it ran. */
  async function saveSearch(
    identity: SearchCacheIdentity,
    dataVersion: string,
    value: SearchResponse,
  ): Promise<void> {
    try {
      if ((!value.partial && coreIsBaseOnly()) || (await searchDataVersion()) !== dataVersion)
        return;
      await writeCachedSearch(identity, dataVersion, value);
    } catch (cause) {
      console.error('Не удалось сохранить результаты поиска.', cause);
    }
  }

  // Link labels use the compact projection; extraction metadata stays in the database.
  async function loadContextDocuments(
    core: MedicalCore,
    generation: number,
    trimmed: string,
  ): Promise<void> {
    const documents = props.navigationDocuments;
    const available = documents
      ? { ok: true as const, value: documents }
      : await (core.listNavigationDocuments?.() ?? core.listDocuments());
    if (generation !== searchGeneration || searchableQuery(query()) !== trimmed) return;
    if (available.ok) setContextDocuments(available.value);
    else setError(available.error.message);
  }

  function insertSuggestion(suggestion: SearchSuggestion): void {
    const separator = query().trim() ? '\n' : '';
    const value = `${query().trimEnd()}${separator}${suggestion.insertion}`;
    updateQuery(value);
    requestAnimationFrame(() => {
      if (!textarea) return;
      resizeField(textarea);
      textarea.focus();
      textarea.setSelectionRange(value.length, value.length);
    });
  }

  function clearQuery(): void {
    urlQuery = undefined;
    urlRestorePending = false;
    replaceSearchQueryInAddress(undefined);
    searchGeneration += 1;
    if (analysisTimer) clearTimeout(analysisTimer);
    if (searchTimer) clearTimeout(searchTimer);
    lastSearchedQuery = '';
    lastAnalyzedQuery = '';
    sectionState.delete(activeScopeKey);
    batch(() => {
      setQuery('');
      setTitleQuery('');
      setFirstTitles(undefined);
      setDraftAnalysis(undefined);
      setResponse(undefined);
      setFallbackResult(undefined);
      setPendingResponse(undefined);
      setAppended(new Set<string>());
      setRefreshing(false);
      setRefinePending(false);
      setMeaningPending(false);
      setSearchProgressText(undefined);
      setContext(undefined);
      setError(undefined);
      setLoading(false);
      setSearchQueued(false);
    });
    requestAnimationFrame(() => {
      if (!textarea) return;
      resizeField(textarea);
      textarea.focus();
    });
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (toolPickerOpen()) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const last = Math.max(0, toolSuggestions().length - 1);
        setActiveTool(Math.min(last, Math.max(0, toolPickerActive() + delta)));
        return;
      }
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
        const definition = toolSuggestions()[toolPickerActive()];
        if (definition?.state !== 'available') return;
        event.preventDefault();
        selectCalculatorTool(definition.slug);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setToolPickerOpen(false);
        return;
      }
    }
    // Source lookup is a one-line query, so Enter searches; a clinical case keeps Enter for new lines.
    const submits =
      event.key === 'Enter' &&
      !event.isComposing &&
      (event.ctrlKey || event.metaKey || (props.scope !== 'diagnosis' && !event.shiftKey));
    if (submits) {
      event.preventDefault();
      submitSearch();
    }
  }

  /**
   * A submitted search puts the keyboard away on a phone, as Google does (owner 2026-11-06): the
   * results get the whole screen. A tap on the field brings it back.
   */
  function submitSearch(): void {
    // An early dictionary result can be edited while the full search is still running.
    // An explicit resubmit must restore its correction even when runSearch deduplicates the request.
    setCorrectionDismissed(false);
    if (window.matchMedia('(pointer: coarse)').matches) textarea?.blur();
    void runSearch(query(), true);
  }

  function closeContext(): void {
    setContext(undefined);
  }

  function searchReference(reference: string): void {
    closeContext();
    updateQuery(reference, false);
    void runSearch(reference, true);
  }

  function syncToolPicker(value: string, caret: number): void {
    const trigger = calculatorToolTrigger(value, caret);
    if (trigger === undefined) {
      setToolPickerOpen(false);
      return;
    }
    setToolPickerQuery(trigger);
    setActiveTool(0);
    setToolPickerOpen(true);
  }

  function setActiveTool(index: number): void {
    setToolPickerActive(index);
    requestAnimationFrame(() => {
      document
        .getElementById(`search-calculator-tool-${index}`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectCalculatorTool(slug: string): void {
    const caret = textarea?.selectionStart ?? query().length;
    const next = replaceCalculatorToolTrigger(query(), caret, slug);
    setRequestedInlineCalculator();
    updateQuery(next.value);
    setToolPickerOpen(false);
    requestAnimationFrame(() => {
      if (!textarea) return;
      resizeField(textarea);
      textarea.focus();
      textarea.setSelectionRange(next.caret, next.caret);
    });
  }

  return (
    <section
      class="workspace archive-desk"
      classList={{
        'workspace-compact': props.compact ?? false,
        'workspace-expanded': expanded(),
      }}
      aria-label="Локальный медицинский поиск"
    >
      <div
        class="search-column case-folder"
        classList={{
          'has-search-content': query().length > 0,
          'case-folder--with-welcome': Boolean(intro() ?? toolStrip()),
        }}
      >
        <div class="search-workspace__controls">
          <form
            ref={(element) => props.onFieldElement?.(element)}
            class="query-sheet"
            data-no-page-enter="true"
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch();
            }}
          >
            <label class="sr-only" for="clinical-query">
              Поисковый запрос
            </label>
            <textarea
              ref={(element) => {
                textarea = element;
                if (!props.compact) resizeField(element);
              }}
              id="clinical-query"
              class="query-sheet__input"
              classList={{
                'query-sheet__input--corrected': correction() !== null,
                'query-sheet__input--filled': query().length > 0,
              }}
              rows={2}
              data-testid="search-input"
              data-search-ready={props.searchAllowed === false ? 'false' : 'true'}
              data-search-focus-target="true"
              aria-controls={toolPickerOpen() ? 'search-calculator-tools' : undefined}
              aria-activedescendant={
                toolPickerOpen() ? `search-calculator-tool-${toolPickerActive()}` : undefined
              }
              value={query()}
              onInput={(event) => {
                const target = event.currentTarget;
                const value = target.value;
                const caret = target.selectionStart ?? value.length;
                batch(() => {
                  setCorrectionDismissed(true);
                  updateQuery(value);
                  syncToolPicker(value, caret);
                });
                resizeField(target);
              }}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onPointerDown={() => setCorrectionDismissed(true)}
              placeholder={
                props.placeholder ?? 'Например: 5 лет, мальчик, второй день кашляет и температурит…'
              }
              maxlength={20_000}
              autocomplete="off"
              enterkeyhint={props.scope === 'diagnosis' ? 'enter' : 'search'}
              autocapitalize="sentences"
              spellcheck={false}
            />
            <Show when={correction()}>
              {(pieces) =>
                textarea && (
                  <SearchCorrectionOverlay
                    field={textarea}
                    pieces={pieces()}
                    onApply={applyCorrection}
                  />
                )
              }
            </Show>
            <Show when={query().length > 0}>
              <button
                class="query-sheet__clear"
                type="button"
                aria-label="Очистить запрос"
                title="Очистить"
                onClick={clearQuery}
              >
                <AppGlyph name="close" class="query-sheet__clear-icon" />
              </button>
            </Show>
            <Show when={expanded()}>
              <div class="query-actions">
                <Show
                  when={!controlsReplacement()}
                  fallback={<div class="query-actions__replacement">{controlsReplacement()}</div>}
                >
                  <Show when={query().length > 16_000}>
                    <strong class="query-character-count">
                      {query().length.toLocaleString('ru-RU')} / 20 000
                    </strong>
                  </Show>
                  <div
                    class="query-buttons"
                    classList={{
                      'query-buttons--with-picker': modePicker.toArray().length > 0,
                    }}
                  >
                    {modePicker()}
                    <Popover
                      open={toolPickerOpen()}
                      onOpenChange={setToolPickerOpen}
                      placement="bottom-start"
                      gutter={8}
                      flip={false}
                      slide
                      fitViewport
                      overflowPadding={8}
                    >
                      <Popover.Anchor class="search-tool-picker" />
                      <Popover.Portal>
                        <Popover.Content
                          class="search-tool-picker__menu"
                          id="search-calculator-tools"
                          role="listbox"
                          aria-label="Калькуляторы"
                          onOpenAutoFocus={(event) => event.preventDefault()}
                          onFocusOutside={(event) => event.preventDefault()}
                        >
                          <p class="search-tool-picker__heading">Калькуляторы</p>
                          <For each={toolSuggestions()}>
                            {(definition, index) => (
                              <button
                                class="search-tool-picker__option"
                                classList={{
                                  'search-tool-picker__option--active':
                                    toolPickerActive() === index(),
                                }}
                                id={`search-calculator-tool-${index()}`}
                                type="button"
                                role="option"
                                aria-selected={toolPickerActive() === index()}
                                onMouseDown={(event) => event.preventDefault()}
                                onMouseEnter={() => setToolPickerActive(index())}
                                onClick={() =>
                                  definition.state === 'available' &&
                                  selectCalculatorTool(definition.slug)
                                }
                              >
                                <AppGlyph
                                  class="search-tool-picker__option-icon"
                                  name="calculator"
                                />
                                <span class="search-tool-picker__option-copy">
                                  <strong class="search-tool-picker__option-title">
                                    {definition.shortTitle}
                                  </strong>
                                  <span class="search-tool-picker__option-detail">
                                    {definition.title}
                                  </span>
                                </span>
                              </button>
                            )}
                          </For>
                          <Show when={toolSuggestions().length === 0}>
                            <p class="search-tool-picker__empty">
                              Установленный калькулятор не найден
                            </p>
                          </Show>
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover>
                    <Show when={!props.hideSubmit}>
                      <div
                        class="search-submit-reveal visible"
                        classList={{ 'search-submit-reveal--home': props.active !== undefined }}
                      >
                        <div class="search-submit-reveal__content search-submit-reveal__content--visible">
                          <button
                            class="search-button"
                            data-testid="search-submit"
                            data-haptic="medium"
                            type="submit"
                            aria-label={submitBusy() ? 'Ищем…' : 'Найти'}
                            title={submitBusy() ? 'Ищем…' : 'Найти (Enter)'}
                            aria-busy={submitBusy()}
                            disabled={loading() || props.searchAllowed === false}
                          >
                            <AppGlyph
                              name={submitBusy() ? 'refresh' : 'arrow-up'}
                              class={`search-button__icon${submitBusy() ? ' search-button__icon--spinning' : ''}`}
                            />
                          </button>
                        </div>
                      </div>
                    </Show>
                  </div>
                </Show>
              </div>
            </Show>
            {props.fieldStatus}
          </form>
          <Show when={toolStrip()}>
            <div class="search-tool-strip" data-no-page-enter="true">
              {toolStrip()}
            </div>
          </Show>
          {/* The field leads the page; capabilities follow it and fold away once a search starts,
            leaving results right under the field. The tool strip above stays. */}
          <Show when={intro()}>
            <div
              class="search-heading"
              classList={{ 'search-heading--hidden': query().length > 0 || Boolean(response()) }}
              inert={query().length > 0 || Boolean(response())}
            >
              {intro()}
            </div>
          </Show>

          <Show when={ambiguousMeanings().length > 0}>
            <SearchMeaningChoices
              meanings={ambiguousMeanings()}
              documentsById={contextDocumentsById()}
              onOpen={(documentId) => openDocumentInArchive(documentId)}
            />
          </Show>

          <Show
            when={
              props.scope === 'diagnosis' &&
              ((activeAnalysis()?.facts.length ?? 0) > 0 || response() || aspectQuery())
                ? activeAnalysis()
                : undefined
            }
          >
            {(analysis) => (
              <section class="query-index query-index--content-sized" aria-label="Разбор запроса">
                <Show when={SHOW_SEARCH_SUGGESTIONS && analysis().suggestions.length > 0}>
                  <div class="index-row query-index__suggestions">
                    <div class="index-label query-index__label">
                      <span class="index-label__title">Полезно уточнить</span>
                      <small class="index-label__hint">не блокирует диагнозы</small>
                    </div>
                    <div class="scroll-strip">
                      <div ref={setSuggestionStrip} class="suggestion-strip">
                        <For each={analysis().suggestions}>
                          {(suggestion) => (
                            <button
                              class="suggestion-strip__button"
                              type="button"
                              title={suggestion.detail}
                              onClick={() => insertSuggestion(suggestion)}
                            >
                              <span class="suggestion-strip__marker">+</span> {suggestion.label}
                            </button>
                          )}
                        </For>
                      </div>
                      <ScrollStripArrows target={suggestionStrip} label="подсказки" />
                    </div>
                  </div>
                </Show>

                <Show when={analysis().warnings.length > 0}>
                  <div class="query-warning-list">
                    <For each={analysis().warnings}>
                      {(warning) => <p class="query-warning-list__item">{warning}</p>}
                    </For>
                  </div>
                </Show>

                <details class="analysis-details query-index__details">
                  <summary class="analysis-details__summary query-index__summary">
                    <span class="query-index__summary-main">
                      <AppGlyph name="sliders-horizontal" class="query-index__summary-icon" />
                      <span class="query-index__text">
                        {analysisLoading()
                          ? 'Обновляем разбор…'
                          : analysis().facts.length > 0
                            ? `Распознано ${analysis().facts.length} ${pluralRu(
                                analysis().facts.length,
                                'параметр',
                                'параметра',
                                'параметров',
                              )}`
                            : aspectQuery()?.aspectLabel
                              ? `Детали разбора · ${aspectQuery()?.aspectLabel ?? ''}`
                              : 'Детали разбора'}
                      </span>
                    </span>
                    <AppGlyph name="caret-down" class="query-index__summary-chevron" />
                  </summary>
                  <Show when={response()}>
                    {(searchResponse) => (
                      <div class="result-summary result-summary--analysis">
                        <div class="result-summary__cell">
                          <span class="result-summary__label">РЕЗУЛЬТАТЫ</span>
                          <strong class="result-summary__value">
                            {resultCount()}{' '}
                            {pluralRu(resultCount(), 'фрагмент', 'фрагмента', 'фрагментов')}
                          </strong>
                        </div>
                        <div class="result-summary__cell">
                          <span class="result-summary__label">ДОКУМЕНТЫ</span>
                          <strong class="result-summary__value">{visibleGroups().length}</strong>
                        </div>
                        <div class="result-summary__cell">
                          <span class="result-summary__label">ВРЕМЯ</span>
                          <strong class="result-summary__value">
                            {searchResponse().elapsedMs.toFixed(1)} мс
                          </strong>
                        </div>
                        <div class="result-summary__cell">
                          <span class="result-summary__label">РЕЖИМ</span>
                          <strong class="result-summary__value" data-testid="search-mode">
                            {SEARCH_MODE_LABELS[searchResponse().modeUsed]}
                          </strong>
                        </div>
                      </div>
                    )}
                  </Show>
                  <div class="fact-strip">
                    <Show when={analysis().intent}>
                      {(intent) => (
                        <span
                          class="fact-tag query-mode-tag"
                          title={`Уверенность ${Math.round(intent().confidence * 100)}%`}
                        >
                          <small class="fact-tag__label">режим поиска</small>
                          {INTENT_LABELS[intent().primary]}
                        </span>
                      )}
                    </Show>
                    <Show when={aspectQuery()?.aspectLabel}>
                      {(label) => (
                        <span class="fact-tag">
                          <small class="fact-tag__label">аспект</small>
                          {label()}
                        </span>
                      )}
                    </Show>
                    <Show when={aspectQuery()?.audienceLabel}>
                      {(label) => (
                        <span class="fact-tag">
                          <small class="fact-tag__label">аудитория</small>
                          {label()}
                        </span>
                      )}
                    </Show>
                    <Show when={effectiveSpecialtyProfiles().length > 0}>
                      <span class="fact-tag">
                        <small class="fact-tag__label">
                          {inferredQueryProfiles().length > 0 ? 'профили по запросу' : 'профиль'}
                        </small>
                        {specialtyProfileSummary(effectiveSpecialtyProfiles())}
                      </span>
                    </Show>
                    <For each={analysis().facts}>
                      {(fact) => (
                        <span
                          class="fact-tag"
                          classList={{
                            'fact-tag--negative': fact.polarity === 'negative',
                          }}
                          title={fact.label}
                        >
                          <small class="fact-tag__label">{FACT_LABELS[fact.kind]}</small>
                          {factDisplayValue(fact)}
                        </span>
                      )}
                    </For>
                    <Show when={analysis().facts.length === 0}>
                      <span class="empty-index">Свободный текст сохранён без изменений.</span>
                    </Show>
                  </div>
                  <div class="branch-ledger">
                    <span class="branch-ledger__label">Поисковые ветки</span>
                    <For each={analysis().branches}>
                      {(branch, index) => (
                        <span class="branch-ticket">
                          {String(index() + 1).padStart(2, '0')} · {branch.label}
                        </span>
                      )}
                    </For>
                  </div>
                </details>
              </section>
            )}
          </Show>

          <Show when={inlineCalculatorDefinition()}>
            {(calculator) => (
              <section class="search-inline-calculator" aria-label="Калькулятор в поиске">
                <header class="search-inline-calculator__header">
                  <div class="search-inline-calculator__heading">
                    <p class="search-inline-calculator__kicker">
                      {explicitCalculator() ? 'Выбран через @' : 'Инструмент поиска'}
                    </p>
                    <h2 class="search-inline-calculator__title">{calculator().shortTitle}</h2>
                    <p class="search-inline-calculator__summary">{calculator().summary}</p>
                  </div>
                  <Button
                    class="search-inline-calculator__open-page"
                    type="button"
                    variant="secondary"
                    onClick={() => openCalculatorPage(calculator().id, inlineCalculatorValues())}
                  >
                    Открыть отдельно
                  </Button>
                </header>
                <Suspense
                  fallback={
                    <p class="search-inline-calculator__loading" role="status">
                      Открываем калькулятор…
                    </p>
                  }
                >
                  <SearchInlineCalculatorWorkspace
                    definition={calculator()}
                    initialValues={inlineCalculatorValues()}
                  />
                </Suspense>
              </section>
            )}
          </Show>

          <Show when={props.scope === 'diagnosis'}>
            <ClinicalAnalysisNote
              stage={clinicalStage({
                analysing: analysisLoading(),
                searching: loading() || refinePending() || meaningPending(),
                refreshing: refreshing(),
              })}
              progressText={searchProgressText()}
              aspectLabel={aspectQuery()?.aspectLabel}
              audienceLabel={aspectQuery()?.audienceLabel}
              specialtySummary={
                effectiveSpecialtyProfiles().length > 0
                  ? `${inferredQueryProfiles().length > 0 ? 'Профили' : 'Профиль'}: ${specialtyProfileSummary(effectiveSpecialtyProfiles())}`
                  : undefined
              }
              autoEnabled={props.autoRazborActive}
              hideWhenIdle={Boolean(response()) || searchableQuery(query()).length > 0}
            />
          </Show>

          <Show
            when={
              SHOW_SEARCH_SUGGESTIONS &&
              (props.showExamples ?? !props.catalog) &&
              props.searchAllowed !== false &&
              !response() &&
              query().length === 0 &&
              (props.examples ?? EXAMPLES_BY_SCOPE[props.scope]).length > 0
            }
          >
            <SearchExamples
              examples={props.examples ?? EXAMPLES_BY_SCOPE[props.scope]}
              onSelect={(example) => {
                updateQuery(example, false);
                void runSearch(example, true);
              }}
            />
          </Show>
        </div>
        <div class="search-workspace__results">
          <Show when={!props.catalogAfterResults}>{catalog()}</Show>

          <Show
            when={
              props.active !== false &&
              props.scope === 'all' &&
              props.searchAllowed === false &&
              !props.core
            }
          >
            <OfflineCatalogResults query={searchableQuery(query())} onChoose={applyCorrection} />
          </Show>
          <PersonalNoteMatches query={searchableQuery(query())} scope={props.scope} />

          <Show when={error() === SEARCH_QUERY_EMPTY_ERROR}>
            {/* Markup around words («<img src=x onerror=…>») is text the search read and found nothing in. */}
            <Show
              when={/[\p{L}\p{N}]/u.test(query()) ? props.emptyResults : undefined}
              fallback={
                <QueryEmptyState message="Недостаточно данных для поиска. Уточните запрос." />
              }
            >
              {(emptyResults) => emptyResults()(searchableQuery(query()))}
            </Show>
          </Show>
          <Show when={error() !== SEARCH_QUERY_EMPTY_ERROR ? error() : undefined}>
            {(message) => (
              <div class="error-card search-error" role="alert" data-testid="search-error">
                <span class="search-error__text">{message()}</span>
                <Show when={isCoreReadFailure(message())}>
                  <Button
                    type="button"
                    variant="icon"
                    class="search-error__retry"
                    data-testid="search-error-retry"
                    aria-label="Повторить поиск"
                    icon={<AppGlyph name="refresh" class="search-error__icon" />}
                    onClick={() => void runSearch(query(), false, { apply: true })}
                  />
                </Show>
              </div>
            )}
          </Show>

          <Show
            when={
              props.active !== false &&
              props.scope !== 'personal' &&
              (response() || retainedTitles().length > 0)
            }
          >
            <SearchMoreBelow
              active={props.active !== false}
              pending={
                (loading() && retainedTitles().length > 0) || refinePending() || meaningPending()
              }
              track={() => [response(), retainedTitles()]}
            />
          </Show>
          <div
            class="search-results-slot"
            data-testid={props.scope !== 'personal' && response() ? 'search-results' : undefined}
          >
            <Show
              when={(() => {
                if (props.scope === 'personal') return undefined;
                const mixture = matchInformalMixtureQuery(searchableQuery(query()));
                if (!mixture) return undefined;
                const targetId = mixture.relatedDocumentId;
                const related = targetId
                  ? contextDocuments().find(
                      (doc) =>
                        doc.id === targetId || doc.metadata?.['targetDocumentId'] === targetId,
                    )
                  : undefined;
                return { mixture, relatedDocumentId: related?.id };
              })()}
            >
              {(matched) => (
                <InformalMixtureCard
                  mixture={matched().mixture}
                  relatedDocumentId={matched().relatedDocumentId}
                />
              )}
            </Show>
            <Show
              when={(() => {
                if (props.scope === 'personal') return undefined;
                return parseDrugClassSafetyQuery(query()) ?? undefined;
              })()}
            >
              {(safetyQuery) => <DrugClassSafetyCard query={safetyQuery()} />}
            </Show>
            <Show
              when={(() => {
                if (props.scope === 'personal') return undefined;
                const matchedQuery = drugSituationQuery();
                const loadedIndex = doseIndex();
                return matchedQuery && loadedIndex
                  ? { query: matchedQuery, index: loadedIndex }
                  : undefined;
              })()}
            >
              {(matched) => (
                <DrugSituationCard
                  core={props.core ?? props.referenceCore}
                  index={matched().index}
                  query={matched().query}
                />
              )}
            </Show>
            <Show when={props.scope !== 'personal'}>{drugClassCard()}</Show>
            <Show when={visibleTitles().length > 0}>
              <div class="search-results-slot__titles" data-testid="search-instant-titles">
                <ListGroup class="search-results-section">
                  <For each={visibleTitles()}>{titleCard}</For>
                </ListGroup>
              </div>
            </Show>
            <Show
              when={
                skeletonMounted() &&
                searchableQuery(query()).length > 0 &&
                retainedTitles().length === 0
              }
            >
              <SearchResultsSkeleton leaving={!resultsPending()} />
            </Show>
            <Show when={response()}>
              {(_searchResponse) => (
                <div class="search-results-slot__content">
                  <Show when={!identitiesLate()}>{rewriteNote()}</Show>

                  <Show when={props.scope !== 'personal' ? response()?.sourceScope : undefined}>
                    {(source) => (
                      <SearchSourceNote scope={source()} onSearchEverywhere={searchEverywhere} />
                    )}
                  </Show>

                  <Show when={sourceListing().length > 0 ? props.core : undefined}>
                    {(core) => (
                      <DocumentLibrary
                        core={core()}
                        embedded
                        hideGraphControl
                        query=""
                        documents={sourceListing()}
                      />
                    )}
                  </Show>

                  <Show when={interactionQuery()}>
                    {(asked) => <InteractionSuggestionCard names={asked().names} />}
                  </Show>

                  <Show when={interactionQuery() ? undefined : comparisonQuery()}>
                    {(asked) => (
                      <ComparisonSuggestionCard core={props.core} names={asked().names} />
                    )}
                  </Show>

                  <Show
                    when={
                      props.scope === 'all' &&
                      response()?.descriptionRecommendations?.status === 'model-missing'
                    }
                  >
                    <SemanticModelOffer onInstalled={() => void runSearch(query(), true)} />
                  </Show>

                  <Show when={interactionQuery() ? undefined : doseQuery()}>
                    {(asked) => (
                      <DoseCard
                        core={props.core}
                        query={asked()}
                        onContentChanged={props.onContentChanged}
                      />
                    )}
                  </Show>

                  <Show when={interactionQuery() ? undefined : safetyQuery()}>
                    {(asked) => (
                      <MedicationSafetyCard
                        core={props.core}
                        query={asked()}
                        onContentChanged={props.onContentChanged}
                      />
                    )}
                  </Show>

                  <Show when={requestedInlineCalculator() ? undefined : calculatorSuggestion()}>
                    {(suggestion) => (
                      <CalculatorSuggestionCard
                        suggestion={suggestion()}
                        schemas={calculatorSchemas()}
                        onCalculate={showCalculatorInline}
                      />
                    )}
                  </Show>

                  <Show when={props.scope !== 'personal'}>
                    <Show when={!identitiesLate()}>{identityCard()}</Show>
                    <div class="results-list">
                      <Show
                        when={scopeFallback()}
                        fallback={
                          <>
                            <Show when={resultSections().named.length > 0}>
                              <ListGroup class="search-results-section">
                                <For each={resultSections().named}>
                                  {(cluster) => clusterCard(cluster)}
                                </For>
                              </ListGroup>
                            </Show>
                            <Show when={resultSections().inText.length > 0}>
                              <ListGroup
                                class="search-results-section"
                                heading={
                                  <span data-testid="search-results-in-text">
                                    {foundInTextLabel()}
                                  </span>
                                }
                              >
                                <For each={resultSections().inText}>
                                  {(cluster) => clusterCard(cluster, true)}
                                </For>
                              </ListGroup>
                            </Show>
                            <Show when={identitiesLate()}>
                              {rewriteNote()}
                              {identityCard()}
                            </Show>
                            <Show when={resultSections().added.length > 0}>
                              <ListGroup
                                class="search-results-section"
                                heading={
                                  <span data-testid="search-results-added">Ещё найдено</span>
                                }
                              >
                                <For each={resultSections().added}>
                                  {(cluster) => clusterCard(cluster)}
                                </For>
                              </ListGroup>
                            </Show>
                          </>
                        }
                      >
                        {(fallback) => (
                          <SearchScopeFallbackList
                            fallback={fallback()}
                            selectedChunkId={context()?.focusChunkId}
                            action={(group) => props.groupAction?.(group)}
                            qualifier={(group) =>
                              repeatedResultTitles(
                                fallback().sections.flatMap((section) =>
                                  section.groups.map((entry) => entry.title),
                                ),
                              ).has(group.title)
                                ? resultQualifier(contextDocumentsById().get(group.documentId))
                                : undefined
                            }
                            onOpenDocument={openDocumentInArchive}
                            onOpenSection={openFallbackSection}
                          />
                        )}
                      </Show>
                    </div>
                    <Show when={!scopeFallback() && titleExtras().length > 0}>
                      <SearchTitleExtras
                        documents={titleExtras()}
                        onOpen={(documentId) => openDocumentInArchive(documentId)}
                      />
                    </Show>
                  </Show>

                  <Show
                    when={
                      !loading() &&
                      visibleGroups().length === 0 &&
                      retainedTitles().length === 0 &&
                      !scopeFallback() &&
                      !response()?.identities?.length &&
                      !response()?.sourceScope &&
                      !matchInformalMixtureQuery(searchableQuery(query())) &&
                      props.scope !== 'personal'
                        ? props.emptyResults
                        : undefined
                    }
                  >
                    {(emptyResults) => emptyResults()(searchableQuery(query()))}
                  </Show>

                  <Show when={refreshOffer()}>
                    {(pending) => (
                      <div class="search-refresh-offer" role="status">
                        <span class="search-refresh-offer__text">Есть новые результаты</span>
                        <Button
                          type="button"
                          variant="primary"
                          class="search-refresh-offer__button"
                          data-testid="search-refresh-apply"
                          icon={<AppGlyph name="refresh" class="search-refresh-offer__icon" />}
                          onClick={() => {
                            setAppended(new Set<string>());
                            setIdentitiesLate(false);
                            setResponse(pending());
                            setPendingResponse(undefined);
                          }}
                        >
                          Обновить
                        </Button>
                      </div>
                    )}
                  </Show>
                </div>
              )}
            </Show>
          </div>

          <Show
            when={
              props.scope === 'guidelines' &&
              titleQuery() &&
              response() &&
              !loading() &&
              !refinePending() &&
              !meaningPending()
            }
          >
            <a
              class="search-registry-link"
              href={CLINICAL_REGISTRY_URL}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              <AppGlyph name="arrow-square-out" class="search-registry-link__icon" />
              Поиск в реестре Минздрава
            </a>
          </Show>

          <Show when={props.catalogAfterResults}>{catalog()}</Show>
        </div>
      </div>

      <Show when={context()}>
        <Portal>
          <aside
            class="reader-column source-folder open"
            role="dialog"
            aria-modal="true"
            aria-label="Фрагмент источника"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) closeContext();
            }}
          >
            <Show
              when={context()}
              fallback={
                <article class="reader-card paper-card">
                  <div class="reader-empty">
                    <p class="archive-kicker">Контекст источника</p>
                    <h2>Открываем источник…</h2>
                  </div>
                </article>
              }
            >
              {(resolved) => (
                <article class="reader-card paper-card" data-testid="reader-context">
                  <header class="reader-header">
                    <div class="reader-header__content">
                      <p class="archive-kicker">{sourceContextKicker(resolved().document)}</p>
                      <h2 class="reader-header__title">{resolved().document.title}</h2>
                    </div>
                    <div class="reader-header__actions">
                      <Button
                        class="reader-header__open-document"
                        variant="primary"
                        type="button"
                        onClick={() => {
                          closeContext();
                          openDocumentInArchive(
                            resolved().document.id,
                            resolved().chunks.find((chunk) => chunk.id === resolved().focusChunkId)
                              ?.anchor ?? null,
                          );
                        }}
                      >
                        Открыть полный документ
                      </Button>
                      <button
                        class="reader-header__close"
                        type="button"
                        aria-label="Закрыть источник"
                        onClick={closeContext}
                      >
                        <AppGlyph name="close" class="reader-header__close-icon" />
                      </button>
                    </div>
                  </header>

                  <div class="document-text">
                    <For each={visibleContextChunks()}>
                      {(chunk) => (
                        <div
                          id={chunk.anchor}
                          class="source-paragraph"
                          classList={{ 'focus-chunk': chunk.id === resolved().focusChunkId }}
                        >
                          <Show when={chunk.id === resolved().focusChunkId}>
                            <span class="margin-note">НАЙДЕНО</span>
                          </Show>
                          <DocumentText
                            text={presentSourceChunkText(chunk.originalText, [
                              resolved().section.title,
                            ])}
                            paragraphClass="document-text__paragraph"
                            onReference={searchReference}
                            core={props.core}
                            documentLinkMatcher={contextLinkMatcher()}
                            onDocumentLink={openDocumentInArchive}
                          />
                        </div>
                      )}
                    </For>
                  </div>
                </article>
              )}
            </Show>
          </aside>
        </Portal>
      </Show>
      <DefinitionDialog
        selection={definition()}
        core={props.referenceCore}
        onContentChanged={
          props.onContentChanged ??
          (async () => {
            window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
          })
        }
        onClose={() => setDefinition(undefined)}
      />
      <Show when={activeKrScheme()}>
        {(scheme) => (
          <Suspense>
            <LazyKrScheme
              open={true}
              briefing={scheme().briefing}
              sections={[]}
              initialStage={scheme().stage}
              renderText={(text) => <BriefLinkedText text={text} />}
              openReference={(name, id) => {
                setActiveKrScheme(null);
                if (id) openDocumentInArchive(id);
                else searchReference(name);
              }}
              onOpenSource={(anchor) => {
                const docId = scheme().documentId;
                setActiveKrScheme(null);
                openDocumentInArchive(docId, anchor);
              }}
              onOpenFullDocument={() => {
                const { documentId, sectionAnchor } = scheme();
                setActiveKrScheme(null);
                openDocumentInArchive(documentId, sectionAnchor);
              }}
              onClose={() => setActiveKrScheme(null)}
            />
          </Suspense>
        )}
      </Show>
    </section>
  );
}
