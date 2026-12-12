import type { CoreStatus, MedicalCore, MedicalDocument } from '@localmed/contracts';
import {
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
} from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { CountBadge } from '@/components/CountBadge';
import { stripKnownHtmlMarkupInline } from '@/components/html-markup';
import { LayoutVirtualizedGrid } from '@/components/LayoutVirtualizedGrid';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Heading } from '@/components/Text';
import {
  type CatalogPediatricSummary,
  pediatricSummaryFromSafetyIndex,
} from '@/features/medication-safety/pediatric-catalog-summary';
import type { SafetyIndex } from '@/features/medication-safety/safety-index';
import { loadSafetyIndex } from '@/features/medication-safety/safety-load';
import { normalizeAtcCode } from '@/features/medications/atc-code';
import { type AtcSubstance, atcSubstanceFromDocument } from '@/features/medications/atc-tree';
import { compareDoseStrengths } from '@/features/medications/dose-strength';
import {
  displayDrugName,
  displayStrength,
  instructionIndexFromSummaries,
  instructionSourceClassIndexFromSummaries,
} from '@/features/medications/drug-screen';
import type { InstructionSourceClass } from '@/features/medications/instruction-source';
import { MedicationDownloadState } from '@/features/medications/MedicationDownloadState';
import { medicationCatalogCache } from '@/features/medications/medication-catalog-cache';
import {
  cachedMedicationCatalogRanking,
  rankMedicationCatalogSliced,
} from '@/features/medications/medication-catalog-search';
import { medicationCatalogVersion } from '@/features/medications/medication-catalog-version';
import { processMedicationSummariesInBatches } from '@/features/medications/medication-loading';
import {
  consumeMedicationCatalogQuery,
  openMedicationProduct,
} from '@/features/medications/medication-navigation';
import {
  composeMedicationProducts,
  type MedicationPackage,
  type MedicationPresentation,
  type MedicationProduct,
  medicationDocumentRegistration,
  parseAllmedMedicationProduct,
  parseEsklpMedicationProducts,
  parseMedicationProduct,
} from '@/features/medications/medication-record';
import {
  isMedicationCatalogRoute,
  legacyMedicationRegistrationFromHash,
  MEDICATION_ATC_HASH,
  MEDICATION_CATALOG_HASH,
  MEDICATION_FLASHCARDS_HASH,
  MEDICATION_TABLE_HASH,
  medicationCatalogViewFromHash,
} from '@/features/medications/medication-routing';
import {
  countryMarkText,
  manufacturingBasis,
  manufacturingBasisTitle,
  manufacturingCountries,
} from '@/features/medications/mfg-country';
import { useMfgCountries } from '@/features/medications/use-mfg-countries';
import { pluralRu } from '@/i18n/labels';
import { replaceRoute } from '@/state/app-back';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { coreIsBaseOnly, coreServesInstalledSet } from '@/state/search-data-version';
import '@/features/medications/medication-loading.css';

const MedicationAtcTree = lazy(() =>
  import('@/features/medications/MedicationAtcTree').then((module) => ({
    default: module.MedicationAtcTree,
  })),
);

const MedicationFlashcardsView = lazy(() =>
  import('@/features/medications/flashcards/MedicationFlashcardsView').then((module) => ({
    default: module.MedicationFlashcardsView,
  })),
);

type CatalogViewMode = 'list' | 'table' | 'atc' | 'flashcards';
type PediatricCatalogFilter = 'all' | 'children' | 'offlabel';
const TABLE_PAGE_SIZE = 120;

interface MedicationCatalogViewProps {
  readonly core: MedicalCore;
  readonly status?: CoreStatus;
  readonly onBack: () => void;
  /** Reconnects the core after packages are installed; falls back to the content event. */
  readonly onContentChanged?: () => Promise<void>;
  /** Attaches installed packs when the app started on the discovery-only base core. */
  readonly onOpenInstalledCatalog?: () => Promise<void>;
}

interface MedicationSummaryMetadata extends Readonly<Record<string, unknown>> {
  readonly contentMode?: unknown;
}

function metadataContentMode(metadata: MedicalDocument['metadata'] | undefined): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const contentMode = (metadata as MedicationSummaryMetadata).contentMode;
  return typeof contentMode === 'string' ? contentMode : null;
}

interface ParsedMedicationProducts {
  readonly registry: readonly MedicationProduct[];
  readonly allmed: readonly MedicationProduct[];
  /** ЕСКЛП substance cards, for the «По группам АТХ» view. */
  readonly substances: readonly AtcSubstance[];
}

function parseProducts(
  documents: readonly MedicalDocument[],
  instructions: ReadonlyMap<string, string>,
  instructionSourceClasses: ReadonlyMap<string, InstructionSourceClass>,
): ParsedMedicationProducts {
  const registry: MedicationProduct[] = [];
  const allmed: MedicationProduct[] = [];
  const substances: AtcSubstance[] = [];
  for (const document of documents) {
    if (metadataContentMode(document.metadata) === 'esklp-mnn') {
      const substance = atcSubstanceFromDocument(document);
      if (substance) substances.push(substance);
      registry.push(
        ...parseEsklpMedicationProducts(document, instructions, instructionSourceClasses),
      );
      continue;
    }
    if (document.sourceType === 'official_registry_summary') {
      const registration = medicationDocumentRegistration(document);
      const product = parseMedicationProduct(
        document,
        registration ? (instructions.get(registration) ?? null) : null,
      );
      if (product) registry.push(product);
      continue;
    }
    const product = parseAllmedMedicationProduct(document);
    if (product) allmed.push(product);
  }
  return { registry, allmed, substances };
}

function medicationProductKey(product: MedicationProduct): string {
  return [
    product.sourceKind,
    product.registrationDocumentId,
    product.mnnDocumentId ?? '',
    product.registrationNumber,
    product.tradeName,
    product.inn,
    product.smnnCode ?? '',
    ...product.smnnCodes,
    ...product.presentations.flatMap((presentation) => [
      presentation.dosageForm,
      presentation.strength ?? '',
      presentation.route ?? '',
    ]),
  ].join('\u001f');
}

function addProducts(
  target: Map<string, MedicationProduct>,
  products: readonly MedicationProduct[],
): void {
  for (const product of products) {
    target.set(medicationProductKey(product), product);
  }
}

const catalogCollator = new Intl.Collator('ru');

function sortProducts(products: readonly MedicationProduct[]): readonly MedicationProduct[] {
  return products.toSorted((left, right) => {
    const leftForm = left.presentations[0]?.dosageForm ?? '';
    const rightForm = right.presentations[0]?.dosageForm ?? '';
    return (
      catalogCollator.compare(left.tradeName, right.tradeName) ||
      catalogCollator.compare(left.registrationNumber, right.registrationNumber) ||
      catalogCollator.compare(leftForm, rightForm) ||
      compareDoseStrengths(
        left.presentations[0]?.strength ?? null,
        right.presentations[0]?.strength ?? null,
      )
    );
  });
}

function toProducts(
  registryProducts: ReadonlyMap<string, MedicationProduct>,
  allmedProducts: ReadonlyMap<string, MedicationProduct>,
): readonly MedicationProduct[] {
  return sortProducts(
    composeMedicationProducts([...registryProducts.values()], [...allmedProducts.values()]),
  );
}

function isMedicationSummary(
  metadata: MedicalDocument['metadata'] | undefined,
  sourceType: string,
): boolean {
  if (sourceType === 'allmed_reference' || sourceType === 'official_drug_instruction') return true;
  if (sourceType === 'official_registry_summary') return true;
  return metadataContentMode(metadata) === 'esklp-mnn';
}

function productDescription(product: MedicationProduct): string {
  const presentation = product.presentations[0];
  return stripKnownHtmlMarkupInline(
    product.shortDescription ??
      product.supplementalDescription ??
      [
        presentation?.dosageForm ? displayDrugName(presentation.dosageForm) : null,
        presentation?.strength ? displayStrength(presentation.strength) : null,
      ]
        .filter(Boolean)
        .join(' · '),
  );
}

/**
 * Loads the medication catalog progressively: instruction documents are resolved first (needed to
 * cross-reference registry entries), then registry/allmed documents stream in batches so the list
 * can render as data arrives instead of blocking on the full ~4700-document catalog.
 */
async function loadProducts(
  core: MedicalCore,
  signal: AbortSignal,
  waitForSubscriber: () => Promise<void>,
  onUpdate: (products: readonly MedicationProduct[], substances: readonly AtcSubstance[]) => void,
): Promise<{
  readonly products: readonly MedicationProduct[];
  readonly substances: readonly AtcSubstance[];
}> {
  const listNavigation = core.listNavigationDocuments?.bind(core);
  const getSummary = listNavigation && core.getDocumentSummary?.bind(core);
  const summaries = await (getSummary && listNavigation ? listNavigation() : core.listDocuments());
  if (signal.aborted) return { products: [], substances: [] };
  if (!summaries.ok) throw new Error(summaries.error.message);
  const medicationSummaries = summaries.value.filter((document) =>
    isMedicationSummary(document.metadata, document.sourceType),
  );
  const instructionSummaries = medicationSummaries.filter(
    (document) => document.sourceType === 'official_drug_instruction',
  );
  const otherSummaries = medicationSummaries.filter(
    (document) => document.sourceType !== 'official_drug_instruction',
  );

  const instructions = instructionIndexFromSummaries(instructionSummaries);
  const instructionSourceClasses = instructionSourceClassIndexFromSummaries(instructionSummaries);

  const registryProducts = new Map<string, MedicationProduct>();
  const allmedProducts = new Map<string, MedicationProduct>();
  const substances = new Map<string, AtcSubstance>();
  // The same packaging wording is repeated across registrations. Reuse immutable entries so
  // keeping the product list open does not retain a separate copy for every registration.
  const packaging = new Map<string, MedicationPackage>();
  const presentationsByKey = new Map<string, readonly MedicationPresentation[]>();
  const productStrings = new Map<string, string>();
  const codeLists = new Map<string, readonly string[]>();
  const shareString = (value: string): string => {
    const shared = productStrings.get(value);
    if (shared !== undefined) return shared;
    productStrings.set(value, value);
    return value;
  };
  const shareList = (value: readonly string[]): readonly string[] => {
    const key = JSON.stringify(value);
    const shared = codeLists.get(key);
    if (shared) return shared;
    codeLists.set(key, value);
    return value;
  };
  const shareProductDetails = (product: MedicationProduct): MedicationProduct => {
    const key = JSON.stringify(product.presentations);
    let presentations = presentationsByKey.get(key);
    if (!presentations) {
      presentations = product.presentations.map((presentation) => ({
        ...presentation,
        packages: presentation.packages.map((item) => {
          const kept = packaging.get(item.description);
          if (kept?.prescriptionStatus === item.prescriptionStatus) return kept;
          if (!kept) packaging.set(item.description, item);
          return item;
        }),
      }));
      presentationsByKey.set(key, presentations);
    }
    return {
      ...product,
      registrationNumber: shareString(product.registrationNumber),
      registrationStatus: shareString(product.registrationStatus),
      tradeName: shareString(product.tradeName),
      inn: shareString(product.inn),
      smnnCodes: shareList(product.smnnCodes),
      pharmacotherapeuticGroups: shareList(product.pharmacotherapeuticGroups),
      presentations,
    };
  };
  let publishAt = 1;
  let lastPublishedAt = -Infinity;
  let processed = 0;
  await processMedicationSummariesInBatches(
    otherSummaries,
    (batchDocuments) => {
      const parsed = parseProducts(batchDocuments, instructions, instructionSourceClasses);
      addProducts(registryProducts, parsed.registry.map(shareProductDetails));
      addProducts(allmedProducts, parsed.allmed.map(shareProductDetails));
      for (const substance of parsed.substances) substances.set(substance.documentId, substance);
      processed += batchDocuments.length;
      if (processed >= publishAt && performance.now() - lastPublishedAt >= 250) {
        onUpdate(toProducts(registryProducts, allmedProducts), [...substances.values()]);
        // A late publication sorts the entire catalog. Grow the batches with the catalog.
        publishAt = processed + Math.max(60, Math.floor(processed / 4));
        lastPublishedAt = performance.now();
      }
    },
    {
      signal,
      waitForSubscriber,
      ...(getSummary
        ? {
            read: async (id) => {
              const result = await getSummary(id, 'medication-catalog');
              if (!result.ok) throw new Error(result.error.message);
              return result.value;
            },
          }
        : {}),
    },
  );
  if (signal.aborted) return { products: [], substances: [] };
  return {
    products: toProducts(registryProducts, allmedProducts),
    substances: [...substances.values()],
  };
}

function CatalogLoadingMark(props: { readonly loading: boolean }): JSX.Element {
  return (
    <span
      class="medication-loading-mark"
      classList={{
        'medication-loading-mark--pending': props.loading,
      }}
      role="status"
      aria-label={props.loading ? 'Загрузка каталога препаратов' : undefined}
      aria-hidden={!props.loading}
    />
  );
}

export function MedicationCatalogView(props: MedicationCatalogViewProps): JSX.Element {
  const version = () => medicationCatalogVersion(props.core, props.status);
  const [snapshot, setSnapshot] = createSignal(medicationCatalogCache.peek(props.core, version()));
  const [attachingInstalled, setAttachingInstalled] = createSignal(false);
  const products = createMemo(() => snapshot().products);
  const substances = createMemo(() => snapshot().substances);
  const loading = () => attachingInstalled() || snapshot().loading;
  const catalogComplete = () => !attachingInstalled() && snapshot().complete;
  const [catalogVisible, setCatalogVisible] = createSignal(
    !document.hidden && isMedicationCatalogRoute(window.location.hash),
  );
  const [atcFallback, setAtcFallback] = createSignal(false);
  const needsProducts = () => catalogVisible() && (!usingTree() || atcFallback());
  const catalogPending = () => needsProducts() && !catalogComplete();
  const error = () => snapshot().error;
  const [searchQuery, setSearchQuery] = createSignal(consumeMedicationCatalogQuery());
  const [legacyRegistration, setLegacyRegistration] = createSignal(
    legacyMedicationRegistrationFromHash(window.location.hash),
  );
  const [viewState, setViewState] = createSignal(
    medicationCatalogViewFromHash(window.location.hash),
  );
  const mode = createMemo<CatalogViewMode>(() => viewState().view);
  const isListOrTableMode = (): boolean => mode() === 'list' || mode() === 'table';
  const deferredSearchQuery = createDeferred(searchQuery, { timeoutMs: 120 });
  const typedCode = createMemo(() => {
    if (viewState().view !== 'list' || legacyRegistration()) return null;
    const code = normalizeAtcCode(deferredSearchQuery());
    return code?.level === 5 ? code.code : null;
  });
  const usingTree = () => viewState().view === 'atc' || !!typedCode();
  const [safetyIndex, setSafetyIndex] = createSignal<SafetyIndex | null>(null);
  const [pediatricFilter, setPediatricFilter] = createSignal<PediatricCatalogFilter>('all');
  const [tableLimit, setTableLimit] = createSignal(TABLE_PAGE_SIZE);

  const mfgCountries = useMfgCountries(
    () => catalogVisible() && !usingTree() && isListOrTableMode(),
  );

  createEffect(() => {
    if (!catalogVisible() || usingTree() || !isListOrTableMode() || safetyIndex()) return;
    void loadSafetyIndex()
      .then((index) => setSafetyIndex(index))
      .catch(() => {
        // Safety index is optional enhancement; catalog remains usable without it.
      });
  });

  let unsubscribe: (() => void) | undefined;
  let subscribedCore: MedicalCore | undefined;
  let mounted = true;
  let attaching: Promise<void> | undefined;

  const connectCatalog = async (): Promise<void> => {
    if (!mounted || !needsProducts() || !isMedicationCatalogRoute(window.location.hash)) return;
    const peeked = medicationCatalogCache.peek(props.core, version());
    const needsAttach =
      Boolean(props.onOpenInstalledCatalog) &&
      (coreIsBaseOnly() ||
        !coreServesInstalledSet() ||
        peeked.loading ||
        (peeked.products.length === 0 && peeked.substances.length === 0));
    if (subscribedCore === props.core && !needsAttach) return;
    if (!attaching && needsAttach && props.onOpenInstalledCatalog) {
      setAttachingInstalled(true);
      attaching = props.onOpenInstalledCatalog().catch((cause: unknown) => {
        console.warn('Unable to attach installed medication modules.', cause);
      });
    }
    if (attaching) {
      await attaching;
      attaching = undefined;
      // Allow Solid to flush reactive `props.core` updates published by `onOpenInstalledCatalog`.
      await Promise.resolve();
      setAttachingInstalled(false);
      if (!mounted || !needsProducts() || !isMedicationCatalogRoute(window.location.hash)) return;
    }
    const core = props.core;
    if (subscribedCore === core) return;
    unsubscribe?.();
    subscribedCore = core;
    unsubscribe = medicationCatalogCache.subscribe(
      core,
      (signal, publish, wait) => loadProducts(core, signal, wait, publish),
      setSnapshot,
      version(),
    );
  };

  const syncCatalogRoute = (): void => {
    const visible = !document.hidden && isMedicationCatalogRoute(window.location.hash);
    const returning = visible && !catalogVisible();
    setCatalogVisible(visible);
    if (visible) setViewState(medicationCatalogViewFromHash(window.location.hash));
    if (visible) {
      const requested = consumeMedicationCatalogQuery();
      if (requested) setSearchQuery(requested);
    }
    if (!needsProducts()) {
      unsubscribe?.();
      unsubscribe = undefined;
      subscribedCore = undefined;
      return;
    }
    if (
      returning &&
      (error() ||
        (snapshot().complete &&
          snapshot().products.length === 0 &&
          snapshot().substances.length === 0))
    ) {
      medicationCatalogCache.invalidate(props.core, version());
      subscribedCore = undefined;
    }
    setLegacyRegistration(legacyMedicationRegistrationFromHash(window.location.hash));
    void connectCatalog();
  };

  const refreshIfVisible = (): void => {
    setAtcFallback(false);
    medicationCatalogCache.invalidate(props.core, version());
    subscribedCore = undefined;
    void connectCatalog();
  };

  createEffect(
    on(
      () => [props.core, typedCode()] as const,
      () => syncCatalogRoute(),
      { defer: true },
    ),
  );

  onMount(() => {
    syncCatalogRoute();
    window.addEventListener('hashchange', syncCatalogRoute);
    document.addEventListener('visibilitychange', syncCatalogRoute);
    window.addEventListener(CONTENT_CHANGED_EVENT, refreshIfVisible);
  });
  onCleanup(() => {
    mounted = false;
    unsubscribe?.();
    window.removeEventListener('hashchange', syncCatalogRoute);
    document.removeEventListener('visibilitychange', syncCatalogRoute);
    window.removeEventListener(CONTENT_CHANGED_EVENT, refreshIfVisible);
  });

  const legacyProduct = createMemo(() => {
    const registration = legacyRegistration();
    if (!registration) return undefined;
    return products().find((product) => product.registrationNumber === registration);
  });

  createEffect(() => {
    const product = legacyProduct();
    const registration = legacyRegistration();
    if (!registration || !product) return;
    window.history.replaceState(
      { view: 'modules', route: 'documents/medications' },
      '',
      MEDICATION_CATALOG_HASH,
    );
    setLegacyRegistration(null);
    openMedicationProduct(product);
  });

  const atcCode = createMemo<string | null>(() => {
    const state = viewState();
    return state.view === 'atc' ? state.code : null;
  });
  const switchMode = (next: CatalogViewMode): void => {
    // Switching catalog modes replaces the entry instead of stacking history steps.
    const nextHash =
      next === 'atc'
        ? MEDICATION_ATC_HASH
        : next === 'table'
          ? MEDICATION_TABLE_HASH
          : next === 'flashcards'
            ? MEDICATION_FLASHCARDS_HASH
            : MEDICATION_CATALOG_HASH;
    replaceRoute(nextHash);
  };

  const pediatricSummaryFor = (product: MedicationProduct): CatalogPediatricSummary =>
    pediatricSummaryFromSafetyIndex(
      safetyIndex(),
      product.mnnDocumentId,
      product.inn,
      product.tradeName,
    );

  const [rankedProducts, setRankedProducts] = createSignal<readonly MedicationProduct[]>(
    cachedMedicationCatalogRanking(products(), searchQuery()) ?? [],
  );
  createEffect(() => {
    const query = deferredSearchQuery();
    const rows = products();
    if (!catalogVisible() || usingTree() || !isListOrTableMode() || rows.length === 0) {
      setRankedProducts([]);
      return;
    }
    const cached = cachedMedicationCatalogRanking(rows, query);
    if (cached) {
      setRankedProducts(cached);
      return;
    }
    const request = new AbortController();
    onCleanup(() => request.abort());
    void rankMedicationCatalogSliced(rows, query, request.signal).then((matches) => {
      if (!request.signal.aborted) setRankedProducts(matches);
    });
  });

  const visibleProducts = createMemo(() => {
    const rows = rankedProducts();
    const filter = pediatricFilter();
    if (filter === 'all') return rows;
    return rows.filter((product) => {
      const summary = pediatricSummaryFor(product);
      if (filter === 'children') {
        return summary.status === 'allowed' || summary.status === 'caution';
      }
      return summary.hasOffLabelPediatric;
    });
  });

  createEffect(
    on([deferredSearchQuery, pediatricFilter, mode], () => {
      setTableLimit(TABLE_PAGE_SIZE);
    }),
  );

  // The core holds only pointers until a medication package is installed: an empty catalog that
  // has finished loading is «not downloaded yet», not «no drugs».
  const needsDownload = () =>
    catalogComplete() && !loading() && !error() && products().length === 0 && !legacyRegistration();
  const notifyContentChanged = async (): Promise<void> => {
    setAtcFallback(false);
    medicationCatalogCache.invalidate(props.core, version());
    subscribedCore = undefined;
    if (props.onContentChanged) {
      setAttachingInstalled(true);
      try {
        await props.onContentChanged();
      } finally {
        setAttachingInstalled(false);
      }
      void connectCatalog();
    } else {
      window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
    }
  };

  const openProduct = (product: MedicationProduct): void => {
    openMedicationProduct(product);
  };

  return (
    <section class="medication-page" aria-busy={catalogPending()}>
      <Page
        hero={PAGE_HEROES.medications}
        class="medication-page-header"
        navigation={
          <NavBack class="knowledge-back-button" aria-label="Назад" onClick={props.onBack} />
        }
        icon={<AppGlyph name="pill" class="page__icon-glyph" />}
        title={<Heading depth={1}>Препараты</Heading>}
        headerSearch={
          isListOrTableMode()
            ? {
                value: searchQuery(),
                onInput: setSearchQuery,
                onClear: () => setSearchQuery(''),
                placeholder: 'Препараты',
                ariaLabel: 'Поиск по препаратам',
              }
            : undefined
        }
        headerFilter={
          isListOrTableMode() && !typedCode()
            ? {
                title: 'Фильтр препаратов',
                active: pediatricFilter() !== 'all',
                content: (
                  <fieldset class="medication-filter-bar" aria-label="Фильтр по детскому возрасту">
                    <button
                      type="button"
                      class="medication-filter-chip"
                      classList={{ 'medication-filter-chip--active': pediatricFilter() === 'all' }}
                      aria-pressed={pediatricFilter() === 'all'}
                      onClick={() => setPediatricFilter('all')}
                    >
                      Все
                    </button>
                    <button
                      type="button"
                      class="medication-filter-chip"
                      classList={{
                        'medication-filter-chip--active': pediatricFilter() === 'children',
                      }}
                      aria-pressed={pediatricFilter() === 'children'}
                      data-testid="medication-filter-children"
                      onClick={() => setPediatricFilter('children')}
                    >
                      Разрешены детям
                    </button>
                    <button
                      type="button"
                      class="medication-filter-chip"
                      classList={{
                        'medication-filter-chip--active': pediatricFilter() === 'offlabel',
                      }}
                      aria-pressed={pediatricFilter() === 'offlabel'}
                      data-testid="medication-filter-offlabel"
                      onClick={() => setPediatricFilter('offlabel')}
                    >
                      Off-label (дети)
                    </button>
                  </fieldset>
                ),
              }
            : undefined
        }
        description="Справочник препаратов и инструкций."
        help={
          mode() === 'atc' ? (
            <p class="medication-page__help">
              Анатомо-терапевтическо-химическая классификация: 14 групп. Вещества берутся из
              скачанных пакетов, поэтому каждая группа скачивается отдельно.
            </p>
          ) : undefined
        }
        helpTitle="Группы АТХ"
      />
      <Show when={catalogPending()}>
        <progress
          class="medication-page__loading-progress"
          aria-label="Загрузка каталога препаратов"
        />
      </Show>
      <div class="medication-view-switch">
        <SegmentedControl<CatalogViewMode>
          label="Вид каталога препаратов"
          value={mode()}
          onChange={switchMode}
          options={[
            { value: 'list', label: 'Список' },
            { value: 'table', label: 'Таблица' },
            { value: 'atc', label: 'АТХ' },
            { value: 'flashcards', label: 'Карточки' },
          ]}
        />
      </div>

      <Show when={mode() === 'flashcards'}>
        <section class="medication-catalog-section">
          <Suspense fallback={<div class="medication-empty paper-card">Загружаем карточки…</div>}>
            <MedicationFlashcardsView products={products()} onOpenProduct={openProduct} />
          </Suspense>
        </section>
      </Show>

      <Show when={usingTree()}>
        <section class="medication-catalog-section">
          <MedicationAtcTree
            onIndexUnavailable={() => {
              setAtcFallback(true);
              void connectCatalog();
            }}
            substances={substances()}
            loading={loading() || !catalogComplete()}
            code={atcCode() ?? typedCode()}
            onContentChanged={notifyContentChanged}
          />
        </section>
      </Show>

      <Show when={isListOrTableMode() && !typedCode()}>
        <section class="medication-catalog-section">
          <div class="module-collection-heading">
            <h2 class="module-collection-heading__title">Препараты</h2>
            <Show when={!needsDownload()}>
              <span class="medication-catalog-count">
                <CountBadge value={visibleProducts().length} />
                <CatalogLoadingMark loading={catalogPending()} />
              </span>
            </Show>
          </div>
          <Show when={needsDownload()}>
            <MedicationDownloadState onContentChanged={notifyContentChanged} />
          </Show>
          <Show when={loading()}>
            <div class="medication-empty paper-card" role="status">
              Открываем локальную базу…
            </div>
          </Show>
          <Show when={error()}>
            {(message) => (
              <div class="error-card" role="alert">
                {message()}
              </div>
            )}
          </Show>

          <Show when={mode() === 'table' && visibleProducts().length > 0}>
            <div class="medication-table-wrap paper-card" data-testid="medication-table-view">
              <table class="medication-table">
                <thead class="medication-table__head">
                  <tr class="medication-table__head-row">
                    <th class="medication-table__th" scope="col">
                      Препарат
                    </th>
                    <th class="medication-table__th" scope="col">
                      МНН
                    </th>
                    <th class="medication-table__th" scope="col">
                      Форма / дозировка
                    </th>
                    <th class="medication-table__th" scope="col">
                      Дети / возраст
                    </th>
                    <th class="medication-table__th" scope="col">
                      Упаковки
                    </th>
                  </tr>
                </thead>
                <tbody class="medication-table__body">
                  <For each={visibleProducts().slice(0, tableLimit())}>
                    {(product) => {
                      const variants = product.presentations.reduce(
                        (count, presentation) => count + presentation.packages.length,
                        0,
                      );
                      const country = () =>
                        countryMarkText(
                          manufacturingCountries(mfgCountries(), product.registrationNumber),
                        );
                      const age = () => pediatricSummaryFor(product);
                      return (
                        <tr class="medication-table__row">
                          <td class="medication-table__td medication-table__td--name">
                            <button
                              type="button"
                              class="medication-table__open"
                              onClick={() => openProduct(product)}
                            >
                              <span class="medication-table__name">
                                {displayDrugName(product.tradeName)}
                              </span>
                              <Show when={country()}>
                                {(text) => (
                                  <span class="medication-table__country"> ({text()})</span>
                                )}
                              </Show>
                            </button>
                          </td>
                          <td class="medication-table__td medication-table__td--inn">
                            {displayDrugName(product.inn)}
                          </td>
                          <td class="medication-table__td medication-table__td--desc">
                            {productDescription(product)}
                          </td>
                          <td class="medication-table__td medication-table__td--age">
                            <span
                              class={`medication-table__age medication-table__age--${age().status}`}
                            >
                              {age().label}
                            </span>
                            <Show when={age().hasOffLabelPediatric && age().label !== 'Off-label'}>
                              <span class="medication-table__offlabel">off-label</span>
                            </Show>
                          </td>
                          <td class="medication-table__td medication-table__td--variants">
                            {variants}
                          </td>
                        </tr>
                      );
                    }}
                  </For>
                </tbody>
              </table>
            </div>
            <Show when={visibleProducts().length > tableLimit()}>
              <button
                type="button"
                class="medication-table__more"
                onClick={() => setTableLimit((limit) => limit + TABLE_PAGE_SIZE)}
              >
                Показать ещё ({visibleProducts().length - tableLimit()})
              </button>
            </Show>
          </Show>

          <Show when={mode() === 'list'}>
            <div class="medication-grid">
              <LayoutVirtualizedGrid data={visibleProducts()} bufferSize={500}>
                {(product) => {
                  const variants = product.presentations.reduce(
                    (count, presentation) => count + presentation.packages.length,
                    0,
                  );
                  const description = () => productDescription(product);
                  const country = () =>
                    countryMarkText(
                      manufacturingCountries(mfgCountries(), product.registrationNumber),
                    );
                  const age = () => pediatricSummaryFor(product);
                  return (
                    <button
                      type="button"
                      class="medication-product-card paper-card"
                      onClick={() => openProduct(product)}
                    >
                      <AppGlyph name="arrow-up-right" class="medication-product-card__open-icon" />
                      <strong class="medication-product-card__title">
                        {displayDrugName(product.tradeName)}
                        <Show when={country()}>
                          {(text) => (
                            <>
                              {' '}
                              <span
                                class="medication-product-card__country"
                                title={manufacturingBasisTitle(
                                  manufacturingBasis(mfgCountries(), product.registrationNumber),
                                )}
                              >
                                ({text()})
                              </span>
                            </>
                          )}
                        </Show>
                      </strong>
                      <p class="medication-product-card__inn">{displayDrugName(product.inn)}</p>
                      <div class="medication-product-card__summary">
                        <span class="medication-product-card__description">{description()}</span>
                      </div>
                      <p class="medication-product-card-meta">
                        {product.registrationStatus} · {variants}{' '}
                        {pluralRu(variants, 'вариант', 'варианта', 'вариантов')} упаковки
                        <Show when={age().status !== 'unknown' || age().hasOffLabelPediatric}>
                          {' '}
                          ·{' '}
                          <span
                            class={`medication-table__age medication-table__age--${age().status}`}
                          >
                            {age().label}
                          </span>
                        </Show>
                      </p>
                    </button>
                  );
                }}
              </LayoutVirtualizedGrid>
            </div>
          </Show>
        </section>
      </Show>

      <Show when={legacyRegistration() && catalogComplete() && !legacyProduct()}>
        <div class="medication-empty paper-card">Препарат не найден в локальной базе.</div>
      </Show>
    </section>
  );
}
