import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { resolveBottomTrayStatus, summarizeDownloadQueueTasks } from '@/app/bottom-tray-state';
import { AppGlyph } from '@/components/AppGlyph';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import { getDownloadQueue } from '@/features/downloads/download-service';
import '@/features/downloads/queue-progress-badge.css';

export function QueueProgressBadge(props: {
  readonly dock?: boolean;
  readonly fallback?: JSX.Element;
}): JSX.Element {
  const queue = getDownloadQueue();
  const read = () =>
    resolveBottomTrayStatus({
      downloads: summarizeDownloadQueueTasks(queue.list(), queue.isOnline()),
    });
  const [status, setStatus] = createSignal(read());
  onMount(() => onCleanup(queue.subscribeProgress(() => setStatus(read()))));
  return (
    <Show when={status()} fallback={props.fallback}>
      {(pill) => (
        <span
          class="queue-progress-badge"
          classList={{ 'queue-progress-badge--dock': props.dock }}
          role="img"
          aria-label={pill().ariaLabel.split('.')[0]}
        >
          <Show
            when={pill().markState === 'paused'}
            fallback={
              <DownloadProgressMark
                state={
                  pill().markState === 'failed'
                    ? 'failed'
                    : pill().markState === 'queued'
                      ? 'queued'
                      : 'running'
                }
                progress={pill().progress}
              />
            }
          >
            <AppGlyph name="download" class="queue-progress-badge__download" />
            <AppGlyph name="pause-fill" class="queue-progress-badge__pause" />
          </Show>
        </span>
      )}
    </Show>
  );
}
