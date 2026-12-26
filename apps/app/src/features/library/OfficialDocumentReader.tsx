import type {
  CompiledKrBriefing,
  MedicalCore,
  MedicalDocument,
  MedicalDocumentSummary,
  MedicalSection,
  TextRange,
} from '@localmed/contracts';
import {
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
  untrack,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { toast } from 'solid-sonner';
import type { AppContextMenuAction } from '@/components/AppContextMenu';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { CalmError } from '@/components/CalmError';
import { Disclosure } from '@/components/Disclosure';
import { DocumentCrumbs } from '@/components/DocumentCrumbs';
import { DocumentText } from '@/components/DocumentText';
import { QueryHighlightedText } from '@/components/HighlightedText';
import { PageSkeletonBody, PageSkeletonOutline, SkeletonLines } from '@/components/PageSkeleton';
import { SegmentedControl } from '@/components/SegmentedControl';
import { loadKrBriefing, peekKrBriefing } from '@/features/clinical/kr-briefings-load';
import { findKrSchemeSection } from '@/features/clinical/kr-scheme-resolve';
import {
  createReaderBookmark,
  ReaderActionsMenu,
  ReaderTitleRow,
} from '@/features/collections/ReaderItemActions';
import { readHerbalChapter } from '@/features/herbal/herbal-chapter';
import { herbalHeroPicture } from '@/features/herbal/herbal-hero';
import { isIcd11Document } from '@/features/icd11/icd11-document';
import { ClinicalEditionNoticeLine } from '@/features/library/ClinicalEditionNotice';
import { DocumentFindBar, type DocumentFindResultState } from '@/features/library/DocumentFindBar';
import { DocumentModulePointer } from '@/features/library/DocumentModulePointer';
import { NotFoundState } from '@/features/library/DocumentNotFound';
import {
  type DocumentSectionTree,
  displayDocumentSubtitle,
  displayDocumentTitle,
  documentSectionHeadingTag,
  isAdministrativeSection,
  type MutableDocumentSectionTree,
  nestDocumentSections,
  registrationReferenceSections,
  resolveReadableDocumentId,
  visibleReaderSections,
} from '@/features/library/document-display';
import { type DocumentFindUnit, rangesForFindUnit } from '@/features/library/document-find';
import { documentInteractiveToolLink } from '@/features/library/document-interactive-tool';
import {
  documentLinkMatcherFor,
  isDocumentLinkMatcherReady,
  prepareDocumentLinkMatcher,
} from '@/features/library/document-medication-links';
import { printDocument, shareDocument, shareText } from '@/features/library/document-print';
import { firstSliceCount, nextSliceCount } from '@/features/library/document-reader-batches';
import {
  DocumentReaderChromeShell,
  useDocumentReaderChrome,
} from '@/features/library/document-reader-chrome';
import {
  buildReaderPageModel,
  readerPageOfAnchor,
  readerSectionWeight,
} from '@/features/library/document-reader-position';
import { jumpReaderTo, readerOffsetWithin } from '@/features/library/document-reader-scroll';
import { DocumentRichBlock } from '@/features/library/document-rich-block';
import {
  documentRenderBlockSearchText,
  resolveDocumentChunkItems,
} from '@/features/library/document-rich-block-data';
import { earlierEditionDocumentIds } from '@/features/library/edition-predecessors';
import { isClinicalRecommendationSource } from '@/features/library/numbered-heading-sections';
import { PrintedContentsBlock } from '@/features/library/PrintedContentsBlock';
import { type PrintedContents, splitPrintedContents } from '@/features/library/printed-contents';
import { type HeroPicture, ReaderHero } from '@/features/library/ReaderHero';
import { ReaderSectionPath } from '@/features/library/ReaderSectionPath';
import { createReaderJumpHistory } from '@/features/library/reader-jump-history';
import { readerMetaParts } from '@/features/library/reader-meta-line';
import {
  hasActiveReaderSelection,
  whenReaderSelectionClears,
} from '@/features/library/reader-selection-range';
import {
  presentReaderChunkText,
  presentReaderSectionTitle,
  readerChunkFindText,
} from '@/features/library/reader-text-presentation';
import { createReaderViewportWork } from '@/features/library/reader-viewport-work';
import {
  getReferenceImageResolver,
  isReferenceImageDocumentId,
} from '@/features/library/reference-image-assets';
import { SameTitleDocuments } from '@/features/library/SameTitleDocuments';
import {
  OFFICIAL_DOCUMENT_HIGHLIGHT_CONTAINERS,
  UserDocumentHighlights,
} from '@/features/library/UserDocumentHighlights';
import { textOf } from '@/features/medication-safety/safety-metadata';
import { AtcCodeSheet } from '@/features/medications/AtcCodeSheet';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import { DrugUnifiedScreen } from '@/features/medications/codebook/DrugUnifiedScreen';
import {
  decodeTextbookGroups,
  loadDrugCodebook,
  lookupCompiledDrug,
  peekDrugCodebook,
} from '@/features/medications/codebook/drug-codebook-load';
import {
  CompositionComponents,
  DrugCompoundAside,
} from '@/features/medications/compounds/DrugCompounds';
import { DrugQuickLinks } from '@/features/medications/DrugQuickLinks';
import { DrugScreenHeader } from '@/features/medications/DrugScreenHeader';
import {
  buildDrugScreen,
  type DrugAtcCode,
  displayDrugName,
  drugGroupLinks,
  drugShareText,
  instructionIndexFromSummaries,
  instructionSourceClassIndexFromSummaries,
  isEsklpSubstanceDocument,
} from '@/features/medications/drug-screen';
import {
  applyInstructionFallbacks,
  type FallbackNotice,
  fallbackNotice,
} from '@/features/medications/instruction-fallback';
import {
  type InstructionModuleOffer,
  instructionOfferLabel,
  instructionOfferSubtitle,
  instructionUnavailableNotice,
} from '@/features/medications/instruction-offer';
import {
  EAEU_INSTRUCTION_MODULE_ID,
  type InstructionSourceInfo,
  instructionSourceInfo,
} from '@/features/medications/instruction-source';
import { openMedicationCatalogSearch } from '@/features/medications/medication-navigation';
import {
  type ResolvedMedicationPackagingImage,
  resolveMedicationPackagingImage,
} from '@/features/medications/medication-packaging-images';
import {
  DEFAULT_REFERENCE_SOURCE_NAME,
  type MedicationProduct,
  type MedicationReadingMode,
  medicationReadingChoices,
  parseEsklpMedicationProducts,
  referenceSourceLabel,
  type TradeNameSupplement,
} from '@/features/medications/medication-record';
import { PackagingImageSource } from '@/features/medications/PackagingImageSource';
import { registrationRows } from '@/features/medications/substance-reading';
import { useMfgCountries } from '@/features/medications/use-mfg-countries';
import { useSubstanceFallback } from '@/features/medications/use-substance-fallback';
import type {
  ClinicalEditionLink,
  ClinicalEditionNotice,
} from '@/features/modules/clinical-editions';
import { formatFullTextDownloadLabel } from '@/features/modules/module-display';
import {
  type ModulePointerResolution,
  parseModulePointerMetadata,
} from '@/features/modules/module-pointer-install';
import { notesDrugComparisonPath, notesDrugInteractionsPath } from '@/features/notes/notes-routing';
import { ReaderSelectionLookup } from '@/features/reader-dictionary/ReaderSelectionLookup';
import { noteRecommendationOpened } from '@/features/reference/doctor-profile-feeds';
import { searchResultDocumentKind } from '@/features/search/ScopedMedicalCore';
import { specialtyLabel } from '@/i18n/labels';
import { buildDocumentSectionLink, openDocumentOverlay } from '@/state/document-navigation';
import type { DocumentTrail } from '@/state/document-trail';
import {
  currentHistoryEntry,
  type ReaderPosition,
  registerReaderPositionFlusher,
  saveReaderPosition,
} from '@/state/history-entries';
import type { ItemRefInput } from '@/state/item-collections';
import { holdReaderChrome } from '@/state/reader-chrome-hold';

import '@/features/modules/module-download-offer.css';

const KrBriefingPanel = lazy(() =>
  import('@/features/clinical/KrBriefingPanel').then(({ KrBriefingPanel }) => ({
    default: KrBriefingPanel,
  })),
);
const DrugIndexAtc = lazy(() =>
  import('@/features/medications/DrugIndexAtc').then(({ DrugIndexAtc: component }) => ({
    default: component,
  })),
);
const HerbalChapterPanel = lazy(() =>
  import('@/features/herbal/HerbalChapterPanel').then(({ HerbalChapterPanel: component }) => ({
    default: component,
  })),
);
const Icd10ToIcd11Panel = lazy(() =>
  import('@/features/icd11/Icd10ToIcd11Panel').then(({ Icd10ToIcd11Panel: component }) => ({
    default: component,
  })),
);
const Icd11CardPanel = lazy(() =>
  import('@/features/icd11/Icd11CardPanel').then(({ Icd11CardPanel: component }) => ({
    default: component,
  })),
);
const SickLeavePanel = lazy(() =>
  import('@/features/sick-leave/SickLeavePanel').then(({ SickLeavePanel: component }) => ({
    default: component,
  })),
);
const RlsMedicationPackagingPanel = lazy(() =>
  import('@/features/library/RlsMedicationPackagingPanel').then(
    ({ RlsMedicationPackagingPanel: component }) => ({
      default: component,
    }),
  ),
);
const DocumentHighlightsSheet = lazy(() =>
  import('@/features/library/DocumentHighlightsSheet').then(
    ({ DocumentHighlightsSheet: component }) => ({
      default: component,
    }),
  ),
);
const DocumentInfoDialog = lazy(() =>
  import('@/features/library/DocumentInfoDialog').then(({ DocumentInfoDialog: component }) => ({
    default: component,
  })),
);
const DrugRecipeSheet = lazy(() =>
  import('@/features/prescription/DrugRecipeSheet').then(({ DrugRecipeSheet: component }) => ({
    default: component,
  })),
);

const ESKLP_MNN_PREFIX = 'esklp.mnn.';
function esklpCardSlug(documentId: string): string | null {
  return documentId.startsWith(ESKLP_MNN_PREFIX) ? documentId.slice(ESKLP_MNN_PREFIX.length) : null;
}

interface OfficialDocumentReaderProps {
  readonly core?: MedicalCore | undefined;
  readonly document: MedicalDocument | undefined;
  readonly pendingTitle?: string;
  readonly availableDocuments?: readonly MedicalDocumentSummary[];
  readonly medicationProduct?: MedicationProduct;
  /**
   * On the substance card: the trade name whose official instruction is the body (`document`).
   * A tap on its name opens that trade name's own card.
   */
  readonly substanceInstructionProduct?: MedicationProduct;
  /** The source body is still being resolved; any early summary or brief is not the final text. */
  readonly sourceDocumentPending?: boolean;
  /** The substance card (ЕСКЛП) the trade name belongs to; `document` is the instruction while it is open. */
  readonly medicationSource?: MedicalDocument;
  /** Trade name opened from search («Торендо») to highlight on the canonical INN card («Рисперидон»). */
  readonly highlightedTradeName?: string | null | undefined;
  /** Picks another trade name of the same substance; `undefined` shows the substance card itself. */
  readonly onSelectMedicationProduct?: (product: MedicationProduct | undefined) => void;
  /** Allmed material for the header (packaging photo, Latin name); unlike the panels it is kept in the instruction view. */
  readonly drugSupplements?: readonly TradeNameSupplement[];
  /** The document the product card was opened on; the instruction may replace the body. */
  readonly medicationOpenedDocumentId?: string;
  readonly medicationReadingMode?: MedicationReadingMode;
  readonly onMedicationReadingModeChange?: (mode: MedicationReadingMode) => void;
  readonly supplementalPanels?: readonly TradeNameSupplement[];
  /** The group's instruction module, when it would add the official text of this drug. */
  readonly instructionOffer?: InstructionModuleOffer | null;
  readonly instructionOfferPending?: boolean;
  readonly instructionOfferProgress?: number | null;
  readonly instructionOfferError?: string | null;
  readonly onInstallInstructionModule?: () => void;
  readonly clinicalMedicationLinks?: readonly ClinicalMedicationLink[];
  readonly initialAnchor?: string | null;
  readonly trail: DocumentTrail | null;
  readonly openError?: string | null;
  readonly onRetryOpen?: () => void;
  readonly modulePointer?: ModulePointerResolution | null;
  readonly modulePointerPending?: boolean;
  readonly modulePointerProgress?: number | null;
  readonly modulePointerInstallError?: string | null;
  readonly onNavigate: (href: string) => void;
  readonly onInstallModulePointer?: () => Promise<void>;
  /** Reconnects the search core after a module is installed from inside the reader. */
  readonly onContentChanged?: () => Promise<void>;
  readonly editionNotice?: ClinicalEditionNotice | null;
  readonly editionPending?: boolean;
  readonly editionProgress?: number | null;
  readonly editionError?: string | null;
  readonly onOpenEdition?: (target: ClinicalEditionLink) => void;
  readonly onRequestFullText: (
    document: MedicalDocument,
    onProgress?: (fraction: number | null) => void,
  ) => Promise<void>;
}

const emptyFindState: DocumentFindResultState = {
  query: '',
  mode: 'exact',
  matches: [],
  activeIndex: 0,
  loading: false,
};

const NO_DOCUMENTS: readonly MedicalDocumentSummary[] = [];

const KR_SECTION_ANCHOR_PREFIX = 'kr-section:';

function resolveInitialAnchor(
  sections: ReturnType<typeof visibleReaderSections>,
  anchor: string | null | undefined,
): string | null | undefined {
  if (!anchor?.startsWith(KR_SECTION_ANCHOR_PREFIX)) return anchor;
  const sourceTitle = anchor.slice(KR_SECTION_ANCHOR_PREFIX.length);
  return findKrSchemeSection(sections, sourceTitle)?.anchor ?? anchor;
}

function sectionIndexForAnchor(
  sections: ReturnType<typeof visibleReaderSections>,
  anchor: string | null | undefined,
): number {
  const resolved = resolveInitialAnchor(sections, anchor);
  if (!resolved) return -1;
  return sections.findIndex(
    (section) =>
      section.anchor === resolved || section.chunks.some((chunk) => chunk.anchor === resolved),
  );
}

interface IdleWorkDeadline {
  readonly didTimeout: boolean;
  readonly timeRemaining: () => number;
}

function scheduleIdleWork(
  work: (deadline?: IdleWorkDeadline) => void,
  timeout: number | null = null,
): number {
  const requestIdleCallback = (
    globalThis as typeof globalThis & {
      requestIdleCallback?: (
        callback: (deadline: IdleWorkDeadline) => void,
        options?: { timeout: number },
      ) => number;
    }
  ).requestIdleCallback;
  if (typeof requestIdleCallback === 'function') {
    return requestIdleCallback(work, timeout === null ? undefined : { timeout });
  }
  return window.setTimeout(() => work(), 0);
}

function cancelIdleWork(handle: number): void {
  const cancelIdleCallback = (
    globalThis as typeof globalThis & { cancelIdleCallback?: (handle: number) => void }
  ).cancelIdleCallback;
  if (typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(handle);
    return;
  }
  window.clearTimeout(handle);
}

function AllmedSupplementPanel(props: {
  readonly supplement: TradeNameSupplement;
  readonly defaultOpen: boolean;
  readonly graphicsReady: boolean;
}): JSX.Element {
  const [image, setImage] = createSignal<ResolvedMedicationPackagingImage | null>(null);

  createEffect(() => {
    if (!props.graphicsReady) return;
    const reference = props.supplement.product.imageReference;
    if (!reference) return;
    void resolveMedicationPackagingImage(reference).then(setImage);
  });

  return (
    <Disclosure
      class="document-allmed-supplement"
      title={props.supplement.product.tradeName}
      defaultOpen={props.defaultOpen}
    >
      <div class="document-allmed-supplement__body">
        <Show when={image()}>
          {(resolvedImage) => (
            <figure class="document-allmed-supplement__figure">
              <div class="document-allmed-supplement__frame">
                <img
                  class="document-allmed-supplement__image"
                  src={resolvedImage().url}
                  alt={`Фото упаковки: ${props.supplement.product.tradeName}`}
                  loading="lazy"
                />
                <PackagingImageSource
                  image={resolvedImage()}
                  class="document-allmed-supplement__image-source"
                />
              </div>
            </figure>
          )}
        </Show>
        <Show when={props.supplement.product.shortDescription}>
          {(description) => <p class="document-allmed-supplement__description">{description()}</p>}
        </Show>
        <Show when={referenceSourceHost(props.supplement.product)}>
          {(host) => (
            <a
              class="document-allmed-supplement__source"
              href={props.supplement.product.referenceSourceUrl}
              rel="noreferrer"
              target="_blank"
            >
              Источник: {host()}
            </a>
          )}
        </Show>
      </div>
    </Disclosure>
  );
}

/** The host of a reference source's public page, for the «Источник» link; none without a page. */
function referenceSourceHost(product: MedicationProduct): string | null {
  if (!product.referenceSourceUrl) return null;
  try {
    return new URL(product.referenceSourceUrl).host;
  } catch {
    return null;
  }
}

/** The reference sources of the panels on screen, e.g. «Allmed», «Видаль», «Allmed и Видаль». */
function supplementSourceLabel(supplements: readonly TradeNameSupplement[]): string {
  return referenceSourceLabel(
    supplements.flatMap((supplement) =>
      supplement.product.referenceSourceName ? [supplement.product.referenceSourceName] : [],
    ),
  );
}

const OFFER_NOTE =
  'Официальной инструкции для этого препарата нет на устройстве: она может быть в наборе инструкций его группы.';
const EAEU_OFFER_NOTE =
  'Инструкции ГРЛС для этого препарата нет: текст того же досье ЕАЭС может быть в реестрах Беларуси или Казахстана.';

function offerNote(offer: InstructionModuleOffer): string {
  return offer.moduleId === EAEU_INSTRUCTION_MODULE_ID ? EAEU_OFFER_NOTE : OFFER_NOTE;
}

/** The notice the reference entries carry; one per distinct text is enough for the section. */
function supplementNotice(supplements: readonly TradeNameSupplement[]): string {
  const notices = new Set<string>();
  for (const supplement of supplements) {
    const notice = supplement.document.metadata['sourceNotice'];
    if (typeof notice === 'string' && notice.trim()) notices.add(notice.trim());
  }
  return notices.size > 0
    ? [...notices].join(' ')
    : `Справочный материал ${supplementSourceLabel(supplements)}; не является официальной инструкцией ГРЛС.`;
}

function InstructionSourcePanel(props: {
  readonly info: InstructionSourceInfo;
  /** On a drug screen (spacing only): the panel holds the notes about the text in any case. */
  readonly compact?: boolean;
}): JSX.Element {
  return (
    <Show when={props.info.matchNote || props.info.qualityNote}>
      <section
        class="document-instruction-source"
        classList={{
          'document-instruction-source--manufacturer':
            props.info.sourceClass === 'manufacturer-site',
          'document-instruction-source--eaeu': props.info.sourceClass === 'eaeu-sister-register',
          'document-instruction-source--compact': props.compact ?? false,
        }}
        aria-label="Источник официального текста"
      >
        {/* Kind, edition, source and fetch date are under «⋯» → «Информация» (owner 2026-10-20);
          only notes about the text itself stay on the page. */}
        <Show when={props.info.matchNote}>
          {(note) => (
            <p class="document-instruction-source__match" role="note">
              {note()}
            </p>
          )}
        </Show>
        <Show when={props.info.qualityNote}>
          {(note) => (
            <p
              class="document-instruction-source__note"
              classList={{
                'document-instruction-source__note--low': props.info.quality === 'ocr-low',
              }}
              role="note"
            >
              {note()}
            </p>
          )}
        </Show>
      </section>
    </Show>
  );
}

/** What stands above another registration's text: label, warnings and the donor product. */
function InstructionFallbackPanel(props: { readonly notice: FallbackNotice }): JSX.Element {
  return (
    <section
      class="document-instruction-fallback"
      classList={{
        'document-instruction-fallback--warned': props.notice.warnings.length > 0,
      }}
      aria-label="Инструкция другого производителя"
    >
      <p class="document-instruction-fallback__label">{props.notice.label}</p>
      <Show when={props.notice.warnings.length > 0}>
        <ul class="document-instruction-fallback__warnings" role="note">
          <For each={props.notice.warnings}>
            {(warning) => <li class="document-instruction-fallback__warning">{warning}</li>}
          </For>
        </ul>
      </Show>
      <dl class="document-instruction-fallback__facts">
        <For each={props.notice.sourceFacts}>
          {(fact) => (
            <div class="document-instruction-fallback__fact">
              <dt class="document-instruction-fallback__term">{fact.term}</dt>
              <dd class="document-instruction-fallback__value">{fact.value}</dd>
            </div>
          )}
        </For>
      </dl>
      <p class="document-instruction-fallback__note">{props.notice.note}</p>
    </section>
  );
}

/** Where a product card's facts come from, for the small «Источник» line at the end of the screen. */
function productSourceNames(product: MedicationProduct): readonly string[] {
  return [
    ...(product.sourceKind === 'esklp' ? ['ЕСКЛП'] : []),
    ...(product.grlsRegistrationDocumentId ||
    (product.instructionDocumentId &&
      !product.instructionFallback &&
      (product.instructionSourceClass ?? 'grls') === 'grls')
      ? ['ГРЛС']
      : []),
    ...(product.instructionSourceClass === 'manufacturer-site' && !product.instructionFallback
      ? ['Сайт производителя']
      : []),
    ...(product.instructionSourceClass === 'eaeu-sister-register' && !product.instructionFallback
      ? ['Реестр ЕАЭС']
      : []),
    ...(product.supplementalDescription || product.imageReference
      ? (product.supplementalSourceNames ?? [DEFAULT_REFERENCE_SOURCE_NAME])
      : []),
  ];
}

/** «Скачать · 24 МБ» for the group's instruction module, with its progress and error in place. */
function InstructionOfferRow(props: {
  readonly offer: InstructionModuleOffer;
  readonly pending?: boolean | undefined;
  readonly progress?: number | null | undefined;
  readonly error?: string | null | undefined;
  readonly onInstall?: (() => void) | undefined;
}): JSX.Element {
  return (
    <div class="document-medication-product__offer">
      <Button
        type="button"
        variant="secondary"
        class="document-medication-product__offer-button"
        disabled={props.pending ?? false}
        onClick={() => props.onInstall?.()}
      >
        {props.pending
          ? props.progress === null || props.progress === undefined
            ? 'Скачиваем инструкции…'
            : `Скачиваем инструкции · ${Math.floor(props.progress * 100)} %`
          : instructionOfferLabel(props.offer)}
      </Button>
      <span class="module-offer__subtitle">{instructionOfferSubtitle(props.offer)}</span>
      <Show when={props.error}>
        {(message) => (
          <p class="document-medication-product__offer-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
    </div>
  );
}

function MedicationProductPanel(props: {
  readonly product: MedicationProduct;
  readonly currentDocumentId: string;
  readonly openedDocumentId: string;
  readonly mode: MedicationReadingMode;
  readonly onModeChange: (mode: MedicationReadingMode) => void;
  /** The drug header already names the form and strength of a single presentation. */
  readonly formInHeader: boolean;
  /** The quick links already lead to the substance card. */
  readonly substanceLinked: boolean;
  readonly instructionOffer?: InstructionModuleOffer | null | undefined;
  readonly instructionOfferPending?: boolean | undefined;
  readonly instructionOfferProgress?: number | null | undefined;
  readonly instructionOfferError?: string | null | undefined;
  readonly onInstallInstructionModule?: (() => void) | undefined;
}): JSX.Element {
  const choices = () => medicationReadingChoices(props.product, props.openedDocumentId);
  const presentationList = () => (
    <For each={props.product.presentations}>
      {(presentation) => (
        <p class="document-medication-product__presentation">
          {presentation.dosageForm}
          <Show when={presentation.strength}> · {presentation.strength}</Show>
        </p>
      )}
    </For>
  );
  const links = () =>
    [
      props.product.mnnDocumentId && !props.substanceLinked
        ? { id: props.product.mnnDocumentId, label: 'Карточка МНН' }
        : null,
      props.product.grlsRegistrationDocumentId
        ? { id: props.product.grlsRegistrationDocumentId, label: 'Регистрация ГРЛС' }
        : null,
    ].filter(
      (item): item is { readonly id: string; readonly label: string } =>
        // The opened card is the short version: the switch already leads back to it.
        item !== null && item.id !== props.currentDocumentId && item.id !== props.openedDocumentId,
    );

  return (
    <section class="document-medication-product" aria-label="Карточка препарата">
      <div class="document-medication-product__reading">
        <div class="document-medication-product__switch-row">
          <SegmentedControl
            label="Версия текста"
            class="document-medication-product__reading-switch"
            options={choices().options}
            value={props.mode}
            onChange={props.onModeChange}
          />
        </div>
        <Show when={props.instructionOffer ? offerNote(props.instructionOffer) : choices().note}>
          {(note) => <p class="document-medication-product__reading-note">{note()}</p>}
        </Show>
        <Show when={props.instructionOffer}>
          {(offer) => (
            <InstructionOfferRow
              offer={offer()}
              pending={props.instructionOfferPending}
              progress={props.instructionOfferProgress}
              error={props.instructionOfferError}
              onInstall={props.onInstallInstructionModule}
            />
          )}
        </Show>
      </div>
      <Show
        when={props.product.presentations.length > 1}
        fallback={
          <Show when={!props.formInHeader}>
            <div class="document-medication-product__presentations">{presentationList()}</div>
          </Show>
        }
      >
        {/* Several packagings of one form read as noise above the text; they open on demand. */}
        <Disclosure
          variant="inline"
          class="document-medication-product__forms"
          title="Формы выпуска"
          meta={props.product.presentations.length}
        >
          <div class="document-medication-product__presentations">{presentationList()}</div>
        </Disclosure>
      </Show>
      <Show when={links().length > 0}>
        <div class="document-medication-product__links">
          <For each={links()}>
            {(link) => (
              <Button
                type="button"
                variant="secondary"
                class="document-medication-product__link"
                onClick={() => openDocumentOverlay(link.id, null, { preferSummary: true })}
              >
                {link.label}
              </Button>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}

function ClinicalMedicationLinksPanel(props: {
  readonly links: readonly ClinicalMedicationLink[];
}): JSX.Element {
  return (
    <section
      class="document-clinical-medication-links"
      aria-labelledby="document-clinical-medication-links-title"
    >
      <h2
        id="document-clinical-medication-links-title"
        class="document-clinical-medication-links__title"
      >
        Клинические рекомендации
      </h2>
      <div class="document-clinical-medication-links__list">
        <For each={props.links}>
          {(link) => (
            <article class="document-clinical-medication-links__item">
              <Button
                type="button"
                variant="secondary"
                class="document-clinical-medication-links__link"
                onClick={() =>
                  openDocumentOverlay(link.pointerDocumentId, link.sourceAnchor, {
                    preferSummary: true,
                  })
                }
              >
                {link.recommendationTitle}
              </Button>
              <Show when={link.ageGroups.length > 0}>
                <p class="document-clinical-medication-links__population">
                  Популяция: {link.ageGroups.join(', ')}
                </p>
              </Show>
            </article>
          )}
        </For>
      </div>
      <p class="document-clinical-medication-links__source">Источник: клинические рекомендации</p>
    </section>
  );
}

function BriefSkeleton(): JSX.Element {
  return (
    <section class="kr-brief kr-brief--skeleton" aria-busy="true">
      <div class="document-page__status" role="status" aria-label="Загрузка брифа" />
      <div class="kr-brief__skeleton-definition" />
      <div class="kr-briefing-grid">
        <For each={[1, 2, 3, 4, 5]}>{() => <span class="kr-brief__skeleton-circle" />}</For>
      </div>
    </section>
  );
}

export function OfficialDocumentReader(props: OfficialDocumentReaderProps): JSX.Element {
  /** A medication card saves the product (its stable card id), other pages save themselves. */
  const bookmarkItem = (document: MedicalDocument): ItemRefInput => {
    const product = props.medicationProduct;
    return product
      ? {
          kind: 'document',
          id: props.medicationOpenedDocumentId ?? document.id,
          title: product.tradeName,
          documentKind: 'medication',
        }
      : {
          kind: 'document',
          id: document.id,
          title: displayDocumentTitle(document),
          documentKind: searchResultDocumentKind(document),
        };
  };
  const [findState, setFindState] = createSignal<DocumentFindResultState>(emptyFindState);
  const [findOpen, setFindOpen] = createSignal(false);
  const [highlightsOpen, setHighlightsOpen] = createSignal(false);
  const [fullTextPending, setFullTextPending] = createSignal(false);
  const [fullTextProgress, setFullTextProgress] = createSignal<number | null>(null);
  const [fullTextError, setFullTextError] = createSignal<string | null>(null);
  const [mountedSlice, setMountedSlice] = createSignal<{
    readonly versionId: string | undefined;
    readonly count: number;
  }>({ versionId: undefined, count: 0 });
  const [renderStage, setRenderStage] = createSignal<'text' | 'tables' | 'links' | 'graphics'>(
    'text',
  );
  const tablesReady = () => renderStage() !== 'text';
  const linksReady = () => renderStage() === 'links' || renderStage() === 'graphics';
  const graphicsReady = () => renderStage() === 'graphics';
  const renderEdition = createMemo(() => props.document?.versionId);
  let lastStagedDocumentId: string | undefined;
  createEffect(() => {
    const edition = renderEdition();
    const docId = props.document?.id;
    if (!edition) {
      lastStagedDocumentId = undefined;
      setRenderStage('text');
      return;
    }
    // Switching between a substance card and its representative instruction inside the same open
    // reader keeps renderStage ready so top controls never blink through 4 stages a second time.
    if (lastStagedDocumentId !== undefined && renderStage() === 'graphics') {
      lastStagedDocumentId = docId;
      return;
    }
    lastStagedDocumentId = docId;
    setRenderStage('tables');

    let work: number | undefined;
    let resume: (() => void) | undefined;
    let afterPaint: number | undefined;
    const frame = requestAnimationFrame(() => {
      // rAF itself runs before paint; avoid reconciling inline links in that first frame.
      afterPaint = window.setTimeout(() => {
        resume = whenReaderSelectionClears(() => {
          setRenderStage('links');
          work = scheduleIdleWork(() => {
            resume = whenReaderSelectionClears(() => setRenderStage('graphics'));
          }, null);
        });
      }, 0);
    });
    onCleanup(() => {
      cancelAnimationFrame(frame);
      resume?.();
      if (afterPaint !== undefined) window.clearTimeout(afterPaint);
      if (work !== undefined) cancelIdleWork(work);
    });
  });
  let flashTimeout: number | undefined;
  let flashedHeading: HTMLElement | null = null;

  // The contents the PDF printed at its start are shown collapsed, not as the first sections.
  const splitSections = createMemo(() => {
    const document = props.document;
    if (!document) return { sections: [], body: [] } satisfies PrintedContents;
    return splitPrintedContents(visibleReaderSections(document.sections, document.sourceType), {
      titledContents: isClinicalRecommendationSource(document.sourceType),
    });
  });
  const orderedSections = createMemo(() => splitSections().body);
  const printedContentsOpen = (): boolean => {
    const anchor = props.initialAnchor;
    if (!anchor) return false;
    return splitSections().sections.some(
      (section) =>
        section.anchor === anchor || section.chunks.some((chunk) => chunk.anchor === anchor),
    );
  };

  // The place this history entry was left at (back, forward, reload): read once, when the reader
  // is made for the entry. It only counts while the document still has that section.
  const historyEntry = currentHistoryEntry();
  const savedPosition = historyEntry.position ?? null;
  const restoredPosition = createMemo(() =>
    savedPosition && sectionIndexForAnchor(orderedSections(), savedPosition.anchor) >= 0
      ? savedPosition
      : null,
  );

  /** Pages of the text the document carries (known before any section renders): bubble, jumps, contents. */
  const sectionWeights = createMemo(() => orderedSections().map(readerSectionWeight));
  const pageModel = createMemo(() =>
    props.document && !props.openError
      ? buildReaderPageModel(
          orderedSections().map((section, index) => ({
            anchor: section.anchor,
            weight: sectionWeights()[index] ?? 0,
          })),
        )
      : null,
  );

  const initialSliceCount = createMemo(() => {
    const sections = orderedSections();
    if (!props.document || sections.length === 0) return 0;
    const anchorIndex = sectionIndexForAnchor(
      sections,
      restoredPosition()?.anchor ?? props.initialAnchor,
    );
    return firstSliceCount(sectionWeights(), anchorIndex);
  });
  // First slice renders synchronously on the very first frame the document arrives (no empty-paper
  // flash before the idle batch effect runs); idle slices and jumps raise the count for that version.
  const mountedSectionCount = createMemo(() => {
    const sections = orderedSections();
    if (!props.document || sections.length === 0) return 0;
    const slice = mountedSlice();
    const extra = slice.versionId === props.document.versionId ? slice.count : 0;
    return Math.min(sections.length, Math.max(initialSliceCount(), extra));
  });
  const setMountedSectionCount = (count: number): void => {
    setMountedSlice({ versionId: props.document?.versionId, count });
  };
  const visibleSections = createMemo(() => orderedSections().slice(0, mountedSectionCount()));
  // Stable node identities keep Solid's <For> from remounting already-rendered
  // sections on every idle batch append.
  const sectionTreeCache = new WeakMap<MedicalSection, MutableDocumentSectionTree>();
  const visibleSectionTree = createMemo(() =>
    nestDocumentSections(visibleSections(), sectionTreeCache),
  );
  /** `children` is a plain array the tree rebuild replaces: reading the memo first makes callers follow it. */
  const childrenOf = (node: DocumentSectionTree): readonly DocumentSectionTree[] => {
    visibleSectionTree();
    return node.children;
  };
  const sectionsPending = createMemo(
    () => mountedSectionCount() > 0 && mountedSectionCount() < orderedSections().length,
  );
  const sourceTextPending = () => Boolean(props.sourceDocumentPending) || fullTextPending();
  const textPending = () => sectionsPending() || sourceTextPending();
  // Text is the foreground task. Expensive per-chunk links and graphics can follow once the
  // source is mounted; let the person read rather than compete for the same idle callbacks.
  const observeViewportWork = createReaderViewportWork(sectionsPending);

  createEffect(() => {
    const sections = orderedSections();
    const document = props.document;
    if (!document || sections.length === 0) {
      return;
    }

    // The first slice is already mounted synchronously via `initialSliceCount()`; append the rest
    // in idle slices of a few pages without touching the DOM when everything already fits.
    const weights = sectionWeights();
    const initialCount = initialSliceCount();
    if (initialCount >= sections.length) return;

    let cancelled = false;
    let count = initialCount;
    let idleHandle: number | undefined;
    let deferTimer: number | undefined;
    let scrollQuietUntil = 0;
    let sliceDueAt: number | undefined;
    // Idle callbacks alone can starve forever on a busy WebView. Bound the wait for one slice,
    // not a whole document, and retain the deadline across callbacks that offer too little time.
    const maxSliceWaitMs = 100;

    // Never force-mount extra sections while the user is actively scrolling: forcing idle batches
    // every 100 ms mid-scroll caused 150–300 ms frames and 46% dropped refreshes at 120 Hz.
    const onActiveScroll = (): void => {
      scrollQuietUntil = performance.now() + 200;
    };
    window.addEventListener('scroll', onActiveScroll, { capture: true, passive: true });

    const scheduleNext = (): void => {
      if (
        cancelled ||
        count >= sections.length ||
        idleHandle !== undefined ||
        deferTimer !== undefined ||
        window.document.hidden ||
        hasActiveReaderSelection()
      )
        return;
      const waitMs = scrollQuietUntil - performance.now();
      if (waitMs > 0) {
        deferTimer = window.setTimeout(() => {
          deferTimer = undefined;
          scheduleNext();
        }, Math.ceil(waitMs));
        return;
      }
      sliceDueAt ??= performance.now() + maxSliceWaitMs;
      idleHandle = scheduleIdleWork(
        appendBatch,
        Math.max(1, Math.ceil(sliceDueAt - performance.now())),
      );
    };

    const appendBatch = (deadline?: IdleWorkDeadline): void => {
      idleHandle = undefined;
      if (cancelled || window.document.hidden || hasActiveReaderSelection()) return;
      if (performance.now() < scrollQuietUntil) {
        scheduleNext();
        return;
      }
      if (
        deadline &&
        !deadline.didTimeout &&
        deadline.timeRemaining() < 6 &&
        performance.now() < (sliceDueAt ?? 0)
      ) {
        scheduleNext();
        return;
      }
      sliceDueAt = undefined;
      count = nextSliceCount(weights, Math.max(count, mountedSectionCount()));
      setMountedSectionCount(count);
      if (count < sections.length) {
        scheduleNext();
      }
    };

    window.document.addEventListener('selectionchange', scheduleNext);
    window.document.addEventListener('visibilitychange', scheduleNext);
    scheduleNext();
    onCleanup(() => {
      window.document.removeEventListener('selectionchange', scheduleNext);
      window.document.removeEventListener('visibilitychange', scheduleNext);
      cancelled = true;
      window.removeEventListener('scroll', onActiveScroll, true);
      if (deferTimer !== undefined) window.clearTimeout(deferTimer);
      if (idleHandle !== undefined) cancelIdleWork(idleHandle);
    });
  });

  // Drug screen: header, quick links and section index. Only for a trade name or a substance card.
  const isDrugDocument = createMemo(() => {
    const source = props.medicationSource ?? props.document;
    return !!props.medicationProduct || (!!source && isEsklpSubstanceDocument(source));
  });
  const [secondaryDrugReady, setSecondaryDrugReady] = createSignal(false);
  const secondaryDrugDocumentId = createMemo(() => props.document?.id);
  createEffect(() => {
    const documentId = secondaryDrugDocumentId();
    setSecondaryDrugReady(false);
    if (!documentId || !isDrugDocument()) return;
    // The first frame has the source text, not the work of importing and indexing two catalogs.
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setSecondaryDrugReady(true), 0);
    });
    onCleanup(() => {
      cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
    });
  });
  const mfgCountries = useMfgCountries(secondaryDrugReady);
  const fallbackAsset = useSubstanceFallback(secondaryDrugReady);
  const rawDrugSourceProducts = createMemo(() => {
    const source = props.medicationSource ?? props.document;
    if (!source || !isEsklpSubstanceDocument(source)) return [];
    const index = instructionIndexFromSummaries(props.availableDocuments ?? []);
    return parseEsklpMedicationProducts(
      source,
      index,
      instructionSourceClassIndexFromSummaries(props.availableDocuments ?? []),
    );
  });
  const drugSourceProducts = createMemo(() => {
    const products = rawDrugSourceProducts();
    const asset = fallbackAsset();
    return asset
      ? applyInstructionFallbacks(
          products,
          asset,
          instructionIndexFromSummaries(props.availableDocuments ?? []),
        )
      : products;
  });
  const drugScreen = createMemo(() => {
    const document = props.document;
    if (!document) return null;
    return buildDrugScreen({
      mfgCountries: mfgCountries(),
      source: props.medicationSource ?? document,
      document,
      product: props.medicationProduct,
      sourceProducts: drugSourceProducts(),
      supplements: props.drugSupplements ?? props.supplementalPanels ?? [],
      documentTitle: (documentId) => {
        const source = props.availableDocuments?.find((item) => item.id === documentId);
        return source ? displayDocumentTitle(source) : undefined;
      },
    });
  });
  // A drug card whose set is not installed: the pointer names the ЕСКЛП card, and the comparison
  // index that ships with the app holds that card's ATC codes.
  const medicationPointerSlug = createMemo(() => {
    const target = parseModulePointerMetadata(props.document?.metadata)?.targetDocumentId;
    return target ? esklpCardSlug(target) : null;
  });

  const isMedicationDocument = createMemo(() =>
    Boolean(
      drugScreen() ||
        medicationPointerSlug() ||
        props.document?.sourceType === 'allmed_reference' ||
        props.document?.sourceType === 'official_drug_instruction',
    ),
  );
  // Non-suspending async hydration: reading `drugCodebook()` must never suspend the host's
  // `<Suspense fallback={<PageSkeleton variant="reader" />}>` and blink the already-rendered reader.
  const [codebookPending, setCodebookPending] = createSignal(false);
  const [drugCodebook, setDrugCodebook] =
    createSignal<Awaited<ReturnType<typeof loadDrugCodebook>>>(null);
  createEffect(() => {
    setCodebookPending(false);
    if (!isMedicationDocument()) {
      setDrugCodebook(null);
      return;
    }
    if (drugCodebook()) return;
    const cached = peekDrugCodebook();
    if (cached) {
      setDrugCodebook(cached);
      return;
    }
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    setCodebookPending(true);
    void loadDrugCodebook().then(
      (loaded) => {
        if (cancelled) return;
        setCodebookPending(false);
        if (loaded) setDrugCodebook(loaded);
      },
      (cause: unknown) => {
        if (!cancelled) setCodebookPending(false);
        console.warn('Не удалось загрузить справочник препаратов.', cause);
      },
    );
  });
  const compiledDrug = createMemo(() => {
    const loaded = drugCodebook();
    const doc = props.document;
    if (!loaded || !doc) return null;
    const pointerTradeNames =
      doc.sourceType === 'core_catalog_pointer'
        ? doc.sections
            .flatMap((section) => section.chunks)
            .flatMap((chunk) =>
              Array.from(chunk.originalText.matchAll(/ТН:\s*([^;\n]+)/gu), (match) =>
                match[1]?.trim(),
              ),
            )
            .filter((name): name is string => Boolean(name))
        : [];
    return lookupCompiledDrug(
      loaded,
      [
        medicationPointerSlug(),
        textOf(props.medicationSource?.metadata['standardizedInn']),
        textOf(props.medicationSource?.metadata['inn']),
        textOf(doc.metadata['standardizedInn']),
        textOf(doc.metadata['inn']),
        drugScreen()?.links.substance?.label,
        props.medicationProduct?.inn,
        props.medicationProduct?.tradeName,
        props.highlightedTradeName,
        ...pointerTradeNames,
        drugScreen()?.header.title,
        displayDocumentTitle(doc),
      ],
      doc.id,
    );
  });
  const compiledTextbookGroups = createMemo(() => {
    const loaded = drugCodebook();
    const drug = compiledDrug();
    return loaded && drug ? decodeTextbookGroups(drug, loaded.pack.dict) : [];
  });
  const [headerAtcOpen, setHeaderAtcOpen] = createSignal(false);
  const [headerAtcCode, setHeaderAtcCode] = createSignal<DrugAtcCode | undefined>();
  const [headerImageUrl, setHeaderImageUrl] = createSignal<string | null>(null);

  const isClinicalRecommendationDoc = createMemo(() => {
    const doc = props.document;
    if (!doc) return false;
    if (
      doc.sourceType === 'clinical_recommendation' ||
      doc.sourceType === 'clinical_recommendation_summary' ||
      doc.id.startsWith('kr.rf.')
    ) {
      return true;
    }
    const target = parseModulePointerMetadata(doc.metadata)?.targetDocumentId;
    return Boolean(target?.startsWith('kr.rf.'));
  });
  const krOfficialId = createMemo((): string | null => {
    const doc = props.document;
    if (!doc || !isClinicalRecommendationDoc()) return null;
    const target = parseModulePointerMetadata(doc.metadata)?.targetDocumentId ?? doc.id;
    return (
      /^kr\.rf\.(\d+(?:_\d+)?)(?:\.|$)/u.exec(target)?.[1] ??
      textOf(doc.metadata['officialClinicalId']) ??
      null
    );
  });
  // Non-suspending async hydration so KR briefings never blink the reader back to a skeleton.
  const [briefFailure, setBriefFailure] = createSignal<string>();
  const [briefAttempt, retryBrief] = createSignal(0);
  const [activeKrBriefing, setActiveKrBriefing] = createSignal<CompiledKrBriefing | null>(null);
  const [krBriefingSettledId, setKrBriefingSettledId] = createSignal<string | null>(null);
  const krBriefingPending = createMemo(() => {
    const id = krOfficialId();
    if (!id) return false;
    if (activeKrBriefing()?.officialId === id) return false;
    if (peekKrBriefing(id) !== undefined) return false;
    return krBriefingSettledId() !== id;
  });
  createEffect(() => {
    briefAttempt();
    setBriefFailure(undefined);
    const id = krOfficialId();
    if (!id) {
      setActiveKrBriefing(null);
      setKrBriefingSettledId(null);
      return;
    }
    const cached = peekKrBriefing(id);
    if (cached !== undefined) {
      setActiveKrBriefing(cached);
      setKrBriefingSettledId(id);
      return;
    }
    setActiveKrBriefing(null);
    setKrBriefingSettledId(null);
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    void loadKrBriefing(id).then(
      (briefing) => {
        if (!cancelled) {
          setActiveKrBriefing(briefing);
          setKrBriefingSettledId(id);
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setBriefFailure(id);
          setKrBriefingSettledId(id);
        }
        console.warn('Не удалось загрузить краткую справку КР.', cause);
      },
    );
  });

  const findUnits = createMemo((): readonly DocumentFindUnit[] => {
    if (!findOpen()) return [];
    const document = props.document;
    if (!document) return [];
    const units: DocumentFindUnit[] = [];
    units.push({
      id: document.id,
      text: drugScreen()?.header.title ?? displayDocumentTitle(document),
    });
    for (const section of orderedSections()) {
      units.push({ id: section.anchor, text: section.title });
      for (const item of resolveDocumentChunkItems(section.chunks)) {
        units.push({
          id: item.chunk.anchor,
          text:
            item.kind === 'rich'
              ? documentRenderBlockSearchText(item.block)
              : readerChunkFindText(
                  item.chunk.originalText,
                  section.title,
                  document.sourceType,
                  // biome-ignore lint/complexity/useLiteralKeys: source spans are optional runtime metadata.
                  item.chunk.metadata?.['sourceSpans'],
                ),
        });
      }
    }
    return units;
  });

  const findSearchable = createMemo(() => {
    const document = props.document;
    return Boolean(
      document &&
        (displayDocumentTitle(document).trim().length > 0 ||
          orderedSections().some(
            (section) => section.title.trim().length > 0 || section.chunks.length > 0,
          )),
    );
  });

  const findMatches = createMemo(() => findState().matches);
  const rangesByUnit = createMemo(() => {
    const map = new Map<string, TextRange[]>();
    for (const match of findMatches()) {
      const existing = map.get(match.unitId) ?? [];
      existing.push({ start: match.start, end: match.end });
      map.set(match.unitId, existing);
    }
    return map;
  });

  const activeMatch = createMemo(() => {
    const state = findState();
    return findMatches()[state.activeIndex];
  });
  let lastScrolledMatchKey = '';
  let cancelFindJump: (() => void) | undefined;

  const bookmark = createReaderBookmark();
  const chrome = useDocumentReaderChrome({
    ...(props.initialAnchor != null && props.initialAnchor !== ''
      ? { initialAnchor: props.initialAnchor }
      : {}),
    sectionSelector: '.document-overlay-section',
    outlineItemAttr: 'data-section-anchor',
    measureFraction: true,
    scrollSpyWhen: () => Boolean(props.document) && orderedSections().length > 0,
    // A jump of the user's is a history step: back returns to the place the reader jumped from.
    onBeforeJump: (anchor, from) => {
      if (anchor !== from) jumps.record(capturePosition());
    },
    onBeforeScrollTo: (anchor) => {
      const sectionIndex = sectionIndexForAnchor(orderedSections(), anchor);
      if (sectionIndex >= mountedSectionCount()) setMountedSectionCount(sectionIndex + 1);
    },
    onScrollTo: (_anchor, section) => {
      // The place a jump landed on goes onto its history entry at once: back and forward right
      // after a jump must find it (the scroll-driven write waits for the page to be still).
      positionDirty = true;
      writePosition();
      const heading = section?.querySelector<HTMLElement>('.document-overlay-section__title');
      if (heading) {
        if (flashTimeout !== undefined) {
          window.clearTimeout(flashTimeout);
          flashedHeading?.classList.remove('document-overlay-section__title--flash');
        }
        heading.classList.add('document-overlay-section__title--flash');
        flashedHeading = heading;
        flashTimeout = window.setTimeout(() => {
          heading.classList.remove('document-overlay-section__title--flash');
          if (flashedHeading === heading) flashedHeading = null;
          flashTimeout = undefined;
        }, 1200);
      }
    },
  });

  createEffect(() => {
    const match = activeMatch();
    const state = findState();
    if (!match || state.loading) {
      if (state.loading) lastScrolledMatchKey = '';
      return;
    }
    const key = `${match.unitId}:${String(match.start)}:${String(state.activeIndex)}`;
    if (key === lastScrolledMatchKey) return;
    lastScrolledMatchKey = key;
    const sectionIndex = sectionIndexForAnchor(orderedSections(), match.unitId);
    if (sectionIndex >= mountedSectionCount()) {
      setMountedSectionCount(sectionIndex + 1);
      lastScrolledMatchKey = '';
      return;
    }
    const unitId = match.unitId;
    const start = match.start;
    // The section is mounted. The jump measures the highlighted word every frame, so late layout
    // changes (sections far above that were only estimated, images) cannot leave it off screen.
    cancelFindJump?.();
    cancelFindJump = jumpReaderTo(
      () =>
        globalThis.document.querySelector<HTMLElement>(
          `[data-document-find-unit="${CSS.escape(unitId)}"][data-document-find-start="${String(start)}"]`,
        ) ?? globalThis.document.getElementById(unitId),
      { align: 'center' },
    );
  });
  onCleanup(() => cancelFindJump?.());

  // The reading position goes onto the history entry (see `state/history-entries.ts`): the section
  // under the reading line and the pixels past its start. It is written only once the reader has
  // reached its starting place, or the first scroll events of a restore would overwrite the place
  // being restored.
  let trackingPosition = false;
  let positionDirty = false;
  const jumps = createReaderJumpHistory({
    ...(historyEntry.layer ? {} : { entryId: historyEntry.id }),
    restore: (position) => {
      cancelRestoreJump?.();
      chrome.cancelJump();
      // The scroll of the restore itself must not be written back as the reader's place: tracking
      // resumes once the place stands still, or at once when the user takes over.
      trackingPosition = false;
      positionDirty = false;
      window.clearTimeout(positionTimer);
      positionTimer = undefined;
      const resume = (): void => {
        trackingPosition = true;
      };
      for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
        window.addEventListener(name, resume, { once: true, passive: true, capture: true });
      }
      chrome.setActiveAnchor(position.anchor);
      cancelRestoreJump = jumpReaderTo(() => globalThis.document.getElementById(position.anchor), {
        align: 'start',
        offset: position.offset,
        onSettled: resume,
      });
    },
  });
  onCleanup(() => jumps.dispose());
  let positionTimer: number | undefined;
  const capturePosition = (): ReaderPosition | null => {
    const anchor = chrome.activeAnchor();
    const section = anchor ? globalThis.document.getElementById(anchor) : null;
    return section ? { anchor, offset: readerOffsetWithin(section) } : null;
  };
  const writePosition = (): void => {
    window.clearTimeout(positionTimer);
    positionTimer = undefined;
    if (!trackingPosition || !positionDirty) return;
    positionDirty = false;
    const position = capturePosition();
    // The reading place goes onto the entry the page is on while it is one of the reader's own
    // (the entry it was made for, or a step of a jump inside the document).
    const entryId = currentHistoryEntry().id;
    if (position && jumps.owns(entryId)) saveReaderPosition(entryId, position);
  };
  const markPositionDirty = (): void => {
    if (!trackingPosition) return;
    positionDirty = true;
    positionTimer ??= window.setTimeout(writePosition, 500);
  };
  const startTrackingPosition = (): void => {
    trackingPosition = true;
  };
  onMount(() => {
    window.addEventListener('scroll', markPositionDirty, { passive: true });
    const unregister = registerReaderPositionFlusher(writePosition);
    onCleanup(() => {
      window.removeEventListener('scroll', markPositionDirty);
      unregister();
      window.clearTimeout(positionTimer);
    });
  });

  // Opening a recommendation teaches the on-device doctor profile its specialty (once per document).
  createEffect(() => {
    const document = props.document;
    if (document) noteRecommendationOpened(document, specialtyLabel);
  });

  // A new text in the same reader (a drug card switching to its instruction, another document) shows
  // the header and the bottom bar right away, from its top: waiting for its first sections kept the
  // previous page's scroll with the controls hidden, so only the loader was left on screen
  // (owner 2026-10-26). An anchor or a restored position is handled below, once sections mount.
  let shownDocumentId: string | undefined;
  createEffect(() => {
    const id = props.document?.id;
    if (!id || id === shownDocumentId) return;
    shownDocumentId = id;
    // Shows the controls now; the reader's next scroll down may hide them again as usual.
    holdReaderChrome(0);
    if (untrack(() => props.initialAnchor ?? restoredPosition())) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    globalThis.document
      .querySelector<HTMLElement>('.document-overlay-paper')
      ?.scrollTo({ top: 0, behavior: 'instant' });
  });

  let initialScrollKey: string | undefined;
  let cancelRestoreJump: (() => void) | undefined;
  onCleanup(() => cancelRestoreJump?.());
  createEffect(() => {
    const document = props.document;
    const anchor = props.initialAnchor;
    if (!document) {
      initialScrollKey = undefined;
      return;
    }
    if (mountedSectionCount() === 0) return;
    const restore = restoredPosition();
    const key = `${document.id}\n${restore ? `${restore.anchor}@${String(restore.offset)}` : (anchor ?? '')}`;
    if (initialScrollKey === key) return;
    if (restore) {
      // Back, forward or a reload: return to the place this entry was left at. Sections far above
      // are only estimated until they render, so the jump measures again until the place stands
      // still; the user taking over ends it, and from then on their reading is what is saved.
      initialScrollKey = key;
      const startOnInput = (): void => startTrackingPosition();
      for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
        window.addEventListener(name, startOnInput, { once: true, passive: true, capture: true });
      }
      cancelRestoreJump?.();
      cancelRestoreJump = jumpReaderTo(() => globalThis.document.getElementById(restore.anchor), {
        align: 'start',
        offset: restore.offset,
        onSettled: startTrackingPosition,
      });
      return;
    }
    // The route mounts before its asynchronous document arrives. Scroll after the target renders,
    // once per document/anchor; later section batches must not reset the reader's position.
    const resolvedAnchor = resolveInitialAnchor(orderedSections(), anchor);
    if (resolvedAnchor) {
      const target = globalThis.document.getElementById(resolvedAnchor);
      if (!target) return;
      initialScrollKey = key;
      const startOnInput = (): void => startTrackingPosition();
      for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
        window.addEventListener(name, startOnInput, { once: true, passive: true, capture: true });
      }
      cancelRestoreJump?.();
      // Keep the anchor aligned even if async briefing panels or earlier sections settle above it.
      cancelRestoreJump = jumpReaderTo(() => globalThis.document.getElementById(resolvedAnchor), {
        align: 'start',
        onSettled: startTrackingPosition,
      });
      return;
    }
    const frame = requestAnimationFrame(() => {
      // A document opened without a place starts at its top, whatever the page before it was
      // scrolled to (the page scrolls, not the paper).
      window.scrollTo({ top: 0, behavior: 'instant' });
      globalThis.document
        .querySelector<HTMLElement>('.document-overlay-paper')
        ?.scrollTo({ top: 0, behavior: 'instant' });
      initialScrollKey = key;
      startTrackingPosition();
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });

  const availableIds = createMemo(
    () => new Set((props.availableDocuments ?? []).map((document) => document.id)),
  );
  const fullTextDocumentId = createMemo(() => {
    const document = props.document;
    if (document?.sourceType !== 'clinical_recommendation_summary') return null;
    const readableId = resolveReadableDocumentId(document.id, availableIds());
    return readableId === document.id ? null : readableId;
  });
  // One index per document list (shared by every document opened from it); this reader's own
  // document family is left out by a view of it, not by rebuilding.
  // A list whose index is not built yet (a document opened before the idle preparation finished,
  // a list that changed after an install) never holds the text back: the text is shown at once and
  // the links join it when the index, built in short steps, is ready.
  const [preparedLinkLists, setPreparedLinkLists] = createSignal(0);
  const documentLinkMatcher = createMemo(() => {
    let active = true;
    let resume: (() => void) | undefined;
    onCleanup(() => {
      active = false;
      resume?.();
    });
    if (!linksReady()) return null;
    const document = props.document;
    if (!document) return null;
    const documents = props.availableDocuments ?? NO_DOCUMENTS;
    preparedLinkLists();
    if (documents.length > 0 && !isDocumentLinkMatcherReady(documents)) {
      void prepareDocumentLinkMatcher(documents).then(
        () => {
          if (active)
            resume = whenReaderSelectionClears(() => setPreparedLinkLists((count) => count + 1));
        },
        (error: unknown) => {
          console.error('Не удалось подготовить ссылки между документами.', error);
        },
      );
      return null;
    }
    return documentLinkMatcherFor(documents, document.id);
  });
  const openBriefReference = (name: string, targetId?: string | null) => {
    if (targetId && props.availableDocuments?.some((document) => document.id === targetId)) {
      openDocumentOverlay(targetId, null, { preferSummary: true });
    } else {
      props.onNavigate(`#/search?q=${encodeURIComponent(name)}`);
    }
  };
  const isClinicalSummary = createMemo(
    () => props.document?.sourceType === 'clinical_recommendation_summary',
  );
  const interactiveTool = createMemo(() => {
    const document = props.document;
    return document ? documentInteractiveToolLink(document.metadata) : undefined;
  });
  const referenceImageResolver = createMemo(() => {
    if (!graphicsReady()) return undefined;
    const document = props.document;
    if (
      !document ||
      (document.sourceType !== 'krasotaimedicina_reference' &&
        document.metadata['sourceKind'] !== 'disease-reference')
    ) {
      return undefined;
    }
    const resolver = getReferenceImageResolver();
    return (documentId: string, source: string) => resolver.resolve(documentId, source);
  });

  // The illustrated reference articles carry their picture as the hero above the title; the same
  // picture inside the text is left out once the hero has it.
  const heroImageDocumentId = createMemo((): string | undefined => {
    const document = props.document;
    if (!document) return undefined;
    if (document.sourceType === 'krasotaimedicina_reference') {
      return isReferenceImageDocumentId(document.id) ? document.id : undefined;
    }
    if (
      document.sourceType === 'core_catalog_pointer' &&
      document.metadata['sourceKind'] === 'disease-reference'
    ) {
      const sourceId = document.metadata['sourceDocumentId'];
      return isReferenceImageDocumentId(sourceId) ? sourceId : undefined;
    }
    return undefined;
  });
  const herbalChapter = createMemo(() =>
    props.document ? readHerbalChapter(props.document) : null,
  );
  const heroPicture = createMemo((): HeroPicture | undefined => {
    const chapter = herbalChapter();
    if (chapter) return herbalHeroPicture(chapter);
    const documentId = heroImageDocumentId();
    if (!documentId) return undefined;
    return {
      key: documentId,
      resolve: () => getReferenceImageResolver().resolveFirst(documentId),
      credit: 'Фото: Красота и медицина',
    };
  });
  const [heroImageSource, setHeroImageSource] = createSignal<string | null>(null);

  const copySectionLink = async (documentId: string, sectionAnchor: string): Promise<void> => {
    const url = buildDocumentSectionLink(documentId, sectionAnchor);
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Скопировано');
    } catch {
      toast.error('Не удалось скопировать ссылку на раздел.');
    }
  };

  const openFullText = async (): Promise<void> => {
    const document = props.document;
    if (!document || fullTextPending()) return;
    setFullTextPending(true);
    setFullTextProgress(null);
    setFullTextError(null);
    try {
      await props.onRequestFullText(document, setFullTextProgress);
    } catch (cause) {
      setFullTextError(
        cause instanceof Error ? cause.message : 'Не удалось загрузить полную рекомендацию.',
      );
    } finally {
      setFullTextPending(false);
      setFullTextProgress(null);
    }
  };
  const fullTextButtonLabel = (): string =>
    formatFullTextDownloadLabel(
      fullTextPending(),
      fullTextProgress(),
      Boolean(fullTextDocumentId()),
    );

  const shareDrug = (header: Parameters<typeof drugShareText>[0]): void => {
    shareText(header.title, drugShareText(header, window.location.href))
      .then((mode) => {
        toast.success(
          mode === 'shared' ? 'Карточка передана.' : 'Карточка скопирована в буфер обмена.',
        );
      })
      .catch((cause: unknown) => {
        // Closing the system share sheet rejects with AbortError; that is not a failure.
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        toast.error('Не удалось поделиться карточкой.');
      });
  };

  // A drug card's own actions live in the header's «⋯» menu next to print, the recipe first
  // (owner 2026-10-20: nothing but the name on the title row).
  const [recipeOpen, setRecipeOpen] = createSignal(false);
  const [infoOpen, setInfoOpen] = createSignal(false);
  const drugComparePath = (): string | null => {
    const screen = drugScreen();
    if (screen?.links.compare) {
      const compare = screen.links.compare;
      return notesDrugComparisonPath(
        [],
        [compare.product ? `${compare.slug}|${compare.product}` : compare.slug],
      );
    }
    const doc = props.document;
    if (!doc) return null;
    if (
      screen ||
      doc.sourceType === 'allmed_reference' ||
      doc.sourceType === 'official_drug_instruction'
    ) {
      const name =
        textOf(doc.metadata['inn']) ??
        props.medicationProduct?.inn ??
        screen?.header.title ??
        displayDocumentTitle(doc);
      return name ? notesDrugComparisonPath([name]) : null;
    }
    return null;
  };

  const drugInteractionsPath = (): string | null => {
    const screen = drugScreen();
    if (screen?.links.compare) {
      return notesDrugInteractionsPath([], [screen.links.compare.slug]);
    }
    const doc = props.document;
    if (!doc) return null;
    if (
      screen ||
      doc.sourceType === 'allmed_reference' ||
      doc.sourceType === 'official_drug_instruction'
    ) {
      const name =
        textOf(doc.metadata['inn']) ??
        props.medicationProduct?.inn ??
        screen?.header.title ??
        displayDocumentTitle(doc);
      return name ? notesDrugInteractionsPath([name]) : null;
    }
    return null;
  };

  const drugMenuActions = (): readonly AppContextMenuAction[] => {
    const screen = drugScreen();
    const comparePath = drugComparePath();
    const interactionsPath = drugInteractionsPath();
    if (!screen && !comparePath && !interactionsPath) return [];
    return [
      ...(screen
        ? [
            {
              id: 'drug-recipe',
              label: 'Рецепт',
              icon: 'prescription' as const,
              testId: 'drug-recipe-button',
              // After the menu has closed and returned focus, or the sheet would close with it.
              onSelect: () => window.setTimeout(() => setRecipeOpen(true), 0),
            },
          ]
        : []),
      ...(comparePath
        ? [
            {
              id: 'drug-compare',
              label: 'Сравнить с…',
              icon: 'text-columns' as const,
              testId: 'drug-compare-link',
              onSelect: () => props.onNavigate(comparePath),
            },
          ]
        : []),
      ...(interactionsPath
        ? [
            {
              id: 'drug-interactions',
              label: 'Взаимодействия…',
              icon: 'arrows-down-up' as const,
              testId: 'drug-interactions-link',
              onSelect: () => props.onNavigate(interactionsPath),
            },
          ]
        : []),
      ...(screen
        ? [
            {
              id: 'drug-share',
              label: 'Поделиться',
              icon: 'share' as const,
              onSelect: () => shareDrug(screen.header),
            },
          ]
        : []),
    ];
  };

  const pageTitle = (): string =>
    props.document
      ? displayDocumentTitle(props.document)
      : (props.pendingTitle ?? props.openError ?? 'Документ');

  return (
    <DocumentReaderChromeShell
      ariaLabel={pageTitle()}
      class="document-page document-overlay page-surface page-grain"
      chrome={chrome}
      searchOpen={findOpen}
      trail={props.trail}
      onNavigate={props.onNavigate}
      breadcrumbs={
        <Show when={props.trail}>
          {(currentTrail) => (
            <DocumentCrumbs
              trail={currentTrail()}
              onNavigate={props.onNavigate}
              pageTitle={props.document ? pageTitle() : null}
            />
          )}
        </Show>
      }
      headerSearchSlot={
        <Show when={props.document}>
          <DocumentFindBar
            units={findUnits}
            disabled={!findSearchable()}
            onOpenChange={setFindOpen}
            onResult={(next) => {
              setFindState((current) => {
                if (
                  !next.query.trim() &&
                  !current.query.trim() &&
                  !next.loading &&
                  !current.loading &&
                  next.matches.length === 0 &&
                  current.matches.length === 0
                ) {
                  return current;
                }
                return next;
              });
            }}
          />
        </Show>
      }
      printButton={
        <Show when={props.document}>
          {(documentValue) => (
            <div class="document-page__reader-actions">
              <ReaderActionsMenu
                bookmark={bookmark}
                bookmarkItem={bookmarkItem(documentValue())}
                actions={[
                  ...drugMenuActions(),
                  {
                    id: 'print',
                    label: 'Печать',
                    icon: 'printer',
                    onSelect: () => {
                      if (!printDocument(documentValue())) {
                        toast.error('Не удалось открыть окно печати.');
                      }
                    },
                  },
                  {
                    id: 'info',
                    label: 'Информация',
                    icon: 'info',
                    testId: 'document-info',
                    onSelect: () => window.setTimeout(() => setInfoOpen(true), 0),
                  },
                  {
                    id: 'highlights',
                    label: isClinicalRecommendationSource(documentValue().sourceType)
                      ? 'Заметки и выделения'
                      : 'Заметка по документу',
                    icon: isClinicalRecommendationSource(documentValue().sourceType)
                      ? ('highlighter' as const)
                      : ('note-pencil' as const),
                    onSelect: () => setHighlightsOpen(true),
                  },
                ]}
              />
            </div>
          )}
        </Show>
      }
      bodyError={
        <Show when={props.openError}>
          {(message) => (
            <div class="document-page__error">
              <Show
                when={message() !== 'Документ не найден.' && props.onRetryOpen}
                fallback={
                  <NotFoundState
                    title={
                      message() === 'Документ не найден.'
                        ? 'Документ не найден'
                        : 'Документ не открылся'
                    }
                    text={
                      message() === 'Документ не найден.'
                        ? 'Ссылка повреждена или документа нет на этом устройстве.'
                        : message()
                    }
                    onSearch={() => props.onNavigate('#/search')}
                  />
                }
              >
                <CalmError
                  embedded
                  title="Документ не открылся"
                  detail={message()}
                  onAction={props.onRetryOpen}
                />
              </Show>
            </div>
          )}
        </Show>
      }
      bodyPrefix={
        <Show
          when={
            !props.openError &&
            (props.document
              ? textPending() || !graphicsReady() || codebookPending() || krBriefingPending()
              : !props.modulePointer)
          }
        >
          <Show
            when={props.document && !sourceTextPending() && (sectionsPending() || !graphicsReady())}
            fallback={
              <progress
                class="document-page__loading-progress"
                aria-label={
                  !props.document || sourceTextPending()
                    ? 'Загрузка текста документа'
                    : codebookPending()
                      ? 'Загрузка сведений о препарате'
                      : 'Загрузка брифа'
                }
              />
            }
          >
            <progress
              class="document-page__loading-progress"
              aria-label={
                sectionsPending()
                  ? 'Загрузка текста документа'
                  : 'Подготовка таблиц, ссылок и иллюстраций'
              }
              value={
                mountedSectionCount() +
                (graphicsReady() ? 3 : linksReady() ? 2 : tablesReady() ? 1 : 0)
              }
              max={orderedSections().length + 3}
            />
          </Show>
        </Show>
      }
      showLayout={Boolean(props.document) && !props.openError}
      outlineEnabled={
        !props.document || Boolean(props.sourceDocumentPending) || orderedSections().length > 1
      }
      pages={pageModel}
      loadingBody={
        <>
          <Show when={!props.document && !props.openError && props.modulePointer}>
            <article class="document-overlay-paper">
              <h1 class="document-overlay-paper__title">{pageTitle()}</h1>
              <DocumentModulePointer {...props} />
            </article>
          </Show>
          <Show when={!props.document && !props.openError && !props.modulePointer}>
            <div
              class="document-page__loading"
              role="status"
              aria-live="polite"
              aria-label="Загрузка страницы"
            >
              <PageSkeletonBody />
            </div>
          </Show>
        </>
      }
      outlineSearchSlot={
        <Show when={props.document}>
          <p class="document-overlay-outline-label">Оглавление</p>
        </Show>
      }
      outlineNav={
        <Show
          when={props.document && !(props.sourceDocumentPending && orderedSections().length === 0)}
          fallback={
            <Show when={!props.openError && !props.modulePointer}>
              <PageSkeletonOutline />
            </Show>
          }
        >
          <For each={orderedSections()}>
            {(section) => {
              const headingTag = documentSectionHeadingTag(section.depth);
              return (
                <button
                  type="button"
                  data-section-anchor={section.anchor}
                  class={`document-overlay-outline-section-button document-overlay-outline-section-button--${headingTag}`}
                  classList={{
                    'document-overlay-outline-section-button--active':
                      chrome.activeAnchor() === section.anchor,
                  }}
                  aria-current={chrome.activeAnchor() === section.anchor ? 'location' : undefined}
                  onClick={() => chrome.scrollTo(section.anchor)}
                >
                  <span class="document-overlay-outline-section-button__label">
                    {presentReaderSectionTitle(section.title)}
                  </span>
                  <Show when={pageModel()}>
                    {(model) => (
                      <span
                        class="document-overlay-outline-section-button__page"
                        classList={{
                          'document-overlay-outline-section-button__page--active':
                            chrome.activeAnchor() === section.anchor,
                        }}
                      >
                        {readerPageOfAnchor(model(), section.anchor)}
                      </span>
                    )}
                  </Show>
                </button>
              );
            }}
          </For>
        </Show>
      }
      content={
        <article ref={chrome.setPaper} class="document-overlay-paper">
          <Show when={props.document}>
            {(documentValue) => (
              <>
                <Show when={!isClinicalRecommendationSource(documentValue().sourceType)}>
                  <ReaderSelectionLookup
                    surface={() =>
                      globalThis.document.querySelector<HTMLElement>('.document-overlay-paper') ??
                      undefined
                    }
                  />
                </Show>
                <Show when={isClinicalRecommendationSource(documentValue().sourceType)}>
                  <UserDocumentHighlights
                    documentId={documentValue().id}
                    surface={() =>
                      globalThis.document.querySelector<HTMLElement>('.document-overlay-paper') ??
                      undefined
                    }
                    containers={OFFICIAL_DOCUMENT_HIGHLIGHT_CONTAINERS}
                    ready={mountedSectionCount() > 0 && !sectionsPending()}
                    predecessorDocumentIds={earlierEditionDocumentIds(documentValue())}
                  />
                </Show>
                <Show when={highlightsOpen()}>
                  <Suspense>
                    <DocumentHighlightsSheet
                      documentId={documentValue().id}
                      open={highlightsOpen()}
                      onClose={() => setHighlightsOpen(false)}
                      onJump={(item) => chrome.scrollTo(item.pageAnchor)}
                      onOpenEarlier={(documentId) => openDocumentOverlay(documentId, null)}
                    />
                  </Suspense>
                </Show>
                <Show
                  when={drugScreen()}
                  fallback={
                    <>
                      <ReaderHero
                        picture={heroPicture()}
                        graphicsReady={graphicsReady()}
                        onSource={setHeroImageSource}
                      >
                        <ReaderTitleRow
                          aside={
                            <Show
                              when={
                                graphicsReady() &&
                                documentValue().sourceType === 'official_drug_instruction'
                              }
                            >
                              <DrugCompoundAside
                                screen={null}
                                inn={textOf(documentValue().metadata['inn'])}
                              />
                            </Show>
                          }
                        >
                          <h1
                            class="document-overlay-paper__title"
                            classList={{
                              'document-overlay-paper__title--pointer': Boolean(
                                props.modulePointer,
                              ),
                            }}
                          >
                            <QueryHighlightedText
                              text={displayDocumentTitle(documentValue())}
                              query={findState().query}
                              exact={findState().mode === 'exact'}
                              fuzzy={findState().mode === 'similar'}
                              ranges={rangesForFindUnit(
                                rangesByUnit(),
                                documentValue().id,
                                findState().query,
                              )}
                              unitId={documentValue().id}
                              activeStart={
                                activeMatch()?.unitId === documentValue().id
                                  ? activeMatch()?.start
                                  : undefined
                              }
                              matchClass="document-overlay-match"
                            />
                          </h1>
                        </ReaderTitleRow>
                        <Show when={readerMetaParts(documentValue()).length > 0}>
                          <p class="document-overlay-paper__meta">
                            {readerMetaParts(documentValue()).join(' · ')}
                          </p>
                        </Show>
                      </ReaderHero>
                      <SameTitleDocuments
                        document={documentValue()}
                        documents={props.availableDocuments ?? NO_DOCUMENTS}
                      />
                      <Show when={medicationPointerSlug()}>
                        {(slug) => (
                          <Suspense>
                            <DrugIndexAtc slug={slug()} />
                          </Suspense>
                        )}
                      </Show>
                      <Show when={herbalChapter()}>
                        {(chapter) => (
                          <Suspense>
                            <HerbalChapterPanel chapter={chapter()} />
                          </Suspense>
                        )}
                      </Show>
                      <header class="document-overlay-paper__header">
                        <Show when={displayDocumentSubtitle(documentValue())}>
                          {(subtitle) => <p class="document-overlay-lead">{subtitle()}</p>}
                        </Show>
                        <Show when={!isIcd11Document(documentValue()) && tablesReady()}>
                          <Suspense>
                            <Show when={!activeKrBriefing() && !krBriefingPending()}>
                              <Icd10ToIcd11Panel
                                document={documentValue()}
                                onContentChanged={props.onContentChanged}
                              />
                              <SickLeavePanel document={documentValue()} />
                            </Show>
                          </Suspense>
                        </Show>
                        <Show when={props.editionNotice}>
                          {(notice) => (
                            <ClinicalEditionNoticeLine
                              notice={notice()}
                              pending={props.editionPending ?? false}
                              progress={props.editionProgress ?? null}
                              error={props.editionError ?? null}
                              onOpen={(target) => props.onOpenEdition?.(target)}
                            />
                          )}
                        </Show>
                        <Show when={fullTextError()}>
                          {(message) => (
                            <p class="document-overlay-full-text-error" role="alert">
                              {message()}
                            </p>
                          )}
                        </Show>
                        <Show when={isClinicalSummary() && !fullTextDocumentId()}>
                          <p class="document-overlay-summary-note">
                            Это краткая выжимка. Полная рекомендация загрузится и откроется здесь.
                          </p>
                        </Show>
                        <DocumentModulePointer
                          {...props}
                          {...(documentValue().sourceType === 'rls_mkb_reference'
                            ? { offerLead: 'Препараты РЛС для этого кода' }
                            : {})}
                        />
                        <div class="document-overlay-paper__actions">
                          <Show when={interactiveTool()}>
                            {(tool) => (
                              <Button
                                type="button"
                                variant="primary"
                                class="document-overlay-action-button document-overlay-action-button--tool"
                                aria-label={`${tool().label}: ${displayDocumentTitle(documentValue())}`}
                                onClick={() => props.onNavigate(tool().href)}
                                icon={
                                  <AppGlyph
                                    name={
                                      tool().kind === 'assessment' ? 'list-checks' : 'calculator'
                                    }
                                    class="document-overlay-action-button__icon"
                                  />
                                }
                              >
                                {tool().label}
                              </Button>
                            )}
                          </Show>
                          <Show when={isClinicalSummary()}>
                            <Button
                              type="button"
                              class="document-overlay-full-text-inline"
                              variant="primary"
                              disabled={fullTextPending()}
                              aria-label={fullTextButtonLabel()}
                              onClick={() => void openFullText()}
                              icon={
                                <AppGlyph
                                  name={fullTextPending() ? 'refresh' : 'download'}
                                  class={`document-overlay-action-button__icon${fullTextPending() ? ' document-overlay-action-button__icon--spin' : ''}`}
                                />
                              }
                            >
                              {fullTextButtonLabel()}
                            </Button>
                          </Show>
                          <Show when={documentValue().sourceType === 'medical_reference'}>
                            <Button
                              type="button"
                              class="document-overlay-action-button"
                              aria-label="Поделиться памяткой"
                              onClick={() => {
                                shareDocument(documentValue())
                                  .then((mode) => {
                                    toast.success(
                                      mode === 'shared'
                                        ? 'Памятка передана.'
                                        : 'Памятка скопирована в буфер обмена.',
                                    );
                                  })
                                  .catch(() => toast.error('Не удалось поделиться памяткой.'));
                              }}
                              icon={
                                <AppGlyph
                                  name="share"
                                  class="document-overlay-action-button__icon"
                                />
                              }
                            >
                              Поделиться
                            </Button>
                          </Show>
                        </div>
                      </header>
                    </>
                  }
                >
                  {(screen) => (
                    <>
                      <DrugScreenHeader
                        header={screen().header}
                        graphicsReady={true}
                        groups={
                          screen().links.groups.length > 0
                            ? screen().links.groups
                            : drugGroupLinks(compiledDrug()?.officialGroups ?? [])
                        }
                        textbookGroups={compiledTextbookGroups()}
                        atcCodes={screen().links.atc}
                        fallbackAtcCode={compiledDrug()?.atc[0]}
                        onOpenGroup={(group) => openMedicationCatalogSearch(group.query)}
                        onOpenAtc={(code) => {
                          setHeaderAtcCode(code);
                          setHeaderAtcOpen(true);
                        }}
                        onImageResolved={setHeaderImageUrl}
                        aside={
                          <DrugCompoundAside
                            screen={screen()}
                            inn={textOf(documentValue().metadata['inn'])}
                          />
                        }
                        downloadOffer={
                          !props.medicationProduct && props.instructionOffer
                            ? {
                                label: instructionOfferLabel(props.instructionOffer),
                                subtitle: instructionOfferSubtitle(props.instructionOffer),
                                pending: props.instructionOfferPending,
                                progress: props.instructionOfferProgress,
                                error: props.instructionOfferError,
                                onInstall: props.onInstallInstructionModule,
                              }
                            : undefined
                        }
                        title={
                          <QueryHighlightedText
                            text={screen().header.title}
                            query={findState().query}
                            exact={findState().mode === 'exact'}
                            fuzzy={findState().mode === 'similar'}
                            ranges={rangesForFindUnit(
                              rangesByUnit(),
                              documentValue().id,
                              findState().query,
                            )}
                            unitId={documentValue().id}
                            activeStart={
                              activeMatch()?.unitId === documentValue().id
                                ? activeMatch()?.start
                                : undefined
                            }
                            matchClass="document-overlay-match"
                          />
                        }
                      />
                      <Suspense>
                        <DrugQuickLinks
                          links={screen().links}
                          compactUnified={true}
                          highlightedTradeName={props.highlightedTradeName}
                          onSelectProduct={(product) => props.onSelectMedicationProduct?.(product)}
                          onOpenSubstance={(link) => {
                            if (link.target.kind === 'substance-card') {
                              props.onSelectMedicationProduct?.(undefined);
                              return;
                            }
                            openDocumentOverlay(link.target.documentId, null, {
                              preferSummary: true,
                            });
                          }}
                          onOpenGroup={(group) => openMedicationCatalogSearch(group.query)}
                        />
                      </Suspense>
                      <Show when={recipeOpen()}>
                        <Suspense>
                          <DrugRecipeSheet
                            core={props.core}
                            drug={{
                              documentIds: [
                                props.medicationOpenedDocumentId,
                                props.medicationSource?.id,
                                parseModulePointerMetadata(props.document?.metadata)
                                  ?.targetDocumentId,
                                documentValue().id,
                              ],
                              names: [
                                drugScreen()?.header.title,
                                props.medicationProduct?.tradeName,
                                displayDocumentTitle(documentValue()),
                              ],
                            }}
                            allmedDocuments={[
                              ...(props.drugSupplements ?? []).map((item) => item.document),
                              ...(props.supplementalPanels ?? []).map((item) => item.document),
                              ...(documentValue().sourceType === 'allmed_reference'
                                ? [documentValue()]
                                : []),
                            ]}
                            open={recipeOpen()}
                            onClose={() => setRecipeOpen(false)}
                          />
                        </Suspense>
                      </Show>
                    </>
                  )}
                </Show>

                <Show when={isMedicationDocument()}>
                  <DrugUnifiedScreen
                    drugName={drugScreen()?.header.title ?? displayDocumentTitle(documentValue())}
                    inn={
                      compiledDrug()?.inn ??
                      textOf(props.medicationSource?.metadata['standardizedInn']) ??
                      textOf(props.medicationSource?.metadata['inn']) ??
                      textOf(documentValue().metadata['standardizedInn']) ??
                      textOf(documentValue().metadata['inn']) ??
                      props.medicationProduct?.inn ??
                      drugScreen()?.header.title ??
                      displayDocumentTitle(documentValue())
                    }
                    document={documentValue()}
                    onReadInstruction={
                      props.medicationProduct?.instructionDocumentId &&
                      props.onMedicationReadingModeChange &&
                      props.medicationReadingMode !== 'instruction'
                        ? () => props.onMedicationReadingModeChange?.('instruction')
                        : undefined
                    }
                    instructionOffer={
                      <Show
                        when={props.instructionOffer}
                        fallback={<DocumentModulePointer {...props} />}
                      >
                        {(offer) => (
                          <InstructionOfferRow
                            offer={offer()}
                            pending={props.instructionOfferPending}
                            progress={props.instructionOfferProgress}
                            error={props.instructionOfferError}
                            onInstall={props.onInstallInstructionModule}
                          />
                        )}
                      </Show>
                    }
                    fullInstructionLoaded={
                      documentValue().sourceType === 'official_drug_instruction' ||
                      (!props.instructionOffer && !props.modulePointer)
                    }
                    compiledDrug={compiledDrug()}
                    dict={drugCodebook()?.pack.dict ?? null}
                    fallbackForms={drugScreen()?.links.forms}
                    relatedProducts={drugScreen()?.links.related}
                    highlightedTradeName={props.highlightedTradeName}
                    clinicalMedicationLinks={props.clinicalMedicationLinks}
                    imageUrl={headerImageUrl()}
                    candidates={[
                      textOf(props.medicationSource?.metadata['inn']),
                      textOf(documentValue().metadata['standardizedInn']),
                      drugScreen()?.links.substance?.label,
                      props.medicationProduct?.tradeName,
                      displayDocumentTitle(documentValue()),
                    ]}
                    onSelectProduct={(product) => props.onSelectMedicationProduct?.(product)}
                    onOpenKr={(krId, sectionId) =>
                      openDocumentOverlay(krId, sectionId ?? null, { preferSummary: true })
                    }
                    onOpenRecommendation={(link) =>
                      openDocumentOverlay(link.pointerDocumentId, link.sourceAnchor, {
                        preferSummary: true,
                      })
                    }
                    onOpenIcd={(code) => {
                      const normalizedId = `rls.mkb.node.${code.toLowerCase().replaceAll('.', '-')}`;
                      const known = props.availableDocuments?.find((d) => d.id === normalizedId);
                      if (known) {
                        openDocumentOverlay(known.id, null, { preferSummary: true });
                      } else {
                        props.onNavigate(`#/search?q=${encodeURIComponent(code)}`);
                      }
                    }}
                    onCompare={
                      drugComparePath()
                        ? () => {
                            const path = drugComparePath();
                            if (path) props.onNavigate(path);
                          }
                        : undefined
                    }
                    onInteractions={
                      drugInteractionsPath()
                        ? () => {
                            const path = drugInteractionsPath();
                            if (path) props.onNavigate(path);
                          }
                        : undefined
                    }
                    onJumpToAnchor={(anchor) => chrome.scrollTo(anchor)}
                  />
                </Show>

                <Show when={drugScreen()}>
                  <>
                    <Show when={!props.medicationProduct && props.substanceInstructionProduct}>
                      {(product) => (
                        <p class="drug-instruction-of" data-testid="drug-instruction-of">
                          Инструкция:{' '}
                          <button
                            type="button"
                            class="drug-link"
                            onClick={() => props.onSelectMedicationProduct?.(product())}
                          >
                            {displayDrugName(product().tradeName)}
                          </button>
                          <Show when={product().holder ?? product().manufacturer}>
                            {(holder) => (
                              <span class="drug-instruction-of__holder"> · {holder()}</span>
                            )}
                          </Show>
                        </p>
                      )}
                    </Show>
                  </>
                </Show>

                <Show when={tablesReady()}>
                  <Suspense>
                    <RlsMedicationPackagingPanel document={documentValue()} />
                  </Suspense>
                </Show>

                <Suspense>
                  <AtcCodeSheet
                    code={headerAtcCode()}
                    focus="main"
                    open={headerAtcOpen()}
                    onClose={() => setHeaderAtcOpen(false)}
                  />
                </Suspense>

                <Show
                  when={activeKrBriefing()}
                  fallback={
                    <>
                      <Show when={briefFailure() && briefFailure() === krOfficialId()}>
                        <Button onClick={() => retryBrief((n) => n + 1)}>
                          Бриф не загрузился · Повторить
                        </Button>
                      </Show>
                      <Show when={krBriefingPending()}>
                        <BriefSkeleton />
                      </Show>
                    </>
                  }
                >
                  {(briefing) => (
                    <Suspense fallback={<BriefSkeleton />}>
                      <KrBriefingPanel
                        briefing={briefing()}
                        availableDocuments={props.availableDocuments}
                        sections={orderedSections()}
                        renderText={(text) => (
                          <DocumentText
                            text={text}
                            core={props.core}
                            documentLinkMatcher={documentLinkMatcher() ?? undefined}
                            onDocumentLink={(id) =>
                              openDocumentOverlay(id, null, { preferSummary: true })
                            }
                          />
                        )}
                        onOpenSource={(anchor) => chrome.scrollTo(anchor)}
                        onClassificationSource={(() => {
                          const source = briefing().schemeSections?.find(
                            (section) => section.stage === 'classification',
                          );
                          const anchor = source
                            ? findKrSchemeSection(orderedSections(), source.sourceTitle)?.anchor
                            : undefined;
                          return anchor ? () => chrome.scrollTo(anchor) : undefined;
                        })()}
                        onOpenDrug={openBriefReference}
                        onOpenIcd={(code) => {
                          const normalizedId = `rls.mkb.node.${code.toLowerCase().replaceAll('.', '-')}`;
                          const known = props.availableDocuments?.find(
                            (d) => d.id === normalizedId,
                          );
                          if (known) {
                            openDocumentOverlay(known.id, null, { preferSummary: true });
                          } else {
                            props.onNavigate(`#/search?q=${encodeURIComponent(code)}`);
                          }
                        }}
                      />
                    </Suspense>
                  )}
                </Show>

                <Show when={isIcd11Document(documentValue())}>
                  <Suspense>
                    <Icd11CardPanel document={documentValue()} />
                  </Suspense>
                </Show>

                <Show when={props.medicationProduct}>
                  {(product) => (
                    <MedicationProductPanel
                      product={product()}
                      currentDocumentId={documentValue().id}
                      openedDocumentId={props.medicationOpenedDocumentId ?? documentValue().id}
                      mode={props.medicationReadingMode ?? 'short'}
                      onModeChange={(mode) => props.onMedicationReadingModeChange?.(mode)}
                      formInHeader={drugScreen()?.header.formInMeta ?? false}
                      substanceLinked={drugScreen()?.links.substance != null}
                      instructionOffer={props.instructionOffer}
                      instructionOfferPending={props.instructionOfferPending}
                      instructionOfferProgress={props.instructionOfferProgress}
                      instructionOfferError={props.instructionOfferError}
                      onInstallInstructionModule={props.onInstallInstructionModule}
                    />
                  )}
                </Show>

                <Show when={(props.supplementalPanels?.length ?? 0) > 0}>
                  <section
                    class="document-allmed-supplements"
                    aria-labelledby="document-allmed-supplements-title"
                  >
                    <h2
                      id="document-allmed-supplements-title"
                      class="document-allmed-supplements__title"
                    >
                      Справочные материалы {supplementSourceLabel(props.supplementalPanels ?? [])}
                    </h2>
                    <Show
                      when={
                        props.medicationProduct && !props.medicationProduct.instructionDocumentId
                      }
                    >
                      <p class="document-allmed-supplements__plaque" role="note">
                        {instructionUnavailableNotice(
                          supplementSourceLabel(props.supplementalPanels ?? []),
                        )}
                      </p>
                    </Show>
                    <p class="document-allmed-supplements__notice">
                      {supplementNotice(props.supplementalPanels ?? [])}
                    </p>
                    <div class="document-allmed-supplements__list">
                      <For each={props.supplementalPanels ?? []}>
                        {(supplement, index) => (
                          <AllmedSupplementPanel
                            supplement={supplement}
                            defaultOpen={index() === 0}
                            graphicsReady={graphicsReady()}
                          />
                        )}
                      </For>
                    </div>
                  </section>
                </Show>

                <Show when={(props.clinicalMedicationLinks?.length ?? 0) > 0}>
                  <ClinicalMedicationLinksPanel links={props.clinicalMedicationLinks ?? []} />
                </Show>

                <Show
                  when={
                    props.medicationProduct?.instructionFallback &&
                    props.medicationProduct.instructionDocumentId === documentValue().id
                      ? props.medicationProduct.instructionFallback
                      : null
                  }
                >
                  {(source) => <InstructionFallbackPanel notice={fallbackNotice(source())} />}
                </Show>

                <Show
                  when={instructionSourceInfo(
                    documentValue(),
                    props.medicationProduct?.instructionFallback?.registrationNumber ??
                      props.medicationProduct?.registrationNumber,
                  )}
                >
                  {(info) => <InstructionSourcePanel info={info()} compact={!!drugScreen()} />}
                </Show>

                <ReaderSectionPath />

                <Show when={splitSections().sections.length > 0}>
                  <PrintedContentsBlock
                    sections={splitSections().sections}
                    defaultOpen={printedContentsOpen()}
                  />
                </Show>

                <For each={visibleSectionTree()}>
                  {(node) => {
                    const renderSection = (treeNode: typeof node): JSX.Element => {
                      const section = treeNode.section;
                      const state = () => findState();
                      const currentMatch = () => activeMatch();
                      const headingTag = documentSectionHeadingTag(section.depth);
                      return (
                        <section
                          class="document-overlay-section"
                          classList={{
                            'document-overlay-section--active':
                              chrome.activeAnchor() === section.anchor,
                            'document-overlay-section--administrative': isAdministrativeSection(
                              section,
                              documentValue().sourceType,
                            ),
                            // Holds subsections: never skipped as a whole (see the CSS).
                            'document-overlay-section--container': childrenOf(treeNode).length > 0,
                          }}
                          id={section.anchor}
                        >
                          <Dynamic
                            component={headingTag}
                            class={`document-overlay-section__title document-overlay-section__title--${headingTag} document-overlay-section__title--copy`}
                            classList={{
                              'document-overlay-section__title--active':
                                chrome.activeAnchor() === section.anchor,
                            }}
                            tabIndex={0}
                            role="button"
                            aria-label={`Скопировать ссылку на раздел «${section.title}»`}
                            onClick={() => {
                              if (!hasActiveReaderSelection())
                                void copySectionLink(documentValue().id, section.anchor);
                            }}
                            onKeyDown={(event: KeyboardEvent) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                void copySectionLink(documentValue().id, section.anchor);
                              }
                            }}
                          >
                            <QueryHighlightedText
                              text={presentReaderSectionTitle(section.title)}
                              query={state().query}
                              exact={state().mode === 'exact'}
                              fuzzy={state().mode === 'similar'}
                              ranges={rangesForFindUnit(
                                rangesByUnit(),
                                section.anchor,
                                state().query,
                              )}
                              unitId={section.anchor}
                              activeStart={
                                currentMatch()?.unitId === section.anchor
                                  ? currentMatch()?.start
                                  : undefined
                              }
                              matchClass="document-overlay-match"
                            />
                          </Dynamic>
                          <Show
                            when={
                              section.sectionType === 'composition' &&
                              documentValue().sourceType === 'official_drug_instruction'
                            }
                          >
                            <CompositionComponents
                              text={section.chunks.map((chunk) => chunk.originalText).join('\n\n')}
                            />
                          </Show>
                          <For each={resolveDocumentChunkItems(section.chunks)}>
                            {(item) => {
                              const [nearby, setNearby] = createSignal(false);
                              const observeChunk = (element: HTMLDivElement): void => {
                                createEffect(() => {
                                  const allowed =
                                    item.kind === 'rich'
                                      ? item.block.kind === 'image' && graphicsReady()
                                      : linksReady();
                                  if (allowed)
                                    onCleanup(observeViewportWork(element, () => setNearby(true)));
                                });
                              };
                              const activeStart = () =>
                                currentMatch()?.unitId === item.chunk.anchor
                                  ? currentMatch()?.start
                                  : undefined;
                              // Catalogue cards and registry dumps are shown in reader words; the
                              // find units are built from the same shown text, so its offsets fit.
                              const shownText = () =>
                                presentReaderChunkText(
                                  item.chunk.originalText,
                                  section.title,
                                  documentValue().sourceType,
                                );
                              return (
                                <Show
                                  when={item.kind === 'rich' ? item.block : undefined}
                                  fallback={
                                    <div
                                      ref={observeChunk}
                                      id={item.chunk.anchor}
                                      class="document-text-chunk"
                                      classList={{
                                        'document-initial-anchor':
                                          props.initialAnchor === item.chunk.anchor,
                                      }}
                                    >
                                      <DocumentText
                                        text={shownText()}
                                        query={state().query}
                                        exactQuery={state().mode === 'exact'}
                                        fuzzyQuery={state().mode === 'similar'}
                                        ranges={rangesForFindUnit(
                                          rangesByUnit(),
                                          item.chunk.anchor,
                                          state().query,
                                        )}
                                        unitId={item.chunk.anchor}
                                        activeStart={activeStart()}
                                        highlightClass="document-overlay-match"
                                        paragraphClass="document-overlay-section__paragraph"
                                        // biome-ignore lint/complexity/useLiteralKeys: source spans are optional runtime metadata.
                                        sourceSpans={item.chunk.metadata?.['sourceSpans']}
                                        tablesReady={tablesReady()}
                                        documentId={documentValue().id}
                                        resolveImage={
                                          nearby() ? referenceImageResolver() : undefined
                                        }
                                        hiddenImageSource={heroImageSource() ?? undefined}
                                        core={props.core}
                                        documentLinkMatcher={
                                          nearby()
                                            ? (documentLinkMatcher() ?? undefined)
                                            : undefined
                                        }
                                        onDocumentLink={(documentId) => {
                                          openDocumentOverlay(documentId, null, {
                                            preferSummary: true,
                                          });
                                        }}
                                      />
                                    </div>
                                  }
                                >
                                  {(block) => (
                                    <div
                                      ref={observeChunk}
                                      id={item.chunk.anchor}
                                      classList={{
                                        'document-rich-block': true,
                                        'document-rich-block--image': block().kind === 'image',
                                        'document-initial-anchor':
                                          props.initialAnchor === item.chunk.anchor,
                                      }}
                                    >
                                      <Show when={block().kind === 'image' || tablesReady()}>
                                        <DocumentRichBlock
                                          block={block()}
                                          imageReady={graphicsReady() && nearby()}
                                          highlight={{
                                            query: state().query,
                                            exact: state().mode === 'exact',
                                            fuzzy: state().mode === 'similar',
                                            matchClass: 'document-overlay-match',
                                            ranges: rangesForFindUnit(
                                              rangesByUnit(),
                                              item.chunk.anchor,
                                              state().query,
                                            ),
                                            unitId: item.chunk.anchor,
                                            activeStart: activeStart(),
                                          }}
                                        />
                                      </Show>
                                    </div>
                                  )}
                                </Show>
                              );
                            }}
                          </For>
                          {/* The cached nodes keep their identity, but `children` is a plain array that the
                              tree rebuild replaces whenever a batch mounts: read the memo so this list
                              follows it (nested sections of a mounted root would never appear otherwise). */}
                          <For each={childrenOf(treeNode)}>{(child) => renderSection(child)}</For>
                        </section>
                      );
                    };
                    return renderSection(node);
                  }}
                </For>
                <Show when={infoOpen()}>
                  <Suspense>
                    <DocumentInfoDialog
                      open={infoOpen()}
                      onClose={() => setInfoOpen(false)}
                      document={documentValue()}
                      referenceSections={registrationReferenceSections(
                        documentValue().sections,
                        documentValue().sourceType,
                      )}
                      instruction={instructionSourceInfo(
                        documentValue(),
                        props.medicationProduct?.instructionFallback?.registrationNumber ??
                          props.medicationProduct?.registrationNumber ??
                          props.substanceInstructionProduct?.registrationNumber,
                      )}
                      {...(drugScreen()
                        ? {
                            drugSources: props.medicationProduct
                              ? productSourceNames(props.medicationProduct)
                              : [],
                            registrations: registrationRows(drugSourceProducts()),
                          }
                        : {})}
                    />
                  </Suspense>
                </Show>
                <Show when={textPending()}>
                  <SkeletonLines
                    class="document-overlay-paper__pending"
                    label={
                      sourceTextPending()
                        ? 'Загружаем текст документа'
                        : 'Загружаем остальные разделы'
                    }
                    lines={3}
                  />
                </Show>
              </>
            )}
          </Show>
        </article>
      }
    />
  );
}
