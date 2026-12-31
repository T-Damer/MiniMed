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
import { directory } from '@/features/antimicrobial-spectrum/directory';
import { InfectionBrief } from '@/features/antimicrobial-spectrum/InfectionBrief';
import { type Infection, infections } from '@/features/antimicrobial-spectrum/infections';
import { MicrobePortrait } from '@/features/antimicrobial-spectrum/MicrobePortrait';
import { briefSources } from '@/features/antimicrobial-spectrum/references';
import {
  activity,
  activityLevels,
  spectrumGroups,
  spectrumPath,
  spectrumState,
} from '@/features/antimicrobial-spectrum/spectrum';
import { spectrumSource } from '@/features/antimicrobial-spectrum/spectrum-data';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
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
  const params = new URLSearchParams(props.query);
  const profile = selected && directory[selected.name];
  const [disease, setDisease] = createSignal<Infection | undefined>(
    profile?.diseases.find((id) => id === params.get('disease')) ?? profile?.diseases[0],
  );
  const [compare, setCompare] = createSignal(
    selected?.axis === 'organism' && params.get('view') === 'activity',
  );
  const reading = () => Boolean(profile) && !compare();
  const [axis, setAxis] = createSignal(initial.axis);
  const [query, setQuery] = createSignal(initial.query);
  const filter = createDebouncedValue(query, 120);
  const virusIndex = () => !selected && axis() === 'virus';
  const groups = createMemo(() => spectrumGroups(selected, axis(), filter()));
  const changeFilter = (value: string) => {
    setQuery(value);
    const id = disease();
    replaceToolUrl(
      SPECTRUM_TOOL.href,
      spectrumPath(
        selected && id ? { ...selected, disease: id } : selected,
        axis(),
        value,
        compare(),
      ),
    );
  };
  const placeholder = !selected
    ? 'Препарат, возбудитель, симптомы'
    : selected.axis === 'agent'
      ? 'Найти микроорганизм'
      : 'Найти препарат';
  return (
    <section class="spectrum" aria-label={SPECTRUM_TOOL.title}>
      <Page
        hero={
          selected?.axis === 'virus' || (!selected && axis() === 'virus')
            ? PAGE_HEROES.viruses
            : PAGE_HEROES.spectrum
        }
        navigation={
          <NavBack
            class="spectrum__back knowledge-back-button"
            aria-label="Назад"
            onClick={() => navigateBack(selected ? SPECTRUM_TOOL.href : '#/search')}
          />
        }
        title={
          <Heading depth={1}>
            {reading() || (!selected && axis() === 'virus') ? 'Инфекции' : SPECTRUM_TOOL.title}
          </Heading>
        }
        description={
          reading()
            ? profile?.label
            : !selected && axis() === 'virus'
              ? 'Вирусные инфекции'
              : SPECTRUM_TOOL.description
        }
        helpTitle={reading() || virusIndex() ? 'Об инфекции' : 'Обозначения'}
        help={
          <div class="spectrum__legend">
            <Show
              when={!reading() && !virusIndex()}
              fallback="Чувствительность — доля заболевших, у которых тест положителен. Она зависит от тест-системы, сроков и материала. Указан обычный тип лаборатории. Сроки заразности и меры изоляции зависят от формы болезни, иммунитета и условий контакта. Код МКБ-10 относится к указанной форме заболевания."
            >
              <For each={activityLevels}>
                {(level) => (
                  <div class="spectrum__key">
                    <ActivityMark level={level} />
                    {level.label}
                  </div>
                )}
              </For>
            </Show>
          </div>
        }
        helpSources={
          profile && reading()
            ? briefSources(selected?.name ?? '', profile)
            : virusIndex()
              ? []
              : [spectrumSource]
        }
      />
      <Show when={selected}>
        {(item) => (
          <Show when={profile} fallback={<h2 class="spectrum__name">{item().name}</h2>}>
            {(organism) => (
              <>
                <div class="microbe">
                  <MicrobePortrait name={item().name} profile={organism()} />
                  <div class="microbe__body">
                    <h2 class="spectrum__name">{item().name}</h2>
                    <Show when={reading()} fallback={organism().label}>
                      <BriefLinkedText text={organism().note} />
                    </Show>
                  </div>
                </div>
                <Show when={item().axis === 'organism'}>
                  <SegmentedControl
                    stretch
                    label="Карточка бактерии"
                    options={[
                      { value: 'brief', label: 'Бриф' },
                      { value: 'activity', label: 'Спектр' },
                    ]}
                    value={compare() ? 'activity' : 'brief'}
                    onChange={(value) => {
                      setCompare(value === 'activity');
                      changeFilter(query());
                    }}
                  />
                </Show>
              </>
            )}
          </Show>
        )}
      </Show>
      <Show when={reading() && profile}>
        {(organism) => (
          <Show when={disease()}>
            {(id) => (
              <InfectionBrief
                name={selected?.name ?? ''}
                profile={organism()}
                current={id()}
                onSelect={(next) => {
                  setDisease(next);
                  changeFilter(query());
                }}
              />
            )}
          </Show>
        )}
      </Show>
      <Show when={!reading()}>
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
              { value: 'organism', label: 'Бактерии' },
              { value: 'virus', label: 'Вирусы' },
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
                      pushRoute(spectrumPath(item, item.axis, '', selected?.axis === 'agent'));
                      window.scrollTo({ top: 0, behavior: 'instant' });
                    }}
                    leading={!selected ? thumbnail(item.name) : undefined}
                    subtitle={
                      !selected &&
                      (item.disease
                        ? (item.bySymptoms ? 'По симптомам · ' : '') +
                          infections[item.disease].title
                        : directory[item.name]?.label)
                    }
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
      </Show>
    </section>
  );
}

function thumbnail(name: string) {
  const profile = directory[name];
  return profile ? <MicrobePortrait small name={name} profile={profile} /> : undefined;
}
