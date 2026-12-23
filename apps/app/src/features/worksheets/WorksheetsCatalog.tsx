import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { toast } from 'solid-sonner';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { createDebouncedValue } from '@/components/debounced-value';
import { EmptyState } from '@/components/EmptyState';
import type { HeaderAction } from '@/components/HeaderActions';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { SkeletonLines } from '@/components/SkeletonLines';
import { Heading } from '@/components/Text';
import { ASSIGNMENT_CHECKLIST } from '@/features/worksheets/assignment-memo';
import { createWorksheetLibrary } from '@/features/worksheets/worksheet-library';
import { matchesFuzzyQuery } from '@/state/fuzzy-text';
import {
  createUserWorksheetDraft,
  type UserWorksheet,
  WORKSHEET_GROUP_LABEL,
  WORKSHEET_GROUPS,
  type WorksheetGroup,
} from '@/state/user-worksheet-format';
import { createUserWorksheet } from '@/state/user-worksheets';

import '@/features/worksheets/worksheets.css';

export const WORKSHEET_GROUP_GLYPH: Readonly<Record<WorksheetGroup, AppGlyphName>> = {
  'self-monitoring': 'notepad',
  cognitive: 'brain',
  experiment: 'flask',
  activation: 'calendar-check',
  exposure: 'arrows-down-up',
  skills: 'leaf',
  education: 'book-open',
};

function WorksheetRow(props: {
  readonly worksheet: UserWorksheet;
  readonly onOpen: () => void;
}): JSX.Element {
  return (
    <li class="worksheets-catalog__item">
      <button type="button" class="worksheets-catalog__row" onClick={props.onOpen}>
        <AppGlyph
          name={WORKSHEET_GROUP_GLYPH[props.worksheet.group]}
          class="worksheets-catalog__glyph"
        />
        <span class="worksheets-catalog__copy">
          <span class="worksheets-catalog__name">{props.worksheet.title}</span>
          <Show when={props.worksheet.summary}>
            <span class="worksheets-catalog__summary">{props.worksheet.summary}</span>
          </Show>
        </span>
        <Show when={props.worksheet.draft}>
          <span class="worksheets-catalog__badge">черновик</span>
        </Show>
      </button>
    </li>
  );
}

/**
 * «Дневники и задания» (CBT1): the built-in CBT diaries and homework by section, and the doctor's
 * own versions saved in the library. A sheet opens its page: explanations, the patient's view,
 * printing, «Сохранить свою версию».
 */
export function WorksheetsCatalog(props: {
  readonly materials?: boolean;
  readonly onBack: () => void;
  readonly onOpen: (id: string) => void;
  readonly onEdit: (fileId: string) => void;
}): JSX.Element {
  const title = () => (props.materials ? 'Материалы для пациентов' : 'Дневники и задания');
  const [search, setSearch] = createSignal('');
  const settledQuery = createDebouncedValue(search, 150);
  const library = createWorksheetLibrary();

  const matches = (worksheet: UserWorksheet): boolean => {
    if (props.materials && worksheet.layout !== 'material') return false;
    const query = settledQuery().trim();
    return (
      !query ||
      matchesFuzzyQuery(query, [
        worksheet.title,
        worksheet.summary,
        WORKSHEET_GROUP_LABEL[worksheet.group],
      ])
    );
  };
  const ownShown = createMemo(() => library.personal().filter((item) => matches(item.worksheet)));
  const groups = createMemo(() =>
    WORKSHEET_GROUPS.map((group) => ({
      group,
      items: library.builtIns().filter((item) => item.group === group && matches(item)),
    })).filter((entry) => entry.items.length > 0),
  );
  const nothingFound = (): boolean =>
    !library.failed() && !library.pending() && ownShown().length === 0 && groups().length === 0;

  const createOwn = async (): Promise<void> => {
    try {
      const created = await createUserWorksheet(
        props.materials
          ? {
              ...createUserWorksheetDraft(),
              title: 'Новая памятка',
              group: 'education',
              layout: 'material',
              fields: [],
              sections: [
                {
                  id: 's1',
                  title: 'Что важно знать',
                  text: 'Запишите здесь рекомендации для пациента.',
                },
              ],
            }
          : undefined,
      );
      props.onEdit(created.file.id);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось создать дневник.');
    }
  };

  const headerActions = createMemo<readonly HeaderAction[]>(() => [
    {
      id: 'create',
      label: props.materials ? 'Написать памятку' : 'Создать свой дневник',
      icon: 'plus',
      priority: 2,
      onSelect: () => void createOwn(),
      testId: 'worksheet-create',
    },
  ]);

  return (
    <main class="worksheets-catalog" aria-label={title()}>
      <Page
        hero={PAGE_HEROES.library}
        navigation={<NavBack aria-label="Назад" onClick={props.onBack} />}
        title={<Heading depth={1}>{title()}</Heading>}
        headerSearch={{
          value: search(),
          onInput: setSearch,
          placeholder: title(),
          ariaLabel: props.materials ? 'Найти материал' : 'Найти дневник или задание',
        }}
        headerActions={headerActions()}
        helpTitle="Как давать задание"
        help={
          <>
            <p>
              Готовые дневники и домашние задания КПТ. Откройте лист, чтобы прочитать пояснения,
              увидеть его глазами пациента и распечатать. «Своя версия» сохраняет копию в библиотеку
              — её можно менять под пациента.
            </p>
            <ul class="worksheets-catalog__checklist">
              <For each={ASSIGNMENT_CHECKLIST}>
                {(check) => <li class="worksheets-catalog__check">{check.text}</li>}
              </For>
            </ul>
          </>
        }
      />
      <Show when={library.failed()}>
        <div class="worksheets-catalog__error" role="alert">
          Часть библиотеки недоступна. <Button onClick={library.retry}>Повторить</Button>
        </div>
      </Show>
      <Show when={ownShown().length > 0}>
        <section class="worksheets-catalog__group" aria-label="Мои версии">
          <h2 class="worksheets-catalog__group-title">Мои версии</h2>
          <ul class="worksheets-catalog__list">
            <For each={ownShown()}>
              {(item) => (
                <WorksheetRow
                  worksheet={item.worksheet}
                  onOpen={() => props.onOpen(item.file.id)}
                />
              )}
            </For>
          </ul>
        </section>
      </Show>
      <For each={groups()}>
        {(entry) => (
          <section
            class="worksheets-catalog__group"
            aria-label={WORKSHEET_GROUP_LABEL[entry.group]}
          >
            <h2 class="worksheets-catalog__group-title">{WORKSHEET_GROUP_LABEL[entry.group]}</h2>
            <ul class="worksheets-catalog__list">
              <For each={entry.items}>
                {(worksheet) => (
                  <WorksheetRow worksheet={worksheet} onOpen={() => props.onOpen(worksheet.id)} />
                )}
              </For>
            </ul>
          </section>
        )}
      </For>
      <Show when={library.pending()}>
        <SkeletonLines
          label="Загружаем задания"
          lines={groups().length || ownShown().length ? 2 : 8}
        />
      </Show>
      <Show when={nothingFound()}>
        <div role="status">
          <Show
            when={settledQuery().trim()}
            fallback={
              <EmptyState
                glyph="notepad"
                title={props.materials ? 'Памяток пока нет' : 'Дневников и заданий пока нет'}
                actions={
                  <Button onClick={() => void createOwn()}>
                    {props.materials ? 'Написать памятку' : 'Создать дневник'}
                  </Button>
                }
              />
            }
          >
            <EmptyState
              glyph="search"
              title="Ничего не нашли"
              actions={<Button onClick={() => setSearch('')}>Сбросить поиск</Button>}
            />
          </Show>
        </div>
      </Show>
    </main>
  );
}
