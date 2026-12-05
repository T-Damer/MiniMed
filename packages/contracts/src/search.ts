import type { CoreIdentityHit } from '@localmed/contracts/core-identities';
import type { SearchDocumentDescriptor } from '@localmed/contracts/documents';
import { z } from 'zod';
import type { TerminologyMatchKind } from './terminology';

export const SearchModeSchema = z.enum(['auto', 'lexical', 'semantic', 'hybrid']);

export const SearchFiltersSchema = z.object({
  documentIds: z.array(z.string().min(1)).optional(),
  specialties: z.array(z.string().min(1)).optional(),
  ageGroups: z.array(z.string().min(1)).optional(),
  sectionTypes: z.array(z.string().min(1)).optional(),
});

export const SearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(20_000),
  mode: SearchModeSchema.default('auto'),
  analysisMode: z.enum(['lookup', 'clinical']).optional(),
  filters: SearchFiltersSchema.default({}),
  limit: z.number().int().min(1).max(100).default(20),
  includeSuggestions: z.boolean().default(true),
  /**
   * `false` searches the typed words as they are: a query that starts or ends with the name of a
   * source («Красота и медицина пневмония») is otherwise searched inside that source
   * (`SearchResponse.sourceScope`).
   */
  sourceNames: z.boolean().optional(),
  /**
   * Answer at once with what is ready. A search typed in the first seconds after a start otherwise
   * waits for the indexes of the first search (aliases, name variants, typo matcher: seconds on a
   * phone). With `quick`, a core that has not built them yet searches the typed words as text and
   * marks the response `partial`; the caller repeats the search without `quick` for the full one.
   * A warmed core may return a partial, dictionary-confirmed spelling candidate before full text.
   */
  quick: z.boolean().optional(),
});

export const AnalyzeQueryRequestSchema = z.object({
  query: z.string().trim().min(1).max(20_000),
  includeSuggestions: z.boolean().default(true),
});

export type SearchRequest = z.infer<typeof SearchRequestSchema>;
export type AnalyzeQueryRequest = z.infer<typeof AnalyzeQueryRequestSchema>;
export type SearchFilters = z.infer<typeof SearchFiltersSchema>;
export type SearchMode = z.infer<typeof SearchModeSchema>;

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export type QueryFactKind =
  | 'age'
  | 'sex'
  | 'duration'
  | 'temperature'
  | 'measurement'
  | 'symptom'
  | 'investigation'
  | 'medication'
  | 'location'
  | 'epidemiology'
  | 'negative-finding'
  | 'weight'
  | 'route'
  | 'dose-form'
  | 'strength'
  | 'frequency'
  | 'gestational-age'
  | 'pregnancy'
  | 'organ-function'
  | 'allergy';

export type LegacyQueryFactKind = Exclude<
  QueryFactKind,
  | 'weight'
  | 'route'
  | 'dose-form'
  | 'strength'
  | 'frequency'
  | 'gestational-age'
  | 'pregnancy'
  | 'organ-function'
  | 'allergy'
>;

export type ClinicalContextFactKind =
  | 'age'
  | 'measurement'
  | 'weight'
  | 'route'
  | 'dose-form'
  | 'strength'
  | 'frequency'
  | 'gestational-age'
  | 'pregnancy'
  | 'organ-function'
  | 'allergy';

export type QueryFactPolarity = 'positive' | 'negative' | 'uncertain';

export interface QueryFact<Kind extends QueryFactKind = LegacyQueryFactKind> {
  readonly id: string;
  readonly kind: Kind;
  readonly label: string;
  readonly value: string;
  readonly normalizedValue: string;
  readonly unit: string | null;
  readonly polarity: QueryFactPolarity;
  readonly range: TextRange;
}

export type ClinicalContextFact<Kind extends ClinicalContextFactKind = ClinicalContextFactKind> =
  QueryFact<Kind>;

export interface QueryClinicalContext {
  readonly age: readonly ClinicalContextFact<'age'>[];
  readonly gestationalAge: readonly ClinicalContextFact<'gestational-age'>[];
  readonly sex: readonly QueryFact<'sex'>[];
  readonly duration: readonly QueryFact<'duration'>[];
  readonly weight: readonly ClinicalContextFact<'weight'>[];
  readonly route: readonly ClinicalContextFact<'route'>[];
  readonly doseForm: readonly ClinicalContextFact<'dose-form'>[];
  readonly strength: readonly ClinicalContextFact<'strength'>[];
  readonly frequency: readonly ClinicalContextFact<'frequency'>[];
  readonly measurements: readonly ClinicalContextFact<'measurement'>[];
  readonly positiveFindings: readonly QueryFact[];
  readonly negativeFindings: readonly QueryFact[];
  readonly currentMedicines: readonly QueryFact<'medication'>[];
  readonly pregnancy: readonly ClinicalContextFact<'pregnancy'>[];
  readonly organFunction: readonly ClinicalContextFact<'organ-function'>[];
  readonly allergies: readonly ClinicalContextFact<'allergy'>[];
}

export type SearchIntentKind =
  | 'diagnosis'
  | 'treatment'
  | 'medication'
  | 'disease-reference'
  | 'care-guidance'
  | 'administrative-reference'
  | 'mixed'
  | 'unknown';

export interface QueryIntent {
  readonly primary: SearchIntentKind;
  readonly secondary: readonly SearchIntentKind[];
  readonly confidence: number;
  readonly matchedSignals: readonly string[];
  readonly needsClarification: boolean;
}

export interface QueryMedicationCandidate {
  readonly canonicalTerm: string;
  readonly matchedText: string;
  readonly matchType: 'exact' | 'fuzzy';
}

export interface QueryMedicationDoseCalculation {
  readonly kind: 'medication-dose';
  readonly medicationCandidates: readonly QueryMedicationCandidate[];
}

export interface QueryInfusionVolumeCalculation {
  readonly kind: 'infusion-volume';
}

export type QueryCalculation = QueryMedicationDoseCalculation | QueryInfusionVolumeCalculation;

export type QueryBranchKind =
  | 'clinical'
  | 'original'
  | 'clause'
  | 'investigation'
  | 'medication'
  | 'intent';

export interface QueryBranch {
  readonly id: string;
  readonly kind: QueryBranchKind;
  readonly label: string;
  readonly query: string;
  readonly normalizedQuery: string;
  readonly terms: readonly string[];
  readonly weight: number;
}

export type SearchSuggestionField =
  | 'age'
  | 'sex'
  | 'duration'
  | 'temperature'
  | 'medications'
  | 'investigations'
  | 'epidemiology'
  | 'diagnosis'
  | 'severity'
  | 'control'
  | 'weight'
  | 'context'
  | 'goal';

export interface SearchSuggestion {
  readonly id: string;
  readonly field: SearchSuggestionField;
  readonly label: string;
  readonly insertion: string;
  readonly detail: string;
  readonly priority: number;
  readonly kind: 'missing-field' | 'query-refinement';
}

export interface QueryAnalysis {
  readonly originalQuery: string;
  readonly normalizedQuery: string;
  readonly intent?: QueryIntent;
  readonly calculation?: QueryCalculation;
  readonly facts: readonly QueryFact[];
  /** Optional for adapters that only return a legacy analysis; lexical analysis populates it. */
  readonly clinicalContext?: QueryClinicalContext;
  readonly branches: readonly QueryBranch[];
  readonly suggestions: readonly SearchSuggestion[];
  readonly warnings: readonly string[];
}

export type SearchResultCategory =
  | 'overview'
  | 'clinical-picture'
  | 'differential-diagnosis'
  | 'diagnostics'
  | 'treatment'
  | 'routing'
  | 'follow-up'
  | 'other';

export interface SearchResult {
  /** Stable canonical knowledge identity when the hit is a concept-backed card. */
  readonly conceptId?: string;
  /** Source-backed occurrence index; not a generated clinical inference. */
  readonly terminologyConceptIds?: readonly string[];
  readonly chunkId: string;
  readonly documentId: string;
  readonly documentVersionId: string;
  readonly sectionId: string;
  readonly anchor: string;
  readonly title: string;
  readonly sectionPath: readonly string[];
  readonly snippet: string;
  readonly highlightedRanges: readonly TextRange[];
  readonly lexicalScore: number;
  readonly semanticScore: number | null;
  readonly finalScore: number;
  readonly matchedTerms: readonly string[];
  readonly matchedBranches: readonly string[];
  readonly sectionType: string | null;
  readonly category: SearchResultCategory;
}

export type SearchResultDocumentType =
  | 'clinical-recommendation'
  | 'medication'
  | 'order'
  | 'law'
  | 'legal'
  | 'calculator'
  | 'assessment'
  | 'icd10'
  | 'icd11'
  | 'definition'
  | 'reference';

/**
 * The ATC code that found a drug when the typed query was an ATC code or prefix (ATC5): the code the
 * drug is found under, and, when the code is one several sources agree on where the registry holds
 * only a group stub, that stub («J05AX13 · в реестре: L03AX»).
 */
export interface SearchAtcMatch {
  readonly code: string;
  readonly registryCode?: string;
}

/** One ATC group of a drug class and how many drugs of the directory carry its code. */
export interface SearchDrugClassGroup {
  /** ATC code of the group (level 2–4, Latin upper case). */
  readonly code: string;
  /** The group's name in the НСИ «АТХ» dictionary, when the application knows it. */
  readonly name: string | null;
  readonly drugCount: number;
}

/**
 * The drug class a query named as a whole («макролиды», «статинами», «ингибиторы АПФ»): the class
 * as the reader calls it and the ATC groups it stands for. The drugs of the class come first among
 * the response's groups (each with its `atcMatch`), at most {@link SearchDrugClass.listed} of
 * {@link SearchDrugClass.drugCount}; the usual documents follow them (SRCH1, owner decision 10-14).
 */
export interface SearchDrugClass {
  readonly label: string;
  readonly groups: readonly SearchDrugClassGroup[];
  /** Distinct drugs (substance cards) under the class's codes. */
  readonly drugCount: number;
  /** How many of them are the first groups of the response. */
  readonly listed: number;
}

export interface SearchResultGroup {
  /** Full document represented by a discovery pointer, available before the UI loads its catalog. */
  readonly targetDocumentId?: string;
  /** Present only when every grouped hit resolves to the same canonical concept. */
  readonly conceptId?: string;
  readonly terminologyMatch?: TerminologyMatchKind;
  readonly documentId: string;
  readonly title: string;
  readonly bestScore: number;
  readonly categories: readonly SearchResultCategory[];
  readonly documentKind?:
    | 'medication'
    | 'clinical-recommendation'
    | 'legal'
    | 'calculator'
    | 'assessment'
    | 'reference';
  /** What the source is, in words a reader knows: finer than {@link documentKind}. */
  readonly documentType?: SearchResultDocumentType;
  readonly ageGroups?: readonly string[];
  readonly contentKind?: 'summary' | 'pointer' | 'full-text';
  /** Present only when the group was found by an ATC code typed as the query. */
  readonly atcMatch?: SearchAtcMatch;
  readonly results: readonly SearchResult[];
}

export interface SearchBranchDiagnostics {
  readonly id: string;
  readonly label: string;
  readonly ftsQuery: string;
  readonly candidateCount: number;
  readonly elapsedMs: number;
  readonly weight: number;
}

export type SemanticSearchStatus = 'disabled' | 'used' | 'fallback';

export interface SemanticSearchDiagnostics {
  readonly status: SemanticSearchStatus;
  readonly requestedMode: SearchMode;
  readonly profileId: string | null;
  readonly candidateCount: number;
  readonly elapsedMs: number;
  readonly fallbackReason: string | null;
}

export interface SearchDiagnostics {
  readonly ftsQuery: string;
  readonly candidateCount: number;
  readonly aliasMatches: readonly string[];
  readonly terms: readonly string[];
  readonly branches: readonly SearchBranchDiagnostics[];
  readonly semantic: SemanticSearchDiagnostics;
}

/**
 * One misspelt query word and what it was corrected to (roadmap item 19): the closest beginning of
 * a title, alias, terminology or exact source name of the mounted corpus
 * (`@localmed/search-lexical` `correctWord`). Present only when the typed query named nothing and
 * the corrected query did, or when drugs were found for a misspelt drug name; a query that already
 * matches is never corrected.
 *
 * UI: the search box shows the typed text with the wrong letters struck out and the right letters
 * added (`search-correction.ts`); tapping it puts the corrected text in the box.
 */
export interface QueryWordCorrection {
  readonly original: string;
  readonly corrected: string;
  /** Similarity in `[0, 1]` between `original` and `corrected` (1 − weighted edits / length). */
  readonly score: number;
}

export interface QueryCorrection {
  readonly correctedQuery: string;
  readonly corrections: readonly QueryWordCorrection[];
}

/**
 * How a typed name was reinterpreted when the typed form named nothing in the searched documents
 * (roadmap item 3): `layout` — the same keys on the other keyboard layout («vtnajhvby» →
 * «метформин»); `transliteration` — a Latin spelling read as a Russian name («nurofen» →
 * «нурофен»); `layout-transliteration` — Latin typed on the Russian layout («ьуеащкьшт» →
 * «метформин»); `latin-name` — the declared Latin name of a drug («Nurofen» → «Нурофен»).
 */
export type QueryRewriteKind =
  | 'layout'
  | 'transliteration'
  | 'layout-transliteration'
  | 'latin-name';

/**
 * Present only when a rewrite of the typed query produced `SearchResponse.groups`: the typed query
 * itself found no title or alias naming it. UI copy: «Показаны результаты по: {query}».
 */
export interface QueryRewrite {
  readonly kind: QueryRewriteKind;
  readonly query: string;
}

/**
 * Present only when the typed query started or ended with the name of a source and the search ran
 * inside that source. UI copy: «Источник: {label}» with {documentCount} materials; an empty
 * `remainder` is a bare source name, whose documents are listed instead of searched.
 */
export interface SourceScope {
  /** Stable id of the source (several joined by «+» when one name stands for more). */
  readonly id: string;
  /** The source's name as its documents carry it. */
  readonly label: string;
  /** Distinct documents of the source in the searched scope. */
  readonly documentCount: number;
  /** The words searched inside the source: the typed query without the source name. */
  readonly remainder: string;
}

export interface SearchResponse {
  /** Exact source names outside clinical FTS; each target must be resolved before opening. */
  readonly identities?: readonly CoreIdentityHit[];
  readonly requestId: string;
  readonly normalizedQuery: string;
  readonly elapsedMs: number;
  readonly modeUsed: 'lexical' | 'semantic' | 'hybrid';
  readonly analysis: QueryAnalysis;
  readonly suggestions: readonly SearchSuggestion[];
  readonly groups: readonly SearchResultGroup[];
  readonly diagnostics: SearchDiagnostics;
  /** Present only when misspelt words were corrected; see `QueryCorrection`. */
  readonly queryCorrection?: QueryCorrection;
  /** Present only when the layout / transliteration fallback replaced the typed query. */
  readonly queryRewrite?: QueryRewrite;
  /** Present only when the query named a source and the search ran inside it. */
  readonly sourceScope?: SourceScope;
  /**
   * Roadmap items 5 and 14: a lookup that names nothing and reads like a description or complaint
   * («боль в груди при вдохе») also asks the semantic model for clinical recommendations.
   * `added` lists the recommendations put into the groups; `model-missing` means the model that
   * would answer such a query is not installed, so the UI can offer it.
   */
  readonly descriptionRecommendations?: DescriptionRecommendations;
  /** Present only when the whole query named a drug class; see {@link SearchDrugClass}. */
  readonly drugClass?: SearchDrugClass;
  /**
   * The answer of a `quick` request made before the first-search indexes were ready: the typed
   * words found as text, without aliases, name variants, exact names or typo correction.
   */
  readonly partial?: true;
  /** Source descriptors for the displayed hits of a discovery-only quick search. */
  readonly matchedDocuments?: readonly SearchDocumentDescriptor[];
}

export type DescriptionRecommendations =
  | { readonly status: 'added'; readonly documentIds: readonly string[] }
  | { readonly status: 'model-missing' };
