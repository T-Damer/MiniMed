import type { TextRange } from '@localmed/contracts';
import { createEffect, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { toast } from 'solid-sonner';
import { AppGlyph } from '@/components/AppGlyph';
import { QueryHighlightedText } from '@/components/HighlightedText';
import {
  type DocumentRenderBlock,
  type DocumentTableBlock,
  type DocumentTableRow,
  visibleImageCaption,
} from '@/features/library/document-rich-block-data';
import { PinchZoomSurface } from '@/features/library/PinchZoomSurface';
import { IMAGE_ZOOM_OPTIONS, usePinchZoom } from '@/features/library/use-pinch-zoom';
import { PrintManager } from '@/features/printing/print-manager';
import { useHistoryLayer } from '@/state/use-history-layer';

interface RichBlockHighlightProps {
  readonly rangeOffset?: number | undefined;
  readonly query?: string | undefined;
  readonly exact?: boolean | undefined;
  readonly fuzzy?: boolean | undefined;
  /** Class of a find match; it also names the `--current` modifier of the active one. */
  readonly matchClass?: string | undefined;
  readonly ranges?: readonly TextRange[] | undefined;
  readonly unitId?: string | undefined;
  readonly activeStart?: number | undefined;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function printableMediaPage(
  title: string,
  body: string,
  tableOrientation?: 'portrait' | 'landscape',
): string {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    .media-print { margin: 0; padding: 1rem; font-family: system-ui, -apple-system, sans-serif; color: #292720; }
    ${
      tableOrientation
        ? `@page { size: A4 ${tableOrientation}; margin: 12mm; }
    @media print { .media-print { padding: 0; } }
    .media-print__table { border-collapse: collapse; width: max-content; max-width: 100%; font-size: 14pt; }
    .media-print__heading { display: table-header-group; }
    .media-print__row { break-inside: avoid; }`
        : ''
    }
    .media-print__cell { border: 1px solid #cbc0a7; padding: 0.25em 0.4em; text-align: left; vertical-align: top; background: #fff; white-space: pre-wrap; overflow-wrap: anywhere; }
    .media-print__image { display: block; max-width: 100%; height: auto; background: #fff; }
    .media-print__caption { margin-top: 0.5rem; font-size: 0.875rem; color: #585349; }
  </style>
</head>
<body class="media-print">
  ${body}
</body>
</html>`;
}

function renderTableMarkup(block: DocumentTableBlock, tableClass: string): string {
  const rows = block.rows.map((row: DocumentTableRow) => {
    const cells = row.cells
      .map((cell) => {
        const tag = cell.header ? 'th' : 'td';
        const rowSpan = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
        const colSpan = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
        const alignment = cell.align ? ` style="text-align:${cell.align}"` : '';
        return `<${tag} class="media-print__cell"${rowSpan}${colSpan}${alignment}>${escapeHtml(cell.text)}</${tag}>`;
      })
      .join('');
    return `<tr class="media-print__row">${cells}</tr>`;
  });
  const caption = block.caption
    ? `<caption class={props.inline ? "document-rich-table__caption" : "media-viewer__table-caption"}>${escapeHtml(block.caption)}</caption>`
    : '';
  const firstIsHeader = block.rows[0]?.cells.every((cell) => cell.header && cell.rowSpan === 1);
  const heading = firstIsHeader
    ? `<thead class="media-print__heading">${rows.shift()}</thead>`
    : '';
  return `<table class="${tableClass}">${caption}${heading}<tbody>${rows.join('')}</tbody></table>`;
}

function buildTablePrintHtml(block: DocumentTableBlock): string {
  const title = block.caption || 'Таблица';
  // At 14 pt the 186 mm printable portrait width is about 75 average characters.
  const wide = block.rows.some(({ cells }) => {
    const columns = cells.reduce((total, cell) => total + cell.colSpan, 0);
    const preferredWidth = cells.reduce(
      (total, cell) => total + Math.min(24, cell.text.trim().length) + 4,
      0,
    );
    return columns >= 6 || (columns >= 3 && preferredWidth > 75);
  });
  return printableMediaPage(
    title,
    renderTableMarkup(
      block,
      wide ? 'media-print__table media-print__table--landscape' : 'media-print__table',
    ),
    wide ? 'landscape' : 'portrait',
  );
}

function buildImagePrintHtml(image: {
  readonly dataUrl: string;
  readonly alt: string;
  readonly title?: string;
}): string {
  const caption = visibleImageCaption(image.alt, image.title);
  const figure = `<figure><img class="media-print__image" src="${escapeHtml(image.dataUrl)}" alt="${escapeHtml(image.alt)}" />${
    caption ? `<figcaption class="media-print__caption">${escapeHtml(caption)}</figcaption>` : ''
  }</figure>`;
  return printableMediaPage(caption || 'Изображение', figure);
}

export function MediaViewer(props: {
  readonly open: boolean;
  readonly title: string;
  /**
   * `image`: the wheel zooms around the cursor, double click / tap zooms to the point and the mouse
   * drags the zoomed picture. `document` (tables): only Ctrl+wheel / trackpad pinch zoom, so the
   * wheel and text selection keep working.
   */
  readonly zoomMode?: 'image' | 'document';
  readonly imageCaption?: JSX.Element;
  readonly printHtmlContent?: () => string;
  readonly onClose: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const pinch = usePinchZoom(
    props.zoomMode === 'image'
      ? { ...IMAGE_ZOOM_OPTIONS }
      : { expandScrollPort: true, wheelZoom: 'ctrl' },
  );
  // A full-screen preview is one history layer: back closes it, not the reader under it.
  useHistoryLayer(
    () => props.open,
    () => props.onClose(),
  );

  createEffect(() => {
    if (!props.open) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      props.onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    onCleanup(() => window.removeEventListener('keydown', handleKeyDown, true));
  });

  createEffect(() => {
    if (props.open) return;
    pinch.reset();
  });

  const handlePrint = (): void => {
    const printHtmlContent = props.printHtmlContent;
    if (!printHtmlContent) return;
    if (!PrintManager.html(printHtmlContent(), props.title)) {
      toast.error('Не удалось открыть окно печати.');
      return;
    }
    props.onClose();
  };

  return (
    <Show when={props.open}>
      <Portal>
        <div class="media-viewer" role="dialog" aria-modal="true" aria-label={props.title}>
          <button
            type="button"
            class="media-viewer__backdrop"
            classList={{ 'media-viewer__backdrop--image': props.zoomMode === 'image' }}
            aria-label="Закрыть просмотр"
            onClick={() => props.onClose()}
          />
          <div
            class="media-viewer__panel"
            classList={{ 'media-viewer__panel--image': props.zoomMode === 'image' }}
          >
            <header
              class="media-viewer__toolbar"
              classList={{ 'media-viewer__toolbar--image': props.zoomMode === 'image' }}
            >
              <Show when={props.zoomMode === 'image'}>
                <span class="media-viewer__counter" role="img" aria-label="Изображение 1 из 1">
                  1/1
                </span>
              </Show>
              <div
                class="media-viewer__toolbar-group"
                classList={{ 'media-viewer__toolbar-group--zoom': props.zoomMode === 'image' }}
              >
                <button
                  type="button"
                  class="media-viewer__toolbar-button"
                  classList={{ 'media-viewer__toolbar-button--image': props.zoomMode === 'image' }}
                  aria-label="Уменьшить"
                  title="Уменьшить"
                  disabled={pinch.scale() <= 1}
                  onClick={() => pinch.zoomOut()}
                >
                  <AppGlyph name="minus" class="media-viewer__toolbar-icon" />
                </button>
                <button
                  type="button"
                  class="media-viewer__toolbar-button media-viewer__zoom-reset"
                  classList={{ 'media-viewer__toolbar-button--image': props.zoomMode === 'image' }}
                  aria-label="Исходный масштаб"
                  title="100%"
                  disabled={pinch.scale() <= 1}
                  onClick={() => pinch.reset()}
                >
                  <span class="media-viewer__zoom-reset-label">100%</span>
                </button>
                <button
                  type="button"
                  class="media-viewer__toolbar-button"
                  classList={{ 'media-viewer__toolbar-button--image': props.zoomMode === 'image' }}
                  aria-label="Увеличить"
                  title="Увеличить"
                  disabled={pinch.scale() >= 3}
                  onClick={() => pinch.zoomIn()}
                >
                  <AppGlyph name="plus" class="media-viewer__toolbar-icon" />
                </button>
              </div>
              <div
                class="media-viewer__toolbar-group"
                classList={{ 'media-viewer__toolbar-group--actions': props.zoomMode === 'image' }}
              >
                <Show when={props.printHtmlContent}>
                  <button
                    type="button"
                    class="media-viewer__toolbar-button"
                    classList={{
                      'media-viewer__toolbar-button--image': props.zoomMode === 'image',
                    }}
                    aria-label="Печать"
                    title="Печать"
                    onClick={handlePrint}
                  >
                    <AppGlyph name="printer" class="media-viewer__toolbar-icon" />
                  </button>
                </Show>
                <button
                  type="button"
                  class="media-viewer__toolbar-button"
                  classList={{
                    'media-viewer__toolbar-button--image': props.zoomMode === 'image',
                    'media-viewer__toolbar-button--close': props.zoomMode === 'image',
                  }}
                  aria-label="Закрыть"
                  title="Закрыть"
                  onClick={props.onClose}
                >
                  <AppGlyph name="close" class="media-viewer__toolbar-icon" />
                </button>
              </div>
            </header>
            <div
              class="media-viewer__content"
              classList={{ 'media-viewer__content--image': props.zoomMode === 'image' }}
            >
              <PinchZoomSurface
                pinch={pinch}
                class={
                  props.zoomMode === 'image'
                    ? 'media-viewer__pinch media-viewer__pinch--image'
                    : 'media-viewer__pinch'
                }
                contentClass={
                  props.zoomMode === 'image'
                    ? 'media-viewer__pinch-content media-viewer__pinch-content--image'
                    : 'media-viewer__pinch-content'
                }
              >
                {props.children}
              </PinchZoomSurface>
            </div>
            <Show when={props.imageCaption}>
              {(caption) => <div class="media-viewer__caption">{caption()}</div>}
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  );
}

function RichTableMarkup(props: {
  readonly block: DocumentTableBlock;
  readonly tableClass: string;
  /** The table sits in the page: its first column is kept from taking the screen from the rest. */
  readonly inline?: boolean;
  /** Keeps the header row and the first column in view while the table scrolls in its box. */
  readonly pinned?: boolean;
  readonly highlight?: RichBlockHighlightProps | undefined;
}): JSX.Element {
  let offset =
    (props.highlight?.rangeOffset ?? 0) +
    (props.block.caption ? props.block.caption.length + 1 : 0);
  return (
    <table class={props.tableClass}>
      <Show when={props.block.caption}>
        {(caption) => (
          <caption>
            <QueryHighlightedText
              text={caption()}
              query={props.highlight?.query ?? ''}
              exact={props.highlight?.exact}
              fuzzy={props.highlight?.fuzzy}
              matchClass={props.highlight?.matchClass}
              ranges={props.highlight?.ranges}
              unitId={props.highlight?.unitId}
              activeStart={props.highlight?.activeStart}
              rangeOffset={props.highlight?.rangeOffset}
            />
          </caption>
        )}
      </Show>
      <tbody>
        <For each={props.block.rows}>
          {(row: DocumentTableRow, rowIndex) => (
            <tr>
              <For each={row.cells}>
                {(cell, columnIndex) => {
                  const cellClass = (): string => {
                    const lead = columnIndex() === 0 && cell.colSpan === 1;
                    const pinRow =
                      props.pinned && rowIndex() === 0 && row.cells.every((value) => value.header);
                    return `${props.inline ? ' document-rich-table__cell--inline' : ' document-rich-table__cell--viewer'}${props.inline && lead ? ' document-rich-table__cell--lead' : ''}${
                      pinRow ? ' document-rich-table__cell--pin-row' : ''
                    }${props.pinned && lead ? ' document-rich-table__cell--pin-column' : ''}`;
                  };
                  const rangeOffset = offset;
                  offset += cell.text.length + 1;
                  const text = (
                    <QueryHighlightedText
                      text={cell.text}
                      query={props.highlight?.query ?? ''}
                      exact={props.highlight?.exact}
                      fuzzy={props.highlight?.fuzzy}
                      matchClass={props.highlight?.matchClass}
                      ranges={props.highlight?.ranges}
                      unitId={props.highlight?.unitId}
                      activeStart={props.highlight?.activeStart}
                      rangeOffset={rangeOffset}
                    />
                  );
                  return (
                    <Show
                      when={cell.header}
                      fallback={
                        <td
                          class={`document-rich-table__cell document-rich-table__cell--${cell.align ?? 'left'}${cellClass()}`}
                          rowSpan={cell.rowSpan}
                          colSpan={cell.colSpan}
                        >
                          {text}
                        </td>
                      }
                    >
                      <th
                        class={`document-rich-table__cell document-rich-table__cell--header document-rich-table__cell--${cell.align ?? 'left'}${cellClass()}`}
                        rowSpan={cell.rowSpan}
                        colSpan={cell.colSpan}
                      >
                        {text}
                      </th>
                    </Show>
                  );
                }}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

function ZoomableImage(props: {
  readonly image: { readonly dataUrl: string; readonly alt: string; readonly title?: string };
  readonly highlight?: RichBlockHighlightProps | undefined;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <button
        type="button"
        class="document-rich-image__control"
        aria-label="Открыть изображение"
        onClick={() => setOpen(true)}
      >
        <PinchZoomSurface
          class="document-rich-image__pinch"
          contentClass="document-rich-image__pinch-content"
          lightbox
        >
          <img
            class="document-rich-image__image"
            src={props.image.dataUrl}
            alt={visibleImageCaption(props.image.alt, props.image.title) || 'Изображение'}
            loading="lazy"
            decoding="async"
          />
        </PinchZoomSurface>
      </button>
      <MediaViewer
        open={open()}
        zoomMode="image"
        title={visibleImageCaption(props.image.alt, props.image.title) || 'Изображение'}
        imageCaption={
          <Show when={visibleImageCaption(props.image.alt, props.image.title)}>
            {(caption) => (
              <QueryHighlightedText
                text={caption()}
                query={props.highlight?.query ?? ''}
                exact={props.highlight?.exact}
                fuzzy={props.highlight?.fuzzy}
                matchClass={props.highlight?.matchClass}
                ranges={props.highlight?.ranges}
                unitId={props.highlight?.unitId}
                activeStart={props.highlight?.activeStart}
              />
            )}
          </Show>
        }
        printHtmlContent={() => buildImagePrintHtml(props.image)}
        onClose={() => setOpen(false)}
      >
        <figure class="media-viewer__figure">
          <img
            class="media-viewer__image"
            src={props.image.dataUrl}
            alt={visibleImageCaption(props.image.alt, props.image.title) || 'Изображение'}
            decoding="async"
          />
        </figure>
      </MediaViewer>
    </>
  );
}

/**
 * A picture of a document (an illustration from the reference images) that opens in the same
 * zoomable preview as the pictures of rich blocks: wheel, double tap and pinch zoom around the
 * point, fitted to the free area of the panel.
 */
export function PreviewableImage(props: {
  readonly src: string;
  readonly alt: string;
  /** Shown under the picture in the preview. */
  readonly caption?: string | undefined;
  readonly openClass: string;
  readonly imageClass: string;
  readonly hidden?: boolean | undefined;
  readonly onError?: (() => void) | undefined;
  /** A separate corner button (an expand icon) that opens the same preview. */
  readonly expand?: { readonly class: string; readonly icon: JSX.Element } | undefined;
  /** A sharper copy for the full-screen preview, looked up only when the preview opens. */
  readonly largeSrc?: (() => Promise<string | null>) | undefined;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [large, setLarge] = createSignal<string | null>(null);
  const openPreview = (): void => {
    setOpen(true);
    const lookup = props.largeSrc;
    if (!lookup || large() !== null) return;
    void lookup()
      .then((url) => {
        if (url) setLarge(url);
      })
      .catch(() => undefined);
  };
  const title = (): string => props.caption || props.alt || 'Изображение';
  return (
    <>
      <button
        type="button"
        class={props.openClass}
        aria-label="Открыть изображение"
        hidden={props.hidden}
        onClick={openPreview}
      >
        <img
          class={props.imageClass}
          src={props.src}
          alt={props.alt}
          loading="lazy"
          onError={() => props.onError?.()}
        />
      </button>
      <Show when={props.expand}>
        {(expand) => (
          <button
            type="button"
            class={expand().class}
            aria-label="Открыть изображение во весь экран"
            hidden={props.hidden}
            onClick={openPreview}
          >
            {expand().icon}
          </button>
        )}
      </Show>
      <MediaViewer
        open={open()}
        zoomMode="image"
        title={title()}
        imageCaption={props.caption}
        onClose={() => setOpen(false)}
      >
        <figure class="media-viewer__figure">
          <img class="media-viewer__image" src={large() ?? props.src} alt={props.alt || title()} />
        </figure>
      </MediaViewer>
    </>
  );
}

const pendingWideMeasures = new Map<HTMLElement, (wide: boolean) => void>();
let wideMeasureFrame: number | undefined;

/**
 * A table inside a section the browser skips (`content-visibility: auto`, far from the screen) is
 * not measured: reading its width would lay that section out — on a long КР whose sections are
 * appended slice by slice, once per slice (PERF5: 611 ms of a 4 s open at 4× CPU). It is measured
 * when its section renders (the resize observer reports the new size) or comes near the screen.
 * The check needs styles only, not layout; engines without it measure as before.
 */
function renderedForMeasure(element: HTMLElement): boolean {
  if (!element.isConnected) return false;
  const check = (
    element as HTMLElement & {
      checkVisibility?: (options: { contentVisibilityAuto: boolean }) => boolean;
    }
  ).checkVisibility;
  return typeof check === 'function' ? check.call(element, { contentVisibilityAuto: true }) : true;
}

/**
 * Whether tables are wider than their box is read for every pending table first and applied after:
 * a table that turns «wide» changes its class, and measuring the next table right after would
 * force a layout of the whole page again, once per table.
 */
function requestWideMeasure(scroller: HTMLElement, apply: (wide: boolean) => void): void {
  if (!renderedForMeasure(scroller)) return;
  pendingWideMeasures.set(scroller, apply);
  if (wideMeasureFrame !== undefined) return;
  // Read in the task after the frame, when the browser has laid the page out: read inside the frame,
  // the widths forced a layout of everything the page had just changed (a jump, a new slice).
  wideMeasureFrame = requestAnimationFrame(() => {
    globalThis.setTimeout(() => {
      wideMeasureFrame = undefined;
      const batch = [...pendingWideMeasures].filter(([element]) => renderedForMeasure(element));
      pendingWideMeasures.clear();
      const measured = batch.map(
        ([element, setter]) => [setter, element.scrollWidth > element.clientWidth + 1] as const,
      );
      for (const [setter, wide] of measured) setter(wide);
    }, 0);
  });
}

function ZoomableTable(props: {
  readonly block: DocumentTableBlock;
  readonly highlight?: RichBlockHighlightProps | undefined;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  // A table wider than the page keeps its header row and first column in view while it scrolls
  // inside its own box (see `document-rich-table__scroller--wide`).
  const [wide, setWide] = createSignal(false);
  const title = () => props.block.caption || 'Таблица из документа';
  const watchWidth = (scroller: HTMLElement): void => {
    const measure = (): void => requestWideMeasure(scroller, setWide);
    // Not measured here: the element is not in the page yet, and a table in a section the browser has
    // not rendered (`content-visibility`) has no size to observe. Both observers report after their
    // first layout, and a table that comes near the screen is measured then.
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    resize?.observe(scroller);
    for (const child of Array.from(scroller.children)) resize?.observe(child);
    // Its first report comes for every table, near or not; only a table near the screen counts.
    const near =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              if (entries.some((entry) => entry.isIntersecting)) measure();
            },
            { rootMargin: '200px' },
          );
    near?.observe(scroller);
    if (!resize && !near) measure();
    onCleanup(() => {
      resize?.disconnect();
      near?.disconnect();
      pendingWideMeasures.delete(scroller);
    });
  };

  return (
    <section class="document-rich-table" aria-label={title()}>
      <div class="document-rich-table__toolbar">
        <button
          type="button"
          class="document-rich-table__zoom"
          aria-label="Открыть таблицу на весь экран"
          title="Открыть таблицу на весь экран"
          onClick={() => setOpen(true)}
        >
          <AppGlyph name="arrows-out" class="document-rich-table__zoom-icon" />
        </button>
      </div>
      <PinchZoomSurface
        class="document-rich-table__pinch"
        contentClass="document-rich-table__pinch-content"
        zoomOptions={{ horizontalPan: true }}
        lightbox
      >
        <div
          ref={watchWidth}
          class="document-rich-table__scroller"
          classList={{ 'document-rich-table__scroller--wide': wide() }}
        >
          <RichTableMarkup
            block={props.block}
            tableClass="document-rich-table__table"
            inline
            pinned={wide()}
            highlight={props.highlight}
          />
        </div>
      </PinchZoomSurface>
      <MediaViewer
        open={open()}
        title={title()}
        printHtmlContent={() => buildTablePrintHtml(props.block)}
        onClose={() => setOpen(false)}
      >
        <div class="media-viewer__table-wrap">
          <RichTableMarkup
            block={props.block}
            tableClass="media-viewer__table"
            highlight={props.highlight}
          />
        </div>
      </MediaViewer>
    </section>
  );
}

export function DocumentRichBlock(props: {
  readonly block: DocumentRenderBlock;
  readonly highlight?: RichBlockHighlightProps | undefined;
  readonly imageReady?: boolean | undefined;
}): JSX.Element {
  if (props.block.kind === 'image') {
    const caption = visibleImageCaption(props.block.alt, props.block.title);
    return (
      <figure class="document-rich-image">
        <Show when={props.imageReady !== false}>
          <ZoomableImage image={props.block} highlight={props.highlight} />
        </Show>
        <Show when={caption}>
          {(value) => (
            <figcaption class="document-rich-image__caption">
              <QueryHighlightedText
                text={value()}
                query={props.highlight?.query ?? ''}
                exact={props.highlight?.exact}
                fuzzy={props.highlight?.fuzzy}
                matchClass={props.highlight?.matchClass}
                ranges={props.highlight?.ranges}
                unitId={props.highlight?.unitId}
                activeStart={props.highlight?.activeStart}
              />
            </figcaption>
          )}
        </Show>
      </figure>
    );
  }
  return <ZoomableTable block={props.block} highlight={props.highlight} />;
}
