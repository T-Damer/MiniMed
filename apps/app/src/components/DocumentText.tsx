import { Popover } from '@kobalte/core/popover';
import type { MedicalCore, TextRange } from '@localmed/contracts';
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
} from 'solid-js';

import { toast } from 'solid-sonner';
import { AppGlyph } from '@/components/AppGlyph';
import { externalUrlLabel } from '@/components/external-url-label';
import { segmentTextWithExternalUrls } from '@/components/external-url-segments';
import { QueryHighlightedText } from '@/components/HighlightedText';
import { HorizontalScroller } from '@/components/HorizontalScroller';
import { createLineClamp } from '@/components/line-clamp';
import { useInlinePreviewBounds } from '@/components/useInlinePreviewBounds';
import { findAssessmentBySlug } from '@/features/assessments/assessment-catalog';
import { openAssessment } from '@/features/assessments/assessment-links';
import { assessmentPath } from '@/features/assessments/assessment-routing';
import { openCalculator } from '@/features/calculators/calculator-links';
import { findCalculator } from '@/features/calculators/calculator-registry';
import {
  type LoadedInlineDocumentPreview,
  loadInlineDocumentPreview,
} from '@/features/library/document-inline-preview-load';
import {
  createDocumentLinkMatcher,
  type DocumentLinkMatcher,
  type DocumentLinkPhrase,
  type DocumentLinkPreview,
  type DocumentTextBlock,
  type LinkedTextSegment,
  parseDocumentText,
} from '@/features/library/document-medication-links';
import { DocumentRichBlock, PreviewableImage } from '@/features/library/document-rich-block';
import { documentTextBlockSearchText } from '@/features/library/document-text-search';
import {
  loadMedicationLinkSummary,
  type MedicationLinkSummary,
} from '@/features/library/medication-link-preview';
import { readLinkDefinition } from '@/features/library/navigation-details';
import { hasActiveReaderSelection } from '@/features/library/reader-selection-range';
import { segmentReaderToolLinks } from '@/features/library/reader-tool-links';
import type { ResolvedReferenceImage } from '@/features/library/reference-image-assets';
import { segmentTextWithAtcCodes } from '@/features/medications/atc-text-links';
import { getClinicalTabsEnabled } from '@/state/app-preferences';
import { openClinicalTabInBackground } from '@/state/clinical-tabs';
import { openDocumentOverlay } from '@/state/document-navigation';
import { buildOfficialDocumentHash } from '@/state/document-route';
import { requestFloatingWindow } from '@/state/floating-windows';
import { openExternalUrl } from '@/state/native-system-ui';
import { useHistoryLayer } from '@/state/use-history-layer';

import '@/components/menu-owner.css';
import '@/features/library/document-cells.css';

/** The code sheet of a code met in a text; its chunk loads on the first tap. */
const AtcTextCodeSheet = lazy(() => import('@/features/medications/AtcTextCodeSheet'));

function activateReaderLinkFromKeyboard(
  event: KeyboardEvent & { currentTarget: HTMLSpanElement },
): void {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  event.currentTarget.click();
}

/** A native button is an atomic inline box, breaking native selection at its edges. */
function ReaderInlineTrigger(props: JSX.HTMLAttributes<HTMLSpanElement>): JSX.Element {
  return (
    // biome-ignore lint/a11y/useSemanticElements: keep prose in the same selectable inline formatting context.
    <span {...props} role="button" tabIndex={0} onKeyDown={activateReaderLinkFromKeyboard} />
  );
}

type TextSlice<T extends { readonly value: string }> = T & { readonly offset: number };

function withTextOffsets<T extends { readonly value: string }>(
  segments: readonly T[],
): readonly TextSlice<T>[] {
  let offset = 0;
  return segments.map((segment) => {
    const result = { ...segment, offset };
    offset += segment.value.length;
    return result;
  });
}

type PunctuatedLinkSlice<T extends { readonly value: string }> = TextSlice<T> & {
  readonly opening?: string;
  readonly closing?: string;
};

const LINK_OPENING = /[([«]+$/u;
const LINK_CLOSING = /^(?:[,;:!?…)\]»]|\.(?!\d))+/u;

// An inline button is a line-break opportunity of its own. Keep touching punctuation with it
// while preserving the offsets of the displayed text for find and highlighting.
function withInlineLinkPunctuation<T extends { readonly kind: string; readonly value: string }>(
  segments: readonly T[],
): readonly PunctuatedLinkSlice<T>[] {
  const slices = withTextOffsets(segments);
  if (slices.length < 2) return slices;
  return slices.map((slice, index) => {
    const before = slices[index - 1];
    const after = slices[index + 1];
    if (slice.kind !== 'text') {
      const opening = before?.kind === 'text' ? LINK_OPENING.exec(before.value)?.[0] : undefined;
      const closing = after?.kind === 'text' ? LINK_CLOSING.exec(after.value)?.[0] : undefined;
      return opening || closing
        ? { ...slice, ...(opening && { opening }), ...(closing && { closing }) }
        : slice;
    }
    const start =
      before && before.kind !== 'text' ? (LINK_CLOSING.exec(slice.value)?.[0].length ?? 0) : 0;
    const end =
      after && after.kind !== 'text' ? (LINK_OPENING.exec(slice.value)?.[0].length ?? 0) : 0;
    if (!start && !end) return slice;
    return {
      ...slice,
      offset: slice.offset + start,
      value: slice.value.slice(start, slice.value.length - end),
    };
  });
}

function HighlightedLabel(props: {
  readonly text: string;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}): JSX.Element {
  return (
    <span class="document-inline-link__label">
      <QueryHighlightedText
        text={props.text}
        query={props.query ?? ''}
        exact={props.exactQuery}
        fuzzy={props.fuzzyQuery}
        matchClass={props.highlightClass}
        ranges={props.ranges}
        unitId={props.unitId}
        activeStart={props.activeStart}
        rangeOffset={props.rangeOffset}
      />
    </span>
  );
}

function InlineLinkFrame(
  props: Omit<Parameters<typeof HighlightedLabel>[0], 'text'> & {
    readonly opening?: string | undefined;
    readonly closing?: string | undefined;
    readonly closingRangeOffset?: number | undefined;
    readonly children: JSX.Element;
  },
): JSX.Element {
  return (
    <Show when={props.opening || props.closing} fallback={props.children}>
      <span class="document-inline-link-frame">
        <Show when={props.opening}>
          {(opening) => (
            <>
              <QueryHighlightedText
                text={opening()}
                query={props.query ?? ''}
                exact={props.exactQuery}
                fuzzy={props.fuzzyQuery}
                matchClass={props.highlightClass}
                ranges={props.ranges}
                unitId={props.unitId}
                activeStart={props.activeStart}
                rangeOffset={(props.rangeOffset ?? 0) - opening().length}
              />
              {'\u2060'}
            </>
          )}
        </Show>
        {props.children}
        <Show when={props.closing}>
          {(closing) => (
            <>
              {'\u2060'}
              <QueryHighlightedText
                text={closing()}
                query={props.query ?? ''}
                exact={props.exactQuery}
                fuzzy={props.fuzzyQuery}
                matchClass={props.highlightClass}
                ranges={props.ranges}
                unitId={props.unitId}
                activeStart={props.activeStart}
                rangeOffset={props.closingRangeOffset ?? props.rangeOffset ?? 0}
              />
            </>
          )}
        </Show>
      </span>
    </Show>
  );
}

type LinkedDocumentSegment = Extract<LinkedTextSegment, { readonly kind: 'link' }>;

/** Both assets are lazy chunks, fetched on the first drug summary and shared with their tools. */
const MEDICATION_ASSETS = {
  comparisonIndex: () =>
    import('@/features/drug-comparison/comparison-load').then((module) =>
      module.loadComparisonIndex(),
    ),
  atcNames: () =>
    import('@/features/medications/atc-names').then((module) => module.loadAtcNames()),
};

/**
 * A term's definition inside its preview card: four lines with a fade and «Показать полностью» when
 * folding hides three lines or more (`createLineClamp`); a shorter definition shows whole. Some
 * definitions run to hundreds of characters, and the card must stay a glance, not a page.
 */
function ClampedDefinition(props: { readonly text: string; readonly class?: string }): JSX.Element {
  const [element, setElement] = createSignal<HTMLParagraphElement>();
  const clamp = createLineClamp({ element, visibleLines: 4, track: () => props.text });
  return (
    <>
      <p
        ref={setElement}
        class={`document-inline-preview__definition ${props.class ?? ''}`.trim()}
        classList={{
          'document-inline-preview__definition--clamped': clamp.folded(),
          'document-inline-preview__definition--faded': clamp.folded(),
        }}
      >
        {props.text}
      </p>
      <Show when={clamp.foldable()}>
        <button
          type="button"
          class="document-inline-preview__more"
          aria-expanded={clamp.expanded()}
          onClick={() => clamp.toggle()}
        >
          {clamp.expanded() ? 'Свернуть' : 'Показать полностью'}
        </button>
      </Show>
    </>
  );
}

function InlineDefinition(props: {
  readonly core: MedicalCore | undefined;
  readonly definition: DocumentLinkPreview['definition'];
  readonly clamp?: boolean;
}): JSX.Element {
  const [text, setText] = createSignal<string | null>();
  createEffect(() => {
    const definition = props.definition;
    if (typeof definition === 'string') {
      setText(definition);
      return;
    }
    let current = true;
    onCleanup(() => {
      current = false;
    });
    setText(undefined);
    void readLinkDefinition(props.core, definition).then(
      (value) => {
        if (current) setText(value ?? null);
      },
      (cause: unknown) => {
        console.warn(
          'Не удалось загрузить определение.',
          cause instanceof Error ? cause.name : 'unexpected',
        );
        if (current) setText(null);
      },
    );
  });
  return (
    <Show
      when={text()}
      fallback={
        <p class="document-inline-preview__definition" role="status">
          {text() === null ? 'Не удалось открыть определение.' : 'Открываем определение…'}
        </p>
      }
    >
      {(value) => (
        <Show
          when={props.clamp}
          fallback={<p class="document-inline-preview__definition">{value()}</p>}
        >
          <ClampedDefinition text={value()} />
        </Show>
      )}
    </Show>
  );
}

/** The small «open» button beside a source's name in a term's preview card. */
function PreviewOpenButton(props: {
  readonly label: string;
  readonly title?: string | undefined;
  readonly onOpen: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      class="document-inline-preview__open"
      title={props.title ?? props.label}
      aria-label={`Открыть: ${props.label}`}
      onClick={() => props.onOpen()}
    >
      <AppGlyph name="arrow-square-up-right" class="document-inline-preview__open-icon" />
    </button>
  );
}

interface InlineDocumentLinkProps {
  readonly segment: LinkedDocumentSegment;
  readonly onOpen: (documentId: string) => void;
  readonly core?: MedicalCore | undefined;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset: number;
  readonly opening?: string | undefined;
  readonly closing?: string | undefined;
}

/**
 * Mounts only a lightweight button until the user actually taps a link: a long clinical
 * recommendation can hold 100+ inline links, so deferring Kobalte Popover + history-layer wiring
 * until first interaction eliminates eager popover mount cost during reader open and scrolling.
 */
function InlineDocumentLink(props: InlineDocumentLinkProps): JSX.Element {
  const [engaged, setEngaged] = createSignal(false);
  return (
    <Show
      when={engaged()}
      fallback={
        <span class="document-inline-preview">
          <InlineLinkFrame
            {...props}
            closing={props.closing}
            closingRangeOffset={(props.rangeOffset ?? 0) + props.segment.value.length}
          >
            <ReaderInlineTrigger
              class="document-inline-link"
              aria-expanded={false}
              aria-haspopup="dialog"
              onClick={(event) => {
                if (hasActiveReaderSelection()) return;
                event.preventDefault();
                event.stopPropagation();
                setEngaged(true);
              }}
            >
              <HighlightedLabel
                text={props.segment.value}
                query={props.query}
                exactQuery={props.exactQuery}
                fuzzyQuery={props.fuzzyQuery}
                highlightClass={props.highlightClass}
                ranges={props.ranges}
                unitId={props.unitId}
                activeStart={props.activeStart}
                rangeOffset={props.rangeOffset}
              />
            </ReaderInlineTrigger>
          </InlineLinkFrame>
        </span>
      }
    >
      <EngagedInlineDocumentLink {...props} />
    </Show>
  );
}

function EngagedInlineDocumentLink(props: InlineDocumentLinkProps): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [previewCard, setPreviewCard] = createSignal<HTMLElement>();
  const [choice, setChoice] = createSignal('');
  const manyChoices = () => (props.segment.alternatives?.length ?? 0) > 2;
  useInlinePreviewBounds(open, previewCard, () => setOpen(false));
  // Back (the browser's, Android's) closes the preview before the document goes.
  useHistoryLayer(open, () => setOpen(false));

  const [summary, setSummary] = createSignal<MedicationLinkSummary>();
  const [loadedPreview, setLoadedPreview] = createSignal<LoadedInlineDocumentPreview | null>();
  const [previewLoading, setPreviewLoading] = createSignal(false);
  const [previewError, setPreviewError] = createSignal<string>();
  const ambiguous = () => (props.segment.alternatives?.length ?? 0) > 1;
  const choiceLabel = (title: string, source: string | undefined, index: number) => {
    const same = props.segment.alternatives?.filter(
      (item) => item.title.toLocaleLowerCase('ru') === title.toLocaleLowerCase('ru'),
    );
    if (!same || same.length < 2) return title;
    const detail = source?.startsWith(title + ' · ') ? source.slice(title.length + 3) : source;
    return detail &&
      detail !== title &&
      same.filter((item) => item.preview?.source?.label === source).length === 1
      ? detail
      : 'Источник ' + (index + 1);
  };
  const visibleAlternatives = () =>
    manyChoices()
      ? (props.segment.alternatives?.filter((_item, index) => String(index) === choice()) ?? [])
      : (props.segment.alternatives ?? []);
  /** Opens where the definition came from (a section of its source), else the linked document. */
  const openSource = (
    source: { readonly documentId: string; readonly anchor?: string } | undefined,
    documentId: string,
  ): void => {
    setOpen(false);
    if (source)
      openDocumentOverlay(source.documentId, source.anchor ?? null, { preferSummary: true });
    else props.onOpen(documentId);
  };
  const openSourceInBackground = (
    source: { readonly documentId: string; readonly anchor?: string } | undefined,
    documentId: string,
    title: string,
  ): void => {
    const targetId = source?.documentId ?? documentId;
    const hash = buildOfficialDocumentHash(targetId, source?.anchor);
    const { created } = openClinicalTabInBackground({
      kind: 'official',
      documentId: targetId,
      title,
      hash,
    });
    setOpen(false);
    toast(created ? `Открыто в фоне: ${title}` : `Уже открыто во вкладках: ${title}`);
  };
  const openSourceFloating = (
    source: { readonly documentId: string; readonly anchor?: string } | undefined,
    documentId: string,
  ): void => {
    const targetId = source?.documentId ?? documentId;
    const hash = buildOfficialDocumentHash(targetId, source?.anchor);
    setOpen(false);
    requestFloatingWindow(hash, 'modules');
  };
  const needsMedicationSummary = () => props.segment.linkKind === 'medication' && props.core;
  const needsDocumentPreview = () =>
    !props.segment.preview && props.segment.linkKind !== 'medication' && Boolean(props.core);
  const activate = async () => {
    setOpen((value) => !value);
    if (!open() || ambiguous() || props.segment.preview) return;
    const core = props.core;
    if (!core) return;
    if (needsMedicationSummary()) {
      if (summary()) return;
      setPreviewError();
      try {
        setSummary(
          await loadMedicationLinkSummary(core, props.segment.documentId, MEDICATION_ASSETS),
        );
      } catch (error) {
        console.error('Не удалось открыть сведения о препарате.', error);
        setPreviewError('Не удалось открыть сведения о препарате.');
      }
      return;
    }
    if (needsDocumentPreview() && loadedPreview() === undefined && !previewLoading()) {
      setPreviewLoading(true);
      setPreviewError();
      try {
        setLoadedPreview(
          await loadInlineDocumentPreview(core, props.segment.documentId, props.segment.value),
        );
      } catch (error) {
        console.error('Не удалось загрузить краткое определение.', error);
        setPreviewError('Не удалось загрузить краткое описание.');
      } finally {
        setPreviewLoading(false);
      }
    }
  };

  onMount(() => {
    // Wait until the triggering click finishes bubbling so Kobalte does not treat it as outside.
    queueMicrotask(() => {
      void activate();
    });
  });

  return (
    <Popover
      open={open()}
      // A wrapper, not the bare setter: since 94c3a5d9 the bare setter let the preview close again
      // right after opening (e2e reader-lookups); the Kobalte-side cause is not identified.
      onOpenChange={(value) => setOpen(value)}
      placement="bottom-start"
      gutter={7}
      flip
      slide
      fitViewport
      overflowPadding={8}
    >
      <Popover.Anchor as="span" class="document-inline-preview">
        <InlineLinkFrame
          {...props}
          closing={props.closing}
          closingRangeOffset={(props.rangeOffset ?? 0) + props.segment.value.length}
        >
          <ReaderInlineTrigger
            class="document-inline-link"
            classList={{ 'document-inline-link--open': open() }}
            aria-expanded={open()}
            aria-haspopup="dialog"
            onClick={() => {
              if (!hasActiveReaderSelection()) void activate();
            }}
          >
            <HighlightedLabel
              text={props.segment.value}
              query={props.query}
              exactQuery={props.exactQuery}
              fuzzyQuery={props.fuzzyQuery}
              highlightClass={props.highlightClass}
              ranges={props.ranges}
              unitId={props.unitId}
              activeStart={props.activeStart}
              rangeOffset={props.rangeOffset}
            />
          </ReaderInlineTrigger>
        </InlineLinkFrame>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={setPreviewCard}
          class="document-inline-preview__card"
          aria-label={
            ambiguous()
              ? `${props.segment.value}: значения`
              : (props.segment.preview?.title ?? props.segment.value)
          }
          onOpenAutoFocus={(event) => {
            if (!ambiguous()) event.preventDefault();
          }}
        >
          <Show when={!ambiguous() || manyChoices()}>
            <div class="document-inline-preview__header">
              <Show when={!ambiguous()}>
                <div class="document-inline-preview__heading">
                  <strong class="document-inline-preview__title">
                    {props.segment.preview?.title ?? summary()?.title ?? props.segment.value}
                  </strong>
                  <span class="document-inline-preview__actions">
                    <button
                      type="button"
                      class="document-inline-preview__open"
                      aria-label={`Маленькое окно: ${props.segment.preview?.title ?? props.segment.value}`}
                      title="Маленькое окно"
                      onClick={() =>
                        openSourceFloating(props.segment.preview?.source, props.segment.documentId)
                      }
                    >
                      <AppGlyph name="frame-corners" class="document-inline-preview__open-icon" />
                    </button>
                    <Show when={getClinicalTabsEnabled()}>
                      <button
                        type="button"
                        class="document-inline-preview__open"
                        aria-label={`Фоновая вкладка: ${props.segment.preview?.title ?? props.segment.value}`}
                        title="Фоновая вкладка"
                        onClick={() =>
                          openSourceInBackground(
                            props.segment.preview?.source,
                            props.segment.documentId,
                            props.segment.preview?.title ?? props.segment.value,
                          )
                        }
                      >
                        <AppGlyph name="tab-plus" class="document-inline-preview__open-icon" />
                      </button>
                    </Show>
                    <PreviewOpenButton
                      label={props.segment.preview?.title ?? props.segment.value}
                      title={props.segment.preview?.source?.label}
                      onOpen={() =>
                        openSource(props.segment.preview?.source, props.segment.documentId)
                      }
                    />
                  </span>
                </div>
              </Show>
              <Show when={manyChoices()}>
                <select
                  class="document-inline-preview__choice"
                  aria-label="Выберите документ"
                  value={choice()}
                  onChange={(event) => setChoice(event.currentTarget.value)}
                >
                  <option class="document-inline-preview__choice-option" value="">
                    Выберите документ…
                  </option>
                  <For each={props.segment.alternatives}>
                    {(alternative, index) => (
                      <option
                        class="document-inline-preview__choice-option"
                        value={String(index())}
                      >
                        {choiceLabel(
                          alternative.title,
                          alternative.preview?.source?.label,
                          index(),
                        )}
                      </option>
                    )}
                  </For>
                </select>
              </Show>
            </div>
          </Show>
          <Show when={ambiguous()}>
            <For each={visibleAlternatives()}>
              {(alternative, index) => (
                <div
                  class="document-inline-preview__meaning"
                  classList={{
                    'document-inline-preview__meaning--first': !manyChoices() && index() === 0,
                  }}
                >
                  <div class="document-inline-preview__heading">
                    <span class="document-inline-preview__meaning-title">
                      {choiceLabel(
                        alternative.title,
                        alternative.preview?.source?.label,
                        manyChoices() ? Number(choice()) : index(),
                      )}
                    </span>
                    <PreviewOpenButton
                      label={alternative.title}
                      title={alternative.preview?.source?.label}
                      onOpen={() => openSource(alternative.preview?.source, alternative.documentId)}
                    />
                  </div>
                  <Show when={alternative.preview}>
                    {(preview) => (
                      <InlineDefinition
                        core={props.core}
                        definition={preview().definition}
                        clamp={visibleAlternatives().length > 1}
                      />
                    )}
                  </Show>
                </div>
              )}
            </For>
          </Show>
          <Show when={!ambiguous() && props.segment.preview}>
            {(preview) => <InlineDefinition core={props.core} definition={preview().definition} />}
          </Show>
          <Show when={!ambiguous() && !props.segment.preview && needsDocumentPreview()}>
            <Show when={previewError()}>
              {(error) => (
                <p class="document-inline-preview__definition" role="alert">
                  {error()}
                </p>
              )}
            </Show>
            <Show when={previewLoading()}>
              <p class="document-inline-preview__definition" role="status">
                Открываем определение…
              </p>
            </Show>
            <Show when={loadedPreview()}>
              {(loaded) => <p class="document-inline-preview__definition">{loaded().definition}</p>}
            </Show>
            <Show when={!previewLoading() && !previewError() && loadedPreview() === null}>
              <p class="document-inline-preview__definition">
                Полный текст доступен в карточке документа — нажмите ↗, чтобы открыть.
              </p>
            </Show>
          </Show>
          <Show when={!ambiguous() && !props.segment.preview && needsMedicationSummary()}>
            <Show when={previewError()}>
              {(error) => (
                <p class="document-inline-preview__definition" role="alert">
                  {error()}
                </p>
              )}
            </Show>
            <Show when={!summary() && !previewError()}>
              <p class="document-inline-preview__definition" role="status">
                Открываем локальные данные…
              </p>
            </Show>
            <Show when={summary()}>{(drug) => <MedicationLinkSummaryBody summary={drug()} />}</Show>
          </Show>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

function MedicationLinkSummaryBody(props: {
  readonly summary: MedicationLinkSummary;
}): JSX.Element {
  const drug = () => props.summary;
  return (
    <div class="medication-link-summary">
      <Show when={drug().substance}>
        {(substance) => (
          <p class="medication-link-summary__substance">Действующее вещество: {substance()}</p>
        )}
      </Show>
      <Show when={drug().groups.length > 0}>
        <p class="medication-link-summary__group">{drug().groups.join('; ')}</p>
      </Show>
      <Show when={drug().atc}>
        {(atc) => (
          <p class="medication-link-summary__atc">
            <span class="medication-link-summary__atc-code">АТХ {atc().code}</span>
            <Show when={atc().name}>{(name) => <> · {name()}</>}</Show>
          </p>
        )}
      </Show>
      <Show when={drug().tradeNames.length > 0}>
        <p class="medication-link-summary__row">
          <span class="medication-link-summary__label">Торговые названия: </span>
          {drug().tradeNames.join(', ')}
          <Show when={drug().moreTradeNames > 0}>{` и ещё ${String(drug().moreTradeNames)}`}</Show>
        </p>
      </Show>
      <Show when={drug().effect}>
        {(effect) => (
          <p class="medication-link-summary__row medication-link-summary__row--effect">
            <span class="medication-link-summary__label">{effect().label}: </span>
            {effect().text}
          </p>
        )}
      </Show>
      <p class="medication-link-summary__source">{drug().sourceLine}</p>
    </div>
  );
}

/**
 * An ATC code met in a document (ATC5): a link that opens the code explained level by level, each
 * level leading to the drugs of its group. The sheet is a lazy chunk, loaded when a code is first tapped.
 */
function AtcInlineLink(props: {
  readonly code: string;
  readonly written: string;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}): JSX.Element {
  const [opened, setOpened] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <ReaderInlineTrigger
        class="document-inline-link document-inline-atc-link"
        data-testid="atc-inline-link"
        aria-haspopup="dialog"
        aria-label={`Код АТХ ${props.code}: пояснить по уровням`}
        onClick={() => {
          if (hasActiveReaderSelection()) return;
          setOpened(true);
          setOpen(true);
        }}
      >
        <HighlightedLabel
          text={props.written}
          query={props.query}
          exactQuery={props.exactQuery}
          fuzzyQuery={props.fuzzyQuery}
          highlightClass={props.highlightClass}
          ranges={props.ranges}
          unitId={props.unitId}
          activeStart={props.activeStart}
          rangeOffset={props.rangeOffset}
        />
      </ReaderInlineTrigger>
      <Show when={opened()}>
        <Suspense>
          <AtcTextCodeSheet
            code={props.code}
            written={props.written}
            open={open()}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      </Show>
    </>
  );
}

interface InlineExternalUrlLinkProps {
  readonly href: string;
  readonly label?: string | undefined;
  readonly value: string;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}

function EngagedInlineExternalUrlLink(props: InlineExternalUrlLinkProps): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [previewCard, setPreviewCard] = createSignal<HTMLElement>();
  useInlinePreviewBounds(open, previewCard, () => setOpen(false));
  useHistoryLayer(open, () => setOpen(false));
  const title = () => props.label ?? externalUrlLabel(props.href);

  onMount(() => {
    queueMicrotask(() => setOpen(true));
  });

  const openInBrowser = () => {
    setOpen(false);
    void openExternalUrl(props.href);
  };

  const copyHref = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(props.href).then(
        () => toast('Ссылка скопирована'),
        () => undefined,
      );
    }
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(value) => setOpen(value)}
      placement="bottom-start"
      gutter={7}
      flip
      slide
      fitViewport
      overflowPadding={8}
    >
      <Popover.Anchor as="span" class="document-inline-preview">
        <ReaderInlineTrigger
          class="document-inline-link document-inline-link--flow"
          classList={{ 'document-inline-link--open': open() }}
          aria-expanded={open()}
          aria-haspopup="dialog"
          title={props.href}
          onClick={() => {
            if (!hasActiveReaderSelection()) setOpen((value) => !value);
          }}
        >
          <HighlightedLabel
            text={title()}
            query={props.query}
            exactQuery={props.exactQuery}
            fuzzyQuery={props.fuzzyQuery}
            highlightClass={props.highlightClass}
            ranges={
              !props.label && externalUrlLabel(props.href) === props.value
                ? props.ranges
                : undefined
            }
            unitId={props.unitId}
            activeStart={props.activeStart}
            rangeOffset={props.rangeOffset}
          />
        </ReaderInlineTrigger>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={setPreviewCard}
          class="document-inline-preview__card"
          aria-label={title()}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <div class="document-inline-preview__header">
            <div class="document-inline-preview__heading">
              <strong class="document-inline-preview__title">{title()}</strong>
              <span class="document-inline-preview__actions">
                <button
                  type="button"
                  class="document-inline-preview__open"
                  aria-label="Скопировать ссылку"
                  title="Скопировать ссылку"
                  onClick={copyHref}
                >
                  <AppGlyph name="copy" class="document-inline-preview__open-icon" />
                </button>
                <PreviewOpenButton
                  label={title()}
                  title="Открыть во внутреннем браузере"
                  onOpen={openInBrowser}
                />
              </span>
            </div>
          </div>
          <p class="document-inline-preview__definition">{props.href}</p>
          <p class="document-inline-preview__source">
            Внешняя ссылка · откроется во внутреннем браузере
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

function InlineExternalUrlLink(props: InlineExternalUrlLinkProps): JSX.Element {
  const [engaged, setEngaged] = createSignal(false);
  const title = () => props.label ?? externalUrlLabel(props.href);
  return (
    <Show
      when={engaged()}
      fallback={
        <span class="document-inline-preview">
          <ReaderInlineTrigger
            class="document-inline-link document-inline-link--flow"
            aria-expanded={false}
            aria-haspopup="dialog"
            title={props.href}
            onClick={(event) => {
              if (hasActiveReaderSelection()) return;
              event.preventDefault();
              event.stopPropagation();
              setEngaged(true);
            }}
          >
            <HighlightedLabel
              text={title()}
              query={props.query}
              exactQuery={props.exactQuery}
              fuzzyQuery={props.fuzzyQuery}
              highlightClass={props.highlightClass}
              ranges={
                !props.label && externalUrlLabel(props.href) === props.value
                  ? props.ranges
                  : undefined
              }
              unitId={props.unitId}
              activeStart={props.activeStart}
              rangeOffset={props.rangeOffset}
            />
          </ReaderInlineTrigger>
        </span>
      }
    >
      <EngagedInlineExternalUrlLink {...props} />
    </Show>
  );
}

interface InlineToolLinkProps {
  readonly kind: 'assessment' | 'calculator';
  readonly slug: string;
  readonly value: string;
  readonly opening?: string | undefined;
  readonly closing?: string | undefined;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}

function EngagedInlineToolLink(props: InlineToolLinkProps): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [previewCard, setPreviewCard] = createSignal<HTMLElement>();
  useInlinePreviewBounds(open, previewCard, () => setOpen(false));
  useHistoryLayer(open, () => setOpen(false));

  const info = createMemo(() => {
    if (props.kind === 'assessment') {
      const entry = findAssessmentBySlug(props.slug);
      return {
        title: entry?.title ?? props.value,
        description: entry?.description,
        kindLabel: 'Опросник',
        route: entry
          ? assessmentPath(entry.bankId, entry.slug)
          : `#/assessments/${encodeURIComponent(props.slug)}`,
      };
    }
    const entry = findCalculator(props.slug);
    return {
      title: entry?.title ?? props.value,
      description: entry?.summary,
      kindLabel: 'Калькулятор',
      route: `#/calculators/${encodeURIComponent(props.slug)}`,
    };
  });

  onMount(() => {
    queueMicrotask(() => setOpen(true));
  });

  const openFull = () => {
    setOpen(false);
    if (props.kind === 'assessment') openAssessment(props.slug);
    else openCalculator(props.slug);
  };

  const openFloating = () => {
    setOpen(false);
    requestFloatingWindow(
      info().route,
      props.kind === 'assessment' ? 'assessments' : 'calculators',
    );
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(value) => setOpen(value)}
      placement="bottom-start"
      gutter={7}
      flip
      slide
      fitViewport
      overflowPadding={8}
    >
      <Popover.Anchor as="span" class="document-inline-preview">
        <InlineLinkFrame
          {...props}
          closingRangeOffset={(props.rangeOffset ?? 0) + props.value.length}
        >
          <ReaderInlineTrigger
            class={`document-inline-link document-inline-tool-link ${props.kind}-inline-link`}
            classList={{ 'document-inline-link--open': open() }}
            aria-expanded={open()}
            aria-haspopup="dialog"
            onClick={() => {
              if (!hasActiveReaderSelection()) setOpen((value) => !value);
            }}
          >
            <HighlightedLabel
              text={props.value}
              query={props.query}
              exactQuery={props.exactQuery}
              fuzzyQuery={props.fuzzyQuery}
              highlightClass={props.highlightClass}
              ranges={props.ranges}
              unitId={props.unitId}
              activeStart={props.activeStart}
              rangeOffset={props.rangeOffset}
            />
          </ReaderInlineTrigger>
        </InlineLinkFrame>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={setPreviewCard}
          class="document-inline-preview__card"
          aria-label={info().title}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <div class="document-inline-preview__header">
            <div class="document-inline-preview__heading">
              <strong class="document-inline-preview__title">{info().title}</strong>
              <span class="document-inline-preview__actions">
                <button
                  type="button"
                  class="document-inline-preview__open"
                  aria-label={`Маленькое окно: ${info().title}`}
                  title="Маленькое окно"
                  onClick={openFloating}
                >
                  <AppGlyph name="frame-corners" class="document-inline-preview__open-icon" />
                </button>
                <PreviewOpenButton label={info().title} onOpen={openFull} />
              </span>
            </div>
          </div>
          <Show when={info().description}>
            {(description) => <ClampedDefinition text={description()} />}
          </Show>
          <p class="document-inline-preview__source">{info().kindLabel}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

function InlineToolLink(props: InlineToolLinkProps): JSX.Element {
  const [engaged, setEngaged] = createSignal(false);
  return (
    <Show
      when={engaged()}
      fallback={
        <span class="document-inline-preview">
          <InlineLinkFrame
            {...props}
            closingRangeOffset={(props.rangeOffset ?? 0) + props.value.length}
          >
            <ReaderInlineTrigger
              class={`document-inline-link document-inline-tool-link ${props.kind}-inline-link`}
              aria-expanded={false}
              aria-haspopup="dialog"
              onClick={(event) => {
                if (hasActiveReaderSelection()) return;
                event.preventDefault();
                event.stopPropagation();
                setEngaged(true);
              }}
            >
              <HighlightedLabel
                text={props.value}
                query={props.query}
                exactQuery={props.exactQuery}
                fuzzyQuery={props.fuzzyQuery}
                highlightClass={props.highlightClass}
                ranges={props.ranges}
                unitId={props.unitId}
                activeStart={props.activeStart}
                rangeOffset={props.rangeOffset}
              />
            </ReaderInlineTrigger>
          </InlineLinkFrame>
        </span>
      }
    >
      <EngagedInlineToolLink {...props} />
    </Show>
  );
}

interface InlineReferenceLinkProps {
  readonly reference: string;
  readonly displayText: string;
  readonly onReference: (reference: string) => void;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}

function EngagedInlineReferenceLink(props: InlineReferenceLinkProps): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [previewCard, setPreviewCard] = createSignal<HTMLElement>();
  useInlinePreviewBounds(open, previewCard, () => setOpen(false));
  useHistoryLayer(open, () => setOpen(false));

  onMount(() => {
    queueMicrotask(() => setOpen(true));
  });

  const openRef = () => {
    setOpen(false);
    props.onReference(props.reference);
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(value) => setOpen(value)}
      placement="bottom-start"
      gutter={7}
      flip
      slide
      fitViewport
      overflowPadding={8}
    >
      <Popover.Anchor as="span" class="document-inline-preview">
        <ReaderInlineTrigger
          class="document-inline-link document-inline-reference"
          classList={{ 'document-inline-link--open': open() }}
          aria-expanded={open()}
          aria-haspopup="dialog"
          onClick={() => {
            if (!hasActiveReaderSelection()) setOpen((value) => !value);
          }}
        >
          <HighlightedLabel
            text={props.displayText}
            query={props.query}
            exactQuery={props.exactQuery}
            fuzzyQuery={props.fuzzyQuery}
            highlightClass={props.highlightClass}
            ranges={props.ranges}
            unitId={props.unitId}
            activeStart={props.activeStart}
            rangeOffset={props.rangeOffset}
          />
        </ReaderInlineTrigger>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={setPreviewCard}
          class="document-inline-preview__card"
          aria-label={props.reference}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <div class="document-inline-preview__header">
            <div class="document-inline-preview__heading">
              <strong class="document-inline-preview__title">{props.reference}</strong>
              <span class="document-inline-preview__actions">
                <PreviewOpenButton label={props.reference} onOpen={openRef} />
              </span>
            </div>
          </div>
          <p class="document-inline-preview__source">Ссылка в тексте · открыть поиск по термину</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

function InlineReferenceLink(props: InlineReferenceLinkProps): JSX.Element {
  const [engaged, setEngaged] = createSignal(false);
  return (
    <Show
      when={engaged()}
      fallback={
        <span class="document-inline-preview">
          <ReaderInlineTrigger
            class="document-inline-link document-inline-reference"
            aria-expanded={false}
            aria-haspopup="dialog"
            onClick={(event) => {
              if (hasActiveReaderSelection()) return;
              event.preventDefault();
              event.stopPropagation();
              setEngaged(true);
            }}
          >
            <HighlightedLabel
              text={props.displayText}
              query={props.query}
              exactQuery={props.exactQuery}
              fuzzyQuery={props.fuzzyQuery}
              highlightClass={props.highlightClass}
              ranges={props.ranges}
              unitId={props.unitId}
              activeStart={props.activeStart}
              rangeOffset={props.rangeOffset}
            />
          </ReaderInlineTrigger>
        </span>
      }
    >
      <EngagedInlineReferenceLink {...props} />
    </Show>
  );
}

function LinkedPlainText(props: {
  readonly text: string;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}): JSX.Element {
  return (
    <For each={withInlineLinkPunctuation(segmentReaderToolLinks(props.text))}>
      {(segment) => {
        if (segment.kind === 'text') {
          return (
            <For each={withTextOffsets(segmentTextWithAtcCodes(segment.value))}>
              {(atcSegment) =>
                atcSegment.kind === 'atc' ? (
                  <AtcInlineLink
                    code={atcSegment.code}
                    written={atcSegment.value}
                    query={props.query}
                    exactQuery={props.exactQuery}
                    fuzzyQuery={props.fuzzyQuery}
                    highlightClass={props.highlightClass}
                    ranges={props.ranges}
                    unitId={props.unitId}
                    activeStart={props.activeStart}
                    rangeOffset={(props.rangeOffset ?? 0) + segment.offset + atcSegment.offset}
                  />
                ) : (
                  <For each={withTextOffsets(segmentTextWithExternalUrls(atcSegment.value))}>
                    {(urlSegment) =>
                      urlSegment.kind === 'url' ? (
                        <InlineExternalUrlLink
                          href={urlSegment.href}
                          label={urlSegment.label}
                          value={urlSegment.value}
                          query={props.query}
                          exactQuery={props.exactQuery}
                          fuzzyQuery={props.fuzzyQuery}
                          highlightClass={props.highlightClass}
                          ranges={props.ranges}
                          unitId={props.unitId}
                          activeStart={props.activeStart}
                          rangeOffset={
                            (props.rangeOffset ?? 0) +
                            segment.offset +
                            atcSegment.offset +
                            urlSegment.offset
                          }
                        />
                      ) : (
                        <QueryHighlightedText
                          text={urlSegment.value.replace(/^#/u, '')}
                          query={props.query ?? ''}
                          exact={props.exactQuery}
                          fuzzy={props.fuzzyQuery}
                          matchClass={props.highlightClass}
                          ranges={props.ranges}
                          unitId={props.unitId}
                          activeStart={props.activeStart}
                          rangeOffset={
                            (props.rangeOffset ?? 0) +
                            segment.offset +
                            atcSegment.offset +
                            urlSegment.offset +
                            (urlSegment.value.startsWith('#') ? 1 : 0)
                          }
                        />
                      )
                    }
                  </For>
                )
              }
            </For>
          );
        }
        return (
          <InlineToolLink
            kind={segment.kind}
            slug={segment.slug}
            value={segment.value}
            opening={segment.opening}
            closing={segment.closing}
            query={props.query}
            exactQuery={props.exactQuery}
            fuzzyQuery={props.fuzzyQuery}
            highlightClass={props.highlightClass}
            ranges={props.ranges}
            unitId={props.unitId}
            activeStart={props.activeStart}
            rangeOffset={(props.rangeOffset ?? 0) + segment.offset}
          />
        );
      }}
    </For>
  );
}

function InlineDocumentText(props: {
  readonly segmentDocumentLinks?: ((text: string) => readonly LinkedTextSegment[]) | undefined;
  readonly onDocumentLink?: ((documentId: string) => void) | undefined;
  readonly core?: MedicalCore | undefined;
  readonly text: string;
  readonly onReference?: ((reference: string) => void) | undefined;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
  readonly rangeOffset?: number | undefined;
}): JSX.Element {
  const parts = () => {
    let offset = 0;
    const values = props.text.split(/(\*\*|#[\p{L}\p{M}-]+|\([A-ZА-Я0-9]{4,8}\))/gu);
    return values.map((value, index) => {
      // «** — сцеженное молоко»: a footnote legend's own mark (free on both sides) stays visible;
      // a mark attached to a word is dropped as before (FMT-AUDIT).
      const legend =
        value === '**' &&
        /(?:^|\s)$/u.test(values[index - 1] ?? '') &&
        /^\s/u.test(values[index + 1] ?? '');
      const part = { value, offset, legend };
      offset += value.length;
      return part;
    });
  };
  return (
    <For each={parts()}>
      {(part) => {
        if (part.value === '**' && !part.legend) return null;
        const hashtag = /^#([\p{L}\p{M}-]+)$/u.exec(part.value)?.[1];
        const code = /^\(([A-ZА-Я0-9]{4,8})\)$/u.exec(part.value)?.[1];
        const reference = hashtag ?? code;
        return reference && props.onReference ? (
          <InlineReferenceLink
            reference={reference}
            displayText={hashtag ?? part.value}
            onReference={props.onReference}
            query={props.query}
            exactQuery={props.exactQuery}
            fuzzyQuery={props.fuzzyQuery}
            highlightClass={props.highlightClass}
            ranges={props.ranges}
            unitId={props.unitId}
            activeStart={props.activeStart}
            rangeOffset={(props.rangeOffset ?? 0) + part.offset + (hashtag ? 1 : 0)}
          />
        ) : (
          <For
            each={withInlineLinkPunctuation(
              (props.onDocumentLink && props.segmentDocumentLinks?.(part.value)) ?? [
                { kind: 'text' as const, value: part.value },
              ],
            )}
          >
            {(segment) =>
              segment.kind === 'link' && props.onDocumentLink ? (
                <InlineDocumentLink
                  segment={segment}
                  onOpen={props.onDocumentLink}
                  core={props.core}
                  query={props.query}
                  exactQuery={props.exactQuery}
                  fuzzyQuery={props.fuzzyQuery}
                  highlightClass={props.highlightClass}
                  ranges={props.ranges}
                  unitId={props.unitId}
                  activeStart={props.activeStart}
                  rangeOffset={(props.rangeOffset ?? 0) + part.offset + segment.offset}
                  opening={segment.opening}
                  closing={segment.closing}
                />
              ) : (
                <LinkedPlainText
                  text={segment.value}
                  query={props.query}
                  exactQuery={props.exactQuery}
                  fuzzyQuery={props.fuzzyQuery}
                  highlightClass={props.highlightClass}
                  ranges={props.ranges}
                  unitId={props.unitId}
                  activeStart={props.activeStart}
                  rangeOffset={(props.rangeOffset ?? 0) + part.offset + segment.offset}
                />
              )
            }
          </For>
        );
      }}
    </For>
  );
}

type DocumentTextGroup =
  | { readonly kind: 'table'; readonly items: readonly DocumentTextBlock[] }
  | { readonly kind: 'paragraph'; readonly items: readonly DocumentTextBlock[] }
  | { readonly kind: 'bullet' | 'ordered' | 'cell'; readonly items: readonly DocumentTextBlock[] }
  | { readonly kind: 'image'; readonly items: readonly DocumentTextBlock[] };

type DocumentTextBlockWithOffset = DocumentTextBlock & { readonly offset: number };
type DocumentTextGroupWithOffsets =
  | { readonly kind: 'table'; readonly items: readonly DocumentTextBlockWithOffset[] }
  | { readonly kind: 'paragraph'; readonly items: readonly DocumentTextBlockWithOffset[] }
  | {
      readonly kind: 'bullet' | 'ordered' | 'cell';
      readonly items: readonly DocumentTextBlockWithOffset[];
    }
  | { readonly kind: 'image'; readonly items: readonly DocumentTextBlockWithOffset[] };

function groupBlocks(blocks: readonly DocumentTextBlock[]): readonly DocumentTextGroup[] {
  const groups: DocumentTextGroup[] = [];
  for (const block of blocks) {
    const previous = groups.at(-1);
    if (block.kind === 'image' || block.kind === 'table') {
      groups.push({ kind: block.kind, items: [block] });
    } else if (block.kind !== 'paragraph' && previous?.kind === block.kind) {
      groups[groups.length - 1] = { ...previous, items: [...previous.items, block] };
    } else {
      groups.push({ kind: block.kind, items: [block] });
    }
  }
  return groups;
}

function addSearchOffsets(
  groups: readonly DocumentTextGroup[],
): readonly DocumentTextGroupWithOffsets[] {
  let offset = 0;
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => {
      const searchText = documentTextBlockSearchText(item);
      // A reference image shows no text of its own (its alt text is not on screen), so find does
      // not count it and it takes no part in the offsets.
      if (searchText === null) return { ...item, offset };
      const result = { ...item, text: searchText, offset };
      offset += searchText.length + 1;
      return result;
    }),
  }));
}

function ReferenceImage(props: {
  readonly documentId?: string | undefined;
  readonly block: Extract<DocumentTextBlock, { readonly kind: 'image' }>;
  readonly resolveImage?:
    | ((documentId: string, source: string) => Promise<ResolvedReferenceImage | null>)
    | undefined;
}): JSX.Element {
  const [image, setImage] = createSignal<ResolvedReferenceImage | null>();
  const [failed, setFailed] = createSignal(false);
  const [pending, setPending] = createSignal(true);
  const [error, setError] = createSignal(false);
  const resolved = () => image();

  createEffect(() => {
    const documentId = props.documentId;
    if (!documentId || !props.resolveImage) return;
    setFailed(false);
    setError(false);
    setPending(true);
    void props
      .resolveImage(documentId, props.block.source)
      .then((value) => {
        setImage(value);
        setPending(false);
      })
      .catch(() => {
        setError(true);
        setPending(false);
      });
  });

  return (
    <Show when={props.resolveImage}>
      <Show
        when={failed() ? undefined : resolved()}
        fallback={
          <p class="document-reference-image__fallback">
            {pending()
              ? 'Загружаем иллюстрацию…'
              : error()
                ? 'Не удалось прочитать локальную иллюстрацию.'
                : 'Иллюстрация недоступна в подключённом наборе.'}
          </p>
        }
      >
        {(value) => (
          <figure class="document-reference-image">
            <PreviewableImage
              openClass="document-reference-image__open"
              imageClass="document-reference-image__image"
              src={value().url}
              alt={value().alt || props.block.alt}
              caption={value().alt || props.block.alt}
              onError={() => setFailed(true)}
            />
            <figcaption class="document-reference-image__caption">
              <span>Источник: Красота и медицина</span>{' '}
              <a
                class="document-reference-image__source"
                href={value().sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Открыть
              </a>
            </figcaption>
          </figure>
        )}
      </Show>
    </Show>
  );
}

export function DocumentText(props: {
  readonly documentLinkMatcher?: DocumentLinkMatcher | undefined;
  readonly documentLinks?: readonly DocumentLinkPhrase[] | undefined;
  readonly onDocumentLink?: ((documentId: string) => void) | undefined;
  readonly core?: MedicalCore | undefined;
  readonly sourceSpans?: unknown;
  readonly tablesReady?: boolean | undefined;
  readonly paragraphClass?: string | undefined;
  readonly text: string;
  readonly onReference?: ((reference: string) => void) | undefined;
  readonly documentId?: string | undefined;
  readonly resolveImage?:
    | ((documentId: string, source: string) => Promise<ResolvedReferenceImage | null>)
    | undefined;
  /** An inline picture with this source is not drawn: the reader shows it elsewhere (its hero). */
  readonly hiddenImageSource?: string | undefined;
  readonly query?: string | undefined;
  readonly exactQuery?: boolean | undefined;
  readonly fuzzyQuery?: boolean | undefined;
  readonly highlightClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
}): JSX.Element {
  const segmentDocumentLinks = createMemo(
    (): ((text: string) => readonly LinkedTextSegment[]) | undefined => {
      if (props.documentLinkMatcher) {
        return (text: string) =>
          props.documentLinkMatcher?.segment(text) ?? [{ kind: 'text', value: text }];
      }
      const links = props.documentLinks;
      if (!links || links.length === 0) return undefined;
      const matcher = createDocumentLinkMatcher(links);
      return (text: string) => matcher.segment(text);
    },
  );
  const groups = createMemo(() =>
    addSearchOffsets(groupBlocks(parseDocumentText(props.text, props.sourceSpans))),
  );
  const inline = (text: string, rangeOffset: number): JSX.Element => (
    <InlineDocumentText
      text={text}
      segmentDocumentLinks={segmentDocumentLinks()}
      onDocumentLink={props.onDocumentLink}
      core={props.core}
      onReference={props.onReference}
      query={props.query}
      exactQuery={props.exactQuery}
      fuzzyQuery={props.fuzzyQuery}
      highlightClass={props.highlightClass}
      ranges={props.ranges}
      unitId={props.unitId}
      activeStart={props.activeStart}
      rangeOffset={rangeOffset}
    />
  );

  return (
    <For each={groups()}>
      {(group) => {
        if (group.kind === 'table') {
          const item = group.items[0];
          return item?.kind === 'table' ? (
            <Show when={props.tablesReady !== false}>
              <DocumentRichBlock
                block={item.table}
                highlight={{
                  query: props.query,
                  exact: props.exactQuery,
                  fuzzy: props.fuzzyQuery,
                  matchClass: props.highlightClass,
                  ranges: props.ranges,
                  unitId: props.unitId,
                  activeStart: props.activeStart,
                  rangeOffset: item.offset,
                }}
              />
            </Show>
          ) : null;
        }
        if (group.kind === 'image') {
          const item = group.items[0];
          // A tracked condition: the reader names the picture it shows elsewhere only after the lookup.
          return (
            <Show
              when={
                item?.kind === 'image' && item.source !== props.hiddenImageSource ? item : undefined
              }
            >
              {(block) => {
                const image = block();
                return image.kind === 'image' ? (
                  <ReferenceImage
                    documentId={props.documentId}
                    block={image}
                    resolveImage={props.resolveImage}
                  />
                ) : null;
              }}
            </Show>
          );
        }
        if (group.kind === 'bullet') {
          return (
            <ul class="document-text-list">
              <For each={group.items}>
                {(item) =>
                  item.kind === 'bullet' ? (
                    <li class="document-text-list__item">{inline(item.text, item.offset)}</li>
                  ) : null
                }
              </For>
            </ul>
          );
        }
        if (group.kind === 'cell') {
          const rows = group.items.flatMap((item) => (item.kind === 'cell' ? [item] : []));
          const columns = Math.max(1, ...rows.map((row) => row.cells.length));
          return (
            <Show when={props.tablesReady !== false}>
              <figure class="document-cells">
                <Show when={columns > 1}>
                  <span class="document-cells__badge">Таблица из скана</span>
                </Show>
                <Show
                  when={columns > 1}
                  fallback={
                    <ul class="document-cells__list">
                      <For each={rows}>
                        {(row) => (
                          <li class="document-cells__cell">{inline(row.text, row.offset)}</li>
                        )}
                      </For>
                    </ul>
                  }
                >
                  <HorizontalScroller
                    class="document-cells__scroller"
                    controls
                    light
                    controlLabel="таблицу"
                  >
                    <table
                      class="document-cells__table"
                      style={{ '--document-cells-columns': String(columns) }}
                    >
                      <tbody>
                        <For each={rows}>
                          {(row) => (
                            <tr class="document-cells__row">
                              <For each={row.cells}>
                                {(cell, index) => (
                                  <td
                                    class="document-cells__td"
                                    colSpan={
                                      index() === row.cells.length - 1 ? columns - index() : 1
                                    }
                                  >
                                    {cell}
                                  </td>
                                )}
                              </For>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </HorizontalScroller>
                </Show>
              </figure>
            </Show>
          );
        }
        if (group.kind === 'ordered') {
          const first = group.items[0];
          return (
            <ol
              class="document-text-list"
              start={first?.kind === 'ordered' ? first.ordinal : undefined}
            >
              <For each={group.items}>
                {(item) =>
                  item.kind === 'ordered' ? (
                    <li class="document-text-list__item">{inline(item.text, item.offset)}</li>
                  ) : null
                }
              </For>
            </ol>
          );
        }
        const item = group.items[0];
        return item?.kind === 'paragraph' ? (
          <p class={props.paragraphClass}>{inline(item.text, item.offset)}</p>
        ) : null;
      }}
    </For>
  );
}
