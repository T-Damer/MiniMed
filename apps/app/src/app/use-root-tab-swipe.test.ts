import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPACT_ROOT_VIEWS, ROOT_VIEWS } from '@/app/root-view';
import { resolveRootTabSwipeTarget } from '@/app/use-root-tab-swipe';

describe('resolveRootTabSwipeTarget', () => {
  it('swipes across compact main tabs from search to settings and back', () => {
    // Search -> Files -> News -> Settings (swipe left moves right along the tab bar)
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'search', 'left')).toBe('notes');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'notes', 'left')).toBe('news');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'news', 'left')).toBe('settings');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'settings', 'left')).toBeNull();

    // Settings -> News -> Files -> Search; right swipe at Search returns null for Search History
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'settings', 'right')).toBe('news');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'news', 'right')).toBe('notes');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'notes', 'right')).toBe('search');
    expect(resolveRootTabSwipeTarget(COMPACT_ROOT_VIEWS, 'search', 'right')).toBeNull();
  });

  it('supports expanded navigation tab order', () => {
    expect(resolveRootTabSwipeTarget(ROOT_VIEWS, 'search', 'left')).toBe('modules');
    expect(resolveRootTabSwipeTarget(ROOT_VIEWS, 'modules', 'right')).toBe('search');
    expect(resolveRootTabSwipeTarget(ROOT_VIEWS, 'settings', 'left')).toBeNull();
  });
});

describe('zero-blink tab arrival contract', () => {
  it('never fades the tab-enter keyframes to opacity 0 or swaps animation-name on swipe clear', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../styles/global.css'), 'utf8');
    const block = css.slice(
      css.indexOf(':root {\n  --tab-enter-x:'),
      css.indexOf('/* Unified circular checkboxes'),
    );
    expect(block).not.toMatch(/opacity:\s*0\s*;/u);
    expect(block).not.toContain('animation-name:');
    expect(block).toContain('.page--hero > .page__above-header');
  });
});
