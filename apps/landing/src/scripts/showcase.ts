const controls = document.querySelectorAll<HTMLButtonElement>('[data-feature]');
const panels = document.querySelectorAll<HTMLElement>('[data-feature-panel]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let lastInteraction = performance.now();

const select = (control: HTMLButtonElement) => {
  for (const button of controls) {
    const selected = button === control;
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('showcase__control--active', selected);
  }
  for (const panel of panels) {
    panel.inert = panel.dataset.featurePanel !== control.dataset.feature;
    panel.classList.toggle('showcase-panel--inactive', panel.inert);
  }
  const book = document.querySelector('.field-book');
  if (!reducedMotion.matches && book) {
    for (const animation of book.getAnimations({ subtree: true })) {
      animation.currentTime = 0;
      animation.play();
    }
  }
};
for (const control of controls) control.addEventListener('click', () => select(control));
const resetIdle = () => {
  lastInteraction = performance.now();
};
for (const eventName of [
  'pointerdown',
  'pointermove',
  'keydown',
  'input',
  'scroll',
  'focusin',
  'close',
]) {
  document.addEventListener(eventName, resetIdle, { capture: true, passive: true });
}
const advance = () => {
  if (reducedMotion.matches || document.hidden || document.querySelector('dialog[open]')) {
    resetIdle();
    return;
  }
  if (performance.now() - lastInteraction < 30_000) return;
  const index = Array.from(controls).findIndex(
    (control) => control.getAttribute('aria-pressed') === 'true',
  );
  const next = controls[(index + 1) % controls.length];
  if (next) select(next);
  resetIdle();
};
let interval: number | undefined;
let inView = false;
function syncTimer() {
  resetIdle();
  if (interval !== undefined) window.clearInterval(interval);
  interval =
    !document.hidden && inView && !reducedMotion.matches
      ? window.setInterval(advance, 1000)
      : undefined;
}
document.addEventListener('visibilitychange', syncTimer);
reducedMotion.addEventListener('change', syncTimer);
const showcase = document.querySelector('[data-showcase]');
if (showcase) {
  new IntersectionObserver(([entry]) => {
    inView = Boolean(entry?.isIntersecting);
    syncTimer();
  }).observe(showcase);
}
