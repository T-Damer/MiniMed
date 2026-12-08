import type { CompiledKrBriefing } from '@localmed/contracts';
import { createSignal, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { KrCarePath } from '@/features/clinical/KrCarePath';
import { resolveContentUrl } from '@/features/clinical/kr-briefings-load';
import type { KrSchemeDocumentSection } from '@/features/clinical/kr-scheme-resolve';
import { MediaViewer } from '@/features/library/document-rich-block';
import '@/features/clinical/kr-treatment-map.css';

export function KrTreatmentMap(props: {
  briefing: CompiledKrBriefing;
  sections?: readonly KrSchemeDocumentSection[];
  hasSource: (title: string) => boolean;
  onOpenSource: (title: string) => void;
  renderText: (text: string) => JSX.Element;
}) {
  const [page, setPage] = createSignal(0);
  const [originalOpen, setOriginalOpen] = createSignal(false);
  const [zoom, setZoom] = createSignal(false);
  const figures = () => props.briefing.algorithms ?? [];
  const figure = () => figures()[page()];
  const title = () => figure()?.caption || `Алгоритм ${page() + 1}. ${props.briefing.title}`;
  const image = () => resolveContentUrl(`kr-algorithms/${figure()?.image}`);
  return (
    <div class="kr-map">
      <KrCarePath
        briefing={props.briefing}
        sections={props.sections}
        renderText={props.renderText}
        hasSource={props.hasSource}
        openSource={props.onOpenSource}
      />
      <Show when={figure() && /^[a-f0-9]{64}\.webp$/u.test(figure()?.image ?? '')}>
        <details
          class="kr-map__original"
          onToggle={(event) => setOriginalOpen(event.currentTarget.open)}
        >
          <summary class="kr-map__summary">Оригинал · Приложение Б</summary>
          <Show when={originalOpen()}>
            <div class="kr-map__toolbar">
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
            <Show when={props.hasSource(figure()?.sourceTitle ?? '')}>
              <Button onClick={() => props.onOpenSource(figure()?.sourceTitle ?? '')}>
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
          </Show>
        </details>
      </Show>
    </div>
  );
}
