import { createMemo, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { SickLeaveEntryRows } from '@/features/sick-leave/SickLeavePanel';
import type { SickLeaveData, SickLeaveResult } from '@/features/sick-leave/sick-leave-data';
import { uniqueSickLeaveEntries } from '@/features/sick-leave/sick-leave-view';

export function KrSickLeaveDetails(props: {
  readonly letter: SickLeaveData;
  readonly results: readonly SickLeaveResult[];
}): JSX.Element {
  const entries = createMemo(() => uniqueSickLeaveEntries(props.results));
  return (
    <div class="sick-leave__body">
      <p class="sick-leave__group">Ориентировочные сроки временной нетрудоспособности</p>
      <For each={entries()}>
        {(entry, index) => (
          <SickLeaveEntryRows
            entry={entry}
            group={entry.group !== entries()[index() - 1]?.group ? entry.group : null}
            showTitle
          />
        )}
      </For>
      <p class="sick-leave__source">{props.letter.notes.advisory}</p>
      <p class="sick-leave__source">{props.letter.source.reference}</p>
      <Show when={props.letter.source.mirror}>
        {(url) => (
          <a
            class="kr-brief__reference-link"
            href={url()}
            target="_blank"
            rel="noopener noreferrer"
          >
            Открыть справочник <AppGlyph name="arrow-up-right" class="kr-brief__diagnosis-arrow" />
          </a>
        )}
      </Show>
    </div>
  );
}
