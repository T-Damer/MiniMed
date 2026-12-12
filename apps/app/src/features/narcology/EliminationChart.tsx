import { For, type JSX, Show } from 'solid-js';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { numberLabel, type Plot, plotsFor, xCoord, yCoord } from '@/features/narcology/elimination';
import type { Profile } from '@/features/narcology/kinetics';

function Graph(props: { plot: Plot; subject: string }): JSX.Element {
  const plot = props.plot;
  const times = [0, 0.25, 0.5, 0.75, 1];
  const values =
    plot.ceiling === 100
      ? [0, 0.25, 0.5, 0.75, 1]
      : plot.band && !plot.suffix
        ? [0, 0.5, 1]
        : [0, 1 / 3, 2 / 3, 1];
  const measurements = plot.samples
    ?.map((p) => `${numberLabel(p.minutes)} мин — ${p.label} нг/мл`)
    .join(', ');
  const description = [
    props.subject,
    plot.title,
    `Шкала времени до ${numberLabel(plot.end)} ${plot.unit}`,
    measurements,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <div class="narco__body">
      <span class="narco__legend">{plot.title}</span>
      <svg class="narco__chart" role="img" aria-label={description} viewBox="0 0 320 140">
        <For each={values}>
          {(v) => (
            <>
              <line
                class="narco__grid"
                x1={xCoord(0)}
                x2={xCoord(1)}
                y1={yCoord(v)}
                y2={yCoord(v)}
              />
              <text class="narco__tick" x="33" y={yCoord(v) + 3.5} text-anchor="end">
                {numberLabel(v * plot.ceiling)}
                {plot.suffix}
              </text>
            </>
          )}
        </For>
        <For each={times}>
          {(v) => (
            <text class="narco__tick" x={xCoord(v)} y="131" text-anchor="middle">
              {numberLabel(v * plot.end)}
              {v === 1 ? ` ${plot.unit}` : ''}
            </text>
          )}
        </For>
        <Show when={plot.band}>
          <path class="narco__band" d={plot.band} />
        </Show>
        <Show when={plot.line}>
          <path class="narco__curve" d={plot.line} />
        </Show>
        <Show when={plot.repeat}>
          <path class="narco__curve narco__curve--repeat" d={plot.repeat} />
        </Show>
        <For each={plot.samples}>
          {(point) => (
            <>
              <circle
                class="narco__dot"
                classList={{ 'narco__dot--bound': point.below }}
                cx={point.x}
                cy={point.y}
                r="3.4"
              />
              <text class="narco__tick" x={point.x} y={point.y - 9} text-anchor="middle">
                {point.label}
              </text>
            </>
          )}
        </For>
      </svg>
      <Show when={measurements}>
        <span class="narco__meta">{measurements}</span>
      </Show>
    </div>
  );
}

export function EliminationChart(props: { profile: Profile }): JSX.Element {
  const profile = props.profile;
  const plots = plotsFor(profile);
  return (
    <section class="narco__body" aria-label="Динамика концентрации">
      <strong class="narco__label">{profile.subject}</strong>
      <Show when={profile.context}>{(text) => <BriefLinkedText text={text()} />}</Show>
      <Show when={profile.kind === 'decay'}>
        <span class="narco__meta">
          Модель снижения концентрации. За 100% взят уровень в начале каждой фазы. T½ — период
          полувыведения.
        </span>
      </Show>
      <For each={plots}>{(plot) => <Graph plot={plot} subject={profile.subject} />}</For>
      <Show when={profile.kind === 'decay' && plots.some((p) => p.band)}>
        <span class="narco__meta">
          Заливка показывает разброс по T½. Линия соответствует медленному выведению.
        </span>
      </Show>
      <Show when={plots.some((p) => p.repeat)}>
        <span class="narco__meta">
          Пунктир — условное повторное поступление такого же количества через один T½ по верхней
          границе.
        </span>
      </Show>
      <span class="narco__meta">
        По графику нельзя определить длительность симптомов или время выписки.
      </span>
    </section>
  );
}
