import type { CompiledKrBriefing, KrSchemeSection, MedicalSection } from '@localmed/contracts';
import { createEffect, createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { HorizontalScroller } from '@/components/HorizontalScroller';
import { OverlayDialog } from '@/components/OverlayDialog';
import { KrTreatmentMap } from '@/features/clinical/KrTreatmentMap';
import { afterLayersClosed } from '@/state/history-layer';
import '@/features/clinical/kr-briefing-panel.css';

export function KrScheme(props: {
  briefing: CompiledKrBriefing;
  sections: readonly Pick<MedicalSection, 'anchor' | 'title'>[];
  renderText: (text: string) => JSX.Element;
  openReference: (name: string, id?: string | null) => void;
  onOpenSource: (anchor: string) => void;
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
    setIndex(
      Math.max(
        0,
        stages().findIndex((stage) => stage.id === 'treatment'),
      ),
    );
  });
  const current = () => stages()[index()];
  const items = createMemo(() => {
    const stage = current();
    const points =
      stage?.sources.flatMap((source) => source.points?.map((point) => point.text) ?? []) ?? [];
    return points.length ? points : (stage?.items ?? []);
  });
  const references = createMemo(() => {
    const ids = new Set(current()?.sources.map((source) => source.sectionId));
    const words = (value: string) =>
      value
        .toLocaleLowerCase('ru')
        .replaceAll('ё', 'е')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const text =
      ' ' +
      words(
        [...items(), ...(current()?.sources.flatMap((source) => source.paragraphs) ?? [])].join(
          ' ',
        ),
      ) +
      ' ';
    return props.briefing.crossLinks.filter(
      (link) =>
        link.sectionId &&
        ids.has(link.sectionId) &&
        text.includes(' ' + words(link.canonical) + ' '),
    );
  });
  const sourceAnchor = (source: Pick<KrSchemeSection, 'sourceTitle'>) => {
    const normalize = (value: string) =>
      value
        .toLocaleLowerCase('ru')
        .replace(/[^а-яёa-z0-9]+/gu, ' ')
        .trim();
    const target = normalize(source.sourceTitle);
    return props.sections.find((section) => normalize(section.title) === target)?.anchor;
  };
  const jumpToAnchor = (anchor: string): void => {
    close();
    // Wait until OverlayDialog releases body scroll lock and pops its history layer; otherwise
    // history.back() triggers reader-jump-history restore and snaps scroll back to the top.
    afterLayersClosed(() => {
      props.onOpenSource(anchor);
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
                      {(item) => <li class="kr-brief__list-item">{props.renderText(item)}</li>}
                    </For>
                  </ul>
                }
              >
                <KrTreatmentMap
                  briefing={props.briefing}
                  renderText={props.renderText}
                  onOpenSource={(title) => {
                    const anchor = sourceAnchor({ sourceTitle: title });
                    if (anchor) jumpToAnchor(anchor);
                  }}
                  hasSource={(title) => Boolean(sourceAnchor({ sourceTitle: title }))}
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
                  const [expanded, setExpanded] = createSignal(false);
                  return (
                    <details
                      class="kr-scheme__source"
                      onToggle={(event) => setExpanded(event.currentTarget.open)}
                    >
                      <summary class="kr-scheme__source-title">{source.sourceTitle}</summary>
                      <Show when={expanded()}>
                        <For each={source.points?.map((point) => point.quote) ?? source.paragraphs}>
                          {(paragraph) => (
                            <div class="kr-scheme__excerpt">{props.renderText(paragraph)}</div>
                          )}
                        </For>
                        <Show when={sourceAnchor(source)}>
                          {(anchor) => (
                            <div class="kr-scheme__source-action">
                              <Button onClick={() => jumpToAnchor(anchor())}>
                                К разделу рекомендации
                              </Button>
                            </div>
                          )}
                        </Show>
                      </Show>
                    </details>
                  );
                }}
              </For>
            </section>
          )}
        </Show>
      </OverlayDialog>
    </>
  );
}
