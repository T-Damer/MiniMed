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
import { motionRate } from '@/state/motion';
import '@/components/PageHeroVideo.css';

/**
 * The search-home artwork stays as a static `<img>` poster at rest (0 GPU/WebGL contexts, 0
 * MediaCodec decode, preserving 120 Hz and battery on Android and showing real artwork on iOS).
 * While the history drawer is revealed at normal power/motion, a seamless WebGL ink shader mounts
 * and cross-fades in, then stops and releases its WebGL context on close.
 */
export function PageHeroVideo(): JSX.Element {
  let band!: HTMLSpanElement;
  const [visible, setVisible] = createSignal(false);
  const [conserve, setConserve] = createSignal(true);
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const [docHidden, setDocHidden] = createSignal(false);
  const [motionOff, setMotionOff] = createSignal(motionRate() === 0);
  const [shaderReady, setShaderReady] = createSignal(false);
  const [frames, setFrames] = createSignal(0);

  const shown = () => visible() || historyRevealVisible();
  const shouldAnimate = () =>
    historyRevealVisible() &&
    shown() &&
    !docHidden() &&
    !reducedMotion() &&
    !motionOff() &&
    !conserve();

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

  const mountCanvas = (canvas: HTMLCanvasElement): void => {
    setShaderReady(false);
    setFrames(0);
    const controller: InkShaderController = createInkShaderController(canvas, (count) => {
      if (count === 1) setShaderReady(true);
      setFrames(count);
    });
    createEffect(() => {
      if (shouldAnimate() && controller.supported) {
        controller.start();
      } else {
        controller.stop();
      }
    });
    onCleanup(() => {
      controller.dispose();
      setShaderReady(false);
    });
  };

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
          <Show when={shouldAnimate()}>
            <canvas
              ref={mountCanvas}
              class="page-hero-video__shader"
              classList={{ 'page-hero-video__shader--ready': shaderReady() }}
            />
          </Show>
        </div>
      </Portal>
    </>
  );
}
