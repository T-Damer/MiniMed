import { registerMemoryConsumer } from '@/state/memory-budget';
import { createSafetyIndex, parseSafetyIndex, type SafetyIndex } from './safety-index';

/**
 * Loader of the pregnancy / lactation / age-limit index. The JSON is its own chunk: it is fetched
 * the first time a search asks a question the card answers and never belongs to the start-up
 * bundle. Built by `scripts/build-medication-safety.ts` from the released instruction modules; a
 * generated file, never edited by hand.
 */
const ESTIMATED_SAFETY_INDEX_BYTES = 20 * 1024 * 1024;
let pending: Promise<SafetyIndex> | undefined;
let loaded = false;

registerMemoryConsumer({
  id: 'medication-safety-index',
  priority: 'cache',
  estimatedBytes: () => (loaded ? ESTIMATED_SAFETY_INDEX_BYTES : 0),
  evict: () => {
    pending = undefined;
    loaded = false;
  },
});

export function loadSafetyIndex(): Promise<SafetyIndex> {
  pending ??= import('./data/safety-index.json')
    .then((module) => createSafetyIndex(parseSafetyIndex(module.default as unknown)))
    .then((index) => {
      loaded = true;
      return index;
    })
    .catch((error: unknown) => {
      pending = undefined;
      loaded = false;
      throw error;
    });
  return pending;
}
