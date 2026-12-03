import {
  createMemo,
  createResource,
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import type { HeaderAction } from '@/components/HeaderActions';
import type { HelpSource } from '@/components/HelpSources';
import { OverlayDialog } from '@/components/OverlayDialog';
import { DiaryHeatmap, heatmapRange } from '@/diary/DiaryHeatmap';
import { pluralize } from '@/diary/diary-format';
import { ScreenHeader } from '@/diary/diary-ui';
import { DoctorPatientChat } from '@/features/diary/dashboard/DoctorPatientChat';
import '@/features/worksheets/worksheets.css';
import {
  createHeatFilter,
  DOCTOR_HEAT_FILTER_KEY,
  effectiveHeatParts,
} from '@/diary/heatmap-filter';
import '@/diary/diary-care.css';
import type { DiaryAlert } from '@localmed/contracts';
import { patientRowSummary } from '@/components/patient-picker-summary';
import { replicaResults } from '@/features/diary/connected/diary-replica';
import type { DoctorDiaries, DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import { ConsentRecord } from '@/features/diary/consent/ConsentRecord';
import { consentDay, consentMoment, consentStatus } from '@/features/diary/consent/consent-status';
import { diaryOperator } from '@/features/diary/consent/joining-documents';
import {
  isStudyParticipant,
  studyConsentStatus,
  studyStatusLabel,
} from '@/features/diary/consent/study-consent';
import { VisitScaleDialog } from '@/features/diary/dashboard/VisitScaleDialog';
import '@/features/diary/consent/study-consent.css';
import {
  exportCsv,
  exportRows,
  exportXlsx,
  questionnaireSeries,
} from '@/features/diary/dashboard/diary-insights';
import { PairingView } from '@/features/diary/dashboard/PairingView';
import { PatientDayDetails } from '@/features/diary/dashboard/PatientDayDetails';
import {
  AlertDialog,
  CorrectEntryDialog,
  CuratorsDialog,
  TipsDialog,
} from '@/features/diary/dashboard/PatientDialogs';
import { PatientOverview } from '@/features/diary/dashboard/PatientOverview';
import { telHref } from '@/features/diary/dashboard/patient-contact';
import { overviewSignals } from '@/features/diary/dashboard/patient-overview';
import { isOnline, presenceLabel } from '@/features/diary/dashboard/presence';
import {
  dayKey,
  diaryStarted,
  entriesOfDay,
  type HeatPart,
  heatmapDays,
  heatParts,
} from '@/features/diary/diary-care';
import { diaryToFhirBundle } from '@/features/diary/diary-fhir';
import {
  type DiaryEntry,
  type DiaryInvitation,
  describeDiaryEntry,
} from '@/features/diary/diary-model';
import { diaryPrintHtml, printHtmlInFrame } from '@/features/diary/diary-print';
import { MedHistoryCard } from '@/features/diary/med-history/MedHistoryCard';
import {
  offeredRemovals,
  planRemovals,
  readDismissed,
  writeDismissed,
} from '@/features/diary/med-history/plan-removals';
import { planEditDays } from '@/features/diary/plan-history';
import { PatientTimelineView } from '@/features/diary/timeline/PatientTimelineView';
import type { DiarySub } from '@/features/notes/notes-routing';
import { crossesLimit } from '@/state/assessment-limits';

type Dialog =
  | 'day'
  | 'pair'
  | 'consent'
  | 'study'
  | 'visit'
  | 'curators'
  | 'tips'
  | 'export'
  | { readonly correct: DiaryEntry }
  | { readonly alert: DiaryAlert };

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

const MEASURED_VITALS = ['systolic', 'diastolic', 'pulse', 'spo2', 'weight'] as const;
const MEASURED_SCORES = ['wellbeing', 'mood', 'craving'] as const;

const TIMELINE_HELP_SOURCES: readonly HelpSource[] = [
  {
    title: "Stahl's Essential Psychopharmacology (5th ed.)",
    publisher: 'Cambridge University Press',
    year: '2021',
  },
  {
    title: 'The Maudsley Prescribing Guidelines in Psychiatry (14th ed.)',
    publisher: 'Wiley-Blackwell',
    year: '2021',
  },
  {
    title: 'FDA DailyMed Structured Product Labeling (Clinical Pharmacology)',
    publisher: 'NIH / NLM',
    year: '2025',
    url: 'https://dailymed.nlm.nih.gov',
  },
  {
    title: 'Государственный реестр лекарственных средств (ГРЛС / ЕСКЛП)',
    publisher: 'Минздрав РФ',
    year: '2026',
  },
];

type MonitoringMode = 'timeline' | 'calendar';

/**
 * One connected patient for the doctor: the month calendar, adherence, charts of wellbeing, pressure,
 * pulse and saturation, questionnaire totals with their bands, and the day's entries to correct.
 */
export function DiaryPatientPage(props: {
  readonly workspace: DoctorDiaries;
  readonly patient: DoctorPatient;
  /** Bumps when the workspace changes, so derived views recompute. */
  readonly version: number;
  readonly onBack: () => void;
  /** Opens the patient view to edit, or one day as the patient saw it. */
  readonly onOpen: (sub: DiarySub) => void;
  /** The day to show first (an alert opened from the list). */
  readonly initialDay?: string | undefined;
  readonly monitoring?: boolean;
}): JSX.Element {
  // An alert opened from the list starts on its day.
  const [dialog, setDialog] = createSignal<Dialog | undefined>(
    props.initialDay ? 'day' : undefined,
  );
  const [day, setDay] = createSignal(props.initialDay ?? dayKey(new Date()));
  const [monitoringMode, setMonitoringMode] = createSignal<MonitoringMode>('timeline');
  const [timelineDay, setTimelineDay] = createSignal<string | undefined>(props.initialDay);
  const [mediaRequest, setMediaRequest] = createSignal<number>();
  /** An alert's «open the day»: the day's sheet in place of the alert's. */
  const openDay = (next: string): void => {
    setDay(next);
    setDialog('day');
  };
  const results = createMemo(() => {
    void props.version;
    return replicaResults(props.patient.replica);
  });
  const canEdit = () => props.patient.summary.role !== 'reader';
  const title = () =>
    `${props.patient.replica.profile?.emoji ?? ''} ${props.patient.replica.profile?.label ?? 'Пациент'}`.trim();

  const [savedParts, setInclude] = createHeatFilter(DOCTOR_HEAT_FILTER_KEY);
  const include = createMemo(() => {
    const current = results();
    return current ? effectiveHeatParts(heatParts(current.invitation), savedParts()) : savedParts();
  });
  const heat = createMemo(() => {
    if (!props.monitoring) return [];
    const current = results();
    if (!current) return [];
    const range = heatmapRange(
      diaryStarted(current.invitation, current.entries),
      dayKey(new Date()),
    );
    return heatmapDays(
      current.invitation,
      current.entries,
      range.from,
      range.to,
      new Date(),
      include(),
    );
  });
  const [quizzes] = createResource(
    () => {
      if (!props.monitoring) return undefined;
      const current = results();
      return current ? { current, version: props.version } : undefined;
    },
    ({ current }) => questionnaireSeries(current.invitation, current.entries),
  );
  /**
   * Days over the doctor's red lines: questionnaire totals (worse with the schema's own alerts),
   * measurements and self-ratings; only the parts the calendar counts.
   */
  const symptomDays = createMemo(() => {
    const days = new Map<string, 0 | 1 | 2 | 3 | 4>();
    if (!props.monitoring) return days;
    const counts = (part: HeatPart): boolean => !include().size || include().has(part);
    const raise = (at: string, level: 0 | 1 | 2 | 3 | 4): void => {
      const day = dayKey(at);
      if (level > (days.get(day) ?? 0)) days.set(day, level);
    };
    if (counts('questionnaires')) {
      for (const series of quizzes.latest ?? []) {
        for (const point of series.points) {
          const over = crossesLimit(series.limitId, point.total, series.preset);
          raise(point.at, point.alerts.length ? 4 : over ? 3 : 0);
        }
      }
    }
    const measured = [
      ...(counts('vitals') ? MEASURED_VITALS : []),
      ...(counts('scores') ? MEASURED_SCORES : []),
    ];
    for (const entry of results()?.entries ?? []) {
      for (const id of measured) {
        const value = entry.values[id];
        if (typeof value === 'number' && crossesLimit(id, value)) raise(entry.at, 2);
      }
    }
    return days;
  });
  /** What changed this week; undefined until the questionnaires are scored (one loading state). */
  const signals = createMemo(() => {
    const current = results();
    const scored = quizzes.latest;
    if (!current || !scored) return undefined;
    return overviewSignals({
      invitation: current.invitation,
      entries: current.entries,
      questionnaires: scored,
      passiveDaily: current.passiveDaily,
      devices: props.patient.summary.devices,
    });
  });
  /** Days a doctor changed the plan, with who and what (the calendar's yellow dots). */
  const edits = createMemo(() => {
    void props.version;
    return planEditDays(props.patient.replica.planHistory);
  });
  const dayEntries = createMemo(() => entriesOfDay(results()?.entries ?? [], day()).toReversed());
  /** Before the diary began (a backfilled record moves the start back). */
  const beforeStart = (): boolean => {
    const current = results();
    return Boolean(current && day() < diaryStarted(current.invitation, current.entries));
  };
  const urgent = createMemo(() => {
    void props.version;
    return props.workspace.alerts().filter((alert) => alert.patientId === props.patient.summary.id);
  });

  /** The joining documents (DIARY26): accepted and when, or still waited for on a paired phone. */
  const consentState = createMemo(() => {
    void props.version;
    return consentStatus({
      asks: props.patient.replica.invitation?.consent === true,
      consentAt: props.patient.replica.consentAt,
      consents: props.patient.replica.consents,
      devices: props.patient.summary.devices,
    });
  });

  /** The study the diary belongs to and the patient's answer (voluntary). */
  const studyState = createMemo(() => {
    void props.version;
    return studyConsentStatus(props.patient.replica.invitation?.study, props.patient.replica.study);
  });

  /** Medicines just taken off the plan, offered for the history (MEDHIST1). */
  const [dismissed, setDismissed] = createSignal(readDismissed(props.patient.summary.id));
  const historyOffers = createMemo(() => {
    void props.version;
    return offeredRemovals(
      planRemovals(props.patient.replica.planHistory ?? []),
      results()?.medHistory ?? [],
      dismissed(),
    );
  });
  const print = (): void => {
    const current = results();
    if (!current) return;
    printHtmlInFrame(
      diaryPrintHtml(current.invitation, current.entries, 0, {
        medHistory: current.medHistory ?? [],
        patient: props.patient.replica.profile?.label,
      }),
    );
  };

  const phone = (): string | undefined => props.patient.replica.profile?.phone;
  const actions = createMemo((): readonly HeaderAction[] => {
    const edit = canEdit();
    const ready = Boolean(results());
    const common: HeaderAction[] = [
      ...(!props.monitoring && edit && ready && props.patient.summary.status === 'active'
        ? [
            {
              id: 'media',
              label: 'Запросить файлы',
              icon: 'image' as const,
              priority: 2 as const,
              menuOnly: true,
              onSelect: () => setMediaRequest(Date.now()),
            },
          ]
        : []),
      // The one way to change the patient's screen, plan and tips (DIARY20): a pencil on top.
      ...(edit
        ? [
            {
              id: 'edit',
              label: 'Редактировать',
              icon: 'edit' as const,
              priority: 1 as const,
              disabled: !ready,
              onSelect: () => props.onOpen('screen'),
            },
          ]
        : []),
      ...(phone()
        ? [
            {
              id: 'call',
              label: 'Позвонить пациенту',
              icon: 'phone' as const,
              priority: 1 as const,
              onSelect: () => window.location.assign(telHref(phone() ?? '')),
            },
          ]
        : []),
      ...(edit
        ? [
            {
              id: 'pair',
              // Again whenever needed: a lost page, another device (owner 2026-10-30).
              label: 'QR-код и ссылка для пациента',
              icon: 'qr-code' as const,
              priority: 2 as const,
              onSelect: () => setDialog('pair'),
            },
          ]
        : []),
      ...(edit
        ? [
            {
              id: 'visit-scale',
              label: 'Оценка на приёме',
              icon: 'list-checks' as const,
              priority: 2 as const,
              disabled: !ready,
              onSelect: () => setDialog('visit'),
            },
          ]
        : []),
      {
        id: 'print',
        label: 'Распечатать',
        icon: 'printer',
        priority: 2,
        disabled: !ready,
        onSelect: print,
      },
      {
        id: 'export',
        label: 'Выгрузить в таблицу',
        icon: 'file-xls',
        priority: 2,
        disabled: !results()?.entries.length && !results()?.medHistory?.length,
        onSelect: () => setDialog('export'),
      },
      {
        id: 'curators',
        label: 'Кураторы',
        icon: 'users',
        priority: 3,
        onSelect: () => setDialog('curators'),
      },
    ];
    return props.monitoring
      ? common
      : [
          {
            id: 'plan',
            label: 'Назначения',
            icon: 'list-checks',
            priority: 1,
            disabled: !ready,
            onSelect: () => props.onOpen('plan'),
          },
          {
            id: 'monitoring',
            label: 'Мониторинг',
            icon: 'chart-line',
            priority: 1,
            onSelect: () => props.onOpen('monitoring'),
          },
          ...common.map((action) => ({ ...action, menuOnly: true })),
        ];
  });

  const exportAs = async (kind: 'csv' | 'xlsx' | 'fhir'): Promise<void> => {
    const current = results();
    if (!current) return;
    const rows = exportRows(current.invitation, current.entries);
    const name = `дневник-${props.patient.replica.profile?.label ?? props.patient.summary.id}`;
    if (kind === 'fhir') {
      // HL7 FHIR R4, the same bundle the patient's own export makes (no name in it).
      const bundle = JSON.stringify(diaryToFhirBundle(current), null, 2);
      download(new Blob([bundle], { type: 'application/fhir+json' }), `${name}.fhir.json`);
    } else if (kind === 'csv') {
      download(new Blob([exportCsv(rows)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
    } else {
      download(await exportXlsx(rows, name), `${name}.xlsx`);
    }
    setDialog(undefined);
  };

  return (
    <div class="diary-patient" classList={{ 'diary-patient--chat': !props.monitoring }}>
      <ScreenHeader
        hero={props.monitoring ? PAGE_HEROES.patients : undefined}
        signum={!props.monitoring}
        backLabel={props.monitoring ? 'К чату' : 'К списку'}
        onBack={props.onBack}
        title={title()}
        titleContent={
          props.monitoring ? undefined : (
            <span class="companion-chat__identity diary-thread__identity">
              <span class="companion-chat__avatar diary-thread__avatar" aria-hidden="true">
                {props.patient.replica.profile?.emoji ?? '🙂'}
              </span>
              <span class="companion-chat__name">
                {props.patient.replica.profile?.label ?? 'Пациент'}
              </span>
            </span>
          )
        }
        subtitle={(() => {
          void props.version;
          const label = presenceLabel(props.patient.summary);
          const birth = props.patient.replica.profile?.birthDate;
          const born = birth ? patientRowSummary(birth, dayKey(new Date())) : undefined;
          const consent = consentState();
          const study = studyState();
          if (!label && !born && !consent && study.kind === 'none') return undefined;
          return (
            <span class="diary-patient__line">
              <Show when={born}>{(text) => <span class="diary-patient__born">{text()}</span>}</Show>
              <Show when={consent}>
                {(state) => (
                  <button
                    type="button"
                    class="consent-chip"
                    classList={{ 'consent-chip--waiting': state().kind === 'waiting' }}
                    data-testid="patient-consent"
                    disabled={state().kind !== 'accepted'}
                    onClick={() => setDialog('consent')}
                  >
                    <AppGlyph
                      name={state().kind === 'waiting' ? 'clock' : 'file-text'}
                      class="consent-chip__glyph"
                    />
                    {(() => {
                      const current = state();
                      if (current.kind === 'waiting') return 'Документы ещё не приняты';
                      return current.kind === 'accepted'
                        ? `Документы приняты ${consentDay(current.at)}`
                        : `Согласие принято ${consentDay(current.at)}`;
                    })()}
                  </button>
                )}
              </Show>
              <Show when={study.kind !== 'none'}>
                <button
                  type="button"
                  class="study-chip"
                  classList={{
                    'study-chip--participates': isStudyParticipant(study),
                    'study-chip--waiting': study.kind === 'unanswered',
                  }}
                  data-testid="patient-study"
                  onClick={() => setDialog('study')}
                >
                  <AppGlyph name="flask" class="study-chip__glyph" />
                  {`Исследование: ${studyStatusLabel(study) ?? ''}`}
                </button>
              </Show>
              <Show when={label}>
                <span class="diary-presence">
                  <span
                    class="diary-presence__dot"
                    classList={{ 'diary-presence__dot--online': isOnline(props.patient.summary) }}
                    aria-hidden="true"
                  />
                  {label}
                </span>
              </Show>
            </span>
          );
        })()}
        headerActions={actions()}
        helpPriority={2}
        helpSources={props.monitoring ? TIMELINE_HELP_SOURCES : undefined}
        help={
          props.monitoring ? (
            <>
              <p>
                Вертикальный таймлайн совмещает фактическое время приёма, оценочный относительный
                профиль препарата (однокомпартментная кривая Бейтмана с полосой разброса t½ и Tmax),
                15-минутный пульс и АД (при наличии согласия пациента), а также заметки и отметки
                самочувствия.
              </p>
              <p>
                Кривые отражают только популяционную форму экспозиции (0–100%), а не абсолютную
                концентрацию в крови. Сегменты тренировок выделены пунктиром и исключаются из
                средних по фазам. CYP-заметки носят справочный характер и не пересчитывают кривую.
              </p>
              <p>
                Переключатель сверху открывает «Календарь и сводку» (тепловая карта, история
                препаратов, задания) и «Тренды» (многодневные графики).
              </p>
            </>
          ) : undefined
        }
      />

      <Switch>
        <Match when={props.patient.summary.status === 'withdrawn'}>
          <p class="diary-dash__notice">Пациент отозвал согласие: записи удалены с сервера.</p>
        </Match>
        <Match when={!results()}>
          <p class="diary-dash__quiet">План ещё не создан или не расшифрован на этом устройстве.</p>
        </Match>
      </Switch>

      <Show when={urgent().length}>
        <ul class="diary-dash-alerts" aria-label="Срочные отметки пациента">
          <For each={urgent()}>
            {(alert) => (
              <li class="diary-dash-alert">
                <button
                  type="button"
                  class="diary-dash-alert__open"
                  onClick={() => setDialog({ alert })}
                >
                  <span class="diary-dash-alert__mark" aria-hidden="true">
                    !
                  </span>
                  <span class="diary-dash-alert__text">
                    {alert.kind === 'withdrawn' ? 'Согласие отозвано' : 'Срочная отметка'}
                    <span class="diary-dash-alert__when">
                      {new Date(alert.at).toLocaleString('ru-RU')} · подробнее
                    </span>
                  </span>
                </button>
                <Button
                  variant="icon"
                  aria-label="Отметить как просмотренное"
                  icon={<AppGlyph name="check" class="diary-dash__glyph" />}
                  onClick={() => void props.workspace.ackAlert(alert.id)}
                />
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={results()}>
        {(current) => (
          <div class="diary-patient__chat" hidden={props.monitoring}>
            <DoctorPatientChat
              patient={props.patient}
              results={current()}
              workspace={props.workspace}
              editable={canEdit()}
              mediaRequest={mediaRequest()}
              stopMedia={() => setMediaRequest(undefined)}
              openDay={openDay}
              openPlanDraft={() => props.onOpen('plan-draft')}
            />
          </div>
        )}
      </Show>

      <Show when={props.monitoring ? results() : undefined}>
        {(current) => (
          <>
            <div class="monitoring-mode-bar" role="tablist" aria-label="Режим мониторинга">
              <div class="monitoring-mode-bar__tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={monitoringMode() === 'timeline'}
                  class="monitoring-mode-bar__tab"
                  classList={{
                    'monitoring-mode-bar__tab--active': monitoringMode() === 'timeline',
                  }}
                  data-testid="monitoring-tab-timeline"
                  onClick={() => setMonitoringMode('timeline')}
                >
                  <AppGlyph name="clock" class="monitoring-mode-bar__glyph" />
                  <span>Таймлайн</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={monitoringMode() === 'calendar'}
                  class="monitoring-mode-bar__tab"
                  classList={{
                    'monitoring-mode-bar__tab--active': monitoringMode() === 'calendar',
                  }}
                  data-testid="monitoring-tab-calendar"
                  onClick={() => setMonitoringMode('calendar')}
                >
                  <AppGlyph name="calendar" class="monitoring-mode-bar__glyph" />
                  <span>Календарь и сводка</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={false}
                  class="monitoring-mode-bar__tab"
                  data-testid="monitoring-tab-trends"
                  onClick={() => props.onOpen('charts')}
                >
                  <AppGlyph name="chart-line" class="monitoring-mode-bar__glyph" />
                  <span>Тренды</span>
                </button>
              </div>
            </div>

            <Show
              when={monitoringMode() === 'timeline'}
              fallback={
                <>
                  <MedHistoryCard
                    items={current().medHistory ?? []}
                    canEdit={canEdit()}
                    offers={historyOffers()}
                    onDismiss={(removal) => {
                      const next = new Set(dismissed());
                      next.add(removal.item.id);
                      writeDismissed(props.patient.summary.id, next);
                      setDismissed(next);
                    }}
                    onSave={(item) => props.workspace.savePastMed(props.patient.summary.id, item)}
                    onDelete={(id) => props.workspace.deletePastMed(props.patient.summary.id, id)}
                  />

                  <PatientOverview
                    signals={signals()}
                    onOpen={(target) =>
                      'pair' in target ? setDialog('pair') : props.onOpen(`charts/${target.chart}`)
                    }
                    onAll={() => props.onOpen('charts')}
                  />

                  <DiaryHeatmap
                    days={heat()}
                    selected={day()}
                    today={dayKey(new Date())}
                    onSelect={(next) => {
                      setDay(next);
                      setDialog('day');
                    }}
                    since={diaryStarted(current().invitation, current().entries)}
                    parts={heatParts(current().invitation)}
                    include={include()}
                    onInclude={setInclude}
                    symptomDays={symptomDays()}
                    changedDays={new Set(edits().keys())}
                  />

                  <Show when={current().invitation.assignments?.length}>
                    <section class="worksheet-tasks" aria-labelledby="patient-tasks">
                      <h2 class="worksheet-tasks__title" id="patient-tasks">
                        Задания
                      </h2>
                      <ul class="worksheet-tasks__list">
                        <For
                          each={(current().invitation.assignments ?? []).toSorted(
                            (left, right) =>
                              Number(left.ended ?? false) - Number(right.ended ?? false),
                          )}
                        >
                          {(assignment) => {
                            const count = (): number =>
                              current().entries.filter(
                                (entry) => entry.assignment === assignment.id,
                              ).length;
                            return (
                              <li class="worksheet-tasks__item">
                                <button
                                  type="button"
                                  class="worksheet-tasks__open"
                                  classList={{
                                    'worksheet-tasks__open--ended': assignment.ended === true,
                                  }}
                                  onClick={() => props.onOpen(`task/${assignment.id}`)}
                                >
                                  <AppGlyph name="note-pencil" class="worksheet-tasks__glyph" />
                                  <span class="worksheet-tasks__name">
                                    {assignment.worksheet.title}
                                  </span>
                                  <span class="worksheet-tasks__count">
                                    {assignment.ended
                                      ? 'завершено'
                                      : `${count()} ${pluralize(count(), 'запись', 'записи', 'записей')}`}
                                  </span>
                                </button>
                              </li>
                            );
                          }}
                        </For>
                      </ul>
                    </section>
                  </Show>
                </>
              }
            >
              <PatientTimelineView
                results={current()}
                patientLabel={props.patient.replica.profile?.label}
                initialDay={timelineDay()}
                canEdit={canEdit()}
                onCorrectEntry={(entry) => setDialog({ correct: entry })}
                onEditDay={(targetDay) => props.onOpen(`day/${targetDay}`)}
              />
            </Show>
          </>
        )}
      </Show>

      <Switch>
        <Match when={dialog() === 'day' && results()}>
          {(current) => (
            <OverlayDialog
              open
              title={new Date(`${day()}T12:00:00`).toLocaleDateString('ru-RU', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
              {...(beforeStart() ? { subtitle: 'До начала дневника' } : {})}
              onClose={() => setDialog(undefined)}
            >
              <PatientDayDetails
                workspace={props.workspace}
                patient={props.patient}
                results={current()}
                day={day()}
                edits={edits().get(day()) ?? []}
                onCorrect={(entry) => setDialog({ correct: entry })}
                onFill={() => props.onOpen(`day/${day()}`)}
              />
              <Show when={props.monitoring}>
                <div class="diary-dash-form__actions">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setTimelineDay(day());
                      setMonitoringMode('timeline');
                      setDialog(undefined);
                    }}
                  >
                    Открыть этот день на таймлайне
                  </Button>
                </div>
              </Show>
            </OverlayDialog>
          )}
        </Match>
        <Match when={dialog() === 'pair'}>
          <OverlayDialog
            open
            title="Подключить девайс пациента"
            onClose={() => setDialog(undefined)}
          >
            <PairingView
              workspace={props.workspace}
              patientId={props.patient.summary.id}
              onDone={() => setDialog(undefined)}
            />
          </OverlayDialog>
        </Match>
        <Match when={dialog() === 'consent'}>
          <OverlayDialog open title="Документы пациента" onClose={() => setDialog(undefined)}>
            <ConsentRecord
              consents={props.patient.replica.consents ?? []}
              operator={
                props.patient.replica.invitation
                  ? diaryOperator(props.patient.replica.invitation)
                  : {}
              }
              connected
            />
          </OverlayDialog>
        </Match>
        <Match when={dialog() === 'study' && props.patient.replica.invitation?.study}>
          {(study) => (
            <OverlayDialog
              open
              title="Исследование"
              subtitle={study().title}
              onClose={() => setDialog(undefined)}
            >
              <ul class="study-status" data-testid="study-status">
                <li class="study-status__row">Протокол {study().protocol}</li>
                <li class="study-status__row">Версия {study().version}</li>
                <li class="study-status__row">
                  {(() => {
                    const state = studyState();
                    const label = studyStatusLabel(state) ?? '';
                    return 'at' in state ? `${label}, ${consentMoment(state.at)}` : label;
                  })()}
                </li>
              </ul>
            </OverlayDialog>
          )}
        </Match>
        <Match when={dialog() === 'visit' && results()}>
          {(current) => (
            <VisitScaleDialog
              workspace={props.workspace}
              patient={props.patient}
              invitation={current().invitation}
              onClose={() => setDialog(undefined)}
            />
          )}
        </Match>
        <Match when={dialog() === 'curators'}>
          <CuratorsDialog
            workspace={props.workspace}
            patient={props.patient}
            onClose={() => setDialog(undefined)}
          />
        </Match>
        <Match when={dialog() === 'tips' && results()}>
          {(current) => (
            <TipsDialog
              workspace={props.workspace}
              patient={props.patient}
              invitation={current().invitation}
              onClose={() => setDialog(undefined)}
            />
          )}
        </Match>
        <Match when={dialog() === 'export'}>
          <OverlayDialog
            open
            title="Выгрузить записи"
            subtitle="Расшифрованная копия на этом устройстве"
            onClose={() => setDialog(undefined)}
          >
            <div class="diary-dash-form__actions">
              <Button onClick={() => void exportAs('csv')}>CSV</Button>
              <Button onClick={() => void exportAs('fhir')}>FHIR (JSON)</Button>
              <Button variant="primary" onClick={() => void exportAs('xlsx')}>
                Excel (XLSX)
              </Button>
            </div>
          </OverlayDialog>
        </Match>
        <Match
          when={(() => {
            const current = dialog();
            const ready = results();
            return typeof current === 'object' && 'correct' in current && ready
              ? { entry: current.correct, invitation: ready.invitation }
              : undefined;
          })()}
        >
          {(target) => (
            <CorrectEntryDialog
              workspace={props.workspace}
              patient={props.patient}
              invitation={target().invitation}
              entry={target().entry}
              onClose={() => setDialog(undefined)}
            />
          )}
        </Match>
        <Match
          when={(() => {
            const current = dialog();
            return typeof current === 'object' && 'alert' in current ? current.alert : undefined;
          })()}
        >
          {(alert) => (
            <AlertDialog
              workspace={props.workspace}
              alert={alert()}
              onOpenDay={openDay}
              onClose={() => setDialog(undefined)}
            />
          )}
        </Match>
      </Switch>
    </div>
  );
}
