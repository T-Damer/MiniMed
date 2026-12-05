import type { CompiledKrBriefing } from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { buildKrCarePath } from '@/features/clinical/clinicalPathNodes';

export function KrCarePath(props: {
  briefing: CompiledKrBriefing;
  renderText: (text: string) => JSX.Element;
  hasSource: (title: string) => boolean;
  openSource: (title: string) => void;
}) {
  const path = createMemo(() => buildKrCarePath(props.briefing));
  return (
    <ol class="kr-path" aria-label="Клинический маршрут">
      <For each={path()}>
        {(phase) => {
          const [more, setMore] = createSignal(false);
          const [selected, setSelected] = createSignal(-1);
          const active = () => phase.nodes[selected()];
          const shown = () =>
            more() || phase.nodes.length < 6 ? phase.nodes : phase.nodes.slice(0, 3);
          return (
            <li class="kr-path__phase">
              <span class="kr-path__marker">
                <AppGlyph name={phase.glyph} />
              </span>
              <div class="kr-path__body">
                <strong class="kr-path__heading">{phase.title}</strong>
                <div class="kr-path__choices">
                  <For each={shown()}>
                    {(node, i) => (
                      <button
                        type="button"
                        class="kr-path__choice"
                        aria-expanded={selected() === i()}
                        classList={{ 'kr-path__choice--active': selected() === i() }}
                        onClick={() => setSelected(selected() === i() ? -1 : i())}
                      >
                        {node.label}
                      </button>
                    )}
                  </For>
                  <Show when={phase.nodes.length >= 6}>
                    <button
                      type="button"
                      class="kr-path__more"
                      aria-expanded={more()}
                      onClick={() => {
                        if (more() && selected() >= 3) setSelected(-1);
                        setMore(!more());
                      }}
                    >
                      {more() ? 'Свернуть' : 'Ещё ' + (phase.nodes.length - 3)}
                    </button>
                  </Show>
                </div>
                <Show when={active()}>
                  {(node) => (
                    <div class="kr-path__detail">
                      <For each={node().statements}>
                        {(statement) => (
                          <div class="kr-path__record">
                            <p class="kr-path__statement">{props.renderText(statement.text)}</p>
                            <Show when={statement.quote && statement.quote !== statement.text}>
                              <details class="kr-path__quote">
                                <summary>Цитата из КР</summary>
                                {props.renderText(statement.quote ?? '')}
                              </details>
                            </Show>
                            <Show
                              when={props.hasSource(statement.source)}
                              fallback={<small class="kr-path__citation">{statement.source}</small>}
                            >
                              <button
                                type="button"
                                class="kr-path__source"
                                onClick={() => props.openSource(statement.source)}
                              >
                                {statement.source} ↗
                              </button>
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  )}
                </Show>
              </div>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
