import { For, type JSX } from 'solid-js';
import '@/features/diary/dashboard/diary-opening.css';

const lines = [
  'M2 5 Q10 0 14 4 T26 4 L36 3',
  'M2 17 l5 -3 q-2 6 5 1 t7 0 t9 -1 l8 2 6 -3 q-1 6 6 2 t12 0 l7 -2',
  'M2 26 q6 -6 9 -2 t9 0 l5 -1 5 2 6 -3 4 3 8 -2 6 1 6 -3',
  'M2 34 l6 -3 q-1 7 7 1 t8 1 l7 -2 4 3 8 -2',
  'M2 48 q6 -6 10 -1 t10 0 l7 -2 6 2 8 -3 6 4 7 -2 9 1',
  'M2 56 l6 -2 q-2 6 6 1 t8 0 l6 -2 4 3 9 -2 6 1',
];

export function DiaryOpening(props: {
  readonly label: string;
  readonly overlay?: boolean;
}): JSX.Element {
  return (
    <div
      class="diary-opening"
      classList={{
        'diary-opening--overlay': props.overlay,
        'diary-opening--continuation': !props.overlay,
      }}
      role="status"
    >
      <div class="diary-opening__book" aria-hidden="true">
        <div class="diary-opening__leaf">
          <span class="diary-opening__cover">S</span>
          <span class="diary-opening__paper">
            <svg aria-hidden="true" class="diary-opening__ink" viewBox="0 0 70 66">
              <For each={lines}>{(line) => <path d={line} />}</For>
            </svg>
          </span>
        </div>
        <div class="diary-opening__paper diary-opening__paper--right">
          <svg aria-hidden="true" class="diary-opening__ink" viewBox="0 0 70 66">
            <For each={lines}>
              {(line, i) => (
                <path
                  class="diary-opening__line"
                  style={{ '--line': i() }}
                  d={line}
                  pathLength="1"
                />
              )}
            </For>
          </svg>
        </div>
      </div>
      <span class="diary-opening__label">{props.label}</span>
    </div>
  );
}
