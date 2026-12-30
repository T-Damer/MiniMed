import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { createDebouncedValue } from '@/components/debounced-value';
import { EmptyState } from '@/components/EmptyState';
import { ListGroup, ListRow } from '@/components/ListRow';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { SearchField } from '@/components/SearchField';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Heading } from '@/components/Text';
import {
  activity,
  activityLevels,
  spectrumGroups,
  spectrumPath,
  spectrumState,
} from '@/features/antimicrobial-spectrum/spectrum';
import { spectrumSource } from '@/features/antimicrobial-spectrum/spectrum-data';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import { navigateBack, pushRoute } from '@/state/app-back';
import { replaceToolUrl } from '@/state/tool-url-state';

import '@/features/antimicrobial-spectrum/spectrum.css';

function ActivityMark(props: { readonly level: (typeof activityLevels)[number] }): JSX.Element {
  return (
    <span
      class="spectrum__mark"
      classList={{
        'spectrum__mark--active': props.level.symbol.includes('+'),
        'spectrum__mark--empty': props.level.code === '.',
      }}
      aria-label={props.level.label}
      role="img"
    >
      {props.level.symbol}
    </span>
  );
}

export function SpectrumWorkspace(props: { readonly query: string }): JSX.Element {
  const initial = spectrumState(props.query);
  const selected = initial.selected;
  const [axis, setAxis] = createSignal(initial.axis);
  const [query, setQuery] = createSignal(initial.query);
  const filter = createDebouncedValue(query, 120);
  const groups = createMemo(() => spectrumGroups(selected, axis(), filter()));
  const changeFilter = (value: string) => {
    setQuery(value);
    replaceToolUrl(SPECTRUM_TOOL.href, spectrumPath(selected, axis(), value));
  };
  const placeholder = !selected
    ? 'Препарат или микроорганизм'
    : selected.axis === 'agent'
      ? 'Найти микроорганизм'
      : 'Найти препарат';
  return (
    <section class="spectrum" aria-label={SPECTRUM_TOOL.title}>
      <Page
        hero={PAGE_HEROES.medications}
        navigation={
          <NavBack
            class="spectrum__back knowledge-back-button"
            aria-label="Назад"
            onClick={() => navigateBack(selected ? SPECTRUM_TOOL.href : '#/search')}
          />
        }
        title={<Heading depth={1}>{SPECTRUM_TOOL.title}</Heading>}
        description={SPECTRUM_TOOL.description}
        helpTitle="Обозначения"
        help={
          <div class="spectrum__legend">
            <For each={activityLevels}>
              {(level) => (
                <div class="spectrum__key">
                  <ActivityMark level={level} />
                  {level.label}
                </div>
              )}
            </For>
          </div>
        }
        helpSources={[spectrumSource]}
      />
      <Show when={selected}>{(item) => <h2 class="spectrum__name">{item().name}</h2>}</Show>
      <SearchField
        class="spectrum__search"
        label={placeholder}
        hideLabel
        placeholder={placeholder}
        value={query()}
        onInput={changeFilter}
        onClear={() => changeFilter('')}
      />
      <Show when={!selected && !filter().trim()}>
        <SegmentedControl
          stretch
          label="Показать список"
          options={[
            { value: 'agent', label: 'Препараты' },
            { value: 'organism', label: 'Микроорганизмы' },
          ]}
          value={axis()}
          onChange={(value) => {
            setAxis(value);
            changeFilter('');
          }}
        />
      </Show>
      <For
        each={groups()}
        fallback={
          <EmptyState
            glyph="search"
            title="Ничего не найдено"
            text="Проверьте название или введите его часть."
          />
        }
      >
        {(group) => (
          <ListGroup heading={group.title} class="spectrum__group">
            <For each={group.items}>
              {(item) => (
                <ListRow
                  onClick={() => {
                    pushRoute(spectrumPath(item, item.axis, ''));
                    window.scrollTo({ top: 0, behavior: 'instant' });
                  }}
                  title={<span class="spectrum__label">{item.name}</span>}
                  value={
                    <Show when={selected && activity(selected, item)}>
                      {(level) => <ActivityMark level={level()} />}
                    </Show>
                  }
                />
              )}
            </For>
          </ListGroup>
        )}
      </For>
    </section>
  );
}
