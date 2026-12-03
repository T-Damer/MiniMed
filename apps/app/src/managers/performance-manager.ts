import { backgroundManager } from '@/managers/background-manager';

/** One trailing display broadcast per interval, regardless of producer and subscriber counts. */
export class ProgressBroadcaster {
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private stopVisibility: (() => void) | undefined;

  public constructor(private readonly intervalMs = 250) {}

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.stopVisibility ??= backgroundManager.subscribe((visible) => {
      if (visible) this.request();
      else this.cancelTimer();
    });
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) {
        this.cancelTimer();
        this.stopVisibility?.();
        this.stopVisibility = undefined;
      }
    };
  }

  private cancelTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  public request(): void {
    this.dirty = true;
    if (!this.listeners.size || !backgroundManager.visible() || this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!backgroundManager.visible() || !this.dirty) return;
      this.dirty = false;
      for (const listener of this.listeners) listener();
    }, this.intervalMs);
  }
}

/** A document retains its previous pane as an inert underlay. */
export function currentViewRoute(): string | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  const route = window.location.hash.replace(/^#\/?/u, '');
  if (/^(?:modules\/documents|notes\/documents)\/d\//u.test(route)) return route;
  return route.split('/')[0] || 'search';
}

/** Root panes stay mounted when navigation leaves them; refresh once on return. */
export function subscribeRouteView(
  subscribe: (listener: () => void) => () => void,
  listener: () => void,
  owner = currentViewRoute(),
): () => void {
  if (owner === undefined) return subscribe(listener);
  let stop: (() => void) | undefined;
  if (currentViewRoute() === owner) stop = subscribe(listener);
  const onRoute = (): void => {
    if (currentViewRoute() === owner) {
      if (stop) return;
      stop = subscribe(listener);
      if (backgroundManager.visible()) listener();
    } else {
      stop?.();
      stop = undefined;
    }
  };
  window.addEventListener('hashchange', onRoute);
  return () => {
    stop?.();
    window.removeEventListener('hashchange', onRoute);
  };
}
