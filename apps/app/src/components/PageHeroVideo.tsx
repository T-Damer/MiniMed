import { createEffect, createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import inkPoster from '@/assets/search-ink.jpg';
import {
  createInkShaderController,
  type InkShaderController,
} from '@/components/PageHeroInkShader';
import { subscribeAppPreferences } from '@/state/app-preferences';
import { watchDevicePower } from '@/state/device-power';
import { historyRevealVisible } from '@/state/history-reveal';
import { motionMs, motionRate } from '@/state/motion';
import '@/components/PageHeroVideo.css';

/** Wait briefly past the opening drag/slide frames so GLSL compilation never stalls touch input. */
const SHADER_LAUNCH_DELAY_MS = 110;
/** Keep the canvas mounted while opacity cross-fades back to the static poster before losing GL. */
const SHADER_FADE_OUT_MS = 320;

function InkShaderCanvas(props: {
  readonly active: boolean;
  readonly onFrame: (count: number) => void;
}): JSX.Element {
  let canvasEl: HTMLCanvasElement | undefined;
  const [drawn, setDrawn] = createSignal(false);
  let controller: InkShaderController | undefined;

  onMount(() => {
    if (!canvasEl) return;
    controller = createInkShaderController(canvasEl, (count) => {
      if (count >= 2 && !drawn()) setDrawn(true);
      props.onFrame(count);
    });
    if (controller.supported) {
      controller.start();
    }
    onCleanup(() => {
      controller?.dispose();
      controller = undefined;
      setDrawn(false);
    });
  });

  createEffect(() => {
    if (!controller || !controller.supported) return;
    if (props.active) controller.start();
  });

  return (
    <canvas
      ref={(element) => {
        canvasEl = element;
      }}
      class="page-hero-video__shader"
      classList={{ 'page-hero-video__shader--ready': props.active && drawn() }}
    />
  );
}

/**
 * The search-home artwork stays as a static `<img>` poster at rest (0 GPU/WebGL contexts, 0
 * MediaCodec decode, preserving 120 Hz and battery on Android and showing real artwork on iOS).
 * While the history drawer is revealed at normal power/motion, a lightweight WebGL ink shader
 * launches after the initial gesture frames, smoothly cross-fades in, and smoothly cross-fades
 * back to the static poster before releasing its WebGL context on close.
 */
export function PageHeroVideo(): JSX.Element {
  let band!: HTMLSpanElement;
  const [visible, setVisible] = createSignal(false);
  const [conserve, setConserve] = createSignal(true);
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const [docHidden, setDocHidden] = createSignal(false);
  const [motionOff, setMotionOff] = createSignal(motionRate() === 0);
  const [shaderMounted, setShaderMounted] = createSignal(false);
  const [frames, setFrames] = createSignal(0);

  const shown = () => visible() || historyRevealVisible();
  const shouldAnimate = () =>
    historyRevealVisible() &&
    shown() &&
    !docHidden() &&
    !reducedMotion() &&
    !motionOff() &&
    !conserve();

  createEffect(() => {
    if (shouldAnimate()) {
      if (shaderMounted()) return;
      const delay = motionMs(SHADER_LAUNCH_DELAY_MS);
      if (delay <= 0) {
        setShaderMounted(true);
        return;
      }
      const timer = window.setTimeout(() => {
        setShaderMounted(true);
      }, delay);
      onCleanup(() => window.clearTimeout(timer));
      return;
    }
    if (!shaderMounted()) {
      setFrames(0);
      return;
    }
    const fadeOut = motionMs(SHADER_FADE_OUT_MS);
    if (fadeOut <= 0) {
      setShaderMounted(false);
      setFrames(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setShaderMounted(false);
      setFrames(0);
    }, fadeOut);
    onCleanup(() => window.clearTimeout(timer));
  });

  onMount(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(reduced.matches);
    setDocHidden(document.hidden);
    const onReduced = (): void => {
      setReducedMotion(reduced.matches);
    };
    const onVisibility = (): void => {
      setDocHidden(document.hidden);
    };
    const onPrefs = (): void => {
      setMotionOff(motionRate() === 0);
    };

    const parentView = band.closest<HTMLElement>('.app-view');
    const viewHidden = (): boolean =>
      Boolean(
        parentView &&
          (parentView.hidden ||
            !parentView.classList.contains('active') ||
            parentView.classList.contains('app-view--reader-underlay')),
      );
    const bandInViewport = (): boolean => {
      const rect = band.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const syncVisibility = (intersecting: boolean): void => {
      const hidden = viewHidden();
      // When returning to Search from another tab, IntersectionObserver can lag behind `hidden`
      // removal; fall back to the actual viewport rect so the artwork never stays stuck hidden.
      setVisible(!hidden && (intersecting || bandInViewport()));
    };
    let lastIntersecting = bandInViewport();
    syncVisibility(lastIntersecting);
    const observer = new IntersectionObserver(
      ([entry]) => {
        lastIntersecting = entry?.isIntersecting ?? false;
        syncVisibility(lastIntersecting);
      },
      { threshold: 0.15 },
    );
    observer.observe(band);
    const viewObserver = parentView
      ? new MutationObserver(() => {
          if (viewHidden()) {
            setVisible(false);
            return;
          }
          syncVisibility(true);
          requestAnimationFrame(() => syncVisibility(bandInViewport()));
        })
      : undefined;
    viewObserver?.observe(parentView as HTMLElement, {
      attributes: true,
      attributeFilter: ['hidden', 'class'],
    });

    const stopPower = watchDevicePower((value) => setConserve(value));
    const stopPreferences = subscribeAppPreferences(onPrefs);
    document.addEventListener('visibilitychange', onVisibility);
    reduced.addEventListener('change', onReduced);
    onCleanup(() => {
      observer.disconnect();
      viewObserver?.disconnect();
      stopPower();
      stopPreferences();
      document.removeEventListener('visibilitychange', onVisibility);
      reduced.removeEventListener('change', onReduced);
    });
  });

  return (
    <>
      <span ref={band} class="page-hero-video-anchor" />
      <Portal>
        <div
          class="page-hero-video-layer"
          classList={{ 'page-hero-video-layer--visible': shown() }}
          data-playing={shouldAnimate() ? 'true' : 'false'}
          data-shader-frames={String(frames())}
        >
          <img
            class="page-hero-video page-hero-video__poster"
            src={inkPoster}
            alt=""
            aria-hidden="true"
            decoding="async"
          />
          <Show when={shaderMounted()}>
            <InkShaderCanvas active={shouldAnimate()} onFrame={setFrames} />
          </Show>
        </div>
      </Portal>
    </>
  );
}
