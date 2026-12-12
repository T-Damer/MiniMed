import { createSignal, For, type JSX, Show } from 'solid-js';
import { HelpSources } from '@/components/HelpSources';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { narcologyDecks, narcologySources } from '@/features/medications/flashcards/narcology';
import { openDocumentOverlay } from '@/state/document-navigation';

export function NarcologyReview(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <details class="med-flashcards__review" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary class="med-flashcards__summary">Сравнить состояния</summary>
      <Show when={open()}>
        <div class="med-flashcards__cases">
          <For each={narcologyDecks.flatMap((deck) => deck.cards)}>
            {(card) => (
              <article class="med-flashcards__case">
                <div class="med-flashcards__deck-head">
                  <strong class="med-flashcards__deck-title">
                    <BriefLinkedText text={card.title} />
                  </strong>
                  <Show when={card.documentId}>
                    {(id) => (
                      <button
                        type="button"
                        class="med-flashcards__back-btn"
                        aria-label={`Открыть КР · ${card.title}`}
                        onClick={() => openDocumentOverlay(id())}
                      >
                        КР
                      </button>
                    )}
                  </Show>
                </div>
                <dl class="med-flashcards__facts">
                  <For each={card.facts}>
                    {(fact) => (
                      <div class="med-flashcards__fact">
                        <dt class="med-flashcards__fact-label">{fact.label}</dt>
                        <dd class="med-flashcards__fact-value">
                          <BriefLinkedText text={fact.value} />
                        </dd>
                      </div>
                    )}
                  </For>
                </dl>
              </article>
            )}
          </For>
        </div>
        <HelpSources sources={narcologySources} />
      </Show>
    </details>
  );
}
