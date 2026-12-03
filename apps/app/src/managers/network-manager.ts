/** Observe connectivity without disabling local or retained native transfers. */
export function watchNetwork(apply: (online: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const sync = (): void => apply(navigator.onLine !== false);
  sync();
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  return () => {
    window.removeEventListener('online', sync);
    window.removeEventListener('offline', sync);
  };
}
