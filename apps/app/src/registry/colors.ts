/** CSS owns values and theme changes; typed names prevent a second palette in JS. */
export const colors = {
  paper: 'var(--paper)',
  paperLight: 'var(--paper-light)',
  paperLine: 'var(--paper-line)',
  heroBand: 'var(--page-hero-band)',
} as const;

/** Token name needed when evaluating a page-specific custom property. */
export const colorTokens = { heroBand: '--page-hero-band' } as const;
