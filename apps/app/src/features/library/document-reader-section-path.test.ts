import { describe, expect, it } from 'vitest';
import {
  type HeadingMetric,
  hasHeadingPassedLine,
  measureHeadingSlice,
  pickCachedHeadingIndex,
  pickStuckHeadingIndex,
  sameTitlePath,
  sectionPathLabel,
  sectionTitlePath,
} from '@/features/library/document-reader-section-path';

const heading = (top: number, visible = true, bottom?: number): HTMLElement =>
  ({
    getBoundingClientRect: () => (bottom === undefined ? { top } : { top, bottom }),
    checkVisibility: () => visible,
  }) as unknown as HTMLElement;

describe('pickStuckHeadingIndex', () => {
  it('is the deepest heading above the line, and -1 before the first one', () => {
    const headings = [heading(-300), heading(-120), heading(-10), heading(90), heading(400)];
    expect(pickStuckHeadingIndex(headings, 60)).toBe(2);
    expect(pickStuckHeadingIndex(headings, 95)).toBe(3);
    expect(pickStuckHeadingIndex([heading(80), heading(200)], 60)).toBe(-1);
    expect(pickStuckHeadingIndex([], 60)).toBe(-1);
  });

  it('ignores headings the browser skips, whose boxes are stale', () => {
    const headings = [heading(-500), heading(900, false), heading(-20), heading(300)];
    expect(pickStuckHeadingIndex(headings, 60)).toBe(2);
  });
});

describe('hasHeadingPassedLine', () => {
  it('stays false while the heading is still visible at or below the sticky line', () => {
    expect(hasHeadingPassedLine(heading(52, true, 96), 52)).toBe(false);
    expect(hasHeadingPassedLine(heading(30, true, 74), 52)).toBe(false);
  });

  it('becomes true once the heading bottom clears the sticky line', () => {
    expect(hasHeadingPassedLine(heading(8, true, 52), 52)).toBe(true);
    expect(hasHeadingPassedLine(heading(-20, true, 24), 52)).toBe(true);
  });
});

interface FakeSection {
  readonly title: string;
  readonly parent: FakeSection | null;
}

function fakeHeading(section: FakeSection): HTMLElement {
  const sectionElement = (value: FakeSection): HTMLElement =>
    ({
      querySelector: () => ({ textContent: `  ${value.title}\n` }),
      parentElement: value.parent
        ? { closest: () => sectionElement(value.parent as FakeSection) }
        : { closest: () => null },
    }) as unknown as HTMLElement;
  return { closest: () => sectionElement(section) } as unknown as HTMLElement;
}

describe('sectionTitlePath', () => {
  it('lists the section titles outermost first with the whitespace collapsed', () => {
    const treatment = { title: '3. Лечение', parent: null };
    const therapy = { title: '3.1 Купирующая  терапия', parent: treatment };
    const step = { title: '3.1.4 Тяжёлая степень', parent: therapy };
    expect(sectionTitlePath(fakeHeading(step))).toEqual([
      '3. Лечение',
      '3.1 Купирующая терапия',
      '3.1.4 Тяжёлая степень',
    ]);
    expect(sectionTitlePath(fakeHeading(treatment))).toEqual(['3. Лечение']);
  });
});

describe('sameTitlePath', () => {
  it('compares titles in order', () => {
    expect(sameTitlePath(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameTitlePath(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameTitlePath(['a'], ['a', 'b'])).toBe(false);
  });
});

describe('sectionPathLabel', () => {
  it('shortens numbered titles to their number and keeps the others whole', () => {
    expect(sectionPathLabel('3. Лечение')).toBe('3.');
    expect(sectionPathLabel('3.1 Купирующая терапия')).toBe('3.1');
    expect(sectionPathLabel('Приложение Г1. Шкала Гамильтона')).toBe('Приложение Г1.');
    expect(sectionPathLabel('Приложение Б. Алгоритмы действий врача')).toBe('Приложение Б.');
    expect(sectionPathLabel('Критерии оценки качества')).toBe('Критерии оценки качества');
    expect(sectionPathLabel('2019 год')).toBe('2019');
  });
});

describe('cached heading geometry', () => {
  it('uses document coordinates across scroll and jump without reading DOM geometry', () => {
    const metrics = [
      { top: 100, bottom: 140 },
      { top: 300, bottom: 340 },
      { top: 500, bottom: 540 },
    ];
    expect(pickCachedHeadingIndex(metrics, 120)).toBe(-1);
    expect(pickCachedHeadingIndex(metrics, 140)).toBe(0);
    expect(pickCachedHeadingIndex(metrics, 501)).toBe(2);
    expect(pickCachedHeadingIndex(metrics, 299)).toBe(0);
    expect(pickCachedHeadingIndex(metrics, 99)).toBe(-1);
  });
});

describe('heading measurement slices', () => {
  it('bounds the scan, skips unrendered headings and records document coordinates', () => {
    const headings = Array.from({ length: 40 }, (_, index) =>
      heading(index * 10, index !== 2, index * 10 + 5),
    );
    const metrics: HeadingMetric[] = [];
    let next = measureHeadingSlice(headings, 0, metrics, 300);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThanOrEqual(32);
    while (next < headings.length) next = measureHeadingSlice(headings, next, metrics, 300);
    expect(metrics).toHaveLength(39);
    expect(metrics[0]).toMatchObject({ top: 300, bottom: 305 });
    expect(metrics[2]).toMatchObject({ top: 330, bottom: 335 });
    expect(pickCachedHeadingIndex(metrics, 329)).toBe(1);
  });
});
