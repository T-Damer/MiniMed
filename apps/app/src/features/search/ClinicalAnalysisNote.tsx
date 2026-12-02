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
 * «Клинический разбор» above the results while the mode is on: one quiet line, the explanation of
 * what the mode does sits behind its «?» button instead of in the page. While the pass runs, the
 * row says which stage it is in and a thin bar moves along its bottom edge: progress in place,
 * never a spinner of its own.
 */
export function ClinicalAnalysisNote(props: {
  readonly stage?: ClinicalStage | undefined;
}): JSX.Element {
  const [helpOpen, setHelpOpen] = createSignal(false);
  return (
    <aside
      class="clinical-analysis-note"
      aria-label="О клиническом разборе"
      aria-busy={props.stage !== undefined}
    >
      <AppGlyph name="brain-fill" class="clinical-analysis-note__icon" />
      <span class="clinical-analysis-note__label">Клинический разбор</span>
      <span class="clinical-analysis-note__stage" role="status">
        <Show when={props.stage} keyed>
          {(stage) => (
            <span class="clinical-analysis-note__stage-text">{CLINICAL_STAGE_LABEL[stage]}</span>
          )}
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
          Читает случай, описанный свободным текстом: выделяет симптомы, факты и отрицания и ищет
          рекомендации по смыслу. В выдаче — исходные документы.
        </p>
      </SheetPopover>
      <span
        class="clinical-analysis-note__progress"
        classList={{ 'clinical-analysis-note__progress--running': props.stage !== undefined }}
        aria-hidden="true"
      />
    </aside>
  );
}
