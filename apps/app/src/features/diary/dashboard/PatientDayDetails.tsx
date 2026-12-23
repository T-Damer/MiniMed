import { createMemo, createResource, For, type JSX, Show } from 'solid-js';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { pluralize } from '@/diary/diary-format';
import { spokenWords } from '@/diary/spoken';
import { carerLabel } from '@/features/diary/connected/carer';
import type { DoctorDiaries, DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import {
  type QuestionnairePoint,
  questionnaireSeries,
} from '@/features/diary/dashboard/diary-insights';
import { QuestionnaireAnswers } from '@/features/diary/dashboard/QuestionnaireAnswers';
import {
  dayKey,
  dayPlan,
  doseValue,
  entriesOfDay,
  type TaskState,
} from '@/features/diary/diary-care';
import {
  DIARY_MISS_REASON_SHORT,
  type DiaryEntry,
  type DiaryResults,
  describeDiaryEntry,
} from '@/features/diary/diary-model';
import { type PlanEdit, planOn } from '@/features/diary/plan-history';
import {
  localDayKeyFromMs,
  sleepOnsetOffsetMin,
  sleepWakeOffsetMin,
} from '@/features/diary/telemetry/passive-daily';

interface DayTask {
  readonly key: string;
  readonly text: string;
  readonly time: string | undefined;
  readonly state: TaskState;
  /** Why a skipped intake was skipped, as the patient said (DIARY22). */
  readonly why?: string;
}

const STATE: Readonly<
  Record<TaskState, { readonly label: string; readonly glyph: AppGlyphName; readonly tone: string }>
> = {
  done: { label: 'выполнено', glyph: 'check', tone: 'good' },
  skipped: { label: 'пропущено пациентом', glyph: 'close', tone: 'warn' },
  missed: { label: 'не отмечено', glyph: 'close', tone: 'danger' },
  late: { label: 'не отмечено вовремя', glyph: 'clock', tone: 'warn' },
  open: { label: 'ещё впереди', glyph: 'clock', tone: 'quiet' },
};

function time(at: string): string {
  return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function formatOffsetClock(offsetMin: number): string {
  const normalized = ((Math.round(offsetMin) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function formatDurationRu(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours === 0) return `${mins} мин`;
  if (mins === 0) return `${hours} ч`;
  return `${hours} ч ${mins} мин`;
}

/**
 * One calendar day for the doctor (DIARY20, owner 2026-11-03: «what the patient did, what completed,
 * what ignored»): the plan's tasks of that day as the plan then stood, done first; the plan changes
 * made that day and by whom; then the day's records with their corrections. The patient's own
 * screen for the day — to fill in or change a mark — is the button at the bottom.
 */
export function PatientDayDetails(props: {
  readonly workspace: DoctorDiaries;
  readonly patient: DoctorPatient;
  readonly results: DiaryResults;
  readonly day: string;
  readonly edits: readonly PlanEdit[];
  /** A record's pencil: the correction sheet (absent for a curator who only reads). */
  readonly onCorrect?: ((entry: DiaryEntry) => void) | undefined;
  readonly onFill: () => void;
}): JSX.Element {
  const canEdit = (): boolean => props.patient.summary.role !== 'reader';
  const tasks = createMemo((): DayTask[] => {
    const invitation = planOn(
      props.patient.replica.planHistory,
      props.day,
      props.results.invitation,
    );
    const plan = dayPlan(invitation, props.results.entries, props.day);
    const all: DayTask[] = [
      ...plan.doses.map((task) => {
        const reason =
          task.state === 'skipped' && task.entry ? doseValue(task.entry)?.reason : undefined;
        return {
          key: task.key,
          text: [task.item.name, task.time.dose ?? task.item.dose].filter(Boolean).join(' '),
          time: task.time.time,
          state: task.state,
          ...(reason ? { why: DIARY_MISS_REASON_SHORT[reason] } : {}),
        };
      }),
      ...plan.checks.map((task) => ({
        key: task.key,
        text: task.checkpoint.label,
        time: task.time,
        state: task.state,
      })),
      ...plan.questionnaires
        .filter((task) => task.due)
        .map(
          (task): DayTask => ({
            key: `q-${task.checkpoint.id}`,
            text: task.checkpoint.label,
            time: undefined,
            state: task.entry ? 'done' : props.day < dayKey(new Date()) ? 'missed' : 'open',
          }),
        ),
    ];
    const order: readonly TaskState[] = ['done', 'skipped', 'missed', 'late', 'open'];
    return all.toSorted(
      (left, right) =>
        order.indexOf(left.state) - order.indexOf(right.state) ||
        (left.time ?? '').localeCompare(right.time ?? ''),
    );
  });
  const records = createMemo(() => entriesOfDay(props.results.entries, props.day).toReversed());
  const passiveDay = createMemo(() =>
    (props.results.passiveDaily ?? []).find(
      (summary) => localDayKeyFromMs(summary.dayStartMs, summary.tzOffsetMin) === props.day,
    ),
  );
  // A questionnaire record opens to every question and answer (owner 2026-11-04), scored with its
  // schema only when the day has one.
  const [answered] = createResource(
    () => {
      const day = records().filter((entry) => entry.answers);
      return day.length ? day : undefined;
    },
    async (day) => {
      const series = await questionnaireSeries(props.results.invitation, day);
      const byEntry = new Map<
        string,
        { readonly title: string; readonly point: QuestionnairePoint }
      >();
      for (const one of series) {
        for (const point of one.points) byEntry.set(point.entryId, { title: one.title, point });
      }
      return byEntry;
    },
  );
  /** A mark a carer made (DIARY25): «опекун Ирина», from the name the carer gave. */
  const carerOf = (entry: DiaryEntry): string | undefined => {
    const author = props.patient.replica.entryAuthors.get(entry.id);
    const name = author?.startsWith('p:')
      ? props.patient.replica.carerNames?.[author.slice(2)]
      : undefined;
    return name ? carerLabel(name) : undefined;
  };
  const done = (): number => tasks().filter((task) => task.state === 'done').length;
  // Who changed the plan: the curators' names, fetched only when the day has a change.
  const [members] = createResource(
    () => (props.edits.length ? props.patient.summary.id : undefined),
    (id) => props.workspace.detail(id).then((detail) => detail.members),
  );
  const authorName = (author: string): string => {
    const id = author.slice(2);
    if (id === props.workspace.doctorId) return 'вы';
    const member = members()?.find((candidate) => candidate.doctor.id === id);
    return member?.doctor.name || member?.doctor.email || 'коллега';
  };

  return (
    <div class="diary-day-details">
      <Show when={props.edits.length}>
        <section class="diary-day-details__changes" aria-label="Изменения плана">
          <For each={props.edits}>
            {(edit) => (
              <div class="diary-day-details__change">
                <p class="diary-day-details__change-head">
                  <AppGlyph name="edit" class="diary-day-details__change-glyph" />
                  {edit.first ? 'Дневник начат' : 'План изменён'} · {time(edit.at)} ·{' '}
                  {authorName(edit.author)}
                </p>
                <Show when={!edit.first}>
                  <ul class="diary-day-details__change-lines">
                    <For each={edit.lines}>{(line) => <li>{line}</li>}</For>
                  </ul>
                </Show>
              </div>
            )}
          </For>
        </section>
      </Show>

      <Show when={passiveDay()}>
        {(summary) => {
          const onset = () => sleepOnsetOffsetMin(summary());
          const wake = () => sleepWakeOffsetMin(summary());
          const sleepText = () => {
            const sleep = summary().sleep;
            if (!sleep) return '—';
            const range =
              onset() !== null && wake() !== null
                ? ` · ${formatOffsetClock(onset() as number)}–${formatOffsetClock(wake() as number)}`
                : '';
            const awake =
              sleep.awakenings !== undefined && sleep.awakenings > 0
                ? ` · пробуждений: ${sleep.awakenings}`
                : '';
            return `${formatDurationRu(sleep.durationMin)}${range}${awake}`;
          };
          const stepsText = () => {
            const activity = summary().activity;
            if (!activity) return '—';
            const main = `${activity.steps.toLocaleString('ru-RU')} ${pluralize(activity.steps, 'шаг', 'шага', 'шагов')}`;
            const night =
              activity.nightSteps !== undefined && activity.nightSteps > 0
                ? ` · ночью ${activity.nightSteps}`
                : '';
            return `${main}${night}`;
          };
          const hrText = () => {
            const cardio = summary().cardio;
            const hr = cardio?.sleepMeanHr ?? cardio?.restingHr;
            if (hr === undefined) return '—';
            const hrv =
              cardio?.hrvRmssd !== undefined ? ` · HRV ${Math.round(cardio.hrvRmssd)} мс` : '';
            return `${Math.round(hr)} уд/мин${hrv}`;
          };
          const sourceLabel = () =>
            summary().wearableConnected ? (summary().deviceLabel ?? 'Браслет') : 'Только телефон';
          return (
            <section class="diary-day-passive" aria-label="Данные датчика за день">
              <div class="diary-day-passive__head">
                <span class="diary-day-passive__title">Датчик за день</span>
                <span class="diary-day-passive__source">
                  {sourceLabel()} · {Math.round(summary().completeness * 100)}%
                </span>
              </div>
              <dl class="diary-day-passive__grid">
                <div class="diary-day-passive__item">
                  <dt class="diary-day-passive__label">Сон</dt>
                  <dd class="diary-day-passive__value">{sleepText()}</dd>
                </div>
                <div class="diary-day-passive__item">
                  <dt class="diary-day-passive__label">Активность</dt>
                  <dd class="diary-day-passive__value">{stepsText()}</dd>
                </div>
                <div class="diary-day-passive__item">
                  <dt class="diary-day-passive__label">Ночной пульс</dt>
                  <dd class="diary-day-passive__value">{hrText()}</dd>
                </div>
              </dl>
            </section>
          );
        }}
      </Show>

      <Show when={tasks().length}>
        <section class="diary-day-details__plan" aria-label="План дня">
          <p class="diary-day-details__summary">
            Выполнено {done()} из {tasks().length}
          </p>
          <ul class="diary-day-details__tasks">
            <For each={tasks()}>
              {(task) => (
                <li class={`diary-day-task diary-day-task--${STATE[task.state].tone}`}>
                  <span class="diary-day-task__mark" aria-hidden="true">
                    <AppGlyph name={STATE[task.state].glyph} class="diary-day-task__glyph" />
                  </span>
                  <span class="diary-day-task__text">
                    {task.text}
                    <span class="diary-day-task__state">
                      {task.time ? `${task.time} · ` : ''}
                      {STATE[task.state].label}
                      {task.why ? `: ${task.why}` : ''}
                    </span>
                  </span>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      <Show
        when={records().length}
        fallback={<EmptyState compact glyph="calendar" title="В этот день записей нет" />}
      >
        <ul class="diary-timeline">
          <For each={records()}>
            {(entry) => (
              <li class="diary-timeline__item">
                <span class="diary-timeline__time">{time(entry.at)}</span>
                <span class="diary-timeline__text">
                  <span class="diary-timeline__line">
                    {describeDiaryEntry(props.results.invitation, entry)}
                  </span>
                  <Show when={entry.note}>
                    <span class="diary-timeline__note">{entry.note}</span>
                  </Show>
                  <Show when={answered()?.get(entry.id)}>
                    {(found) => (
                      <QuestionnaireAnswers
                        answers={found().point.answers}
                        title={found().title}
                        at={entry.at}
                        result={`${found().point.total} из ${found().point.max} · ${found().point.headline}`}
                      />
                    )}
                  </Show>
                  <Show when={entry.spoken?.length}>
                    <span class="diary-timeline__spoken">{spokenWords(entry.spoken ?? [])}</span>
                  </Show>
                  <Show when={entry.corrected}>
                    <span class="diary-timeline__badge">исправлено врачом</span>
                  </Show>
                  <Show when={carerOf(entry)}>
                    {(who) => <span class="diary-timeline__badge">отметил(а) {who()}</span>}
                  </Show>
                </span>
                <Show when={canEdit() && props.onCorrect}>
                  {(correct) => (
                    <Button
                      variant="icon"
                      aria-label="Исправить запись"
                      icon={<AppGlyph name="edit" class="diary-dash__glyph" />}
                      onClick={() => correct()(entry)}
                    />
                  )}
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Button
        class="diary-day-details__fill"
        variant={tasks().some((task) => task.state !== 'done') ? 'primary' : 'secondary'}
        icon={<AppGlyph name="edit" class="diary-dash__glyph" />}
        onClick={() => props.onFill()}
      >
        {canEdit() ? 'Заполнить или изменить за пациента' : 'Открыть день пациента'}
      </Button>
    </div>
  );
}
