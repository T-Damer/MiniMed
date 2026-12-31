import type { AliasRecord } from '@localmed/domain';
import type { AliasExpansion } from './aliases';
import {
  type ClinicalQueryPlan,
  type LookupPlanOptions,
  buildLookupQueryPlan as originalLookup,
} from './analysis';
import {
  createMedicationSpellingMatcher,
  createMedicationSpellingMatcherSliced,
  type MedicationSpellingMatcher,
} from './medication-spelling';
import type { TimeSlicer } from './time-slice';

// The key is the immutable vocabulary supplied by the current core, not a query or a global edition.
// Reinitialization replaces that array; old indexes are collectible with their vocabulary.
/** Label of a search branch or hit found for a likely misspelling of a drug name. */
export const MEDICATION_SPELLING_LABEL = 'Возможная опечатка';

const matchers = new WeakMap<readonly AliasRecord[], MedicationSpellingMatcher>();
const preparingMatchers = new WeakMap<readonly AliasRecord[], Promise<void>>();

/**
 * Builds the misspelling matcher of an alias vocabulary ahead of the first lookup, in short steps.
 * A lookup that arrives first builds it at once, as before.
 */
export function prepareLookupSpelling(
  aliases: readonly AliasRecord[],
  slice: TimeSlicer,
): Promise<void> {
  if (matchers.has(aliases)) return Promise.resolve();
  let running = preparingMatchers.get(aliases);
  if (!running) {
    running = createMedicationSpellingMatcherSliced(aliases, slice)
      .then((match) => {
        if (!matchers.has(aliases)) matchers.set(aliases, match);
      })
      .finally(() => {
        preparingMatchers.delete(aliases);
      });
    preparingMatchers.set(aliases, running);
  }
  return running;
}

export interface MedicationLookupPlan extends ClinicalQueryPlan {
  readonly medicationSpellingNames?: readonly string[];
  /**
   * Present only when spelling alternatives were added. The caller must verify that the typed
   * subject is absent from the searched corpus before using them: a correctly spelled symptom
   * such as "дизурия" can be two edits away from an unrelated medicine name.
   */
  readonly medicationSpelling?: {
    readonly subject: string;
    readonly withoutSpelling: ClinicalQueryPlan;
  };
}

/** Source lookup adds labelled alternatives; clinical facts/calculators keep the original parser. */
export function buildLookupQueryPlan(
  query: string,
  aliases: readonly AliasRecord[],
  preparedExpansion?: AliasExpansion,
  options?: LookupPlanOptions & { readonly knownNonDrug?: boolean },
): MedicationLookupPlan {
  const original = originalLookup(query, aliases, preparedExpansion, options);
  if (options?.knownNonDrug) return original;
  let match = matchers.get(aliases);
  if (!match) {
    match = createMedicationSpellingMatcher(aliases);
    matchers.set(aliases, match);
  }
  const candidates = match(query);
  if (!candidates.length) return original;
  const { lookupTitleRescue: _titleRescue, ...withoutTitleRescue } = original;
  const branches = [...original.branches];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    // Reuse the existing quoted/stemmed query builder; never concatenate user text into SQL.
    const corrected = originalLookup(candidate.replacementQuery, [], {
      terms: candidate.canonicalTerms,
      matches: [],
      matchedAliases: [],
      matchSpans: [],
    });
    const branch = corrected.branches[0];
    if (!branch || seen.has(branch.ftsQuery)) continue;
    seen.add(branch.ftsQuery);
    branches.push({
      ...branch,
      id: `medication-spelling-${seen.size}`,
      kind: 'medication',
      label: `${MEDICATION_SPELLING_LABEL}: ${candidate.name}${candidate.omittedSuffix ? ' (название с уточняющим суффиксом)' : ''}`,
      weight: 0.95 - candidate.cost * 0.02,
    });
  }
  const terms = [...new Set(branches.flatMap((branch) => branch.terms))];
  return {
    ...withoutTitleRescue,
    // A misspelled name is covered by its corrected spelling, which a typed-word group cannot see.
    lookupTermGroups: [],
    medicationSpelling: { subject: candidates[0]?.matchedText ?? '', withoutSpelling: original },
    medicationSpellingNames: [
      ...new Set(candidates.flatMap((candidate) => [candidate.name, ...candidate.canonicalTerms])),
    ],
    branches,
    terms,
    ftsQuery: branches.map((branch) => branch.ftsQuery).join(' || '),
    aliasMatches: [
      ...original.aliasMatches,
      ...candidates.map(
        (candidate) => `${candidate.matchedText} → ${candidate.name} (возможная опечатка)`,
      ),
    ],
    analysis: {
      ...original.analysis,
      branches,
      warnings: [
        ...original.analysis.warnings,
        `${MEDICATION_SPELLING_LABEL} в названии препарата. Варианты поиска: ${candidates.map((candidate) => candidate.name).join('; ')}. Проверьте название: это не рекомендация заменить препарат.`,
      ],
    },
  };
}
