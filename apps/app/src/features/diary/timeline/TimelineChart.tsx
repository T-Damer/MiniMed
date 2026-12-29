import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { PkTimelineModel } from '@/features/diary/pk/pk-engine';
import type { TimelineVitalsTrace } from '@/features/diary/pk/pk-vitals-correlation';

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const left = 36;
const right = 29;
const top = 22;
const bottom = 212;
const plotHeight = bottom - top;
const height = bottom + 30;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function TimelineChart(props: {
  timeline: PkTimelineModel;
  vitals: TimelineVitalsTrace;
  showCurves: boolean;
  showVitals: boolean;
  now: number;
  selected: number | undefined;
  onSelect: (ms: number | undefined) => void;
}) {
  let svg!: SVGSVGElement;
  const [width, setWidth] = createSignal(640);
  onMount(() => {
    const measure = () => setWidth(Math.max(240, svg.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    onCleanup(() => observer.disconnect());
  });

  const start = () => props.timeline.windowStartMs;
  const end = () => props.timeline.windowEndMs;
  const plotWidth = () => width() - left - right;
  const x = (ms: number) => left + clamp((ms - start()) / (end() - start())) * plotWidth();
  const y = (level: number) => bottom - clamp(level) * plotHeight;
  // Pulse and pressure share the right scale. Include every measurement without clipping.
  const axis = createMemo(() => {
    const { hrAxis, bpPoints } = props.vitals;
    let [lo, hi] = hrAxis;
    for (const point of bpPoints) {
      lo = Math.min(lo, Math.floor(point.diastolic / 10) * 10);
      hi = Math.max(hi, Math.ceil(point.systolic / 10) * 10);
    }
    return { lo, hi };
  });
  const vitalY = (value: number) => y((value - axis().lo) / (axis().hi - axis().lo));
  // The upper uncertainty envelope can extend above the normalized median peak.
  const pkMax = createMemo(() =>
    props.timeline.tracks.some((track) => track.samples.some((sample) => sample.high > 1))
      ? 1.25
      : 1,
  );
  const ticks = createMemo(() => {
    const count = plotWidth() >= 450 ? 8 : 4;
    const twoDays = end() - start() > 36 * 3600000;
    return Array.from({ length: count + 1 }, (_, i) => {
      // Use local midnight even for a range that crosses a daylight saving change.
      const tick = new Date(start());
      tick.setHours(((twoDays ? 48 : 24) * i) / count);
      const ms = tick.getTime();
      const dayStart = twoDays && (i === 0 || i === count / 2);
      return { ms, label: dayStart ? date.format(ms) : clock.format(ms), dayStart };
    });
  });
  const sleep = createMemo(() => {
    const bands: { from: number; to: number }[] = [];
    const halfSample = 7.5 * 60000;
    for (const pt of props.vitals.points) {
      if (!pt.inSleep) continue;
      const last = bands.at(-1);
      if (last && last.to >= pt.atMs - halfSample) last.to = pt.atMs + halfSample;
      else bands.push({ from: pt.atMs - halfSample, to: pt.atMs + halfSample });
    }
    return bands;
  });
  const pointer = (event: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = clamp(
      (((event.clientX - rect.left) * width()) / rect.width - left) / plotWidth(),
    );
    props.onSelect(Math.min(end() - 60000, Math.round(start() + ratio * (end() - start()))));
  };
  const hasVitals = () =>
    props.showVitals && (props.vitals.points.length > 0 || props.vitals.bpPoints.length > 0);

  return (
    <svg
      ref={svg}
      class="pk-timeline__svg"
      viewBox={`0 0 ${width()} ${height}`}
      role="img"
      aria-label="Приём препаратов, пульс и давление по времени"
      onPointerDown={pointer}
      onPointerMove={(event) => {
        if (event.buttons || event.pointerType === 'mouse') pointer(event);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') props.onSelect(undefined);
      }}
      onPointerCancel={() => props.onSelect(undefined)}
    >
      <Show when={props.showVitals}>
        <For each={sleep()}>
          {(band) => (
            <rect
              class="pk-timeline__sleep-band"
              x={x(band.from)}
              y={top}
              width={x(band.to) - x(band.from)}
              height={plotHeight}
            />
          )}
        </For>
      </Show>
      <For each={ticks()}>
        {(tick) => (
          <>
            <line
              class="pk-timeline__grid-line"
              classList={{ 'pk-timeline__grid-line--day': tick.dayStart }}
              x1={x(tick.ms)}
              x2={x(tick.ms)}
              y1={top}
              y2={bottom}
            />
            <text
              class="pk-timeline__hour-label"
              x={x(tick.ms)}
              y={bottom + 20}
              text-anchor="middle"
            >
              {tick.label}
            </text>
          </>
        )}
      </For>
      <For each={[0, 0.5, 1]}>
        {(level) => (
          <>
            <line
              class="pk-timeline__grid-line"
              x1={left}
              x2={width() - right}
              y1={y(level)}
              y2={y(level)}
            />
            <Show when={hasVitals()}>
              <text class="pk-timeline__pulse-label" x={width() - right + 5} y={y(level) + 4}>
                {axis().lo + level * (axis().hi - axis().lo)}
              </text>
            </Show>
          </>
        )}
      </For>
      <Show when={props.showCurves}>
        <For each={[0, 0.5, 1]}>
          {(level) => (
            <text
              class="pk-timeline__hour-label"
              x={left - 5}
              y={y(level / pkMax()) + 4}
              text-anchor="end"
            >
              {level * 100}%
            </text>
          )}
        </For>
        <For each={props.timeline.tracks}>
          {(track) => {
            const points = (key: 'low' | 'high' | 'median') =>
              track.samples.map((s) => `${x(s.atMs).toFixed(2)},${y(s[key] / pkMax()).toFixed(2)}`);
            const color = `var(${track.colorToken})`;
            return (
              <>
                <Show when={track.modeled && track.samples.length > 1}>
                  <polygon
                    points={[...points('high'), ...points('low').reverse()].join(' ')}
                    fill={color}
                    fill-opacity="0.13"
                  />
                  <polyline
                    points={points('median').join(' ')}
                    fill="none"
                    stroke={color}
                    stroke-width="2.3"
                    stroke-linejoin="round"
                  />
                </Show>
                <For each={track.events}>
                  {(ev) => (
                    <circle
                      cx={x(ev.atMs)}
                      cy={bottom}
                      r="4.5"
                      fill={ev.state === 'skipped' ? 'var(--theme-danger)' : color}
                      stroke="var(--theme-surface-raised)"
                      stroke-width="1.5"
                    />
                  )}
                </For>
              </>
            );
          }}
        </For>
      </Show>
      <Show when={props.showVitals}>
        <Show when={props.vitals.restingHr}>
          {(value) => (
            <line
              class="pk-timeline__resting-line"
              x1={left}
              x2={width() - right}
              y1={vitalY(value())}
              y2={vitalY(value())}
            />
          )}
        </Show>
        <For each={props.vitals.runs}>
          {(run) => (
            <For each={run}>
              {(point, i) => {
                const prev = run[i() - 1];
                if (!prev)
                  return run.length === 1 ? (
                    <circle
                      class="pk-timeline__hr-dot"
                      cx={x(point.atMs)}
                      cy={vitalY(point.meanBpm)}
                      r="3"
                      opacity={point.inWorkout ? 0.35 : 0.9}
                    />
                  ) : null;
                return (
                  <line
                    class="pk-timeline__hr-line"
                    classList={{
                      'pk-timeline__hr-line--workout': prev.inWorkout || point.inWorkout,
                    }}
                    x1={x(prev.atMs)}
                    y1={vitalY(prev.meanBpm)}
                    x2={x(point.atMs)}
                    y2={vitalY(point.meanBpm)}
                  />
                );
              }}
            </For>
          )}
        </For>
        <For each={props.vitals.bpPoints}>
          {(bp) => (
            <>
              <line
                class="pk-timeline__bp-bar"
                x1={x(bp.atMs)}
                x2={x(bp.atMs)}
                y1={vitalY(bp.systolic)}
                y2={vitalY(bp.diastolic)}
              />
              <circle class="pk-timeline__bp-dot" cx={x(bp.atMs)} cy={vitalY(bp.systolic)} r="3" />
              <circle class="pk-timeline__bp-dot" cx={x(bp.atMs)} cy={vitalY(bp.diastolic)} r="3" />
            </>
          )}
        </For>
      </Show>
      <Show when={props.now >= start() && props.now < end()}>
        <line
          class="pk-timeline__now-line"
          x1={x(props.now)}
          x2={x(props.now)}
          y1={top}
          y2={bottom}
        />
        <text class="pk-timeline__now-label" x={x(props.now)} y={top - 9} text-anchor="middle">
          Сейчас
        </text>
      </Show>
      <Show when={props.selected}>
        {(at) => (
          <line class="pk-timeline__scrub-line" x1={x(at())} x2={x(at())} y1={top} y2={bottom} />
        )}
      </Show>
    </svg>
  );
}
