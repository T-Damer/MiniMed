import type { CompiledKrBriefing } from '@localmed/contracts';
import { createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { resolveContentUrl } from '@/features/clinical/kr-briefings-load';
import { MediaViewer } from '@/features/library/document-rich-block';
import '@/features/clinical/kr-treatment-map.css';

export function KrTreatmentMap(props: {
  briefing: CompiledKrBriefing;
  hasAppendix: (title: string) => boolean;
  onOpenAppendix: (title: string) => void;
  onOpenTiming?: (() => void) | undefined;
  items: readonly string[];
  renderText: (text: string) => JSX.Element;
}) {
  const [page, setPage] = createSignal(0);
  const [zoom, setZoom] = createSignal(false);
  const figures = () => props.briefing.algorithms ?? [];
  const figure = () => figures()[page()];
  const title = () => figure()?.caption || `Алгоритм ${page() + 1}. ${props.briefing.title}`;
  const image = () => resolveContentUrl(`kr-algorithms/${figure()?.image}`);
  return (
    <div class="kr-map">
      <Show when={figure() && /^[a-f0-9]{64}\.webp$/u.test(figure()?.image ?? '')}>
        <section class="kr-map__original" aria-label="Алгоритмы из приложения Б">
          <div class="kr-map__toolbar">
            <strong>Алгоритмы КР · Приложение Б</strong>
            <Show when={figures().length > 1}>
              <Button
                aria-label="Предыдущая схема"
                disabled={page() === 0}
                onClick={() => setPage(page() - 1)}
              >
                <AppGlyph name="caret-left" />
              </Button>
              <span class="kr-map__count">
                {page() + 1} из {figures().length}
              </span>
              <Button
                aria-label="Следующая схема"
                disabled={page() + 1 === figures().length}
                onClick={() => setPage(page() + 1)}
              >
                <AppGlyph name="caret-right" />
              </Button>
            </Show>
          </div>
          <button
            class="kr-map__preview"
            type="button"
            aria-label="Увеличить схему"
            onClick={() => setZoom(true)}
          >
            <img class="kr-map__image" src={image()} alt={title()} />
            <span class="kr-map__expand">
              <AppGlyph name="arrows-out" />
            </span>
          </button>
          <Show when={props.hasAppendix(figure()?.sourceTitle ?? '')}>
            <Button onClick={() => props.onOpenAppendix(figure()?.sourceTitle ?? '')}>
              Открыть приложение Б
            </Button>
          </Show>
          <MediaViewer
            open={zoom()}
            title={title()}
            zoomMode="image"
            onClose={() => setZoom(false)}
          >
            <figure class="media-viewer__figure">
              <img class="media-viewer__image" src={image()} alt={title()} draggable={false} />
            </figure>
          </MediaViewer>
        </section>
      </Show>
      <Show when={props.items.length}>
        <strong class="kr-map__root">{props.briefing.title}</strong>
        <ul class="kr-map__branches">
          <For each={props.items}>
            {(item) => {
              const condition = item.match(
                /^(?:При |В случае |Если )[^;:.!?]{3,180}?,\s+(?=(?:не )?(?:рекоменд|показан|следует|назнач|провод|выполня|примен|необходимо|рассматрива))/u,
              )?.[0];
              return (
                <li class="kr-map__branch">
                  <Show when={condition}>
                    {(clause) => (
                      <strong class="kr-map__condition">{props.renderText(clause().trim())}</strong>
                    )}
                  </Show>
                  {props.renderText(condition ? item.slice(condition.length) : item)}
                </li>
              );
            }}
          </For>
        </ul>
        <Show when={props.onOpenTiming}>
          {(open) => (
            <Button onClick={() => open()()}>
              Контроль и сроки <AppGlyph name="caret-right" />
            </Button>
          )}
        </Show>
      </Show>
    </div>
  );
}
