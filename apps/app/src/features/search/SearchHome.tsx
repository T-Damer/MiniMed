import type { MedicalCore, MedicalDocumentSummary } from '@localmed/contracts';
import {
  batch,
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { observeSearchPageEntrance } from '@/app/page-enter';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { OverlayDialog } from '@/components/OverlayDialog';
import { PageHeroBand, remToPx, setLength, watchInsets } from '@/components/PageHero';
import { SkeletonLines } from '@/components/PageSkeleton';
import { ReleaseLinks } from '@/components/ReleaseLinks';
import { SheetPopover } from '@/components/SheetPopover';
import { useStickySurface } from '@/components/sticky-surface';
import { CORE_DOWNLOAD_SIZE_LABEL } from '@/composition/core-download';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import { ASSESSMENT_PACKS_EVENT } from '@/features/assessments/assessment-packs';
import { CALCULATOR_PACKS_EVENT } from '@/features/calculators/calculator-packs';
import {
  ECG_PHOTO_AGE_SCOPE,
  ECG_PHOTO_CALIPER_ID,
} from '@/features/calculators/calculator-registry';
import { conversationSession } from '@/features/conversations/conversation-session';
import { QueueProgressBadge } from '@/features/downloads/QueueProgressBadge';
import { DRUG_COMPARISON_TOOL } from '@/features/drug-comparison/drug-comparison-tool';
import { DRUG_INTERACTION_TOOL } from '@/features/drug-interactions/drug-interaction-tool';
import { SearchHistoryPanel } from '@/features/history/SearchHistoryPanel';
import { Icd11Catalog } from '@/features/icd11/Icd11Catalog';
import { ICD11_MODULE_ID } from '@/features/icd11/icd11-document';
import { ImagingViewerEntry } from '@/features/library/ImagingViewerEntry';
import { importAndOpenImagingFiles } from '@/features/library/imaging-entry';
import { KnowledgeGraph } from '@/features/library/KnowledgeGraph';
import { selectGraphNeighborhood } from '@/features/library/knowledge-graph-model';
import { USER_LIBRARY_CATALOG_HASH } from '@/features/library/user-library-routing';
import {
  MEDICATION_ATC_HASH,
  MEDICATION_FLASHCARDS_HASH,
} from '@/features/medications/medication-routing';
import { medicationDocumentGroups } from '@/features/medications/medicationGroups';
import type { InstalledMountProgress } from '@/features/modules/browser-module-runtime';
import { SECTION_DOCUMENT_COUNTS } from '@/features/modules/module-catalog-shell';
import { loadedModuleCatalog } from '@/features/modules/module-catalog-state';
import {
  diariesPath,
  notesMyNotesPath,
  notesPatientsPath,
  notesTemplatesPath,
  notesWorksheetsPath,
} from '@/features/notes/notes-routing';
import { openNewQuickNote } from '@/features/notes/quick-note-entry';
import { SpecialtyProfilePicker } from '@/features/onboarding/SpecialtyProfilePicker';
import { PRESCRIPTION_TOOL } from '@/features/prescription/prescription-tool';
import { LazyDefinitionReferencePanel } from '@/features/reference/LazyDefinitionReferencePanel';
import { ClinicalAnalysisEmptyCard } from '@/features/search/ClinicalAnalysisNote';
import { shouldAutoEnableRazbor } from '@/features/search/clinical-aspect-query';
import { sameDocumentList } from '@/features/search/document-list';
import { homeDocumentOrder } from '@/features/search/homeDocumentOrder';
import { prepareNavigationDocuments } from '@/features/search/navigation-documents';
import {
  APP_FEATURE_AGE_SCOPE,
  APP_TOOL_IDS,
  type QuickTool,
  quickToolsFromCatalog,
} from '@/features/search/quick-tools';
import { pickRandomDocument } from '@/features/search/random-document';
import {
  documentMatchesConditionGroup,
  ScopedMedicalCore,
  type SearchScope,
  searchResultDocumentKind,
} from '@/features/search/ScopedMedicalCore';
import { SearchCoreStatusNote } from '@/features/search/SearchCoreStatusNote';
import { SearchHomeHub } from '@/features/search/SearchHomeHub';
import { SearchIcd11Offer } from '@/features/search/SearchIcd11Offer';
import { SearchNoResults } from '@/features/search/SearchNoResults';
import { SearchQuickAccess } from '@/features/search/SearchQuickAccess';
import { SearchResultModuleDownload } from '@/features/search/SearchResultModuleDownload';
import { SearchSectionPicker } from '@/features/search/SearchSectionPicker';
import { SearchWorkspace } from '@/features/search/SearchWorkspace';
import {
  type SearchCoreStatus,
  searchCoreProgress,
  searchCoreStatusLabel,
} from '@/features/search/search-core-status';
import { isSearchHash } from '@/features/search/search-query-route';
import { scopeFallbackEnabled } from '@/features/search/search-scope-fallback';
import {
  SECTION_WAIT_NOTICE_ID,
  sectionGate,
  sectionWaitMark,
} from '@/features/search/search-section-gate';
import { searchSectionFromHash, searchSectionHash } from '@/features/search/search-section-route';
import {
  matchingCatalogToolsSliced,
  SEARCH_SECTIONS,
  SETTINGS_SEARCH_RESULT,
  type SearchCatalogResult,
  type SearchCatalogTool,
  searchCatalogSections,
  searchCatalogSectionsSliced,
  searchCatalogTools,
  toolsFollowResults,
  unifiedSearchSpecialty,
} from '@/features/search/searchCatalog';
import {
  NO_DOWNLOAD_BLOCKS,
  type SearchDownloadBlock,
  searchSectionDownloadBlocksSliced,
} from '@/features/search/searchSectionDownloads';
import { sectionShortcutRows, sectionsOverviewRows } from '@/features/search/sections-overview';
import { UnifiedSearchCatalog } from '@/features/search/UnifiedSearchCatalog';
import { useSearchSectionDownloads } from '@/features/search/useSearchSectionDownloads';
import { isE5ModelInstalled } from '@/features/semantic/e5-model-source';
import { subscribeE5Model } from '@/features/semantic/e5-model-store';
import { SemanticModelOffer } from '@/features/semantic/SemanticModelOffer';
import { IosInstallOffer } from '@/features/settings/IosInstallOffer';
import { FeatureTour } from '@/features/setup/FeatureTour';
import { SKIN_PHOTO_TOOL } from '@/features/skin/skin-tool';
import { VACCINATION_TOOL } from '@/features/vaccination/vaccination-tool';
import {
  getSpecialtyProfiles,
  setSpecialtyProfiles,
  subscribeAppPreferences,
} from '@/state/app-preferences';
import { openDocumentOverlay } from '@/state/document-navigation';
import { experimentalModulesEnabled } from '@/state/experimental-modules';
import { stripHistoryLayerFlag } from '@/state/history-entries';
import { motionRate } from '@/state/motion';
import { perfSpan } from '@/state/perf-log';
import {
  coreIsBaseOnly,
  coreServesInstalledSet,
  readInstalledDataVersion,
} from '@/state/search-data-version';
import {
  appendSearchHistory,
  replaySearch,
  SEARCH_EVERYWHERE_EVENT,
  type SearchEverywhereDetail,
  type SearchHistoryEntry,
} from '@/state/search-history';
import { rankDocumentsByProfile } from '@/state/specialty-profiles';

import '@/features/search/search-help-sheet.css';
import { RELEASE_VERSION } from '../../../../../release';

const isSearchSection = (value: string): value is SearchScope =>
  SEARCH_SECTIONS.some((section) => section.id === value);

interface SearchHomeProps {
  /** Absent while the core opens, downloads or waits for another tab; the page stays usable. */
  readonly navigationCore?: MedicalCore | undefined;
  readonly baseCore?: MedicalCore | undefined;
  /** Why search is not ready yet; undefined once it is. */
  readonly coreStatus?: SearchCoreStatus | undefined;
  readonly installedProgress?: InstalledMountProgress | undefined;
  readonly onRetryCore?: () => void;
  readonly onDownloadCore?: () => void;
  readonly onContentChanged: () => Promise<void>;
  readonly onOpenInstalledCatalog: () => Promise<void>;
  readonly active: boolean;
  readonly splitNavigation?: boolean;
  readonly onOpenKnowledgeBase: () => void;
  readonly onOpenSettings: () => void;
  readonly appUpdateReady?: boolean;
}

/** A row of the «?» panel. Accessors keep the row's state live while the panel is open. */
interface HelpPanelAction {
  readonly id: string;
  readonly label: string;
  readonly icon: AppGlyphName;
  readonly onSelect: () => void;
  /** A line under the label, shown while the row is enabled. */
  readonly description?: string;
  readonly hidden?: () => boolean;
  readonly disabled?: () => boolean;
}

export function SearchHome(props: SearchHomeProps): JSX.Element {
  const [catalogRequested, setCatalogRequested] = createSignal(false);
  /**
   * Why the medical core is not ready, or undefined once it is. A core that is absent without a
   * status (a moment between signals) counts as opening, so nothing opens onto an empty core.
   */
  const waitingCoreStatus = (): SearchCoreStatus | undefined =>
    props.coreStatus ??
    (props.baseCore === undefined ? { kind: 'opening', slow: false } : undefined);
  const sectionLocked = (next: SearchScope): boolean =>
    !sectionGate(next, waitingCoreStatus()).allowed;
  /** A section or scope that needs the core cannot be chosen yet: say so, stay where we are. */
  const allowSection = (next: SearchScope): boolean => {
    const gate = sectionGate(next, waitingCoreStatus());
    if (gate.allowed) return true;
    toast(gate.message, { id: SECTION_WAIT_NOTICE_ID });
    return false;
  };
  const [graphOpen, setGraphOpen] = createSignal(false);
  const [graphShowAll, setGraphShowAll] = createSignal(false);
  const [resultDocumentIds, setResultDocumentIds] = createSignal<readonly string[]>([]);
  const [referenceOpen, setReferenceOpen] = createSignal(false);
  const [scope, setScope] = createSignal<SearchScope>('all');
  const [catalogQuery, setCatalogQuery] = createSignal('');
  const [groups, setGroups] = createSignal<Partial<Record<SearchScope, string>>>({});
  const specialty = () => groups()[scope()];
  /** The empty home lists sections instead of the endless all-sources catalog. */
  const showSectionsOverview = () =>
    scope() === 'all' && !specialty() && catalogQuery().trim().length === 0;
  const [documents, setDocuments] = createSignal<readonly MedicalDocumentSummary[]>([]);
  const [documentsByScope, setDocumentsByScope] = createSignal<
    ReadonlyMap<SearchScope, readonly MedicalDocumentSummary[]>
  >(new Map());
  const [listedDocuments, setListedDocuments] = createSignal<readonly MedicalDocumentSummary[]>();
  const [catalogPending, setCatalogLoading] = createSignal(true);
  const [catalogError, setCatalogError] = createSignal<string>();
  const [catalogRetryTick, setCatalogRetryTick] = createSignal(0);
  const catalogLoading = () =>
    catalogPending() ||
    (listedDocuments() !== undefined &&
      !catalogError() &&
      scope() !== 'all' &&
      scope() !== 'diagnosis' &&
      scope() !== 'personal' &&
      !documentsByScope().has(scope()));
  const [toolRevision, setToolRevision] = createSignal(0);
  const toolRows = createMemo(() => {
    toolRevision();
    return searchCatalogTools();
  });
  const sectionSources = createMemo(() => ({
    documents: listedDocuments(),
    tools: toolRows(),
    modules: loadedModuleCatalog()?.modules,
  }));
  let displayedSources = sectionSources();
  const [sections, setSections] = createSignal(
    searchCatalogSections([], displayedSources.tools, SECTION_DOCUMENT_COUNTS),
  );
  // Clinical analysis is a way of reading any source, so it is a switch, not a source.
  const sourceSections = createMemo(() =>
    sections().filter((section) => section.id !== 'diagnosis'),
  );
  createEffect(() => {
    const sources = sectionSources();
    if (!props.active || sources === displayedSources) return;
    const pending = new AbortController();
    const scopedDocuments = new Map<SearchScope, readonly MedicalDocumentSummary[]>();
    onCleanup(() => pending.abort());
    const preferred = untrack(scope);
    if (sources.documents) {
      setDocuments(sources.documents);
      setCatalogLoading(false);
    }
    void searchCatalogSectionsSliced(
      sources.documents ?? [],
      sources.tools,
      SECTION_DOCUMENT_COUNTS,
      pending.signal,
      sources.modules ?? [],
      scopedDocuments,
      preferred,
      (ready) => {
        if (!sources.documents || pending.signal.aborted) return;
        const entries = scopedDocuments.get(ready);
        if (entries) setDocumentsByScope((previous) => new Map(previous).set(ready, entries));
      },
    )
      .then((next) => {
        if (!next || pending.signal.aborted) return;
        displayedSources = sources;
        batch(() => {
          setSections(next);
          if (sources.documents) {
            setDocuments(sources.documents);
            setDocumentsByScope(scopedDocuments);
            setCatalogLoading(false);
          }
        });
      })
      .catch((cause: unknown) => {
        if (pending.signal.aborted) return;
        setCatalogLoading(false);
        setCatalogError('Не удалось обновить каталог.');
        console.warn('Search section counts could not be prepared.', cause);
      });
  });
  const catalogQuickTools = createMemo(() => quickToolsFromCatalog(toolRows()));
  const downloads = useSearchSectionDownloads(
    () => props.active,
    () => props.onContentChanged(),
  );
  const documentsById = createMemo(
    () => new Map(documents().map((document) => [document.id, document])),
  );
  /** The first result is a drug card: a calculator that mentions the drug waits behind it. */
  const leadIsDrug = createMemo(() => {
    const first = resultDocumentIds()[0];
    const document = first === undefined ? undefined : documentsById().get(first);
    return document !== undefined && searchResultDocumentKind(document) === 'medication';
  });
  // Which sections still have something to download is worked out when the browser is idle: the
  // pass walks the whole catalog and must not ride in the task that first lists the documents.
  const downloadDocuments = createDeferred(documents, { timeoutMs: 2000 });
  const [downloadBlocks, setDownloadBlocks] =
    createSignal<ReadonlyMap<string, SearchDownloadBlock>>(NO_DOWNLOAD_BLOCKS);
  createEffect(() => {
    downloads.preferenceRevision();
    const pending = searchSectionDownloadBlocksSliced(
      downloadDocuments(),
      toolRows(),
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
  /** Document sections of the current scope whose published modules are not installed yet. */
  const missingSections = createMemo(() => {
    const scopes =
      scope() === 'all'
        ? SEARCH_SECTIONS.filter(
            (section) =>
              section.id !== 'all' &&
              section.id !== 'diagnosis' &&
              section.id !== 'assessments' &&
              section.id !== 'calculators',
          )
        : SEARCH_SECTIONS.filter((section) => section.id === scope());
    return scopes.flatMap((section) => {
      const modules = downloadBlocks().get(`${section.id}/${specialty() ?? ''}`)?.modules ?? [];
      const installed = downloads.installedIds(modules);
      const pending = modules.filter((module) => !installed.has(module.id));
      return pending.length ? [{ id: section.id, label: section.label, modules: pending }] : [];
    });
  });
  const browsingIcd11 = () => scope() === 'icd11' && !catalogQuery().trim();
  const icd11Module = createMemo(() =>
    browsingIcd11()
      ? downloads.catalog().modules.find((module) => module.id === ICD11_MODULE_ID)
      : undefined,
  );
  const icd11ExperimentalOff = () =>
    !experimentalModulesEnabled() && icd11Module()?.releaseState === 'preview';
  const icd11Modules = createMemo(() => {
    const module = icd11Module();
    return module && !icd11ExperimentalOff() ? [module] : [];
  });
  const icd11Installed = createMemo(() => {
    const module = icd11Module();
    return module && downloads.installedIds([module]).has(module.id) ? module : undefined;
  });
  const needsDownloadOffers = createMemo(
    () => browsingIcd11() || Boolean(props.baseCore && catalogQuery().trim()),
  );
  createEffect(() => {
    if (props.active && needsDownloadOffers()) untrack(downloads.refresh);
  });
  const catalogOnly = createMemo(() => {
    if (scope() === 'calculators' || scope() === 'assessments' || scope() === 'personal')
      return true;
    const group = sections()
      .find((section) => section.id === scope())
      ?.groups.find((entry) => entry.id === specialty());
    return (
      scope() === 'all' &&
      !catalogLoading() &&
      !catalogError() &&
      group !== undefined &&
      group.documentCount === 0 &&
      group.count > 0
    );
  });
  // Search lists every tool; each card's age badge says whom it is for (owner 2026-10-25: no
  // «Дети / Взрослые / Все» filter inside search).
  const [toolMatch, setToolMatch] = createSignal<{
    readonly rows: readonly SearchCatalogTool[];
    readonly scope: SearchScope;
    readonly group: string | undefined;
    readonly query: string;
    readonly matches: readonly SearchCatalogResult[];
  }>();
  const visibleTools = () => {
    const query = catalogQuery();
    const currentScope = scope();
    const group = specialty();
    const rows = toolRows();
    // Empty query needs no fuzzy scoring: filter synchronously so section switches never flash
    // an empty list before tools appear.
    if (!query.trim()) {
      if (currentScope === 'all') return [];
      return rows.filter(
        (entry) => entry.scope === currentScope && (!group || entry.group === group),
      );
    }
    const match = toolMatch();
    return match &&
      match.rows === rows &&
      match.scope === currentScope &&
      match.group === group &&
      match.query === query
      ? match.matches
      : [];
  };
  createEffect(() => {
    const rows = toolRows();
    const currentScope = scope();
    const group = specialty();
    const query = catalogQuery();
    const pending = new AbortController();
    if (!props.active || !query.trim()) return;
    // Keep fuzzy matching out of the typing event and cancel superseded queries.
    const timer = window.setTimeout(() => {
      void matchingCatalogToolsSliced(rows, currentScope, group, query, pending.signal).then(
        (next) => {
          if (!pending.signal.aborted)
            setToolMatch({ rows, scope: currentScope, group, query, matches: next });
        },
      );
    }, 120);
    onCleanup(() => {
      window.clearTimeout(timer);
      pending.abort();
    });
  });
  const visibleDocuments = createMemo(() => {
    const current = scope();
    const group = specialty();
    const candidates =
      current === 'all' || current === 'diagnosis'
        ? documents()
        : (documentsByScope().get(current) ?? []);
    if (!group) return candidates;
    return candidates.filter((entry) =>
      current === 'conditions' && group.startsWith('kind:')
        ? documentMatchesConditionGroup(entry, group)
        : current === 'medications'
          ? medicationDocumentGroups(entry).includes(group)
          : entry.specialties.some(
              (entryGroup) =>
                (current === 'all' ? unifiedSearchSpecialty(entryGroup) : entryGroup) === group,
            ),
    );
  });
  /** Tools wait behind the documents for a bare disease name (searchCatalog `toolsFollowResults`). */
  const toolsAfterResults = createMemo(
    () => scope() === 'all' && toolsFollowResults(catalogQuery(), visibleTools(), leadIsDrug()),
  );
  const [toolsSheetOpen, setToolsSheetOpen] = createSignal(false);
  const [profileSheetOpen, setProfileSheetOpen] = createSignal(false);
  const [specialtyProfiles, setSpecialtyProfilesState] = createSignal<readonly string[]>(
    getSpecialtyProfiles(),
  );
  const [e5Installed, setE5Installed] = createSignal<boolean | undefined>(undefined);
  const totalKnowledgeDocuments = createMemo(() => {
    const allSection = sourceSections().find((entry) => entry.id === 'all');
    if (allSection?.count !== undefined && allSection.count > 0) return allSection.count;
    return documents().length;
  });
  const CatalogView = (): JSX.Element => (
    <Show
      when={showSectionsOverview()}
      fallback={
        <div class="search-section-page">
          <Show when={scope() === 'diagnosis' && catalogQuery().trim().length === 0}>
            <ClinicalAnalysisEmptyCard />
          </Show>
          <Show when={browsingIcd11()}>
            <Show
              when={icd11Installed()}
              keyed
              fallback={
                <Show
                  when={downloads.ready()}
                  fallback={
                    downloads.error() ? (
                      <p class="unified-catalog__error" role="alert">
                        {downloads.error()}
                      </p>
                    ) : (
                      <SkeletonLines label="Открываем МКБ-11" lines={4} />
                    )
                  }
                >
                  <SearchIcd11Offer
                    modules={icd11Modules()}
                    experimentalOff={icd11ExperimentalOff()}
                    downloads={downloads}
                  />
                </Show>
              }
            >
              {(module) => <Icd11Catalog module={module} />}
            </Show>
          </Show>
          <Show
            when={scope() !== 'personal'}
            fallback={
              <Show when={!catalogQuery().trim()}>
                <div class="search-personal-shortcuts">
                  <fieldset class="home-quick-notes" aria-label="Быстрые заметки">
                    <button
                      class="home-quick-notes__action"
                      type="button"
                      aria-label="Новая заметка"
                      data-testid="personal-quick-note-create"
                      onClick={() => openNewQuickNote()}
                    >
                      <AppGlyph name="note-pencil" class="home-quick-notes__icon" />
                    </button>
                    <button
                      class="home-quick-notes__action"
                      type="button"
                      aria-label="Надиктовать заметку"
                      data-testid="personal-quick-note-dictate"
                      classList={{
                        'home-quick-notes__action--recording': Boolean(
                          conversationSession.recorder(),
                        ),
                      }}
                      onClick={() => void conversationSession.prepare()}
                    >
                      <AppGlyph name="microphone" class="home-quick-notes__icon" />
                    </button>
                    <a
                      class="home-quick-notes__action home-quick-notes__action--library"
                      href={notesMyNotesPath()}
                    >
                      <AppGlyph name="notes" class="home-quick-notes__icon" />
                      Мои заметки
                    </a>
                  </fieldset>
                  <div class="home-quick-notes">
                    <a class="home-quick-notes__action" href={USER_LIBRARY_CATALOG_HASH}>
                      <AppGlyph name="folder-open" class="home-quick-notes__icon" /> Мои файлы
                    </a>
                  </div>
                </div>
              </Show>
            }
          >
            <UnifiedSearchCatalog
              core={props.baseCore}
              coreStatus={waitingCoreStatus()}
              installedProgress={props.installedProgress}
              onRetryCore={props.onRetryCore}
              onDownloadCore={props.onDownloadCore}
              scope={scope()}
              query={catalogQuery()}
              catalogOnly={catalogOnly()}
              hideDocuments={scope() === 'diagnosis' || scope() === 'icd11'}
              documents={catalogDocuments()}
              tools={visibleTools()}
              onOpenTool={() => {
                if (catalogQuery().trim())
                  appendSearchHistory(catalogQuery(), scope(), visibleTools().length, specialty());
              }}
              loading={catalogLoading()}
              error={catalogError()}
              onRetry={retryCatalog}
              specialtyProfiles={specialtyProfiles()}
              onEditSpecialty={() => setProfileSheetOpen(true)}
            />
          </Show>
        </div>
      }
    >
      <fieldset class="home-quick-notes" aria-label="Быстрые заметки">
        <button
          class="home-quick-notes__action"
          type="button"
          aria-label="Новая заметка"
          data-testid="quick-note-create"
          onClick={() => openNewQuickNote()}
        >
          <AppGlyph name="note-pencil" class="home-quick-notes__icon" />
          <span>Новая заметка</span>
        </button>
        <a class="home-quick-notes__action" href={notesMyNotesPath()}>
          <AppGlyph name="notes" class="home-quick-notes__icon" />
          <span>Ваши заметки</span>
        </a>
      </fieldset>
      <SearchHomeHub
        core={props.baseCore}
        totalDocuments={totalKnowledgeDocuments()}
        tools={toolRows()}
        sectionRows={sectionsOverviewRows(sourceSections())}
        sectionShortcuts={sectionShortcutRows(downloads.catalog().modules)}
        sectionLocked={sectionLocked}
        sectionWaitMark={sectionWaitMark(waitingCoreStatus())}
        specialtyProfiles={specialtyProfiles()}
        onSelectSection={(next) => openSection(next)}
        onOpenImaging={() => setImagingOpen(true)}
        onStartConversation={() => conversationSession.prepare()}
      />
    </Show>
  );
  /** Default graph: the current results and their neighbours, not the whole scope. */
  const graphSelection = createMemo(() => {
    if (!graphOpen()) return { documents: [], total: 0, focused: false };
    const visible = visibleDocuments();
    return graphShowAll()
      ? { documents: visible, total: visible.length, focused: false }
      : selectGraphNeighborhood(visible, { focusIds: new Set(resultDocumentIds()) });
  });
  const catalogDocuments = createMemo(() => {
    if (
      scope() === 'diagnosis' ||
      scope() === 'icd11' ||
      catalogQuery().trim() ||
      showSectionsOverview() ||
      catalogOnly()
    )
      return [];
    if (scope() === 'all') {
      return rankDocumentsByProfile(homeDocumentOrder(visibleDocuments()), specialtyProfiles());
    }
    return rankDocumentsByProfile(visibleDocuments(), specialtyProfiles());
  });
  const [imagingOpen, setImagingOpen] = createSignal(false);
  /** Everything in «Все инструменты»: the app's real features by section, nothing else. */
  const builtInTools = createMemo((): readonly QuickTool[] => [
    {
      id: SETTINGS_SEARCH_RESULT.id,
      title: SETTINGS_SEARCH_RESULT.title,
      kindLabel: SETTINGS_SEARCH_RESULT.description,
      icon: SETTINGS_SEARCH_RESULT.icon,
      ageScope: SETTINGS_SEARCH_RESULT.ageScope,
      href: SETTINGS_SEARCH_RESULT.href,
    },
    {
      id: APP_TOOL_IDS.conversation,
      title: 'Запись беседы',
      kindLabel: 'Запись и расшифровка',
      icon: 'microphone',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'reception',
      run: () => conversationSession.prepare(),
    },
    {
      id: APP_TOOL_IDS.ecgPhoto,
      title: 'ЭКГ по фото',
      kindLabel: 'Интервалы и QTc по снимку ленты',
      icon: 'heartbeat',
      ageScope: ECG_PHOTO_AGE_SCOPE,
      group: 'reception',
      href: `#/calculators/${ECG_PHOTO_CALIPER_ID}`,
    },
    // «Кожа по фото» is an experimental module.
    ...(experimentalModulesEnabled()
      ? [
          {
            id: SKIN_PHOTO_TOOL.id,
            title: SKIN_PHOTO_TOOL.title,
            kindLabel: SKIN_PHOTO_TOOL.kindLabel,
            icon: SKIN_PHOTO_TOOL.icon,
            ageScope: SKIN_PHOTO_TOOL.ageScope,
            group: 'reception' as const,
            href: SKIN_PHOTO_TOOL.href,
          },
        ]
      : []),
    {
      id: APP_TOOL_IDS.forms,
      title: 'Формы',
      kindLabel: 'Официальные формы',
      icon: 'file-text',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'reception',
      href: '#/notes/forms',
    },
    {
      id: VACCINATION_TOOL.id,
      title: VACCINATION_TOOL.title,
      kindLabel: VACCINATION_TOOL.kindLabel,
      icon: VACCINATION_TOOL.icon,
      ageScope: VACCINATION_TOOL.ageScope,
      group: 'reference',
      href: VACCINATION_TOOL.href,
    },
    {
      id: DRUG_INTERACTION_TOOL.id,
      title: DRUG_INTERACTION_TOOL.title,
      kindLabel: DRUG_INTERACTION_TOOL.kindLabel,
      icon: DRUG_INTERACTION_TOOL.icon,
      ageScope: DRUG_INTERACTION_TOOL.ageScope,
      group: 'reference',
      href: DRUG_INTERACTION_TOOL.href,
    },
    {
      id: APP_TOOL_IDS.atcTree,
      title: 'Препараты по группам АТХ',
      kindLabel: 'Дерево АТХ: группа → вещество → препарат',
      icon: 'list-bullets',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'reference',
      href: MEDICATION_ATC_HASH,
    },
    {
      id: APP_TOOL_IDS.medicationFlashcards,
      title: 'Карточки препаратов',
      kindLabel: 'Карточки для повторения и заучивания',
      icon: 'brain',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'reference',
      href: MEDICATION_FLASHCARDS_HASH,
    },
    { ...SPECTRUM_TOOL, group: 'reference' },
    {
      id: DRUG_COMPARISON_TOOL.id,
      title: DRUG_COMPARISON_TOOL.title,
      kindLabel: DRUG_COMPARISON_TOOL.kindLabel,
      icon: DRUG_COMPARISON_TOOL.icon,
      ageScope: DRUG_COMPARISON_TOOL.ageScope,
      group: 'reference',
      href: DRUG_COMPARISON_TOOL.href,
    },
    {
      id: PRESCRIPTION_TOOL.id,
      title: PRESCRIPTION_TOOL.title,
      kindLabel: PRESCRIPTION_TOOL.kindLabel,
      icon: PRESCRIPTION_TOOL.icon,
      ageScope: PRESCRIPTION_TOOL.ageScope,
      group: 'reference',
      href: PRESCRIPTION_TOOL.href,
    },
    {
      id: APP_TOOL_IDS.notes,
      title: 'Заметки',
      kindLabel: 'Заметки, PDF и исследования',
      icon: 'notes',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'files',
      href: '#/notes',
    },
    {
      id: APP_TOOL_IDS.imaging,
      title: 'Просмотр снимков',
      kindLabel: 'DICOM и NIfTI',
      icon: 'image',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'files',
      run: () => setImagingOpen(true),
      dropFiles: (files) =>
        void importAndOpenImagingFiles(files).then((problem) => {
          if (problem) toast.error(problem);
        }),
    },
    {
      id: APP_TOOL_IDS.calculators,
      title: 'Калькуляторы',
      kindLabel: 'Все расчёты',
      icon: 'calculator',
      ageScope: APP_FEATURE_AGE_SCOPE,
      group: 'calculations',
      href: '#/calculators',
    },
    // No `group`: not listed in «Все инструменты», but pinnable from Home Hub modals or older versions.
    {
      id: APP_TOOL_IDS.patients,
      title: 'Карточки пациентов',
      kindLabel: 'Пациенты и формы',
      icon: 'users',
      ageScope: APP_FEATURE_AGE_SCOPE,
      href: notesPatientsPath(),
    },
    {
      id: APP_TOOL_IDS.diaries,
      title: 'Signum',
      kindLabel: 'Пациенты и формы',
      icon: 'heartbeat',
      iconUrl: `${import.meta.env.BASE_URL}diaries/icon-192.png`,
      ageScope: APP_FEATURE_AGE_SCOPE,
      href: diariesPath(),
    },
    {
      id: APP_TOOL_IDS.templates,
      title: 'Свои опросники и шаблоны',
      kindLabel: 'Пациенты и формы',
      icon: 'notepad',
      ageScope: APP_FEATURE_AGE_SCOPE,
      href: notesTemplatesPath(),
    },
    {
      id: APP_TOOL_IDS.worksheets,
      title: 'Заполненные анкеты',
      kindLabel: 'Пациенты и формы',
      icon: 'notepad',
      ageScope: APP_FEATURE_AGE_SCOPE,
      href: notesWorksheetsPath(),
    },
    {
      id: APP_TOOL_IDS.medicationSearch,
      title: 'Поиск по препаратам',
      kindLabel: 'Препараты',
      icon: 'search',
      ageScope: APP_FEATURE_AGE_SCOPE,
      run: () => openSection('medications'),
    },
    {
      id: APP_TOOL_IDS.legal,
      title: 'Приказы Минздрава',
      kindLabel: 'Календари и нормы',
      icon: 'books',
      ageScope: APP_FEATURE_AGE_SCOPE,
      run: () => openSection('legal'),
    },
    {
      id: APP_TOOL_IDS.assessments,
      title: 'Опросники',
      kindLabel: 'Шкалы и анкеты',
      icon: 'list-checks',
      ageScope: APP_FEATURE_AGE_SCOPE,
      href: '#/assessments',
    },
    // The draft dictionary is an experimental module.
    ...(experimentalModulesEnabled()
      ? [
          {
            id: APP_TOOL_IDS.reference,
            title: 'Словарь терминов',
            kindLabel: 'Черновой справочник',
            icon: 'book-open' as const,
            ageScope: APP_FEATURE_AGE_SCOPE,
            group: 'reference' as const,
            run: () => setReferenceOpen(true),
            ...(props.baseCore ? {} : { unavailableReason: 'Откроется, когда база будет готова' }),
          },
        ]
      : []),
  ]);
  /** Every tool that can be starred: app tools first, then the whole catalog. */
  const quickTools = createMemo(() => {
    const builtIn = builtInTools();
    const builtInIds = new Set(builtIn.map((tool) => tool.id));
    return [...builtIn, ...catalogQuickTools().filter((tool) => !builtInIds.has(tool.id))];
  });
  const [helpMenuOpen, setHelpMenuOpen] = createSignal(false);
  const needsCatalog = createMemo(
    () =>
      props.active &&
      (catalogRequested() ||
        helpMenuOpen() ||
        (!showSectionsOverview() &&
          scope() !== 'diagnosis' &&
          scope() !== 'icd11' &&
          !catalogOnly() &&
          !catalogQuery().trim())),
  );
  let listedVersion: string | undefined;
  let listedCore: MedicalCore | undefined;
  const retryCatalog = (): void => {
    listedCore = undefined;
    listedVersion = undefined;
    setCatalogError(undefined);
    setCatalogLoading(true);
    setCatalogRetryTick((tick) => tick + 1);
  };
  createEffect(() => {
    catalogRetryTick();
    const core = props.navigationCore ?? props.baseCore;
    if (!needsCatalog() || !core) return;
    untrack(downloads.refresh);
    if (coreIsBaseOnly()) {
      let current = true;
      void props.onOpenInstalledCatalog().catch((cause: unknown) => {
        console.warn('Unable to open the installed catalog.', cause);
        if (!current) return;
        // Discovery pointers from `baseCore` stay browsable even if optional installed packs fail
        // to attach; keep loading/displaying `baseCore` and notify calmly instead of blanking the list.
        toast('Не удалось подключить часть локальных модулей — показан основной каталог.', {
          id: 'installed-catalog-attach-fallback',
        });
      });
      onCleanup(() => {
        current = false;
      });
      // Discovery pointers can already populate the section while installed packs attach.
    }
    const version = coreServesInstalledSet() ? readInstalledDataVersion() : undefined;
    if (listedCore === core || (version !== undefined && version === listedVersion)) {
      if ((untrack(listedDocuments)?.length ?? 0) > 0) setCatalogError(undefined);
      return;
    }
    if (untrack(listedDocuments) === undefined) setCatalogLoading(true);
    const pending = new AbortController();
    const end = perfSpan('navigation.catalog');
    void (core.listNavigationDocuments?.('lookup') ?? core.listDocuments())
      .then(async (result) => {
        if (pending.signal.aborted) return;
        if (result.ok) {
          const next = await prepareNavigationDocuments(result.value, pending.signal);
          if (!next || pending.signal.aborted) return;
          listedCore = core;
          listedVersion = version;
          const previous = untrack(listedDocuments);
          if (!previous || !sameDocumentList(previous, next)) setListedDocuments(next);
          setCatalogError(undefined);
          end({ count: next.length });
        } else {
          setCatalogLoading(false);
          setCatalogError(result.error.message);
        }
      })
      .catch((cause: unknown) => {
        if (pending.signal.aborted) return;
        setCatalogLoading(false);
        setCatalogError('Не удалось обновить каталог.');
        console.warn('Search catalog could not be prepared.', cause);
      })
      .finally(() => end());
    onCleanup(() => pending.abort());
  });
  const navigationDocumentsForCore = () => {
    const docs = listedDocuments();
    const core = props.navigationCore ?? props.baseCore;
    if (!docs || !core) return undefined;
    if (
      listedCore === core ||
      (listedVersion !== undefined &&
        coreServesInstalledSet() &&
        readInstalledDataVersion() === listedVersion)
    )
      return docs;
    return undefined;
  };
  const filters = createMemo(() => {
    const selected = specialty();
    return selected &&
      !selected.startsWith('kind:') &&
      scope() !== 'diagnosis' &&
      scope() !== 'medications'
      ? {
          specialties:
            scope() === 'all' && selected === 'gynecology'
              ? ['gynecology', 'obstetrics']
              : [selected],
        }
      : {};
  });
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [tourOpen, setTourOpen] = createSignal(false);
  /** The «?» panel, first part: settings and where to learn the app and the search. */
  const helpActions = (): readonly HelpPanelAction[] => [
    {
      id: 'settings',
      label: 'Настройки',
      description: props.appUpdateReady
        ? 'Доступно обновление приложения'
        : 'Загрузки, внешний вид и уведомления',
      icon: 'system',
      onSelect: props.onOpenSettings,
    },
    {
      id: 'feature-tour',
      label: 'Что умеет MiniMed',
      icon: 'question',
      onSelect: () => setTourOpen(true),
    },
    {
      id: 'search-help',
      label: 'Как работает поиск',
      icon: 'search',
      onSelect: () => setHelpOpen(true),
    },
  ];
  /**
   * The «?» panel, second part: rare actions on the current section. They live here, not in the
   * top row, which has to keep room for the history button and the update notice on a phone.
   */
  const pageActions: readonly HelpPanelAction[] = [
    {
      id: 'random-record',
      label: 'Случайная запись',
      description: 'Из текущего раздела',
      icon: 'dice',
      disabled: () => !props.baseCore || catalogLoading() || visibleDocuments().length === 0,
      onSelect: () => {
        const document = pickRandomDocument(visibleDocuments());
        if (document) openDocumentOverlay(document.id);
      },
    },
    {
      id: 'knowledge-graph',
      label: 'Карта связей',
      description: 'Связи между документами раздела',
      icon: 'graph',
      hidden: () => catalogOnly() || scope() === 'diagnosis' || !experimentalModulesEnabled(),
      disabled: () => catalogLoading() || visibleDocuments().length === 0,
      onSelect: () => {
        setGraphShowAll(false);
        setGraphOpen(true);
      },
    },
  ];
  const renderHelpAction = (action: HelpPanelAction): JSX.Element => (
    <Show when={!action.hidden?.()}>
      <button
        type="button"
        class="search-help-sheet__item"
        disabled={action.disabled?.() ?? false}
        onClick={() => {
          setHelpMenuOpen(false);
          action.onSelect();
        }}
      >
        <AppGlyph name={action.icon} class="search-help-sheet__icon" />
        <span class="search-help-sheet__copy">
          <span class="search-help-sheet__label">{action.label}</span>
          <Show when={action.description}>
            {(description) => (
              <span class="search-help-sheet__hint">
                {action.disabled?.() ? 'Откроется, когда база будет готова' : description()}
              </span>
            )}
          </Show>
        </span>
      </button>
    </Show>
  );
  /** The source the clinical-analysis switch returns to when it is turned off. */
  const [sourceScope, setSourceScope] = createSignal<SearchScope>('all');
  const [autoRazborActive, setAutoRazborActive] = createSignal(false);
  let manualRazborDismissedQuery = '';
  const clinicalAnalysis = () => scope() === 'diagnosis';
  /**
   * The chosen section (or its subsection) names the empty field's pill once it scrolled away, so
   * the reader still sees where the search looks (owner 2026-11-06); «Все источники» says «Поиск».
   */
  const chosenSectionLabel = (): string | undefined => {
    if (scope() === 'all' && !specialty()) return undefined;
    const section = sections().find((entry) => entry.id === scope());
    const group = section?.groups.find((entry) => entry.id === specialty());
    return (
      group?.label ?? section?.label ?? SEARCH_SECTIONS.find((entry) => entry.id === scope())?.label
    );
  };
  const setClinicalAnalysis = (on: boolean): void => {
    if (on === clinicalAnalysis()) return;
    if (on && !allowSection('diagnosis')) return;
    if (on) {
      manualRazborDismissedQuery = '';
      setAutoRazborActive(false);
    } else {
      manualRazborDismissedQuery = catalogQuery().trim();
      setAutoRazborActive(false);
    }
    batch(() => {
      if (on) setSourceScope(scope());
      setScope(on ? 'diagnosis' : sourceScope());
    });
  };
  createEffect(() => {
    const trimmed = catalogQuery().trim();
    const currentScope = scope();
    if (trimmed !== manualRazborDismissedQuery) manualRazborDismissedQuery = '';
    if (currentScope === 'diagnosis') {
      // A manual choice persists. Only unwind a switch made for a complex question.
      if (autoRazborActive() && !shouldAutoEnableRazbor(trimmed)) {
        batch(() => {
          setAutoRazborActive(false);
          setScope(sourceScope());
        });
      }
      return;
    }
    if (!trimmed || trimmed === manualRazborDismissedQuery) return;
    if (
      (currentScope === 'all' || currentScope === 'guidelines') &&
      !specialty() &&
      props.baseCore &&
      shouldAutoEnableRazbor(trimmed) &&
      allowSection('diagnosis')
    ) {
      batch(() => {
        setSourceScope(currentScope);
        setAutoRazborActive(true);
        setScope('diagnosis');
      });
    }
  });
  /** A section (or one of its groups) is open: the back arrow resets the section filter. */
  const sectionOpen = () => scope() !== 'diagnosis' && (scope() !== 'all' || Boolean(specialty()));
  /**
   * An open section is a page of its own: `#/search/section/<id>` holds a history entry, so the back
   * arrow, the system back and Android back all return to the section list, which stays mounted
   * (hidden pages are not rebuilt) and gets its scroll position back.
   */
  const openSectionId = (): SearchScope | undefined =>
    scope() !== 'diagnosis' && (scope() !== 'all' || Boolean(specialty())) ? scope() : undefined;
  let listScroll = 0;
  /** The current history entry is one this page pushed for a section (not one a tool return made). */
  const ownsSectionEntry = (): boolean =>
    (window.history.state as { readonly searchSection?: unknown } | null)?.searchSection === true;
  /** The list is laid out over a few frames after it returns, so retry until the page is tall enough. */
  const restoreScroll = (top: number): void => {
    let frames = 30;
    let cancelled = false;
    const cancel = (): void => {
      cancelled = true;
    };
    window.addEventListener('wheel', cancel, { once: true, passive: true });
    window.addEventListener('touchstart', cancel, { once: true, passive: true });
    const step = (): void => {
      if (cancelled || !props.active || document.hidden || frames-- <= 0) return;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (top <= maxScroll + 1 || frames <= 1) {
        window.scrollTo({ top, behavior: motionRate() === 0 ? 'auto' : 'smooth' });
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const resetToSections = (): void => {
    batch(() => {
      setGroups({});
      setSourceScope('all');
      setScope('all');
    });
  };
  const backToSections = (): void => {
    if (ownsSectionEntry() && searchSectionFromHash(window.location.hash, isSearchSection)) {
      // The hashchange listener below resets the section; the effect restores the list's scroll.
      window.history.back();
      return;
    }
    resetToSections();
  };
  const openSection = (next: SearchScope, group?: string): void => {
    if (!allowSection(next)) return;
    if (openSectionId() === undefined) listScroll = window.scrollY;
    batch(() => {
      setGroups({ ...groups(), [next]: group });
      setSourceScope(next);
      setScope(next);
    });
  };
  // Keep the address and the scroll in step with the open section: opening pushes an entry and
  // starts the page at the top, switching section replaces it, closing leaves it and puts the
  // section list back where the user left it.
  createEffect(
    on(openSectionId, (id, previous) => {
      // The effect also runs when a signal the section reads changes without the section changing
      // (the groups being rewritten on the way to a section): that must not touch the address, or a
      // forward step onto a section entry bounces straight back off it.
      if (id === previous) return;
      if (!props.active) return;
      const current = searchSectionFromHash(window.location.hash, isSearchSection);
      if (id === undefined || id === 'all') {
        if (current) {
          if (ownsSectionEntry()) window.history.back();
          else
            window.history.replaceState(
              stripHistoryLayerFlag(window.history.state),
              '',
              '#/search',
            );
        }
        if (previous !== undefined && id === undefined) {
          restoreScroll(listScroll);
        }
        return;
      }
      if (previous === undefined) {
        requestAnimationFrame(() => {
          if (props.active && openSectionId() === id)
            window.scrollTo({ top: 0, behavior: motionRate() === 0 ? 'auto' : 'smooth' });
        });
      }
      if (current === id) return;
      if (current) {
        const clean = stripHistoryLayerFlag(window.history.state);
        const nextState =
          clean && typeof clean === 'object'
            ? { ...clean, searchSection: true }
            : { searchSection: true };
        window.history.replaceState(nextState, '', searchSectionHash(id));
      } else {
        window.history.pushState({ searchSection: true }, '', searchSectionHash(id));
      }
    }),
  );
  const [hasSearchScroll, setHasSearchScroll] = createSignal(false);
  const [fieldForm, setFieldForm] = createSignal<HTMLFormElement>();
  /** The field has started sliding under the sticky row: the bar covers the row's side buttons. */
  const [fieldUnder, setFieldUnder] = createSignal(false);
  /**
   * The field's typing line has scrolled up behind the sticky row: the bar fills the row's middle
   * too and the row offers a way back to the field.
   */
  const [fieldAway, setFieldAway] = createSignal(false);
  let searchModeTools: HTMLElement | undefined;
  let searchScrollFrame: number | undefined;
  useStickySurface(() => searchModeTools);

  /** Scroll offsets of the bar's two stages (measured with the row, on resize). */
  let fieldUnderAt = Number.POSITIVE_INFINITY;
  let fieldAwayAt = Number.POSITIVE_INFINITY;
  const applySearchScroll = (): void => {
    const scrolled = window.scrollY;
    setHasSearchScroll(scrolled > 1);
    setFieldUnder(scrolled > fieldUnderAt);
    setFieldAway(scrolled > fieldAwayAt);
  };
  const updateSearchScroll = (): void => {
    if (!props.active || document.hidden || searchScrollFrame !== undefined) return;
    if (document.documentElement.classList.contains('using-root-view-transition')) {
      applySearchScroll();
      return;
    }
    searchScrollFrame = requestAnimationFrame(() => {
      searchScrollFrame = undefined;
      if (!props.active || document.hidden) return;
      applySearchScroll();
    });
  };

  createEffect(() => {
    const form = fieldForm();
    if (!props.active || !form) return;
    let frame: number | undefined;
    const measureRow = (): void => {
      frame = undefined;
      const row = searchModeTools;
      const slot = row?.querySelector<HTMLElement>('.search-home__slot');
      const mark = row?.querySelector<HTMLElement>('.search-home__mark');
      if (!props.active || document.hidden || !row || !slot || !mark) return;
      const rowBox = row.getBoundingClientRect();
      if (rowBox.height === 0) return;
      const slotBox = slot.getBoundingClientRect();
      const stuckTop = Number.parseFloat(getComputedStyle(row).top) || 0;
      const scroll = window.scrollY;
      const fieldTop = form.getBoundingClientRect().top + scroll;
      const markBottom = stuckTop + (mark.getBoundingClientRect().bottom - rowBox.top);
      const input = form.querySelector('[data-testid="search-input"]') ?? form;
      const inputBottom = input.getBoundingClientRect().bottom + scroll;
      const rem = remToPx(1);
      const reachRow = Math.max(0, fieldTop - (stuckTop + rowBox.height));
      const snap = (value: number) => Math.round(value * devicePixelRatio) / devicePixelRatio;
      // All geometry reads above; CSS writes below.
      setLength(row, '--search-bar-middle-left', snap(slotBox.left - rowBox.left));
      setLength(row, '--search-bar-middle-right', snap(rowBox.right - slotBox.right));
      setLength(row, '--search-mark-fade-end', Math.max(rem * 1.5, fieldTop - markBottom));
      setLength(row, '--search-bar-sides-start', Math.max(0, reachRow - rem * 2));
      setLength(row, '--search-bar-sides-end', reachRow + rem * 1.5);
      fieldUnderAt = reachRow;
      fieldAwayAt = Math.max(0, inputBottom - (stuckTop + rowBox.height) + rem * 2);
      applySearchScroll();
    };
    const scheduleMeasure = (): void => {
      if (!props.active || document.hidden || frame !== undefined) return;
      frame = requestAnimationFrame(measureRow);
    };
    const rowObserver = new ResizeObserver(scheduleMeasure);
    if (searchModeTools) rowObserver.observe(searchModeTools);
    rowObserver.observe(form);
    const stopInsets = watchInsets(scheduleMeasure);
    document.addEventListener('visibilitychange', scheduleMeasure);
    scheduleMeasure();
    onCleanup(() => {
      rowObserver.disconnect();
      stopInsets();
      document.removeEventListener('visibilitychange', scheduleMeasure);
      if (frame !== undefined) cancelAnimationFrame(frame);
    });
  });

  onMount(() => {
    const refreshTools = () => setToolRevision((revision) => revision + 1);
    const unsubscribePrefs = subscribeAppPreferences((preferences) => {
      setSpecialtyProfilesState(preferences.specialtyProfiles);
    });
    window.addEventListener(ASSESSMENT_PACKS_EVENT, refreshTools);
    window.addEventListener(CALCULATOR_PACKS_EVENT, refreshTools);
    onCleanup(() => {
      unsubscribePrefs();
      window.removeEventListener(ASSESSMENT_PACKS_EVENT, refreshTools);
      window.removeEventListener(CALCULATOR_PACKS_EVENT, refreshTools);
    });
    updateSearchScroll();
    window.addEventListener('scroll', updateSearchScroll, { passive: true });
    onCleanup(() => window.removeEventListener('scroll', updateSearchScroll));
    // Escape does what the back arrow does, unless something above the page owns the key.
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || !props.active || !sectionOpen())
        return;
      if (document.querySelector('[aria-modal="true"], .search-history-drawer-backdrop')) return;
      event.preventDefault();
      backToSections();
    };
    window.addEventListener('keydown', handleEscape);
    onCleanup(() => window.removeEventListener('keydown', handleEscape));
    const handleHashChange = (): void => {
      const hash = window.location.hash;
      // Other tabs own their routes; only react to the search page's own addresses.
      if (hash !== '' && !isSearchHash(hash)) return;
      const section = searchSectionFromHash(hash, isSearchSection);
      if (section) {
        if (openSectionId() !== section) {
          if (openSectionId() === undefined) listScroll = window.scrollY;
          setGroups({ ...groups(), [section]: undefined });
          setSourceScope(section);
          setScope(section);
        }
        return;
      }
      // A group of «Все источники» has no address of its own: leaving a section address keeps it.
      const open = openSectionId();
      if (open !== undefined && open !== 'all') resetToSections();
    };
    window.addEventListener('hashchange', handleHashChange);
    onCleanup(() => window.removeEventListener('hashchange', handleHashChange));
    // A page loaded or restored on a section address opens that section.
    handleHashChange();
  });

  onCleanup(() => {
    if (searchScrollFrame !== undefined) cancelAnimationFrame(searchScrollFrame);
  });

  const returnToField = (): void => {
    const form = fieldForm();
    if (!form) return;
    form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    form.querySelector('textarea')?.focus({ preventScroll: true });
  };

  const scopedCore = createMemo(() => {
    const core = props.baseCore;
    if (!core) return undefined;
    return new ScopedMedicalCore(
      core,
      scope(),
      (scope() === 'conditions' && specialty()?.startsWith('kind:')) ||
        (scope() === 'medications' && specialty())
        ? new Set(visibleDocuments().map((document) => document.id))
        : undefined,
    );
  });
  /** Item 23: an empty search of the open section is repeated over all sources. */
  const scopeFallback = () => {
    const base = props.baseCore;
    if (
      !base ||
      !scopeFallbackEnabled({
        scope: scope(),
        grouped: Boolean(specialty()),
        catalogOnly: catalogOnly(),
      })
    )
      return undefined;
    const section = sections().find((entry) => entry.id === scope());
    const group = section?.groups.find((entry) => entry.id === specialty());
    const labelOf = (id: SearchScope): string =>
      sections().find((entry) => entry.id === id)?.label ??
      SEARCH_SECTIONS.find((entry) => entry.id === id)?.label ??
      id;
    return {
      core: new ScopedMedicalCore(base, 'all'),
      missedLabel: group?.label ?? section?.label ?? labelOf(scope()),
      labelOf,
      onOpenSection: (next: SearchScope) => openSection(next),
    };
  };
  const replayHistory = (entry: SearchHistoryEntry): void => {
    const next = SEARCH_SECTIONS.some((section) => section.id === entry.scope)
      ? entry.scope
      : 'all';
    batch(() => {
      setCatalogQuery(entry.query);
      setAutoRazborActive(next === 'diagnosis' && shouldAutoEnableRazbor(entry.query));
      if (next !== 'diagnosis') {
        setSourceScope(next);
        manualRazborDismissedQuery = entry.query.trim();
      } else {
        manualRazborDismissedQuery = '';
      }
      setGroups({ ...groups(), [next]: entry.specialty });
      setScope(next);
    });
    replaySearch({ ...entry, scope: next });
  };
  // A reader's «Искать везде» (selection dictionary) searches its text across every source.
  onMount(() => {
    const searchEverywhere = (event: Event): void => {
      const query = (event as CustomEvent<SearchEverywhereDetail>).detail?.query.trim();
      if (!query) return;
      replayHistory({
        id: `reader-${Date.now()}`,
        query,
        scope: 'all',
        createdAt: new Date().toISOString(),
        resultCount: 0,
        modeUsed: 'lexical',
      });
    };
    window.addEventListener(SEARCH_EVERYWHERE_EVENT, searchEverywhere);
    onCleanup(() => window.removeEventListener(SEARCH_EVERYWHERE_EVENT, searchEverywhere));
  });

  createEffect(() => {
    if (!clinicalAnalysis()) return;
    let active = true;
    const probe = (): void => {
      void isE5ModelInstalled().then((installed) => {
        if (active) setE5Installed(installed);
      });
    };
    probe();
    const unsubscribe = subscribeE5Model(probe);
    onCleanup(() => {
      active = false;
      unsubscribe();
    });
  });

  const coreNeedsDownload = (): boolean =>
    scope() !== 'personal' && props.coreStatus?.kind === 'download-required';
  const pendingSearchStatus = ():
    | { readonly label: string; readonly counter?: string | undefined }
    | undefined => {
    const progress = props.installedProgress;
    if (progress && progress.processed < progress.total) {
      return {
        label: 'Подключаем модули',
        counter: `${progress.processed} / ${progress.total}`,
      };
    }
    const status = waitingCoreStatus();
    if (
      !status ||
      status.kind === 'error' ||
      status.kind === 'other-tab' ||
      status.kind === 'download-required' ||
      status.kind === 'waiting'
    )
      return undefined;
    return { label: searchCoreStatusLabel(status) };
  };
  const pendingSearchProgress = (): number | null => {
    const progress = props.installedProgress;
    if (progress && progress.processed < progress.total)
      return Math.min(1, progress.processed / progress.total);
    const status = waitingCoreStatus();
    return status ? searchCoreProgress(status) : null;
  };

  // The catalog has one Solid owner even when it moves below the results.
  const catalog = <CatalogView />;
  let searchPage: HTMLElement | undefined;
  onMount(() => {
    if (searchPage) onCleanup(observeSearchPageEntrance(searchPage, () => props.active));
  });

  return (
    <section
      ref={searchPage}
      class="search-home page-grain"
      aria-label="Поиск MiniMed"
      data-page-enter-managed="true"
    >
      <PageHeroBand hero={PAGE_HEROES.search} class="page-hero--search" />
      <div
        class="search-home__backdrop-blur masked-backdrop-blur"
        classList={{ 'search-home__backdrop-blur--visible': hasSearchScroll() }}
        aria-hidden="true"
      />
      <div
        class="search-mode-tools route-sticky-chrome--transparent"
        data-no-page-enter="true"
        classList={{ 'search-mode-tools--filled': fieldAway() }}
        ref={(element) => {
          searchModeTools = element;
        }}
      >
        {/* The band's bar behind the row in two stages: the side buttons once the field slides
            under them, the middle with the pill. */}
        <span
          class="search-mode-tools__bar"
          classList={{
            'search-mode-tools__bar--sides': fieldUnder(),
            'search-mode-tools__bar--on': fieldAway(),
          }}
          aria-hidden="true"
        >
          <span class="search-mode-tools__cover search-mode-tools__cover--start search-mode-tools__cover--fillet" />
          <span class="search-mode-tools__cover search-mode-tools__cover--end search-mode-tools__cover--fillet" />
        </span>
        <Show when={props.active}>
          <SearchHistoryPanel
            onReplay={replayHistory}
            back={sectionOpen() ? { label: 'Назад к разделам', onBack: backToSections } : undefined}
          />
        </Show>
        {/* The row's middle: «MiniMed» at rest, the field's pill once the field has scrolled
            away. Both stay in one cell, so the row never reflows. */}
        <span class="search-home__slot">
          <span
            class="search-home__mark"
            classList={{ 'search-home__mark--away': hasSearchScroll() }}
            aria-hidden="true"
          >
            MiniMed
          </span>
          <button
            class="search-field-pill"
            classList={{ 'search-field-pill--away': fieldAway() }}
            type="button"
            aria-label="Вернуться к поиску"
            tabIndex={fieldAway() ? 0 : -1}
            onClick={returnToField}
          >
            <AppGlyph name="search" class="search-field-pill__icon" />
            <span class="search-field-pill__label">
              {catalogQuery().trim() || chosenSectionLabel() || 'Поиск'}
            </span>
          </button>
        </span>
        <SheetPopover
          open={helpMenuOpen()}
          onOpenChange={setHelpMenuOpen}
          title="Справка"
          placement="bottom-end"
          triggerClass="ui-button ui-button--icon search-mode-help search-mode-settings"
          triggerLabel="Справка"
          triggerTitle={
            props.appUpdateReady
              ? 'Справка и настройки · Доступно обновление'
              : 'Справка и настройки'
          }
          trigger={
            <>
              ?
              <QueueProgressBadge dock />
              <Show when={props.appUpdateReady}>
                <span class="app-nav-badge app-nav-badge--app-update" aria-hidden="true" />
              </Show>
            </>
          }
          contentClass="search-help-sheet"
        >
          <div class="search-help-sheet__list">
            <For each={helpActions()}>{(action) => renderHelpAction(action)}</For>
          </div>
          <div class="search-help-sheet__list search-help-sheet__list--page">
            <For each={pageActions}>{(action) => renderHelpAction(action)}</For>
          </div>
          <nav class="search-help-sheet__links" aria-label="Ссылки приложения">
            <ReleaseLinks linkClass="search-help-sheet__link" />
            <span class="search-help-sheet__version">v{RELEASE_VERSION}</span>
          </nav>
        </SheetPopover>
      </div>

      <div class="search-workspace-main">
        <SearchWorkspace
          core={scopedCore()}
          referenceCore={props.baseCore}
          onContentChanged={props.onContentChanged}
          scope={scope()}
          autoRazborActive={autoRazborActive()}
          searchAllowed={scope() === 'personal' || props.baseCore !== undefined}
          searchPending={
            props.coreStatus !== undefined &&
            props.coreStatus.kind !== 'error' &&
            props.coreStatus.kind !== 'download-required' &&
            props.coreStatus.kind !== 'waiting'
          }
          active={props.active}
          navigationDocuments={navigationDocumentsForCore()}
          controlsReplacement={
            coreNeedsDownload() ? (
              <div
                class="search-home-status"
                data-testid="search-core-download-bar"
                data-tour="section-picker"
              >
                <span class="search-home-status__label">
                  {catalogQuery().trim() ? 'Поиск по тексту' : 'Основная база'}
                </span>
                <Show when={props.onDownloadCore}>
                  {(download) => (
                    <Button
                      type="button"
                      variant="primary"
                      class="search-home-status__action"
                      onClick={() => download()()}
                    >
                      Скачать · {CORE_DOWNLOAD_SIZE_LABEL}
                    </Button>
                  )}
                </Show>
              </div>
            ) : undefined
          }
          fieldStatus={
            <>
              <Show when={scope() !== 'personal' && pendingSearchStatus()}>
                <div class="search-home-status search-home-status--pending" role="status">
                  <Show
                    when={pendingSearchProgress()}
                    fallback={
                      <progress
                        class="search-home-status__progress"
                        aria-label="Подготовка поиска"
                        max={1}
                      />
                    }
                  >
                    {(ratio) => (
                      <progress
                        class="search-home-status__progress"
                        aria-label="Подготовка поиска"
                        max={1}
                        value={Number.isFinite(ratio()) ? ratio() : 0}
                      />
                    )}
                  </Show>
                  <Show when={pendingSearchStatus()?.label}>
                    {(label) => <span class="search-home-status__label">{label()}</span>}
                  </Show>
                  <Show when={pendingSearchStatus()?.counter}>
                    {(counter) => <span class="search-home-status__counter">{counter()}</span>}
                  </Show>
                </div>
              </Show>
              <Show
                when={props.coreStatus?.kind === 'error' || props.coreStatus?.kind === 'other-tab'}
              >
                <Show when={props.coreStatus}>
                  {(status) => (
                    <SearchCoreStatusNote
                      variant="inline"
                      status={status()}
                      {...(props.onRetryCore ? { onRetry: props.onRetryCore } : {})}
                    />
                  )}
                </Show>
              </Show>
              <Show when={!catalogQuery()}>
                <IosInstallOffer />
              </Show>
              <Show when={clinicalAnalysis() && e5Installed() === false && !coreNeedsDownload()}>
                <SemanticModelOffer onInstalled={() => setE5Installed(true)} />
              </Show>
            </>
          }
          specialty={specialty()}
          catalogResultCount={visibleTools().length}
          filters={filters()}
          onQueryChange={setCatalogQuery}
          onFieldElement={setFieldForm}
          onResultDocuments={setResultDocumentIds}
          groupAction={(group) =>
            group.contentKind === 'pointer' ? (
              <SearchResultModuleDownload
                document={documentsById().get(group.documentId)}
                downloads={downloads}
              />
            ) : undefined
          }
          scopeFallback={scopeFallback()}
          emptyResults={(query) => (
            <SearchNoResults
              query={query}
              downloads={downloads}
              missing={missingSections()}
              onSearchEverywhere={
                scope() === 'all'
                  ? undefined
                  : () => {
                      setScope('all');
                    }
              }
            />
          )}
          catalog={catalog}
          catalogAfterResults={toolsAfterResults()}
          catalogOnly={catalogOnly()}
          showExamples
          toolStrip={
            <SearchQuickAccess
              tools={quickTools()}
              open={toolsSheetOpen()}
              onOpenChange={setToolsSheetOpen}
            />
          }
          // The field stays usable while the core opens; its status is a line at the block's bottom.
          // One line on a 375 px phone: a textarea placeholder cannot end with «…».
          placeholder={
            coreNeedsDownload()
              ? 'Введите запрос'
              : scope() === 'diagnosis'
                ? 'Опишите случай: жалобы, анамнез, находки'
                : scope() === 'icd11'
                  ? 'Код МКБ-11 или название'
                  : 'Болезнь, код МКБ, препарат, фраза'
          }
          modePicker={
            <div class="search-source-controls">
              <SearchSectionPicker
                onOpen={() => setCatalogRequested(true)}
                loading={catalogLoading() && !showSectionsOverview()}
                documents={documents()}
                tools={toolRows()}
                downloads={downloads}
                sections={sourceSections()}
                scope={clinicalAnalysis() ? sourceScope() : scope()}
                group={specialty()}
                specialtyProfiles={specialtyProfiles()}
                onEditSpecialtyProfiles={() => setProfileSheetOpen(true)}
                onSelect={(next, group) => {
                  if (next === 'all' && !group) {
                    if (openSectionId() !== undefined) backToSections();
                    return;
                  }
                  openSection(next, group);
                }}
              />
              <button
                type="button"
                class="search-clinical-toggle search-clinical-toggle--home"
                classList={{ 'search-clinical-toggle--on': clinicalAnalysis() }}
                aria-pressed={clinicalAnalysis()}
                aria-label="Клинический разбор"
                title={
                  clinicalAnalysis()
                    ? 'Клинический разбор включён: вопросы уточняют случай'
                    : 'Клинический разбор выключен'
                }
                onClick={() => setClinicalAnalysis(!clinicalAnalysis())}
              >
                <AppGlyph
                  name={clinicalAnalysis() ? 'brain-fill' : 'brain'}
                  class="search-clinical-toggle__icon"
                />
                <span class="search-clinical-toggle__label">Разбор</span>
              </button>
            </div>
          }
        />
      </div>

      <OverlayDialog
        open={referenceOpen() && experimentalModulesEnabled() && Boolean(props.baseCore)}
        title="Словарь терминов"
        class="reference-dialog"
        onClose={() => setReferenceOpen(false)}
      >
        <Show when={props.baseCore}>
          {(core) => (
            <LazyDefinitionReferencePanel core={core()} onContentChanged={props.onContentChanged} />
          )}
        </Show>
      </OverlayDialog>
      <OverlayDialog
        open={graphOpen()}
        title="Карта связей"
        class="knowledge-graph-dialog"
        presentation="screen"
        onClose={() => setGraphOpen(false)}
      >
        <KnowledgeGraph
          variant="dialog"
          documents={graphSelection().documents}
          total={graphSelection().total}
          onShowAll={() => setGraphShowAll(true)}
          selectedId={undefined}
          onSelect={(id) => {
            setGraphOpen(false);
            openDocumentOverlay(id);
          }}
        />
      </OverlayDialog>
      <OverlayDialog
        open={profileSheetOpen()}
        title="Профиль специальностей"
        class="search-home-hub-dialog"
        onClose={() => setProfileSheetOpen(false)}
      >
        <p class="search-home-hub-sheet__hint">
          Поиск, главная страница, калькуляторы и опросники поднимают выбранные направления выше.
        </p>
        <SpecialtyProfilePicker
          selected={specialtyProfiles()}
          onChange={(next) => {
            setSpecialtyProfilesState(setSpecialtyProfiles(next).specialtyProfiles);
          }}
          testId="home-specialty-picker"
        />
      </OverlayDialog>
      <OverlayDialog
        open={imagingOpen()}
        title="Просмотр снимков"
        class="imaging-entry-dialog"
        onClose={() => setImagingOpen(false)}
      >
        <ImagingViewerEntry onOpened={() => setImagingOpen(false)} />
      </OverlayDialog>
      <OverlayDialog
        open={tourOpen()}
        title="Что умеет MiniMed"
        class="feature-tour-dialog"
        onClose={() => setTourOpen(false)}
      >
        <FeatureTour onNavigate={() => setTourOpen(false)} />
      </OverlayDialog>
      <OverlayDialog
        open={helpOpen()}
        title="Как работает поиск"
        class="diagnosis-help-dialog"
        onClose={() => setHelpOpen(false)}
      >
        <div class="diagnosis-help-copy">
          <p>
            MiniMed локально ищет и ранжирует подходящие файлы в установленных источниках. Поиск не
            генерирует медицинский ответ и остаётся доступен без сети.
          </p>
          <ul>
            <li>В выдаче показываются только исходные документы и точные фрагменты.</li>
            <li>Для клинического случая сначала показываются клинические рекомендации.</li>
            <li>Личные данные ищутся отдельно и не смешиваются с официальными источниками.</li>
          </ul>
        </div>
      </OverlayDialog>
    </section>
  );
}
