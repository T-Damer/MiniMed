import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The shared Node Vitest config preserves JSX. Load the real helpers with JSX lowered;
// neither function renders a component or calls any of the component imports.
const source = readFileSync(new URL('./PageHero.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React,
    target: ts.ScriptTarget.ES2022,
  },
});
const heroExports = {} as typeof import('@/components/PageHero');
compileFunction(outputText, ['exports', 'require'])(heroExports, () => ({}));
const { scheduleHeroMeasure, setLength } = heroExports;

afterEach(() => vi.unstubAllGlobals());

describe('hero measurement', () => {
  it('coalesces notifications, skips inactive panes and cancels on cleanup', () => {
    let hidden = true;
    let callback: FrameRequestCallback | undefined;
    const raf = vi.fn((fn: FrameRequestCallback) => {
      callback = fn;
      return 1;
    });
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const getBoundingClientRect = vi.fn(() => ({ height: 120 }));
    const element = {
      isConnected: true,
      classList: { contains: () => false },
      getBoundingClientRect,
      closest: () => (hidden ? {} : null),
    } as unknown as HTMLElement;
    const measure = vi.fn();
    const { schedule, dispose } = scheduleHeroMeasure(element, measure);
    const bleed = vi.fn();
    const second = scheduleHeroMeasure(element, bleed);
    schedule();
    expect(raf).not.toHaveBeenCalled();
    hidden = false;
    schedule();
    schedule();
    second.schedule();
    expect(raf).toHaveBeenCalledTimes(1);
    hidden = true;
    callback?.(0);
    expect(measure).not.toHaveBeenCalled();
    expect(bleed).not.toHaveBeenCalled();
    expect(getBoundingClientRect).not.toHaveBeenCalled();
    hidden = false;
    schedule();
    second.schedule();
    callback?.(0);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(bleed).toHaveBeenCalledTimes(1);
    expect(getBoundingClientRect).toHaveBeenCalledTimes(1);
    schedule();
    dispose();
    expect(cancel).toHaveBeenCalledWith(1);
    schedule();
    expect(raf).toHaveBeenCalledTimes(3);
    second.dispose();
  });

  it('writes only changed pixel values', () => {
    let value = '';
    const setProperty = vi.fn((_name: string, next: string) => {
      value = next;
    });
    const element = {
      style: { getPropertyValue: () => value, setProperty },
    } as unknown as HTMLElement;
    setLength(element, '--page-hero-height', 100.123);
    setLength(element, '--page-hero-height', 100.124);
    expect(setProperty).toHaveBeenCalledTimes(1);
    setLength(element, '--page-hero-height', 101);
    expect(setProperty).toHaveBeenCalledTimes(2);
  });
});
