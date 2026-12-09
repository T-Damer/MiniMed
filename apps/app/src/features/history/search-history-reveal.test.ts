import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, 'search-history-reveal.css'), 'utf8');

describe('history row depth', () => {
  it('uses the row entry scroll range rather than a time-driven loop', () => {
    expect(css).toContain('@supports (animation-timeline: view())');
    expect(css).toContain('animation-timeline: view(block)');
    expect(css).toContain('animation-range: entry 0% entry 100%');
    const depth = css.slice(css.indexOf('@keyframes history-entry-depth'));
    expect(depth).toContain('transform: scale(0.93)');
    expect(depth).toContain('transform: scale(1)');
    expect(depth).not.toMatch(/\b(?:height|width|padding|margin|filter):/u);
  });

  it('is disabled when motion is reduced or switched off', () => {
    expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(css).toContain(':root:not([data-motion="off"]) .search-history-panel__entry--depth');
  });
});
