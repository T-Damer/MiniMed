import type { CompiledKrBriefing } from '@localmed/contracts';
import { createEffect, createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { afterBodyScrollUnlocked } from '@/components/body-scroll-lock';
import { HorizontalScroller } from '@/components/HorizontalScroller';
import { OverlayDialog } from '@/components/OverlayDialog';
import { KrTreatmentMap } from '@/features/clinical/KrTreatmentMap';
import {
  findKrSchemeSection,
  type KrSchemeDocumentSection,
  normalizeKrSchemeText,
  resolveKrSchemeSourceContent,
  sortNumberedSchemeItems,
} from '@/features/clinical/kr-scheme-resolve';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { segmentBriefText } from '@/features/medications/codebook/brief-linked-text';
import { afterLayersClosed } from '@/state/history-layer';
import '@/features/clinical/kr-briefing-panel.css';

export function KrScheme(props: {
  briefing: CompiledKrBriefing;
  sections: readonly KrSchemeDocumentSection[];
  renderText: (text: string) => JSX.Element;
  openReference: (name: string, id?: string | null) => void;
  onOpenSource: (anchor: string) => void;
  /** Optional stage to focus when opening from a search result (defaults to `treatment`). */
  initialStage?: string;
  /** Optional callback to open the full КР document when launched outside the reader. */
  onOpenFullDocument?: () => void;
  /** Controlled modal state when opened from the briefing icon-button row. */
  open?: boolean;
  onClose?: () => void;
}) {
  const [internalOpen, setInternalOpen] = createSignal(false);
  const controlled = () => props.open !== undefined;
  const isOpen = () => (controlled() ? Boolean(props.open) : internalOpen());
  const close = (): void => {
    if (controlled()) props.onClose?.();
    else setInternalOpen(false);
  };
  const [index, setIndex] = createSignal(0);
  const stages = createMemo(() => {
    const b = props.briefing;
    return [
      { id: 'definition', title: 'Определение', items: [b.definition] },
      { id: 'etiology', title: 'Этиология и патогенез', items: b.etiology ?? [] },
      { id: 'classification', title: 'Классификация', items: b.courseVariants },
      { id: 'epidemiology', title: 'Эпидемиология', items: b.epidemiology },
      { id: 'diagnostics', title: 'Диагностика', items: b.diagnostics },
      {
        id: 'treatment',
        title: 'Лечение',
        items: [...b.treatmentLines.map((line) => line.summary), ...b.nonDrugAndUrgent],
      },
      { id: 'rehabilitation', title: 'Реабилитация и контроль', items: b.rehabilitation },
      { id: 'timing', title: 'Сроки', items: b.followUpTiming ?? [] },
    ]
      .map((stage) => ({
        ...stage,
        sources: b.schemeSections?.filter((section) => section.stage === stage.id) ?? [],
      }))
      .filter((stage) => stage.items.length || stage.sources.length);
  });
  createEffect(() => {
    if (!isOpen()) return;
    const preferred = props.initialStage ?? 'treatment';
    const preferredIdx = stages().findIndex((stage) => stage.id === preferred);
    const fallbackIdx = stages().findIndex((stage) => stage.id === 'treatment');
    setIndex(Math.max(0, preferredIdx >= 0 ? preferredIdx : fallbackIdx));
  });
  const current = () => stages()[index()];
  const items = createMemo(() => {
    const stage = current();
    const raw =
      stage?.sources.flatMap((source) => source.points?.map((point) => point.text) ?? []) ?? [];
    const list = raw.length ? raw : (stage?.items ?? []);
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const item of list) {
      const key = normalizeKrSchemeText(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(item);
    }
    return sortNumberedSchemeItems(unique);
  });
  const renderSchemeText = (text: string): JSX.Element => {
    const hasBriefTerms = segmentBriefText(text).some((tok) => tok.kind === 'term');
    return hasBriefTerms ? <BriefLinkedText text={text} /> : props.renderText(text);
  };
  const shownItemKeys = createMemo(() => new Set(items().map(normalizeKrSchemeText)));
  const references = createMemo(() => {
    const ids = new Set(current()?.sources.map((source) => source.sectionId));
    const text =
      ' ' +
      normalizeKrSchemeText(
        [...items(), ...(current()?.sources.flatMap((source) => source.paragraphs) ?? [])].join(
          ' ',
        ),
      ) +
      ' ';
    return props.briefing.crossLinks.filter(
      (link) =>
        link.sectionId &&
        ids.has(link.sectionId) &&
        text.includes(' ' + normalizeKrSchemeText(link.canonical) + ' '),
    );
  });
  const sourceAnchor = (sourceTitle: string) => {
    const matched = findKrSchemeSection(props.sections, sourceTitle)?.anchor;
    if (matched) return matched;
    return props.sections.length === 0 && sourceTitle.trim().length > 0
      ? `kr-section:${sourceTitle.trim()}`
      : undefined;
  };
  const jumpToAnchor = (anchor: string): void => {
    close();
    // Wait until OverlayDialog finishes its exit animation and releases body scroll lock FIRST,
    // then wait for its history layer popstate to settle before scrolling to the target section.
    afterBodyScrollUnlocked(() => {
      afterLayersClosed(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => props.onOpenSource(anchor));
        });
      });
    });
  };
  return (
    <>
      <Show when={!controlled()}>
        <Button
          class="kr-scheme__trigger"
          aria-haspopup="dialog"
          aria-expanded={isOpen()}
          onClick={() => setInternalOpen(true)}
        >
          Схемы
        </Button>
      </Show>
      <OverlayDialog open={isOpen()} title="Схемы" onClose={close}>
        <p class="kr-scheme__title">{props.briefing.title}</p>
        <HorizontalScroller
          viewportClass="kr-scheme__viewport"
          class="kr-scheme__scroller"
          controlLabel="Этапы схемы"
          light
        >
          <div
            class="kr-scheme__track"
            ref={(el) =>
              requestAnimationFrame(() => {
                const active = el.querySelector<HTMLElement>('.kr-scheme__step--active');
                const viewport = el.parentElement;
                if (active && viewport)
                  viewport.scrollLeft +=
                    active.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
              })
            }
          >
            <For each={stages()}>
              {(stage, i) => (
                <button
                  type="button"
                  class="kr-scheme__step"
                  classList={{ 'kr-scheme__step--active': index() === i() }}
                  aria-pressed={index() === i()}
                  onClick={() => setIndex(i())}
                >
                  {stage.title}
                </button>
              )}
            </For>
          </div>
        </HorizontalScroller>
        <Show when={current()}>
          {(stage) => (
            <section class="kr-scheme__detail" aria-label={stage().title}>
              <Show
                when={stage().id === 'treatment'}
                fallback={
                  <ul class="kr-brief__list">
                    <For each={items()}>
                      {(item) => <li class="kr-brief__list-item">{renderSchemeText(item)}</li>}
                    </For>
                  </ul>
                }
              >
                <KrTreatmentMap
                  briefing={props.briefing}
                  sections={props.sections}
                  renderText={renderSchemeText}
                  onOpenSource={(title) => {
                    const anchor = sourceAnchor(title);
                    if (anchor) jumpToAnchor(anchor);
                  }}
                  hasSource={(title) => Boolean(sourceAnchor(title))}
                />
              </Show>
              <Show when={references().length > 0}>
                <div class="kr-scheme__references">
                  <For each={references()}>
                    {(link) => (
                      <Button onClick={() => props.openReference(link.canonical, link.targetId)}>
                        {link.canonical}
                      </Button>
                    )}
                  </For>
                </div>
              </Show>
              <For each={stage().sources}>
                {(source) => {
                  const resolved = createMemo(() =>
                    resolveKrSchemeSourceContent(source, props.sections, shownItemKeys()),
                  );
                  const [expanded, setExpanded] = createSignal(resolved().defaultExpanded);
                  const excerpts = () => resolved().excerpts;
                  const anchor = () => resolved().anchor ?? sourceAnchor(source.sourceTitle);
                  return (
                    <Show
                      when={excerpts().length > 0}
                      fallback={
                        <Show when={anchor()}>
                          {(targetAnchor) => (
                            <button
                              type="button"
                              class="kr-scheme__source-jump"
                              onClick={() => jumpToAnchor(targetAnchor())}
                            >
                              <AppGlyph name="book-open" class="kr-scheme__source-jump-icon" />
                              <span class="kr-scheme__source-jump-copy">
                                <span class="kr-scheme__source-jump-title">
                                  {source.sourceTitle}
                                </span>
                                <span class="kr-scheme__source-jump-hint">
                                  К разделу рекомендации
                                </span>
                              </span>
                              <AppGlyph name="caret-right" class="kr-scheme__source-chevron" />
                            </button>
                          )}
                        </Show>
                      }
                    >
                      <details
                        class="kr-scheme__source"
                        classList={{ 'kr-scheme__source--open': expanded() }}
                        open={expanded()}
                        onToggle={(event) => setExpanded(event.currentTarget.open)}
                      >
                        <summary class="kr-scheme__source-title">
                          <span class="kr-scheme__source-heading">{source.sourceTitle}</span>
                          <AppGlyph
                            name="caret-down"
                            class={`kr-scheme__source-chevron${expanded() ? ' kr-scheme__source-chevron--open' : ''}`}
                          />
                        </summary>
                        <Show when={expanded()}>
                          <div class="kr-scheme__source-body">
                            <For each={excerpts()}>
                              {(paragraph) => (
                                <div class="kr-scheme__excerpt">{renderSchemeText(paragraph)}</div>
                              )}
                            </For>
                            <Show when={anchor()}>
                              {(targetAnchor) => (
                                <div class="kr-scheme__source-action">
                                  <Button onClick={() => jumpToAnchor(targetAnchor())}>
                                    К разделу рекомендации
                                  </Button>
                                </div>
                              )}
                            </Show>
                          </div>
                        </Show>
                      </details>
                    </Show>
                  );
                }}
              </For>
              <Show when={props.onOpenFullDocument}>
                {(openDoc) => (
                  <div class="kr-scheme__source-action">
                    <Button
                      onClick={() => {
                        close();
                        afterBodyScrollUnlocked(() => {
                          afterLayersClosed(() => {
                            openDoc()();
                          });
                        });
                      }}
                    >
                      Открыть полную рекомендацию
                    </Button>
                  </div>
                )}
              </Show>
            </section>
          )}
        </Show>
      </OverlayDialog>
    </>
  );
}
