import { For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { EXTRA_INTERACTION_EXAMPLES, PRIMARY_INTERACTION_EXAMPLE } from './interaction-preview';
import './drug-interactions-empty.css';

/**
 * Placeholder-style live example shown when no drugs are added and the input is still empty.
 * Disappears cleanly as soon as the user begins typing or selects any drug.
 */
export function InteractionEmptyPreview(props: {
  readonly ready: boolean;
  readonly onOpenExample: (slugs: readonly [string, string]) => void;
}): JSX.Element {
  return (
    <section
      class="interaction-preview"
      aria-label="Пример проверки взаимодействий"
      data-testid="interaction-empty-preview"
    >
      <div class="interaction-preview__head">
        <span class="interaction-preview__badge">Пример</span>
        <p class="interaction-preview__caption">
          Начните вводить препарат выше — пример скроется автоматически
        </p>
      </div>

      <article class="interaction-preview__card" aria-label={PRIMARY_INTERACTION_EXAMPLE.label}>
        <div class="interaction-preview__card-top">
          <h3 class="interaction-preview__pair">{PRIMARY_INTERACTION_EXAMPLE.label}</h3>
          <span class="interaction-preview__risk">Высокий риск</span>
        </div>
        <div class="interaction-preview__excerpt">
          <span class="interaction-preview__section">Взаимодействие с другими ЛС</span>
          <p class="interaction-preview__text">
            Совместное применение с <mark class="interaction-preview__mark">НПВП (ибупрофен)</mark>{' '}
            повышает риск желудочно-кишечных кровотечений и усиливает антикоагулянтное действие
            варфарина.
          </p>
        </div>
        <div class="interaction-preview__actions">
          <Button
            type="button"
            variant="secondary"
            class="interaction-preview__open"
            data-testid="interaction-open-example"
            icon={<AppGlyph name="arrow-right" />}
            disabled={!props.ready}
            onClick={() => props.onOpenExample(PRIMARY_INTERACTION_EXAMPLE.slugs)}
          >
            Открыть этот пример
          </Button>
        </div>
      </article>

      <Show when={EXTRA_INTERACTION_EXAMPLES.length > 0}>
        <div class="interaction-preview__more">
          <span class="interaction-preview__more-label">Другие примеры:</span>
          <For each={EXTRA_INTERACTION_EXAMPLES}>
            {(example) => (
              <button
                type="button"
                class="interaction-preview__chip"
                disabled={!props.ready}
                data-testid="interaction-example-chip"
                onClick={() => props.onOpenExample(example.slugs)}
              >
                {example.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}
