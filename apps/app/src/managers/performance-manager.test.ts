import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressBroadcaster, subscribeRouteView } from '@/managers/performance-manager';
import { watchForeground } from '@/systems/background-system';

describe('shared view progress', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('batches hundreds of ticks and stops scheduling while the app is hidden', () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    const broadcaster = new ProgressBroadcaster();
    const listener = vi.fn();
    const stop = broadcaster.subscribe(listener);
    for (let i = 0; i < 1000; i++) broadcaster.request();
    vi.advanceTimersByTime(249);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(listener).toHaveBeenCalledTimes(1);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 100; i++) broadcaster.request();
    vi.advanceTimersByTime(2000);
    expect(listener).toHaveBeenCalledTimes(1);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(250);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    broadcaster.request();
    vi.advanceTimersByTime(500);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not update the kept-alive settings pane while reading, catches up on return', () => {
    const win = Object.assign(new EventTarget(), { location: { hash: '#/settings/downloads' } });
    vi.stubGlobal('window', win);
    let notify: (() => void) | undefined;
    const listener = vi.fn();
    const stop = subscribeRouteView((sync) => {
      notify = sync;
      return () => {
        notify = undefined;
      };
    }, listener);
    win.location.hash = '#/modules/documents/d/abc';
    win.dispatchEvent(new Event('hashchange'));
    notify?.();
    expect(listener).not.toHaveBeenCalled();
    win.location.hash = '#/settings/downloads';
    win.dispatchEvent(new Event('hashchange'));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('recovers only on foreground, never on background', () => {
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    const recover = vi.fn();
    const stop = watchForeground(recover);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(recover).not.toHaveBeenCalled();
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(recover).toHaveBeenCalledTimes(1);
    stop();
  });
});
