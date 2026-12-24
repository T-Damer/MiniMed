import type { InformalMixtureMatch } from '@localmed/core';
import { type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { openDocumentInArchive } from '@/state/document-navigation';

import '@/features/search/informal-mixture-card.css';

export function InformalMixtureCard(props: {
  readonly mixture: InformalMixtureMatch;
  readonly relatedDocumentId?: string | undefined;
}): JSX.Element {
  return (
    <section
      class="informal-mixture-card paper-card"
      role="status"
      aria-label={`Неофициальное название: ${props.mixture.label}`}
      data-testid="informal-mixture-card"
    >
      <span class="informal-mixture-card__kicker">
        <AppGlyph name="info" class="informal-mixture-card__icon" />
        <span>Неофициальное название</span>
      </span>
      <h3 class="informal-mixture-card__title">{props.mixture.label}</h3>
      <p class="informal-mixture-card__body">{props.mixture.note}</p>
      <Show when={props.relatedDocumentId}>
        {(documentId) => (
          <div class="informal-mixture-card__actions">
            <button
              type="button"
              class="informal-mixture-card__source-button"
              onClick={() => openDocumentInArchive(documentId(), null)}
            >
              <AppGlyph name="book-open" class="informal-mixture-card__icon" />
              <span>
                {props.mixture.relatedDocumentTitle ?? 'Открыть клиническую рекомендацию'}
              </span>
            </button>
          </div>
        )}
      </Show>
    </section>
  );
}
