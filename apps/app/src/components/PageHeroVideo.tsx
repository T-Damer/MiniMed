import { createEffect, createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import inkPoster from '@/assets/search-ink.jpg';
import {
  createInkShaderController,
  type InkShaderController,
} from '@/components/PageHeroInkShader';
import { backgroundManager } from '@/managers/background-manager';
import { subscribeAppPreferences } from '@/state/app-preferences';
import { isLowEndDevice, watchDevicePower } from '@/state/device-power';
import { historyRevealVisible } from '@/state/history-reveal';
import { motionMs, motionRate } from '@/state/motion';
import { getThemeStyle, subscribeThemeStyle, type ThemeStyle } from '@/state/theme';
import '@/components/PageHeroVideo.css';

/** Wait briefly past the opening drag/slide frames so GLSL compilation never stalls touch input. */
const SHADER_LAUNCH_DELAY_MS = 110;
/** Play the ink shader briefly on Search Home entrance, then settle on the static poster (PERF6). */
const HOME_SHADER_BURST_MS = 3_000;
/** Keep the canvas mounted slightly past the 850 ms opacity cross-fade so GL never snaps mid-fade. */
const SHADER_FADE_OUT_MS = 960;
/** Play the poster fade-in once per session so returning to a hero-image page never flickers. */
let posterIntroPlayed = false;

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
    if (!controller?.supported) return;
    if (props.active) {
      controller.setMotionScale(1);
      controller.start();
    } else {
      // Gently coast to a near-stop while CSS opacity cross-fades back into the static poster.
      controller.setMotionScale(0.12);
    }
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
 * Search-home and history-drawer ink artwork.
 *
 * Uses a static `<img>` poster instead of `<video>` because Android hardware video playback
 * (`MiMediaCodec`) triggers HyperOS's 60 Hz display refresh-rate cap across the whole window.
 * On capable devices at normal power and motion:
 * - Search Home launches a lightweight WebGL1 ink shader for a 3-second entrance burst and then
 *   cross-fades back to the static poster and releases its WebGL context (0 idle GPU/CPU draw).
 * - Opening the History sidebar animates the shared shader smoothly while open and releases it on
 *   close.
 * On low-end devices (≤3 GB RAM, ≤2 cores, Save-Data), in OS battery saver, at ≤20% battery, or
 * with reduced/disabled motion, both Search Home and the History sidebar stay strictly on the
 * static `<img>` artwork.
 */
export function PageHeroVideo(): JSX.Element {
  let band!: HTMLSpanElement;
  const lowEnd = isLowEndDevice();
  const [themeStyle, setThemeStyle] = createSignal<ThemeStyle>(getThemeStyle());
  const [visible, setVisible] = createSignal(false);
  const [conserve, setConserve] = createSignal(true);
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const [docHidden, setDocHidden] = createSignal(false);
  const [motionOff, setMotionOff] = createSignal(motionRate() === 0);
  const [homeBurstActive, setHomeBurstActive] = createSignal(false);
  const [shaderMounted, setShaderMounted] = createSignal(false);
  const [frames, setFrames] = createSignal(0);
  const [posterIntro, setPosterIntro] = createSignal(!posterIntroPlayed);

  createEffect(() => {
    if (shown() && posterIntro()) {
      posterIntroPlayed = true;
    }
  });

  let homeBurstConsumed = false;
  let homeBurstTimer: number | undefined;

  const clearHomeBurstTimer = (): void => {
    if (homeBurstTimer !== undefined) {
      window.clearTimeout(homeBurstTimer);
      homeBurstTimer = undefined;
    }
  };

  const cleanTheme = () => themeStyle() === 'clean';
  // Only the compact drawer reveals the animated backdrop behind the search sheet.
  const desktop = matchMedia('(min-width: 60rem)');
  const [compact, setCompact] = createSignal(!desktop.matches);
  const onLayout = () => setCompact(!desktop.matches);
  desktop.addEventListener('change', onLayout);
  onCleanup(() => desktop.removeEventListener('change', onLayout));
  const revealed = () => compact() && historyRevealVisible();
  const shown = () => !cleanTheme() && (visible() || revealed());
  const canRunShader = () =>
    !cleanTheme() && !lowEnd && !docHidden() && !reducedMotion() && !motionOff() && !conserve();
  const shouldAnimate = () => canRunShader() && shown() && (revealed() || homeBurstActive());

  createEffect(() => {
    const onHome = visible();
    const hidden = docHidden();
    const allowed = canRunShader();
    if (!onHome || hidden) {
      clearHomeBurstTimer();
      homeBurstConsumed = false;
      setHomeBurstActive(false);
      return;
    }
    if (!allowed) {
      clearHomeBurstTimer();
      setHomeBurstActive(false);
      return;
    }
    if (homeBurstConsumed) return;
    homeBurstConsumed = true;
    const burstDuration = motionMs(SHADER_LAUNCH_DELAY_MS) + motionMs(HOME_SHADER_BURST_MS);
    if (burstDuration <= 0) {
      setHomeBurstActive(false);
      return;
    }
    setHomeBurstActive(true);
    clearHomeBurstTimer();
    homeBurstTimer = window.setTimeout(() => {
      homeBurstTimer = undefined;
      setHomeBurstActive(false);
    }, burstDuration);
  });

  onCleanup(() => {
    clearHomeBurstTimer();
  });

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
    setDocHidden(!backgroundManager.visible());
    const onReduced = (): void => {
      setReducedMotion(reduced.matches);
    };
    const stopBackground = backgroundManager.subscribe((appVisible) => {
      setDocHidden(!appVisible);
    });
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
    const stopThemeStyle = subscribeThemeStyle((next) => setThemeStyle(next));
    reduced.addEventListener('change', onReduced);
    onCleanup(() => {
      observer.disconnect();
      viewObserver?.disconnect();
      stopBackground();
      stopPower();
      stopPreferences();
      stopThemeStyle();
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
            classList={{ 'page-hero-video__poster--intro': posterIntro() }}
            src={inkPoster}
            alt=""
            aria-hidden="true"
            decoding="async"
            onAnimationEnd={() => setPosterIntro(false)}
          />
          <Show when={shaderMounted()}>
            <InkShaderCanvas active={shouldAnimate()} onFrame={setFrames} />
          </Show>
        </div>
      </Portal>
    </>
  );
}
