import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { useHistoryLayer } from '@/state/use-history-layer';

// Only a mounted chat composer takes the dock's place. Sign-in and loading keep their normal tabs.
const [composerNavigation, setNavigation] = createSignal<'folded' | 'expanded'>();

export { composerNavigation };

export function foldNavigation() {
  if (composerNavigation()) setNavigation('folded');
}

export function useComposerNavigation() {
  const expanded = () => composerNavigation() === 'expanded';
  onMount(() => {
    setNavigation('folded');
    onCleanup(() => setNavigation(undefined));
  });
  useHistoryLayer(expanded, foldNavigation);
  createEffect(() => {
    if (!expanded()) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') foldNavigation();
    };
    document.addEventListener('keydown', handleEscape);
    onCleanup(() => document.removeEventListener('keydown', handleEscape));
  });
  return { expanded, toggle: () => setNavigation(expanded() ? 'folded' : 'expanded') };
}
