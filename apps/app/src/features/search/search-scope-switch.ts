import type {
  MedicalDocumentSummary,
  SearchResponse,
  SearchResultGroup,
} from '@localmed/contracts';

import { documentMatchesSearchScope, type SearchScope } from '@/features/search/ScopedMedicalCore';

function groupMatchesScopeFallback(group: SearchResultGroup, scope: SearchScope): boolean {
  if (scope === 'all') return true;
  if (scope === 'medications') {
    return group.documentType === 'medication' || group.documentKind === 'medication';
  }
  if (scope === 'guidelines') {
    return (
      group.documentType === 'clinical-recommendation' ||
      group.documentKind === 'clinical-recommendation'
    );
  }
  if (scope === 'legal') {
    return (
      group.documentType === 'order' ||
      group.documentType === 'law' ||
      group.documentType === 'legal' ||
      group.documentKind === 'legal'
    );
  }
  if (scope === 'calculators') {
    return group.documentType === 'calculator' || group.documentKind === 'calculator';
  }
  if (scope === 'assessments') {
    return group.documentType === 'assessment' || group.documentKind === 'assessment';
  }
  if (scope === 'icd11') {
    return group.documentType === 'icd11';
  }
  if (scope === 'conditions') {
    return group.documentType === 'icd10' || group.documentType === 'reference';
  }
  return false;
}

/**
 * Narrows an already visible search response to `nextScope` while the full scoped search runs in
 * the background, so switching sections never wipes the current query or flashes an empty screen.
 *
 * Returns `undefined` when no previous results can be classified into `nextScope`, letting the
 * caller show a clean scoped loading state instead of stale cross-section hits.
 */
export function narrowSearchResponseForScope(
  previous: SearchResponse | undefined,
  nextScope: SearchScope,
  documentsById: ReadonlyMap<string, Pick<MedicalDocumentSummary, 'sourceType' | 'metadata'>>,
): SearchResponse | undefined {
  if (!previous) return undefined;
  if (nextScope === 'all') {
    return { ...previous, partial: true };
  }
  const matchedById = new Map(
    (previous.matchedDocuments ?? []).map((descriptor) => [descriptor.id, descriptor] as const),
  );
  const matchingGroups = previous.groups.filter((group) => {
    const known = documentsById.get(group.documentId) ?? matchedById.get(group.documentId);
    if (known) return documentMatchesSearchScope(known, nextScope);
    return groupMatchesScopeFallback(group, nextScope);
  });
  if (matchingGroups.length === 0) return undefined;
  return {
    ...previous,
    partial: true,
    groups: matchingGroups,
  };
}

/**
 * Resolves the search-field text when `scope` or `specialty` changes.
 *
 * Toggling Clinical Breakdown («Разбор») on or off is a mode switch over the *same* search field,
 * never a separate section tab: it must always keep `previousQuery` (including an empty string when
 * the doctor just cleared the field and auto-Razbor turned off), never resurrecting a stale saved
 * query from `sectionState`.
 */
export function resolveScopeSwitchQuery(options: {
  readonly previousQuery: string;
  readonly keepActiveQuery: boolean;
  readonly clinicalToggle: boolean;
  readonly savedQuery: string | undefined;
  readonly urlQuery: string | undefined;
}): string {
  if (options.clinicalToggle || options.keepActiveQuery) {
    return options.previousQuery;
  }
  return options.savedQuery ?? options.urlQuery ?? '';
}
