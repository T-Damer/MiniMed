import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animatePageEnter, animatePageLeave, observeSearchPageEntrance } from '@/app/page-enter';

/** The unit suite runs in Node; just the DOM operations used by page entry are needed. */
class TestElement {
  parent?: TestElement;
  readonly children: TestElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly animate = vi.fn(() => ({ cancel: vi.fn() }));
  visible = true;

  constructor(
    readonly classes = '',
    readonly position = 'static',
    readonly display = 'block',
  ) {}

  append(...children: TestElement[]): void {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
  }

  get firstElementChild(): TestElement | undefined {
    return this.children[0];
  }

  matches(selector: string): boolean {
    return selector.split(', ').some((part) => {
      if (part === '[data-page-enter-style="gentle"]')
        return this.dataset['pageEnterStyle'] === 'gentle';
      if (part === '[data-no-page-enter="true"]') return this.dataset['noPageEnter'] === 'true';
      if (part === '[data-page-enter-managed="true"]')
        return this.dataset['pageEnterManaged'] === 'true';
      return this.classes.split(' ').includes(part.slice(1));
    });
  }

  closest(selector: string): TestElement | null {
    return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
  }

  querySelectorAll(selector: string): TestElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }

  querySelector(selector: string): TestElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  getBoundingClientRect() {
    return { height: this.visible ? 50 : 0, top: 10, bottom: this.visible ? 60 : 10 };
  }
}

const element = (testElement: TestElement): HTMLElement => testElement as unknown as HTMLElement;

const stationary = (): TestElement => {
  const node = new TestElement();
  node.dataset['noPageEnter'] = 'true';
  return node;
};

let flushMutations: () => void;
const disconnect = vi.fn();

class TestObserver {
  constructor(callback: () => void) {
    flushMutations = callback;
  }
  observe() {}
  disconnect = disconnect;
}

beforeEach(() => {
  vi.useFakeTimers();
  disconnect.mockClear();
  vi.stubGlobal('Element', TestElement);
  // The implementation checks for the platform method before starting animations.
  Object.defineProperty(TestElement.prototype, 'animate', { value: vi.fn(), configurable: true });
  vi.stubGlobal('HTMLElement', TestElement);
  vi.stubGlobal('getComputedStyle', (node: TestElement) => node);
  vi.stubGlobal('document', { documentElement: { dataset: {} } });
  vi.stubGlobal('window', {
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    setTimeout,
  });
  vi.stubGlobal('MutationObserver', TestObserver);
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('page entry and exit', () => {
  it('descends mixed wrappers, without moving an opted-out node or its ancestors', () => {
    const root = new TestElement();
    const mixed = new TestElement();
    const controls = new TestElement('', 'static', 'contents');
    const field = stationary();
    const strip = stationary();
    const fieldChild = new TestElement();
    const notes = new TestElement();
    const content = new TestElement();
    const invisible = new TestElement();
    invisible.visible = false;
    field.append(fieldChild);
    controls.append(field, strip, notes, invisible);
    mixed.append(controls, content);
    root.append(mixed);

    expect(animatePageEnter(element(root))).toBe(true);
    expect(animatePageLeave(element(root))).toBe(true);

    for (const node of [root, mixed, controls, field, fieldChild, strip, invisible])
      expect(node.animate).not.toHaveBeenCalled();
    for (const node of [notes, content]) expect(node.animate).toHaveBeenCalledTimes(2);
  });

  it('keeps files/settings content visible on entry and exit', () => {
    const root = new TestElement();
    root.dataset['pageEnterStyle'] = 'gentle';
    const first = new TestElement();
    const second = new TestElement();
    root.append(first, second);
    expect(animatePageEnter(element(root))).toBe(true);
    expect(animatePageLeave(element(root))).toBe(true);
    for (const block of [first, second]) {
      for (const [frames] of block.animate.mock.calls as unknown as [Keyframe[]][]) {
        expect(frames.every((frame) => Number(frame['opacity']) >= 0.8)).toBe(true);
      }
    }
  });

  it('does not animate an opted-out subtree even if called directly on it', () => {
    const root = stationary();
    const child = new TestElement();
    child.append(new TestElement());
    root.append(child);

    expect(animatePageEnter(element(child))).toBe(false);
    expect(animatePageLeave(element(child))).toBe(false);
    expect(child.firstElementChild?.animate).not.toHaveBeenCalled();
  });
});

describe('search page entrance', () => {
  it('staggers new home and result blocks once, not their updates or stationary controls', () => {
    const root = new TestElement();
    root.dataset['pageEnterManaged'] = 'true';
    const input = stationary();
    const intro = new TestElement('search-home-intro');
    const notes = new TestElement('home-quick-notes');
    const firstCard = new TestElement('search-home-hub__card');
    const secondCard = new TestElement('search-home-hub__card');
    const results = new TestElement('search-results-slot');
    root.append(input, intro, notes, firstCard, secondCard, results);
    const stop = observeSearchPageEntrance(element(root), () => true);

    expect(animatePageEnter(element(root))).toBe(true);
    expect(input.animate).not.toHaveBeenCalled();
    [notes, firstCard, secondCard, intro].forEach((block, index) => {
      expect(block.animate).toHaveBeenCalledOnce();
      expect(block.animate).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ delay: index * 18, duration: 180, fill: 'backwards' }),
      );
    });

    const result = new TestElement('search-result-item');
    result.dataset['documentId'] = 'first';
    const resultBody = new TestElement('search-results-slot__content');
    resultBody.append(result);
    results.append(resultBody);
    flushMutations();
    expect(result.animate).toHaveBeenCalledOnce();

    // Badge/status updates and subsequent search results do not restart the first animations.
    firstCard.append(new TestElement());
    const replacement = new TestElement('search-result-item');
    replacement.dataset['documentId'] = 'first';
    const appended = new TestElement('search-result-item');
    appended.dataset['documentId'] = 'second';
    resultBody.children.splice(0, 1);
    resultBody.append(replacement, appended);
    flushMutations();

    expect(notes.animate).toHaveBeenCalledOnce();
    expect(firstCard.animate).toHaveBeenCalledOnce();
    expect(replacement.animate).not.toHaveBeenCalled();
    expect(appended.animate).toHaveBeenCalledOnce();
    stop();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('replays only on an actual tab re-entry', () => {
    const root = new TestElement();
    const notes = new TestElement('home-quick-notes');
    root.append(notes);
    let active = true;
    const stop = observeSearchPageEntrance(element(root), () => active);
    expect(notes.animate).toHaveBeenCalledOnce();

    active = false;
    flushMutations();
    expect(notes.animate).toHaveBeenCalledOnce();
    active = true;
    flushMutations();
    expect(notes.animate).toHaveBeenCalledTimes(2);
    stop();
  });

  it('immediately shows content when reduced motion is requested', () => {
    vi.stubGlobal('window', {
      innerHeight: 800,
      matchMedia: () => ({ matches: true }),
      setTimeout,
    });
    const root = new TestElement();
    const notes = new TestElement('home-quick-notes');
    root.append(notes);
    const stop = observeSearchPageEntrance(element(root), () => true);
    expect(notes.animate).not.toHaveBeenCalled();
    stop();
  });

  it('immediately shows content when animations are disabled', () => {
    vi.stubGlobal('document', { documentElement: { dataset: { motion: 'off' } } });
    const root = new TestElement();
    const notes = new TestElement('home-quick-notes');
    root.append(notes);
    const stop = observeSearchPageEntrance(element(root), () => true);
    expect(notes.animate).not.toHaveBeenCalled();
    stop();
  });
});
