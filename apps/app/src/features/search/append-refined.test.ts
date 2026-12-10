import type { SearchResponse, SearchResultGroup } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import { appendRefinedResponse, orderQuickAnswer } from '@/features/search/append-refined';

const group = (documentId: string, title = documentId): SearchResultGroup =>
  ({
    documentId,
    title,
    bestScore: 1,
    categories: [],
    results: [],
  }) as unknown as SearchResultGroup;
const response = (ids: readonly string[], patch: Partial<SearchResponse> = {}): SearchResponse =>
  ({
    requestId: 'r',
    normalizedQuery: 'q',
    groups: ids.map((id) => group(id)),
    ...patch,
  }) as SearchResponse;

describe('a later answer is added under the results on screen', () => {
  it('keeps the shown groups in place and appends only the new ones', () => {
    const shown = response(['b', 'a'], { partial: true });
    const refined = response(['c', 'a', 'd', 'b']);
    const { response: merged, appended } = appendRefinedResponse(shown, refined);
    expect(merged.groups.map((item) => item.documentId)).toEqual(['b', 'a', 'c', 'd']);
    expect([...appended]).toEqual(['c', 'd']);
    // The shown cards are the very same objects: nothing in them is re-rendered.
    expect(merged.groups[0]).toBe(shown.groups[0]);
    expect(merged.partial).toBeUndefined();
  });

  it('shows one card when discovery and the installed search return the same medication', () => {
    const target = 'esklp.mnn.арипипразол';
    const pointer = { ...group('pointer'), targetDocumentId: target };
    const first = response([], { groups: [pointer], partial: true });
    const next = response([target, 'independent']);
    expect(appendRefinedResponse(first, next).response.groups).toEqual([
      pointer,
      group('independent'),
    ]);
  });

  it('removes an unconfirmed spelling candidate instead of pinning the wrong name', () => {
    const queryCorrection = { correctedQuery: 'пневмония', corrections: [] };
    const shown = response(['a', 'wrong'], { partial: true, queryCorrection });
    const refined = response(['a', 'b'], { queryCorrection });
    expect(
      appendRefinedResponse(shown, refined).response.groups.map((group) => group.documentId),
    ).toEqual(['a', 'b']);
    const different = response(['c']);
    expect(appendRefinedResponse(shown, different).response).toBe(different);
  });

  it('uses the full corrected rank and cards rather than preserving provisional trade names', () => {
    const queryCorrection = { correctedQuery: 'рисперидон', corrections: [] };
    const refined = response(['inn', 'trade'], { queryCorrection });
    for (const shown of [
      response(['trade'], { partial: true, queryCorrection }),
      response(['trade'], { partial: true }),
    ]) {
      const merged = appendRefinedResponse(shown, refined);
      expect(merged.response).toBe(refined);
      expect(merged.appended.size).toBe(0);
    }
  });

  it('takes the later answer whole when nothing was shown', () => {
    const refined = response(['a', 'b']);
    const { response: merged, appended } = appendRefinedResponse(response([]), refined);
    expect(merged).toBe(refined);
    expect(appended.size).toBe(0);
  });

  it('keeps earlier additions marked across a second refinement', () => {
    const first = appendRefinedResponse(response(['a']), response(['a', 'b']));
    const second = appendRefinedResponse(first.response, response(['c', 'a']), first.appended);
    expect(second.response.groups.map((item) => item.documentId)).toEqual(['a', 'b', 'c']);
    expect([...second.appended].toSorted()).toEqual(['b', 'c']);
  });
});

describe('a quick answer before it is shown', () => {
  it('leads with the results named as the query, then those whose name carries it', () => {
    const quick = {
      ...response([]),
      groups: [
        group('lobar', 'Долевая пневмония'),
        group('text', 'Острый бронхит'),
        group('exact', 'Пневмония'),
        group('kids', 'Пневмония у детей'),
      ],
    } as SearchResponse;
    expect(orderQuickAnswer(quick, 'пневмония').groups.map((item) => item.documentId)).toEqual([
      'exact',
      'lobar',
      'kids',
      'text',
    ]);
  });
});
