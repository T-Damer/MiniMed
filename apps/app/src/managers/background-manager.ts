import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** The OS lifecycle and document visibility jointly control presentation work, not transfer intent. */
export class BackgroundManager {
  private active = true;
  private readonly listeners = new Set<(visible: boolean) => void>();
  private last = true;
  private stop: (() => void) | undefined;

  public visible(): boolean {
    return this.active && (typeof document === 'undefined' || !document.hidden);
  }

  public subscribe(listener: (visible: boolean) => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) {
        this.stop?.();
        this.stop = undefined;
      }
    };
  }

  private start(): void {
    this.last = this.visible();
    if (typeof document === 'undefined') return;
    let disposed = false;
    const sync = (): void => {
      const visible = this.visible();
      if (this.last === visible) return;
      this.last = visible;
      for (const listener of this.listeners) listener(visible);
    };
    document.addEventListener('visibilitychange', sync);
    const native = Capacitor.isNativePlatform()
      ? App.addListener('appStateChange', ({ isActive }) => {
          if (disposed) return;
          this.active = isActive;
          sync();
        })
      : undefined;
    this.stop = () => {
      disposed = true;
      this.active = true;
      document.removeEventListener('visibilitychange', sync);
      void native
        ?.then((handle) => handle.remove())
        .catch((cause: unknown) => {
          console.warn('Unable to remove application lifecycle listener.', cause);
        });
    };
    void native?.catch((cause: unknown) => {
      console.warn('Unable to observe application lifecycle.', cause);
    });
  }
}

export const backgroundManager = new BackgroundManager();
