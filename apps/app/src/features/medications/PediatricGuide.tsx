import { createMemo, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { SelectField } from '@/components/SelectField';
import { PediatricDrugFacts } from '@/features/medications/codebook/PediatricDrugFacts';
import {
  dosesAtAge,
  guideEntries,
  indicationsAtAge,
} from '@/features/medications/codebook/pediatric-guide';
import { hashWithSearchQuery } from '@/features/search/search-query-route';
import '@/features/medications/pediatric-guide.css';

const ageOptions = [
  { value: '', label: 'Любой возраст' },
  ...Array.from({ length: 18 }, (_, age) => ({
    label: age === 0 ? 'До года' : String(age),
    value: String(age),
  })),
];
const entries = [...guideEntries].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
export default function PediatricGuide(): JSX.Element {
  const [age, setAge] = createSignal('');
  const [name, setName] = createSignal('');
  const years = () => (age() === '' ? undefined : Number(age()));
  const available = createMemo(() =>
    entries.filter(
      (entry) =>
        age() === '' ||
        indicationsAtAge(entry, years()).length ||
        dosesAtAge(entry, years()).length,
    ),
  );
  const current = () => available().find((entry) => entry.name === name());
  let list: HTMLFieldSetElement | undefined;
  let details: HTMLDivElement | undefined;
  onMount(() => {
    if (!list) return;
    // The selected row may be far below the fold when a phone expands to a tablet.
    const observer = new ResizeObserver(() => {
      if (list?.clientHeight) {
        list
          .querySelector('.pediatric-guide__drug--selected')
          ?.scrollIntoView({ block: 'nearest' });
      }
    });
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });
  return (
    <div class="pediatric-guide pediatric-guide--browser">
      <div class="pediatric-guide__filters">
        <SelectField
          label="Возраст, лет"
          options={ageOptions}
          value={age()}
          onChange={(e) => setAge(e.currentTarget.value)}
        />
        <Show when={age() !== ''}>
          <p class="pediatric-guide__caption">
            Возрастные группы из книги и инструкций США. Найдено {available().length} из{' '}
            {entries.length}.
          </p>
        </Show>
        <SelectField
          label="Препарат"
          class="pediatric-guide__picker"
          value={current()?.name ?? ''}
          options={[
            { label: available().length ? 'Выберите препарат' : 'Нет совпадений', value: '' },
            ...available().map((entry) => ({ value: entry.name, label: entry.name })),
          ]}
          disabled={!available().length}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <fieldset ref={list} class="pediatric-guide__list" aria-label="Препараты">
          <For each={available()}>
            {(entry) => (
              <button
                type="button"
                class="pediatric-guide__drug"
                classList={{ 'pediatric-guide__drug--selected': current() === entry }}
                aria-pressed={current() === entry}
                onClick={() => {
                  setName(entry.name);
                  details?.scrollTo({ top: 0 });
                }}
              >
                {entry.name}
              </button>
            )}
          </For>
        </fieldset>
      </div>
      <div ref={details} class="pediatric-guide__details">
        <Show
          when={current()}
          fallback={
            <div class="pediatric-guide__empty">
              <AppGlyph name="pill" class="pediatric-guide__empty-icon" />
              {available().length ? 'Выберите препарат' : 'Нет совпадений для этого возраста'}
            </div>
          }
        >
          {(entry) => (
            <>
              <a class="pediatric-guide__link" href={hashWithSearchQuery('#/search', entry().name)}>
                Найти в MiniMed · {entry().name}
              </a>
              <PediatricDrugFacts entry={entry()} age={years()} />
            </>
          )}
        </Show>
      </div>
    </div>
  );
}
