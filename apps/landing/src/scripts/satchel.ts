import { renderer } from '@landing/scripts/renderer';

const motion = matchMedia('(prefers-reduced-motion: no-preference)');
function display(emblem: HTMLAnchorElement, canvas: HTMLCanvasElement) {
  const snake = emblem.dataset.emblem === 'staff';
  let draw = renderer(canvas, snake);
  if (!draw) return;
  let visible = false,
    frame = 0,
    started = performance.now(),
    opening = 0;
  let x = 0,
    y = 0,
    dx = 0,
    dy = 0;
  const render = (time: number) => {
    frame = 0;
    if (!draw || !visible || document.hidden) return;
    const moving = motion.matches;
    const enter = moving ? Math.max(0, 1 - (time - started) / 750) ** 3 : 0;
    const fraction = opening ? Math.min(1, Math.max(0, (time - opening) / 480)) : 0;
    const open = 1 - (1 - fraction) ** 3;
    x += (dx - x) * 0.21;
    y += (dy - y) * 0.21;
    const scroll = moving ? Math.max(0, -emblem.getBoundingClientRect().top) / innerHeight : 0;
    const turn = (snake ? -0.07 : -0.11) + enter * 0.59 + x * 0.38 - scroll * 0.55 - open * 0.32;
    if (moving) {
      emblem.style.setProperty('--dx', `${x * 22}px`);
      emblem.style.setProperty('--dy', `${y * 18}px`);
    }
    draw(turn, (snake ? 0.04 : 0.15) + y * 0.15 + open * 0.23, open);
    emblem.classList.add('satchel--ready');
    if (opening && fraction >= 1) {
      opening = 0;
      location.assign(emblem.href);
      return;
    }
    if (moving && (opening || enter > 0 || Math.abs(dx - x) + Math.abs(dy - y) > 0.002)) schedule();
  };
  function schedule() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
  }
  function reset() {
    dx = dy = 0;
    emblem.style.removeProperty('--dx');
    emblem.style.removeProperty('--dy');
    if (!motion.matches) x = y = 0;
    schedule();
  }
  new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    if (visible) {
      started = performance.now();
      schedule();
    } else if (opening) {
      opening = 0;
      location.assign(emblem.href);
    }
  }).observe(emblem);
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    draw = undefined;
    emblem.classList.remove('satchel--ready');
    if (opening) {
      opening = 0;
      location.assign(emblem.href);
    }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    draw = renderer(canvas, snake);
    schedule();
  });
  const follow = (event: PointerEvent) => {
    if (!visible || document.hidden || !motion.matches || event.pointerType === 'touch') return;
    const rect = snake ? emblem.getBoundingClientRect() : undefined;
    dx = (event.clientX - (rect?.left ?? 0)) / (rect?.width ?? innerWidth) - 0.5;
    dy = (event.clientY - (rect?.top ?? 0)) / (rect?.height ?? innerHeight) - 0.5;
    schedule();
  };
  if (snake) {
    emblem.addEventListener('pointermove', follow);
    emblem.addEventListener('pointerleave', reset);
  } else {
    window.addEventListener('pointermove', follow, { passive: true });
    window.addEventListener('blur', reset);
  }
  emblem.addEventListener('click', (e) => {
    if (
      snake ||
      !draw ||
      !visible ||
      !motion.matches ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      e.button !== 0
    )
      return;
    e.preventDefault();
    opening ||= performance.now();
    schedule();
  });
  motion.addEventListener('change', reset);
  window.addEventListener(
    'scroll',
    () => {
      if (motion.matches) schedule();
    },
    { passive: true },
  );
  window.addEventListener('resize', schedule);
  window.addEventListener('pageshow', reset);
  window.addEventListener('pagehide', () => {
    opening = 0;
    cancelAnimationFrame(frame);
    frame = 0;
  });
  document.addEventListener('visibilitychange', schedule);
}
const emblem = document.querySelector<HTMLAnchorElement>('[data-emblem]');
const canvas = emblem?.querySelector('canvas');
if (emblem && canvas) display(emblem, canvas);
