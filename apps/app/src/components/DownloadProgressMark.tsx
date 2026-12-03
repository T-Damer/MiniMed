import { type JSX, Match, Switch } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';

import '@/components/DownloadProgressMark.css';

export type DownloadProgressMarkState = 'queued' | 'running' | 'failed' | 'done';

/**
 * One download status mark: a compact clock ring while work waits in the queue, an exclamation
 * badge on failure, a check once it is done, otherwise a round progress pie that keeps its size
 * however tight the surrounding row is.
 */
export function DownloadProgressMark(props: {
  readonly state: DownloadProgressMarkState;
  /** 0–1, or null while the total size is unknown. */
  readonly progress: number | null;
  /** The work has no measurable progress right now (connecting, installing): the pie turns. */
  readonly busy?: boolean;
  readonly class?: string;
}): JSX.Element {
  const degrees = () => Math.round(Math.max(0, Math.min(1, props.progress ?? 0.08)) * 360);
  return (
    <Switch
      fallback={
        <span
          class={`download-progress-mark ${props.class ?? ''}`.trim()}
          classList={{
            'download-progress-mark--busy': props.busy === true,
          }}
          style={{ '--download-progress-mark-degrees': `${degrees()}deg` }}
          aria-hidden="true"
        />
      }
    >
      <Match when={props.state === 'queued'}>
        <span
          class={`download-progress-mark download-progress-mark--queued ${props.class ?? ''}`.trim()}
          aria-hidden="true"
        >
          <svg
            class="download-progress-mark__svg"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="9"
              cy="9"
              r="7.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-opacity="0.45"
            />
            <path
              d="M9 5.25V9L11.75 10.6"
              stroke="currentColor"
              stroke-width="1.65"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </Match>
      <Match when={props.state === 'failed'}>
        <span
          class={`download-progress-mark download-progress-mark--failed ${props.class ?? ''}`.trim()}
          aria-hidden="true"
        >
          <svg
            class="download-progress-mark__svg"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
          >
            <path d="M9 4.5V9.85" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
            <circle cx="9" cy="13.2" r="1.15" fill="currentColor" />
          </svg>
        </span>
      </Match>
      <Match when={props.state === 'done'}>
        <span
          class={`download-progress-mark download-progress-mark--done ${props.class ?? ''}`.trim()}
          aria-hidden="true"
        >
          <AppGlyph name="check" class="download-progress-mark__glyph" />
        </span>
      </Match>
    </Switch>
  );
}
