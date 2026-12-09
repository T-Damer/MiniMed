import { createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { loadDrugCodebook } from '@/features/medications/codebook/drug-codebook-load';
import {
  type DrugSafetyEntry,
  type EvaluatedDrugClassSafety,
  evaluateDrugClassSafety,
  type ParsedDrugClassSafetyQuery,
} from '@/features/search/drug-class-safety-query';
import { pluralRu } from '@/i18n/labels';
import { openDocumentInArchive } from '@/state/document-navigation';
import { createQuietResource } from '@/state/quiet-resource';

import '@/features/search/drug-class-safety-card.css';

const INITIAL_PER_BUCKET = 8;

function SafetyBucket(props: {
  readonly title: string;
  readonly tone: 'ok' | 'warn' | 'danger';
  readonly items: readonly DrugSafetyEntry[];
}): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const canFold = () => props.items.length - INITIAL_PER_BUCKET >= 3;
  const shown = () =>
    canFold() && !expanded() ? props.items.slice(0, INITIAL_PER_BUCKET) : props.items;
  const hiddenCount = () => Math.max(0, props.items.length - shown().length);

  return (
    <Show when={props.items.length > 0}>
      <div class={`drug-class-safety__bucket drug-class-safety__bucket--${props.tone}`}>
        <div class="drug-class-safety__bucket-head">
          <span class={`drug-class-safety__dot drug-class-safety__dot--${props.tone}`} />
          <strong class="drug-class-safety__bucket-title">{props.title}</strong>
          <span class="drug-class-safety__bucket-count">{props.items.length}</span>
        </div>
        <div class="drug-class-safety__chips">
          <For each={shown()}>
            {(item) => (
              <button
                type="button"
                class="drug-class-safety__chip"
                onClick={() => openDocumentInArchive(`esklp.mnn.${item.slug}`, null)}
              >
                <span class="drug-class-safety__chip-name">{item.inn}</span>
                <Show when={item.note}>
                  {(note) => <span class="drug-class-safety__chip-note">{note()}</span>}
                </Show>
              </button>
            )}
          </For>
          <Show when={canFold()}>
            <button
              type="button"
              class="drug-class-safety__more"
              aria-expanded={expanded()}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded()
                ? 'Свернуть'
                : `Ещё ${hiddenCount()} ${pluralRu(hiddenCount(), 'препарат', 'препарата', 'препаратов')}`}
            </button>
          </Show>
        </div>
      </div>
    </Show>
  );
}

export function DrugClassSafetyCard(props: {
  readonly query: ParsedDrugClassSafetyQuery;
}): JSX.Element {
  const evaluation = createQuietResource(
    () => props.query,
    async (query): Promise<EvaluatedDrugClassSafety | null> => {
      const loaded = await loadDrugCodebook();
      if (!loaded) return null;
      return evaluateDrugClassSafety(loaded.pack, query);
    },
  );

  const primaryAtc = () => props.query.atcPrefixes[0];
  const hasAny = () => {
    const ev = evaluation.value();
    if (!ev) return false;
    return ev.allowed.length + ev.caution.length + ev.contraindicated.length > 0;
  };

  return (
    <Show when={hasAny()}>
      <section
        class="drug-class-safety paper-card"
        aria-label={`${props.query.classLabel} ${props.query.constraintLabel}`}
        data-testid="drug-class-safety-card"
      >
        <header class="drug-class-safety__header">
          <div class="drug-class-safety__title-row">
            <AppGlyph name="pill" class="drug-class-safety__icon" />
            <h2 class="drug-class-safety__title">
              {props.query.classLabel} {props.query.constraintLabel}
            </h2>
          </div>
          <Show when={primaryAtc()}>
            {(atc) => (
              <button
                type="button"
                class="drug-class-safety__atc-btn"
                onClick={() => {
                  window.location.hash = `#/modules/documents/medications/atc/${encodeURIComponent(atc())}`;
                }}
              >
                Группа {atc()} ↗
              </button>
            )}
          </Show>
        </header>

        <Show when={evaluation.value()}>
          {(ev) => (
            <div class="drug-class-safety__buckets">
              <Show when={props.query.polarity !== 'contraindicated'}>
                <SafetyBucket title="Разрешены" tone="ok" items={ev().allowed} />
                <SafetyBucket title="С осторожностью" tone="warn" items={ev().caution} />
              </Show>
              <Show when={props.query.polarity !== 'allowed'}>
                <SafetyBucket title="Противопоказаны" tone="danger" items={ev().contraindicated} />
              </Show>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );
}
