import type { CompiledKrBriefing } from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { buildKrCarePath, carePathDisplayText } from '@/features/clinical/clinicalPathNodes';
import {
  type KrSchemeDocumentSection,
  resolveCarePathReferencedExcerpts,
} from '@/features/clinical/kr-scheme-resolve';

export function KrCarePath(props: {
  briefing: CompiledKrBriefing;
  sections?: readonly KrSchemeDocumentSection[] | undefined;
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
          const [selected, setSelected] =
            createSignal<(typeof phase.groups)[number]['nodes'][number]>();
          const shown = () =>
            more() || phase.groups.length < 6 ? phase.groups : phase.groups.slice(0, 3);
          return (
            <li class="kr-path__phase">
              <div class="kr-path__rail" aria-hidden="true">
                <span class="kr-path__marker">
                  <AppGlyph name={phase.glyph} />
                </span>
              </div>
              <div class="kr-path__body">
                <strong class="kr-path__heading">{phase.title}</strong>
                <ul class="kr-path__choices">
                  <For each={shown()}>
                    {(group) => (
                      <li
                        class="kr-path__node"
                        classList={{ 'kr-path__node--conditional': !!group.condition }}
                      >
                        <Show when={group.condition}>
                          <span aria-hidden="true" class="kr-path__elbow" />
                        </Show>
                        <div class="kr-path__content">
                          <Show when={group.condition}>
                            <span class="kr-path__condition">{group.condition}</span>
                          </Show>
                          <For each={group.nodes}>
                            {(node) => (
                              <div class="kr-path__action">
                                <button
                                  type="button"
                                  class="kr-path__choice"
                                  aria-label={
                                    group.condition
                                      ? `${group.condition}. ${node.label}`
                                      : undefined
                                  }
                                  aria-expanded={selected() === node}
                                  classList={{ 'kr-path__choice--active': selected() === node }}
                                  onClick={() =>
                                    setSelected(selected() === node ? undefined : node)
                                  }
                                >
                                  {node.label}
                                </button>
                                <Show when={selected() === node}>
                                  <div class="kr-path__detail">
                                    <For each={node.statements}>
                                      {(statement) => {
                                        const text = () => statement.quote ?? statement.text;
                                        const referenced = () =>
                                          props.sections
                                            ? resolveCarePathReferencedExcerpts(
                                                text(),
                                                props.sections,
                                              )
                                            : null;
                                        const targetSource = () =>
                                          referenced()?.targetTitle ?? statement.source;
                                        return (
                                          <div class="kr-path__record">
                                            <Show
                                              when={referenced()}
                                              fallback={
                                                <p class="kr-path__statement">
                                                  {props.renderText(carePathDisplayText(text()))}
                                                </p>
                                              }
                                            >
                                              {(resolved) => (
                                                <For each={resolved().paragraphs}>
                                                  {(paragraph) => (
                                                    <p class="kr-path__statement">
                                                      {props.renderText(
                                                        carePathDisplayText(paragraph),
                                                      )}
                                                    </p>
                                                  )}
                                                </For>
                                              )}
                                            </Show>

                                            <Show
                                              when={props.hasSource(targetSource())}
                                              fallback={
                                                <small class="kr-path__citation">
                                                  {targetSource()}
                                                </small>
                                              }
                                            >
                                              <button
                                                type="button"
                                                class="kr-path__source"
                                                onClick={() => props.openSource(targetSource())}
                                              >
                                                {targetSource()} ↗
                                              </button>
                                            </Show>
                                          </div>
                                        );
                                      }}
                                    </For>
                                  </div>
                                </Show>
                              </div>
                            )}
                          </For>
                        </div>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={phase.groups.length >= 6}>
                  <button
                    type="button"
                    class="kr-path__more"
                    aria-expanded={more()}
                    onClick={() => {
                      if (
                        more() &&
                        phase.groups
                          .slice(3)
                          .some((group) => group.nodes.some((node) => node === selected()))
                      )
                        setSelected(undefined);
                      setMore(!more());
                    }}
                  >
                    {more() ? 'Свернуть' : `Ещё ${phase.groups.length - 3}`}
                  </button>
                </Show>
              </div>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
