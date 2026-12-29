const bag = document.querySelector<HTMLAnchorElement>('[data-opening]');
const art = bag?.querySelector<HTMLImageElement>('.satchel__art');
const motion = matchMedia('(prefers-reduced-motion: no-preference)');
if (bag && art && bag.dataset.opening) {
  const still = art.src;
  const opening = bag.dataset.opening;
  let navigation: number | undefined;
  let frame = 0;
  const reset = () => {
    cancelAnimationFrame(frame);
    bag.style.removeProperty('--dx');
    bag.style.removeProperty('--dy');
  };
  bag.addEventListener('pointermove', (event) => {
    if (!motion.matches || event.pointerType === 'touch') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const bounds = bag.getBoundingClientRect();
      bag.style.setProperty(
        '--dx',
        `${((event.clientX - bounds.left) / bounds.width - 0.5) * 22}px`,
      );
      bag.style.setProperty(
        '--dy',
        `${((event.clientY - bounds.top) / bounds.height - 0.5) * 18}px`,
      );
    });
  });
  bag.addEventListener('pointerleave', reset);
  motion.addEventListener('change', reset);
  bag.addEventListener('click', (e) => {
    if (!motion.matches || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
      return;
    e.preventDefault();
    if (navigation !== undefined) return;
    const go = () => {
      cancel();
      location.assign(bag.href);
    };
    const cancel = () => {
      clearTimeout(navigation);
      navigation = undefined;
      art.onload = art.onerror = null;
    };
    window.addEventListener('pagehide', cancel, { once: true });
    navigation = window.setTimeout(go, 1100);
    art.onload = () => {
      clearTimeout(navigation);
      navigation = window.setTimeout(go, 650);
    };
    art.onerror = go;
    art.src = opening;
  });
  window.addEventListener('pageshow', () => {
    if (art.src !== still) art.src = still;
    reset();
  });
}
