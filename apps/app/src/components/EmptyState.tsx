import { type JSX, onCleanup, onMount, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';

import '@/components/EmptyState.css';

/**
 * What a list shows while it has nothing (owner 2026-11-01, AGENTS.md «Empty states»): icon, a
 * line or two of text and the actions, centred in the empty space below the header — never stuck
 * to the top of an empty screen. It measures where it starts and fills the rest of the viewport
 * (above the bottom bar), so the page still does not scroll.
 */
export function EmptyState(props: {
  readonly glyph: AppGlyphName;
  readonly title: string;
  /** Embedded in a sheet, card or an already sized panel. */
  readonly compact?: boolean;
  readonly headingLevel?: 1 | 2;
  readonly text?: string;
  /** Buttons, the main one first. */
  readonly actions?: JSX.Element;
  readonly class?: string;
  readonly 'data-testid'?: string;
}): JSX.Element {
  let element: HTMLDivElement | undefined;

  const measure = (): void => {
    if (!element) return;
    const top = element.getBoundingClientRect().top + window.scrollY;
    element.style.setProperty('--empty-state-top', `${Math.max(0, Math.round(top))}px`);
  };

  onMount(() => {
    if (props.compact) return;
    measure();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(document.documentElement);
    if (element?.parentElement) observer.observe(element.parentElement);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    });
  });

  return (
    <div
      ref={element}
      class={`ui-empty-state${props.class ? ` ${props.class}` : ''}`}
      classList={{ 'ui-empty-state--compact': props.compact }}
      data-testid={props['data-testid']}
    >
      <div class="ui-empty-state__body">
        <span class="ui-empty-state__badge" aria-hidden="true">
          <AppGlyph name={props.glyph} class="ui-empty-state__glyph" />
        </span>
        <Show
          when={props.headingLevel === 1}
          fallback={<h2 class="ui-empty-state__title">{props.title}</h2>}
        >
          <h1 class="ui-empty-state__title">{props.title}</h1>
        </Show>
        <Show when={props.text}>
          <p class="ui-empty-state__text">{props.text}</p>
        </Show>
        <Show when={props.actions}>
          <div class="ui-empty-state__actions">{props.actions}</div>
        </Show>
      </div>
    </div>
  );
}
