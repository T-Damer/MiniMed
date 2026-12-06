import { createSignal, For, type JSX, Show } from 'solid-js';

import { ScrollStripArrows } from '@/components/ScrollStripArrows';
import type { AvailableCalculatorDefinition } from '@/features/calculators/calculator-types';

/** The calculators opened last, as one compact row of chips at the top of the calculators list. */
export function RecentCalculatorsRow(props: {
  readonly calculators: readonly AvailableCalculatorDefinition[];
  readonly onOpen: (definition: AvailableCalculatorDefinition) => void;
}): JSX.Element {
  const [strip, setStrip] = createSignal<HTMLElement>();
  return (
    <Show when={props.calculators.length > 0}>
      <nav
        class="recent-calculators"
        aria-label="История калькуляторов"
        data-testid="recent-calculators"
      >
        <span class="recent-calculators__label">История</span>
        <div class="scroll-strip">
          <ul ref={setStrip} class="recent-calculators__list">
            <For each={props.calculators}>
              {(definition) => (
                <li class="recent-calculators__item">
                  <button
                    type="button"
                    class="recent-calculators__chip"
                    title={definition.title}
                    data-testid={`recent-calculator-${definition.id}`}
                    onClick={() => props.onOpen(definition)}
                  >
                    {definition.shortTitle}
                  </button>
                </li>
              )}
            </For>
          </ul>
          <ScrollStripArrows target={strip} label="калькуляторы" />
        </div>
      </nav>
    </Show>
  );
}
