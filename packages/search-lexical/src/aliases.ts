import type { TextRange } from '@localmed/contracts';
import type { AliasRecord } from '@localmed/domain';
import { isLookupMetaToken } from './lookup-subject';
import {
  isCloseToken,
  MIN_FUZZY_TOKEN_LENGTH,
  normalizeSurfaceText,
  tokenize,
  tokenizeNormalizedSurfaceText,
} from './normalize';
import type { TimeSlicer } from './time-slice';

export type AliasMatchType = 'exact' | 'fuzzy';

export interface AliasMatchSpan {
  readonly alias: AliasRecord;
  readonly range: TextRange;
  readonly matchType: AliasMatchType;
}

export interface AliasExpansion {
  readonly terms: readonly string[];
  readonly matches: readonly string[];
  readonly matchedAliases: readonly AliasRecord[];
  /** Same matches as `matchedAliases`, but with the query span each one matched — exact or fuzzy. */
  readonly matchSpans: readonly AliasMatchSpan[];
}

// Only device-like two-token aliases get a single-token fallback; form aliases stay exact-only.
const MIN_FUZZY_FINAL_ALIAS_TOKEN_LENGTH = 10;

export function findNormalizedPhraseIndex(text: string, phrase: string): number {
  if (!phrase) return -1;
  let index = text.indexOf(phrase);
  while (index >= 0) {
    if (
      !/[0-9a-zа-я]/u.test(text[index - 1] ?? '') &&
      !/[0-9a-zа-я]/u.test(text[index + phrase.length] ?? '')
    )
      return index;
    index = text.indexOf(phrase, index + 1);
  }
  return -1;
}

/**
 * Bag-of-words fallback for when the alias phrase does not appear verbatim: every significant
 * token of the phrase must have a close (exact or bounded-edit-distance) match somewhere in the
 * query. Requires at least one token long enough to be fuzzy-eligible, so short abbreviations
 * (e.g. "ОАК", "АД") never fall back to fuzzy matching — only genuinely misspelled/inflected
 * clinical words do. A single-token query may additionally match only the final token of an exact
 * two-token alias when that final token has at least 10 characters. Returns the span covering the
 * matched query tokens (in `normalizedQuery` coordinates), used for downstream negation-overlap
 * checks.
 */
export function fuzzyPhraseSpan(
  normalizedQuery: string,
  normalizedPhrase: string,
): TextRange | null {
  return fuzzyTokenSpan(normalizedQuery, tokenize(normalizedQuery), tokenize(normalizedPhrase));
}

function fuzzyTokenSpan(
  normalizedQuery: string,
  queryTokens: readonly string[],
  phraseTokens: readonly string[],
  close: (left: string, right: string) => boolean = isCloseToken,
): TextRange | null {
  if (phraseTokens.length === 0) return null;
  if (!phraseTokens.some((token) => token.length >= MIN_FUZZY_TOKEN_LENGTH)) return null;

  if (queryTokens.length === 1 && phraseTokens.length === 2) {
    const queryToken = queryTokens[0];
    const finalPhraseToken = phraseTokens[1];
    if (
      !queryToken ||
      !finalPhraseToken ||
      queryToken.length < MIN_FUZZY_TOKEN_LENGTH ||
      finalPhraseToken.length < MIN_FUZZY_FINAL_ALIAS_TOKEN_LENGTH ||
      !close(finalPhraseToken, queryToken)
    ) {
      return null;
    }
    const tokenIndex = findNormalizedPhraseIndex(normalizedQuery, queryToken);
    if (tokenIndex < 0) return null;
    return { start: tokenIndex, end: tokenIndex + queryToken.length };
  }

  const usedQueryTokenIndexes = new Set<number>();
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;

  for (const phraseToken of phraseTokens) {
    const matchIndex = queryTokens.findIndex(
      (queryToken, index) => !usedQueryTokenIndexes.has(index) && close(phraseToken, queryToken),
    );
    if (matchIndex < 0) return null;
    usedQueryTokenIndexes.add(matchIndex);

    const matchedToken = queryTokens[matchIndex];
    if (!matchedToken) return null;
    const tokenIndex = findNormalizedPhraseIndex(normalizedQuery, matchedToken);
    if (tokenIndex < 0) return null;
    start = Math.min(start, tokenIndex);
    end = Math.max(end, tokenIndex + matchedToken.length);
  }

  return { start, end };
}

interface PreparedAlias {
  readonly alias: AliasRecord;
  readonly normalized: string;
  readonly tokens: readonly string[];
}

export type AliasExpander = (query: string) => AliasExpansion;

/** A core-owned vocabulary snapshot. Rebuild after installing/removing/reinitializing content. */
export function createAliasExpander(aliases: readonly AliasRecord[]): AliasExpander {
  const prepared = sortedForPreparation(aliases).map(prepareAlias);
  // Every fuzzy match must match the first significant alias token. The only exception is
  // the documented one-token/device fallback, which indexes its final token as well.
  const heads: AliasHeads = new Map();
  for (const item of prepared) indexAliasHeads(item, heads);
  return (query) => expandPreparedAliases(query, prepared, heads);
}

/**
 * {@link createAliasExpander} built in slices (`slice` from `createTimeSlicer`): in one piece it
 * held the main thread for 0.3 s at phone speed during the idle warm-up.
 */
export async function createAliasExpanderSliced(
  aliases: readonly AliasRecord[],
  slice: TimeSlicer,
): Promise<AliasExpander> {
  const prepared: PreparedAlias[] = [];
  for (const alias of sortedForPreparation(aliases)) {
    prepared.push(prepareAlias(alias));
    const due = slice();
    if (due) await due;
  }
  const heads: AliasHeads = new Map();
  for (const item of prepared) {
    indexAliasHeads(item, heads);
    const due = slice();
    if (due) await due;
  }
  return (query) => expandPreparedAliases(query, prepared, heads);
}

type AliasHeads = Map<number, Map<string, Set<PreparedAlias>>>;

function sortedForPreparation(aliases: readonly AliasRecord[]): AliasRecord[] {
  return aliases.toSorted((left, right) => right.alias.length - left.alias.length);
}

function prepareAlias(alias: AliasRecord): PreparedAlias {
  return {
    alias: { ...alias },
    normalized: normalizeSurfaceText(alias.alias),
    tokens: tokenize(alias.alias),
  };
}

/** A phrase match must contain its first significant token, except the device suffix rule.
 * Tokenless phrases can still match exactly and must be checked separately. */
function aliasHeadTokens(words: readonly string[]): readonly string[] {
  const head = words[0];
  if (!head) return [];
  const last = words[1];
  return words.length === 2 && last && last.length >= MIN_FUZZY_FINAL_ALIAS_TOKEN_LENGTH
    ? [head, last]
    : [head];
}

/** A compact filter for SQLite row ids. It can overselect, never decide a match or its rank. */
export class AliasRowIndex {
  private readonly heads = new Map<number, Map<string, number[]>>();
  private readonly tokenless: number[] = [];

  public add(rowId: number, normalized: string): void {
    const tokens = aliasHeadTokens(tokenizeNormalizedSurfaceText(normalized));
    if (!tokens.length) this.tokenless.push(rowId);
    for (const token of tokens) {
      let bucket = this.heads.get(token.length);
      if (!bucket) {
        bucket = new Map();
        this.heads.set(token.length, bucket);
      }
      const rows = bucket.get(token);
      if (rows) rows.push(rowId);
      else bucket.set(token, [rowId]);
    }
  }

  public candidates(query: string): readonly number[] {
    const ids = new Set(this.tokenless);
    for (const word of new Set(tokenize(query))) {
      if (word.length < MIN_FUZZY_TOKEN_LENGTH || isLookupMetaToken(word)) {
        for (const id of this.heads.get(word.length)?.get(word) ?? []) ids.add(id);
        continue;
      }
      for (let length = word.length - 2; length <= word.length + 2; length++) {
        for (const [token, rows] of this.heads.get(length) ?? []) {
          if (isCloseToken(token, word)) for (const id of rows) ids.add(id);
        }
      }
    }
    return [...ids];
  }
}

function indexAliasHeads(item: PreparedAlias, heads: AliasHeads): void {
  for (const token of aliasHeadTokens(item.tokens)) {
    let bucket = heads.get(token.length);
    if (!bucket) {
      bucket = new Map();
      heads.set(token.length, bucket);
    }
    let entries = bucket.get(token);
    if (!entries) {
      entries = new Set();
      bucket.set(token, entries);
    }
    entries.add(item);
  }
}

// Preparing tens of thousands of aliases costs hundreds of milliseconds; clinical analysis calls
// expandAliases several times per query with the same immutable list, so reuse it by identity.
const preparedExpanders = new WeakMap<readonly AliasRecord[], AliasExpander>();

export function expandAliases(query: string, aliases: readonly AliasRecord[]): AliasExpansion {
  let expander = preparedExpanders.get(aliases);
  if (!expander) {
    expander = createAliasExpander(aliases);
    preparedExpanders.set(aliases, expander);
  }
  return expander(query);
}

function expandPreparedAliases(
  query: string,
  aliases: readonly PreparedAlias[],
  heads: ReadonlyMap<number, ReadonlyMap<string, ReadonlySet<PreparedAlias>>>,
): AliasExpansion {
  const normalizedQuery = normalizeSurfaceText(query);
  const queryTokens = tokenize(normalizedQuery);
  // Long vocabularies repeat tokens (e.g. синдром) in many phrases. Compare each pair once.
  const comparisons = new Map<string, Map<string, boolean>>();
  // A word that names the kind of answer wanted («инструкция», «официальная») is a real word, not
  // a misspelling: «инструкция» is two edits from «деструкция» and must not pull its aliases in.
  const metaTokens = new Set(queryTokens.filter(isLookupMetaToken));
  const close = (left: string, right: string): boolean => {
    if (left === right) return true;
    if (metaTokens.has(right)) return false;
    let compared = comparisons.get(right);
    if (!compared) {
      compared = new Map();
      comparisons.set(right, compared);
    }
    const cached = compared.get(left);
    if (cached !== undefined) return cached;
    const value = isCloseToken(left, right);
    compared.set(left, value);
    return value;
  };
  const candidates = new Set<PreparedAlias>();
  for (const queryToken of new Set(queryTokens)) {
    for (
      let length = Math.max(1, queryToken.length - 2);
      length <= queryToken.length + 2;
      length += 1
    ) {
      for (const [token, entries] of heads.get(length) ?? []) {
        if (!close(token, queryToken)) continue;
        for (const item of entries) candidates.add(item);
      }
    }
  }
  const terms = new Set<string>();
  const matches: string[] = [];
  const matchedAliases: AliasRecord[] = [];
  const matchSpans: AliasMatchSpan[] = [];

  for (const prepared of aliases) {
    const { alias, normalized: normalizedAlias } = prepared;
    const exactIndex = findNormalizedPhraseIndex(normalizedQuery, normalizedAlias);
    const matchType: AliasMatchType = exactIndex >= 0 ? 'exact' : 'fuzzy';
    let span: TextRange | null =
      exactIndex >= 0
        ? { start: exactIndex, end: exactIndex + normalizedAlias.length }
        : candidates.has(prepared)
          ? fuzzyTokenSpan(normalizedQuery, queryTokens, prepared.tokens, close)
          : null;
    if (!span) continue;
    // Prefer an explicit longer name (МКБ-10) over an embedded abbreviation (МКБ),
    // while retaining every meaning that matches the same complete span.
    while (span) {
      const current: TextRange = span;
      const covered = matchSpans.some(
        (match) =>
          match.matchType === 'exact' &&
          match.range.start <= current.start &&
          match.range.end >= current.end &&
          (match.range.start < current.start || match.range.end > current.end),
      );
      if (!covered) break;
      const offset: number = span.end;
      const next: number =
        matchType === 'exact'
          ? findNormalizedPhraseIndex(normalizedQuery.slice(offset), normalizedAlias)
          : -1;
      span =
        next < 0 ? null : { start: offset + next, end: offset + next + normalizedAlias.length };
    }
    if (!span) continue;
    matchSpans.push({ alias, range: span, matchType });
  }

  // Fuzzy matching repairs misspellings. A word that already names a known alias exactly is not
  // misspelled, so fuzzy neighbours of that same span («бронхит» ~ «Бронхофит», a herbal mixture)
  // must not pour their unrelated canonical terms into the query. A longer fuzzy match that only
  // contains an exact one («амоксициллин-клавуланатт» around «амоксициллин») still repairs a typo.
  const exactRanges = matchSpans
    .filter((match) => match.matchType === 'exact')
    .map((match) => match.range);
  const kept = matchSpans.filter(
    (match) =>
      match.matchType === 'exact' ||
      !exactRanges.some(
        (range) => range.start <= match.range.start && match.range.end <= range.end,
      ),
  );
  for (const { alias } of kept) {
    matches.push(`${alias.alias} → ${alias.canonicalTerm}`);
    matchedAliases.push(alias);
    for (const term of tokenize(alias.canonicalTerm)) terms.add(term);
  }

  return { terms: [...terms], matches, matchedAliases, matchSpans: kept };
}
