import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { PillMark } from '@/components/PillMark';
import { SheetPopover } from '@/components/SheetPopover';
import { AppointmentCard } from '@/diary/AppointmentCard';
import { CareIntro } from '@/diary/CareIntro';
import {
  bindCompanionViewport,
  CompanionChat,
  type CompanionResult,
  type CompanionSession,
} from '@/diary/CompanionChat';
import { ContactsSheet, CrisisSheet } from '@/diary/care-contacts';
import {
  AnswerSheet,
  type CareSave,
  DoseSheet,
  LabSheet,
  NoteSheet,
  ScoreSheet,
  VitalsSheet,
} from '@/diary/care-sheets';
import { DiaryHeatmap, heatmapRange } from '@/diary/DiaryHeatmap';
import { DiaryPlanGuide } from '@/diary/DiaryPlanOverview';
import { DiarySheet } from '@/diary/DiarySheet';
import { formatTime, keepUnits, pluralize } from '@/diary/diary-format';
import {
  createHeatFilter,
  DOCTOR_HEAT_FILTER_KEY,
  effectiveHeatParts,
  PATIENT_HEAT_FILTER_KEY,
} from '@/diary/heatmap-filter';
import { QuestionnaireSheet } from '@/diary/QuestionnaireSheet';
import { UseSheet } from '@/diary/use-sheet';
import { VoiceClip } from '@/diary/VoiceClip';
import { WorksheetSheet } from '@/diary/WorksheetSheet';
import type { DiaryChatMessage } from '@/features/diary/connected/diary-chat';
import type { MediaOffer } from '@/features/diary/connected/media-signaling';
import type { PatientConnection, SyncStatus } from '@/features/diary/connected/patient-connection';
import type { JoiningAcceptance } from '@/features/diary/consent/joining-documents';
import {
  assignmentEntries,
  assignmentScheduleWords,
  sheetSummary,
} from '@/features/diary/diary-assignments';
import {
  addDays,
  atTime,
  CARE_DOSE_FIELD,
  type CheckTask,
  DAY_PERIOD_LABEL,
  type DayPeriod,
  type DoseTask,
  dayKey,
  dayPeriod,
  dayPlan,
  dayStart,
  diaryStarted,
  type HeatPart,
  heatmapDays,
  heatParts,
  type QuestionnaireTask,
  type TaskState,
} from '@/features/diary/diary-care';
import { checkpointGlyph } from '@/features/diary/diary-glyphs';
import type { DiaryShareStatus } from '@/features/diary/diary-merge';
import {
  createDiaryId,
  DIARY_MEAL_LABEL,
  type DiaryAssignment,
  type DiaryCheckpoint,
  type DiaryDoseTime,
  type DiaryEntry,
  type DiaryLabRequest,
  type DiaryPlanItem,
  type DiaryPlanValue,
  type DiaryResults,
  intakeMark,
} from '@/features/diary/diary-model';
import {
  checkpointQuestionnaireAbout,
  loadCheckpointQuestionnaire,
} from '@/features/diary/diary-questionnaires';
import type { DiaryRemoval } from '@/features/diary/diary-storage';
import { substanceSummary } from '@/features/diary/diary-substances';
import { dayWords, labResult } from '@/features/diary/diary-visits';
import type { DiaryPlanChange } from '@/features/diary/plan-changes';

type Sheet =
  | {
      readonly kind: 'dose';
      readonly item: DiaryPlanItem;
      readonly time: DiaryDoseTime | undefined;
      readonly entry: DiaryEntry | undefined;
      /** The intake's own day when it is not the shown one (a missed one from yesterday). */
      readonly day?: string;
      /** Asked «what happened?»: the sheet starts on «Пропустил(а)». */
      readonly missed?: boolean;
    }
  | { readonly kind: 'check'; readonly task: CheckTask }
  | { readonly kind: 'quiz'; readonly task: QuestionnaireTask }
  | { readonly kind: 'note'; readonly entry: DiaryEntry | undefined }
  | { readonly kind: 'lab'; readonly lab: DiaryLabRequest }
  | {
      readonly kind: 'worksheet';
      readonly assignment: DiaryAssignment;
      readonly entry: DiaryEntry | undefined;
    }
  | { readonly kind: 'contacts' }
  | { readonly kind: 'crisis'; readonly raised: boolean };

/** Runs after the browser has stepped back from a closed sheet, so a new sheet is not popped. */
function afterHistoryStep(run: () => void): void {
  let done = false;
  const once = (): void => {
    if (done) return;
    done = true;
    window.removeEventListener('popstate', once);
    run();
  };
  window.addEventListener('popstate', once);
  window.setTimeout(once, 400);
}

function dayTitle(day: string, today: string): string {
  const date = dayStart(day).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  if (day === today) return `Сегодня, ${date}`;
  if (day === addDays(today, -1)) return `Вчера, ${date}`;
  const weekday = dayStart(day).toLocaleDateString('ru-RU', { weekday: 'long' });
  return `${weekday[0]?.toUpperCase() ?? ''}${weekday.slice(1)}, ${date}`;
}

const STATE_WORD: Readonly<Partial<Record<TaskState, string>>> = {
  late: 'Пора',
  missed: 'Не отмечено',
};

function correctedMark(entry: DiaryEntry | undefined): string {
  return entry?.corrected ? ' · исправлено врачом' : '';
}

/** The dose shown on an intake row: the one a mark was made at, else what the plan asks now. */
function taskDose(task: DoseTask): string | undefined {
  const value = task.entry?.values[CARE_DOSE_FIELD] as DiaryPlanValue | undefined;
  return value?.dose ?? task.time.dose ?? task.item.dose;
}

function doseStatus(task: DoseTask): string {
  const value = task.entry?.values[CARE_DOSE_FIELD] as DiaryPlanValue | undefined;
  if (task.entry && value?.done === false) return 'Пропущено';
  if (task.entry) {
    const after = task.entry.values['after'];
    const effects = Array.isArray(after) && after.length ? ` · ${after.join(', ')}` : '';
    return `Принято в ${formatTime(task.entry.at)}${effects}${correctedMark(task.entry)}`;
  }
  return STATE_WORD[task.state] ?? '';
}

/** «курс до 9 нояб.», «последний день курса» for an item with course dates. */
function courseLeft(item: DiaryPlanItem, day: string): string {
  const range = item.course?.find((candidate) => candidate.from <= day && day <= candidate.to);
  if (!range) return '';
  if (range.to === day) return 'последний день курса';
  return `курс до ${dayStart(range.to).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`;
}

function checkStatus(task: CheckTask): string {
  const entry = task.entry;
  if (!entry) return STATE_WORD[task.state] ?? '';
  const values = entry.values;
  if (task.checkpoint.kind === 'text' || task.checkpoint.kind === 'choice') {
    const field = task.checkpoint.fields?.[0];
    const value = field ? values[field] : undefined;
    const said = typeof value === 'string' ? value.replaceAll('\n', ' ') : '';
    return `${said.length > 60 ? `${said.slice(0, 60)}…` : said} · ${formatTime(entry.at)}${correctedMark(entry)}`;
  }
  if (task.checkpoint.kind === 'use') {
    return `${substanceSummary(values) || 'Заполнено'} · ${formatTime(entry.at)}${correctedMark(entry)}`;
  }
  if (task.checkpoint.kind === 'score') {
    const field = task.checkpoint.fields?.[0];
    const value = field ? values[field] : undefined;
    return typeof value === 'number'
      ? `${value} из 10 · ${formatTime(entry.at)}${correctedMark(entry)}`
      : '';
  }
  const parts: string[] = [];
  if (typeof values['systolic'] === 'number' && typeof values['diastolic'] === 'number') {
    parts.push(`${values['systolic']}/${values['diastolic']}`);
  }
  if (typeof values['pulse'] === 'number') parts.push(`пульс ${values['pulse']}`);
  if (typeof values['spo2'] === 'number') parts.push(`SpO₂ ${values['spo2']} %`);
  if (typeof values['weight'] === 'number') parts.push(`${values['weight']} кг`);
  if (typeof values['height'] === 'number') parts.push(`${values['height']} см`);
  return `${parts.join(', ') || 'Заполнено'}${correctedMark(entry)}`;
}

function quizStatus(task: QuestionnaireTask, today: string): string {
  if (task.entry) return `Заполнено в ${formatTime(task.entry.at)}`;
  if (task.due) return 'Пора заполнить';
  if (!task.nextDay) return '';
  const next = dayStart(task.nextDay).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
  });
  return task.nextDay <= today ? 'Пора заполнить' : `Следующий раз ${next}`;
}

/** Where sending to the doctor stands, in two or three words. */

/**
 * One line of the day: a round check on the left, the text opening its sheet. The doctor's screen
 * editor shows the same row with a pencil (`onEdit`) and the dashed «editable» frame.
 */
export function CareRow(props: {
  readonly icon: AppGlyphName;
  readonly messageLayout?: boolean | undefined;
  /** Drawn before the title instead of `icon`: a medicine's tablet with its letter. */
  readonly mark?: JSX.Element;
  readonly time?: string | undefined;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly state: TaskState | 'idle';
  readonly checkLabel: string;
  readonly tip: boolean;
  readonly onCheck: () => void;
  readonly onOpen: () => void;
  readonly onEdit?: (() => void) | undefined;
  readonly editLabel?: string | undefined;
}): JSX.Element {
  const done = (): boolean => props.state === 'done';
  const check = () => (
    <button
      type="button"
      class="care-row__check"
      classList={{
        'care-row__check--done': done(),
        'care-row__check--message': props.messageLayout,
      }}
      aria-label={props.checkLabel}
      aria-pressed={done()}
      onClick={() => props.onCheck()}
    >
      {/* A task waiting for its tick is an empty box (owner 2026-10-28: «I took pills — check»);
            `idle` rows (taken when needed, not due) keep their own icon. */}
      <Show
        when={done() || props.state === 'skipped' || props.state === 'idle'}
        fallback={
          <span
            class="care-row__box"
            classList={{ 'care-row__box--late': props.state === 'late' }}
            aria-hidden="true"
          />
        }
      >
        <AppGlyph
          name={done() ? 'check' : props.state === 'skipped' ? 'minus' : props.icon}
          class={
            done()
              ? 'care-row__check-icon care-row__check-icon--done'
              : props.state === 'skipped'
                ? 'care-row__check-icon care-row__check-icon--skipped'
                : 'care-row__check-icon'
          }
        />
      </Show>
    </button>
  );
  const time = () => (
    <Show when={props.time}>
      <span class="care-row__time" classList={{ 'care-row__time--corner': props.messageLayout }}>
        {props.time}
      </span>
    </Show>
  );
  const stateLabel = () => (props.state === 'idle' ? undefined : STATE_WORD[props.state]);
  return (
    <li
      class="care-row"
      classList={{
        'care-row--done': done(),
        'care-row--skipped': props.state === 'skipped',
        'care-row--late': props.state === 'late',
        'care-row--missed': props.state === 'missed',
        'care-row--editable': Boolean(props.onEdit),
        'care-row--message': props.messageLayout,
      }}
    >
      <Show when={props.messageLayout} fallback={check()}>
        <div class="care-row__message-status">
          {check()}
          <Show when={stateLabel()}>
            {(label) => <span class="care-row__message-state">{label()}</span>}
          </Show>
          {time()}
        </div>
      </Show>
      <button
        type="button"
        class="care-row__main"
        classList={{ 'care-row__main--message': props.messageLayout }}
        onClick={() => props.onOpen()}
      >
        <span class="care-row__line">
          <Show when={!props.messageLayout}>{time()}</Show>
          {/* An as-needed row already shows its icon in the check button. */}
          <Show when={props.mark || props.state !== 'idle'}>
            <span class="care-row__kind" aria-hidden="true">
              {props.mark ?? <AppGlyph name={props.icon} class="care-row__kind-glyph" />}
            </span>
          </Show>
          <span class="care-row__title">{keepUnits(props.title)}</span>
          <Show when={props.tip}>
            <span class="care-row__tip">
              <span aria-hidden="true">?</span>
              <span class="care-row__tip-text">Есть подсказка врача</span>
            </span>
          </Show>
        </span>
        <Show when={props.detail && (!props.messageLayout || props.detail !== stateLabel())}>
          <span
            class="care-row__detail"
            classList={{ 'care-row__detail--late': props.state === 'late' }}
          >
            {props.detail}
          </span>
        </Show>
      </button>
      <Show when={props.onEdit}>
        {(edit) => (
          <button
            type="button"
            class="care-row__edit"
            aria-label={props.editLabel ?? `Изменить: ${props.title}`}
            onClick={() => edit()()}
          >
            <AppGlyph name="edit" class="care-row__edit-icon" />
          </button>
        )}
      </Show>
    </li>
  );
}

/**
 * The page of a care diary: the year calendar, the chosen day's intakes, checkpoints and
 * questionnaires as one checklist, the patient's own descriptions, and help one tap away.
 */
export function DiaryToday(props: {
  readonly companion?: boolean;
  readonly planMode?: 'today' | 'calendar' | undefined;
  readonly companionSession?: CompanionSession;
  readonly mediaConnection?: PatientConnection | undefined;
  readonly mediaOffer?: MediaOffer | undefined;
  readonly doctorMessages?: readonly DiaryChatMessage[] | undefined;
  readonly onDoctorMessage?: ((id: string, text: string) => Promise<void>) | undefined;
  readonly onCloseCompanion?: (() => void) | undefined;
  readonly results: DiaryResults;
  readonly status: DiaryShareStatus;
  readonly consentAt: string | undefined;
  readonly existingConsents?: readonly JoiningAcceptance[] | undefined;
  readonly tipsRead: readonly string[];
  readonly onSave: CareSave;
  readonly onRemove: (entry: DiaryEntry) => void;
  readonly onConsent: (consents: readonly JoiningAcceptance[]) => void;
  readonly onTipRead: (id: string) => void;
  /** Connected diary: where sending to the doctor stands; absent for a QR diary. */
  readonly sync?: SyncStatus | undefined;
  readonly notice?: string | undefined;
  readonly onDismissNotice?: () => void;
  /** Connected diary: marks the doctor deleted, so an emptied intake says why. */
  readonly removed?: readonly DiaryRemoval[] | undefined;
  /** Connected diary: what the doctor's new plan changed, until the patient closes it. */
  readonly planChange?: DiaryPlanChange | undefined;
  readonly chatPlanChanges?: readonly DiaryPlanChange[] | undefined;
  readonly onDismissPlanChange?: () => void;
  /** An answer raised a schema alert (PHQ-9 item 9): tell the doctor. */
  readonly onUrgent?: () => void;
  readonly onRequestHelp?: (() => Promise<SyncStatus>) | undefined;
  /** The day to open first (`YYYY-MM-DD`); today by default. */
  readonly initialDay?: string | undefined;
  /**
   * The doctor looks at the patient's screen: no consent intro and no bottom bar; what they save
   * becomes a correction the patient sees marked.
   */
  readonly viewer?: 'doctor' | undefined;
  /** The day shown changed (the doctor's header names it). */
  readonly onDay?: ((day: string) => void) | undefined;
  /**
   * The page around the diary (the patient's shell, the doctor's day view) owns the header and its
   * buttons: it receives the openers of the contacts and crisis sheets, and of one entry's sheet
   * («Изменить» in «Записи»).
   */
  /** An entry whose sheet opens as the page mounts («Изменить» in «Записи»). */
  readonly openOnMount?: DiaryEntry | undefined;
  /** The page header the shell puts at the top of the day page (the main app's `Page`). */
  readonly header?: JSX.Element;
  readonly afterChecklist?: JSX.Element;
  /** A study waiting for the patient's answer (voluntary); shown once the documents are accepted. */
  readonly studyCard?: JSX.Element;
  /** Wearable companion app detected locally: invites the patient to connect it to Signum. */
  readonly wearableCard?: JSX.Element;
  readonly controls?: (api: {
    readonly openContacts: () => void;
    readonly openCrisis: () => void;
    readonly openEntry: (entry: DiaryEntry) => void;
  }) => void;
}): JSX.Element {
  const invitation = () => props.results.invitation;
  const [now, setNow] = createSignal(new Date());
  const today = () => dayKey(now());
  const [selectedDay, setDay] = createSignal(props.initialDay ?? dayKey(new Date()));
  const day = (): string =>
    props.companion || props.planMode === 'today' ? today() : selectedDay();
  createEffect(() => props.onDay?.(day()));
  const [calendarOpen, setCalendarOpen] = createSignal(false);
  const [sheet, setSheet] = createSignal<Sheet | undefined>(undefined);
  const [guide, setGuide] = createSignal(false);
  const [flash, setFlash] = createSignal('');
  const [companionSaved, setCompanionSaved] = createSignal<CompanionResult>();
  let midnightTimer: number | undefined;
  const updateClock = () => {
    window.clearTimeout(midnightTimer);
    if (document.hidden) return;
    const time = new Date();
    setNow(time);
    if (props.companion) {
      const midnight = dayStart(addDays(dayKey(time), 1));
      midnightTimer = window.setTimeout(updateClock, midnight.getTime() - time.getTime());
    }
  };
  if (props.companion) onMount(updateClock);
  document.addEventListener('visibilitychange', updateClock);
  onCleanup(() => {
    window.clearTimeout(midnightTimer);
    document.removeEventListener('visibilitychange', updateClock);
  });

  // Questionnaires load on first use; fetch them while online so the diary's worker keeps them
  // and a questionnaire opens without a network later.
  onMount(() => {
    for (const checkpoint of invitation().checkpoints ?? []) {
      if (checkpoint.questionnaire) {
        loadCheckpointQuestionnaire(checkpoint).catch((cause: unknown) => {
          // The sheet shows the failure when the patient opens it; this only explains the cause.
          console.warn('Опросник не загружен заранее:', cause);
        });
      }
    }
  });

  const plan = createMemo(() => dayPlan(invitation(), props.results.entries, day(), now()));
  /**
   * Intakes of yesterday and today that passed unmarked (DIARY22, owner 2026-11-03: «ask why»): the
   * patient's today screen asks about them until each is answered either way.
   */
  const missed = createMemo(() => {
    if (props.viewer === 'doctor' || day() !== today()) return [];
    return [addDays(today(), -1), today()].flatMap((target) =>
      target < diaryStarted(invitation(), props.results.entries)
        ? []
        : dayPlan(invitation(), props.results.entries, target, now())
            .doses.filter((task) => task.state === 'missed')
            .map((task) => ({ task, day: target })),
    );
  });
  const [saved, setInclude] = createHeatFilter(
    props.viewer === 'doctor' ? DOCTOR_HEAT_FILTER_KEY : PATIENT_HEAT_FILTER_KEY,
  );
  const include = createMemo(() => effectiveHeatParts(heatParts(invitation()), saved()));
  const heat = createMemo(() => {
    const range = heatmapRange(diaryStarted(invitation(), props.results.entries), today());
    return heatmapDays(invitation(), props.results.entries, range.from, range.to, now(), include());
  });

  const tipFor = (...targets: readonly (string | undefined)[]) =>
    invitation().tips?.find((tip) => targets.includes(tip.target));
  /** An intake left unmarked because the doctor deleted its mark: the row says so. */
  const removedByDoctor = (task: DoseTask): boolean =>
    !task.entry &&
    (props.removed ?? []).some(
      (removal) =>
        removal.item === task.item.id &&
        removal.slot === task.time.time &&
        dayKey(removal.at) === day(),
    );

  const unreadTip = (...targets: readonly (string | undefined)[]): boolean => {
    const tip = tipFor(...targets);
    return Boolean(tip && !props.tipsRead.includes(tip.id));
  };
  const readTip = (...targets: readonly (string | undefined)[]): string | undefined => {
    const tip = tipFor(...targets);
    if (tip && !props.tipsRead.includes(tip.id)) props.onTipRead(tip.id);
    return tip?.text;
  };

  const close = (): void => setSheet(undefined);
  /** The sheet of one entry, on its own day: what «Изменить» in «Записи» opens. */
  const openEntry = (entry: DiaryEntry): void => {
    const target = dayKey(entry.at);
    setDay(target);
    const shown = dayPlan(invitation(), props.results.entries, target, now());
    const dose = shown.doses.find((task) => task.entry?.id === entry.id);
    if (dose) {
      setSheet({ kind: 'dose', item: dose.item, time: dose.time, entry });
      return;
    }
    const needed = shown.asNeeded.find((group) =>
      group.entries.some((candidate) => candidate.id === entry.id),
    );
    if (needed) {
      setSheet({ kind: 'dose', item: needed.item, time: undefined, entry });
      return;
    }
    const check = shown.checks.find((task) => task.entry?.id === entry.id);
    if (check) {
      setSheet({ kind: 'check', task: check });
      return;
    }
    const quiz = shown.questionnaires.find((task) => task.entry?.id === entry.id);
    if (quiz) {
      setSheet({ kind: 'quiz', task: quiz });
      return;
    }
    const assignment = invitation().assignments?.find((one) => one.id === entry.assignment);
    if (assignment) {
      setSheet({ kind: 'worksheet', assignment, entry });
      return;
    }
    setSheet({ kind: 'note', entry });
  };
  onMount(() => {
    if (props.openOnMount) openEntry(props.openOnMount);
  });
  props.controls?.({
    openContacts: () => setSheet({ kind: 'contacts' }),
    openCrisis: () => setSheet({ kind: 'crisis', raised: false }),
    openEntry,
  });
  /** A short sound and buzz for a saved or failed mark; the engine loads lazily, after first paint. */
  const feel = (moment: 'saved' | 'failed'): void => {
    void import('@/state/ui-feedback').then(({ FEEDBACK_MOMENTS, playFeedback }) => {
      const [cue, haptic] = FEEDBACK_MOMENTS[moment];
      playFeedback(cue, haptic);
    });
  };
  const save: CareSave = (value) => {
    const problem = props.onSave(value);
    feel(problem ? 'failed' : 'saved');
    if (!problem) {
      setNow(new Date());
      setFlash('Сохранено');
      if (props.companion) {
        const current = sheet();
        const entry = props.results.entries.find((item) => item.id === value['id']);
        if (entry) {
          const label =
            current?.kind === 'worksheet'
              ? current.assignment.worksheet.title
              : current?.kind === 'check' || current?.kind === 'quiz'
                ? current.task.checkpoint.label
                : current?.kind === 'dose'
                  ? current.item.name
                  : 'Запись в дневнике';
          const detail =
            current?.kind === 'check'
              ? checkStatus({ ...current.task, entry })
              : current?.kind === 'worksheet'
                ? sheetSummary(current.assignment.worksheet, entry)
                : 'Сохранено';
          setCompanionSaved({
            entryId: entry.id,
            label,
            detail: detail.length > 65 ? `${detail.slice(0, 64)}…` : detail,
          });
        }
      }
      window.setTimeout(() => setFlash(''), 2200);
      close();
    }
    return problem;
  };
  const remove = (entry: DiaryEntry): void => {
    props.onRemove(entry);
    setFlash('Отметка удалена');
    window.setTimeout(() => setFlash(''), 2200);
    close();
  };

  /** The round button of an intake: one tap marks it taken now; a marked one opens to edit. */
  const quickDose = (task: DoseTask): void => {
    if (task.entry) {
      setSheet({ kind: 'dose', item: task.item, time: task.time, entry: task.entry });
      return;
    }
    save({
      id: createDiaryId(),
      at: day() === today() ? new Date().toISOString() : atTime(day(), task.time.time),
      values: { [CARE_DOSE_FIELD]: intakeMark(task.item, true, task.time.time) },
    });
  };

  const openCheck = (task: CheckTask): void => {
    setSheet({ kind: 'check', task });
  };

  const periods = createMemo(() => {
    const groups: { period: DayPeriod; tasks: DoseTask[] }[] = [];
    for (const task of plan().doses) {
      const period = dayPeriod(task.time.time);
      const group = groups.find((candidate) => candidate.period === period);
      if (group) group.tasks.push(task);
      else groups.push({ period, tasks: [task] });
    }
    return groups;
  });

  const progress = (): string =>
    plan().total
      ? `${plan().done} из ${plan().total} ${pluralize(plan().total, 'отметки', 'отметок', 'отметок')}`
      : '';

  const scoreField = (checkpoint: DiaryCheckpoint) =>
    invitation().fields.find((field) => field.id === checkpoint.fields?.[0]);

  const activeBlock = () => (
    <Switch>
      <Match when={sheet()?.kind === 'dose' && (sheet() as Extract<Sheet, { kind: 'dose' }>)}>
        {(current) => (
          <DoseSheet
            invitation={invitation()}
            day={current().day ?? day()}
            missed={current().missed === true}
            item={current().item}
            time={current().time}
            entry={current().entry}
            tip={readTip(current().item.id)}
            onSave={save}
            onRemove={remove}
            onClose={close}
          />
        )}
      </Match>
      <Match when={sheet()?.kind === 'check' && (sheet() as Extract<Sheet, { kind: 'check' }>)}>
        {(current) => (
          <Switch
            fallback={
              <VitalsSheet
                invitation={invitation()}
                day={day()}
                checkpoint={current().task.checkpoint}
                time={current().task.time}
                entry={current().task.entry}
                tip={readTip(
                  current().task.checkpoint.id,
                  ...(current().task.checkpoint.fields ?? []),
                )}
                onSave={save}
                onRemove={remove}
                onClose={close}
              />
            }
          >
            <Match
              when={
                (current().task.checkpoint.kind === 'text' ||
                  current().task.checkpoint.kind === 'choice') &&
                scoreField(current().task.checkpoint)
              }
            >
              {(field) => (
                <AnswerSheet
                  day={day()}
                  checkpoint={current().task.checkpoint}
                  field={field()}
                  time={current().task.time}
                  entry={current().task.entry}
                  tip={readTip(current().task.checkpoint.id, field().id)}
                  onSave={save}
                  onRemove={remove}
                  onClose={close}
                />
              )}
            </Match>
            <Match
              when={
                current().task.checkpoint.kind === 'score' && scoreField(current().task.checkpoint)
              }
            >
              {(field) => (
                <ScoreSheet
                  day={day()}
                  checkpoint={current().task.checkpoint}
                  field={field()}
                  time={current().task.time}
                  entry={current().task.entry}
                  tip={readTip(current().task.checkpoint.id, field().id)}
                  onSave={save}
                  onRemove={remove}
                  onClose={close}
                />
              )}
            </Match>
            <Match when={current().task.checkpoint.kind === 'use'}>
              <UseSheet
                invitation={invitation()}
                day={day()}
                checkpoint={current().task.checkpoint}
                time={current().task.time}
                entry={current().task.entry}
                tip={readTip(
                  current().task.checkpoint.id,
                  ...(current().task.checkpoint.fields ?? []),
                )}
                onSave={save}
                onRemove={remove}
                onClose={close}
              />
            </Match>
          </Switch>
        )}
      </Match>
      <Match when={sheet()?.kind === 'quiz' && (sheet() as Extract<Sheet, { kind: 'quiz' }>)}>
        {(current) => (
          <QuestionnaireSheet
            day={day()}
            checkpoint={current().task.checkpoint}
            entry={current().task.entry}
            onSave={save}
            onAlert={() => {
              props.onUrgent?.();
              afterHistoryStep(() => setSheet({ kind: 'crisis', raised: true }));
            }}
            onClose={close}
          />
        )}
      </Match>
      <Match when={sheet()?.kind === 'lab' && (sheet() as Extract<Sheet, { kind: 'lab' }>)}>
        {(current) => (
          <Show when={invitation().fields.find((field) => field.id === current().lab.field)}>
            {(field) => (
              <LabSheet
                lab={current().lab}
                field={field()}
                entry={labResult(current().lab, props.results.entries)?.entry}
                onSave={save}
                onRemove={remove}
                onClose={close}
              />
            )}
          </Show>
        )}
      </Match>
      <Match
        when={sheet()?.kind === 'worksheet' && (sheet() as Extract<Sheet, { kind: 'worksheet' }>)}
      >
        {(current) => (
          <WorksheetSheet
            assignment={current().assignment}
            day={day()}
            entry={current().entry}
            entries={assignmentEntries(props.results.entries, current().assignment.id)}
            onSave={save}
            onRemove={remove}
            onClose={close}
          />
        )}
      </Match>
      <Match when={sheet()?.kind === 'note' && (sheet() as Extract<Sheet, { kind: 'note' }>)}>
        {(current) => (
          <NoteSheet
            day={dayKey(current().entry?.at ?? `${day()}T12:00:00`)}
            entry={current().entry}
            onSave={save}
            onRemove={remove}
            onClose={close}
          />
        )}
      </Match>
      <Match when={sheet()?.kind === 'contacts'}>
        <ContactsSheet invitation={invitation()} onClose={close} />
      </Match>
      <Match when={sheet()?.kind === 'crisis' && (sheet() as Extract<Sheet, { kind: 'crisis' }>)}>
        {(current) => (
          <CrisisSheet
            invitation={invitation()}
            raised={current().raised}
            onRequestHelp={props.onRequestHelp}
            onClose={close}
          />
        )}
      </Match>
    </Switch>
  );

  const companionSession = props.companionSession;
  if (props.companion && companionSession) {
    return (
      <Show
        when={!invitation().consent || props.consentAt}
        fallback={
          <CareIntro
            invitation={invitation()}
            connected={props.sync !== undefined}
            existingConsents={props.existingConsents}
            onBack={props.onCloseCompanion}
            onDone={props.onConsent}
          />
        }
      >
        <main
          ref={bindCompanionViewport}
          class="diary-page diary-page--care diary-page--companion diary-today"
        >
          {props.header}
          {props.wearableCard}
          <CompanionChat
            diaryId={invitation().id}
            session={companionSession}
            invitation={invitation()}
            plan={plan()}
            entries={props.results.entries}
            passiveDaily={props.results.passiveDaily}
            planChanges={props.chatPlanChanges ?? []}
            mediaConnection={props.mediaConnection}
            mediaOffer={props.mediaOffer}
            doctorMessages={props.doctorMessages}
            onDoctorMessage={props.onDoctorMessage}
            canContact={Boolean(invitation().contacts?.length)}
            onContact={() => setSheet({ kind: 'contacts' })}
            saved={companionSaved()}
            blockOpen={sheet() !== undefined}
            onSave={save}
            onCheck={openCheck}
            onDose={(task) =>
              setSheet({ kind: 'dose', item: task.item, time: task.time, entry: task.entry })
            }
            onQuiz={(task) => setSheet({ kind: 'quiz', task })}
            onAssignment={(task) =>
              setSheet({ kind: 'worksheet', assignment: task.assignment, entry: undefined })
            }
            onHelp={() => setSheet({ kind: 'crisis', raised: false })}
            onGuide={() => setGuide(true)}
            hasResult={(id) => props.results.entries.some((entry) => entry.id === id)}
            onOpenResult={(id) => {
              const entry = props.results.entries.find((item) => item.id === id);
              if (entry) openEntry(entry);
            }}
          />
        </main>
        {activeBlock()}
        <Show when={guide()}>
          <DiaryPlanGuide invitation={invitation()} onClose={() => setGuide(false)} />
        </Show>
      </Show>
    );
  }
  return (
    <Show
      when={!invitation().consent || props.consentAt || props.viewer === 'doctor'}
      fallback={
        <CareIntro
          invitation={invitation()}
          connected={props.sync !== undefined}
          onDone={props.onConsent}
        />
      }
    >
      <main
        class="diary-page diary-page--care diary-today"
        classList={{ 'diary-today--doctor': props.viewer === 'doctor' }}
      >
        {props.header}
        <Show when={props.planMode === 'calendar'}>
          <DiaryHeatmap
            days={heat()}
            selected={day()}
            today={today()}
            onSelect={setDay}
            since={diaryStarted(invitation(), props.results.entries)}
            parts={heatParts(invitation())}
            include={include()}
            onInclude={setInclude}
          />
        </Show>
        <AppointmentCard invitation={invitation()} now={now()} />

        {props.studyCard}
        {props.wearableCard}

        <Show
          when={props.planMode}
          fallback={
            <nav class="diary-today__day" aria-label="День">
              <button
                type="button"
                class="diary-today__step"
                aria-label="Предыдущий день"
                onClick={() => setDay(addDays(day(), -1))}
              >
                <AppGlyph name="caret-left" class="diary-today__step-icon" />
              </button>
              <div class="diary-today__day-text">
                <SheetPopover
                  open={calendarOpen()}
                  onOpenChange={setCalendarOpen}
                  title="Выберите день"
                  triggerClass="diary-today__day-pick"
                  triggerLabel={`${dayTitle(day(), today())}: открыть календарь`}
                  trigger={
                    <>
                      <span class="diary-today__day-title">{dayTitle(day(), today())}</span>
                      <AppGlyph name="calendar" class="diary-today__day-pick-icon" />
                    </>
                  }
                  contentClass="diary-today__calendar"
                >
                  <DiaryHeatmap
                    bare
                    days={heat()}
                    selected={day()}
                    today={today()}
                    onSelect={(next) => {
                      setDay(next);
                      setCalendarOpen(false);
                    }}
                    since={diaryStarted(invitation(), props.results.entries)}
                    parts={heatParts(invitation())}
                    include={include()}
                    onInclude={setInclude}
                  />
                </SheetPopover>
                <Show when={progress()}>
                  <p class="diary-today__progress">{progress()}</p>
                </Show>
              </div>
              <button
                type="button"
                class="diary-today__step"
                aria-label="Следующий день"
                disabled={day() >= today()}
                onClick={() => setDay(addDays(day(), 1))}
              >
                <AppGlyph name="caret-right" class="diary-today__step-icon" />
              </button>
            </nav>
          }
        >
          <div class="diary-today__checklist-header">
            <h2 class="diary-today__checklist-title">
              {props.planMode === 'today' ? 'Сегодня' : dayTitle(day(), today())}
            </h2>
            <Show when={progress()}>
              <p class="diary-today__progress">{progress()}</p>
            </Show>
          </div>
        </Show>

        <Show when={props.notice}>
          <p class="diary-today__notice" role="status">
            <span class="diary-today__notice-text">{props.notice}</span>
            <button
              type="button"
              class="diary-today__notice-close"
              aria-label="Понятно"
              onClick={() => props.onDismissNotice?.()}
            >
              <AppGlyph name="close" class="diary-today__icon-glyph" />
            </button>
          </p>
        </Show>

        <Show when={props.planChange}>
          {(change) => (
            <section
              class="diary-today__notice diary-today__changes"
              aria-label="Врач изменил план"
            >
              <div class="diary-today__notice-text">
                <h3 class="diary-today__changes-title">Врач изменил план</h3>
                <ul class="diary-today__changes-list">
                  <For each={change().lines}>
                    {(line) => <li class="diary-today__changes-line">{line}</li>}
                  </For>
                </ul>
              </div>
              <button
                type="button"
                class="diary-today__notice-close"
                aria-label="Понятно"
                onClick={() => props.onDismissPlanChange?.()}
              >
                <AppGlyph name="close" class="diary-today__icon-glyph" />
              </button>
            </section>
          )}
        </Show>

        <Show when={invitation().note}>
          <p class="diary-today__note">{invitation().note}</p>
        </Show>

        <Show when={plan().doses.length || plan().asNeeded.length}>
          <section class="care-section" aria-labelledby="care-doses">
            <h3 class="care-section__title" id="care-doses">
              {invitation().planTitle ?? 'Лекарства'}
            </h3>
            <For each={periods()}>
              {(group) => (
                <>
                  <p class="care-section__period">{DAY_PERIOD_LABEL[group.period]}</p>
                  <ul class="care-section__list">
                    <For each={group.tasks}>
                      {(task) => (
                        <CareRow
                          messageLayout={Boolean(props.planMode)}
                          icon="pill"
                          mark={<PillMark name={task.item.name} form={task.item.form} />}
                          time={task.time.time}
                          title={[task.item.name, taskDose(task)].filter(Boolean).join(' ')}
                          detail={
                            [
                              (removedByDoctor(task) ? 'Отметку удалил врач' : '') ||
                                doseStatus(task) ||
                                (task.time.meal ? DIARY_MEAL_LABEL[task.time.meal] : ''),
                              courseLeft(task.item, day()),
                            ]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                          state={task.state}
                          checkLabel={`${task.item.name} в ${task.time.time}: отметить приём`}
                          tip={unreadTip(task.item.id)}
                          onCheck={() => quickDose(task)}
                          onOpen={() =>
                            setSheet({
                              kind: 'dose',
                              item: task.item,
                              time: task.time,
                              entry: task.entry,
                            })
                          }
                        />
                      )}
                    </For>
                  </ul>
                </>
              )}
            </For>
            <Show when={plan().asNeeded.length}>
              <p class="care-section__period">При необходимости</p>
              <ul class="care-section__list">
                <For each={plan().asNeeded}>
                  {(group) => (
                    <CareRow
                      messageLayout={Boolean(props.planMode)}
                      icon="plus"
                      mark={<PillMark name={group.item.name} form={group.item.form} />}
                      title={[group.item.name, group.item.dose].filter(Boolean).join(' ')}
                      detail={
                        group.entries.length
                          ? `Сегодня: ${group.entries.map((entry) => formatTime(entry.at)).join(', ')}`
                          : 'Отметьте, когда примете'
                      }
                      state="idle"
                      checkLabel={`${group.item.name}: отметить приём`}
                      tip={unreadTip(group.item.id)}
                      onCheck={() =>
                        setSheet({
                          kind: 'dose',
                          item: group.item,
                          time: undefined,
                          entry: undefined,
                        })
                      }
                      onOpen={() =>
                        setSheet({
                          kind: 'dose',
                          item: group.item,
                          time: undefined,
                          entry: undefined,
                        })
                      }
                    />
                  )}
                </For>
              </ul>
            </Show>
          </section>
        </Show>

        <Show when={missed().length}>
          <section class="diary-today__missed" aria-label="Приём не отмечен">
            <div>
              <h3 class="care-section__title">Приём не отмечен</h3>
              <ul class="diary-today__missed-list">
                <For each={missed()}>
                  {(row) => (
                    <li class="diary-today__missed-row">
                      <div class="diary-today__missed-status">
                        <AppGlyph name="warning" class="diary-today__missed-icon" />
                        <span class="diary-today__missed-when">
                          {row.day === today() ? 'Сегодня' : 'Вчера'} {row.task.time.time}
                        </span>
                      </div>
                      <span class="diary-today__missed-name">
                        {keepUnits(
                          [row.task.item.name, row.task.time.dose ?? row.task.item.dose]
                            .filter(Boolean)
                            .join(' '),
                        )}
                      </span>
                      <span class="diary-today__missed-actions">
                        <button
                          type="button"
                          class="diary-today__missed-answer"
                          onClick={() =>
                            setSheet({
                              kind: 'dose',
                              item: row.task.item,
                              time: row.task.time,
                              entry: undefined,
                              day: row.day,
                            })
                          }
                        >
                          Принял(а)
                        </button>
                        <button
                          type="button"
                          class="diary-today__missed-answer diary-today__missed-answer--skip"
                          onClick={() =>
                            setSheet({
                              kind: 'dose',
                              item: row.task.item,
                              time: row.task.time,
                              entry: undefined,
                              day: row.day,
                              missed: true,
                            })
                          }
                        >
                          Пропустил(а)
                        </button>
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          </section>
        </Show>

        <Show when={plan().checks.length}>
          <section class="care-section" aria-labelledby="care-checks">
            <h3 class="care-section__title" id="care-checks">
              Самочувствие и показатели
            </h3>
            <ul class="care-section__list">
              <For each={plan().checks}>
                {(task) => (
                  <CareRow
                    messageLayout={Boolean(props.planMode)}
                    icon={checkpointGlyph(task.checkpoint)}
                    time={task.time}
                    title={task.checkpoint.label}
                    detail={checkStatus(task)}
                    state={task.state}
                    checkLabel={`${task.checkpoint.label}: заполнить`}
                    tip={unreadTip(task.checkpoint.id, ...(task.checkpoint.fields ?? []))}
                    onCheck={() => openCheck(task)}
                    onOpen={() => openCheck(task)}
                  />
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={plan().questionnaires.length}>
          <section class="care-section" aria-labelledby="care-quiz">
            <h3 class="care-section__title" id="care-quiz">
              Опросники
            </h3>
            <ul class="care-section__list">
              <For each={plan().questionnaires}>
                {(task) => (
                  <CareRow
                    messageLayout={Boolean(props.planMode)}
                    icon="list-checks"
                    title={task.checkpoint.label}
                    detail={[
                      checkpointQuestionnaireAbout(task.checkpoint),
                      quizStatus(task, today()),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    state={task.entry ? 'done' : task.due ? 'late' : 'idle'}
                    checkLabel={`${task.checkpoint.label}: заполнить`}
                    tip={unreadTip(task.checkpoint.id)}
                    onCheck={() => setSheet({ kind: 'quiz', task })}
                    onOpen={() => setSheet({ kind: 'quiz', task })}
                  />
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={plan().assignments.length}>
          <section class="care-section" aria-labelledby="care-tasks">
            <h3 class="care-section__title" id="care-tasks">
              Задания
            </h3>
            <ul class="care-section__list">
              <For each={plan().assignments}>
                {(task) => (
                  <>
                    <CareRow
                      messageLayout={Boolean(props.planMode)}
                      icon="note-pencil"
                      time={task.due ? task.assignment.time : undefined}
                      title={task.assignment.worksheet.title}
                      detail={[
                        assignmentScheduleWords(task.assignment),
                        task.entries.length
                          ? `${task.entries.length} ${pluralize(task.entries.length, 'запись', 'записи', 'записей')}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      state={
                        task.state === 'done' ? 'done' : task.state === 'late' ? 'late' : 'open'
                      }
                      checkLabel={`${task.assignment.worksheet.title}: заполнить`}
                      tip={false}
                      onCheck={() =>
                        setSheet({
                          kind: 'worksheet',
                          assignment: task.assignment,
                          entry: undefined,
                        })
                      }
                      onOpen={() =>
                        setSheet({
                          kind: 'worksheet',
                          assignment: task.assignment,
                          entry: undefined,
                        })
                      }
                    />
                    <Show when={task.entries.length}>
                      <li class="care-notes__item care-notes__item--task">
                        <ul class="care-notes">
                          <For each={task.entries}>
                            {(entry) => (
                              <li class="care-notes__item">
                                <button
                                  type="button"
                                  class="care-note"
                                  onClick={() =>
                                    setSheet({
                                      kind: 'worksheet',
                                      assignment: task.assignment,
                                      entry,
                                    })
                                  }
                                >
                                  <span class="care-note__time">{formatTime(entry.at)}</span>
                                  <span class="care-note__text">
                                    {sheetSummary(task.assignment.worksheet, entry)}
                                  </span>
                                </button>
                              </li>
                            )}
                          </For>
                        </ul>
                      </li>
                    </Show>
                  </>
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={invitation().labs?.length}>
          <section class="care-section" aria-labelledby="care-labs">
            <h3 class="care-section__title" id="care-labs">
              Анализы
            </h3>
            <ul class="care-section__list">
              <For each={invitation().labs ?? []}>
                {(lab) => {
                  const result = () => labResult(lab, props.results.entries);
                  const unit = () =>
                    invitation().fields.find((field) => field.id === lab.field)?.unit ?? '';
                  return (
                    <CareRow
                      messageLayout={Boolean(props.planMode)}
                      icon="flask"
                      title={lab.name}
                      detail={(() => {
                        const found = result();
                        if (found) {
                          const value = found.value.toLocaleString('ru-RU', {
                            maximumFractionDigits: 2,
                          });
                          return `${value} ${unit()}, ${dayWords(dayKey(found.at), today())}`.replace(
                            /\s+,/u,
                            ',',
                          );
                        }
                        return lab.by
                          ? `Сдать до ${dayWords(lab.by, today())}`
                          : 'Сдайте, когда сможете, и впишите результат';
                      })()}
                      state={result() ? 'done' : lab.by && lab.by < today() ? 'late' : 'open'}
                      checkLabel={`${lab.name}: вписать результат`}
                      tip={false}
                      onCheck={() => setSheet({ kind: 'lab', lab })}
                      onOpen={() => setSheet({ kind: 'lab', lab })}
                    />
                  );
                }}
              </For>
            </ul>
          </section>
        </Show>

        <section class="care-section" aria-labelledby="care-notes">
          <h3 class="care-section__title" id="care-notes">
            Своими словами
          </h3>
          <Show when={plan().notes.length}>
            <ul class="care-notes">
              <For each={plan().notes}>
                {(entry) => (
                  <li class="care-notes__item">
                    <button
                      type="button"
                      class="care-note"
                      onClick={() => setSheet({ kind: 'note', entry })}
                    >
                      <span class="care-note__time">{formatTime(entry.at)}</span>
                      <span class="care-note__text">
                        {typeof entry.values['state'] === 'string'
                          ? entry.values['state']
                          : (entry.note ?? (entry.voice ? 'Голосовая запись' : ''))}
                      </span>
                    </button>
                    {/* Beside the row, not in it: the player has its own button. */}
                    <Show when={entry.voice}>
                      {(voice) => (
                        <div class="care-note__voice">
                          <VoiceClip voice={voice()} />
                        </div>
                      )}
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <ul class="care-section__list">
            <CareRow
              messageLayout={Boolean(props.planMode)}
              icon="note-pencil"
              title={plan().notes.length ? 'Добавить ещё' : 'Рассказать врачу'}
              detail={plan().notes.length ? undefined : 'что беспокоит — текстом или голосом'}
              state={plan().notes.length ? 'done' : 'open'}
              checkLabel="Рассказать врачу своими словами"
              tip={false}
              onCheck={() => setSheet({ kind: 'note', entry: undefined })}
              onOpen={() => setSheet({ kind: 'note', entry: undefined })}
            />
          </ul>
        </section>

        {props.afterChecklist}
        <p class="diary-today__flash" role="status" aria-live="polite">
          {flash()}
        </p>
      </main>

      {activeBlock()}
    </Show>
  );
}
