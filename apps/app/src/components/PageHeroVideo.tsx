import { createEffect, createSignal, type JSX, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import inkPoster from '@/assets/search-ink.jpg';
import inkVideo from '@/assets/search-ink.mp4';
import { subscribeAppPreferences } from '@/state/app-preferences';
import { watchDevicePower } from '@/state/device-power';
import { historyRevealVisible } from '@/state/history-reveal';
import { motionRate } from '@/state/motion';
import '@/components/PageHeroVideo.css';

/** The user-requested moving artwork is visible only on the active home, at normal power. */
export function PageHeroVideo(): JSX.Element {
  const [video, setVideo] = createSignal<HTMLVideoElement>();
  let band!: HTMLSpanElement;
  const [visible, setVisible] = createSignal(false);
  const shown = () => visible() || historyRevealVisible();
  onMount(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let conserve = true;
    let unavailable = false;
    const update = (): void => {
      const element = video();
      if (!element) return;
      if (
        !shown() ||
        document.hidden ||
        reduced.matches ||
        motionRate() === 0 ||
        conserve ||
        unavailable
      ) {
        element.pause();
        return;
      }
      if (!element.paused) return;
      void element.play().catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        // Autoplay may be unavailable; the poster remains visible.
        unavailable = true;
        element.pause();
      });
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        setVisible(entry?.isIntersecting ?? false);
        update();
      },
      { threshold: 0.15 },
    );
    observer.observe(band);
    createEffect(() => {
      shown();
      update();
    });
    const stopPower = watchDevicePower((value) => {
      conserve = value;
      update();
    });
    const stopPreferences = subscribeAppPreferences(update);
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);
    onCleanup(() => {
      observer.disconnect();
      stopPower();
      stopPreferences();
      video()?.pause();
      document.removeEventListener('visibilitychange', update);
      reduced.removeEventListener('change', update);
    });
  });
  return (
    <>
      <span ref={band} class="page-hero-video-anchor" />
      <Portal>
        <div
          class="page-hero-video-layer"
          classList={{ 'page-hero-video-layer--visible': shown() }}
        >
          <video
            ref={setVideo}
            class="page-hero-video"
            src={inkVideo}
            poster={inkPoster}
            preload="none"
            muted
            loop
            playsinline
            disablepictureinpicture
            tabIndex={-1}
          />
        </div>
      </Portal>
    </>
  );
}
