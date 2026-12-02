import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import {
  type ClinicalTermEntry,
  KI_EXPLANATION,
  tokenizeClinicalTerms,
} from '@/features/medications/pharmacology/clinical-terms';

import '@/features/medications/pharmacology/drug-pinned-facts.css';

/**
 * Renders clinical prose with interactive inline abbreviation buttons (e.g. ЭПС, ГЭБ, P-gp, QTc).
 * Tapping any recognized term reveals a compact inline explanation card right below the text
 * without layout-breaking popups or z-index fights inside sheets.
 */
export function ClinicalTermText(props: {
  readonly text: string;
  readonly class?: string | undefined;
}): JSX.Element {
  const segments = createMemo(() => tokenizeClinicalTerms(props.text));
  const [activeTerm, setActiveTerm] = createSignal<ClinicalTermEntry | null>(null);

  return (
    <span class={`drug-term-text${props.class ? ` ${props.class}` : ''}`}>
      <For each={segments()}>
        {(seg) =>
          seg.kind === 'text' ? (
            seg.value
          ) : (
            <button
              type="button"
              class="drug-term-inline"
              classList={{ 'drug-term-inline--open': activeTerm()?.key === seg.entry.key }}
              aria-expanded={activeTerm()?.key === seg.entry.key}
              aria-label={`${seg.entry.label} — ${seg.entry.expansion}`}
              title={`${seg.entry.expansion} (нажмите для пояснения)`}
              onClick={(event) => {
                event.stopPropagation();
                setActiveTerm((prev) => (prev?.key === seg.entry.key ? null : seg.entry));
              }}
            >
              {seg.value}
            </button>
          )
        }
      </For>
      <Show when={activeTerm()}>
        {(term) => (
          <span class="drug-term-note" role="note" data-testid={`clinical-term-note-${term().key}`}>
            <span class="drug-term-note__head">
              <strong class="drug-term-note__title">
                {term().label} — {term().expansion}
              </strong>
              <button
                type="button"
                class="drug-term-note__close"
                aria-label="Скрыть пояснение"
                onClick={(event) => {
                  event.stopPropagation();
                  setActiveTerm(null);
                }}
              >
                <AppGlyph name="close" class="drug-term-note__close-icon" />
              </button>
            </span>
            <span class="drug-term-note__body">{term().description}</span>
          </span>
        )}
      </Show>
    </span>
  );
}

/**
 * Compact `Ki` display paired with an inline `?` toggle button explaining what Ki (nM) means.
 */
export function KiHintBadge(props: {
  readonly kiNm: string;
  readonly inline?: boolean | undefined;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);

  return (
    <span class="drug-ki-hint" classList={{ 'drug-ki-hint--inline': props.inline === true }}>
      <span class="drug-ki-hint__row">
        <span class="drug-ki-hint__value">Ki {props.kiNm}</span>
        <button
          type="button"
          class="drug-ki-hint__btn"
          classList={{ 'drug-ki-hint__btn--open': open() }}
          data-testid="drug-ki-help-btn"
          aria-expanded={open()}
          aria-label="Что означает Ki?"
          title="Что означает Ki?"
          onClick={(event) => {
            event.stopPropagation();
            setOpen((prev) => !prev);
          }}
        >
          <AppGlyph name="question" class="drug-ki-hint__icon" />
        </button>
      </span>
      <Show when={open()}>
        <span class="drug-term-note" role="note" data-testid="drug-ki-help-note">
          <span class="drug-term-note__head">
            <strong class="drug-term-note__title">Константа ингибирования Ki</strong>
            <button
              type="button"
              class="drug-term-note__close"
              aria-label="Скрыть пояснение Ki"
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
              }}
            >
              <AppGlyph name="close" class="drug-term-note__close-icon" />
            </button>
          </span>
          <span class="drug-term-note__body">{KI_EXPLANATION}</span>
        </span>
      </Show>
    </span>
  );
}
