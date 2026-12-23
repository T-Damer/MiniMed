/**
 * The boot surface: `#boot-surface` in index.html covers the browser/PWA shell until the first
 * screen paints, and serves the first-run onboarding icon hand-off. On normal Android launches the
 * native AnimatedVectorDrawable splash (`drawable/splash_animated_bag.xml`) IS the splash screen,
 * so `#boot-surface` is removed right before releasing the native splash — avoiding any second-stage
 * logo swap between the native splash and the WebView.
 */
import { motionMs } from '@/state/motion';
import { hasNativeBootBridge, reportNativeBootReady } from '@/state/native-system-ui';

/** MainActivity.SPLASH_EXIT_MS plus a frame: the native fade finishes before ours begins. */
const NATIVE_SPLASH_EXIT_MS = 200;
/** Upper bound for the exit animation at normal speed, in case it never reports finishing. */
const EXIT_FALLBACK_MS = 600;
/** The first screen's code and fonts get this long; after it the surface leaves regardless. */
export const FIRST_SCREEN_WAIT_MS = 1500;

let revealed = false;
let markRevealed: () => void = () => undefined;
const revealedPromise = new Promise<void>((resolve) => {
  markRevealed = resolve;
});

/**
 * Resolves once the boot surface has gone. Heavy start-up work that is not on the first screen
 * (the full module catalog, for one) waits for this so it never stalls the reveal animation.
 */
export function afterBootReveal(): Promise<void> {
  if (!document.getElementById('boot-surface')) return Promise.resolve();
  return revealedPromise;
}

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

/** Resolves once `work` settles (or the wait runs out) and two frames have been painted. */
export async function firstScreenPainted(work: readonly Promise<unknown>[]): Promise<void> {
  await Promise.race([Promise.allSettled(work), delay(FIRST_SCREEN_WAIT_MS)]);
  await nextFrame();
  await nextFrame();
}

export interface BootRevealOptions {
  /**
   * The screen behind the surface takes the surface over instead of the surface fading away (the
   * onboarding: the splash icon flies into its intro). It is called once the native splash has
   * faded onto the surface, receives the function that removes the surface, and resolves true
   * when it has handled the leaving. False (not ready, no animation) falls back to the fade.
   */
  readonly handOff?: (removeSurface: () => void) => Promise<boolean>;
}

export async function revealFromBootSurface(options: BootRevealOptions = {}): Promise<void> {
  if (revealed) return;
  revealed = true;
  performance.mark('minimed:boot-reveal');
  try {
    await leaveBootSurface(options);
  } finally {
    markRevealed();
  }
}

async function leaveBootSurface(options: BootRevealOptions): Promise<void> {
  const surface = document.getElementById('boot-surface');
  // Floating windows load the app in a frame: no native splash there, and no surface to keep.
  const topLevel = window.top === window;
  if (topLevel && hasNativeBootBridge()) {
    if (options.handOff) {
      reportNativeBootReady({ handOff: true });
      await delay(motionMs(NATIVE_SPLASH_EXIT_MS));
      if (surface && (await options.handOff(() => surface.remove()))) return;
    } else {
      // Remove the web boot cover while the native splash still covers the window so the native
      // book-opening splash exits directly onto the already-painted first screen.
      surface?.remove();
      await nextFrame();
      reportNativeBootReady();
      return;
    }
  }
  if (!surface) return;
  if (topLevel && options.handOff && (await options.handOff(() => surface.remove()))) return;
  const icon = surface.querySelector<HTMLElement>('.boot-surface__icon');
  if (
    !topLevel ||
    motionMs(1) === 0 ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    surface.remove();
    return;
  }
  await new Promise<void>((resolve) => {
    const done = (): void => {
      window.clearTimeout(fallback);
      resolve();
    };
    const fallback = window.setTimeout(
      done,
      Math.max(EXIT_FALLBACK_MS, motionMs(EXIT_FALLBACK_MS)),
    );
    surface.addEventListener('animationend', (event) => {
      if (event.target === surface) done();
    });
    surface.classList.add('boot-surface--leaving');
    icon?.classList.add('boot-surface__icon--leaving');
  });
  surface.remove();
}
