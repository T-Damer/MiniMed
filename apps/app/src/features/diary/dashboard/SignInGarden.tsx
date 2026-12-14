import { For, type JSX } from 'solid-js';

/** Each leaf grows from the end of its own quadratic stem segment. */
const leaves = [
  { bend: '28 287', x: 40, y: 260, turn: -21, size: 1.1, tone: 'deep' },
  { bend: '47 244', x: 58, y: 228, turn: -116, size: 1.18, tone: 'young' },
  { bend: '68 214', x: 78, y: 199, turn: -10, size: 1.24, tone: 'young' },
  { bend: '88 184', x: 95, y: 165, turn: -123, size: 1.06, tone: 'deep' },
  { bend: '101 148', x: 108, y: 132, turn: -17, size: 1.12, tone: 'deep' },
  { bend: '115 116', x: 125, y: 102, turn: -110, size: 0.94, tone: 'warm' },
  { bend: '135 88', x: 149, y: 76, turn: 5, size: 0.91, tone: 'young' },
  { bend: '157 69', x: 167, y: 63, turn: -94, size: 0.76, tone: 'young' },
  { bend: '173 59', x: 179, y: 56, turn: -33, size: 0.8, tone: 'deep' },
] as const;

const stem = `M26 310 ${leaves.map(({ bend, x, y }) => `Q${bend} ${x} ${y}`).join(' ')}`;

function Vine(props: { readonly corner: 'start' | 'end' }): JSX.Element {
  return (
    <svg
      class={`diary-garden__vine diary-garden__vine--${props.corner}`}
      viewBox="0 0 240 336"
      aria-hidden="true"
    >
      <path class="diary-garden__stem" d={stem} />
      <For each={leaves}>
        {(leaf) => (
          <g transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.turn}) scale(${leaf.size})`}>
            <path
              class={`diary-garden__blade--${leaf.tone}`}
              d="M0 0 C10 -3 13 -22 49 -11 C34 -7 27 14 0 0Z"
            />
            <path class="diary-garden__rib" d="M0 0 Q23 -5 41 -10 M13 -3 L21 -10 M21 -5 L31 -4" />
          </g>
        )}
      </For>
    </svg>
  );
}

export function SignInGarden(): JSX.Element {
  return (
    <div class="diary-garden" aria-hidden="true">
      <Vine corner="start" />
      <Vine corner="end" />
    </div>
  );
}
