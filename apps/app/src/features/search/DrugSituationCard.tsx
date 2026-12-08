import type { MedicalCore } from '@localmed/contracts';
import { For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import type { DoseIndex } from '@/features/prescription/dose-index';
import {
  extractSituationDosingPassages,
  type ParsedDrugSituationQuery,
  type SituationDosingMatch,
} from '@/features/search/drug-situation-query';
import { openDocumentInArchive } from '@/state/document-navigation';
import { createQuietResource } from '@/state/quiet-resource';

import '@/features/search/drug-situation-card.css';

/**
 * Surfaces verbatim dosing and administration routes from the official instruction(s) of a drug
 * when the clinician queries `<drug> <clinical situation>` (e.g. «Диазепам судорожный припадок»).
 * Reads the linked instruction documents directly by ID so dosing appears immediately without
 * waiting for a full-corpus lexical search.
 */
export function DrugSituationCard(props: {
  readonly core: MedicalCore | undefined;
  readonly index: DoseIndex;
  readonly query: ParsedDrugSituationQuery;
}): JSX.Element {
  const matches = createQuietResource(
    () => {
      const core = props.core;
      return core ? { core, query: props.query, index: props.index } : undefined;
    },
    async ({ core, query, index }): Promise<readonly SituationDosingMatch[]> => {
      const found: SituationDosingMatch[] = [];
      for (const docId of query.documentIds.slice(0, 3)) {
        const result = await core.getDocument(docId);
        if (!result.ok) continue;
        const form = index.asset.documents[docId]?.f ?? null;
        const extracted = extractSituationDosingPassages(result.value, query, form);
        if (extracted) found.push(extracted);
        if (found.length >= 2) break;
      }
      return found.toSorted(
        (left, right) => Number(right.matchedSituation) - Number(left.matchedSituation),
      );
    },
  );

  const substanceDocumentId = () => `esklp.mnn.${props.query.slug}`;
  const availableForms = () =>
    props.query.documentIds
      .slice(0, 3)
      .map((docId) => props.index.asset.documents[docId])
      .filter((doc): doc is NonNullable<typeof doc> => Boolean(doc));

  return (
    <section
      class="drug-situation-card paper-card"
      aria-label={`Дозы и способ введения: ${props.query.drugLabel}`}
      data-testid="drug-situation-card"
    >
      <header class="drug-situation-card__header">
        <div class="drug-situation-card__heading">
          <span class="drug-situation-card__kicker">
            <AppGlyph name="pill" class="drug-situation-card__icon" />
            <span>Дозы и введение</span>
          </span>
          <div class="drug-situation-card__chips">
            <button
              type="button"
              class="drug-situation-card__drug-chip"
              onClick={() => openDocumentInArchive(substanceDocumentId(), null)}
            >
              {props.query.drugLabel}
            </button>
            <span class="drug-situation-card__situation-chip">{props.query.situation}</span>
          </div>
        </div>
      </header>

      <Show
        when={(matches.value()?.length ?? 0) > 0}
        fallback={
          <Show
            when={!matches.loading()}
            fallback={
              <p class="drug-situation-card__status" role="status">
                Открываем раздел дозирования…
              </p>
            }
          >
            <div class="drug-situation-card__fallback">
              <Show when={availableForms().length > 0}>
                <p class="drug-situation-card__fallback-note">
                  Доступные формы:{' '}
                  {availableForms()
                    .map((doc) => doc.f || doc.t)
                    .join('; ')}
                  .
                </p>
              </Show>
              <button
                type="button"
                class="drug-situation-card__open-btn"
                onClick={() => openDocumentInArchive(substanceDocumentId(), null)}
              >
                <span>Открыть карточку «{props.query.drugLabel}»</span>
                <AppGlyph name="arrow-right" class="drug-situation-card__open-icon" />
              </button>
            </div>
          </Show>
        }
      >
        <div class="drug-situation-card__items">
          <For each={matches.value()}>
            {(match) => (
              <article class="drug-situation-card__item">
                <div class="drug-situation-card__item-head">
                  <div class="drug-situation-card__item-meta">
                    <strong class="drug-situation-card__item-title">{match.title}</strong>
                    <Show when={match.form}>
                      {(form) => <span class="drug-situation-card__item-form">{form()}</span>}
                    </Show>
                  </div>
                  <button
                    type="button"
                    class="drug-situation-card__jump"
                    onClick={() => openDocumentInArchive(match.documentId, match.anchor)}
                  >
                    <span>К разделу</span>
                    <AppGlyph name="arrow-right" class="drug-situation-card__open-icon" />
                  </button>
                </div>
                <div class="drug-situation-card__passages">
                  <For each={match.passages}>
                    {(passage) => <p class="drug-situation-card__passage">{passage}</p>}
                  </For>
                </div>
              </article>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}
