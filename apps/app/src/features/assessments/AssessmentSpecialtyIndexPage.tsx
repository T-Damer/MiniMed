import { createMemo, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { FileDropZone } from '@/components/FileDropZone';
import type { HeaderAction } from '@/components/HeaderActions';
import { NavBack } from '@/components/NavBack';
import { OverlayDialog } from '@/components/OverlayDialog';
import { Page } from '@/components/Page';
import { QueryEmptyState } from '@/components/QueryEmptyState';
import { Heading } from '@/components/Text';
import {
  assessmentsInSpecialty,
  findAssessmentById,
  type searchAssessments,
  visibleAssessmentSpecialties,
} from '@/features/assessments/assessment-catalog';
import {
  type AssessmentInstallationState,
  moduleIdForAssessmentSpecialty,
} from '@/features/assessments/assessment-packs';
import type { AssessmentRecord } from '@/features/assessments/assessment-types';
import { type BuiltInScaleCard, scaleAboutLabel } from '@/features/assessments/built-in-scales';
import { ToolAgeBadge } from '@/features/tools/ToolAgeBadge';
import { ToolAgeFilterBar } from '@/features/tools/ToolAgeFilterBar';
import { type ToolAgeFilter, toolMatchesAgeFilter } from '@/features/tools/tool-age-filter';
import { assessmentCountLabel, pluralRu } from '@/i18n/labels';
import {
  getSpecialtyProfiles,
  getSplitNavigation,
  subscribeAppPreferences,
} from '@/state/app-preferences';
import { activeProfile } from '@/state/app-profile';
import { rankAssessmentSpecialtiesByProfile } from '@/state/specialty-profiles';
import { byRecentEdit } from '@/state/user-questionnaire-format';
import { userQuestionnaireReadinessError } from '@/state/user-questionnaire-rules';
import {
  type StoredUserQuestionnaire,
  userQuestionnaireAgeScope,
} from '@/state/user-questionnaires';

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function questionCountLabel(count: number): string {
  return `${count} ${pluralRu(count, 'вопрос', 'вопроса', 'вопросов')}`;
}

export function AssessmentSpecialtyIndexPage(props: {
  readonly mineOnly: boolean;
  /** The tests to count and list: the age filter already applied. */
  readonly definitions: ReturnType<typeof searchAssessments>;
  /** The same catalog before the age filter. */
  readonly allDefinitions: ReturnType<typeof searchAssessments>;
  readonly ageFilter: ToolAgeFilter;
  readonly onAgeFilter: (filter: ToolAgeFilter) => void;
  readonly matches: ReturnType<typeof searchAssessments>;
  readonly installation: AssessmentInstallationState;
  readonly query: string;
  readonly settledQuery: string;
  readonly recentRecords: readonly AssessmentRecord[];
  readonly userQuestionnaires: readonly StoredUserQuestionnaire[];
  /**
   * The built-in scales listed above the user's own (a narrowed profile's «Опросники» tab), the
   * search and age choice already applied; null where the list is the user's own questionnaires only.
   */
  readonly builtInScales: readonly BuiltInScaleCard[] | null;
  /** Built-in scales the age choice hides (counted next to the user's own). */
  readonly builtInHiddenByAge: number;
  readonly onQuery: (value: string) => void;
  readonly onBack: () => void;
  /** The tools home the catalog root goes back to when it is not a tab of its own. */
  readonly onHome: () => void;
  readonly onOpenSpecialty: (specialtyId: string) => void;
  readonly onOpenUserQuestionnaires: () => void;
  readonly onCreateUserQuestionnaire: () => void;
  readonly onOpenUserQuestionnaire: (fileId: string) => void;
  readonly onOpenBuiltInScale: (card: BuiltInScaleCard) => void;
  readonly onEditUserQuestionnaire: (fileId: string) => void;
  readonly onExportUserQuestionnaire: (fileId: string) => void;
  readonly onDuplicateUserQuestionnaire: (fileId: string) => void;
  readonly onDeleteUserQuestionnaire: (fileId: string) => void;
  /** Resolves once the import is done and the editor is open (or it failed). */
  readonly onImportUserQuestionnaire: (file: File) => Promise<void>;
  readonly onOpenRecord: (
    definition: ReturnType<typeof searchAssessments>[number],
    record: AssessmentRecord,
  ) => void;
}): JSX.Element {
  const installed = (id: string): boolean => props.installation.installedIds.has(id);
  const [specialtyProfiles, setSpecialtyProfiles] = createSignal<readonly string[]>(
    getSpecialtyProfiles(),
  );
  onMount(() => {
    const unsubscribe = subscribeAppPreferences((preferences) => {
      setSpecialtyProfiles(preferences.specialtyProfiles);
    });
    onCleanup(unsubscribe);
  });
  const hasQuery = () => props.settledQuery.trim().length > 0;
  const hiddenByAge = () =>
    props.ageFilter !== 'all' &&
    (props.builtInHiddenByAge > 0 || (!hasQuery() && props.userQuestionnaires.length > 0));
  const visibleSpecialties = () =>
    rankAssessmentSpecialtiesByProfile(
      visibleAssessmentSpecialties(props.settledQuery, props.definitions, props.matches),
      specialtyProfiles(),
    );
  const userQuestionnairesForAge = () =>
    byRecentEdit(props.userQuestionnaires).filter((stored) =>
      toolMatchesAgeFilter(userQuestionnaireAgeScope(stored.questionnaire), props.ageFilter),
    );
  const visibleUserQuestionnaires = () => {
    const query = props.settledQuery.trim();
    if (!query) return userQuestionnairesForAge();
    const normalizedQuery = query.toLocaleLowerCase('ru-RU');
    return userQuestionnairesForAge().filter((stored) =>
      [
        stored.file.title,
        stored.questionnaire.description,
        ...stored.questionnaire.questions.flatMap((question) => [
          question.prompt,
          ...question.options.map((option) => option.label),
        ]),
      ].some((value) => value.toLocaleLowerCase('ru-RU').includes(normalizedQuery)),
    );
  };
  const [importOpen, setImportOpen] = createSignal(false);
  /** Create is the main action of the list (folds last); import is a file the doctor got elsewhere. */
  const mineActions = createMemo((): readonly HeaderAction[] => [
    {
      id: 'create',
      label: 'Создать опросник',
      icon: 'plus',
      priority: 1,
      onSelect: props.onCreateUserQuestionnaire,
    },
    {
      id: 'import',
      label: 'Импортировать опросник',
      icon: 'file-arrow-down',
      priority: 2,
      onSelect: () => setImportOpen(true),
    },
  ]);

  return (
    <>
      <Page
        hero={PAGE_HEROES.assessments}
        class="assessment-catalog-page-header"
        {...(props.mineOnly
          ? {
              navigation: (
                <NavBack
                  class="assessment-user-questionnaires__back"
                  aria-label={activeProfile() ? 'Назад' : 'К тестам и опросникам'}
                  onClick={props.onBack}
                />
              ),
              headerActions: mineActions(),
            }
          : getSplitNavigation()
            ? {}
            : {
                navigation: (
                  <NavBack
                    class="knowledge-back-button"
                    aria-label="Назад"
                    onClick={props.onHome}
                  />
                ),
              })}
        icon={
          <AppGlyph name={props.mineOnly ? 'notepad' : 'list-checks'} class="page__icon-glyph" />
        }
        title={
          <Heading depth={1}>
            {props.mineOnly
              ? props.builtInScales
                ? 'Опросники'
                : 'Мои опросники'
              : 'Тесты и опросники'}
          </Heading>
        }
        headerSearch={{
          value: props.query,
          onInput: props.onQuery,
          placeholder: props.mineOnly
            ? props.builtInScales
              ? 'Найти опросник'
              : 'Мои опросники'
            : 'Тесты и опросники',
          ariaLabel: props.mineOnly ? 'Найти опросник' : 'Найти тест',
        }}
        headerFilter={{
          title: 'Фильтр опросников',
          active: props.ageFilter !== 'all',
          content: (
            <ToolAgeFilterBar
              what={['опросник', 'опросника', 'опросников']}
              class="assessment-index__age-filter"
              value={props.ageFilter}
              onChange={props.onAgeFilter}
              hidden={
                props.mineOnly
                  ? props.userQuestionnaires.length -
                    userQuestionnairesForAge().length +
                    props.builtInHiddenByAge
                  : props.allDefinitions.length - props.definitions.length
              }
            />
          ),
        }}
      />

      <Show
        when={
          props.mineOnly ||
          !hasQuery() ||
          visibleSpecialties().length > 0 ||
          visibleUserQuestionnaires().length > 0
        }
        fallback={<QueryEmptyState />}
      >
        <Show when={!props.mineOnly}>
          <Show when={!hasQuery() || visibleUserQuestionnaires().length > 0}>
            <div class="assessment-user-bar" data-testid="assessment-user-bar">
              <button
                type="button"
                class="assessment-user-entry assessment-user-bar__entry paper-card"
                data-testid="assessment-user-entry"
                onClick={props.onOpenUserQuestionnaires}
              >
                <AppGlyph name="notepad" class="assessment-user-entry__icon" />
                <span class="assessment-user-entry__title">Мои опросники</span>
                <Show when={visibleUserQuestionnaires().length > 0}>
                  <span class="assessment-user-entry__count">
                    {visibleUserQuestionnaires().length}
                  </span>
                </Show>
                <AppGlyph name="caret-right" class="assessment-user-entry__caret" />
              </button>
              <Button
                type="button"
                variant="primary"
                class="assessment-user-bar__create"
                data-testid="assessment-user-create"
                icon={<AppGlyph name="plus" />}
                onClick={props.onCreateUserQuestionnaire}
              >
                Свой опросник
              </Button>
            </div>
          </Show>
          <div class="assessment-specialty-grid">
            <For each={visibleSpecialties()}>
              {(specialty) => {
                const specialtyDefinitions = () =>
                  assessmentsInSpecialty(specialty.id, props.definitions);
                const installedCount = () =>
                  specialtyDefinitions().filter((definition) => installed(definition.id)).length;
                const empty = () => specialtyDefinitions().length === 0;
                // Tests exist for the specialty but the age choice hides all of them.
                const hiddenByAge = () =>
                  empty() && assessmentsInSpecialty(specialty.id, props.allDefinitions).length > 0;
                const emptyLabel = () =>
                  hiddenByAge()
                    ? 'Нет тестов для выбранного возраста'
                    : moduleIdForAssessmentSpecialty(specialty.id)
                      ? 'Набор тестов не загружен'
                      : 'Тесты появятся позже';
                return (
                  <button
                    type="button"
                    class="assessment-specialty-card paper-card"
                    classList={{ 'assessment-specialty-card--empty': empty() }}
                    disabled={empty()}
                    data-testid={`assessment-specialty-${specialty.id}`}
                    onClick={() => props.onOpenSpecialty(specialty.id)}
                  >
                    <h2 class="assessment-specialty-card__title">{specialty.title}</h2>
                    <p class="assessment-specialty-card__description">{specialty.description}</p>
                    <small class="assessment-specialty-card__meta">
                      {empty()
                        ? emptyLabel()
                        : installedCount() === specialtyDefinitions().length
                          ? assessmentCountLabel(specialtyDefinitions().length)
                          : `${installedCount()}/${assessmentCountLabel(specialtyDefinitions().length)} на устройстве`}
                    </small>
                  </button>
                );
              }}
            </For>
          </div>
        </Show>
      </Show>

      <Show when={props.mineOnly}>
        <OverlayDialog
          open={importOpen()}
          title="Импорт опросника"
          class="assessment-import-dialog"
          bodyClass="assessment-import-dialog__body"
          onClose={() => setImportOpen(false)}
        >
          <FileDropZone
            accept=".json,.minimed-questionnaire,application/vnd.minimed.questionnaire+json,application/json"
            title="Файл опросника MiniMed"
            onFile={(file) => {
              // Navigate, then close: the dialog is a history layer (see history-layer.ts).
              void props.onImportUserQuestionnaire(file).finally(() => setImportOpen(false));
            }}
          />
          <div class="assessment-import-dialog__format">
            <p class="assessment-import-dialog__text">
              Подходит файл, который вы или коллега выгрузили кнопкой «Экспорт» у своего опросника.
              Это JSON-файл: название, для кого опросник, разделы, вопросы с вариантами ответов,
              баллы и диапазоны результата.
            </p>
            <pre class="assessment-import-dialog__example">{`{
  "format": "minimed-questionnaire",
  "version": 2,
  "title": "Мой опросник",
  "population": { "group": "adults" },
  "questions": [
    { "prompt": "Вопрос 1",
      "options": [
        { "label": "Нет", "weight": 0 },
        { "label": "Да", "weight": 1 }
      ] }
  ]
}`}</pre>
            <p class="assessment-import-dialog__text">
              Импортированный опросник появится в списке и откроется для правки. Если в файле не
              указано, для кого он, выберите возраст пациентов — без этого опросник не откроется.
            </p>
          </div>
        </OverlayDialog>
      </Show>
      <Show
        when={
          props.mineOnly && (!props.builtInScales?.length || visibleUserQuestionnaires().length > 0)
        }
      >
        <section
          class="assessment-user-questionnaires"
          data-testid="assessment-user-questionnaires"
        >
          <Show
            when={visibleUserQuestionnaires().length > 0}
            fallback={
              <div role="status">
                <EmptyState
                  glyph={hasQuery() || hiddenByAge() ? 'search' : 'list-checks'}
                  title={
                    hiddenByAge()
                      ? 'Для этого возраста опросников нет'
                      : hasQuery()
                        ? 'Опросников не найдено'
                        : 'Своих опросников пока нет'
                  }
                  actions={
                    <Show
                      when={!hiddenByAge()}
                      fallback={
                        <Button onClick={() => props.onAgeFilter('all')}>Все возрасты</Button>
                      }
                    >
                      <Show
                        when={hasQuery()}
                        fallback={
                          <Button onClick={props.onCreateUserQuestionnaire}>
                            Создать опросник
                          </Button>
                        }
                      >
                        <Button onClick={() => props.onQuery('')}>Сбросить поиск</Button>
                      </Show>
                    </Show>
                  }
                />
              </div>
            }
          >
            <Show when={props.builtInScales}>
              <h2 class="assessment-user-questionnaires__heading">Мои опросники</h2>
            </Show>
            <div class="assessment-user-questionnaires__grid">
              <For each={visibleUserQuestionnaires()}>
                {(stored) => {
                  const readinessError = () =>
                    userQuestionnaireReadinessError(stored.questionnaire);
                  return (
                    <article class="assessment-user-questionnaire paper-card">
                      <div class="assessment-user-questionnaire__topline">
                        <span class="assessment-user-questionnaire__file">Свой опросник</span>
                        <div class="assessment-user-questionnaire__actions">
                          <Button
                            type="button"
                            variant="icon"
                            class="assessment-user-questionnaire__action"
                            aria-label={`Редактировать «${stored.file.title}»`}
                            title="Редактировать"
                            onClick={() => props.onEditUserQuestionnaire(stored.file.id)}
                            icon={
                              <AppGlyph name="edit" class="assessment-user-questionnaire__icon" />
                            }
                          />
                          <Button
                            type="button"
                            variant="icon"
                            class="assessment-user-questionnaire__action"
                            aria-label={`Экспортировать «${stored.file.title}»`}
                            title="Экспортировать"
                            onClick={() => props.onExportUserQuestionnaire(stored.file.id)}
                            icon={
                              <AppGlyph name="share" class="assessment-user-questionnaire__icon" />
                            }
                          />
                          <Button
                            type="button"
                            variant="icon"
                            class="assessment-user-questionnaire__action"
                            aria-label={`Создать копию «${stored.file.title}»`}
                            title="Создать копию"
                            onClick={() => props.onDuplicateUserQuestionnaire(stored.file.id)}
                            icon={
                              <AppGlyph
                                name="squares-four"
                                class="assessment-user-questionnaire__icon"
                              />
                            }
                          />
                          <Button
                            type="button"
                            variant="icon"
                            class="assessment-user-questionnaire__action"
                            aria-label={`Удалить «${stored.file.title}»`}
                            title="Удалить"
                            onClick={() => props.onDeleteUserQuestionnaire(stored.file.id)}
                            icon={
                              <AppGlyph name="trash" class="assessment-user-questionnaire__icon" />
                            }
                          />
                        </div>
                      </div>
                      <h3 class="assessment-user-questionnaire__title">{stored.file.title}</h3>
                      <p class="assessment-user-questionnaire__description">
                        {stored.questionnaire.description || 'Без вводного текста'}
                      </p>
                      <small class="assessment-user-questionnaire__meta">
                        {questionCountLabel(stored.questionnaire.questions.length)}
                      </small>
                      <Show
                        when={stored.questionnaire.population}
                        fallback={
                          <span class="assessment-user-questionnaire__population-missing">
                            Не указано, для кого опросник
                          </span>
                        }
                      >
                        <ToolAgeBadge scope={userQuestionnaireAgeScope(stored.questionnaire)} />
                      </Show>
                      <Button
                        type="button"
                        class="assessment-user-questionnaire__open"
                        disabled={Boolean(readinessError())}
                        title={readinessError() ?? 'Открыть опросник'}
                        onClick={() => props.onOpenUserQuestionnaire(stored.file.id)}
                        icon={
                          <AppGlyph
                            name="list-checks"
                            class="assessment-user-questionnaire__icon"
                          />
                        }
                      >
                        Пройти
                      </Button>
                    </article>
                  );
                }}
              </For>
            </div>
          </Show>
        </section>
      </Show>

      <Show when={props.mineOnly && props.builtInScales && props.builtInScales.length > 0}>
        <section class="assessment-user-questionnaires" data-testid="assessment-built-in-scales">
          <h2 class="assessment-user-questionnaires__heading">Готовые опросники</h2>
          <div class="assessment-user-questionnaires__grid">
            <For each={props.builtInScales}>
              {(card) => (
                <article class="assessment-user-questionnaire paper-card">
                  <div class="assessment-user-questionnaire__topline">
                    <span class="assessment-user-questionnaire__file">
                      {scaleAboutLabel(card.scale)}
                    </span>
                  </div>
                  <h3 class="assessment-user-questionnaire__title">{card.entry.title}</h3>
                  <p class="assessment-user-questionnaire__description assessment-user-questionnaire__description--clamped">
                    {card.entry.description}
                  </p>
                  <small class="assessment-user-questionnaire__meta">
                    {card.entry.estimatedMinutes} мин
                  </small>
                  <ToolAgeBadge scope={card.entry.ageScope} />
                  <Button
                    type="button"
                    class="assessment-user-questionnaire__open"
                    aria-label={`Открыть «${card.entry.title}»`}
                    onClick={() => props.onOpenBuiltInScale(card)}
                    icon={
                      <AppGlyph name="list-checks" class="assessment-user-questionnaire__icon" />
                    }
                  >
                    Открыть
                  </Button>
                </article>
              )}
            </For>
          </div>
        </section>
      </Show>

      <Show when={!props.mineOnly && props.recentRecords.length > 0}>
        <section class="assessment-history">
          <header class="assessment-history__header">
            <p class="archive-kicker">Локальная история</p>
            <h2 class="assessment-history__heading">Последние результаты</h2>
          </header>
          <div class="assessment-history-list">
            <For each={props.recentRecords}>
              {(record) => {
                const definition = () => findAssessmentById(record.assessmentId);
                return (
                  <Show when={definition()}>
                    {(resolved) => (
                      <button
                        class="assessment-history__entry"
                        type="button"
                        onClick={() => props.onOpenRecord(resolved(), record)}
                      >
                        <span class="assessment-history__title">{resolved().shortTitle}</span>
                        <strong class="assessment-history__subject">
                          {record.subjectLabel || 'Без подписи'} · {formatDate(record.createdAt)}
                        </strong>
                        <small class="assessment-history__summary">
                          {record.kind === 'completed' && record.result.headline}
                          {record.kind === 'manual' && 'Результат внесён вручную'}
                          {record.kind === 'incomplete' && (
                            <>
                              <span class="assessment-history__tag">Черновик</span>{' '}
                              <span class="assessment-history__count">
                                {Object.keys(record.answers).length}/{record.totalQuestions}{' '}
                                отвечено
                              </span>
                            </>
                          )}
                        </small>
                      </button>
                    )}
                  </Show>
                );
              }}
            </For>
          </div>
        </section>
      </Show>
    </>
  );
}
