import '@/features/medications/codebook/BriefLinkedText.css';
import { For, type JSX, Match, Switch } from 'solid-js';

import { openAssessment } from '@/features/assessments/assessment-links';
import { openCalculator } from '@/features/calculators/calculator-links';
import { segmentBriefText } from '@/features/medications/codebook/brief-linked-text';
import { openReaderDictionary } from '@/features/reader-dictionary/reader-dictionary-state';
import { afterLayersClosed } from '@/state/history-layer';

export function BriefLinkedText(props: {
  readonly text: string;
  readonly class?: string | undefined;
  readonly onOpenAtc?: ((code: string) => void) | undefined;
}): JSX.Element {
  const tokens = () => segmentBriefText(props.text);
  return (
    <span class={props.class ?? 'brief-linked-text'}>
      <For each={tokens()}>
        {(tok) => (
          <Switch fallback={tok.value}>
            <Match when={tok.kind === 'calculator'}>
              <button
                type="button"
                class="brief-linked-text__link brief-linked-text__link--tool"
                onClick={(event) => {
                  event.stopPropagation();
                  if (tok.kind === 'calculator') {
                    afterLayersClosed(() => openCalculator(tok.slug));
                  }
                }}
              >
                {tok.value}
              </button>
            </Match>
            <Match when={tok.kind === 'assessment'}>
              <button
                type="button"
                class="brief-linked-text__link brief-linked-text__link--tool"
                onClick={(event) => {
                  event.stopPropagation();
                  if (tok.kind === 'assessment') {
                    afterLayersClosed(() => openAssessment(tok.slug));
                  }
                }}
              >
                {tok.value}
              </button>
            </Match>
            <Match when={tok.kind === 'atc'}>
              <button
                type="button"
                class="brief-linked-text__link brief-linked-text__link--atc"
                onClick={(event) => {
                  event.stopPropagation();
                  if (tok.kind !== 'atc') return;
                  if (props.onOpenAtc) {
                    props.onOpenAtc(tok.code);
                  } else {
                    afterLayersClosed(() => {
                      window.location.hash = `#/modules/documents/medications/atc/${encodeURIComponent(tok.code)}`;
                    });
                  }
                }}
              >
                {tok.value}
              </button>
            </Match>
            <Match when={tok.kind === 'term'}>
              <button
                type="button"
                class="brief-linked-text__link brief-linked-text__link--term"
                onClick={(event) => {
                  event.stopPropagation();
                  if (tok.kind === 'term') openReaderDictionary(tok.query);
                }}
              >
                {tok.value}
              </button>
            </Match>
          </Switch>
        )}
      </For>
    </span>
  );
}
