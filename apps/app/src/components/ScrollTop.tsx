import { createEffect, createSignal, type JSX, on, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { motionMs } from '@/state/motion';

import '@/components/scroll-top.css';

/** The button appears once the page is scrolled past this many screens. */
const SHOW_AFTER_SCREENS = 1.5;
/** The fade matches `--motion-base`; the button leaves the layout once it has faded. */
const FADE_MS = 180;

export interface ScrollTopProps {
  /**
   * A scroller of its own (a full-screen reader) that takes over from the page while it exists;
   * called on every scroll, so it may come and go.
   */
  readonly scroller?: () => HTMLElement | null | undefined;
  readonly showAfterScreens?: number | undefined;
}

function withoutMotion(): boolean {
  return motionMs(1) === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Coalesce scroll checks so fast 120 Hz flings never trigger forced layout on every frame. */
const SCROLL_CHECK_THROTTLE_MS = 140;
/** Re-measure document scrollHeight at most twice per second when showAfterScreens is set. */
const SCROLL_HEIGHT_TTL_MS = 500;

/** Shared scroll-to-top control, fixed above the bottom navigation at the right edge. */
export function ScrollTop(props: ScrollTopProps): JSX.Element {
  const [far, setFar] = createSignal(false);
  const [mounted, setMounted] = createSignal(false);
  const [shown, setShown] = createSignal(false);

  let cachedWindowHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
  let cachedScrollHeight = 0;
  let scrollHeightMeasuredAt = 0;

  const scrolledFar = (): boolean => {
    const scroller = props.scroller?.();
    const height = scroller ? scroller.clientHeight : cachedWindowHeight;
    const top = scroller ? scroller.scrollTop : window.scrollY;
    const distance = props.showAfterScreens;
    if (distance === undefined) return top > height * SHOW_AFTER_SCREENS;
    if (top <= 0) return false;
    // A short feed can reach its end before it has moved even half a screen.
    const now = performance.now();
    let scrollHeight: number;
    if (scroller) {
      scrollHeight = scroller.scrollHeight;
    } else {
      if (now - scrollHeightMeasuredAt > SCROLL_HEIGHT_TTL_MS || cachedScrollHeight <= 0) {
        cachedScrollHeight = document.documentElement.scrollHeight;
        scrollHeightMeasuredAt = now;
      }
      scrollHeight = cachedScrollHeight;
    }
    return top > Math.min(height * distance, Math.max(0, (scrollHeight - height) / 2));
  };

  onMount(() => {
    let frame: number | undefined;
    let throttleTimer: number | undefined;
    let lastCheckedAt = 0;
    const runCheck = (): void => {
      frame = undefined;
      lastCheckedAt = performance.now();
      setFar(scrolledFar());
    };
    const schedule = (): void => {
      if (frame !== undefined || throttleTimer !== undefined) return;
      const elapsed = performance.now() - lastCheckedAt;
      if (elapsed >= SCROLL_CHECK_THROTTLE_MS) {
        frame = requestAnimationFrame(runCheck);
      } else {
        throttleTimer = window.setTimeout(() => {
          throttleTimer = undefined;
          if (frame === undefined) frame = requestAnimationFrame(runCheck);
        }, SCROLL_CHECK_THROTTLE_MS - elapsed);
      }
    };
    const onScroll = (event: Event): void => {
      const target = event.target;
      const scroller = props.scroller?.();
      if (scroller) {
        if (target !== scroller) return;
      } else if (
        target !== document &&
        target !== document.documentElement &&
        target !== document.body &&
        target !== window
      ) {
        return;
      }
      schedule();
    };
    const onResize = (): void => {
      cachedWindowHeight = window.innerHeight;
      scrollHeightMeasuredAt = 0;
      schedule();
    };
    const onScrollEnd = (): void => {
      if (throttleTimer !== undefined) {
        window.clearTimeout(throttleTimer);
        throttleTimer = undefined;
      }
      if (frame === undefined) frame = requestAnimationFrame(runCheck);
    };
    // Capture: a full-screen reader scrolls inside itself and its scroll events do not bubble.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('scrollend', onScrollEnd, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    setFar(scrolledFar());
    onCleanup(() => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('scrollend', onScrollEnd);
      window.removeEventListener('resize', onResize);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (throttleTimer !== undefined) window.clearTimeout(throttleTimer);
    });
  });

  // In: mount, then show a frame later so the transition has a start. Out: fade, then unmount.
  createEffect(
    on(far, (isFar) => {
      if (isFar) {
        setMounted(true);
        const frame = requestAnimationFrame(() => setShown(true));
        onCleanup(() => cancelAnimationFrame(frame));
        return;
      }
      setShown(false);
      const timer = window.setTimeout(() => setMounted(false), motionMs(FADE_MS));
      onCleanup(() => window.clearTimeout(timer));
    }),
  );

  const scrollToTop = (): void => {
    const scroller = props.scroller?.();
    const target: Pick<Element | Window, 'scrollTo'> = scroller ?? window;
    const position = (): number => (scroller ? scroller.scrollTop : window.scrollY);
    target.scrollTo({ top: 0, behavior: withoutMotion() ? 'auto' : 'smooth' });
    // A list that measures its rows while the page scrolls can make the smooth scroll stop short:
    // when it ends away from the top, finish the job at once.
    document.addEventListener(
      'scrollend',
      () => {
        if (position() > 1) target.scrollTo({ top: 0, behavior: 'auto' });
      },
      { once: true },
    );
  };

  const button = (): JSX.Element => (
    <Button
      type="button"
      variant="icon"
      class={`scroll-top-button scroll-top-button--fixed${shown() ? ' scroll-top-button--shown' : ''}`}
      aria-label="Наверх"
      title="Наверх"
      onClick={scrollToTop}
      icon={<AppGlyph name="arrow-up" class="scroll-top-button__icon" />}
    />
  );

  return (
    <Show when={mounted()}>
      <Portal>{button()}</Portal>
    </Show>
  );
}
