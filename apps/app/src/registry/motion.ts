/** Mirrors motion-tokens.css for Element.animate; CSS callers use the original vars. */
export const motion = {
  fast: 120,
  base: 180,
  slow: 260,
  ease: 'cubic-bezier(0.32, 0.72, 0, 1)',
  easeOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
} as const;

export const layers = {
  base: 'var(--z-base)',
  raised: 'var(--z-raised)',
  float: 'var(--z-float)',
  stickyChrome: 'var(--z-sticky-chrome)',
} as const;
