import {
  type ContentModuleCatalogEntry,
  type ContentModuleDownloadTask,
  type MedicalCore,
  type MedicalDocument,
  type MedicalDocumentSummary,
  ok,
} from '@localmed/contracts';
import { fullDocumentCandidateIds } from '@localmed/core';
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  lazy,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { toast } from 'solid-sonner';
import { AppGlyph } from '@/components/AppGlyph';
import { PageSkeleton } from '@/components/PageSkeleton';
import { loadComparisonIndex } from '@/features/drug-comparison/comparison-load';
import { DocumentNotFound } from '@/features/library/DocumentNotFound';
import {
  displayDocumentTitle,
  resolveReadableDocumentId,
} from '@/features/library/document-display';
import {
  isSameDocumentReadRoute,
  shouldPaintOfficialDocumentBeforeHandover,
  shouldReloadOfficialDocument,
} from '@/features/library/document-page-load';
import {
  type DocumentNavigateOptions,
  documentReaderBackTarget,
  navigateDocumentReaderBack,
} from '@/features/library/document-reader-back';
import {
  isPlaceholderDocumentTitle,
  knownDocumentTitle,
  OPENING_DOCUMENT_TITLE,
  rememberDocumentSummaries,
} from '@/features/library/document-title-hints';
import { MedicalImageViewerSkeleton } from '@/features/library/MedicalImageViewerSkeleton';
import { loadClinicalMedicationLinks } from '@/features/library/navigation-details';
import { tidyScannedDocument } from '@/features/library/scan-text-tidy';
import { migrateLegacyUserDocumentHash } from '@/features/library/user-library-routing';
import { allmedMatchesProduct } from '@/features/medications/allmed-matching';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import {
  loadDrugCodebook,
  peekDrugCodebook,
} from '@/features/medications/codebook/drug-codebook-load';
import {
  instructionIndexFromSummaries,
  instructionSourceClassIndexFromSummaries,
  isEsklpSubstanceDocument,
} from '@/features/medications/drug-screen';
import {
  readInstalledSubstance,
  selectSubstanceInstruction,
} from '@/features/medications/installed-substance-reader';
import {
  EMPTY_SUBSTANCE_FALLBACK,
  productWithInstructionFallback,
  sameInstructionSlot,
} from '@/features/medications/instruction-fallback';
import {
  type InstructionModuleOffer,
  instructionModuleOffer,
} from '@/features/medications/instruction-offer';
import {
  consumeHighlightedTradeName,
  consumeMedicationProductContext,
  hasQueuedMedicationProduct,
  highlightedTradeNameFromHistory,
  isSameMedicationProduct,
  medicationProductFromHistory,
  queueHighlightedTradeName,
  rememberHighlightedTradeName,
  rememberMedicationProduct,
} from '@/features/medications/medication-navigation';
import {
  isReferenceSnapshotContentMode,
  type MedicationProduct,
  type MedicationReadingMode,
  medicationReadingChoices,
  mergeAllmedSupplementalText,
  parseEsklpMedicationProducts,
  parseTradeNameSupplement,
  type TradeNameSupplement,
} from '@/features/medications/medication-record';
import { loadSubstanceFallback } from '@/features/medications/substance-fallback';
import { withoutRegistrySections } from '@/features/medications/substance-reading';
import {
  extractTradeNameRedirectHint,
  findPointerDocumentIdForTarget,
  indexedTradeNameHint,
  isDocumentNotFoundError,
  isMedicationReaderId,
  medicationPointerId,
  normalizeMedicationLookupKey,
  readMedicationOnCurrentCore,
} from '@/features/medications/trade-name-resolution';
import {
  type ClinicalEditionLink,
  clinicalEditionNotice,
} from '@/features/modules/clinical-editions';
import {
  expectInstallTarget,
  recordInstallTargetPainted,
  timeInstallPhase,
} from '@/features/modules/install-timing';
import { isModuleReleased } from '@/features/modules/local-packaged-modules';
import { loadModuleCatalog } from '@/features/modules/module-catalog-state';
import { contentModuleTaskProgress } from '@/features/modules/module-display';
import {
  assertIdentityDocumentTarget,
  findActiveModuleDownloadTask,
  installModulePointer,
  type ModulePointerResolution,
  modulePointerTargetAnchor,
  parseModulePointerMetadata,
  resolveCatalogDocumentPointer,
  resolveModulePointer,
} from '@/features/modules/module-pointer-install';
import {
  getContentModuleRuntime,
  peekContentModuleRuntime,
  subscribeContentModuleRuntime,
} from '@/features/modules/module-runtime-service';
import { canStepBack, pushRoute } from '@/state/app-back';
import { getClinicalTabsEnabled } from '@/state/app-preferences';
import { updateClinicalTabMeta } from '@/state/clinical-tabs';
import { CONTENT_CHANGED_EVENT } from '@/state/content-events';
import { canonicalDocumentId, isSameDocumentIdentity } from '@/state/document-identity';
import {
  consumePreferSummaryDocumentId,
  openDocumentOverlay,
  replaceLocationHash,
} from '@/state/document-navigation';
import {
  buildOfficialDocumentHash,
  type DocumentReadRoute,
  isDocumentReadRoute,
  migrateLegacyDocumentHash,
  migrateLegacyOverlaySearch,
  parseDocumentReadRoute,
} from '@/state/document-route';
import {
  appendDocumentCrumb,
  clearDocumentTrail,
  type DocumentTrail,
  loadDocumentTrail,
  rebuildTrailForPastedRoute,
  sliceTrailToCrumb,
  sliceTrailToOrigin,
  updateCurrentCrumbDocument,
  updateCurrentCrumbTitle,
} from '@/state/document-trail';
import { stripHistoryLayerFlag } from '@/state/history-entries';
import { stepHistoryBackOnce } from '@/state/history-layer';
import { perfMark, perfSpan } from '@/state/perf-log';
import { coreServesInstalledSet } from '@/state/search-data-version';
import { isPeekedMedicalImageDocument, peekUserLibraryDocument } from '@/state/user-library';

let officialReaderModulePromise:
  | Promise<{
      default: typeof import('@/features/library/OfficialDocumentReader').OfficialDocumentReader;
    }>
  | undefined;
const loadOfficialDocumentReader = () => {
  officialReaderModulePromise ??= import('@/features/library/OfficialDocumentReader').then(
    ({ OfficialDocumentReader: component }) => ({
      default: component,
    }),
  );
  return officialReaderModulePromise;
};
const OfficialDocumentReader = lazy(loadOfficialDocumentReader);
const UserDocumentReader = lazy(() =>
  import('@/features/library/UserDocumentReader').then(({ UserDocumentReader: component }) => ({
    default: component,
  })),
);

interface DocumentPageHostProps {
  readonly getCore: () => MedicalCore | undefined;
  readonly reconnectContent?: () => Promise<void>;
  /** Attaches installed packs on a discovery-only cold start without broadcasting a content change. */
  readonly ensureInstalledModules?: () => Promise<void>;
  readonly stagedModuleReader?: () =>
    | ((
        module: ContentModuleCatalogEntry,
        documentId: string,
      ) => Promise<MedicalDocument | undefined>)
    | undefined;
}

function normalizedTradeName(value: string): string {
  return normalizeMedicationLookupKey(value);
}

/** «ТЕСТОВИН (для приема внутрь)» is the trade name «ТЕСТОВИН» with a dosage-form qualifier. */
function withoutQualifier(title: string): string {
  return title.replace(/\s*\([^()]*\)\s*$/u, '');
}

function titleNamesTradeName(title: string, tradeName: string): boolean {
  const wanted = normalizedTradeName(tradeName);
  return (
    normalizedTradeName(title) === wanted || normalizedTradeName(withoutQualifier(title)) === wanted
  );
}

function linkedAllmedSummaries(
  summaries: readonly MedicalDocumentSummary[],
  mnnDocumentId: string,
): readonly MedicalDocumentSummary[] {
  return summaries.filter((summary) => {
    const metadata = summary.metadata;
    return (
      summary.sourceType === 'allmed_reference' &&
      isReferenceSnapshotContentMode(metadata?.['contentMode']) &&
      metadata?.['linkedMnnDocumentId'] === mnnDocumentId
    );
  });
}

async function loadTradeNameSupplements(
  core: MedicalCore,
  summaries: readonly MedicalDocumentSummary[],
  mnnDocumentId: string,
  tradeName?: string,
  product?: MedicationProduct,
): Promise<readonly TradeNameSupplement[]> {
  const candidates = linkedAllmedSummaries(summaries, mnnDocumentId).filter(
    (summary) => !tradeName || titleNamesTradeName(summary.title, tradeName),
  );
  const documents = await Promise.all(candidates.map((summary) => core.getDocument(summary.id)));
  const uniqueByTradeName = new Map<string, TradeNameSupplement>();
  for (const result of documents) {
    if (!result.ok) continue;
    const supplement = parseTradeNameSupplement(result.value);
    if (!supplement || supplement.product.linkedMnnDocumentId !== mnnDocumentId) continue;
    // Same substance and trade name are not enough: an entry for another dosage form stays out.
    if (product && !allmedMatchesProduct(product, supplement.product)) continue;
    // One entry per source and trade name: Allmed and Видаль may both describe a product.
    const key = `${supplement.product.referenceSourceName ?? ''}|${normalizedTradeName(supplement.product.tradeName)}`;
    if (!uniqueByTradeName.has(key)) uniqueByTradeName.set(key, supplement);
  }
  return [...uniqueByTradeName.values()];
}

/** What a document is made of, for the performance log: fixed names and counts, no content. */
function documentShape(document: MedicalDocument | undefined): Readonly<Record<string, unknown>> {
  if (!document) return {};
  let chunks = 0;
  let chars = 0;
  for (const section of document.sections) {
    chunks += section.chunks.length;
    for (const chunk of section.chunks) chars += chunk.originalText.length;
  }
  const mode = document.metadata['contentMode'];
  return {
    kind: document.sourceType.replaceAll('_', '-'),
    ...(typeof mode === 'string' ? { mode } : {}),
    sections: document.sections.length,
    chunks,
    chars,
  };
}

function userFacingOpenError(message: string): string {
  if (message.includes('Document not found')) {
    return 'Документ пока не подключён к поиску. Подождите завершения установки или нажмите «Повторить» в разделе скачивания.';
  }
  return message;
}

/**
 * The name of a document before its text has loaded: the one the app met in a catalog list, else the
 * title the module catalog gives its member (a pointer's target is listed under the target's id).
 */
function earlyDocumentTitle(documentId: string): string | undefined {
  const known = knownDocumentTitle(documentId);
  if (known) return known;
  const catalogId = canonicalDocumentId(documentId);
  const catalogs = peekContentModuleRuntime()?.getCatalog().modules ?? [];
  for (const module of catalogs) {
    const title = module.documents.find((item) => item.documentId === catalogId)?.title?.trim();
    if (title) return title;
  }
  return undefined;
}

export function DocumentPageHost(props: DocumentPageHostProps): JSX.Element {
  const [route, setRoute] = createSignal<DocumentReadRoute | null>(
    typeof window === 'undefined' ? null : parseDocumentReadRoute(window.location.hash),
  );
  /** The address is a document address that cannot be read (damaged or typed by hand). */
  const [unreadableRoute, setUnreadableRoute] = createSignal(false);
  const [trail, setTrail] = createSignal<DocumentTrail | null>(null);
  const [document, setDocument] = createSignal<MedicalDocument | undefined>();
  const [pendingTitle, setPendingTitle] = createSignal<string | undefined>(OPENING_DOCUMENT_TITLE);
  const [initialAnchor, setInitialAnchor] = createSignal<string | null>(null);
  const [availableDocuments, setAvailableDocuments] = createSignal<
    readonly MedicalDocumentSummary[]
  >([]);
  const [supplementalPanels, setSupplementalPanels] = createSignal<readonly TradeNameSupplement[]>(
    [],
  );
  const [medicationProduct, setMedicationProduct] = createSignal<MedicationProduct>();
  const [highlightedTradeName, setHighlightedTradeName] = createSignal<string | null>(null);
  const [medicationReadingMode, setMedicationReadingMode] =
    createSignal<MedicationReadingMode>('short');
  const [instructionDocument, setInstructionDocument] = createSignal<MedicalDocument>();
  /**
   * The substance card's body (owner 2026-10-20): the official instruction of the trade name that
   * fits best, so one tap from search lands on doses and indications, not on the registry.
   */
  const [substanceInstruction, setSubstanceInstruction] = createSignal<{
    readonly product: MedicationProduct;
    readonly document: MedicalDocument;
  }>();
  let substanceInstructionGeneration = 0;
  /** The doctor picked «Кратко» or «Инструкция» on this card: a late lookup never overrides it. */
  let readingModeChosen = false;
  /**
   * A trade name whose instruction was found only after it opened (another registration's text, or
   * the group's instructions finished downloading) moves to it, unless the doctor chose a tab.
   */
  const adoptResolvedProduct = (
    previous: MedicationProduct,
    resolved: MedicationProduct,
    openedDocumentId: string,
  ): void => {
    setMedicationProduct(resolved);
    if (readingModeChosen || previous.instructionDocumentId || !resolved.instructionDocumentId) {
      return;
    }
    setMedicationReadingMode(medicationReadingChoices(resolved, openedDocumentId).initialMode);
  };
  const [substanceInstructionPending, setSubstanceInstructionPending] = createSignal(false);
  const [instructionOffer, setInstructionOffer] = createSignal<InstructionModuleOffer | null>(null);
  const [instructionOfferPending, setInstructionOfferPending] = createSignal(false);
  const [instructionOfferProgress, setInstructionOfferProgress] = createSignal<number | null>(null);
  const [instructionOfferError, setInstructionOfferError] = createSignal<string | null>(null);
  const [clinicalMedicationLinks, setClinicalMedicationLinks] = createSignal<
    readonly ClinicalMedicationLink[]
  >([]);
  const [openError, setOpenError] = createSignal<string | null>(null);
  const [modulePointer, setModulePointer] = createSignal<ModulePointerResolution | null>(null);
  const [modulePointerPending, setModulePointerPending] = createSignal(false);
  const [modulePointerProgress, setModulePointerProgress] = createSignal<number | null>(null);
  const [modulePointerInstallError, setModulePointerInstallError] = createSignal<string | null>(
    null,
  );
  const [editionPending, setEditionPending] = createSignal(false);
  const [editionProgress, setEditionProgress] = createSignal<number | null>(null);
  const [editionError, setEditionError] = createSignal<string | null>(null);
  const editionNotice = () => {
    const shown = document();
    return shown ? clinicalEditionNotice(shown.id) : null;
  };
  let loadingDocumentId: string | null = null;
  const [sourceLookupPending, setSourceLookupPending] = createSignal(false);
  let loadedOfficialRequestId: string | null = null;
  /**
   * A target already read during an install or a pointer handoff: the route that opens it
   * takes this text instead of reading it again behind the new module's other reads.
   */
  let preparedTarget:
    | {
        readonly core: MedicalCore;
        readonly document: MedicalDocument;
        readonly instruction?: {
          readonly product: MedicationProduct;
          readonly document: MedicalDocument;
        };
      }
    | undefined;
  let officialLoadGeneration = 0;
  let requestedIdentityKey = '';
  onCleanup(() => {
    officialLoadGeneration += 1;
  });

  /**
   * The trail follows the address: the history is what moves the reader between documents, and a
   * system back, a forward or a swipe must leave the breadcrumbs where they would be had the user
   * come there by hand. A document the trail already lists cuts everything after it; one it does
   * not list (a forward step, a link that bypassed the opener) joins it.
   */
  const syncTrail = (parsed: DocumentReadRoute): DocumentTrail => {
    let current = loadDocumentTrail();
    if (!current) {
      current = rebuildTrailForPastedRoute(parsed);
    } else {
      const index = current.crumbs.findIndex(
        (crumb) =>
          crumb.kind === parsed.kind && isSameDocumentIdentity(crumb.id, parsed.documentId),
      );
      if (index >= 0) {
        if (index < current.crumbs.length - 1) current = sliceTrailToCrumb(current, index);
      } else {
        current = appendDocumentCrumb(current, {
          kind: parsed.kind,
          id: parsed.documentId,
          title:
            parsed.kind === 'user'
              ? 'Личный документ'
              : (knownDocumentTitle(parsed.documentId) ?? OPENING_DOCUMENT_TITLE),
          ...(parsed.kind === 'official' && parsed.section ? { section: parsed.section } : {}),
          ...(parsed.kind === 'official' && parsed.expectedIdentity
            ? { expectedIdentity: parsed.expectedIdentity }
            : {}),
          ...(parsed.kind === 'user' && parsed.pageIndex !== undefined
            ? { pageIndex: parsed.pageIndex }
            : {}),
        });
      }
    }
    setTrail(current);
    return current;
  };

  const documentBackPreviewCache = new Map<string, readonly string[]>();

  function captureDocumentBackPreview(href: string): void {
    if (!href || typeof globalThis.document === 'undefined') return;
    const paper = globalThis.document.querySelector<HTMLElement>(
      '.app-view--document-read .document-overlay-paper',
    );
    if (!paper) return;
    const lines: string[] = [];
    const blocks = Array.from(
      paper.querySelectorAll<HTMLElement>(
        'h2, h3, p, li, .kr-brief__definition, .document-overlay-section__title',
      ),
    );
    for (const block of blocks) {
      const text = block.textContent?.replace(/\s+/gu, ' ').trim();
      if (!text || text.length < 12) continue;
      lines.push(text.length > 220 ? `${text.slice(0, 217).trimEnd()}…` : text);
      if (lines.length >= 8) break;
    }
    if (lines.length === 0) return;
    if (documentBackPreviewCache.size >= 16) {
      const oldest = documentBackPreviewCache.keys().next().value;
      if (oldest !== undefined) documentBackPreviewCache.delete(oldest);
    }
    documentBackPreviewCache.set(href, lines);
  }

  const navigateTrail = (href: string, options?: DocumentNavigateOptions): void => {
    const current = trail();
    const activeCrumb = current?.crumbs[current.crumbs.length - 1];
    if (activeCrumb && href !== activeCrumb.href) {
      captureDocumentBackPreview(activeCrumb.href);
    }
    // The place the reader's back control leads to is the entry below this one: go there by
    // stepping back, so a crumb tap behaves like «Назад» instead of stacking the page again.
    if (!options?.replace && current && href === documentReaderBackTarget(current)) {
      if (canStepBack()) {
        stepHistoryBackOnce();
        return;
      }
    }
    if (current) {
      if (href === current.origin.hash) {
        setTrail(sliceTrailToOrigin(current));
      } else {
        const crumbIndex = current.crumbs.findIndex((crumb) => crumb.href === href);
        if (crumbIndex >= 0) {
          setTrail(sliceTrailToCrumb(current, crumbIndex));
        }
      }
    }
    if (options?.replace) {
      replaceLocationHash(href);
      return;
    }
    pushRoute(href);
  };

  const listDocuments = async (core: MedicalCore): Promise<readonly MedicalDocumentSummary[]> => {
    const list = await (core.listNavigationDocuments?.('lookup') ?? core.listDocuments());
    if (!list.ok) throw new Error(list.error.message);
    rememberDocumentSummaries(list.value);
    return list.value;
  };

  /**
   * The product with its instruction resolved against what is installed now: its own text, else
   * another registration's text of the same МНН (ADR-0023), else none. A missing or malformed
   * fallback asset only means no fallback.
   */
  const resolveProductInstruction = async (
    product: MedicationProduct,
    source: MedicalDocument,
    listed: readonly MedicalDocumentSummary[],
  ): Promise<MedicationProduct> => {
    if (product.sourceKind !== 'esklp' || !isEsklpSubstanceDocument(source)) return product;
    const asset = await loadSubstanceFallback().catch((cause: unknown) => {
      console.error('Не удалось загрузить сопоставление инструкций по веществу.', cause);
      return EMPTY_SUBSTANCE_FALLBACK;
    });
    const index = instructionIndexFromSummaries(listed);
    const resolved = productWithInstructionFallback({
      product,
      cardProducts: parseEsklpMedicationProducts(
        source,
        index,
        instructionSourceClassIndexFromSummaries(listed),
      ),
      asset,
      instructionIndex: index,
    });
    return sameInstructionSlot(resolved, product) ? product : resolved;
  };

  /** Reads the substance card's representative instruction; nothing when none is installed. */
  const loadSubstanceInstruction = async (
    core: MedicalCore,
    source: MedicalDocument,
    listed: readonly MedicalDocumentSummary[],
  ): Promise<void> => {
    const generation = ++substanceInstructionGeneration;
    if (!isEsklpSubstanceDocument(source)) {
      setSubstanceInstruction(undefined);
      return;
    }
    setSubstanceInstructionPending(true);
    try {
      await readSubstanceInstruction(core, source, listed, generation);
    } finally {
      if (generation === substanceInstructionGeneration) setSubstanceInstructionPending(false);
    }
  };
  const readSubstanceInstruction = async (
    core: MedicalCore,
    source: MedicalDocument,
    listed: readonly MedicalDocumentSummary[],
    generation: number,
  ): Promise<void> => {
    const chosen = selectSubstanceInstruction(source, listed);
    const instructionId = chosen?.instructionDocumentId;
    if (!chosen || !instructionId) {
      setSubstanceInstruction(undefined);
      return;
    }
    if (substanceInstruction()?.document.id === instructionId) return;
    const read = await core.getDocument(instructionId);
    if (generation !== substanceInstructionGeneration || document()?.id !== source.id) return;
    if (!read.ok) {
      console.warn('Инструкция карточки вещества не открылась.', read.error.message);
      setSubstanceInstruction(undefined);
      return;
    }
    setSubstanceInstruction({ product: chosen, document: read.value });
  };

  /**
   * Performance log: the whole open as a span, the first text as a mark. No document id, only its
   * shape — the kind of source and how much there is of it — so a slow open can be reproduced with
   * a document of the same kind and size.
   */
  const loadOfficial = async (parsed: DocumentReadRoute & { kind: 'official' }): Promise<void> => {
    const endLoadSpan = perfSpan('reader.load');
    try {
      await loadOfficialDocument(parsed);
    } finally {
      endLoadSpan({ shown: document() !== undefined, ...documentShape(document()) });
    }
  };

  const loadOfficialDocument = async (
    parsed: DocumentReadRoute & { kind: 'official' },
  ): Promise<void> => {
    const documentId = parsed.documentId;
    const expectedIdentity = parsed.expectedIdentity;
    const identityKey = JSON.stringify(expectedIdentity ?? null);
    const queuedMedicationProduct = consumeMedicationProductContext(documentId);
    const queuedHighlight = consumeHighlightedTradeName(documentId);
    const nextHighlight =
      queuedHighlight ?? highlightedTradeNameFromHistory(window.history.state, documentId);
    if (queuedHighlight) rememberHighlightedTradeName(documentId, queuedHighlight);
    setHighlightedTradeName(nextHighlight);
    // After a reload the catalog handoff is gone; the product saved with this history entry remains.
    const selectedMedicationProduct =
      queuedMedicationProduct ??
      medicationProductFromHistory(window.history.state, documentId) ??
      undefined;
    const sameDocumentAndIdentity =
      !shouldReloadOfficialDocument(
        loadedOfficialRequestId ?? document()?.id,
        documentId,
        loadingDocumentId,
      ) &&
      !queuedMedicationProduct &&
      requestedIdentityKey === identityKey;
    const productChanged = !isSameMedicationProduct(medicationProduct(), selectedMedicationProduct);
    setInitialAnchor(parsed.section ?? null);

    if (sameDocumentAndIdentity && !productChanged) {
      return;
    }

    readingModeChosen = false;
    setMedicationProduct(selectedMedicationProduct);
    setMedicationReadingMode(
      selectedMedicationProduct
        ? medicationReadingChoices(selectedMedicationProduct, documentId).initialMode
        : 'short',
    );
    setInstructionDocument(undefined);
    if (substanceInstruction()?.product.mnnDocumentId !== documentId) {
      substanceInstructionGeneration += 1;
      setSubstanceInstructionPending(false);
      setSubstanceInstruction(undefined);
    }

    if (sameDocumentAndIdentity) {
      return;
    }

    let core = props.getCore();
    const handedOver =
      core && preparedTarget?.core === core && preparedTarget.document.id === documentId
        ? preparedTarget
        : undefined;
    preparedTarget = undefined;

    loadingDocumentId = documentId;
    performance.mark('minimed:reader:open');
    requestedIdentityKey = identityKey;
    const generation = ++officialLoadGeneration;
    const current = () => generation === officialLoadGeneration;
    loadedOfficialRequestId = null;
    const earlyTitle = handedOver
      ? displayDocumentTitle(handedOver.document)
      : earlyDocumentTitle(documentId);
    batch(() => {
      setSourceLookupPending(true);
      setOpenError(null);
      setModulePointer(null);
      setModulePointerInstallError(null);
      setModulePointerPending(false);
      setModulePointerProgress(null);
      setEditionError(null);
      setSupplementalPanels([]);
      setClinicalMedicationLinks([]);
      // When a pointer or trade-name redirect already fetched the target document, adopt it
      // synchronously instead of blanking to `undefined` (prevents a double-skeleton blink).
      if (handedOver) {
        if (handedOver.instruction) {
          setSubstanceInstruction(handedOver.instruction);
        }
        setDocument(handedOver.document);
        setPendingTitle(undefined);
      } else {
        setDocument(undefined);
        // The target is named at once from what the app already knows; only an unknown one waits.
        setPendingTitle(earlyTitle ?? OPENING_DOCUMENT_TITLE);
      }
    });
    const openingTrail = trail();
    const openingCrumb = openingTrail?.crumbs.at(-1);
    if (
      earlyTitle &&
      openingTrail &&
      openingCrumb &&
      isPlaceholderDocumentTitle(openingCrumb.title)
    ) {
      setTrail(updateCurrentCrumbTitle(openingTrail, earlyTitle));
    }

    if (!core) {
      loadingDocumentId = null;
      setSourceLookupPending(false);
      setOpenError('Локальный поиск ещё не готов.');
      return;
    }

    const preferSummaryId = consumePreferSummaryDocumentId();
    const preferSummary = !!expectedIdentity || preferSummaryId === documentId;

    const showText = (value: MedicalDocument): void => {
      const currentDoc = document();
      const first = currentDoc === undefined;
      if (
        currentDoc &&
        currentDoc.id === value.id &&
        currentDoc.versionId === value.versionId &&
        currentDoc.sections.length === value.sections.length
      ) {
        return;
      }
      batch(() => {
        setDocument(value);
        setPendingTitle(undefined);
      });
      if (getClinicalTabsEnabled()) {
        updateClinicalTabMeta('official', value.id, { title: displayDocumentTitle(value) });
      }
      if (first) {
        performance.mark('minimed:reader:text');
        perfMark('reader.text', { sections: value.sections.length });
      }
    };
    const readStagedDocument = async (
      id: string,
      pointer?: ModulePointerResolution['pointer'],
    ): Promise<MedicalDocument | undefined> => {
      const read = props.stagedModuleReader?.();
      if (!read) return undefined;
      try {
        const runtime =
          peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
        if (!current()) return undefined;
        const catalog = runtime.getCatalog();
        const installed = runtime.listInstalled();
        const resolution = pointer
          ? resolveModulePointer(pointer, catalog, installed)
          : resolveCatalogDocumentPointer(id, catalog, installed, expectedIdentity);
        if (resolution?.state !== 'installed') return undefined;
        return await read(resolution.module, id);
      } catch (cause) {
        console.warn('Unable to read the installed module before search attachment.', cause);
        return undefined;
      }
    };
    const openPreparedTarget = (
      owner: MedicalCore,
      target: MedicalDocument,
      pointer: MedicalDocument | undefined,
      metadata = pointer?.metadata,
    ): boolean => {
      if (!target.sections.some((section) => section.chunks.length > 0)) return false;
      const highlight = highlightedTradeName();
      if (highlight) queueHighlightedTradeName(target.id, highlight);
      preparedTarget = { core: owner, document: target };
      const anchor = modulePointerTargetAnchor(
        metadata,
        initialAnchor(),
        pointer ? { pointer, target } : undefined,
      );
      openDocumentOverlay(target.id, anchor, {
        preferSummary: true,
        replace: true,
        title: displayDocumentTitle(target),
      });
      return true;
    };

    // A stuck worker/reload must never leave the reader without a way out.
    const openingTimeout = window.setTimeout(() => {
      if (!current() || document() || modulePointer()) return;
      setOpenError('Не удалось открыть документ. Попробуйте открыть его ещё раз.');
    }, 12_000);
    try {
      // Read the selected document before queuing catalog SQL on the same worker/native owner.
      // Merely awaiting it first is insufficient when the catalog request was already dispatched.
      const readStartedAt = performance.now();
      const endRead = perfSpan('reader.initial-read');
      let direct: Awaited<ReturnType<typeof readInstalledSubstance>>;
      let requested = handedOver
        ? ok(handedOver.document)
        : await (async () => {
            try {
              if (!selectedMedicationProduct && !expectedIdentity) {
                direct = await readInstalledSubstance(documentId);
                if (direct) return ok(direct.source);
              }
              const initial = isMedicationReaderId(documentId)
                ? await readMedicationOnCurrentCore(core, props.getCore, documentId)
                : await core.getDocument(documentId);
              core = props.getCore() ?? core;
              const attachInstalled = props.reconnectContent ?? props.ensureInstalledModules;
              if (
                !current() ||
                initial.ok ||
                !isDocumentNotFoundError(initial.error) ||
                !attachInstalled ||
                coreServesInstalledSet()
              )
                return initial;

              const staged = await readStagedDocument(documentId);
              if (!current()) return initial;
              if (staged) return ok(staged);
              if (isMedicationReaderId(documentId) && !expectedIdentity) return initial;
              // On a base-first start, join the in-flight attachment before asking for navigation
              // listings. A direct link into an installed pack can then open on its first attempt.
              await attachInstalled();
              const refreshed = props.getCore();
              if (!current() || !refreshed) return initial;
              core = refreshed;
              return await core.getDocument(documentId);
            } finally {
              performance.measure('minimed:reader:initial-read', { start: readStartedAt });
              endRead();
            }
          })();
      if (handedOver) {
        performance.measure('minimed:reader:initial-read', { start: readStartedAt });
        endRead();
      }
      if (!current()) return;
      setOpenError(null);
      // Missing medication links use the exact bundled indexes, not the navigation list.
      if (!requested.ok && !expectedIdentity && isMedicationReaderId(documentId)) {
        const canonical = canonicalDocumentId(documentId);
        let candidates = canonical.startsWith('esklp.mnn.') ? [canonical] : [];
        let tradeName: string | undefined;
        if (!candidates.length) {
          const [codebook, comparison] = await Promise.all([
            loadDrugCodebook(),
            loadComparisonIndex().catch((cause: unknown) => {
              console.warn('Unable to read the medication comparison index.', cause);
              return null;
            }),
          ]);
          if (!current()) return;
          const hint = indexedTradeNameHint(canonical, earlyTitle, codebook, comparison);
          candidates = [...(hint?.candidateMnnIds ?? [])];
          tradeName = hint?.tradeName;
        }
        for (const candidate of candidates) {
          const source =
            candidate === documentId
              ? requested
              : await readMedicationOnCurrentCore(core, props.getCore, candidate);
          if (!current()) return;
          const discoveryId = await medicationPointerId(candidate);
          const discovery = source.ok
            ? source
            : await readMedicationOnCurrentCore(core, props.getCore, discoveryId);
          if (!current()) return;
          if (
            !discovery.ok ||
            (!source.ok &&
              parseModulePointerMetadata(discovery.value.metadata)?.targetDocumentId !== candidate)
          )
            continue;
          core = props.getCore() ?? core;
          if (tradeName) {
            preparedTarget = { core, document: discovery.value };
            queueHighlightedTradeName(discovery.value.id, tradeName);
            openDocumentOverlay(discovery.value.id, null, {
              preferSummary: true,
              replace: true,
              title: displayDocumentTitle(discovery.value),
            });
            return;
          }
          requested = discovery;
          break;
        }
        if (!requested.ok) {
          const runtime =
            peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
          if (!current()) return;
          const resolution = resolveCatalogDocumentPointer(
            canonical,
            runtime.getCatalog(),
            runtime.listInstalled(),
          );
          if (resolution) {
            setModulePointer(resolution);
            if (resolution.state === 'installed')
              setModulePointerInstallError(
                'Набор установлен, но документ недоступен. Повторите подключение.',
              );
            setPendingTitle(earlyTitle ?? 'Документ из дополнительного набора');
            loadedOfficialRequestId = documentId;
          } else {
            setOpenError(userFacingOpenError(requested.error.message));
          }
          return;
        }
      }
      const requestedPointer = requested.ok
        ? parseModulePointerMetadata(requested.value.metadata)
        : null;
      const canFollowPointer =
        requestedPointer &&
        !expectedIdentity &&
        requestedPointer.targetDocumentId !== (requested.ok ? requested.value.id : documentId);
      let pointerPaintedEarly = false;
      if (canFollowPointer) {
        const isMedicationPointer = requestedPointer.targetDocumentId.startsWith('esklp.mnn.');
        const runtime =
          peekContentModuleRuntime() ??
          (isMedicationPointer ? getContentModuleRuntime(await loadModuleCatalog()) : undefined);
        if (!current()) return;
        runtime?.prioritizeModule(requestedPointer.primaryModuleId);
        if (isMedicationPointer && runtime && requested.ok) {
          const resolution = resolveModulePointer(
            requestedPointer,
            runtime.getCatalog(),
            runtime.listInstalled(),
          );
          if (resolution.state !== 'installed') {
            const pointerDocument = requested.value;
            batch(() => {
              setModulePointer(resolution);
              showText(pointerDocument);
            });
            loadedOfficialRequestId = documentId;
            return;
          }
        }
        // A verified active store can answer an exact ID without the expensive navigation list.
        const target = await readMedicationOnCurrentCore(
          core,
          props.getCore,
          requestedPointer.targetDocumentId,
        );
        if (!current()) return;
        const resolved = target.ok
          ? target.value
          : await readStagedDocument(requestedPointer.targetDocumentId, requestedPointer);
        if (!current()) return;
        if (resolved?.id === documentId) {
          requested = ok(resolved);
          showText(resolved);
        } else if (
          resolved &&
          openPreparedTarget(
            props.getCore() ?? core,
            resolved,
            requested.ok ? requested.value : undefined,
          )
        ) {
          return;
        }
        // Target is not installed locally: if the module runtime is already warm and confirms
        // the pack is not installed, paint the pointer + codebook card right away instead of
        // waiting on `listDocuments(core)` (~20 000 entries).
        const warmRuntime =
          peekContentModuleRuntime() ??
          (requestedPointer.targetDocumentId.startsWith('esklp.mnn.')
            ? getContentModuleRuntime(await loadModuleCatalog())
            : undefined);
        if (!current()) return;
        if (
          warmRuntime &&
          requested.ok &&
          requested.value.id !== requestedPointer.targetDocumentId
        ) {
          const pointerDocument = requested.value;
          const earlyResolution = resolveModulePointer(
            requestedPointer,
            warmRuntime.getCatalog(),
            warmRuntime.listInstalled(),
          );
          if (
            earlyResolution.state !== 'installed' ||
            requestedPointer.targetDocumentId.startsWith('esklp.mnn.')
          ) {
            batch(() => {
              setModulePointer(earlyResolution);
              setModulePointerInstallError(null);
              showText(pointerDocument);
            });
            pointerPaintedEarly = true;
            if (isMedicationPointer) {
              loadedOfficialRequestId = documentId;
              if (earlyResolution.state === 'installed') {
                const attach = props.reconnectContent ?? props.ensureInstalledModules;
                let attachedTarget: MedicalDocument | undefined;
                if (attach) {
                  await attach();
                  if (!current()) return;
                  const refreshed = props.getCore();
                  if (refreshed) {
                    const reread = await refreshed.getDocument(requestedPointer.targetDocumentId);
                    if (!current()) return;
                    if (reread.ok) attachedTarget = reread.value;
                  }
                }
                if (!attachedTarget) {
                  attachedTarget = await readStagedDocument(
                    requestedPointer.targetDocumentId,
                    requestedPointer,
                  );
                  if (!current()) return;
                }
                if (attachedTarget) {
                  const owner = props.getCore() ?? core;
                  if (attachedTarget.id === documentId) {
                    batch(() => {
                      setModulePointer(null);
                      setModulePointerInstallError(null);
                      showText(attachedTarget);
                    });
                  } else {
                    openPreparedTarget(owner, attachedTarget, pointerDocument);
                  }
                  return;
                }
                setModulePointerInstallError(
                  'Набор установлен, но полный документ недоступен. Повторите подключение.',
                );
              }
              return;
            }
          }
        }
      }
      const tryRedirectTradeNameToCanonicalMnn = async (
        owner: MedicalCore,
        value: MedicalDocument,
        candidates: readonly string[],
        tradeName: string,
      ): Promise<boolean> => {
        for (const candidateId of candidates) {
          if (!candidateId || candidateId === value.id) continue;
          const directMnn = await readInstalledSubstance(candidateId);
          if (!current()) return true;
          if (directMnn) {
            preparedTarget = {
              core: owner,
              document: directMnn.source,
              instruction: directMnn.instruction,
            };
            queueHighlightedTradeName(directMnn.source.id, tradeName);
            openDocumentOverlay(directMnn.source.id, null, {
              preferSummary: true,
              replace: true,
              title: displayDocumentTitle(directMnn.source),
            });
            rememberHighlightedTradeName(directMnn.source.id, tradeName);
            return true;
          }
          const mnnResult = await readMedicationOnCurrentCore(owner, props.getCore, candidateId);
          if (!current()) return true;
          if (mnnResult.ok) {
            preparedTarget = { core: props.getCore() ?? owner, document: mnnResult.value };
            queueHighlightedTradeName(mnnResult.value.id, tradeName);
            openDocumentOverlay(mnnResult.value.id, null, {
              preferSummary: true,
              replace: true,
              title: displayDocumentTitle(mnnResult.value),
            });
            rememberHighlightedTradeName(mnnResult.value.id, tradeName);
            return true;
          }
        }
        return false;
      };
      // A pointer that only redirects has no body yet. Clinical summaries paint immediately so
      // iOS PWA is not left on a blank reader while the full-text sibling is looked up.
      const paintBeforeHandover = shouldPaintOfficialDocumentBeforeHandover({
        isRedirectPointer: Boolean(canFollowPointer),
      });
      if (requested.ok) {
        const value = requested.value;
        assertIdentityDocumentTarget(value, expectedIdentity);
        // Opening a branded trade-name instruction or Allmed monograph directly from search
        // redirects to its canonical INN substance card ONLY when that INN card is actually
        // readable in the active store (passed via `preparedTarget` so there is zero double-read
        // or skeleton blink). When the INN module is not installed, stay on the already-loaded
        // trade-name document immediately instead of redirecting into a missing target.
        if (!selectedMedicationProduct && !expectedIdentity) {
          const extracted = extractTradeNameRedirectHint(value);
          const hint = extracted?.candidateMnnIds.length
            ? extracted
            : extracted &&
              (indexedTradeNameHint(value.id, extracted.tradeName, peekDrugCodebook(), null) ??
                extracted);
          if (hint) {
            if (
              hint.candidateMnnIds.length > 0 &&
              (await tryRedirectTradeNameToCanonicalMnn(
                core,
                value,
                hint.candidateMnnIds,
                hint.tradeName,
              ))
            ) {
              return;
            }
            if (!current()) return;
            if (!highlightedTradeName()) {
              setHighlightedTradeName(hint.tradeName);
            }
          }
        }
        if (paintBeforeHandover && !pointerPaintedEarly) {
          batch(() => {
            const instruction = direct?.instruction;
            if (instruction) {
              setSubstanceInstruction(instruction);
              performance.mark('minimed:reader:instruction');
            }
            showText(value);
          });
        }
      }
      if (
        requested.ok &&
        paintBeforeHandover &&
        globalThis.document.visibilityState === 'visible'
      ) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        if (!current()) return;
      }
      const attachInstalled = props.ensureInstalledModules ?? props.reconnectContent;
      if (
        requested.ok &&
        isEsklpSubstanceDocument(requested.value) &&
        props.stagedModuleReader?.() &&
        attachInstalled
      ) {
        // The substance header is already visible. Its representative leaflet needs the
        // attached instruction packs, so resolve its registration against the new core.
        try {
          await attachInstalled();
          if (!current()) return;
          core = props.getCore() ?? core;
        } catch (cause) {
          console.warn('Unable to attach installed medication packs for the open card.', cause);
        }
      }
      if (direct) {
        // The initial paint uses only the substance metadata. The registry sections are for
        // secondary actions and can follow the instruction.
        const complete = await core.getDocument(documentId);
        if (!current()) return;
        if (complete.ok) requested = complete;
      }
      const endNavigation = perfSpan('reader.navigation');
      const listed = await listDocuments(core).finally(() => endNavigation());
      if (!current()) return;
      setAvailableDocuments(listed);
      const availableIds = new Set(listed.map((item) => item.id));
      const readableId = preferSummary
        ? documentId
        : resolveReadableDocumentId(documentId, availableIds);
      const pointerSummary = listed.find((item) => item.id === documentId);
      const pointerMetadata = requested.ok ? requested.value.metadata : pointerSummary?.metadata;
      const pointer = parseModulePointerMetadata(pointerMetadata);
      if (pointer && !expectedIdentity) {
        const runtime =
          peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
        if (!current()) return;
        const resolution = resolveModulePointer(
          pointer,
          runtime.getCatalog(),
          runtime.listInstalled(),
        );
        if (
          pointer.targetDocumentId !== documentId &&
          (availableIds.has(pointer.targetDocumentId) || resolution.state === 'installed')
        ) {
          let target = canFollowPointer
            ? undefined
            : await core.getDocument(pointer.targetDocumentId);
          if (!current()) return;
          if (
            !target?.ok &&
            resolution.state === 'installed' &&
            props.reconnectContent &&
            !coreServesInstalledSet()
          ) {
            await props.reconnectContent();
            const refreshed = props.getCore();
            if (!current()) return;
            if (refreshed) {
              core = refreshed;
              target = await core.getDocument(pointer.targetDocumentId);
            }
          }
          if (!current()) return;
          if (
            target?.ok &&
            openPreparedTarget(
              core,
              target.value,
              requested.ok ? requested.value : undefined,
              pointerMetadata,
            )
          )
            return;
          setModulePointerInstallError(
            'Набор установлен, но полный документ недоступен. Повторите подключение в разделе скачивания.',
          );
        }
        // The pointer stays: its panel (install, progress) now stands in the reader. It is named
        // only here, so a pointer that hands over never flashes its install panel first.
        setModulePointer(resolution);
        if (requested.ok && readableId === documentId) showText(requested.value);
      }
      const summary = listed.find((item) => item.id === readableId);
      if (summary) {
        setPendingTitle(displayDocumentTitle(summary));
        let currentTrail = trail();
        if (currentTrail) {
          currentTrail = updateCurrentCrumbTitle(currentTrail, displayDocumentTitle(summary));
          setTrail(currentTrail);
        }
      }

      let result = readableId === documentId ? requested : await core.getDocument(readableId);
      // Rebuild the core only when the installed set changed since it was built (an install that
      // has not reached it yet); otherwise a rebuild cannot find the document either.
      if (!result.ok && props.reconnectContent && !coreServesInstalledSet()) {
        await props.reconnectContent();
        if (!current()) return;
        const refreshedCore = props.getCore();
        if (!refreshedCore) {
          setOpenError('Локальный поиск ещё не готов.');
          return;
        }
        core = refreshedCore;
        const refreshedId = preferSummary
          ? documentId
          : resolveReadableDocumentId(documentId, availableIds);
        result = await refreshedCore.getDocument(refreshedId);
      }
      if (!current()) return;
      if (!result.ok) {
        if (!isDocumentNotFoundError(result.error)) {
          setOpenError(userFacingOpenError(result.error.message));
          return;
        }
        const runtime =
          peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
        if (!current()) return;
        const resolution = resolveCatalogDocumentPointer(
          documentId,
          runtime.getCatalog(),
          runtime.listInstalled(),
          expectedIdentity,
        );
        if (resolution) {
          const pointerId = !expectedIdentity
            ? findPointerDocumentIdForTarget(listed, documentId)
            : null;
          if (pointerId) {
            const pointerDoc = await core.getDocument(pointerId);
            if (!current()) return;
            if (pointerDoc.ok) {
              batch(() => {
                setModulePointer(resolution);
                if (resolution.state === 'installed') {
                  setModulePointerInstallError(
                    'Набор установлен, но полный документ недоступен. Повторите подключение в разделе скачивания.',
                  );
                }
                showText(pointerDoc.value);
              });
              loadedOfficialRequestId = documentId;
              return;
            }
          }
          setModulePointer(resolution);
          const member = runtime
            .getCatalog()
            .modules.flatMap((module) => module.documents)
            .find((member) => member.documentId === documentId);
          setPendingTitle(member?.title ?? 'Документ из дополнительного набора');
          if (resolution.state === 'installed') {
            setModulePointerInstallError(
              'Набор установлен, но полный документ недоступен. Повторите подключение в разделе скачивания.',
            );
          }
          return;
        }
        // Neither the core nor the catalog knows this address: say so plainly.
        setOpenError('Документ не найден.');
        return;
      }
      assertIdentityDocumentTarget(result.value, expectedIdentity);
      // Fallback for trade-name documents whose INN matches a different ЕСКЛП slug in `listed`:
      // redirect only after confirming the canonical substance card is readable, handing it over
      // via `preparedTarget` so the reader never blinks or lands on an uninstalled target.
      if (!selectedMedicationProduct && !expectedIdentity) {
        const hint = extractTradeNameRedirectHint(result.value);
        if (hint?.normalizedInn) {
          const matchedMnn =
            listed.find((item) => {
              if (!item.id.startsWith('esklp.mnn.')) return false;
              const itemInn = (
                typeof item.metadata?.['standardizedInn'] === 'string'
                  ? item.metadata['standardizedInn']
                  : item.title
              )
                .toLocaleLowerCase('ru-RU')
                .replaceAll('ё', 'е')
                .trim();
              return itemInn === hint.normalizedInn;
            })?.id ?? null;
          if (
            matchedMnn &&
            matchedMnn !== result.value.id &&
            !hint.candidateMnnIds.includes(matchedMnn) &&
            (await tryRedirectTradeNameToCanonicalMnn(
              core,
              result.value,
              [matchedMnn],
              hint.tradeName,
            ))
          ) {
            return;
          }
          if (!current()) return;
        }
      }
      showText(result.value);
      loadedOfficialRequestId = documentId;
      if (isEsklpSubstanceDocument(result.value)) {
        if (globalThis.document.visibilityState === 'visible') {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => window.setTimeout(resolve, 0));
          });
          if (!current()) return;
        }
        if (!selectedMedicationProduct) {
          await loadSubstanceInstruction(core, result.value, listed);
          if (!current()) return;
        }
        if (selectedMedicationProduct) {
          const resolved = await resolveProductInstruction(
            selectedMedicationProduct,
            result.value,
            listed,
          );
          if (!current()) return;
          const shown = medicationProduct();
          if (
            resolved !== selectedMedicationProduct &&
            shown?.registrationNumber === resolved.registrationNumber &&
            shown.tradeName === resolved.tradeName
          ) {
            adoptResolvedProduct(shown, resolved, result.value.id);
            rememberMedicationProduct(result.value.id, resolved);
          }
        }
        const nextClinicalLinks = selectedMedicationProduct?.mnnDocumentId
          ? await loadClinicalMedicationLinks(core, listed, selectedMedicationProduct.mnnDocumentId)
          : [];
        const supplements = await loadTradeNameSupplements(
          core,
          listed,
          result.value.id,
          selectedMedicationProduct?.tradeName,
          selectedMedicationProduct,
        );
        if (!current()) return;
        batch(() => {
          setClinicalMedicationLinks(nextClinicalLinks);
          setSupplementalPanels(supplements);
        });
      } else {
        setSourceLookupPending(false);
      }
      let currentTrail = trail();
      if (currentTrail) {
        currentTrail = updateCurrentCrumbTitle(currentTrail, displayDocumentTitle(result.value));
        setTrail(currentTrail);
      }
    } catch (cause) {
      if (!current()) return;
      // Once the document body is already painted on screen, keep it visible instead of
      // replacing it with a full-screen error when secondary lookups or supplements fail.
      if (document()?.id === documentId) {
        console.warn('Secondary reader lookups failed after the document opened.', cause);
        return;
      }
      setOpenError(cause instanceof Error ? cause.message : 'Не удалось открыть документ.');
    } finally {
      window.clearTimeout(openingTimeout);
      if (current()) {
        if (document() || modulePointer()) setOpenError(null);
        loadingDocumentId = null;
        setSourceLookupPending(false);
      }
    }
  };

  /** The product card swaps its body between the opened card and the official instruction. */
  const changeMedicationReadingMode = async (mode: MedicationReadingMode): Promise<void> => {
    const instructionId = medicationProduct()?.instructionDocumentId;
    if (mode === 'short' || !instructionId || instructionId === document()?.id) {
      setMedicationReadingMode(mode);
      return;
    }
    const core = props.getCore();
    if (!core) {
      setMedicationReadingMode('short');
      toast.error('Локальный поиск ещё не готов.');
      return;
    }
    setMedicationReadingMode('instruction');
    if (instructionDocument()?.id === instructionId) return;
    setInstructionDocument(undefined);
    try {
      const result = await core.getDocument(instructionId);
      if (
        medicationReadingMode() !== 'instruction' ||
        medicationProduct()?.instructionDocumentId !== instructionId
      ) {
        return;
      }
      if (!result.ok) {
        setMedicationReadingMode('short');
        toast.error(`Инструкция не открылась. ${userFacingOpenError(result.error.message)}`);
        return;
      }
      setInstructionDocument(result.value);
    } catch (cause) {
      if (
        medicationReadingMode() === 'instruction' &&
        medicationProduct()?.instructionDocumentId === instructionId
      ) {
        setMedicationReadingMode('short');
        toast.error(
          `Инструкция не открылась. ${cause instanceof Error ? userFacingOpenError(cause.message) : 'Не удалось прочитать документ.'}`,
        );
      }
    }
  };
  let productSwitchGeneration = 0;
  /**
   * Another trade name of the same substance (or, with `undefined`, the substance card) opens in
   * place: the document is the same, so the address stays and only the card, the Allmed material and
   * the saved history entry change.
   */
  const selectMedicationProduct = async (next: MedicationProduct | undefined): Promise<void> => {
    const source = document();
    if (!source) return;
    const generation = ++productSwitchGeneration;
    readingModeChosen = false;
    setMedicationProduct(next);
    setMedicationReadingMode(
      next ? medicationReadingChoices(next, source.id).initialMode : 'short',
    );
    setInstructionDocument(undefined);
    setSupplementalPanels([]);
    rememberMedicationProduct(source.id, next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const core = props.getCore();
    if (!core || !isEsklpSubstanceDocument(source)) return;
    if (!next && !substanceInstruction()) {
      void loadSubstanceInstruction(core, source, availableDocuments());
    }
    try {
      let shown = next;
      if (next) {
        const resolved = await resolveProductInstruction(next, source, availableDocuments());
        if (generation !== productSwitchGeneration || document()?.id !== source.id) return;
        if (resolved !== next) {
          shown = resolved;
          adoptResolvedProduct(next, resolved, source.id);
          rememberMedicationProduct(source.id, resolved);
        }
      }
      const supplements = await loadTradeNameSupplements(
        core,
        availableDocuments(),
        source.id,
        shown?.tradeName,
        shown,
      );
      if (generation !== productSwitchGeneration || document()?.id !== source.id) return;
      setSupplementalPanels(supplements);
      if (!shown) return;
      const merged = mergeAllmedSupplementalText(
        shown,
        supplements.map((supplement) => supplement.product),
      );
      if (merged === shown) return;
      setMedicationProduct(merged);
      rememberMedicationProduct(source.id, merged);
    } catch (cause) {
      if (generation !== productSwitchGeneration) return;
      toast.error(
        cause instanceof Error ? cause.message : 'Не удалось загрузить справочные материалы.',
      );
    }
  };
  let instructionOfferGeneration = 0;
  /** The group's instruction module is offered while a drug of the open card has no official text. */
  const refreshInstructionOffer = async (
    product: MedicationProduct | undefined,
    source: MedicalDocument | undefined,
  ): Promise<void> => {
    const generation = ++instructionOfferGeneration;
    const primaryModuleId = source?.metadata['primaryModuleId'];
    // A trade name without its text, or the substance card: the group's instruction module while
    // it is missing, then the EAEU module (`instructionModuleOffer` is null once both are installed).
    if (
      product?.instructionDocumentId ||
      !source ||
      !isEsklpSubstanceDocument(source) ||
      typeof primaryModuleId !== 'string'
    ) {
      setInstructionOffer(null);
      return;
    }
    try {
      const runtime =
        peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
      if (generation !== instructionOfferGeneration) return;
      const offer = instructionModuleOffer({
        substanceModuleId: primaryModuleId,
        catalogModules: runtime.getCatalog().modules,
        installedModuleIds: new Set(runtime.listInstalled().map((module) => module.moduleId)),
        isReleased: isModuleReleased,
      });
      setInstructionOffer(offer);
      const running = offer
        ? runtime
            .listTasks()
            .find(
              (task) =>
                task.moduleId === offer.moduleId &&
                (task.state === 'queued' ||
                  task.state === 'downloading' ||
                  task.state === 'verifying' ||
                  task.state === 'installing'),
            )
        : undefined;
      if (running) void installInstructionModule(running);
    } catch (cause) {
      if (generation !== instructionOfferGeneration) return;
      console.warn('Набор инструкций не удалось проверить.', cause);
      setInstructionOffer(null);
    }
  };
  createEffect(() => {
    void refreshInstructionOffer(medicationProduct(), document());
  });
  /**
   * Every install ends with a rebuilt core (`CONTENT_CHANGED_EVENT`). A drug card opened in between
   * (its group's instructions already installed, the core not yet reconnected) was resolved against
   * the previous listing: resolve it again, so its text appears without reopening the card.
   */
  const refreshAfterContentChange = async (): Promise<void> => {
    const source = document();
    const core = props.getCore();
    if (!source || !core) return;
    const pointer = modulePointer();
    if (pointer && pointer.pointer.targetDocumentId !== source.id) {
      const target = await core.getDocument(pointer.pointer.targetDocumentId);
      if (document()?.id !== source.id) return;
      if (target.ok && target.value.sections.some((section) => section.chunks.length > 0)) {
        const highlight = highlightedTradeName();
        if (highlight) queueHighlightedTradeName(target.value.id, highlight);
        preparedTarget = { core, document: target.value };
        const anchor = modulePointerTargetAnchor(source.metadata, initialAnchor(), {
          pointer: source,
          target: target.value,
        });
        openDocumentOverlay(target.value.id, anchor, {
          preferSummary: true,
          replace: true,
          title: displayDocumentTitle(target.value),
        });
        return;
      }
    }
    if (!isEsklpSubstanceDocument(source)) return;
    const listed = await listDocuments(core);
    if (document()?.id !== source.id) return;
    setAvailableDocuments(listed);
    const product = medicationProduct();
    if (!product) {
      await loadSubstanceInstruction(core, source, listed);
    } else {
      const resolved = await resolveProductInstruction(product, source, listed);
      const shown = medicationProduct();
      if (
        document()?.id === source.id &&
        shown?.registrationNumber === resolved.registrationNumber &&
        shown.tradeName === resolved.tradeName &&
        !sameInstructionSlot(resolved, shown)
      ) {
        adoptResolvedProduct(shown, resolved, source.id);
        rememberMedicationProduct(source.id, resolved);
      }
    }
    void refreshInstructionOffer(medicationProduct(), source);
  };
  onMount(() => {
    const onContentChanged = (): void => {
      void refreshAfterContentChange().catch((cause: unknown) => {
        console.warn('Карточка препарата не обновилась после загрузки.', cause);
      });
    };
    window.addEventListener(CONTENT_CHANGED_EVENT, onContentChanged);
    onCleanup(() => window.removeEventListener(CONTENT_CHANGED_EVENT, onContentChanged));
  });
  createEffect(() => {
    const shown = document()?.id;
    if (shown === undefined) return;
    // Two frames: the first commits the text, the second is the paint that followed it.
    requestAnimationFrame(() => requestAnimationFrame(() => recordInstallTargetPainted(shown)));
  });

  /** Downloads the group's instruction module, reconnects the core and opens the new text. */
  /**
   * Downloads the group's instruction module, reconnects the core and opens the new text. With
   * `running`, follows a download already on its way (the drug group's companion, queued together
   * with the drug module) instead of starting one: the doctor never presses «Скачать» twice.
   */
  const installInstructionModule = async (running?: ContentModuleDownloadTask): Promise<void> => {
    const offer = instructionOffer();
    if (!offer || !document() || instructionOfferPending()) return;
    setInstructionOfferPending(true);
    setInstructionOfferProgress(null);
    setInstructionOfferError(null);
    try {
      const runtime =
        peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
      const module = runtime.getCatalog().modules.find((entry) => entry.id === offer.moduleId);
      if (!module) throw new Error('Набор инструкций не найден в каталоге.');
      runtime.prioritizeModule(module.id);
      const task = running ?? runtime.install(module, { priority: 'high' });
      setInstructionOfferProgress(contentModuleTaskProgress(task));
      const unsubscribe = runtime.subscribe((nextTask) => {
        if (nextTask.id === task.id)
          setInstructionOfferProgress(contentModuleTaskProgress(nextTask));
      });
      let completed: Awaited<ReturnType<typeof runtime.wait>>;
      try {
        completed = await runtime.wait(task.id);
      } finally {
        unsubscribe();
      }
      if (completed.state !== 'completed') {
        throw new Error(completed.errorMessage ?? 'Не удалось скачать инструкции.');
      }
      if (!props.reconnectContent) {
        throw new Error('Инструкции загружены, но локальный поиск не удалось обновить.');
      }
      await props.reconnectContent();
      const core = props.getCore();
      if (!core) throw new Error('Локальный поиск ещё не готов.');
      const list = { value: await listDocuments(core) };
      setAvailableDocuments(list.value);
      // Resolve for what is on screen now, not what was open when the download started: the
      // substance card follows its group's download, and the doctor may pick a trade name meanwhile
      // (that pick's own call returned early while this one was pending).
      const product = medicationProduct();
      const source = document();
      if (!source) return;
      if (!product) {
        setInstructionOffer(null);
        await loadSubstanceInstruction(core, source, list.value);
        return;
      }
      let next = await resolveProductInstruction(product, source, list.value);
      if (!next.instructionDocumentId) {
        const own = instructionIndexFromSummaries(list.value).get(product.registrationNumber);
        if (own) next = { ...next, instructionDocumentId: own };
      }
      setInstructionOffer(null);
      if (!next.instructionDocumentId) {
        toast.info('В скачанном наборе нет официальной инструкции для этого препарата.');
        return;
      }
      setMedicationProduct(next);
      rememberMedicationProduct(source.id, next);
      await changeMedicationReadingMode('instruction');
    } catch (cause) {
      setInstructionOfferError(
        cause instanceof Error ? cause.message : 'Не удалось скачать инструкции.',
      );
    } finally {
      setInstructionOfferPending(false);
    }
  };
  // A card that opens on its instruction (`medicationReadingChoices().initialMode`) reads it here;
  // a switch by the user goes through `changeMedicationReadingMode` directly.
  let requestedInstructionId: string | undefined;
  createEffect(() => {
    const opened = document();
    const instructionId = medicationProduct()?.instructionDocumentId;
    if (medicationReadingMode() !== 'instruction' || !opened || !instructionId) return;
    if (instructionId === opened.id || instructionDocument()?.id === instructionId) return;
    if (requestedInstructionId === instructionId) return;
    requestedInstructionId = instructionId;
    void changeMedicationReadingMode('instruction').finally(() => {
      if (requestedInstructionId === instructionId) requestedInstructionId = undefined;
    });
  });
  const showsInstruction = (): boolean => {
    const instructionId = medicationProduct()?.instructionDocumentId;
    return (
      medicationReadingMode() === 'instruction' &&
      !!instructionId &&
      instructionId !== document()?.id
    );
  };
  /** The substance card reads its representative instruction while no trade name is chosen. */
  const shownSubstanceInstruction = () =>
    medicationProduct() ? undefined : substanceInstruction();
  const showsInstructionBody = (): boolean =>
    showsInstruction() || shownSubstanceInstruction() !== undefined;
  // The ЕСКЛП card never shows its registry sections as the body (owner 2026-10-20); they are
  // listed compactly under «⋯» → «Информация».
  const registryFreeDocument = createMemo(() => {
    const current = document();
    return current ? withoutRegistrySections(current) : undefined;
  });
  // While a trade name's instruction is being read, keep the already-loaded substance card on
  // screen instead of dropping to `undefined` and flashing a second skeleton.
  const shownDocument = (): MedicalDocument | undefined =>
    showsInstruction()
      ? (instructionDocument() ?? registryFreeDocument())
      : (shownSubstanceInstruction()?.document ?? registryFreeDocument());
  // A scanned instruction is shown without its empty chunks, doubled sentences and scrap headings
  // (`scan-text-tidy.ts`); one tidy copy per document, so the reader sees a stable object.
  const readerDocument = createMemo((): MedicalDocument | undefined => {
    const shown = shownDocument();
    return shown ? tidyScannedDocument(shown) : undefined;
  });
  // An early registry/summary may already have briefs but not the source body. Include the
  // original lookup and the trade-name instruction request, not just the final substance read.
  const readerSourcePending = (): boolean =>
    (showsInstruction() && !instructionDocument()) ||
    (!medicationProduct() && substanceInstructionPending() && !substanceInstruction()) ||
    (sourceLookupPending() &&
      !shownSubstanceInstruction() &&
      !instructionDocument() &&
      !modulePointerInstallError() &&
      (!modulePointer() || modulePointer()?.state === 'installed'));
  const readerPendingTitle = (): string | undefined =>
    showsInstruction() && !instructionDocument() ? 'Открываем инструкцию' : pendingTitle();

  const requestModulePointerInstall = async (
    running?: ContentModuleDownloadTask,
  ): Promise<void> => {
    const resolution = modulePointer();
    if (
      (resolution?.state !== 'available' && resolution?.state !== 'installed') ||
      modulePointerPending()
    )
      return;
    const pointerDocument = document();
    const pointerDocumentId = route()?.documentId;
    const openingRoute = route();
    const expectedIdentity =
      openingRoute?.kind === 'official' ? openingRoute.expectedIdentity : undefined;
    const generation = officialLoadGeneration;
    const current = () =>
      generation === officialLoadGeneration && route()?.documentId === pointerDocumentId;
    setModulePointerPending(true);
    setModulePointerInstallError(null);
    try {
      if (resolution.state === 'available') {
        const runtime =
          peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
        if (!current()) return;
        const activeTask =
          running ?? findActiveModuleDownloadTask(runtime.listTasks(), resolution.module);
        setModulePointerProgress(activeTask ? contentModuleTaskProgress(activeTask) : null);
        runtime.prioritizeModule(resolution.module.id);
        const urgentTask = activeTask ?? runtime.install(resolution.module, { priority: 'high' });
        await installModulePointer(
          runtime,
          resolution,
          (progress) => {
            if (current()) setModulePointerProgress(progress);
          },
          urgentTask,
        );
      } else {
        setModulePointerProgress(null);
      }
      expectInstallTarget(resolution.pointer.targetDocumentId);
      if (!props.reconnectContent) {
        throw new Error('Набор загружен, но локальный поиск не удалось обновить.');
      }
      await props.reconnectContent();
      const refreshedCore = props.getCore();
      if (!refreshedCore) throw new Error('Локальный поиск ещё не готов.');
      // Reading the target proves it is connected. The new core's document list starts cold
      // (~3 s for 20 000 documents) and is not needed to show the text, so it loads afterwards.
      const target = await timeInstallPhase('pointer-read-target', () =>
        refreshedCore.getDocument(resolution.pointer.targetDocumentId),
      );
      if (!target.ok || !target.value.sections.some((section) => section.chunks.length > 0)) {
        throw new Error('Набор загружен, но полный документ не удалось прочитать.');
      }
      if (!current()) return;
      assertIdentityDocumentTarget(target.value, expectedIdentity);
      const targetAnchor = modulePointerTargetAnchor(
        pointerDocument?.metadata,
        initialAnchor(),
        pointerDocument ? { pointer: pointerDocument, target: target.value } : undefined,
      );
      if (pointerDocumentId === resolution.pointer.targetDocumentId) {
        setDocument(target.value);
        setPendingTitle(undefined);
        setModulePointer(null);
        loadedOfficialRequestId = target.value.id;
        const currentTrail = trail();
        if (currentTrail)
          setTrail(updateCurrentCrumbTitle(currentTrail, displayDocumentTitle(target.value)));
        void listDocuments(refreshedCore).then(
          (listed) => {
            if (current()) setAvailableDocuments(listed);
          },
          (cause: unknown) => {
            console.warn(
              `Document list did not refresh after an install: ${cause instanceof Error ? cause.name : 'unknown'}`,
            );
          },
        );
        return;
      }
      preparedTarget = { core: refreshedCore, document: target.value };
      openDocumentOverlay(resolution.pointer.targetDocumentId, targetAnchor, {
        preferSummary: true,
        replace: true,
        title: displayDocumentTitle(target.value),
        ...(expectedIdentity ? { expectedIdentity } : {}),
      });
    } catch (cause) {
      if (current())
        setModulePointerInstallError(
          cause instanceof Error ? cause.message : 'Не удалось загрузить набор документа.',
        );
    } finally {
      if (current()) {
        setModulePointerPending(false);
        setModulePointerProgress(null);
      }
    }
  };

  // Follow any download already queued or started from Search / Settings for the open document
  // pointer or drug instruction offer so the inside button never resets to «Загрузить».
  createEffect(() => {
    const resolution = modulePointer();
    const offer = instructionOffer();
    const targetModule = resolution?.state === 'available' ? resolution.module : null;
    const offerModuleId = offer?.moduleId ?? null;
    if (!targetModule && !offerModuleId) return;

    let unsubscribeTasks: (() => void) | undefined;
    const syncRuntime = (runtime: ReturnType<typeof peekContentModuleRuntime>): void => {
      unsubscribeTasks?.();
      unsubscribeTasks = undefined;
      if (!runtime) return;

      const checkActive = (): void => {
        const tasks = runtime.listTasks();
        if (targetModule && !modulePointerPending()) {
          const activePointerTask = findActiveModuleDownloadTask(tasks, targetModule);
          if (activePointerTask) void requestModulePointerInstall(activePointerTask);
        }
        if (offerModuleId && !instructionOfferPending()) {
          const offerModule = runtime
            .getCatalog()
            .modules.find((entry) => entry.id === offerModuleId);
          const activeOfferTask = offerModule
            ? findActiveModuleDownloadTask(tasks, offerModule)
            : undefined;
          if (activeOfferTask) void installInstructionModule(activeOfferTask);
        }
      };

      checkActive();
      unsubscribeTasks = runtime.subscribe(() => {
        checkActive();
      });
    };

    const unsubscribeRuntime = subscribeContentModuleRuntime((nextRuntime) => {
      syncRuntime(nextRuntime);
    });
    syncRuntime(peekContentModuleRuntime());
    onCleanup(() => {
      unsubscribeTasks?.();
      unsubscribeRuntime();
    });
  });

  /**
   * The other edition of a clinical recommendation opens in the reader; when its module is not
   * installed the same tap downloads it through the shared queue and opens it once connected.
   */
  const openClinicalEdition = async (target: ClinicalEditionLink): Promise<void> => {
    if (editionPending()) return;
    const openedFrom = route()?.documentId;
    const stillHere = () => route()?.documentId === openedFrom;
    setEditionPending(true);
    setEditionProgress(null);
    setEditionError(null);
    try {
      const runtime =
        peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
      const resolution = resolveCatalogDocumentPointer(
        target.documentId,
        runtime.getCatalog(),
        runtime.listInstalled(),
      );
      if (!resolution) throw new Error('Эту редакцию не удалось найти в каталоге загрузок.');
      if (resolution.state === 'unavailable') throw new Error(resolution.message);
      if (resolution.state === 'available') {
        await installModulePointer(
          runtime,
          resolution,
          (progress) => {
            if (stillHere()) setEditionProgress(progress);
          },
          runtime.install(resolution.module, { priority: 'high' }),
        );
        if (!props.reconnectContent) {
          throw new Error('Редакция загружена, но локальный поиск не удалось обновить.');
        }
        await props.reconnectContent();
      }
      if (!stillHere()) return;
      openDocumentOverlay(target.documentId, null, { preferSummary: true });
    } catch (cause) {
      if (stillHere()) {
        setEditionError(
          cause instanceof Error ? cause.message : 'Не удалось открыть другую редакцию.',
        );
      }
    } finally {
      setEditionPending(false);
      setEditionProgress(null);
    }
  };

  const requestFullText = async (
    summary: MedicalDocument,
    onProgress?: (fraction: number | null) => void,
  ): Promise<void> => {
    let core = props.getCore();
    if (!core) throw new Error('Локальный поиск ещё не готов.');
    let documents = await listDocuments(core);
    let fullDocumentId = resolveReadableDocumentId(
      summary.id,
      new Set(documents.map((item) => item.id)),
    );
    if (fullDocumentId === summary.id) {
      const runtime =
        peekContentModuleRuntime() ?? getContentModuleRuntime(await loadModuleCatalog());
      const candidateIds = new Set(fullDocumentCandidateIds(summary.id));
      const matchingModules = runtime
        .getCatalog()
        .modules.filter(
          (module) =>
            module.releaseState === 'published' &&
            module.documents.some((item) => candidateIds.has(item.documentId)),
        );
      const module =
        matchingModules.find((candidate) => candidate.tags.includes('individual-recommendation')) ??
        matchingModules[0];
      if (!module) {
        throw new Error('Полная версия этой рекомендации пока недоступна для загрузки.');
      }

      const installed = runtime
        .listInstalled()
        .some((item) => item.moduleId === module.id && item.version === module.version);
      if (!installed) {
        const task = runtime.install(module, { priority: 'high' });
        onProgress?.(contentModuleTaskProgress(task));
        const unsubscribe = runtime.subscribe((nextTask) => {
          if (nextTask.moduleId !== module.id || nextTask.version !== module.version) return;
          onProgress?.(contentModuleTaskProgress(nextTask));
        });
        let completed: ContentModuleDownloadTask;
        try {
          completed = await runtime.wait(task.id);
        } finally {
          unsubscribe();
        }
        if (completed.state !== 'completed') {
          throw new Error(completed.errorMessage ?? 'Не удалось загрузить полную рекомендацию.');
        }
      }

      if (!props.reconnectContent) {
        throw new Error('Документ загружен, но локальный поиск не удалось обновить.');
      }
      await props.reconnectContent();
      core = props.getCore();
      if (!core) throw new Error('Локальный поиск ещё не готов.');
      documents = await listDocuments(core);
      fullDocumentId = resolveReadableDocumentId(
        summary.id,
        new Set(documents.map((item) => item.id)),
      );
    }

    if (fullDocumentId === summary.id) {
      throw new Error('Полная рекомендация загружена, но не подключилась к локальной базе.');
    }
    const result = await core.getDocument(fullDocumentId);
    if (!result.ok) throw new Error(userFacingOpenError(result.error.message));
    setAvailableDocuments(documents);
    setDocument(result.value);
    setSupplementalPanels([]);
    setClinicalMedicationLinks([]);
    setMedicationProduct(undefined);
    loadedOfficialRequestId = fullDocumentId;
    setInitialAnchor(null);

    let currentTrail = trail();
    if (currentTrail) {
      currentTrail = updateCurrentCrumbDocument(
        currentTrail,
        fullDocumentId,
        displayDocumentTitle(result.value),
      );
      setTrail(currentTrail);
    }
    const nextHash = buildOfficialDocumentHash(fullDocumentId);
    window.history.replaceState(stripHistoryLayerFlag(window.history.state), '', nextHash);
    setRoute(parseDocumentReadRoute(nextHash));
  };

  const syncFromLocation = (forceInitial = false): void => {
    migrateLegacyDocumentHash();
    migrateLegacyUserDocumentHash();
    migrateLegacyOverlaySearch();
    const parsed = parseDocumentReadRoute(window.location.hash);
    const shown = route();
    // Dismissing an OverlayDialog or SheetPopover pops a history layer on the exact same document
    // hash: skip redundant signal writes, trail churn and reader reloads when nothing changed.
    if (!forceInitial && parsed && shown && isSameDocumentReadRoute(shown, parsed)) {
      if (parsed.kind === 'user') return;
      const historyProduct =
        medicationProductFromHistory(window.history.state, parsed.documentId) ?? undefined;
      if (
        !hasQueuedMedicationProduct(parsed.documentId) &&
        isSameMedicationProduct(medicationProduct(), historyProduct)
      ) {
        return;
      }
    }
    if (parsed && (shown?.kind !== parsed.kind || shown.documentId !== parsed.documentId)) {
      // Another document starts at its top: the page keeps the scroll of the one before it, which
      // the short page of a loading document clamps to a few pixels below its title row. A
      // position saved on the history entry is restored by the reader once its text is there.
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    setRoute(parsed);
    setUnreadableRoute(!parsed && isDocumentReadRoute(window.location.hash));
    if (!parsed) {
      officialLoadGeneration += 1;
      requestedIdentityKey = '';
      loadingDocumentId = null;
      setSourceLookupPending(false);
      loadedOfficialRequestId = null;
      setDocument(undefined);
      setSupplementalPanels([]);
      setClinicalMedicationLinks([]);
      setMedicationProduct(undefined);
      setPendingTitle(undefined);
      setOpenError(null);
      setModulePointer(null);
      setModulePointerInstallError(null);
      setModulePointerPending(false);
      setModulePointerProgress(null);
      clearDocumentTrail();
      setTrail(null);
      return;
    }
    const currentTrail = syncTrail(parsed);
    if (parsed.kind === 'official') {
      void loadOfficialDocumentReader();
      void loadOfficial(parsed);
      return;
    }
    officialLoadGeneration += 1;
    loadingDocumentId = null;
    setSourceLookupPending(false);
    requestedIdentityKey = '';
    setDocument(undefined);
    setSupplementalPanels([]);
    setClinicalMedicationLinks([]);
    setMedicationProduct(undefined);
    loadedOfficialRequestId = null;
    setPendingTitle(undefined);
    setOpenError(null);
    setModulePointer(null);
    setModulePointerInstallError(null);
    const userTitle =
      currentTrail.crumbs[currentTrail.crumbs.length - 1]?.title ?? 'Личный документ';
    if (currentTrail.crumbs.length > 0) {
      setTrail(updateCurrentCrumbTitle(currentTrail, userTitle));
    }
  };

  onMount(() => {
    syncFromLocation(true);
    const handleLocation = (): void => {
      syncFromLocation();
    };
    window.addEventListener('hashchange', handleLocation);
    window.addEventListener('popstate', handleLocation);
    onCleanup(() => {
      window.removeEventListener('hashchange', handleLocation);
      window.removeEventListener('popstate', handleLocation);
    });
  });

  // One reader per document: a different document is a new reader, with its own find, section and
  // reading-position state (and the history entry's saved place, read when the reader is made).
  // The accessors follow the route; a copy of the route taken once would never re-key the readers.
  const userDocumentId = (): string | null => {
    const current = route();
    return current?.kind === 'user' ? current.documentId : null;
  };
  // Key by canonical identity so a pointer → installed document handover upgrades in place without
  // unmounting and remounting the reader (no double-skeleton blink).
  const officialReaderKey = (): string | null => {
    const current = route();
    return current?.kind === 'official' ? canonicalDocumentId(current.documentId) : null;
  };
  const userPageIndex = (): number | undefined => {
    const current = route();
    return current?.kind === 'user' ? current.pageIndex : undefined;
  };
  const previousCrumb = () => {
    const crumbs = trail()?.crumbs;
    return crumbs && crumbs.length >= 2 ? crumbs[crumbs.length - 2] : undefined;
  };
  const previewMount = (): Element | undefined =>
    typeof globalThis.document === 'undefined'
      ? undefined
      : (globalThis.document.querySelector('.app-main') ?? undefined);

  return (
    <>
      <Show when={previousCrumb()}>
        {(prev) => {
          const mount = previewMount();
          const lines = () => documentBackPreviewCache.get(prev().href) ?? [];
          return (
            <Show when={mount}>
              {(target) => (
                <Portal mount={target()}>
                  <aside class="document-back-preview" aria-hidden="true">
                    <div class="document-back-preview__chrome">
                      <span class="document-back-preview__back">
                        <AppGlyph name="arrow-left" class="document-back-preview__back-icon" />
                      </span>
                      <span class="document-back-preview__crumb">{prev().title}</span>
                    </div>
                    <div class="document-back-preview__paper">
                      <h2 class="document-back-preview__title">{prev().title}</h2>
                      <Show
                        when={lines().length > 0}
                        fallback={
                          <div class="document-back-preview__skeleton">
                            <span class="document-back-preview__skeleton-line document-back-preview__skeleton-line--long" />
                            <span class="document-back-preview__skeleton-line" />
                            <span class="document-back-preview__skeleton-line document-back-preview__skeleton-line--short" />
                            <span class="document-back-preview__skeleton-line document-back-preview__skeleton-line--long" />
                            <span class="document-back-preview__skeleton-line" />
                          </div>
                        }
                      >
                        <For each={lines()}>
                          {(line) => <p class="document-back-preview__line">{line}</p>}
                        </For>
                      </Show>
                    </div>
                  </aside>
                </Portal>
              )}
            </Show>
          );
        }}
      </Show>
      <Show when={unreadableRoute()}>
        <DocumentNotFound
          onBack={() => navigateDocumentReaderBack(null, navigateTrail)}
          onSearch={() => navigateTrail('#/search', { replace: true })}
        />
      </Show>
      <Show when={route()}>
        <>
          <Show when={userDocumentId()} keyed>
            {(documentId) => (
              <Suspense
                fallback={
                  isPeekedMedicalImageDocument(documentId) ? (
                    <MedicalImageViewerSkeleton
                      standalone
                      title={peekUserLibraryDocument(documentId)?.title}
                      onBack={() => navigateDocumentReaderBack(trail(), navigateTrail)}
                    />
                  ) : (
                    <PageSkeleton variant="reader" />
                  )
                }
              >
                <UserDocumentReader
                  documentId={documentId}
                  {...(userPageIndex() !== undefined
                    ? { initialPageIndex: userPageIndex() as number }
                    : {})}
                  {...(trail() ? { trail: trail() } : {})}
                  onNavigate={navigateTrail}
                  onTitle={(title) => {
                    if (getClinicalTabsEnabled()) {
                      updateClinicalTabMeta('user', documentId, { title });
                    }
                    const currentTrail = trail();
                    if (!currentTrail) return;
                    setTrail(updateCurrentCrumbTitle(currentTrail, title));
                  }}
                />
              </Suspense>
            )}
          </Show>
          <Suspense fallback={<PageSkeleton variant="reader" />}>
            <Show when={officialReaderKey()} keyed>
              <OfficialDocumentReader
                core={props.getCore()}
                document={readerDocument()}
                {...(readerPendingTitle() ? { pendingTitle: readerPendingTitle() as string } : {})}
                availableDocuments={availableDocuments()}
                {...(medicationProduct()
                  ? {
                      medicationProduct: medicationProduct() as MedicationProduct,
                      medicationReadingMode: medicationReadingMode(),
                      onMedicationReadingModeChange: (mode: MedicationReadingMode) => {
                        readingModeChosen = true;
                        void changeMedicationReadingMode(mode);
                      },
                    }
                  : {})}
                {...(document()
                  ? { medicationOpenedDocumentId: (document() as MedicalDocument).id }
                  : {})}
                instructionOffer={instructionOffer()}
                instructionOfferPending={instructionOfferPending()}
                instructionOfferProgress={instructionOfferProgress()}
                instructionOfferError={instructionOfferError()}
                onInstallInstructionModule={() => void installInstructionModule()}
                supplementalPanels={showsInstructionBody() ? [] : supplementalPanels()}
                sourceDocumentPending={readerSourcePending()}
                {...(shownSubstanceInstruction()
                  ? {
                      substanceInstructionProduct: (
                        shownSubstanceInstruction() as { product: MedicationProduct }
                      ).product,
                    }
                  : {})}
                drugSupplements={supplementalPanels()}
                {...(document() ? { medicationSource: document() as MedicalDocument } : {})}
                highlightedTradeName={highlightedTradeName()}
                onSelectMedicationProduct={(product) => void selectMedicationProduct(product)}
                clinicalMedicationLinks={clinicalMedicationLinks()}
                initialAnchor={initialAnchor()}
                trail={trail()}
                openError={openError()}
                onRetryOpen={() => {
                  const parsed = route();
                  if (parsed?.kind === 'official') {
                    loadedOfficialRequestId = null;
                    loadingDocumentId = null;
                    void loadOfficial(parsed);
                  }
                }}
                modulePointer={modulePointer()}
                modulePointerPending={modulePointerPending()}
                modulePointerProgress={modulePointerProgress()}
                modulePointerInstallError={modulePointerInstallError()}
                onNavigate={navigateTrail}
                onInstallModulePointer={() => requestModulePointerInstall()}
                {...(props.reconnectContent ? { onContentChanged: props.reconnectContent } : {})}
                {...(editionNotice() ? { editionNotice: editionNotice() } : {})}
                editionPending={editionPending()}
                editionProgress={editionProgress()}
                editionError={editionError()}
                onOpenEdition={(target) => void openClinicalEdition(target)}
                onRequestFullText={requestFullText}
              />
            </Show>
          </Suspense>
        </>
      </Show>
    </>
  );
}
