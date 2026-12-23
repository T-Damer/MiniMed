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
  MS_PER_HOUR,
  PK_PHASE_LABEL,
  type PkDrugTrack,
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
  type TimelineHrPoint,
} from '@/features/diary/pk/pk-vitals-correlation';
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
 * First-class vertical PK–vitals timeline showcase for the clinician/researcher patient panel.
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

  // Build chronological right-lane cards (doses + notes/wellbeing/vitals entries).
  const chronologicalItems = createMemo((): readonly ChronologicalItem[] => {
    const { startMs, endMs } = windowBounds();
    const colorByItem = new Map<string, string>();
    for (const track of timeline().tracks) {
      colorByItem.set(track.itemId, track.colorToken);
    }
    const items: ChronologicalItem[] = [];
    for (const entry of props.results.entries) {
      const atMs = Date.parse(entry.at);
      if (!Number.isFinite(atMs) || atMs < startMs || atMs > endMs) continue;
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

  // Vertical SVG coordinate geometry.
  const svgWidth = 340;
  const svgHeight = (): number => (spanHours() === 48 ? 1040 : 680);
  const padTop = 18;
  const padBottom = 18;
  const padLeft = 44;
  const padRight = 14;
  const plotW = svgWidth - padLeft - padRight;

  const yOf = (ms: number): number => {
    const { startMs, endMs } = windowBounds();
    const plotH = svgHeight() - padTop - padBottom;
    const ratio = Math.min(1, Math.max(0, (ms - startMs) / Math.max(1, endMs - startMs)));
    return padTop + ratio * plotH;
  };

  const xPkOf = (normLevel: number): number => {
    // 0% sits at padLeft; 100% reaches ~88% of plotW so uncertainty highs stay inside bounds.
    return padLeft + Math.min(1.12, Math.max(0, normLevel)) * (plotW * 0.85);
  };

  const xHrOf = (bpm: number): number => {
    const [low, high] = vitals().hrAxis;
    const ratio = Math.min(1, Math.max(0, (bpm - low) / Math.max(1, high - low)));
    return padLeft + ratio * plotW;
  };

  const hourTicks = createMemo(() => {
    const { startMs, endMs } = windowBounds();
    const step = spanHours() === 48 ? 6 : 3;
    const ticks: { readonly ms: number; readonly label: string }[] = [];
    for (let ms = startMs; ms <= endMs; ms += step * MS_PER_HOUR) {
      ticks.push({ ms, label: fmtClock(ms) });
    }
    return ticks;
  });

  // Sleep background bands along vertical time axis.
  const sleepBands = createMemo(() => {
    const bands: { readonly startMs: number; readonly endMs: number }[] = [];
    let openStart: number | undefined;
    let lastMs = 0;
    for (const pt of vitals().points) {
      if (pt.inSleep) {
        if (openStart === undefined) openStart = pt.atMs - 7.5 * 60_000;
        lastMs = pt.atMs + 7.5 * 60_000;
      } else if (openStart !== undefined) {
        bands.push({ startMs: openStart, endMs: lastMs });
        openStart = undefined;
      }
    }
    if (openStart !== undefined) bands.push({ startMs: openStart, endMs: lastMs });
    return bands;
  });

  const buildTrackPaths = (track: PkDrugTrack) => {
    if (!track.modeled || track.samples.length < 2) return undefined;
    const medianPath = track.samples
      .map(
        (s, i) => `${i === 0 ? 'M' : 'L'}${xPkOf(s.median).toFixed(1)},${yOf(s.atMs).toFixed(1)}`,
      )
      .join(' ');
    const highPts = track.samples.map(
      (s) => `${xPkOf(s.high).toFixed(1)},${yOf(s.atMs).toFixed(1)}`,
    );
    const lowPts = [...track.samples]
      .reverse()
      .map((s) => `${xPkOf(s.low).toFixed(1)},${yOf(s.atMs).toFixed(1)}`);
    return { medianPath, bandPoints: [...highPts, ...lowPts].join(' ') };
  };

  const hrSegments = createMemo(() => {
    const segments: {
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly workout: boolean;
    }[] = [];
    const singles: TimelineHrPoint[] = [];
    for (const run of vitals().runs) {
      if (run.length === 1 && run[0]) {
        singles.push(run[0]);
        continue;
      }
      for (let i = 1; i < run.length; i += 1) {
        const prev = run[i - 1];
        const curr = run[i];
        if (!prev || !curr) continue;
        segments.push({
          x1: xHrOf(prev.meanBpm),
          y1: yOf(prev.atMs),
          x2: xHrOf(curr.meanBpm),
          y2: yOf(curr.atMs),
          workout: prev.inWorkout || curr.inWorkout,
        });
      }
    }
    return { segments, singles };
  });

  // Live scrub readout at `scrubMs` (or `referenceNowMs` when not actively scrubbing).
  const scrubReadout = createMemo(() => {
    const activeMs = scrubMs();
    if (activeMs === undefined) return undefined;
    const drugs = timeline()
      .tracks.filter((t) => t.modeled)
      .map((t) => {
        const level = interpolateTrackLevel(t, activeMs);
        return {
          name: t.drugName,
          colorToken: t.colorToken,
          pct: level ? Math.round(level.median * 100) : 0,
        };
      })
      .filter((d) => d.pct >= 3);
    const hr = hrAtTimestamp(vitals(), activeMs);
    const resting = vitals().restingHr;
    const delta = hr && resting !== undefined ? Math.round(hr.meanBpm - resting) : undefined;
    return { atMs: activeMs, drugs, hr, delta };
  });

  const updateScrubFromPointer = (event: PointerEvent): void => {
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    if (rect.height <= 0) return;
    const relY = (event.clientY - rect.top) / rect.height;
    const plotTopFrac = padTop / svgHeight();
    const plotBottomFrac = (svgHeight() - padBottom) / svgHeight();
    const clamped = Math.min(
      1,
      Math.max(0, (relY - plotTopFrac) / Math.max(0.01, plotBottomFrac - plotTopFrac)),
    );
    const { startMs, endMs } = windowBounds();
    setScrubMs(Math.round(startMs + clamped * (endMs - startMs)));
  };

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
    <section class="pk-timeline" aria-label="Вертикальный таймлайн приёма и витальных">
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
              onClick={() => setSpanHours(24)}
            >
              24 ч
            </button>
            <button
              type="button"
              class="pk-timeline__seg-btn"
              classList={{ 'pk-timeline__seg-btn--active': spanHours() === 48 }}
              onClick={() => setSpanHours(48)}
            >
              48 ч
            </button>
          </div>

          <div class="pk-timeline__chips">
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showCurves() }}
              onClick={() => setShowCurves((prev) => !prev)}
            >
              Кривые
            </button>
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showVitals() }}
              onClick={() => setShowVitals((prev) => !prev)}
            >
              Пульс и АД
            </button>
            <button
              type="button"
              class="pk-timeline__chip"
              classList={{ 'pk-timeline__chip--active': showNotes() }}
              onClick={() => setShowNotes((prev) => !prev)}
            >
              Заметки
            </button>
          </div>

          <button
            type="button"
            class="pk-timeline__export-btn"
            data-testid="timeline-export-btn"
            onClick={() => setExportOpen(true)}
          >
            <AppGlyph name="printer" class="pk-timeline__glyph" />
            <span>Отчёт</span>
          </button>
        </div>
      </div>

      {/* Active drug tracks summary pills */}
      <Show when={timeline().tracks.length > 0}>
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

      {/* Descriptive phase–vitals correlation chips (workouts excluded) */}
      <Show when={correlationOverviews().length > 0}>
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

      {/* Live scrubber readout bar */}
      <div class="pk-timeline__scrub-bar" aria-live="polite">
        <Show
          when={scrubReadout()}
          fallback={
            <span class="pk-timeline__scrub-hint">
              Проведите по вертикальной шкале, чтобы увидеть срез уровня препарата и пульса в любой
              час
              {vitals().restingHr !== undefined
                ? ` · пульс покоя ${Math.round(vitals().restingHr ?? 0)} уд/мин`
                : ''}
            </span>
          }
        >
          {(readout) => (
            <>
              <span class="pk-timeline__scrub-time">{fmtClock(readout().atMs)}</span>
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

      {/* Main vertical split showcase */}
      <div class="pk-timeline__stage">
        <div class="pk-timeline__canvas-card">
          <div class="pk-timeline__canvas-head">
            <span>Оценочный профиль (0–100%)</span>
            <Show when={showVitals() && vitals().points.length > 0}>
              <span class="pk-timeline__canvas-head-hr">
                Пульс {vitals().hrAxis[0]}–{vitals().hrAxis[1]} уд/мин
              </span>
            </Show>
          </div>
          <svg
            class="pk-timeline__svg"
            viewBox={`0 0 ${svgWidth} ${svgHeight()}`}
            role="img"
            aria-label="Вертикальный график оценочных кривых препаратов и пульса"
            onPointerDown={updateScrubFromPointer}
            onPointerMove={(event) => {
              if (event.buttons > 0 || event.pointerType === 'mouse') {
                updateScrubFromPointer(event);
              }
            }}
            onPointerLeave={() => setScrubMs(undefined)}
          >
            {/* Sleep tint bands */}
            <Show when={showVitals()}>
              <For each={sleepBands()}>
                {(band) => (
                  <rect
                    class="pk-timeline__sleep-band"
                    x={padLeft}
                    y={yOf(band.startMs)}
                    width={plotW}
                    height={Math.max(2, yOf(band.endMs) - yOf(band.startMs))}
                  />
                )}
              </For>
            </Show>

            {/* Horizontal hour gridlines */}
            <For each={hourTicks()}>
              {(tick) => (
                <>
                  <line
                    class="pk-timeline__grid-line"
                    x1={padLeft}
                    y1={yOf(tick.ms)}
                    x2={svgWidth - padRight}
                    y2={yOf(tick.ms)}
                  />
                  <text
                    class="pk-timeline__hour-label"
                    x={padLeft - 6}
                    y={yOf(tick.ms) + 3.5}
                    text-anchor="end"
                  >
                    {tick.label}
                  </text>
                </>
              )}
            </For>

            {/* Resting HR reference vertical dashed line */}
            <Show when={showVitals() && vitals().restingHr !== undefined}>
              <line
                class="pk-timeline__resting-line"
                x1={xHrOf(vitals().restingHr ?? 65)}
                y1={padTop}
                x2={xHrOf(vitals().restingHr ?? 65)}
                y2={svgHeight() - padBottom}
              />
            </Show>

            {/* PK curves + uncertainty envelopes */}
            <Show when={showCurves()}>
              <For each={timeline().tracks}>
                {(track) => {
                  const paths = () => buildTrackPaths(track);
                  return (
                    <>
                      <Show when={paths()}>
                        {(p) => (
                          <>
                            <polygon
                              points={p().bandPoints}
                              fill={`var(${track.colorToken})`}
                              fill-opacity="0.14"
                            />
                            <path
                              d={p().medianPath}
                              fill="none"
                              stroke={`var(${track.colorToken})`}
                              stroke-width="2.2"
                              stroke-linejoin="round"
                            />
                          </>
                        )}
                      </Show>
                      <For each={track.events}>
                        {(ev) => (
                          <circle
                            cx={padLeft + 4}
                            cy={yOf(ev.atMs)}
                            r={ev.state === 'skipped' ? 3.5 : 4.5}
                            fill={
                              ev.state === 'skipped'
                                ? 'var(--theme-danger, #b83c3c)'
                                : `var(${track.colorToken})`
                            }
                            stroke="var(--theme-surface-elevated, var(--theme-surface))"
                            stroke-width="1.5"
                          />
                        )}
                      </For>
                    </>
                  );
                }}
              </For>
            </Show>

            {/* Intraday HR trace (broken at gaps, workouts dimmed & dashed) + BP range bars */}
            <Show when={showVitals()}>
              <For each={hrSegments().segments}>
                {(seg) => (
                  <line
                    class={
                      seg.workout
                        ? 'pk-timeline__hr-line pk-timeline__hr-line--workout'
                        : 'pk-timeline__hr-line'
                    }
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                  />
                )}
              </For>
              <For each={hrSegments().singles}>
                {(pt) => (
                  <circle
                    class="pk-timeline__hr-dot"
                    cx={xHrOf(pt.meanBpm)}
                    cy={yOf(pt.atMs)}
                    r="3"
                    opacity={pt.inWorkout ? '0.35' : '0.9'}
                  />
                )}
              </For>
              <For each={vitals().bpPoints}>
                {(bp) => {
                  const y = yOf(bp.atMs);
                  const xDia =
                    padLeft + ((Math.min(180, Math.max(40, bp.diastolic)) - 40) / 140) * plotW;
                  const xSys =
                    padLeft + ((Math.min(180, Math.max(40, bp.systolic)) - 40) / 140) * plotW;
                  return (
                    <>
                      <line class="pk-timeline__bp-bar" x1={xDia} y1={y} x2={xSys} y2={y} />
                      <circle class="pk-timeline__bp-dot" cx={xDia} cy={y} r="3" />
                      <circle class="pk-timeline__bp-dot" cx={xSys} cy={y} r="3" />
                    </>
                  );
                }}
              </For>
            </Show>

            {/* Current time line when viewing today */}
            <Show
              when={
                windowBounds().nowMs >= windowBounds().startMs &&
                windowBounds().nowMs <= windowBounds().endMs
              }
            >
              <>
                <line
                  class="pk-timeline__now-line"
                  x1={padLeft}
                  y1={yOf(windowBounds().nowMs)}
                  x2={svgWidth - padRight}
                  y2={yOf(windowBounds().nowMs)}
                />
                <text
                  class="pk-timeline__now-label"
                  x={svgWidth - padRight - 2}
                  y={yOf(windowBounds().nowMs) - 4}
                  text-anchor="end"
                >
                  Сейчас
                </text>
              </>
            </Show>

            {/* Interactive scrub line */}
            <Show when={scrubMs() !== undefined}>
              <line
                class="pk-timeline__scrub-line"
                x1={padLeft}
                y1={yOf(scrubMs() ?? windowBounds().startMs)}
                x2={svgWidth - padRight}
                y2={yOf(scrubMs() ?? windowBounds().startMs)}
              />
            </Show>
          </svg>
        </div>

        {/* Right lane: chronological cards */}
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
                          scrubMs() !== undefined &&
                          Math.abs((scrubMs() ?? 0) - item.atMs) < 900_000,
                      }}
                      onMouseEnter={() => setScrubMs(item.atMs)}
                      onClick={() => {
                        setScrubMs(item.atMs);
                        if (item.entry && props.onCorrectEntry && props.canEdit) {
                          props.onCorrectEntry(item.entry);
                        }
                      }}
                    >
                      <span class="pk-timeline__event-time">{fmtClock(item.atMs)}</span>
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
