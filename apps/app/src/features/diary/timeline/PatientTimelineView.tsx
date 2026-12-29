import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { OverlayDialog } from '@/components/OverlayDialog';
import { addDays, dayKey, doseValue } from '@/features/diary/diary-care';
import {
  DIARY_MEAL_LABEL,
  type DiaryEntry,
  type DiaryResults,
  describeDiaryEntry,
} from '@/features/diary/diary-model';
import { diaryPrintHtml, printHtmlInFrame } from '@/features/diary/diary-print';
import {
  buildPkTimeline,
  interpolateTrackLevel,
  PK_PHASE_LABEL,
} from '@/features/diary/pk/pk-engine';
import {
  evaluateTimelineInteractions,
  type TimelineCypModulation,
  type TimelinePdOverlap,
} from '@/features/diary/pk/pk-timeline-interactions';
import {
  buildDrugCorrelationOverviews,
  buildTimelineVitalsTrace,
  hrAtTimestamp,
  summarizeTimelinePhaseVitals,
} from '@/features/diary/pk/pk-vitals-correlation';
import { TimelineChart } from '@/features/diary/timeline/TimelineChart';
import {
  buildTimelineMarkdownReport,
  buildTimelinePrintHtml,
} from '@/features/diary/timeline/timeline-export';
import '@/features/diary/timeline/patient-timeline.css';

export interface PatientTimelineViewProps {
  readonly results: DiaryResults;
  readonly patientLabel?: string | undefined;
  readonly initialDay?: string | undefined;
  readonly canEdit?: boolean | undefined;
  readonly onCorrectEntry?: ((entry: DiaryEntry) => void) | undefined;
  readonly onEditDay?: ((day: string) => void) | undefined;
}

type SpanHours = 24 | 48;

interface ChronologicalItem {
  readonly id: string;
  readonly atMs: number;
  readonly kind: 'dose' | 'entry';
  readonly title: string;
  readonly meta?: string | undefined;
  readonly note?: string | undefined;
  readonly skipped?: boolean | undefined;
  readonly colorVar?: string | undefined;
  readonly entry?: DiaryEntry | undefined;
}

function fmtClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function fmtDayShort(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function localMidnightMs(day: string): number {
  return new Date(`${day}T00:00:00`).getTime();
}

function downloadText(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 100);
}

/**
 * Horizontal PK–vitals timeline for the clinician/researcher patient panel.
 * Renders normalized population PK curves with [t½_min, t½_max] uncertainty envelopes alongside
 * opt-in 15-min intraday HR/BP traces (workouts dimmed & excluded from phase averages), overlap
 * interaction advisories, readout-only CYP notes, and chronological diary entries.
 */
export function PatientTimelineView(props: PatientTimelineViewProps): JSX.Element {
  const today = (): string => dayKey(new Date());
  const [selectedDay, setSelectedDay] = createSignal(props.initialDay ?? today());
  const [spanHours, setSpanHours] = createSignal<SpanHours>(24);
  const [showCurves, setShowCurves] = createSignal(true);
  const [showVitals, setShowVitals] = createSignal(true);
  const [showNotes, setShowNotes] = createSignal(true);
  const [scrubMs, setScrubMs] = createSignal<number | undefined>(undefined);
  const [advisoriesOpen, setAdvisoriesOpen] = createSignal(false);
  const [exportOpen, setExportOpen] = createSignal(false);

  const windowBounds = createMemo(() => {
    const endMidnight = localMidnightMs(addDays(selectedDay(), 1));
    const startMidnight =
      spanHours() === 48
        ? localMidnightMs(addDays(selectedDay(), -1))
        : localMidnightMs(selectedDay());
    const nowMs = Date.now();
    const referenceNowMs = nowMs >= startMidnight && nowMs <= endMidnight ? nowMs : endMidnight - 1;
    return { startMs: startMidnight, endMs: endMidnight, referenceNowMs, nowMs };
  });

  const timeline = createMemo(() => {
    const { startMs, endMs, referenceNowMs } = windowBounds();
    return buildPkTimeline({
      invitation: props.results.invitation,
      entries: props.results.entries,
      windowStartMs: startMs,
      windowEndMs: endMs,
      stepMinutes: 15,
      referenceNowMs,
    });
  });

  const vitals = createMemo(() => {
    const { startMs, endMs } = windowBounds();
    return buildTimelineVitalsTrace({
      intradayDays: props.results.passiveIntraday,
      dailySummaries: props.results.passiveDaily,
      entries: props.results.entries,
      windowStartMs: startMs,
      windowEndMs: endMs,
    });
  });

  const phaseSummaries = createMemo(() => summarizeTimelinePhaseVitals(timeline(), vitals()));
  const correlationOverviews = createMemo(() => buildDrugCorrelationOverviews(phaseSummaries()));
  const interactions = createMemo(() => evaluateTimelineInteractions(timeline()));

  const totalAdvisories = (): number =>
    interactions().pharmacodynamic.length + interactions().metabolicReadouts.length;

  // Build chronological event cards (doses + notes/wellbeing/vitals entries).
  const chronologicalItems = createMemo((): readonly ChronologicalItem[] => {
    const { startMs, endMs } = windowBounds();
    const colorByItem = new Map<string, string>();
    for (const track of timeline().tracks) {
      colorByItem.set(track.itemId, track.colorToken);
    }
    const items: ChronologicalItem[] = [];
    for (const entry of props.results.entries) {
      const atMs = Date.parse(entry.at);
      if (!Number.isFinite(atMs) || atMs < startMs || atMs >= endMs) continue;
      const mark = doseValue(entry);
      if (mark) {
        const event = timeline().allEvents.find((ev) => ev.id === entry.id);
        if (!event) continue;
        const meal = event.meal ? ` · ${DIARY_MEAL_LABEL[event.meal]}` : '';
        const statusText =
          event.state === 'skipped'
            ? 'Пропущено'
            : event.asNeeded
              ? 'По необходимости'
              : event.plannedSlot
                ? `План ${event.plannedSlot}`
                : 'Принято';
        const peakHint =
          event.state === 'taken' && event.estimatedPeakAtMs
            ? ` · Tmax ~${fmtClock(event.estimatedPeakAtMs)}`
            : '';
        items.push({
          id: entry.id,
          atMs,
          kind: 'dose',
          title: `${event.drugName}${event.doseText ? ` · ${event.doseText}` : ''}`,
          meta: `${statusText}${meal}${peakHint}`,
          note: event.note,
          skipped: event.state === 'skipped',
          colorVar: colorByItem.get(event.itemId),
          entry,
        });
      } else if (showNotes()) {
        const desc = describeDiaryEntry(props.results.invitation, entry);
        items.push({
          id: entry.id,
          atMs,
          kind: 'entry',
          title: desc || 'Запись дневника',
          note: entry.note?.trim() || undefined,
          entry,
        });
      }
    }
    return items.toSorted((a, b) => a.atMs - b.atMs);
  });

  const scrubReadout = createMemo(() => {
    const activeMs = scrubMs();
    if (activeMs === undefined) return undefined;
    const drugs = showCurves()
      ? timeline()
          .tracks.filter((t) => t.modeled)
          .map((t) => {
            const level = interpolateTrackLevel(t, activeMs);
            return {
              name: t.drugName,
              colorToken: t.colorToken,
              pct: level ? Math.round(level.median * 100) : 0,
            };
          })
          .filter((d) => d.pct >= 3)
      : [];
    const hr = showVitals() ? hrAtTimestamp(vitals(), activeMs) : undefined;
    const pressure = showVitals()
      ? vitals().bpPoints.find((point) => Math.abs(point.atMs - activeMs) < 7.5 * 60000)
      : undefined;
    const resting = vitals().restingHr;
    const delta = hr && resting !== undefined ? Math.round(hr.meanBpm - resting) : undefined;
    return { atMs: activeMs, drugs, hr, delta, pressure };
  });

  const makeExportPayload = () => ({
    patientLabel: props.patientLabel,
    invitation: props.results.invitation,
    entries: props.results.entries,
    timeline: timeline(),
    vitals: vitals(),
    phaseSummaries: phaseSummaries(),
    interactions: interactions(),
  });

  const handlePrintTimeline = (): void => {
    const payload = makeExportPayload();
    const timelineHtml = buildTimelinePrintHtml(payload);
    printHtmlInFrame(
      diaryPrintHtml(props.results.invitation, props.results.entries, 0, {
        medHistory: props.results.medHistory ?? [],
        patient: props.patientLabel,
        timelineHtml,
      }),
    );
    setExportOpen(false);
  };

  const handleDownloadMarkdown = (): void => {
    const md = buildTimelineMarkdownReport(makeExportPayload());
    const safeLabel = (props.patientLabel ?? 'patient').replace(/[^\p{L}\p{N}_-]+/gu, '-');
    downloadText(md, `таймлайн-${safeLabel}-${selectedDay()}.md`, 'text/markdown;charset=utf-8');
    setExportOpen(false);
  };

  const isToday = (): boolean => selectedDay() === today();

  return (
    <section class="pk-timeline" aria-label="Мониторинг приёма препаратов и показателей">
      {/* Compact control bar */}
      <div class="pk-timeline__toolbar">
        <div class="pk-timeline__nav">
          <button
            type="button"
            class="pk-timeline__nav-btn"
            aria-label="Предыдущий день"
            onClick={() => {
              setScrubMs(undefined);
              setSelectedDay(addDays(selectedDay(), -1));
            }}
          >
            ‹
          </button>
          <span class="pk-timeline__day-label" data-testid="timeline-day-label">
            {spanHours() === 48 ? `${fmtDayShort(addDays(selectedDay(), -1))} – ` : ''}
            {fmtDayShort(selectedDay())}
          </span>
          <button
            type="button"
            class="pk-timeline__nav-btn"
            aria-label="Следующий день"
            disabled={isToday()}
            onClick={() => {
              setScrubMs(undefined);
              setSelectedDay(addDays(selectedDay(), 1));
            }}
          >
            ›
          </button>
          <Show when={!isToday()}>
            <button
              type="button"
              class="pk-timeline__today-btn"
              onClick={() => {
                setScrubMs(undefined);
                setSelectedDay(today());
              }}
            >
              Сегодня
            </button>
          </Show>
        </div>

        <div class="pk-timeline__controls">
          <div class="pk-timeline__seg">
            <button
              type="button"
              class="pk-timeline__seg-btn"
              classList={{ 'pk-timeline__seg-btn--active': spanHours() === 24 }}
              aria-pressed={spanHours() === 24}
              onClick={() => {
                setScrubMs(undefined);
                setSpanHours(24);
              }}
            >
              24 ч
            </button>
            <button
              type="button"
              class="pk-timeline__seg-btn"
              classList={{ 'pk-timeline__seg-btn--active': spanHours() === 48 }}
              aria-pressed={spanHours() === 48}
              onClick={() => {
                setScrubMs(undefined);
                setSpanHours(48);
              }}
            >
              48 ч
            </button>
          </div>

          <div class="pk-timeline__chips">
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showCurves() }}
              aria-pressed={showCurves()}
              onClick={() => setShowCurves((prev) => !prev)}
            >
              Кривые
            </button>
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showVitals() }}
              aria-pressed={showVitals()}
              onClick={() => setShowVitals((prev) => !prev)}
            >
              Пульс и АД
            </button>
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showNotes() }}
              aria-pressed={showNotes()}
              onClick={() => setShowNotes((prev) => !prev)}
            >
              Заметки
            </button>
          </div>

          <button
            type="button"
            class="pk-timeline__export-btn"
            data-testid="timeline-export-btn"
            aria-label="Отчёт"
            onClick={() => setExportOpen(true)}
          >
            <AppGlyph name="printer" class="pk-timeline__glyph" />
            <span class="pk-timeline__export-label">Отчёт</span>
          </button>
        </div>
      </div>

      {/* Overlap-aware PD advisories + readout-only CYP modulation notes */}
      <Show when={totalAdvisories() > 0}>
        <section class="pk-timeline__advisories" aria-label="Справочные заметки о перекрытии">
          <For each={interactions().pharmacodynamic.slice(0, 3)}>
            {(item: TimelinePdOverlap) => (
              <button
                type="button"
                class="pk-timeline__advisory-btn"
                classList={{ 'pk-timeline__advisory-btn--attention': item.level === 'attention' }}
                onClick={() => setAdvisoriesOpen(true)}
              >
                <span class="pk-timeline__advisory-tag">{item.tags[0] ?? 'ФД'}</span>
                <span>
                  {item.drugA} + {item.drugB}: {item.title}
                </span>
              </button>
            )}
          </For>
          <For each={interactions().metabolicReadouts.slice(0, 2)}>
            {(cyp: TimelineCypModulation) => (
              <button
                type="button"
                class="pk-timeline__advisory-btn pk-timeline__advisory-btn--cyp"
                onClick={() => setAdvisoriesOpen(true)}
              >
                <span class="pk-timeline__advisory-tag">{cyp.enzymes[0] ?? 'CYP'}</span>
                <span>
                  {cyp.drugA} + {cyp.drugB} · справочно
                </span>
              </button>
            )}
          </For>
        </section>
      </Show>

      <Show when={showCurves() || showVitals()}>
        <div class="pk-timeline__canvas-card">
          <div class="pk-timeline__canvas-head">
            <Show when={showCurves()}>
              <span class="pk-timeline__metric">Профиль препарата, %</span>
            </Show>
            <Show when={showVitals() && vitals().points.length > 0}>
              <span class="pk-timeline__canvas-head-hr">Пульс, уд/мин</span>
            </Show>
            <Show when={showVitals() && vitals().bpPoints.length > 0}>
              <span class="pk-timeline__canvas-head-bp">АД, мм рт. ст.</span>
            </Show>
          </div>
          {/* Active drug tracks summary pills */}
          <Show when={showCurves() && timeline().tracks.length > 0}>
            <section class="pk-timeline__strip" aria-label="Препараты в окне">
              <For each={timeline().tracks}>
                {(track) => (
                  <div class="pk-timeline__drug-pill">
                    <span
                      class="pk-timeline__drug-dot"
                      style={{ background: `var(${track.colorToken})` }}
                      aria-hidden="true"
                    />
                    <span class="pk-timeline__drug-name">
                      {track.drugName}
                      {track.formLabel ? ` (${track.formLabel})` : ''}
                    </span>
                    <span class="pk-timeline__drug-meta">
                      {track.modeled
                        ? `${Math.round((track.levelAtNow ?? 0) * 100)}% · ${PK_PHASE_LABEL[track.phaseAtNow]}`
                        : 'маркер'}
                    </span>
                  </div>
                )}
              </For>
            </section>
          </Show>

          <TimelineChart
            timeline={timeline()}
            vitals={vitals()}
            now={windowBounds().nowMs}
            selected={scrubMs()}
            onSelect={setScrubMs}
            showCurves={showCurves()}
            showVitals={showVitals()}
          />
          {/* Live scrubber readout bar */}
          <div class="pk-timeline__scrub-bar" aria-live="polite">
            <Show
              when={scrubReadout()}
              fallback={
                <span class="pk-timeline__scrub-hint">
                  Выберите время на графике
                  {showVitals() && vitals().restingHr !== undefined
                    ? ` · пульс покоя ${Math.round(vitals().restingHr ?? 0)} уд/мин`
                    : ''}
                </span>
              }
            >
              {(readout) => (
                <>
                  <span class="pk-timeline__scrub-time">
                    {spanHours() === 48
                      ? `${fmtDayShort(dayKey(new Date(readout().atMs)))} · `
                      : ''}
                    {fmtClock(readout().atMs)}
                  </span>
                  <For each={readout().drugs}>
                    {(drug) => (
                      <span class="pk-timeline__scrub-item">
                        <span
                          class="pk-timeline__drug-dot"
                          style={{ background: `var(${drug.colorToken})` }}
                          aria-hidden="true"
                        />
                        {drug.name} ~{drug.pct}%
                      </span>
                    )}
                  </For>
                  <Show when={readout().pressure}>
                    {(bp) => (
                      <span class="pk-timeline__canvas-head-bp">
                        {bp().systolic}/{bp().diastolic} мм рт. ст. · {fmtClock(bp().atMs)}
                      </span>
                    )}
                  </Show>
                  <Show when={readout().hr}>
                    {(hr) => (
                      <span class="pk-timeline__scrub-item">
                        <span class="pk-timeline__corr-dot" aria-hidden="true" />
                        {Math.round(hr().meanBpm)} уд/мин
                        {readout().delta !== undefined
                          ? ` (${(readout().delta ?? 0) > 0 ? '+' : ''}${readout().delta})`
                          : ''}
                        {hr().inWorkout ? ' · тренировка' : ''}
                      </span>
                    )}
                  </Show>
                </>
              )}
            </Show>
          </div>
        </div>
      </Show>
      {/* Descriptive phase–vitals correlation chips (workouts excluded) */}
      <Show when={showVitals() && correlationOverviews().length > 0}>
        <section class="pk-timeline__corr-strip" aria-label="Корреляция пульса с фазами приёма">
          <For each={correlationOverviews()}>
            {(ov) => (
              <span class="pk-timeline__corr-chip">
                <span class="pk-timeline__corr-dot" aria-hidden="true" />
                <strong>{ov.drugName}:</strong> {ov.summaryText}
              </span>
            )}
          </For>
        </section>
      </Show>

      <div class="pk-timeline__events">
        <div class="pk-timeline__events-head">
          <h2 class="pk-timeline__events-title">
            События и заметки ({chronologicalItems().length})
          </h2>
          <Show when={props.onEditDay}>
            {(onEditDay) => (
              <Button variant="quiet" onClick={() => onEditDay()(selectedDay())}>
                {props.canEdit ? 'Открыть день' : 'Просмотр дня'}
              </Button>
            )}
          </Show>
        </div>
        <Show
          when={chronologicalItems().length > 0}
          fallback={
            <EmptyState
              compact
              glyph="calendar"
              title="За этот период нет записей"
              text="Выберите другой день на шкале времени."
            />
          }
        >
          <ul class="pk-timeline__events-list">
            <For each={chronologicalItems()}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    class="pk-timeline__event-card"
                    classList={{
                      'pk-timeline__event-card--skipped': item.skipped === true,
                      'pk-timeline__event-card--focused':
                        scrubMs() !== undefined && Math.abs((scrubMs() ?? 0) - item.atMs) < 900_000,
                    }}
                    onMouseEnter={() => setScrubMs(item.atMs)}
                    onClick={() => {
                      setScrubMs(item.atMs);
                      if (item.entry && props.onCorrectEntry && props.canEdit) {
                        props.onCorrectEntry(item.entry);
                      }
                    }}
                  >
                    <span class="pk-timeline__event-time">
                      {fmtClock(item.atMs)}
                      <Show when={spanHours() === 48}>
                        <span class="pk-timeline__event-date">
                          {fmtDayShort(dayKey(new Date(item.atMs)))}
                        </span>
                      </Show>
                    </span>
                    <span class="pk-timeline__event-body">
                      <span class="pk-timeline__event-title">
                        <Show when={item.colorVar}>
                          {(color) => (
                            <span
                              class="pk-timeline__drug-dot"
                              style={{
                                background: `var(${color()})`,
                                display: 'inline-block',
                                'margin-right': '0.35rem',
                              }}
                              aria-hidden="true"
                            />
                          )}
                        </Show>
                        {item.title}
                      </span>
                      <Show when={item.meta}>
                        {(meta) => <span class="pk-timeline__event-meta">{meta()}</span>}
                      </Show>
                      <Show when={item.note}>
                        {(note) => <span class="pk-timeline__event-note">«{note()}»</span>}
                      </Show>
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>

      {/* Overlap advisories & CYP readout dialog */}
      <Show when={advisoriesOpen()}>
        <OverlayDialog
          open
          title="Перекрытие препаратов в окне"
          subtitle="Справочные механизмы по фармакологическим профилям и инструкциям"
          onClose={() => setAdvisoriesOpen(false)}
        >
          <ul class="pk-timeline__detail-list">
            <For each={interactions().pharmacodynamic}>
              {(item) => (
                <li class="pk-timeline__detail-item">
                  <h3 class="pk-timeline__detail-title">
                    {item.drugA} + {item.drugB} · {item.title}
                  </h3>
                  <p class="pk-timeline__detail-mech">{item.mechanism}</p>
                  <p class="pk-timeline__detail-text">{item.detail}</p>
                  <a class="pk-timeline__detail-link" href={item.checkerHash}>
                    Открыть в проверке взаимодействий →
                  </a>
                </li>
              )}
            </For>
            <For each={interactions().metabolicReadouts}>
              {(cyp) => (
                <li class="pk-timeline__detail-item">
                  <h3 class="pk-timeline__detail-title">
                    {cyp.drugA} + {cyp.drugB} · {cyp.title} (справочно)
                  </h3>
                  <p class="pk-timeline__detail-mech">
                    {cyp.mechanism} · кривая на графике не пересчитывается
                  </p>
                  <p class="pk-timeline__detail-text">{cyp.detail}</p>
                  <a class="pk-timeline__detail-link" href={cyp.checkerHash}>
                    Цитаты из инструкций ГРЛС →
                  </a>
                </li>
              )}
            </For>
          </ul>
        </OverlayDialog>
      </Show>

      {/* Export dialog (Print/PDF + Markdown) */}
      <Show when={exportOpen()}>
        <OverlayDialog
          open
          title="Отчёт по таймлайну"
          subtitle={`${fmtDayShort(selectedDay())} · окно ${spanHours()} ч`}
          onClose={() => setExportOpen(false)}
        >
          <div class="diary-dash-form__actions">
            <Button variant="primary" onClick={handlePrintTimeline}>
              Печать / PDF (с графиком)
            </Button>
            <Button onClick={handleDownloadMarkdown}>Скачать Markdown (.md)</Button>
          </div>
        </OverlayDialog>
      </Show>
    </section>
  );
}
