import { type JSX, onCleanup, onMount } from 'solid-js';
import inkPoster from '@/assets/search-ink.jpg';
import inkVideo from '@/assets/search-ink.mp4';
import { motionRate } from '@/state/motion';
import '@/components/PageHeroVideo.css';

const PLAY_SECONDS = 3;

/** The ink artwork moves briefly, then holds its last frame without a looping decoder. */
export function PageHeroVideo(): JSX.Element {
  let video!: HTMLVideoElement;
  onMount(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let finished = false;
    const update = (): void => {
      if (!visible || document.hidden || reduced.matches || motionRate() === 0 || finished) {
        video.pause();
        return;
      }
      void video.play().catch(() => {
        // Autoplay may be unavailable; the poster remains visible.
        finished = true;
        video.pause();
      });
    };
    const time = (): void => {
      if (video.currentTime >= PLAY_SECONDS) {
        finished = true;
        video.pause();
      }
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry?.isIntersecting ?? false;
        update();
      },
      { threshold: 0.15 },
    );
    observer.observe(video);
    video.addEventListener('timeupdate', time);
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);
    onCleanup(() => {
      observer.disconnect();
      video.pause();
      video.removeEventListener('timeupdate', time);
      document.removeEventListener('visibilitychange', update);
      reduced.removeEventListener('change', update);
    });
  });
  return (
    <video
      ref={video}
      class="page-hero-video"
      src={inkVideo}
      poster={inkPoster}
      preload="none"
      muted
      playsinline
      disablepictureinpicture
      tabIndex={-1}
    />
  );
}
