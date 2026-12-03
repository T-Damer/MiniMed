import {
  type Accessor,
  createEffect,
  createSignal,
  For,
  type JSX,
  onCleanup,
  Show,
} from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import {
  getRecentDrugsSync,
  loadMergedRecentDrugs,
  MAX_RECENT_DRUGS,
  type RecentDrugEntry,
  subscribeRecentDrugs,
} from './recent-drugs';
import './recent-drugs-strip.css';

/**
 * Reactive list of recent drugs (explicit tool picks + opened medication tabs + searched drug
 * names). Immediately starts with the synchronous snapshot and updates as soon as search-history
 * drug matching finishes or any tool records a new drug.
 */
export function useRecentDrugs(limit = MAX_RECENT_DRUGS): Accessor<readonly RecentDrugEntry[]> {
  const [drugs, setDrugs] = createSignal<readonly RecentDrugEntry[]>(getRecentDrugsSync(limit));

  createEffect(() => {
    let active = true;
    let generation = 0;

    const refresh = (): void => {
      const current = ++generation;
      setDrugs(getRecentDrugsSync(limit));
      void loadMergedRecentDrugs(limit).then((merged) => {
        if (!active || current !== generation) return;
        setDrugs(merged);
      });
    };

    refresh();
    const unsubscribe = subscribeRecentDrugs(refresh);
    onCleanup(() => {
      active = false;
      unsubscribe();
    });
  });

  return drugs;
}

export interface RecentDrugsStripProps {
  readonly drugs: readonly RecentDrugEntry[];
  readonly onSelect: (drug: RecentDrugEntry) => void;
  /** Marks a drug as already added in the current tool (renders a checkmark and disables re-adding). */
  readonly isSelected?: (drug: RecentDrugEntry) => boolean;
  /** Disables all chips (e.g. when the tool has reached its maximum drug count). */
  readonly disabled?: boolean;
  /** Layout alignment: 'start' under inputs, 'center' inside centered empty states. */
  readonly align?: 'start' | 'center';
  readonly label?: string;
  readonly class?: string;
  readonly 'data-testid'?: string;
}

/**
 * Compact strip of recently picked/searched drugs offered across Prescription, Dosing, Comparison,
 * Interactions, and shared drug search inputs.
 */
export function RecentDrugsStrip(props: RecentDrugsStripProps): JSX.Element {
  const heading = (): string => props.label ?? 'Недавние';
  const centered = (): boolean => props.align === 'center';

  return (
    <Show when={props.drugs.length > 0}>
      <section
        class={`recent-drugs-strip${centered() ? ' recent-drugs-strip--center' : ''}${props.class ? ` ${props.class}` : ''}`}
        aria-label={heading()}
        data-testid={props['data-testid'] ?? 'recent-drugs-strip'}
      >
        <div class="recent-drugs-strip__header">
          <AppGlyph name="history" class="recent-drugs-strip__icon" />
          <span class="recent-drugs-strip__label">{heading()}</span>
        </div>
        <ul
          class="recent-drugs-strip__list"
          classList={{ 'recent-drugs-strip__list--center': centered() }}
        >
          <For each={props.drugs}>
            {(drug) => {
              const selected = (): boolean => props.isSelected?.(drug) ?? false;
              const disabled = (): boolean => Boolean(props.disabled) || selected();
              return (
                <li class="recent-drugs-strip__item">
                  <button
                    type="button"
                    class="recent-drugs-strip__chip"
                    classList={{ 'recent-drugs-strip__chip--selected': selected() }}
                    disabled={disabled()}
                    data-testid="recent-drug-chip"
                    onClick={() => props.onSelect(drug)}
                  >
                    <Show when={selected()}>
                      <AppGlyph name="check" class="recent-drugs-strip__chip-icon" />
                    </Show>
                    <span class="recent-drugs-strip__chip-text">{drug.name}</span>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </section>
    </Show>
  );
}
