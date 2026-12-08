import { createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { SheetPopover } from '@/components/SheetPopover';
import { CLINICAL_STAGE_LABEL, type ClinicalStage } from '@/features/search/clinical-stages';

import './clinical-analysis-note.css';

interface ClinicalExtractionItem {
  readonly icon: AppGlyphName;
  readonly title: string;
  readonly detail: string;
}

const CLINICAL_EXTRACTION_ITEMS: readonly ClinicalExtractionItem[] = [
  {
    icon: 'heartbeat',
    title: 'Симптомы и жалобы',
    detail: 'выделим ключевые проявления, длительность и отрицания',
  },
  {
    icon: 'sliders-horizontal',
    title: 'Данные пациента',
    detail: 'учтём возраст, пол, анализы и числовые показатели',
  },
  {
    icon: 'books',
    title: 'Клинические рекомендации и МКБ',
    detail: 'подберём исходные документы и фрагменты по смыслу',
  },
  {
    icon: 'pill',
    title: 'Препараты, шкалы и расчёты',
    detail: 'найдём подходящие калькуляторы, опросники и инструкции',
  },
];

/**
 * Paper-style card shown in Clinical Breakdown mode before a case is entered so the section area
 * is never a blank void (owner 2026-12-02).
 */
export function ClinicalAnalysisEmptyCard(): JSX.Element {
  return (
    <section
      class="clinical-analysis-paper"
      aria-label="Что вычленяет клинический разбор"
      data-testid="clinical-analysis-empty"
    >
      <header class="clinical-analysis-paper__header">
        <span class="clinical-analysis-paper__emblem" aria-hidden="true">
          <AppGlyph name="brain-fill" class="clinical-analysis-paper__emblem-icon" />
        </span>
        <div class="clinical-analysis-paper__heading">
          <h2 class="clinical-analysis-paper__title">Лист клинического разбора</h2>
          <p class="clinical-analysis-paper__lead">
            Опишите случай свободным текстом — попробуем вычленить всё необходимое и подобрать
            исходные материалы.
          </p>
        </div>
      </header>
      <ul class="clinical-analysis-paper__list">
        <For each={CLINICAL_EXTRACTION_ITEMS}>
          {(item) => (
            <li class="clinical-analysis-paper__item">
              <span class="clinical-analysis-paper__item-mark" aria-hidden="true">
                <AppGlyph name={item.icon} class="clinical-analysis-paper__item-icon" />
              </span>
              <span class="clinical-analysis-paper__item-copy">
                <strong class="clinical-analysis-paper__item-title">{item.title}</strong>
                <span class="clinical-analysis-paper__item-detail">{item.detail}</span>
              </span>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/**
 * Compact status bar for Clinical Breakdown:
 * - Before a query is entered (empty mode): one quiet row with the «?» explanation.
 * - While searching/refining (`stage !== undefined`): live stage + progress bar + active chips.
 * - Once search finishes (`hideWhenIdle && stage === undefined`): hidden automatically so results
 *   start right below the compact «Детали разбора» row without stacked status boxes.
 */
export function ClinicalAnalysisNote(props: {
  readonly stage?: ClinicalStage | undefined;
  readonly progressText?: string | undefined;
  readonly aspectLabel?: string | undefined;
  readonly audienceLabel?: string | undefined;
  readonly specialtySummary?: string | undefined;
  readonly autoEnabled?: boolean | undefined;
  /** Hide the note once the search pass completes and results are on screen. */
  readonly hideWhenIdle?: boolean | undefined;
}): JSX.Element {
  const [helpOpen, setHelpOpen] = createSignal(false);
  const running = () => props.stage !== undefined;
  const visible = () => running() || !props.hideWhenIdle;
  const statusLine = () =>
    running()
      ? (props.progressText ?? (props.stage ? CLINICAL_STAGE_LABEL[props.stage] : undefined))
      : undefined;
  const hasMetaChips = () =>
    running() &&
    Boolean(
      props.aspectLabel || props.audienceLabel || props.specialtySummary || props.autoEnabled,
    );
  return (
    <Show when={visible()}>
      <aside
        class="clinical-analysis-note"
        classList={{ 'clinical-analysis-note--with-meta': hasMetaChips() }}
        aria-label="О клиническом разборе"
        aria-busy={running()}
      >
        <div class="clinical-analysis-note__row">
          <AppGlyph name="brain-fill" class="clinical-analysis-note__icon" />
          <span class="clinical-analysis-note__label">Клинический разбор</span>
          <span class="clinical-analysis-note__stage" role="status">
            <Show when={statusLine()} keyed>
              {(line) => <span class="clinical-analysis-note__stage-text">{line}</span>}
            </Show>
          </span>
          <SheetPopover
            open={helpOpen()}
            onOpenChange={setHelpOpen}
            title="Клинический разбор"
            placement="bottom-end"
            triggerClass="clinical-analysis-note__help"
            triggerLabel="О клиническом разборе"
            triggerTitle="О клиническом разборе"
            trigger="?"
            contentClass="clinical-analysis-note__sheet"
          >
            <p class="clinical-analysis-note__text">
              Выделяет клинический аспект (симптомы, критерии, лечение, классификацию, патогенез),
              возраст пациента и подходящие профили специальностей, подбирая исходные документы и
              нужные разделы клинических рекомендаций.
            </p>
          </SheetPopover>
        </div>
        <Show when={hasMetaChips()}>
          <div class="clinical-analysis-note__chips">
            <Show when={props.autoEnabled}>
              <span class="clinical-analysis-note__chip clinical-analysis-note__chip--auto">
                Авто
              </span>
            </Show>
            <Show when={props.aspectLabel}>
              {(label) => (
                <span class="clinical-analysis-note__chip clinical-analysis-note__chip--aspect">
                  {label()}
                </span>
              )}
            </Show>
            <Show when={props.audienceLabel}>
              {(label) => (
                <span class="clinical-analysis-note__chip clinical-analysis-note__chip--audience">
                  {label()}
                </span>
              )}
            </Show>
            <Show when={props.specialtySummary}>
              {(summary) => (
                <span class="clinical-analysis-note__chip clinical-analysis-note__chip--profile">
                  {summary()}
                </span>
              )}
            </Show>
          </div>
        </Show>
        <span
          class="clinical-analysis-note__progress"
          classList={{ 'clinical-analysis-note__progress--running': running() }}
          aria-hidden="true"
        />
      </aside>
    </Show>
  );
}
