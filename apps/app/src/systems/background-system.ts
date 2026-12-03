import { backgroundManager } from '@/managers/background-manager';

/** Resume durable operations after WebView suspension; hiding never cancels an OS download. */
export function watchForeground(resume: () => void): () => void {
  return backgroundManager.subscribe((visible) => {
    if (visible) resume();
  });
}
