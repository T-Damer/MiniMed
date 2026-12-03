import { isHttpUrl } from '@localmed/contracts';
import Chart from 'chart.js/auto';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { PAGE_HEROES } from '@/app/page-heroes';
import {
  AppContextMenu,
  type AppContextMenuAction,
  requestContextMenu,
} from '@/components/AppContextMenu';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { DateField } from '@/components/DateField';
import { todayValue } from '@/components/date-value';
import { EmptyState } from '@/components/EmptyState';
import { FloatingActionButton } from '@/components/FloatingActionButton';
import { createLineClamp } from '@/components/line-clamp';
import { NavBack } from '@/components/NavBack';
import { Page } from '@/components/Page';
import { PatientAvatar } from '@/components/PatientAvatar';
import { PatientAvatarPicker } from '@/components/PatientAvatarPicker';
import { PatientVaultUnlock } from '@/components/PatientVaultUnlock';
import { patientRowSummary } from '@/components/patient-picker-summary';
import { SearchField } from '@/components/SearchField';
import { SelectField } from '@/components/SelectField';
import { useStickySurface } from '@/components/sticky-surface';
import { Heading } from '@/components/Text';
import { TextArea } from '@/components/TextArea';
import { TextField } from '@/components/TextField';
import { VisitRecorder } from '@/features/asr/VisitRecorderPanel';
import { formatRecordingDuration } from '@/features/asr/visit-recording';
import { useConversationRecordings } from '@/features/conversations/ConversationRecordingList';
import { conversationSession } from '@/features/conversations/conversation-session';
import { PatientDiaryPanel } from '@/features/diary/PatientDiaryPanel';
import type { NotesRoute } from '@/features/notes/notes-routing';
import {
  diariesPath,
  notesFormsPath,
  notesPath,
  notesPatientsPath,
} from '@/features/notes/notes-routing';
import { EpisodeDiagnosisEditor, PatientFormData } from '@/features/notes/PatientFormData';
import { PatientStorageHelp } from '@/features/notes/PatientStorageHelp';
import {
  NEW_PATIENT_DRAFT_SCOPE,
  newPatientDrafts,
  recoverPatientDrafts,
} from '@/features/notes/patient-draft-savers';
import {
  eventLogDetail,
  eventLogText,
  type PatientLogEntry,
  patientLogEntries,
} from '@/features/notes/patient-event-log';
import { parseNewPatientDraft, serializeNewPatientDraft } from '@/features/notes/patient-form-data';
import { patientMetricLabel, patientSexLabel } from '@/features/notes/patient-labels';
import { openDocumentOverlay } from '@/state/document-navigation';
import { createCopyDraft } from '@/state/draft-write-ahead';
import { saveBlobAsFile } from '@/state/native-share';
import {
  appendEvent,
  buildDynamics,
  buildDynamicsGroups,
  type ClinicalEpisode,
  type CreatePatientProfileInput,
  closeClinicalEpisode,
  createLaboratoryEvent,
  createManualMeasurementEvent,
  createMedicationEvent,
  type DynamicsChartGroup,
  emptyPatientVaultSnapshot,
  latestObservation,
  type MedicationEventKind,
  PATIENT_METRIC_REGISTRY,
  type PatientEvent,
  type PatientObservation,
  type PatientProfile,
  type PatientVaultSnapshot,
  reviseManualObservation,
} from '@/state/patient-domain';
import {
  acknowledgePatientVaultUiCleared,
  createPatientInVault,
  deletePatientFromVault,
  deletePatientVault,
  exportPatientVaultBackup,
  importPatientVaultBackup,
  isPatientVaultUnlocked,
  lockPatientVault,
  PATIENT_VAULT_EVENT,
  PATIENT_VAULT_LOCK_EVENT,
  readPatientVault,
  updatePatientVault,
} from '@/state/patient-vault';
import { createVisitNoteSaver, saveVisitNote } from '@/state/patient-visit-note';
import type { PatientAvatar as Avatar } from '@/state/patientAvatar';
import '@/styles/patient-workspace.css';
import { navigateBack, replaceRoute } from '@/state/app-back';

export type PatientRoute = Extract<
  NotesRoute,
  { kind: 'patients' | 'new-patient' | 'patient' | 'patient-dynamics' }
>;

export interface PatientWorkspaceProps {
  readonly route: PatientRoute;
  readonly onNavigate: (path: string) => void;
  readonly backLabel?: string;
}

/** Today as `YYYY-MM-DD`: the day an age is counted to. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function safeExportFilePart(value: string): string {
  const normalized = Array.from(value.normalize('NFKC'), (character) =>
    character.charCodeAt(0) < 0x20 || '<>:"/\\|?*'.includes(character) ? ' ' : character,
  )
    .join('')
    .replace(/\s+/gu, ' ')
    .trim();
  return normalized.slice(0, 80) || 'пациент';
}

function downloadJsonFile(value: unknown, fileName: string): void {
  const data = JSON.stringify(value, null, 2);
  const blob = new Blob([data, '\n'], { type: 'application/json;charset=utf-8' });
  void saveBlobAsFile(blob, fileName);
}

function observationSourceLabel(source: PatientObservation['source']): string {
  if (source.kind === 'tool-result') return `${source.toolId} · версия ${source.toolVersion}`;
  if (source.kind === 'manual') return `Ручной показатель · ${source.label}`;
  return `Лаборатория · ${source.label}`;
}

function observationToolVersion(observation: PatientObservation): string | undefined {
  return observation.source.kind === 'tool-result' ? observation.source.toolVersion : undefined;
}

function dateInputValue(value: string): string {
  return value.slice(0, 10);
}

function asIsoDate(value: string): string {
  return value ? new Date(`${value}T12:00:00.000Z`).toISOString() : new Date().toISOString();
}

function parseReportRange(text: string): {
  readonly text: string;
  readonly lower?: number;
  readonly upper?: number;
} {
  const normalized = text.trim();
  const numbers =
    normalized
      .replaceAll(',', '.')
      .match(/-?\d+(?:\.\d+)?/gu)
      ?.map(Number) ?? [];
  return {
    text: normalized,
    ...(numbers[0] === undefined ? {} : { lower: numbers[0] }),
    ...(numbers[1] === undefined ? {} : { upper: numbers[1] }),
  };
}

function eventDescription(event: PatientEvent): string {
  if (event.kind === 'medication') {
    return event.medicationKind === 'start'
      ? 'Начало лечения'
      : event.medicationKind === 'stop'
        ? 'Отмена'
        : event.medicationKind === 'dose-change'
          ? 'Изменение дозы'
          : 'Приём';
  }
  if (event.kind === 'tool-result') return event.provenance?.toolId ?? 'Результат инструмента';
  return event.title;
}

interface MedicationTimeline {
  readonly title: string;
  readonly startedAt: string | undefined;
  readonly stoppedAt: string | undefined;
  readonly events: readonly PatientEvent[];
}

function buildMedicationTimeline(
  snapshot: PatientVaultSnapshot,
  patientId: string,
): readonly MedicationTimeline[] {
  const groups = new Map<string, PatientEvent[]>();
  for (const event of snapshot.events) {
    if (event.patientId !== patientId || event.kind !== 'medication') continue;
    const key = event.title.trim().toLocaleLowerCase('ru-RU');
    const events = groups.get(key) ?? [];
    events.push(event);
    groups.set(key, events);
  }
  return [...groups.values()]
    .map((events) => {
      const ordered = events.toSorted((left, right) =>
        left.occurredAt.localeCompare(right.occurredAt),
      );
      const startedAt = ordered.find((event) => event.medicationKind === 'start')?.occurredAt;
      const stoppedAt = ordered.find((event) => event.medicationKind === 'stop')?.occurredAt;
      return {
        title: ordered[0]?.title ?? 'Препарат',
        startedAt,
        stoppedAt,
        events: ordered,
      };
    })
    .toSorted((left, right) => left.title.localeCompare(right.title));
}

function DynamicsChart(props: {
  readonly group: DynamicsChartGroup;
  readonly hidden: ReadonlySet<string>;
}): JSX.Element {
  let canvas: HTMLCanvasElement | undefined;
  let chart: Chart<'line'> | undefined;
  const draw = (): void => {
    if (!canvas) return;
    chart?.destroy();
    const visibleSeries = props.group.series.filter((series) => !props.hidden.has(series.key));
    const observations = visibleSeries.flatMap((series) => series.observations);
    const times = observations.map((observation) => Date.parse(observation.observedAt));
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const colors = ['#146c94', '#b25b24', '#5d7f3b', '#7a4b91'];
    const datasets = visibleSeries.flatMap((series, index) => {
      const color = colors[index % colors.length] ?? '#146c94';
      const points = series.observations.map((observation) => ({
        x: Date.parse(observation.observedAt),
        y: observation.value,
      }));
      const zones = new Map<
        string,
        { readonly lower?: number; readonly upper?: number; readonly title: string }
      >();
      for (const observation of series.observations) {
        const verdict = observation.evaluation?.verdict;
        if (!verdict || (verdict.lowerBound === undefined && verdict.upperBound === undefined))
          continue;
        zones.set(`${verdict.title}|${verdict.lowerBound}|${verdict.upperBound}`, {
          title: verdict.title,
          ...(verdict.lowerBound === undefined ? {} : { lower: verdict.lowerBound }),
          ...(verdict.upperBound === undefined ? {} : { upper: verdict.upperBound }),
        });
      }
      return [
        {
          label: `${patientMetricLabel(series.metricId)} · ${series.unit}`,
          data: points,
          borderColor: color,
          backgroundColor: `${color}1f`,
          pointRadius: 3,
          tension: 0.2,
          spanGaps: true,
        },
        ...[...zones.values()].flatMap((zone) => [
          ...(zone.lower === undefined || !Number.isFinite(minTime) || !Number.isFinite(maxTime)
            ? []
            : [
                {
                  label: `${zone.title} — нижняя граница`,
                  data: [
                    { x: minTime, y: zone.lower },
                    { x: maxTime, y: zone.lower },
                  ],
                  borderColor: color,
                  borderDash: [5, 4],
                  pointRadius: 0,
                  tension: 0,
                },
              ]),
          ...(zone.upper === undefined || !Number.isFinite(minTime) || !Number.isFinite(maxTime)
            ? []
            : [
                {
                  label: `${zone.title} — верхняя граница`,
                  data: [
                    { x: minTime, y: zone.upper },
                    { x: maxTime, y: zone.upper },
                  ],
                  borderColor: color,
                  borderDash: [5, 4],
                  pointRadius: 0,
                  tension: 0,
                },
              ]),
        ]),
      ];
    });
    chart = new Chart(canvas, {
      type: 'line',
      data: {
        datasets,
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            type: 'linear',
            ticks: {
              callback: (value) => formatDate(new Date(Number(value)).toISOString()),
            },
          },
          y: { beginAtZero: false },
        },
        plugins: { legend: { display: datasets.length > 1 } },
      },
    });
  };
  onMount(draw);
  createEffect(() => {
    props.hidden;
    draw();
  });
  onCleanup(() => chart?.destroy());
  return (
    <canvas
      ref={canvas}
      class="patient-dynamics-chart__canvas"
      aria-label={`График ${patientMetricLabel(props.group.metricId)}`}
    />
  );
}

function NewPatientForm(props: {
  readonly onCreated: (snapshot: PatientVaultSnapshot, id: string) => void;
  readonly onCancel: () => void;
}): JSX.Element {
  const [name, setName] = createSignal('');
  const [avatar, setAvatar] = createSignal<Avatar>();
  const [recordNumber, setRecordNumber] = createSignal('');
  const [birthDate, setBirthDate] = createSignal('');
  const [sex, setSex] = createSignal<PatientProfile['biologicalSex']>();
  const [weight, setWeight] = createSignal('');
  const [height, setHeight] = createSignal('');
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  // The form is a draft until «Создать карточку»: what is typed survives a reload, the sealed copy
  // is its only home, and creating or cancelling is the approval.
  const draft = createCopyDraft(newPatientDrafts, NEW_PATIENT_DRAFT_SCOPE, 'form', (cause) =>
    toast(cause instanceof Error ? cause.message : 'Не удалось сохранить черновик.'),
  );
  let edits = 0;
  const remember = (): void => {
    edits += 1;
    draft.save(
      serializeNewPatientDraft({
        name: name(),
        recordNumber: recordNumber(),
        birthDate: birthDate(),
        sex: sex() ?? '',
        weight: weight(),
        height: height(),
      }),
    );
  };
  onMount(() => {
    const seen = edits;
    void draft
      .read()
      .then((text) => {
        const copy = text === undefined ? undefined : parseNewPatientDraft(text);
        if (!copy || edits !== seen) return;
        setName(copy.name);
        setRecordNumber(copy.recordNumber);
        setBirthDate(copy.birthDate);
        setSex((copy.sex || undefined) as PatientProfile['biologicalSex']);
        setWeight(copy.weight);
        setHeight(copy.height);
      })
      .catch((cause: unknown) =>
        toast(cause instanceof Error ? cause.message : 'Не удалось прочитать черновик.'),
      );
  });
  const cancel = (): void => {
    draft.discard();
    props.onCancel();
  };
  const submit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (busy()) return;
    setError('');
    setBusy(true);
    try {
      let profileInput: CreatePatientProfileInput = {
        displayName: name(),
        localRecordNumber: recordNumber(),
      };
      const selectedBirthDate = birthDate();
      const selectedSex = sex();
      const selectedWeight = weight();
      const selectedHeight = height();
      if (selectedBirthDate) profileInput = { ...profileInput, birthDate: selectedBirthDate };
      if (selectedSex) profileInput = { ...profileInput, biologicalSex: selectedSex };
      if (selectedWeight) profileInput = { ...profileInput, weightKg: Number(selectedWeight) };
      if (selectedHeight) profileInput = { ...profileInput, heightCm: Number(selectedHeight) };
      const selectedAvatar = avatar();
      const created = await createPatientInVault({
        ...profileInput,
        ...(selectedAvatar ? { avatar: selectedAvatar } : {}),
      });
      draft.discard();
      props.onCreated(created.snapshot, created.patientId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать карточку пациента.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section class="patient-workspace__panel paper-card">
      <Heading depth={2}>Новая карточка пациента</Heading>
      <form class="patient-workspace__form" onSubmit={submit}>
        <PatientAvatarPicker
          name={name()}
          value={avatar()}
          onChange={(value) => {
            setAvatar(value);
          }}
        />
        <TextField
          class="patient-workspace__field"
          label="Имя или псевдоним"
          value={name()}
          onInput={(event) => {
            setName(event.currentTarget.value);
            remember();
          }}
          required
        />
        <TextField
          class="patient-workspace__field"
          label="Номер карты (необязательно)"
          value={recordNumber()}
          onInput={(event) => {
            setRecordNumber(event.currentTarget.value);
            remember();
          }}
        />
        <DateField
          class="patient-workspace__field"
          label="Дата рождения"
          value={birthDate()}
          max={todayValue()}
          onChange={(next) => {
            setBirthDate(next);
            remember();
          }}
        />
        <SelectField
          class="patient-workspace__field"
          label="Биологический пол"
          value={sex() ?? ''}
          options={[
            { value: '', label: 'Не указан' },
            ...(['female', 'male', 'intersex', 'unknown'] as const).map((value) => ({
              value,
              label: patientSexLabel(value) ?? value,
            })),
          ]}
          onChange={(event) => {
            setSex((event.currentTarget.value || undefined) as PatientProfile['biologicalSex']);
            remember();
          }}
        />
        <div class="patient-workspace__form-grid">
          <TextField
            class="patient-workspace__field"
            label="Масса, кг"
            type="number"
            min="0"
            step="0.01"
            value={weight()}
            onInput={(event) => {
              setWeight(event.currentTarget.value);
              remember();
            }}
          />
          <TextField
            class="patient-workspace__field"
            label="Рост, см"
            type="number"
            min="0"
            step="0.1"
            value={height()}
            onInput={(event) => {
              setHeight(event.currentTarget.value);
              remember();
            }}
          />
        </div>
        <Show when={error()}>
          <p class="patient-workspace__error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="patient-workspace__actions">
          <Button type="button" variant="quiet" disabled={busy()} onClick={cancel}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" disabled={busy()}>
            {busy() ? 'Создаём…' : 'Создать карточку'}
          </Button>
        </div>
      </form>
    </section>
  );
}

function ManualEventForm(props: {
  readonly patientId: string;
  readonly episodeId: string | undefined;
  readonly onSaved: (snapshot: PatientVaultSnapshot) => void;
  readonly snapshot: PatientVaultSnapshot;
}): JSX.Element {
  const [kind, setKind] = createSignal<'measurement' | 'laboratory' | 'medication'>('measurement');
  const [metricId, setMetricId] = createSignal('body-mass');
  const [label, setLabel] = createSignal('Масса тела');
  const [value, setValue] = createSignal('');
  const [unit, setUnit] = createSignal('кг');
  const [date, setDate] = createSignal(dateInputValue(new Date().toISOString()));
  const [range, setRange] = createSignal('');
  const [medicationKind, setMedicationKind] = createSignal<MedicationEventKind>('start');
  const [medication, setMedication] = createSignal('');
  const [error, setError] = createSignal('');
  const [customMetric, setCustomMetric] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const customMetricChoice = '__custom__';
  const metricChoice = (): string =>
    customMetric() ? customMetricChoice : `${metricId()}:${unit()}`;
  const applyMetricChoice = (choice: string): void => {
    if (choice === customMetricChoice) {
      setCustomMetric(true);
      setMetricId('');
      setLabel('');
      setUnit('');
      return;
    }
    setCustomMetric(false);
    const [nextMetricId, ...unitParts] = choice.split(':');
    const definition = [...PATIENT_METRIC_REGISTRY, ...props.snapshot.metricDefinitions].find(
      (candidate) => candidate.metricId === nextMetricId && candidate.unit === unitParts.join(':'),
    );
    if (!definition) return;
    setMetricId(definition.metricId);
    setLabel(definition.label);
    setUnit(definition.unit);
  };
  const quickMetric = (next: string, nextLabel: string, nextUnit: string): void => {
    setCustomMetric(false);
    setMetricId(next);
    setLabel(nextLabel);
    setUnit(nextUnit);
    setKind('measurement');
  };
  const submit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (busy()) return;
    setError('');
    setBusy(true);
    try {
      const occurredAt = asIsoDate(date());
      const episode = props.episodeId ? { episodeId: props.episodeId } : {};
      const created =
        kind() === 'medication'
          ? createMedicationEvent({
              patientId: props.patientId,
              ...episode,
              occurredAt,
              medicationKind: medicationKind(),
              title: medication(),
            })
          : kind() === 'laboratory'
            ? createLaboratoryEvent({
                patientId: props.patientId,
                ...episode,
                occurredAt,
                metricId: metricId(),
                label: label(),
                value: Number(value()),
                unit: unit(),
                ...(range().trim() ? { reportRange: parseReportRange(range()) } : {}),
              })
            : createManualMeasurementEvent({
                patientId: props.patientId,
                ...episode,
                occurredAt,
                metricId: metricId(),
                label: label(),
                value: Number(value()),
                unit: unit(),
              });
      const next = await updatePatientVault((snapshot) => appendEvent(snapshot, created));
      setValue('');
      props.onSaved(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось записать событие.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="patient-workspace__event-form paper-card" onSubmit={submit}>
      <Heading depth={3}>Быстрая запись</Heading>
      <div class="patient-workspace__quick-actions">
        <Button
          class="patient-workspace__quick-action"
          type="button"
          onClick={() => quickMetric('body-mass', 'Масса тела', 'кг')}
        >
          Масса
        </Button>
        <Button
          class="patient-workspace__quick-action"
          type="button"
          onClick={() => quickMetric('body-height', 'Рост', 'см')}
        >
          Рост
        </Button>
        <Button
          class="patient-workspace__quick-action"
          type="button"
          onClick={() =>
            quickMetric('blood-pressure-systolic', 'Давление: систолическое', 'мм рт. ст.')
          }
        >
          АД верхнее
        </Button>
        <Button
          class="patient-workspace__quick-action"
          type="button"
          onClick={() =>
            quickMetric('blood-pressure-diastolic', 'Давление: диастолическое', 'мм рт. ст.')
          }
        >
          АД нижнее
        </Button>
        <Button
          class="patient-workspace__quick-action"
          type="button"
          onClick={() => quickMetric('pulse', 'Пульс', 'уд/мин')}
        >
          Пульс
        </Button>
      </div>
      <SelectField
        class="patient-workspace__field"
        label="Тип события"
        value={kind()}
        options={[
          { value: 'measurement', label: 'Показатель' },
          { value: 'laboratory', label: 'Лаборатория' },
          { value: 'medication', label: 'Лекарство' },
        ]}
        onChange={(event) =>
          setKind(event.currentTarget.value as 'measurement' | 'laboratory' | 'medication')
        }
      />
      <Show when={kind() !== 'medication'}>
        <div class="patient-workspace__form-grid">
          <SelectField
            class="patient-workspace__field"
            label="Показатель"
            value={metricChoice()}
            options={[
              ...PATIENT_METRIC_REGISTRY.map((definition) => ({
                value: `${definition.metricId}:${definition.unit}`,
                label: `${definition.label} · ${definition.unit}`,
              })),
              ...props.snapshot.metricDefinitions
                .filter((definition) => definition.kind === 'custom')
                .map((definition) => ({
                  value: `${definition.metricId}:${definition.unit}`,
                  label: `${definition.label} · ${definition.unit} · пользовательский`,
                })),
              { value: customMetricChoice, label: 'Создать свой показатель…' },
            ]}
            onChange={(event) => applyMetricChoice(event.currentTarget.value)}
          />
          <Show when={customMetric()}>
            <TextField
              class="patient-workspace__field"
              label="Идентификатор пользовательского ряда"
              value={metricId()}
              onInput={(event) => setMetricId(event.currentTarget.value)}
              required
            />
            <TextField
              class="patient-workspace__field"
              label="Название пользовательского показателя"
              value={label()}
              onInput={(event) => setLabel(event.currentTarget.value)}
              required
            />
            <TextField
              class="patient-workspace__field"
              label="Единица пользовательского показателя"
              value={unit()}
              onInput={(event) => setUnit(event.currentTarget.value)}
              required
            />
          </Show>
          <TextField
            class="patient-workspace__field"
            label="Значение"
            type="number"
            step="any"
            value={value()}
            onInput={(event) => setValue(event.currentTarget.value)}
            required
          />
          <Show when={!customMetric()}>
            <TextField class="patient-workspace__field" label="Единица" value={unit()} readOnly />
          </Show>
        </div>
        <Show when={kind() === 'laboratory'}>
          <TextField
            class="patient-workspace__field"
            label="Референс с бланка"
            value={range()}
            onInput={(event) => setRange(event.currentTarget.value)}
            placeholder="Например: 3,5–5,5 ммоль/л"
          />
        </Show>
      </Show>
      <Show when={kind() === 'medication'}>
        <TextField
          class="patient-workspace__field"
          label="Препарат"
          value={medication()}
          onInput={(event) => setMedication(event.currentTarget.value)}
          required
        />
        <SelectField
          class="patient-workspace__field"
          label="Событие лечения"
          value={medicationKind()}
          options={[
            { value: 'start', label: 'Начало' },
            { value: 'take', label: 'Приём' },
            { value: 'dose-change', label: 'Изменение дозы' },
            { value: 'stop', label: 'Отмена' },
          ]}
          onChange={(event) => setMedicationKind(event.currentTarget.value as MedicationEventKind)}
        />
      </Show>
      <DateField
        class="patient-workspace__field"
        label="Дата"
        value={date()}
        onChange={setDate}
        required
      />
      <Show when={error()}>
        <p class="patient-workspace__error" role="alert">
          {error()}
        </p>
      </Show>
      <Button type="submit" variant="primary" disabled={busy()}>
        {busy() ? 'Записываем…' : 'Записать'}
      </Button>
    </form>
  );
}

function PatientList(props: {
  readonly backLabel?: string;
  readonly snapshot: PatientVaultSnapshot;
  readonly onNavigate: (path: string) => void;
  readonly onExportBackup: () => void;
  readonly onImportBackup: () => void;
  readonly onDeleteAll: () => void;
}): JSX.Element {
  const [query, setQuery] = createSignal('');
  const [headingElement, setHeadingElement] = createSignal<HTMLElement | undefined>();

  useStickySurface(headingElement);

  const visibleProfiles = createMemo(() => {
    const normalizedQuery = query().trim().toLocaleLowerCase('ru-RU');
    if (!normalizedQuery) return props.snapshot.profiles;
    return props.snapshot.profiles.filter((profile) =>
      [
        profile.displayName,
        profile.localRecordNumber,
        profile.birthDate,
        patientSexLabel(profile.biologicalSex),
        profile.summary,
      ]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLocaleLowerCase('ru-RU')
        .includes(normalizedQuery),
    );
  });

  const menuActions: readonly AppContextMenuAction[] = [
    {
      id: 'lock',
      label: 'Заблокировать',
      icon: 'lock',
      onSelect: lockPatientVault,
    },
    {
      id: 'export-backup',
      label: 'Экспорт карточек пациентов',
      icon: 'download',
      onSelect: props.onExportBackup,
    },
    {
      id: 'import-backup',
      label: 'Импорт карточек пациентов',
      icon: 'file-arrow-down',
      onSelect: props.onImportBackup,
    },
    {
      id: 'delete-all',
      label: 'Удалить всё',
      icon: 'trash',
      danger: true,
      onSelect: props.onDeleteAll,
    },
  ];

  return (
    <>
      <Page
        class="patient-workspace__page"
        navigation={
          <NavBack
            class="knowledge-back-button patient-workspace__back-button"
            aria-label={props.backLabel ?? 'Назад к заметкам'}
            onClick={() => navigateBack(notesPath())}
          />
        }
        title={<Heading depth={1}>Пациенты</Heading>}
        help={<PatientStorageHelp />}
        helpTitle="Где хранятся карточки"
        actions={
          <AppContextMenu class="patient-workspace__menu" actions={menuActions} hideButton>
            <Button
              type="button"
              variant="icon"
              class="patient-workspace__menu-button"
              aria-label="Действия с пациентами"
              title="Действия с пациентами"
              onClick={requestContextMenu}
              icon={<AppGlyph name="menu" />}
            />
          </AppContextMenu>
        }
      />
      <div
        ref={setHeadingElement}
        class="patient-workspace__search-chrome sticky-surface route-sticky-chrome route-sticky-chrome--transparent"
      >
        <SearchField
          class="patient-workspace__search route-search"
          id="patient-workspace-search"
          value={query()}
          onInput={setQuery}
          onClear={() => setQuery('')}
          label="Поиск по пациентам"
          hideLabel
          placeholder="Имя, номер карты или дата рождения"
        />
      </div>
      <FloatingActionButton
        class="floating-window-controls__item"
        label="Новый пациент"
        onClick={() => props.onNavigate(notesPatientsPath('new'))}
      />
      <div class="patient-workspace__list">
        <For each={visibleProfiles()}>
          {(profile) => {
            const weight = latestObservation(props.snapshot, profile.id, 'body-mass', 'кг');
            const height = latestObservation(props.snapshot, profile.id, 'body-height', 'см');
            return (
              <button
                type="button"
                class="patient-workspace__patient-card paper-card"
                onClick={() => props.onNavigate(notesPatientsPath(profile.id))}
              >
                <PatientAvatar
                  name={profile.displayName}
                  avatar={profile.avatar}
                  class="patient-workspace__patient-avatar"
                />
                <strong class="patient-workspace__patient-name">{profile.displayName}</strong>
                <small class="patient-workspace__patient-meta">
                  {patientRowSummary(profile.birthDate, todayIso()) ?? 'Дата рождения не указана'}
                  {patientSexLabel(profile.biologicalSex)
                    ? ` · ${patientSexLabel(profile.biologicalSex)}`
                    : ''}
                </small>
                <span class="patient-workspace__patient-measurement">
                  {weight ? `${weight.value} кг` : 'масса —'} ·{' '}
                  {height ? `${height.value} см` : 'рост —'}
                </span>
              </button>
            );
          }}
        </For>
      </div>
      {/* Centred in the empty space under the header (AGENTS.md «Empty states are centred», PERF6). */}
      <Show when={visibleProfiles().length === 0}>
        <EmptyState
          class="patient-workspace__empty"
          glyph={query().trim() ? 'magnifying-glass-plus' : 'users'}
          title={query().trim() ? 'По запросу ничего не найдено' : 'Карточек пока нет'}
          actions={
            <Show when={!query().trim()}>
              <Button
                type="button"
                variant="primary"
                icon={<AppGlyph name="plus" />}
                onClick={() => props.onNavigate(notesPatientsPath('new'))}
              >
                Добавить пациента
              </Button>
            </Show>
          }
        />
      </Show>
    </>
  );
}

type PatientPanel = 'visit' | 'data' | 'diary';

interface PatientAction {
  readonly id: 'visit' | 'data' | 'diary' | 'monitoring' | 'dynamics' | 'form';
  readonly label: string;
  readonly icon: AppGlyphName;
  /** The panel the action opens under the grid; an action without one leaves the card. */
  readonly panel?: PatientPanel;
}

/** The actions on top of a patient card, in order (owner 2026-11-16). */
const PATIENT_ACTIONS: readonly PatientAction[] = [
  { id: 'visit', label: 'Запись, осмотр', icon: 'note-pencil', panel: 'visit' },
  { id: 'data', label: 'Данные для справок', icon: 'file-text', panel: 'data' },
  { id: 'diary', label: 'Назначить дневник', icon: 'calendar-check', panel: 'diary' },
  { id: 'monitoring', label: 'Мониторинг', icon: 'chart-line' },
  { id: 'dynamics', label: 'Динамика', icon: 'graph' },
  { id: 'form', label: 'Заполнить форму', icon: 'file-plus' },
];

function PatientDetail(props: {
  readonly profile: PatientProfile;
  readonly snapshot: PatientVaultSnapshot;
  readonly focusEpisodeId?: string;
  readonly onNavigate: (path: string) => void;
  readonly onSnapshot: (snapshot: PatientVaultSnapshot) => void;
  readonly onExport: (patientId: string) => void;
  readonly onDelete: (patientId: string) => void;
}): JSX.Element {
  // The visit the person picked (several open visits can exist in older data).
  const [pickedEpisodeId, setPickedEpisodeId] = createSignal<string>();
  // One panel open at a time, from the actions on top; all stay mounted, so a draft typed in one
  // survives opening another.
  const [panel, setPanel] = createSignal<PatientPanel>();
  const [busy, setBusy] = createSignal(false);
  const [editingObservationId, setEditingObservationId] = createSignal<string>();
  const [revisionValue, setRevisionValue] = createSignal('');
  const events = createMemo(() =>
    props.snapshot.events
      .filter((event) => event.patientId === props.profile.id)
      .toSorted((left, right) => right.occurredAt.localeCompare(left.occurredAt)),
  );
  const episodes = createMemo(() =>
    props.snapshot.episodes
      .filter((candidate) => candidate.patientId === props.profile.id)
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt)),
  );
  const openEpisodes = createMemo(() =>
    episodes().filter((candidate) => candidate.status === 'open'),
  );
  // Always read from the live snapshot: a visit is never a stale copy taken at selection time.
  const episode = createMemo(
    () => episodes().find((candidate) => candidate.id === pickedEpisodeId()) ?? openEpisodes()[0],
  );
  const selectedEpisode = episode;
  const activeEpisodeId = () => (episode()?.status === 'open' ? episode()?.id : undefined);
  // The visit the note field is bound to: the open visit, picked or newest.
  const noteEpisode = createMemo(() =>
    episode()?.status === 'open' ? episode() : openEpisodes()[0],
  );
  const [noteText, setNoteText] = createSignal(noteEpisode()?.text ?? '');
  const [notePending, setNotePending] = createSignal(false);
  const noteSaver = createVisitNoteSaver({
    patientId: props.profile.id,
    episodeId: () => noteEpisode()?.id,
    onSnapshot: (next) => props.onSnapshot(next),
    onError: (cause) =>
      toast(cause instanceof Error ? cause.message : 'Не удалось сохранить запись осмотра.'),
    onPendingChange: setNotePending,
  });
  // Typed text is never replaced while it waits to be saved; otherwise the field follows the vault
  // (another visit picked, a copy recovered after a reload).
  createEffect(() => {
    const stored = noteEpisode()?.text ?? '';
    if (!notePending()) setNoteText(stored);
  });
  // Leaving the card saves what is typed; the write-ahead copy covers a closed page.
  onCleanup(() => {
    void noteSaver.flush();
    noteSaver.dispose();
  });
  createEffect(() => {
    const targetId = props.focusEpisodeId;
    if (!targetId) return;
    const target = episodes().find((candidate) => candidate.id === targetId);
    if (!target) return;
    setPickedEpisodeId(target.id);
    // The visit lives in the «Запись, осмотр» panel: an address that names a visit opens it.
    setPanel('visit');
    queueMicrotask(() => {
      document.getElementById(target.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
  const pickEpisode = async (episodeId: string): Promise<void> => {
    // The note typed so far belongs to the visit it was typed in.
    await noteSaver.flush();
    setPickedEpisodeId(episodeId);
  };
  /** «Создать осмотр»: one open visit per patient, so a second tap opens the existing one. */
  const createEpisode = async (): Promise<void> => {
    if (busy()) return;
    setBusy(true);
    try {
      await noteSaver.flush();
      const next = await saveVisitNote({
        patientId: props.profile.id,
        ...(noteEpisode() ? { episodeId: (noteEpisode() as ClinicalEpisode).id } : {}),
        text: noteText(),
        create: true,
      });
      props.onSnapshot(next);
      setPickedEpisodeId(undefined);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : 'Не удалось создать осмотр.');
    } finally {
      setBusy(false);
    }
  };
  const closeEpisode = async (episodeId: string): Promise<void> => {
    if (busy()) return;
    setBusy(true);
    try {
      // The closing must see the final note text.
      await noteSaver.flush();
      const next = await updatePatientVault((snapshot) =>
        closeClinicalEpisode(snapshot, episodeId),
      );
      if (pickedEpisodeId() === episodeId) setPickedEpisodeId(undefined);
      props.onSnapshot(next);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : 'Не удалось закрыть осмотр.');
    } finally {
      setBusy(false);
    }
  };
  const startObservationRevision = (observation: PatientObservation): void => {
    if (busy()) return;
    setEditingObservationId(observation.id);
    setRevisionValue(String(observation.value));
  };
  const cancelObservationRevision = (): void => {
    setEditingObservationId(undefined);
    setRevisionValue('');
  };
  const reviseObservation = async (observation: PatientObservation): Promise<void> => {
    if (busy()) return;
    const value = Number(revisionValue());
    if (!Number.isFinite(value)) {
      toast('Введите конечное числовое значение.');
      return;
    }
    setBusy(true);
    try {
      const next = await updatePatientVault((snapshot) =>
        reviseManualObservation(snapshot, observation.id, { value }),
      );
      cancelObservationRevision();
      props.onSnapshot(next);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : 'Не удалось сохранить исправление.');
    } finally {
      setBusy(false);
    }
  };
  const runAction = (action: PatientAction): void => {
    if (action.panel) {
      setPanel((current) => (current === action.panel ? undefined : action.panel));
      return;
    }
    if (action.id === 'monitoring') props.onNavigate(diariesPath());
    else if (action.id === 'dynamics') props.onNavigate(notesPatientsPath(props.profile.id, true));
    else if (action.id === 'form') {
      props.onNavigate(
        notesFormsPath(undefined, {
          patientId: props.profile.id,
          ...(episode() ? { episodeId: (episode() as ClinicalEpisode).id } : {}),
        }),
      );
    }
  };
  const recordings = useConversationRecordings();
  const log = createMemo(() =>
    patientLogEntries(props.profile.id, props.snapshot.events, recordings()),
  );
  const cardMenuActions: readonly AppContextMenuAction[] = [
    {
      id: 'export',
      label: 'Экспорт карточки',
      icon: 'download',
      onSelect: () => props.onExport(props.profile.id),
    },
    { id: 'lock', label: 'Заблокировать', icon: 'lock', onSelect: lockPatientVault },
    {
      id: 'delete',
      label: 'Удалить карточку',
      icon: 'trash',
      danger: true,
      onSelect: () => props.onDelete(props.profile.id),
    },
  ];
  return (
    <>
      <Page
        hero={PAGE_HEROES.patients}
        class="patient-card__page"
        navigation={
          <NavBack
            class="knowledge-back-button"
            aria-label="Назад"
            onClick={() => navigateBack(notesPatientsPath())}
          />
        }
        title={
          <div class="patient-card__identity">
            <PatientAvatarPicker
              name={props.profile.displayName}
              value={props.profile.avatar}
              onChange={async (avatar) => {
                const snapshot = await updatePatientVault((current) => ({
                  ...current,
                  profiles: current.profiles.map((profile) => {
                    if (profile.id !== props.profile.id) return profile;
                    const { avatar: _previous, ...rest } = profile;
                    return {
                      ...rest,
                      ...(avatar ? { avatar } : {}),
                      updatedAt: new Date().toISOString(),
                    };
                  }),
                }));
                props.onSnapshot(snapshot);
              }}
            />
            <Heading depth={1} class="patient-card__name">
              {props.profile.displayName}
            </Heading>
          </div>
        }
        description={[
          patientRowSummary(props.profile.birthDate, todayIso()) ?? 'Дата рождения не указана',
          patientSexLabel(props.profile.biologicalSex),
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <AppContextMenu class="patient-card__menu" actions={cardMenuActions} hideButton>
            <Button
              type="button"
              variant="icon"
              class="patient-card__action"
              aria-label="Действия с карточкой"
              title="Действия с карточкой"
              onClick={requestContextMenu}
              icon={<AppGlyph name="dots-three" />}
            />
          </AppContextMenu>
        }
      />
      <nav class="patient-actions" aria-label="Действия с пациентом">
        <For each={PATIENT_ACTIONS}>
          {(action) => (
            <button
              type="button"
              class="patient-actions__tile"
              classList={{
                'patient-actions__tile--open':
                  action.panel !== undefined && panel() === action.panel,
              }}
              data-testid={`patient-action-${action.id}`}
              aria-pressed={action.panel ? panel() === action.panel : undefined}
              onClick={() => runAction(action)}
            >
              <span class="patient-actions__icon" aria-hidden="true">
                <AppGlyph name={action.icon} class="patient-actions__glyph" />
              </span>
              <span class="patient-actions__label">{action.label}</span>
            </button>
          )}
        </For>
      </nav>
      <div
        class="patient-card__panel"
        classList={{ 'patient-card__panel--hidden': panel() !== 'data' }}
      >
        <PatientFormData profile={props.profile} onSnapshot={props.onSnapshot} defaultOpen />
      </div>
      <div
        class="patient-card__panel"
        classList={{ 'patient-card__panel--hidden': panel() !== 'diary' }}
      >
        <PatientDiaryPanel
          patientId={props.profile.id}
          episodeId={activeEpisodeId()}
          onSaved={props.onSnapshot}
        />
      </div>
      <div
        class="patient-card__panel"
        classList={{ 'patient-card__panel--hidden': panel() !== 'visit' }}
      >
        <section class="patient-workspace__panel paper-card">
          <Heading depth={2}>Осмотр</Heading>
          <Show when={episodes().length > 0}>
            <div class="patient-workspace__episode-list">
              <For each={episodes()}>
                {(candidate) => (
                  <div
                    id={candidate.id}
                    class="patient-workspace__episode"
                    classList={{
                      'patient-workspace__episode--active': episode()?.id === candidate.id,
                    }}
                  >
                    <div class="patient-workspace__episode-head">
                      <span class="patient-workspace__episode-title">
                        {candidate.title} · {formatDate(candidate.startedAt)}
                      </span>
                      <span
                        class="patient-workspace__episode-status"
                        classList={{
                          'patient-workspace__episode-status--open': candidate.status === 'open',
                        }}
                      >
                        {candidate.status === 'open' ? 'Открыт' : 'Закрыт'}
                      </span>
                      <Show when={candidate.status === 'open'}>
                        <span class="patient-workspace__episode-actions">
                          <Show when={openEpisodes().length > 1 && episode()?.id !== candidate.id}>
                            <Button
                              type="button"
                              variant="icon"
                              class="patient-workspace__episode-action"
                              aria-label="Выбрать для записи"
                              title="Выбрать для записи"
                              disabled={busy()}
                              icon={<AppGlyph name="check" />}
                              onClick={() => void pickEpisode(candidate.id)}
                            />
                          </Show>
                          <Button
                            type="button"
                            variant="icon"
                            class="patient-workspace__episode-action"
                            aria-label="Закрыть"
                            title="Закрыть осмотр"
                            disabled={busy()}
                            icon={<AppGlyph name="close" />}
                            onClick={() => void closeEpisode(candidate.id)}
                          />
                        </span>
                      </Show>
                    </div>
                    <Show when={candidate.text.trim() && candidate.id !== noteEpisode()?.id}>
                      <p class="patient-workspace__episode-text">{candidate.text}</p>
                    </Show>
                  </div>
                )}
              </For>
            </div>
          </Show>
          <Show when={selectedEpisode()}>
            {(selected) => (
              <EpisodeDiagnosisEditor episode={selected()} onSnapshot={props.onSnapshot} />
            )}
          </Show>
          <TextArea
            class="patient-workspace__field"
            label="Краткая запись осмотра"
            hideLabel
            value={noteText()}
            onInput={(event) => {
              setNoteText(event.currentTarget.value);
              noteSaver.edit(event.currentTarget.value);
            }}
            onBlur={() => {
              // With no visit yet, leaving the field must not swap the button away mid-tap.
              if (noteEpisode()) void noteSaver.flush();
            }}
            placeholder="Краткая запись осмотра"
            rows={3}
          />
          <div class="patient-workspace__actions">
            <Show when={!noteEpisode()}>
              <Button
                type="button"
                variant="primary"
                disabled={busy()}
                onClick={() => void createEpisode()}
              >
                {busy() ? 'Сохраняем…' : 'Создать осмотр'}
              </Button>
            </Show>
            <Show when={episode()}>
              <small class="patient-workspace__event-text">
                Текущий осмотр {episode()?.status === 'open' ? 'открыт' : 'закрыт'}:{' '}
                {formatDate(episode()?.startedAt ?? '')}
              </small>
            </Show>
          </div>
        </section>
        <ManualEventForm
          patientId={props.profile.id}
          episodeId={activeEpisodeId()}
          snapshot={props.snapshot}
          onSaved={props.onSnapshot}
        />
        <VisitRecorder
          patientId={props.profile.id}
          episodeId={activeEpisodeId()}
          onSaved={props.onSnapshot}
        />
      </div>
      <section class="patient-workspace__timeline">
        <div class="patient-workspace__timeline-head">
          <Heading depth={2} class="patient-workspace__section-title">
            События
          </Heading>
          <Show when={log().length > 0}>
            <span class="patient-workspace__timeline-count">{log().length}</span>
          </Show>
        </div>
        <Show
          when={log().length > 0}
          fallback={
            <EmptyState
              glyph="calendar"
              class="patient-workspace__events-empty"
              title="Событий пока нет"
              text="Запишите осмотр, измерение или подключите дневник пациента — история появится здесь."
              actions={
                <Button
                  type="button"
                  variant="primary"
                  icon={<AppGlyph name="note-pencil" />}
                  onClick={() => setPanel('visit')}
                >
                  Записать осмотр
                </Button>
              }
            />
          }
        >
          <For each={log()}>
            {(entry) => (
              <Show
                when={entry.kind === 'recording' ? entry : undefined}
                fallback={((event: PatientEvent) => (
                  <article
                    id={event.id}
                    class="patient-workspace__event paper-card"
                    data-episode-id={event.episodeId ?? ''}
                  >
                    <time class="patient-workspace__event-time">
                      {formatDateTime(event.occurredAt)}
                    </time>
                    <strong class="patient-workspace__event-title">{event.title}</strong>
                    <Show when={eventLogDetail(event.title, eventDescription(event))}>
                      {(detail) => (
                        <span class="patient-workspace__event-description">{detail()}</span>
                      )}
                    </Show>
                    <Show when={eventLogText(event.text)}>
                      {(text) => <EventLogText text={text()} />}
                    </Show>
                    <For each={event.observations}>
                      {(observation) => (
                        <>
                          <small class="patient-workspace__event-observation">
                            {observation.value} {observation.unit}
                            {observation.evaluation?.verdict
                              ? ` · ${observation.evaluation.verdict.title}`
                              : ''}
                          </small>
                          <Show
                            when={
                              !event.supersededBy &&
                              (event.kind === 'manual-measurement' ||
                                event.kind === 'laboratory-result')
                            }
                          >
                            <Show
                              when={editingObservationId() === observation.id}
                              fallback={
                                <Button
                                  type="button"
                                  class="patient-workspace__event-action"
                                  disabled={busy()}
                                  onClick={() => startObservationRevision(observation)}
                                >
                                  Исправить значение
                                </Button>
                              }
                            >
                              <div class="patient-workspace__event-revision">
                                <TextField
                                  class="patient-workspace__event-revision-label"
                                  label="Новое значение"
                                  type="number"
                                  step="any"
                                  value={revisionValue()}
                                  onInput={(inputEvent) =>
                                    setRevisionValue(inputEvent.currentTarget.value)
                                  }
                                />
                                <div class="patient-workspace__event-revision-actions">
                                  <Button
                                    type="button"
                                    class="patient-workspace__event-action"
                                    disabled={busy()}
                                    onClick={() => void reviseObservation(observation)}
                                  >
                                    {busy() ? 'Сохраняем…' : 'Сохранить исправление'}
                                  </Button>
                                  <Button
                                    type="button"
                                    class="patient-workspace__event-action"
                                    disabled={busy()}
                                    onClick={cancelObservationRevision}
                                  >
                                    Отмена
                                  </Button>
                                </div>
                              </div>
                            </Show>
                          </Show>
                        </>
                      )}
                    </For>
                    <Show when={event.supersededBy}>
                      <small class="patient-workspace__event-revision-status">
                        Заменено исправлением.
                      </small>
                    </Show>
                  </article>
                ))((entry as Extract<PatientLogEntry, { kind: 'event' }>).event)}
              >
                {(recorded) => (
                  <article
                    id={recorded().event?.id ?? recorded().id}
                    class="patient-workspace__event patient-workspace__event--recording paper-card"
                    data-testid="patient-log-recording"
                  >
                    <button
                      type="button"
                      class="patient-log-recording"
                      data-testid="conversation-recording-row"
                      aria-label={`Запись беседы ${formatDateTime(recorded().at)}, ${formatRecordingDuration(recorded().recording.durationMs)}`}
                      onClick={() => conversationSession.openFinished(recorded().recording)}
                    >
                      <span class="patient-log-recording__icon" aria-hidden="true">
                        <AppGlyph name="waveform" class="patient-log-recording__glyph" />
                      </span>
                      <span class="patient-log-recording__body">
                        <strong class="patient-log-recording__title">Запись беседы</strong>
                        <time class="patient-log-recording__time">
                          {formatDateTime(recorded().at)}
                        </time>
                      </span>
                      <span class="patient-log-recording__duration">
                        {formatRecordingDuration(recorded().recording.durationMs)}
                      </span>
                      <AppGlyph name="play-fill" class="patient-log-recording__play" />
                    </button>
                    <Show when={eventLogText(recorded().event?.text)}>
                      {(text) => <EventLogText text={text()} />}
                    </Show>
                  </article>
                )}
              </Show>
            )}
          </For>
        </Show>
      </section>
    </>
  );
}

/** An event's text: four lines, the rest behind «Показать полностью» when that hides enough. */
function EventLogText(props: { readonly text: string }): JSX.Element {
  const [element, setElement] = createSignal<HTMLParagraphElement>();
  const clamp = createLineClamp({ element, visibleLines: 4, track: () => props.text });
  return (
    <>
      <p
        ref={setElement}
        class="patient-workspace__event-text"
        classList={{ 'patient-workspace__event-text--clamped': clamp.folded() }}
      >
        {props.text}
      </p>
      <Show when={clamp.foldable()}>
        <Button
          type="button"
          class="patient-workspace__event-action"
          onClick={() => clamp.toggle()}
        >
          {clamp.folded() ? 'Показать полностью' : 'Свернуть'}
        </Button>
      </Show>
    </>
  );
}

function DynamicsView(props: {
  readonly profile: PatientProfile;
  readonly snapshot: PatientVaultSnapshot;
  readonly onNavigate: (path: string) => void;
  readonly onOpenEpisode: (episodeId: string) => void;
}): JSX.Element {
  const series = createMemo(() => buildDynamics(props.snapshot, props.profile.id));
  const groups = createMemo(() => buildDynamicsGroups(props.snapshot, props.profile.id));
  const medicationTimeline = createMemo(() =>
    buildMedicationTimeline(props.snapshot, props.profile.id),
  );
  const [hidden, setHidden] = createSignal<ReadonlySet<string>>(new Set());
  const [selectedSource, setSelectedSource] = createSignal<PatientObservation>();
  const updateHidden = (key: string, current: ReadonlySet<string>): ReadonlySet<string> => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };
  const toggle = (key: string): void => {
    setHidden(updateHidden(key, hidden()));
  };
  const patientEvents = createMemo(() =>
    props.snapshot.events
      .filter((event) => event.patientId === props.profile.id)
      .toSorted((left, right) => left.occurredAt.localeCompare(right.occurredAt)),
  );
  const selectedEvent = createMemo(() => {
    const observation = selectedSource();
    return observation
      ? props.snapshot.events.find((event) => event.id === observation.eventId)
      : undefined;
  });
  const selectedEpisode = createMemo(() => {
    const event = selectedEvent();
    return event?.episodeId
      ? props.snapshot.episodes.find((episode) => episode.id === event.episodeId)
      : undefined;
  });
  const selectedSourceLinks = createMemo(() => selectedSource()?.evaluation?.sourceLinks ?? []);
  const scrollTo = (id: string): void => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return (
    <>
      <Page
        hero={PAGE_HEROES.patients}
        navigation={
          <NavBack
            class="knowledge-back-button"
            aria-label="К карточке пациента"
            title={props.profile.displayName}
            onClick={() => navigateBack(notesPatientsPath(props.profile.id))}
          />
        }
        title={<Heading depth={1}>Динамика</Heading>}
        description={props.profile.displayName}
        help={<p>Ряды разделены по показателю, единице, инструменту и методике.</p>}
        helpTitle="Как читать ряды"
        actions={
          <Button
            type="button"
            variant="icon"
            class="patient-card__action"
            aria-label="Заблокировать"
            title="Заблокировать"
            icon={<AppGlyph name="lock" />}
            onClick={lockPatientVault}
          />
        }
      />
      <section class="patient-workspace__sources paper-card">
        <span class="patient-workspace__sources-label">Источники рядов</span>
        <div class="patient-workspace__sources-list">
          <For each={series()}>
            {(item) => (
              <button
                class="patient-workspace__source"
                type="button"
                aria-pressed={!hidden().has(item.key)}
                classList={{ 'patient-workspace__source--hidden': hidden().has(item.key) }}
                onClick={() => {
                  toggle(item.key);
                  setSelectedSource(item.observations[0]);
                }}
              >
                {patientMetricLabel(item.metricId)} · {item.unit} · {item.method}
              </button>
            )}
          </For>
        </div>
      </section>
      <Show when={selectedSource()}>
        {(observation) => (
          <section class="patient-workspace__source-details paper-card">
            <strong class="patient-workspace__source-details-title">Источник наблюдения</strong>
            <span class="patient-workspace__source-details-text">
              {observationSourceLabel(observation().source)}
            </span>
            <Show when={selectedEvent()}>
              {(event) => (
                <span class="patient-workspace__source-details-text">
                  Результат: {event().title} · {formatDateTime(event().occurredAt)}
                </span>
              )}
            </Show>
            <Show when={selectedEpisode()}>
              {(episode) => (
                <span class="patient-workspace__source-details-text">
                  Осмотр: {episode().title} · {episode().status === 'open' ? 'открыт' : 'закрыт'}
                </span>
              )}
            </Show>
            <Show when={observationToolVersion(observation())}>
              <small class="patient-workspace__source-details-text">
                Версия инструмента: {observationToolVersion(observation())}
              </small>
            </Show>
            <button
              class="patient-workspace__source-details-link"
              type="button"
              onClick={() => scrollTo(observation().eventId)}
            >
              Открыть событие
            </button>
            <Show when={selectedEpisode()}>
              {(episode) => (
                <button
                  class="patient-workspace__source-details-link"
                  type="button"
                  onClick={() => props.onOpenEpisode(episode().id)}
                >
                  Открыть осмотр
                </button>
              )}
            </Show>
            <Show when={selectedSourceLinks().length > 0}>
              <div class="patient-workspace__source-details-methodology">
                <span class="patient-workspace__source-details-text">Методика:</span>
                <For each={selectedSourceLinks()}>
                  {(source) => {
                    const sourceUrl = source.url && isHttpUrl(source.url) ? source.url : undefined;
                    return (
                      <Show
                        when={sourceUrl ?? source.documentId}
                        fallback={
                          <span class="patient-workspace__source-details-text">{source.title}</span>
                        }
                      >
                        <Show
                          when={sourceUrl}
                          fallback={
                            <button
                              class="patient-workspace__source-details-link"
                              type="button"
                              onClick={() => {
                                if (source.documentId) openDocumentOverlay(source.documentId);
                              }}
                            >
                              {source.title}
                            </button>
                          }
                        >
                          {(url) => (
                            <a
                              class="patient-workspace__source-details-link"
                              href={url()}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {source.title}
                            </a>
                          )}
                        </Show>
                      </Show>
                    );
                  }}
                </For>
              </div>
            </Show>
          </section>
        )}
      </Show>
      <div class="patient-dynamics">
        <For each={groups()}>
          {(group) => (
            <section
              class="patient-dynamics__series paper-card"
              classList={{
                'patient-dynamics__series--hidden': group.series.every((item) =>
                  hidden().has(item.key),
                ),
              }}
            >
              <header class="patient-dynamics__header">
                <div class="patient-dynamics__heading">
                  <Heading depth={2} class="patient-dynamics__series-title">
                    {patientMetricLabel(group.metricId)}
                  </Heading>
                  <small class="patient-dynamics__meta">
                    {group.unit} · {group.series.map((item) => item.method).join(' · ')}
                  </small>
                </div>
                <button
                  class="patient-dynamics__toggle"
                  type="button"
                  onClick={() => {
                    for (const item of group.series) toggle(item.key);
                  }}
                >
                  {group.series.every((item) => hidden().has(item.key)) ? 'Показать' : 'Скрыть'}
                </button>
              </header>
              <div class="patient-dynamics-chart">
                <DynamicsChart group={group} hidden={hidden()} />
              </div>
              <table class="patient-dynamics__table">
                <caption class="patient-dynamics__caption">Наблюдения</caption>
                <thead class="patient-dynamics__table-head">
                  <tr class="patient-dynamics__table-row">
                    <th class="patient-dynamics__table-cell" scope="col">
                      Дата
                    </th>
                    <th class="patient-dynamics__table-cell" scope="col">
                      Значение
                    </th>
                    <th class="patient-dynamics__table-cell" scope="col">
                      Оценка
                    </th>
                  </tr>
                </thead>
                <tbody class="patient-dynamics__table-body">
                  <For each={group.series.flatMap((item) => item.observations)}>
                    {(observation) => (
                      <tr class="patient-dynamics__table-row">
                        <td class="patient-dynamics__table-cell">
                          {formatDateTime(observation.observedAt)}
                        </td>
                        <td class="patient-dynamics__table-cell">
                          {observation.value} {observation.unit}
                        </td>
                        <td class="patient-dynamics__table-cell">
                          {observation.evaluation?.verdict?.title ?? '—'}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </section>
          )}
        </For>
      </div>
      <Show when={medicationTimeline().length > 0}>
        <section class="patient-dynamics__medication paper-card">
          <Heading depth={2} class="patient-workspace__section-title">
            Лекарственные интервалы и маркеры
          </Heading>
          <For each={medicationTimeline()}>
            {(medication) => (
              <article class="patient-dynamics__medication-item">
                <strong class="patient-dynamics__medication-title">{medication.title}</strong>
                <span class="patient-dynamics__medication-interval">
                  Интервал:{' '}
                  {medication.startedAt ? formatDateTime(medication.startedAt) : 'не указан'}
                  {' — '}
                  {medication.stoppedAt ? formatDateTime(medication.stoppedAt) : 'продолжается'}
                </span>
                <div class="patient-dynamics__medication-markers">
                  <For each={medication.events}>
                    {(event) => (
                      <button
                        class="patient-dynamics__medication-marker"
                        type="button"
                        onClick={() => scrollTo(event.id)}
                      >
                        {eventDescription(event)} · {formatDateTime(event.occurredAt)}
                      </button>
                    )}
                  </For>
                </div>
              </article>
            )}
          </For>
        </section>
      </Show>
      <section class="patient-workspace__timeline">
        <Heading depth={2} class="patient-workspace__section-title">
          Хронология лечения и записей
        </Heading>
        <For each={patientEvents()}>
          {(event) => (
            <article id={event.id} class="patient-workspace__event paper-card">
              <time class="patient-workspace__event-time">{formatDateTime(event.occurredAt)}</time>
              <strong class="patient-workspace__event-title">{event.title}</strong>
              <span class="patient-workspace__event-description">{eventDescription(event)}</span>
              <Show when={event.text}>
                <small class="patient-workspace__event-text">{event.text}</small>
              </Show>
            </article>
          )}
        </For>
      </section>
    </>
  );
}

/** Recovery must never hide the vault: a failure is shown and the vault is read as it is. */
function recoverNotes(): Promise<PatientVaultSnapshot | undefined> {
  return recoverPatientDrafts().catch((cause: unknown) => {
    toast(cause instanceof Error ? cause.message : 'Не удалось восстановить введённый текст.');
    return undefined;
  });
}

export function PatientWorkspace(props: PatientWorkspaceProps): JSX.Element {
  const [snapshot, setSnapshot] = createSignal<PatientVaultSnapshot>();
  const [error, setError] = createSignal('');
  let vaultReadRequest = 0;
  let importBackupInput: HTMLInputElement | undefined;
  const routePatientId = () =>
    props.route.kind === 'patient' || props.route.kind === 'patient-dynamics'
      ? props.route.patientId
      : null;
  onMount(() => {
    const refreshVault = (): void => {
      const request = ++vaultReadRequest;
      if (!isPatientVaultUnlocked()) {
        setSnapshot(undefined);
        acknowledgePatientVaultUiCleared();
        return;
      }
      // A note typed just before the last reload is applied first, then the vault is read.
      void recoverNotes()
        .then((recovered) => recovered ?? readPatientVault())
        .then((next) => {
          if (request === vaultReadRequest && isPatientVaultUnlocked()) setSnapshot(next);
        })
        .catch(() => {
          if (request === vaultReadRequest && isPatientVaultUnlocked()) setSnapshot(undefined);
        });
    };
    window.addEventListener(PATIENT_VAULT_EVENT, refreshVault);
    window.addEventListener(PATIENT_VAULT_LOCK_EVENT, refreshVault);
    onCleanup(() => {
      window.removeEventListener(PATIENT_VAULT_EVENT, refreshVault);
      window.removeEventListener(PATIENT_VAULT_LOCK_EVENT, refreshVault);
    });
    refreshVault();
  });
  createEffect(() => {
    if (!isPatientVaultUnlocked()) setSnapshot(undefined);
  });
  const unlocked = (): boolean => snapshot() !== undefined && isPatientVaultUnlocked();
  const selectedProfile = createMemo(() => {
    const id = routePatientId();
    return id ? snapshot()?.profiles.find((profile) => profile.id === id) : undefined;
  });
  const onUnlocked = (next: PatientVaultSnapshot): void => {
    vaultReadRequest += 1;
    setSnapshot(next);
    setError('');
    // Typed text kept aside by an earlier session joins the unlocked vault.
    void recoverNotes().then((recovered) => {
      if (recovered && isPatientVaultUnlocked()) setSnapshot(recovered);
    });
  };
  const onSnapshot = (next: PatientVaultSnapshot): void => {
    setSnapshot(next);
  };
  const importBackupFile = async (file: File): Promise<void> => {
    try {
      if (file.size > 128 * 1024 * 1024) {
        throw new Error('Файл резервной копии больше 128 МБ.');
      }
      if (
        !window.confirm(
          'Импорт заменит текущие карточки пациентов, осмотры, события и файлы этого раздела. ' +
            'Личные заметки, голосовые вложения и их расшифровки в этот backup не входят и не изменятся. ' +
            'Продолжить?',
        )
      ) {
        return;
      }
      const raw = await file.text();
      await importPatientVaultBackup(JSON.parse(raw) as unknown);
      const request = ++vaultReadRequest;
      const next = await readPatientVault();
      if (request === vaultReadRequest && isPatientVaultUnlocked()) setSnapshot(next);
      toast('Карточки пациентов и файлы этого раздела импортированы.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Не удалось импортировать резервную копию.',
      );
    }
  };
  const requestImportBackup = (): void => {
    if (!importBackupInput) return;
    importBackupInput.value = '';
    importBackupInput.click();
  };
  const exportBackup = async (): Promise<void> => {
    if (
      !window.confirm(
        'Backup содержит карточки пациентов, осмотры, события и файлы этого раздела без шифрования. ' +
          'Личные заметки, голосовые вложения и расшифровки в него не входят. Продолжить?',
      )
    )
      return;
    try {
      const backup = await exportPatientVaultBackup();
      const date = new Date().toISOString().slice(0, 10);
      downloadJsonFile(backup, `MiniMed — пациенты — ${date}.json`);
      toast('Карточки пациентов и файлы этого раздела сохранены в незашифрованный JSON.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Не удалось экспортировать резервную копию.',
      );
    }
  };
  const exportPatient = async (patientId: string): Promise<void> => {
    if (
      !window.confirm(
        'Экспорт содержит карточку пациента, её осмотры, события и файлы этого раздела без шифрования. ' +
          'Личные заметки, голосовые вложения и расшифровки не входят. Продолжить?',
      )
    )
      return;
    try {
      const backup = await exportPatientVaultBackup(patientId);
      const profile = snapshot()?.profiles.find((candidate) => candidate.id === patientId);
      const date = new Date().toISOString().slice(0, 10);
      const name = safeExportFilePart(profile?.displayName ?? patientId);
      downloadJsonFile(backup, `MiniMed — ${name} — ${date}.json`);
      toast('Карточка пациента и её файлы сохранены в незашифрованный JSON.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось экспортировать карточку.');
    }
  };
  const deleteAllPatients = async (): Promise<void> => {
    if (!window.confirm('Удалить все карточки пациентов и локальные файлы?')) return;
    try {
      await deletePatientVault();
      setSnapshot(undefined);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : 'Не удалось удалить карточки пациентов.');
    }
  };
  const deletePatient = async (patientId: string): Promise<void> => {
    if (
      !window.confirm(
        'Удалить карточку пациента, её осмотры и события? Отменить это действие нельзя.',
      )
    )
      return;
    try {
      await deletePatientFromVault(patientId);
      const request = ++vaultReadRequest;
      const next = await readPatientVault();
      if (request === vaultReadRequest && isPatientVaultUnlocked()) setSnapshot(next);
      props.onNavigate(notesPatientsPath());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить карточку пациента.');
    }
  };
  return (
    <section class="patient-workspace" aria-label="Карточки пациентов">
      <input
        ref={(element) => {
          importBackupInput = element;
        }}
        class="visually-hidden"
        type="file"
        accept="application/json,.json"
        aria-label="Импорт резервной копии пациентов"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void importBackupFile(file);
        }}
      />
      <Show
        when={!unlocked()}
        fallback={
          <>
            <Show when={props.route.kind === 'patients'}>
              <PatientList
                backLabel={props.backLabel ?? 'Назад к заметкам'}
                snapshot={snapshot() ?? emptyPatientVaultSnapshot()}
                onNavigate={props.onNavigate}
                onExportBackup={() => void exportBackup()}
                onImportBackup={requestImportBackup}
                onDeleteAll={() => void deleteAllPatients()}
              />
            </Show>
            <Show when={props.route.kind === 'new-patient'}>
              <NewPatientForm
                onCreated={(next, id) => {
                  setSnapshot(next);
                  // The card takes the form's place: back from it is the list, not the used form.
                  replaceRoute(notesPatientsPath(id));
                }}
                onCancel={() => navigateBack(notesPatientsPath())}
              />
            </Show>
            <Show when={props.route.kind === 'patient' || props.route.kind === 'patient-dynamics'}>
              <Show
                when={selectedProfile()}
                fallback={
                  <p class="patient-workspace__error" role="alert">
                    Пациент не найден.
                  </p>
                }
              >
                {(profile) => (
                  <Show
                    when={props.route.kind === 'patient'}
                    fallback={
                      <DynamicsView
                        profile={profile()}
                        snapshot={snapshot() ?? emptyPatientVaultSnapshot()}
                        onNavigate={props.onNavigate}
                        onOpenEpisode={(episodeId) =>
                          props.onNavigate(notesPatientsPath(profile().id, false, episodeId))
                        }
                      />
                    }
                  >
                    {/* Autosaved drafts are bound to one patient: another patient is a new card. */}
                    <Show when={profile().id} keyed>
                      <PatientDetail
                        profile={profile()}
                        snapshot={snapshot() ?? emptyPatientVaultSnapshot()}
                        {...(props.route.kind === 'patient' && props.route.episodeId
                          ? { focusEpisodeId: props.route.episodeId }
                          : {})}
                        onNavigate={props.onNavigate}
                        onSnapshot={onSnapshot}
                        onExport={(patientId) => void exportPatient(patientId)}
                        onDelete={(patientId) => void deletePatient(patientId)}
                      />
                    </Show>
                  </Show>
                )}
              </Show>
            </Show>
          </>
        }
      >
        {/* Placeholder rows while the vault opens; a choice, when needed, is a dialog on top. */}
        <div class="patient-workspace__locked-list" aria-hidden="true">
          <For each={[0, 1, 2]}>
            {() => <div class="patient-workspace__locked-row paper-card" />}
          </For>
        </div>
        <PatientVaultUnlock
          onUnlocked={onUnlocked}
          dialog={{
            title: 'Пациенты',
            onClose: () => {
              window.location.hash = '#/notes';
            },
          }}
        />
        <Show when={error()}>
          <p class="patient-workspace__error" role="alert">
            {error()}
          </p>
        </Show>
      </Show>
    </section>
  );
}
