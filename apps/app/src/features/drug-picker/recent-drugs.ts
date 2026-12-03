/**
 * Shared recent-drugs store across all drug tools (prescription & dose, comparison, interactions,
 * and shared drug search fields).
 *
 * Combines:
 * 1. Explicit picks recorded by any drug tool (`localStorage`, newest first, capped at 8).
 * 2. Recently opened medication cards from Clinical Tabs (`esklp.mnn.*`).
 * 3. Recent medication queries from Search History matched offline against the shipped ЕСКЛП name
 *    directory (`drug-name-match.ts`), so even a fresh visit to any drug tool immediately offers
 *    drugs the doctor just looked up.
 */
import { loadComparisonIndex } from '@/features/drug-comparison/comparison-load';
import {
  CLINICAL_TABS_EVENT,
  type ClinicalTabSnapshot,
  loadClinicalTabsState,
} from '@/state/clinical-tabs';
import {
  loadSearchHistory,
  SEARCH_HISTORY_EVENT,
  SEARCH_HISTORY_KEY,
  type SearchHistoryEntry,
} from '@/state/search-history';
import { cardSlugOfDocumentId } from './card-id';
import { type DrugNameEntry, drugNameEntries, matchDrugNames } from './drug-name-match';
import { sentenceCase } from './drug-suggest';

export const RECENT_DRUGS_STORAGE_KEY = 'minimed.recent-drugs.v1';
export const RECENT_DRUGS_EVENT = 'minimed:recent-drugs-changed';
export const MAX_RECENT_DRUGS = 8;

export interface RecentDrugEntry {
  /** Human-readable label shown on the chip (e.g. «Рисперидон» or «Нурофен»). */
  readonly name: string;
  /** Optional ЕСКЛП МНН card slug (`рисперидон`) for instant resolution without extra search. */
  readonly slug?: string;
  /** Optional trade name when a specific product was selected. */
  readonly product?: string | null;
}

const ALCOHOL_NAME = /^(?:алкогол|этанол|спирт\b|вино\b|пиво\b)/iu;

/**
 * Common non-name query words doctors type alongside a drug name in global search
 * («рисперидон доза», «домперидон инструкция»). Stripped only as a fallback when the full query
 * does not match a drug name directly.
 */
const QUERY_FILLER_WORDS = new Set([
  'инструкция',
  'доза',
  'дозы',
  'дозировка',
  'дозировки',
  'аналоги',
  'аналог',
  'рецепт',
  'назначение',
  'таблетки',
  'капсулы',
  'раствор',
  'суспензия',
  'сироп',
  'мазь',
  'крем',
  'гель',
  'капли',
  'спрей',
  'свечи',
  'ампулы',
  'взаимодействие',
  'взаимодействия',
  'сравнение',
  'побочные',
  'противопоказания',
  'показания',
  'применение',
  'детям',
  'ребенку',
  'ребёнку',
  'беременность',
  'лактация',
  'гв',
  'мг',
  'мкг',
  'мл',
]);

function normalizeText(value: string): string {
  return value.trim().replaceAll(/\s+/gu, ' ');
}

function normalizeKey(value: string): string {
  return normalizeText(value).toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
}

function isIgnoredName(name: string): boolean {
  const cleaned = normalizeText(name);
  return cleaned.length < 2 || ALCOHOL_NAME.test(cleaned);
}

function displayFromSlug(slug: string): string {
  return sentenceCase(slug.replaceAll(/-+/gu, ' ').trim());
}

function toEntry(input: string | RecentDrugEntry): RecentDrugEntry | null {
  if (typeof input === 'string') {
    const name = normalizeText(input);
    return isIgnoredName(name) ? null : { name };
  }
  const name = normalizeText(input.name);
  if (isIgnoredName(name)) return null;
  const slug =
    typeof input.slug === 'string' && normalizeText(input.slug) !== ''
      ? normalizeText(input.slug).toLocaleLowerCase('ru-RU')
      : undefined;
  const product =
    typeof input.product === 'string' && normalizeText(input.product) !== ''
      ? normalizeText(input.product)
      : undefined;
  return {
    name,
    ...(slug ? { slug } : {}),
    ...(product ? { product } : {}),
  };
}

function sameDrug(left: RecentDrugEntry, right: RecentDrugEntry): boolean {
  if (left.slug && right.slug && left.slug === right.slug) return true;
  return normalizeKey(left.name) === normalizeKey(right.name);
}

function combineMetadata(preferred: RecentDrugEntry, fallback: RecentDrugEntry): RecentDrugEntry {
  return {
    name: preferred.name,
    ...((preferred.slug ?? fallback.slug) ? { slug: preferred.slug ?? fallback.slug } : {}),
    ...(preferred.product !== undefined
      ? preferred.product
        ? { product: preferred.product }
        : {}
      : fallback.product
        ? { product: fallback.product }
        : {}),
  };
}

function parseStoredEntry(value: unknown): RecentDrugEntry | null {
  if (typeof value === 'string') return toEntry(value);
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<RecentDrugEntry>;
  if (typeof candidate.name !== 'string') return null;
  return toEntry({
    name: candidate.name,
    ...(typeof candidate.slug === 'string' ? { slug: candidate.slug } : {}),
    ...(typeof candidate.product === 'string' ? { product: candidate.product } : {}),
  });
}

function getStorage(): Storage | undefined {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : undefined;
  } catch {
    return undefined;
  }
}

/** Reads explicitly recorded recent drugs from `localStorage`, newest first. */
export function loadStoredRecentDrugs(limit = MAX_RECENT_DRUGS): readonly RecentDrugEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: RecentDrugEntry[] = [];
    for (const item of parsed) {
      const entry = parseStoredEntry(item);
      if (!entry || list.some((existing) => sameDrug(existing, entry))) continue;
      list.push(entry);
      if (list.length >= limit) break;
    }
    return list;
  } catch {
    return [];
  }
}

/**
 * Records a drug selection in shared recent history (deduped, newest first, capped at 8)
 * and notifies all mounted drug tools.
 */
export function recordRecentDrug(input: string | RecentDrugEntry): readonly RecentDrugEntry[] {
  const entry = toEntry(input);
  const current = loadStoredRecentDrugs(MAX_RECENT_DRUGS);
  if (!entry) return current;
  const previous = current.find((item) => sameDrug(item, entry));
  const merged = previous ? combineMetadata(entry, previous) : entry;
  const next = [merged, ...current.filter((item) => !sameDrug(item, entry))].slice(
    0,
    MAX_RECENT_DRUGS,
  );
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RECENT_DRUGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage may be full or blocked in private browsing; keep going without throwing.
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(RECENT_DRUGS_EVENT, { detail: next }));
  }
  return next;
}

/** Clears explicitly recorded recent drugs (mainly for tests and explicit resets). */
export function clearRecentDrugs(): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(RECENT_DRUGS_STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(RECENT_DRUGS_EVENT, { detail: [] }));
  }
}

/** Extracts recently opened ЕСКЛП МНН drug cards from Clinical Tabs, newest first. */
export function extractOpenedMedicationTabs(
  tabs: readonly ClinicalTabSnapshot[],
  limit = MAX_RECENT_DRUGS,
): readonly RecentDrugEntry[] {
  const sorted = [...tabs]
    .filter((tab) => tab.kind === 'official' && typeof tab.documentId === 'string')
    .sort((left, right) => right.lastActiveAt - left.lastActiveAt);
  const result: RecentDrugEntry[] = [];
  for (const tab of sorted) {
    const slug = tab.documentId ? cardSlugOfDocumentId(tab.documentId) : null;
    if (!slug) continue;
    const rawTitle = normalizeText(tab.title);
    const name = rawTitle.length >= 2 ? rawTitle : displayFromSlug(slug);
    const entry = toEntry({ name, slug });
    if (!entry || result.some((existing) => sameDrug(existing, entry))) continue;
    result.push(entry);
    if (result.length >= limit) break;
  }
  return result;
}

function loadOpenedMedicationTabs(limit = MAX_RECENT_DRUGS): readonly RecentDrugEntry[] {
  try {
    return extractOpenedMedicationTabs(loadClinicalTabsState().tabs, limit);
  } catch {
    return [];
  }
}

function stripQueryFillers(query: string): string {
  const words = normalizeText(query)
    .split(/[\s,;]+/u)
    .filter((word) => {
      if (word.length < 2) return false;
      if (/^\d+(?:[.,]\d+)?$/u.test(word)) return false;
      return !QUERY_FILLER_WORDS.has(word.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е'));
    });
  return words.join(' ');
}

/**
 * Matches recent search-history queries against the shipped ЕСКЛП name directory so non-drug
 * searches («пневмония», «приказ 1122н») are ignored while searched drug names («Рисперидон»,
 * «Домперидон», «Нурофен») surface as ready-to-tap recent drugs.
 */
export function extractHistoryDrugMatches(
  history: readonly SearchHistoryEntry[],
  entries: readonly DrugNameEntry[],
  limit = MAX_RECENT_DRUGS,
): readonly RecentDrugEntry[] {
  if (history.length === 0 || entries.length === 0) return [];
  const results: RecentDrugEntry[] = [];
  for (const item of history) {
    if (item.scope !== 'medications' && item.scope !== 'all') continue;
    const rawQuery = normalizeText(item.query);
    if (rawQuery.length < 3 || isIgnoredName(rawQuery)) continue;
    const minScore = item.scope === 'medications' ? 40 : 79;
    let [match] = matchDrugNames(entries, rawQuery, 1);
    if (!match || match.score < minScore) {
      const stripped = stripQueryFillers(rawQuery);
      if (stripped.length >= 3 && stripped !== rawQuery) {
        [match] = matchDrugNames(entries, stripped, 1);
      }
    }
    if (!match || match.score < minScore) continue;
    const displayName = match.product ?? sentenceCase(match.name);
    const entry = toEntry({
      name: displayName,
      slug: match.slug,
      ...(match.product ? { product: match.product } : {}),
    });
    if (!entry || results.some((existing) => sameDrug(existing, entry))) continue;
    results.push(entry);
    if (results.length >= limit) break;
  }
  return results;
}

/** Deduplicates multiple ordered recent-drug sources while preserving priority order. */
export function mergeRecentDrugs(
  sources: readonly (readonly RecentDrugEntry[])[],
  limit = MAX_RECENT_DRUGS,
): readonly RecentDrugEntry[] {
  const merged: RecentDrugEntry[] = [];
  for (const source of sources) {
    for (const item of source) {
      const existingIndex = merged.findIndex((existing) => sameDrug(existing, item));
      if (existingIndex >= 0) {
        const existing = merged[existingIndex];
        if (existing) merged[existingIndex] = combineMetadata(existing, item);
        continue;
      }
      merged.push(item);
      if (merged.length >= limit) return merged;
    }
  }
  return merged;
}

/** Synchronous snapshot: stored tool picks + opened medication tabs. */
export function getRecentDrugsSync(limit = MAX_RECENT_DRUGS): readonly RecentDrugEntry[] {
  return mergeRecentDrugs([loadStoredRecentDrugs(limit), loadOpenedMedicationTabs(limit)], limit);
}

/**
 * Full merged list: stored tool picks + opened medication tabs + recently searched drug names
 * matched against the shipped ЕСКЛП name directory.
 */
export async function loadMergedRecentDrugs(
  limit = MAX_RECENT_DRUGS,
): Promise<readonly RecentDrugEntry[]> {
  const stored = loadStoredRecentDrugs(limit);
  const opened = loadOpenedMedicationTabs(limit);
  let history: readonly SearchHistoryEntry[] = [];
  try {
    history = loadSearchHistory();
  } catch {
    history = [];
  }
  if (history.length === 0) {
    return mergeRecentDrugs([stored, opened], limit);
  }
  try {
    const index = await loadComparisonIndex();
    const entries = drugNameEntries(index.asset);
    const fromHistory = extractHistoryDrugMatches(history, entries, limit * 2);
    return mergeRecentDrugs([stored, opened, fromHistory], limit);
  } catch {
    return mergeRecentDrugs([stored, opened], limit);
  }
}

/** Subscribes to any change in recent drug picks, search history, or opened medication tabs. */
export function subscribeRecentDrugs(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const onStorage = (event: StorageEvent): void => {
    if (
      event.key === null ||
      event.key === RECENT_DRUGS_STORAGE_KEY ||
      event.key === SEARCH_HISTORY_KEY
    ) {
      listener();
    }
  };
  window.addEventListener(RECENT_DRUGS_EVENT, listener);
  window.addEventListener(SEARCH_HISTORY_EVENT, listener);
  window.addEventListener(CLINICAL_TABS_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(RECENT_DRUGS_EVENT, listener);
    window.removeEventListener(SEARCH_HISTORY_EVENT, listener);
    window.removeEventListener(CLINICAL_TABS_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}
