import {
  AnalyzeQueryRequestSchema,
  type ChunkContext,
  ContentPackSeedSchema,
  type CoreCapabilities,
  type CoreStatus,
  DefinitionReferenceRequestSchema,
  err,
  type LocalMedError,
  localMedError,
  type MedicalCore,
  type MedicalDocument,
  type MedicalDocumentSummary,
  type MedicalSection,
  ok,
  type QueryAnalysis,
  type Result,
  type SearchFilters,
  type SearchRequest,
  SearchRequestSchema,
  type SearchResponse,
  type SearchResult,
  type SearchResultCategory,
  type SearchResultGroup,
} from '@localmed/contracts';
import {
  COLLOQUIAL_SINGLE_DRUG_ALIASES,
  colloquialSingleCanonicalTerm,
  colloquialSingleDrugAliasRecords,
  type InformalMixtureMatch,
  matchesInformalMixtureText,
  matchInformalMixtureQuery,
} from '@localmed/core/colloquial-medications';
import type { PreparedNameIndex } from '@localmed/core/prepared-name-index';
import type { ChunkRecord } from '@localmed/domain';
import {
  analyzeClinicalQuery,
  buildLookupQueryPlan,
  buildSnippet,
  type createAliasExpander,
  createAliasExpanderSliced,
  createTimeSlicer,
  DILUTED_DIAGNOSIS_ALIAS_BRANCH_ID,
  expandAliases,
  findNormalizedPhraseIndex,
  fuzzyPhraseSpan,
  hasWordPrefix,
  isSymptomPhraseQuery,
  type LexicalQueryBranchPlan,
  type LookupTermGroup,
  lightStemRussian,
  MEDICATION_SPELLING_LABEL,
  MIN_FUZZY_TOKEN_LENGTH,
  type NameVocabulary,
  normalizeSurfaceText,
  parseAtcQuery,
  prepareLookupSpelling,
  searchSubjectText,
  tokenize,
} from '@localmed/search-lexical';
import {
  LEGACY_SEMANTIC_FUSION,
  profilesCompatible,
  type QueryEmbedder,
  type SemanticFusion,
} from '@localmed/search-semantic';
import type {
  LexicalHit,
  MedicalStore,
  SearchDocumentDescriptor,
  VectorHit,
} from '@localmed/storage';
import { atcDrugGroups, type DrugCodeDirectory, withAtcGroups } from './atc-drug-search';
import { isSupersededSummaryDocument } from './document-siblings';
import { drugClassSearch, withDrugClassGroups } from './drug-class-search';
import { demoteHomeopathicGroups } from './homeopathy-demotion';
import {
  DEFAULT_ICD_BRIDGE_TUNING,
  documentIcdCodes,
  type IcdBridgeTuning,
  IcdRecommendationIndex,
  isRecommendationDocument,
  titleCoverage,
} from './icd-bridge';
import {
  groupChunksBySection,
  metadataStrings,
  toDocumentSummary,
  toMedicalDocument,
  toMedicalSection,
} from './mappers';
import {
  isMedicationDescriptor,
  isOverviewResult,
  overviewDocumentIds,
  readOverviewHit,
  withOverviewFirst,
} from './medication-overview';
import {
  drugSpellingCorrectionAccelerated,
  nameVariantCandidates,
  responseNamesQuery,
  spellingCorrectionAccelerated,
  type WordCorrectionAccelerator,
} from './name-variant-fallback';
import { QueryDocumentIndex } from './query-document-index';
import {
  collapseGroupsByTargetDocument,
  dropGroupsWithoutSubject,
  isRecommendationOrItsPointer,
  rankSearchGroupsByQuery,
} from './query-group-ranking';
import {
  resolveSearchResultContext,
  type SearchResultContextHint,
  searchResultContextFallbackMessage,
} from './search-context';
import { prioritizeSymptomLevelGroups } from './symptom-phrase-ranking';
import { TerminologySearchIndex } from './terminology-search';

export interface CreateMedicalCoreOptions {
  readonly store: MedicalStore;
  readonly seed?: unknown;
  readonly platform?: CoreCapabilities['platform'];
  readonly embedder?: QueryEmbedder;
  readonly searchExecution?: CoreCapabilities['searchExecution'];
  /** A short-lived core over the base SQLite file used before the installed packs attach. */
  readonly discoveryOnly?: boolean;
  /** Optional checksum-bound, packaged discovery name dictionary. */
  readonly loadPreparedNameIndex?: () => Promise<PreparedNameIndex | undefined>;
  /** S3 switches, on by default; benchmarks turn one off to measure before/after. */
  readonly icdBridge?: boolean | Partial<IcdBridgeTuning>;
  readonly nameVariants?: boolean;
  /** Roadmap item 19: misspelt words corrected after the name variants; on by default. */
  readonly spellingCorrection?: boolean;
  /** Optional device accelerator; the browser kernel remains authoritative. */
  readonly wordCorrectionAccelerator?: WordCorrectionAccelerator;
  /**
   * Roadmap items 5/14: a lookup that names nothing and reads like a description also gets the
   * recommendations the semantic model finds for it; on by default.
   */
  readonly descriptionRecommendations?: boolean;
  /**
   * ATC5: the drugs and the ATC codes they are found under. With it, a query that is an ATC code or
   * prefix («J05AX13», «N06», «о05») also lists the drugs that carry it; without it such a query is
   * an ordinary text query.
   */
  readonly drugCodes?: DrugCodeDirectory;
}

/** A whole HTML tag with attributes: a pasted `<img src=x onerror=alert(1)>` is no query. */
const MARKUP_TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?>/giu;

/** Recommendations a description lookup adds, and the first group they go behind. */
const DESCRIPTION_RECOMMENDATIONS = 3;
const DESCRIPTION_MIN_WORDS = 2;

interface BranchContribution {
  readonly branchId: string;
  readonly score: number;
}

interface AggregatedHit {
  readonly hit: LexicalHit;
  readonly branchIds: Set<string>;
  readonly branchLabels: Set<string>;
  readonly terms: Set<string>;
  readonly branchContributions: BranchContribution[];
  sectionBoost: number;
  score: number;
  bestLexicalScore: number;
}

function asLocalMedError(error: unknown): LocalMedError {
  if (error instanceof Error) {
    const code = error.message.includes('FTS5') ? 'FTS5_UNAVAILABLE' : 'DATABASE_UNAVAILABLE';
    return localMedError(code, error.message, { name: error.name });
  }
  return localMedError('UNKNOWN', 'Unknown LocalMed core error.');
}

/**
 * Query terms found in the hit's text. `wordStart` (lexical lookup) requires a term to begin a word
 * and a short word to end it («боли» is not in «болиголов»); otherwise any substring counts, as the
 * hybrid ranking was tuned with.
 */
function matchedTerms(
  hit: LexicalHit,
  terms: readonly string[],
  wordStart = false,
): readonly string[] {
  const haystack = normalizeSurfaceText(
    `${hit.document.title} ${hit.section.sectionPath.join(' ')} ${hit.chunk.originalText}`,
  );
  return terms.filter((term) => {
    const normalized = normalizeSurfaceText(term);
    return wordStart ? hasWordPrefix(haystack, normalized) : haystack.includes(normalized);
  });
}

const PRESENTATION_FIELD_PATTERN =
  /(?:^|[;\n])\s*(?:-\s*)?(?:тн|торговое\s+наименование|лекарственная\s+форма|нормализованные\s+формы\/дозировки)\s*:\s*([^.;\n]+)/giu;
const KNOWN_PRESENTATION_FIELD_PATTERN =
  /(?:^|[;\n])\s*(?:-\s*)?(?:тн|торговое\s+наименование)\s*:\s*([^.;\n]+)/giu;

function presentationRowTerms(originalText: string, terms: readonly string[]): readonly string[] {
  const normalizedTerms = terms
    .map((term) => normalizeSurfaceText(term))
    .filter((term) => term.length >= 3);
  if (normalizedTerms.length === 0) return [];

  const candidates = originalText
    .split(/\r?\n/u)
    .map((line) => {
      const normalizedLine = normalizeSurfaceText(line);
      const matchedTermCount = new Set(
        normalizedTerms.filter((term) => normalizedLine.includes(term)),
      ).size;
      KNOWN_PRESENTATION_FIELD_PATTERN.lastIndex = 0;
      const exactAliasValues = [...line.matchAll(KNOWN_PRESENTATION_FIELD_PATTERN)].map((match) =>
        normalizeSurfaceText(match[1] ?? ''),
      );
      const exactAliasCount = normalizedTerms.filter((term) =>
        exactAliasValues.includes(term),
      ).length;
      const hasPresentationField = PRESENTATION_FIELD_PATTERN.test(line);
      PRESENTATION_FIELD_PATTERN.lastIndex = 0;
      return { line, matchedTermCount, exactAliasCount, hasPresentationField };
    })
    .filter((candidate) => candidate.hasPresentationField && candidate.matchedTermCount > 0);
  const best = candidates.toSorted(
    (left, right) =>
      right.exactAliasCount - left.exactAliasCount ||
      right.matchedTermCount - left.matchedTermCount,
  )[0];
  if (!best) return [];

  const values: string[] = [];
  PRESENTATION_FIELD_PATTERN.lastIndex = 0;
  for (const match of best.line.matchAll(PRESENTATION_FIELD_PATTERN)) {
    const value = match[1]?.trim();
    if (value && !values.includes(value)) values.push(value);
  }
  return values;
}

function buildQueryAlignedSnippet(
  hit: LexicalHit,
  terms: readonly string[],
): ReturnType<typeof buildSnippet> {
  const rowTerms = presentationRowTerms(hit.chunk.originalText, terms);
  const snippetTerms = [...terms, ...rowTerms.filter((term) => !terms.includes(term))];
  return buildSnippet(hit.chunk.originalText, snippetTerms, rowTerms.length > 0 ? 520 : 360);
}

function conceptIdFromMetadata(metadata: Readonly<Record<string, unknown>>): string | undefined {
  const value = metadata['conceptId'];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function resultCategory(sectionType: string | null): SearchResultCategory {
  switch (sectionType) {
    case 'definition':
    case 'classification':
      return 'overview';
    case 'clinical-picture':
      return 'clinical-picture';
    case 'differential-diagnosis':
      return 'differential-diagnosis';
    case 'diagnostics':
      return 'diagnostics';
    case 'treatment':
      return 'treatment';
    case 'routing':
      return 'routing';
    case 'rehabilitation':
    case 'follow-up':
    case 'prevention':
      return 'follow-up';
    default:
      return 'other';
  }
}

function toSearchResult(aggregate: AggregatedHit, wordStart = false): SearchResult {
  const terms = [...aggregate.terms];
  const matches = matchedTerms(aggregate.hit, terms, wordStart);
  const snippet = buildQueryAlignedSnippet(aggregate.hit, matches.length > 0 ? matches : terms);
  const conceptId = conceptIdFromMetadata(aggregate.hit.document.metadata);
  return {
    ...(conceptId ? { conceptId } : {}),
    chunkId: aggregate.hit.chunk.id,
    documentId: aggregate.hit.document.id,
    documentVersionId: aggregate.hit.document.version.id,
    sectionId: aggregate.hit.section.id,
    anchor: aggregate.hit.chunk.anchor,
    title: aggregate.hit.document.metadata['terminology']
      ? (aggregate.hit.document.shortTitle ?? aggregate.hit.document.title)
      : aggregate.hit.document.title,
    terminologyConceptIds: metadataStrings(
      aggregate.hit.chunk.metadata,
      'terminologyConceptIds',
    ).filter((id) => /^mesh\.M\d+$/u.test(id)),
    sectionPath: aggregate.hit.section.sectionPath,
    snippet: snippet.text,
    highlightedRanges: snippet.ranges,
    lexicalScore: aggregate.bestLexicalScore,
    semanticScore: null,
    finalScore: aggregate.score,
    matchedTerms: matches,
    matchedBranches: [...aggregate.branchLabels],
    sectionType: aggregate.hit.section.sectionType,
    category: resultCategory(aggregate.hit.section.sectionType),
  };
}

/**
 * The section a question is *about*, judged from how doctors actually phrase it. Symptom words pull
 * lexical scores toward clinical-picture chunks, so without this preference "чем отпаивать" ranked
 * the symptom description above the rehydration guidance. Order matters: routing outranks treatment
 * so that an urgent "куда/когда" question is not read as a drug question.
 */
export type RequestedSectionType =
  | 'diagnostics'
  | 'routing'
  | 'treatment'
  | 'clinical-picture'
  | 'classification'
  | 'definition'
  | 'follow-up';

export function requestedSectionType(query: string): RequestedSectionType | null {
  if (
    /(?:^|\s)диагностик/u.test(query) ||
    /(?:^|\s)критери[йяеию]/u.test(query) ||
    /(?:какие|нужны\s+ли)\s+(?:обследовани|анализ)/u.test(query) ||
    /подтвердит[ьи]\s+диагноз/u.test(query)
  ) {
    return 'diagnostics';
  }
  if (/(?:^|\s)(?:симптом|признак[иа]|проявлени|клиническ[а-я]*\s+картин)/u.test(query)) {
    return 'clinical-picture';
  }
  if (/(?:^|\s)(?:классификац|степен[ьи]\s+тяжест|стади[ияю]\s+)/u.test(query)) {
    return 'classification';
  }
  if (/(?:^|\s)(?:патогенез|этиологи|что\s+такое)/u.test(query)) {
    return 'definition';
  }
  if (
    /(?:маршрутизац|госпитализ|экстренн|реанимац|интенсивн[а-я]*\s+(?:помощ|терапи))/u.test(
      query,
    ) ||
    /красн[а-я]*\s+флаг/u.test(query) ||
    /что\s+делать/u.test(query)
  ) {
    return 'routing';
  }
  if (
    /(?:^|\s)(?:лечени|лечить|терапи|помощ[ьи]\s+при)/u.test(query) ||
    /(?:^|\s)(?:показани|применени|применять|применяют)/u.test(query) ||
    /(?:отпаива|чем\s+поить)/u.test(query) ||
    /антибиотик/u.test(query) ||
    /препарат[а-я]*\s+выбора/u.test(query) ||
    /дозировк/u.test(query)
  ) {
    return 'treatment';
  }
  if (/(?:^|\s)(?:профилактик|реабилитац|диспансерн[а-я]*\s+наблюден)/u.test(query)) {
    return 'follow-up';
  }
  return null;
}

/**
 * Sections like "Ограничения"/"Источник и ограничения" describe what a card does NOT cover. They
 * legitimately match many queries (they repeat the card's own terms), but they must not lead a
 * document group unless the doctor asked about limitations themselves.
 */
function isMetaSection(result: SearchResult): boolean {
  const leaf = normalizeSurfaceText(result.sectionPath.at(-1) ?? '');
  return leaf === 'ограничения' || leaf === 'источник и ограничения';
}

interface MedicationAliasCandidate {
  readonly alias: string;
  readonly normalizedAlias: string;
  readonly normalizedCanonicalTerm: string;
}

const TRADE_NAME_FIELD_PATTERN =
  /(?:^|[.;])\s*(?:…\s*)?(?:-\s*)?(?:тн|торговое\s+наименование)\s*:\s*([^.;\n]+)/giu;

function presentationTradeNameFromSnippet(
  snippet: string,
  query: string,
  searchTerms: readonly string[],
  aliases: readonly MedicationAliasCandidate[],
): string | null {
  const normalizedTerms = [
    ...new Set(
      [...searchTerms, ...tokenize(query)]
        .map((term) => normalizeSurfaceText(term))
        .filter((term) => term.length >= 3),
    ),
  ];
  const candidates = snippet.split(/\r?\n/u).flatMap((line) => {
    TRADE_NAME_FIELD_PATTERN.lastIndex = 0;
    return [...line.matchAll(TRADE_NAME_FIELD_PATTERN)].flatMap((match) => {
      const value = match[1]?.trim();
      if (!value) return [];
      const normalizedLine = normalizeSurfaceText(line);
      const normalizedValue = normalizeSurfaceText(value);
      const matchedTermCount = new Set(
        normalizedTerms.filter((term) => normalizedLine.includes(term)),
      ).size;
      const exactQueryAlias = aliases.some((alias) => alias.normalizedAlias === normalizedValue);
      return [{ value, matchedTermCount, exactQueryAlias }];
    });
  });
  return (
    candidates.toSorted(
      (left, right) =>
        right.matchedTermCount - left.matchedTermCount ||
        Number(right.exactQueryAlias) - Number(left.exactQueryAlias),
    )[0]?.value ?? null
  );
}

/** The group is titled with the product the whole query names: «Аспирин · АЦЕТИЛСАЛИЦИЛОВАЯ КИСЛОТА». */
function namesTypedProduct(group: SearchResultGroup, typedQuery: string): boolean {
  const separator = group.title.indexOf(' · ');
  return separator > 0 && normalizeSurfaceText(group.title.slice(0, separator)) === typedQuery;
}

function selectedGroupPresentation(
  first: SearchResult,
  query: string,
  searchTerms: readonly string[],
  aliases: readonly MedicationAliasCandidate[],
): string | null {
  const normalizedTitle = normalizeSurfaceText(first.title);
  const queryAlias = aliases.find(
    (candidate) => candidate.normalizedCanonicalTerm === normalizedTitle,
  )?.alias;
  const snippetTradeName = presentationTradeNameFromSnippet(
    first.snippet,
    query,
    searchTerms,
    aliases.filter((candidate) => candidate.normalizedCanonicalTerm === normalizedTitle),
  );
  if (!queryAlias || !snippetTradeName) return queryAlias ?? null;
  // The product line may name a longer product of the same brand («Нурофен Экспресс» for the typed
  // «Нурофен»), never another name that merely shares more of the expanded query («Аспирин» is not
  // retitled «Ацетилсалициловая кислота Медисорб», SRCH1).
  const aliasWords = tokenize(normalizeSurfaceText(queryAlias));
  const productWords = tokenize(normalizeSurfaceText(snippetTradeName));
  return productWords.length > aliasWords.length &&
    aliasWords.every((word, index) => productWords[index] === word)
    ? snippetTradeName
    : queryAlias;
}

type MedicalAliasRecords = Awaited<ReturnType<MedicalStore['listAliases']>>;
type MedicalAliasRecord = MedicalAliasRecords[number];

function isFixedCombinationTerm(term: string): boolean {
  const normalizedTerm = normalizeSurfaceText(term);
  return /[+;/]/u.test(normalizedTerm) || /(?:^|\s)и(?:\s|$)/u.test(normalizedTerm);
}

/** What the filter needs of a canonical term, worked out once: a drug has many aliases. */
interface CanonicalTermFacts {
  readonly normalized: string;
  /** The twice-stemmed words when the term is a fixed combination; null when it is not one. */
  readonly combinationStems: string | null;
}

function canonicalTermFacts(term: string, known: Map<string, CanonicalTermFacts>) {
  let facts = known.get(term);
  if (!facts) {
    const normalized = normalizeSurfaceText(term);
    facts = {
      normalized,
      combinationStems: isFixedCombinationTerm(normalized)
        ? // The light stemmer needs a second pass to align «инфекции» and «инфекций».
          tokenize(normalized).map(lightStemRussian).map(lightStemRussian).join(' ')
        : null,
    };
    known.set(term, facts);
  }
  return facts;
}

function isComponentMedicationAlias(
  alias: MedicalAliasRecord,
  known: Map<string, CanonicalTermFacts>,
): boolean {
  if (alias.category !== 'medication') return false;
  const canonical = canonicalTermFacts(alias.canonicalTerm, known);
  if (canonical.combinationStems === null) return false;
  const normalizedAlias = normalizeSurfaceText(alias.alias);
  return (
    normalizedAlias !== canonical.normalized &&
    findNormalizedPhraseIndex(
      canonical.combinationStems,
      tokenize(normalizedAlias).map(lightStemRussian).map(lightStemRussian).join(' '),
    ) >= 0
  );
}

function keepsQueryAlias(
  alias: MedicalAliasRecord,
  known: Map<string, CanonicalTermFacts> = new Map(),
): boolean {
  return normalizeSurfaceText(alias.alias).length >= 2 && !isComponentMedicationAlias(alias, known);
}

/**
 * `filterQueryAliases` in slices: the list is every alias of the corpus, and in one piece the
 * filter held the main thread for 0.65 s at phone speed right after the start.
 */
/**
 * `items.map(map)` in slices. The document listings are tens of thousands of records with the drug
 * sets installed; mapped in one piece right after the store's sort they were part of a 0.6–1.4 s
 * frame at every start and core rebuild on a phone (performance log 0.6.109).
 */
async function mapSliced<T, R>(items: readonly T[], map: (item: T) => R): Promise<R[]> {
  const slice = createTimeSlicer();
  const mapped: R[] = new Array(items.length);
  for (let index = 0; index < items.length; index += 1) {
    mapped[index] = map(items[index] as T);
    const due = slice();
    if (due) await due;
  }
  return mapped;
}

/**
 * Lets each caller of a shared listing continue in a task of its own: several screens wait for
 * the same listing, and what they build from it ran back to back in the task that produced it.
 */
function ownTask(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === 'function') return scheduler.yield();
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** The quick search's alias list: one array, so the typo matcher built for it is kept. */
const NO_ALIASES: MedicalAliasRecords = [];

async function filterQueryAliasesSliced(
  aliases: MedicalAliasRecords,
): Promise<MedicalAliasRecords> {
  const slice = createTimeSlicer();
  const kept: MedicalAliasRecord[] = [];
  const known = new Map<string, CanonicalTermFacts>();
  for (const alias of aliases) {
    if (keepsQueryAlias(alias, known)) kept.push(alias);
    const due = slice();
    if (due) await due;
  }
  return kept;
}

interface PreparedMedicationAliases {
  /** Candidates indexed by their first normalized token for O(query tokens) lookup. */
  readonly byFirstToken: ReadonlyMap<string, readonly MedicationAliasCandidate[]>;
  /** Rare medication aliases with no alphanumeric token (fallback scan). */
  readonly tokenlessCandidates: readonly MedicationAliasCandidate[];
  /** Single-token normalized medication aliases for O(1) suffix-fallback checks. */
  readonly singleTokenAliases: ReadonlySet<string>;
  /** Pre-normalized two-token medication aliases for suffix-fallback matching. */
  readonly twoTokenAliases: readonly {
    readonly normalizedAlias: string;
    readonly normalizedCanonicalTerm: string;
  }[];
}

const EMPTY_PREPARED_MEDICATION_ALIASES: PreparedMedicationAliases = {
  byFirstToken: new Map(),
  tokenlessCandidates: [],
  singleTokenAliases: new Set(),
  twoTokenAliases: [],
};

// Preparing tens of thousands of medication aliases synchronously blocked the main thread for >2 s
// on phones (Xiaomi 0.6.127 perf log). Build the indexed lookup once per alias list in time slices.
const preparedMedicationAliasesPromise = new WeakMap<
  MedicalAliasRecords,
  Promise<PreparedMedicationAliases>
>();

function prepareMedicationAliasesSliced(
  aliases: MedicalAliasRecords,
): Promise<PreparedMedicationAliases> {
  if (aliases.length === 0) return Promise.resolve(EMPTY_PREPARED_MEDICATION_ALIASES);
  let pending = preparedMedicationAliasesPromise.get(aliases);
  if (pending) return pending;
  pending = (async (): Promise<PreparedMedicationAliases> => {
    const slice = createTimeSlicer();
    const byFirstToken = new Map<string, MedicationAliasCandidate[]>();
    const tokenlessCandidates: MedicationAliasCandidate[] = [];
    const singleTokenAliases = new Set<string>();
    const twoTokenAliases: { normalizedAlias: string; normalizedCanonicalTerm: string }[] = [];

    for (const alias of aliases) {
      if (alias.category === 'medication') {
        const normalizedAlias = normalizeSurfaceText(alias.alias);
        const normalizedCanonicalTerm = normalizeSurfaceText(alias.canonicalTerm);
        const aliasTokens = tokenize(normalizedAlias);
        if (aliasTokens.length === 1) {
          singleTokenAliases.add(normalizedAlias);
        } else if (aliasTokens.length === 2) {
          twoTokenAliases.push({ normalizedAlias, normalizedCanonicalTerm });
        }
        if (normalizedAlias !== normalizedCanonicalTerm) {
          const candidate: MedicationAliasCandidate = {
            alias: alias.alias,
            normalizedAlias,
            normalizedCanonicalTerm,
          };
          const firstToken = aliasTokens[0];
          if (firstToken) {
            const bucket = byFirstToken.get(firstToken);
            if (bucket) bucket.push(candidate);
            else byFirstToken.set(firstToken, [candidate]);
          } else {
            tokenlessCandidates.push(candidate);
          }
        }
      }
      const due = slice();
      if (due) await due;
    }

    return {
      byFirstToken,
      tokenlessCandidates,
      singleTokenAliases,
      twoTokenAliases,
    };
  })();
  preparedMedicationAliasesPromise.set(aliases, pending);
  return pending;
}

function exactMedicationAliasCandidates(
  query: string,
  prepared: PreparedMedicationAliases,
): readonly MedicationAliasCandidate[] {
  const normalizedQuery = normalizeSurfaceText(query);
  const queryTokens = new Set(tokenize(normalizedQuery));
  const matches: MedicationAliasCandidate[] = [];
  for (const token of queryTokens) {
    const bucket = prepared.byFirstToken.get(token);
    if (!bucket) continue;
    for (const candidate of bucket) {
      if (findNormalizedPhraseIndex(normalizedQuery, candidate.normalizedAlias) >= 0) {
        matches.push(candidate);
      }
    }
  }
  for (const candidate of prepared.tokenlessCandidates) {
    if (findNormalizedPhraseIndex(normalizedQuery, candidate.normalizedAlias) >= 0) {
      matches.push(candidate);
    }
  }
  return matches.toSorted(
    (left, right) => right.normalizedAlias.length - left.normalizedAlias.length,
  );
}

function snippetQueryTokenCoverage(result: SearchResult, searchTerms: readonly string[]): number {
  const snippetTokens = tokenize(result.snippet).filter((token) => token.length >= 4);
  const queryTokens = new Set(
    searchTerms.flatMap((term) => tokenize(term)).filter((token) => token.length >= 4),
  );
  return [...queryTokens].filter((queryToken) =>
    snippetTokens.some(
      (snippetToken) =>
        snippetToken === queryToken ||
        snippetToken.startsWith(queryToken) ||
        queryToken.startsWith(snippetToken),
    ),
  ).length;
}

function presentationAliasSnippetBoost(
  result: SearchResult,
  candidates: readonly MedicationAliasCandidate[],
): number {
  const normalizedSnippet = normalizeSurfaceText(result.snippet);
  const fields = ['тн:', 'торговое наименование:'];
  return candidates.some((candidate) =>
    fields.some(
      (field) =>
        findNormalizedPhraseIndex(normalizedSnippet, `${field} ${candidate.normalizedAlias}.`) >= 0,
    ),
  )
    ? 0.35
    : 0;
}

function suffixFallbackCanonicalTerms(
  query: string,
  prepared: PreparedMedicationAliases,
): ReadonlySet<string> {
  const normalizedQuery = normalizeSurfaceText(query);
  const queryTokens = tokenize(normalizedQuery);
  const queryToken = queryTokens.length === 1 ? queryTokens[0] : undefined;
  if (!queryToken || queryToken.length < MIN_FUZZY_TOKEN_LENGTH) return new Set();
  if (prepared.singleTokenAliases.has(normalizedQuery)) return new Set();

  const canonicalTerms = new Set<string>();
  for (const { normalizedAlias, normalizedCanonicalTerm } of prepared.twoTokenAliases) {
    if (
      findNormalizedPhraseIndex(normalizedQuery, normalizedAlias) >= 0 ||
      !fuzzyPhraseSpan(normalizedQuery, normalizedAlias)
    ) {
      continue;
    }
    canonicalTerms.add(normalizedCanonicalTerm);
  }
  return canonicalTerms;
}

function filterSuffixFallbackGroups(
  groups: readonly SearchResultGroup[],
  query: string,
  prepared: PreparedMedicationAliases,
  protectedDocumentIds: ReadonlySet<string> = new Set(),
): readonly SearchResultGroup[] {
  const canonicalTerms = suffixFallbackCanonicalTerms(query, prepared);
  if (canonicalTerms.size === 0) return groups;

  const canonicalDocumentIds = new Set(
    groups
      .filter((group) =>
        group.results.some((result) => canonicalTerms.has(normalizeSurfaceText(result.title))),
      )
      .map((group) => group.documentId),
  );
  if (canonicalDocumentIds.size === 0) return groups;
  return groups.filter(
    (group) =>
      canonicalDocumentIds.has(group.documentId) || protectedDocumentIds.has(group.documentId),
  );
}

function groupResults(
  results: readonly SearchResult[],
  preferredSectionType: RequestedSectionType | null,
  demoteMetaSections: boolean,
  query: string,
  searchTerms: readonly string[],
  preparedMedicationAliases: PreparedMedicationAliases,
  documents: readonly Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'>[],
  analysis: QueryAnalysis,
  lookupTermGroups?: readonly LookupTermGroup[],
): readonly SearchResultGroup[] {
  const medicationAliasCandidates = exactMedicationAliasCandidates(
    query,
    preparedMedicationAliases,
  );
  const normalizedQuery = normalizeSurfaceText(query);
  const exactPresentationAliasCandidates = medicationAliasCandidates.filter(
    (candidate) => candidate.normalizedAlias === normalizedQuery,
  );
  const byDocument = new Map<string, SearchResult[]>();
  for (const result of results) {
    const group = byDocument.get(result.documentId) ?? [];
    group.push(result);
    byDocument.set(result.documentId, group);
  }
  const groups = [...byDocument.entries()]
    .map(([documentId, documentResults]) => {
      const sorted = documentResults.toSorted((left, right) => {
        const preferredDifference = preferredSectionType
          ? Number(right.sectionType === preferredSectionType) -
            Number(left.sectionType === preferredSectionType)
          : 0;
        const metaDifference = demoteMetaSections
          ? Number(isMetaSection(left)) - Number(isMetaSection(right))
          : 0;
        const presentationAliasDifference =
          presentationAliasSnippetBoost(right, exactPresentationAliasCandidates) -
          presentationAliasSnippetBoost(left, exactPresentationAliasCandidates);
        const snippetCoverageDifference =
          snippetQueryTokenCoverage(right, searchTerms) -
          snippetQueryTokenCoverage(left, searchTerms);
        const originalQueryCoverageDifference =
          snippetQueryTokenCoverage(right, [query]) - snippetQueryTokenCoverage(left, [query]);
        return (
          preferredDifference ||
          metaDifference ||
          presentationAliasDifference ||
          originalQueryCoverageDifference ||
          snippetCoverageDifference ||
          right.finalScore - left.finalScore
        );
      });
      const first = sorted[0];
      if (!first) throw new Error('Search group cannot be empty.');
      const presentation = selectedGroupPresentation(
        first,
        query,
        searchTerms,
        medicationAliasCandidates,
      );
      const conceptId = first.conceptId;
      const sharedConceptId =
        conceptId && sorted.every((result) => result.conceptId === conceptId)
          ? conceptId
          : undefined;
      return {
        ...(sharedConceptId ? { conceptId: sharedConceptId } : {}),
        documentId,
        title: presentation ? `${presentation} · ${first.title}` : first.title,
        bestScore: Math.max(...documentResults.map((result) => result.finalScore)),
        categories: [...new Set(sorted.map((result) => result.category))],
        results: sorted,
      };
    })
    .toSorted((left, right) => {
      const preferredDifference = preferredSectionType
        ? Number(right.results.some((result) => result.sectionType === preferredSectionType)) -
          Number(left.results.some((result) => result.sectionType === preferredSectionType))
        : 0;
      return preferredDifference || right.bestScore - left.bestScore;
    });
  return rankSearchGroupsByQuery(groups, query, documents, analysis, lookupTermGroups);
}

function filterSupersededSummaryResults(
  results: readonly SearchResult[],
  availableDocumentIds: Pick<ReadonlySet<string>, 'has'>,
): readonly SearchResult[] {
  return results.filter(
    (result) => !isSupersededSummaryDocument(result.documentId, availableDocumentIds),
  );
}

function exactIdentityDocumentMatchesFilters(
  document: LexicalHit['document'],
  filters: SearchFilters,
): boolean {
  if (filters.documentIds?.length && !filters.documentIds.includes(document.id)) return false;
  if (
    filters.specialties?.length &&
    !filters.specialties.some((specialty) => document.specialties.includes(specialty))
  ) {
    return false;
  }
  if (filters.ageGroups?.length) {
    const ageGroups = metadataStrings(document.metadata, 'ageGroups');
    if (!filters.ageGroups.some((ageGroup) => ageGroups.includes(ageGroup))) return false;
  }
  return true;
}

/** A dose form, a route or a strength in the query asks for that passage, not for an overview. */
function hasMedicationFormFacts(analysis: QueryAnalysis): boolean {
  const context = analysis.clinicalContext;
  return Boolean(
    context &&
      (context.doseForm.length > 0 || context.route.length > 0 || context.strength.length > 0),
  );
}

/** Groups of the top results that start with their drug's overview line (`medication-overview.ts`). */
const OVERVIEW_GROUP_LIMIT = 5;

async function withMedicationOverviews(input: {
  readonly groups: readonly SearchResultGroup[];
  readonly enabled: boolean;
  /** Documents the typed query names exactly: only a drug named by its name gets an overview. */
  readonly named: ReadonlySet<string>;
  readonly documentIndex: QueryDocumentIndex;
  readonly store: MedicalStore;
  readonly filters: SearchFilters;
  readonly terms: readonly string[];
}): Promise<readonly SearchResultGroup[]> {
  const { groups, documentIndex } = input;
  if (!input.enabled) return groups;
  return Promise.all(
    groups.map(async (group, index) => {
      const document = documentIndex.byId.get(group.documentId);
      const first = group.results[0];
      if (
        index >= OVERVIEW_GROUP_LIMIT ||
        !document ||
        !first ||
        !input.named.has(group.documentId) ||
        !isMedicationDescriptor(document) ||
        isOverviewResult(first)
      ) {
        return group;
      }
      const hit = await readOverviewHit(
        input.store,
        overviewDocumentIds(group.documentId, documentIndex),
        input.filters,
      );
      return hit
        ? withOverviewFirst(
            group,
            toSearchResult({
              hit,
              branchIds: new Set(['drug-overview']),
              branchLabels: new Set(['Кратко о препарате']),
              terms: new Set(input.terms),
              branchContributions: [{ branchId: 'drug-overview', score: 1 }],
              sectionBoost: 0,
              score: first.finalScore,
              bestLexicalScore: first.lexicalScore,
            }),
          )
        : group;
    }),
  );
}

export const EXACT_MEDICATION_ALIAS_LABEL = 'Точное торговое название';

function exactIdentityResult(
  hit: LexicalHit,
  terms: readonly string[],
  spelling: boolean,
  medicationAlias = false,
) {
  const branchId = medicationAlias
    ? 'exact-medication-alias'
    : spelling
      ? 'medication-spelling-identity'
      : 'exact-identity';
  const label = medicationAlias
    ? EXACT_MEDICATION_ALIAS_LABEL
    : spelling
      ? `${MEDICATION_SPELLING_LABEL} в названии препарата`
      : 'Точное название';
  return toSearchResult({
    hit,
    branchIds: new Set([branchId]),
    branchLabels: new Set([label]),
    terms: new Set(terms),
    branchContributions: [{ branchId, score: 1 }],
    sectionBoost: 0,
    score: 1,
    bestLexicalScore: 1,
  });
}

/** Fetch the actual first readable passage of a known document, without an FTS scan. */
async function readIdentityHit(
  store: MedicalStore,
  documentId: string,
  filters: SearchFilters,
  medicationCanonicalTerm?: string,
): Promise<LexicalHit | null> {
  const document = await store.getDocument(documentId);
  if (!document || !exactIdentityDocumentMatchesFilters(document, filters)) return null;
  if (
    medicationCanonicalTerm &&
    (!isMedicationDescriptor(document) ||
      (normalizeSurfaceText(document.title) !== medicationCanonicalTerm &&
        normalizeSurfaceText(document.shortTitle ?? '') !== medicationCanonicalTerm))
  )
    return null;
  const sections = await store.getSectionsByDocument(documentId);
  for (const section of sections) {
    if (
      filters.sectionTypes?.length &&
      (section.sectionType === null || !filters.sectionTypes.includes(section.sectionType))
    )
      continue;
    const chunk = (await store.getChunksBySection(section.id, documentId)).find(
      (candidate) => candidate.originalText.trim().length > 0,
    );
    if (chunk) return { chunk, section, document, rank: 1 };
  }
  return null;
}

async function buildExactIdentityResults(
  store: MedicalStore,
  documentIds: ReadonlySet<string>,
  filters: SearchFilters,
  terms: readonly string[],
  ftsQueries: readonly string[],
  spelling = false,
  medicationAlias = false,
): Promise<readonly SearchResult[]> {
  const eligible = [...documentIds].filter(
    (id) => !filters.documentIds?.length || filters.documentIds.includes(id),
  );
  if (eligible.length === 0) return [];
  // A lookup's own FTS expression restricted to the missing identities usually returns a passage
  // for each of them in one storage round trip (through the OPFS worker, one message).
  const found = new Map<string, SearchResult>();
  for (const ftsQuery of ftsQueries) {
    const remaining = eligible.filter((id) => !found.has(id));
    if (remaining.length === 0) break;
    const hits = await store.search({
      ftsQuery,
      terms,
      filters: { ...filters, documentIds: remaining },
      limit: Math.min(500, remaining.length * 8),
      diversifyDocuments: false,
    });
    for (const hit of hits) {
      if (!found.has(hit.document.id)) {
        found.set(hit.document.id, exactIdentityResult(hit, terms, spelling, medicationAlias));
      }
    }
  }
  const results = await Promise.all(
    eligible.map(async (documentId): Promise<SearchResult | null> => {
      const direct = found.get(documentId);
      if (direct) return direct;
      // Aliases and short titles need not occur in the indexed text: read the first passage.
      const hit = await readIdentityHit(store, documentId, filters);
      return hit ? exactIdentityResult(hit, terms, spelling, medicationAlias) : null;
    }),
  );
  return results.filter((result): result is SearchResult => result !== null);
}

function mergeExactIdentityResults(
  rankedResults: readonly SearchResult[],
  exactResults: readonly SearchResult[],
): readonly SearchResult[] {
  if (exactResults.length === 0) return rankedResults;
  const byChunk = new Map(rankedResults.map((result) => [result.chunkId, result]));
  for (const result of exactResults) {
    if (!byChunk.has(result.chunkId)) byChunk.set(result.chunkId, result);
  }
  return [...byChunk.values()];
}

function exactWords(text: string): readonly string[] {
  return normalizeSurfaceText(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** True when one retrieved source passage literally contains every word of the typed subject. */
function hitsContainExactSubject(hits: readonly LexicalHit[], subject: string): boolean {
  const wanted = exactWords(subject);
  if (wanted.length === 0) return false;
  return hits.some((hit) => {
    const words = new Set([
      ...exactWords(hit.document.title),
      ...exactWords(hit.section.title),
      ...exactWords(hit.chunk.originalText),
    ]);
    return wanted.every((word) => words.has(word));
  });
}

function requestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `search-${Date.now()}-${Math.random()}`;
}

function branchSectionBoost(
  branch: LexicalQueryBranchPlan,
  hit: LexicalHit,
  wordStart: boolean,
): number {
  const title = normalizeSurfaceText(hit.document.title);
  const titleTokens = title.split(' ');
  const titleBoost = branch.terms.some(
    (term) =>
      term.length >= 4 &&
      (wordStart
        ? hasWordPrefix(title, normalizeSurfaceText(term))
        : titleTokens.some((titleToken) => titleToken.startsWith(normalizeSurfaceText(term)))),
  )
    ? 0.3
    : 0;
  const sectionType = hit.section.sectionType;
  if (branch.kind === 'investigation' && sectionType === 'diagnostics') return titleBoost + 0.03;
  if (branch.kind === 'medication' && sectionType === 'treatment') return titleBoost + 0.03;
  if (
    branch.kind === 'clinical' &&
    (sectionType === 'clinical-picture' || sectionType === 'differential-diagnosis')
  ) {
    return titleBoost + 0.025;
  }
  return titleBoost;
}

function fuseBranchHits(
  branchHits: readonly {
    readonly branch: LexicalQueryBranchPlan;
    readonly hits: readonly LexicalHit[];
  }[],
  limit: number,
  query: string,
  exactAliasDocumentIds: ReadonlySet<string>,
  wordStart: boolean,
): readonly SearchResult[] {
  const aggregateByChunk = new Map<string, AggregatedHit>();

  for (const { branch, hits } of branchHits) {
    const strongestLexicalScore = Math.max(0.000_001, ...hits.map((hit) => hit.rank));
    for (const [index, hit] of hits.entries()) {
      const existing = aggregateByChunk.get(hit.chunk.id) ?? {
        hit,
        branchIds: new Set<string>(),
        branchLabels: new Set<string>(),
        terms: new Set<string>(),
        branchContributions: [],
        sectionBoost: 0,
        score: 0,
        bestLexicalScore: 0,
      };

      // Preserve the magnitude of the lexical evidence inside each branch. A plain RRF sum can
      // over-promote a weak chunk that happens to occur in many nearly identical branches.
      const relativeLexicalScore = Math.max(0, hit.rank) / strongestLexicalScore;
      const rankPositionSignal = 1 / (index + 1);
      const branchScore = branch.weight * (relativeLexicalScore * 0.82 + rankPositionSignal * 0.18);

      existing.branchContributions.push({ branchId: branch.id, score: branchScore });
      existing.sectionBoost = Math.max(
        existing.sectionBoost,
        branchSectionBoost(branch, hit, wordStart),
      );
      existing.bestLexicalScore = Math.max(existing.bestLexicalScore, hit.rank);
      existing.branchIds.add(branch.id);
      existing.branchLabels.add(branch.label);
      for (const term of branch.terms) existing.terms.add(term);
      aggregateByChunk.set(hit.chunk.id, existing);
    }
  }

  for (const aggregate of aggregateByChunk.values()) {
    const [strongest, ...supporting] = aggregate.branchContributions.toSorted(
      (left, right) => right.score - left.score,
    );
    const strongestScore = strongest?.score ?? 0;
    // A hit reached only through the diluted diagnosis-alias branch (a synonym shared with several
    // unrelated conditions, see search-lexical's buildLookupQueryPlan) is corroborating noise, not
    // independent confirmation: it must not stack on top of a stronger branch's own match. It still
    // sets its own (already discounted) strength when it is the strongest — or only — branch hit.
    const corroboratingScores = supporting
      .filter((contribution) => contribution.branchId !== DILUTED_DIAGNOSIS_ALIAS_BRANCH_ID)
      .map((contribution) => contribution.score);
    const corroboration = Math.min(
      strongestScore * 0.28,
      corroboratingScores.reduce((sum, score) => sum + Math.min(score, strongestScore) * 0.1, 0),
    );
    aggregate.score = strongestScore + corroboration + aggregate.sectionBoost;
  }

  const subject = searchSubjectText(query);
  return [...aggregateByChunk.values()]
    .toSorted((left, right) => right.score - left.score)
    .filter(
      (aggregate, index) =>
        index < limit ||
        exactAliasDocumentIds.has(aggregate.hit.document.id) ||
        normalizeSurfaceText(aggregate.hit.document.title) === subject,
    )
    .map((aggregate) => toSearchResult(aggregate, wordStart));
}

function vectorResult(
  hit: VectorHit,
  terms: readonly string[],
  semanticScore: number,
): SearchResult {
  const lexicalLikeHit: LexicalHit = { ...hit, rank: 0 };
  const matches = matchedTerms(lexicalLikeHit, terms);
  const snippet = buildQueryAlignedSnippet(lexicalLikeHit, matches.length > 0 ? matches : terms);
  const conceptId = conceptIdFromMetadata(hit.document.metadata);
  return {
    ...(conceptId ? { conceptId } : {}),
    chunkId: hit.chunk.id,
    documentId: hit.document.id,
    documentVersionId: hit.document.version.id,
    sectionId: hit.section.id,
    anchor: hit.chunk.anchor,
    title: hit.document.title,
    sectionPath: hit.section.sectionPath,
    snippet: snippet.text,
    highlightedRanges: snippet.ranges,
    lexicalScore: 0,
    semanticScore,
    finalScore: semanticScore,
    matchedTerms: matches,
    matchedBranches: ['Смысловое совпадение'],
    sectionType: hit.section.sectionType,
    category: resultCategory(hit.section.sectionType),
  };
}

function fuseSemanticResults(
  lexicalResults: readonly SearchResult[],
  vectorHits: readonly VectorHit[],
  terms: readonly string[],
  mode: 'semantic' | 'hybrid',
  limit: number,
  query: string,
  exactAliasDocumentIds: ReadonlySet<string>,
  fusion: SemanticFusion,
): readonly SearchResult[] {
  const maximumLexical = Math.max(0.000_001, ...lexicalResults.map((result) => result.finalScore));
  const bestCosine = Math.max(0, ...vectorHits.map((hit) => hit.score));
  const confidence = fusion.confidence
    ? Math.max(
        0,
        Math.min(
          1,
          (bestCosine - fusion.confidence.low) / (fusion.confidence.high - fusion.confidence.low),
        ),
      )
    : 1;
  const semanticStrength = (cosine: number): number =>
    confidence *
    (fusion.band === undefined
      ? Math.max(0, cosine)
      : Math.max(0, Math.min(1, (cosine - (bestCosine - fusion.band)) / fusion.band)));
  const byChunk = new Map<string, SearchResult>();

  if (mode === 'hybrid') {
    for (const result of lexicalResults) {
      byChunk.set(result.chunkId, {
        ...result,
        finalScore: (result.finalScore / maximumLexical) * fusion.lexicalWeight,
      });
    }
  }

  for (const hit of vectorHits) {
    const semanticScore = Math.max(0, hit.score);
    const strength = semanticStrength(hit.score);
    const existing = byChunk.get(hit.chunk.id);
    if (!existing) {
      const result = vectorResult(hit, terms, semanticScore);
      byChunk.set(hit.chunk.id, {
        ...result,
        finalScore: mode === 'semantic' ? semanticScore : strength * fusion.vectorOnlyWeight,
      });
      continue;
    }
    const corroboration = strength > 0 ? 0.04 : 0;
    byChunk.set(hit.chunk.id, {
      ...existing,
      semanticScore,
      finalScore: existing.finalScore + strength * fusion.corroborationWeight + corroboration,
      matchedBranches: [...existing.matchedBranches, 'Смысловое совпадение'],
    });
  }

  const subject = searchSubjectText(query);
  return [...byChunk.values()]
    .toSorted((left, right) => right.finalScore - left.finalScore)
    .filter(
      (result, index) =>
        index < limit ||
        exactAliasDocumentIds.has(result.documentId) ||
        normalizeSurfaceText(result.title) === subject,
    );
}

function semanticQueryText(analysis: QueryAnalysis): string {
  const positiveFacts = analysis.facts
    .filter((fact) => fact.polarity !== 'negative')
    .map((fact) => fact.normalizedValue)
    .filter((value, index, values) => values.indexOf(value) === index);
  if (positiveFacts.length > 0) return positiveFacts.join(' ');
  const clinicalBranch = analysis.branches.find((branch) => branch.kind === 'clinical');
  return clinicalBranch?.normalizedQuery ?? analysis.normalizedQuery;
}

function icdBridgeTuning(
  option: CreateMedicalCoreOptions['icdBridge'],
  analysisMode: SearchRequest['analysisMode'],
): IcdBridgeTuning | null {
  if (option === false) return null;
  const defaults = DEFAULT_ICD_BRIDGE_TUNING[analysisMode === 'clinical' ? 'clinical' : 'lookup'];
  return option === true || option === undefined ? defaults : { ...defaults, ...option };
}

interface IcdBridgeInput {
  readonly groups: readonly SearchResultGroup[];
  readonly documentIndex: QueryDocumentIndex;
  readonly recommendations: IcdRecommendationIndex;
  readonly tuning: IcdBridgeTuning;
  readonly store: MedicalStore;
  readonly filters: SearchFilters;
  readonly terms: readonly string[];
  readonly ftsQueries: readonly string[];
  readonly query: string;
  /** Groups an exact name, alias or spelling candidate pinned; the bridge never goes before them. */
  readonly pinnedIds: ReadonlySet<string>;
  readonly group: (results: readonly SearchResult[]) => readonly SearchResultGroup[];
}

/**
 * Item 4 (S3): the best-ranked documents that carry МКБ codes (cards, disease articles) lend their
 * codes; recommendations listing those codes join the result list. See `icd-bridge.ts`.
 */
async function bridgeIcdRecommendations(
  input: IcdBridgeInput,
): Promise<readonly SearchResultGroup[]> {
  const { groups, documentIndex, tuning } = input;
  if (tuning.requireCardFirst) {
    const first = groups[0] ? documentIndex.byId.get(groups[0].documentId) : undefined;
    if (!first || isRecommendationDocument(first) || documentIcdCodes(first).length === 0)
      return groups;
  }
  const cards: {
    group: SearchResultGroup;
    codes: readonly string[];
    strong: boolean;
  }[] = [];
  for (const group of groups) {
    const document = documentIndex.byId.get(group.documentId);
    if (!document || isRecommendationDocument(document)) continue;
    const codes = documentIcdCodes(document);
    if (codes.length === 0) continue;
    cards.push({
      group,
      codes,
      strong: titleCoverage(group.title, input.query) >= tuning.strongCoverage,
    });
    if (cards.length >= tuning.cards) break;
  }
  const best = Math.max(0, ...cards.map((card) => card.group.bestScore));
  const present = new Set(
    groups.flatMap((group) => {
      const target = documentIndex.byId.get(group.documentId)?.metadata['targetDocumentId'];
      return typeof target === 'string' ? [group.documentId, target] : [group.documentId];
    }),
  );
  const picked = new Map<string, { strong: boolean; code: string; score: number }>();
  for (const card of cards) {
    if (card.group.bestScore < best * tuning.minCardShare) continue;
    if (!card.strong && tuning.weakKeep < 0) continue;
    let added = 0;
    for (const recommendation of input.recommendations.recommendationsFor(
      card.codes,
      tuning.exactOnly,
    )) {
      if (picked.size >= tuning.total || added >= tuning.perCard) break;
      const target = documentIndex.byId.get(recommendation.documentId)?.metadata[
        'targetDocumentId'
      ];
      if (
        picked.has(recommendation.documentId) ||
        present.has(recommendation.documentId) ||
        (typeof target === 'string' && present.has(target))
      )
        continue;
      picked.set(recommendation.documentId, {
        strong: card.strong,
        code: recommendation.code,
        score: card.group.bestScore * tuning.scoreFactor,
      });
      added += 1;
    }
  }
  if (picked.size === 0) return groups;
  const results = (
    await buildExactIdentityResults(
      input.store,
      new Set(picked.keys()),
      input.filters,
      input.terms,
      input.ftsQueries,
    )
  ).map((result) => {
    const source = picked.get(result.documentId);
    return source
      ? {
          ...result,
          finalScore: source.score,
          matchedBranches: [`Рекомендация по коду МКБ ${source.code}`],
        }
      : result;
  });
  const bridged = input.group(results);
  const strong = bridged.filter((group) => picked.get(group.documentId)?.strong);
  const weak = bridged.filter((group) => !picked.get(group.documentId)?.strong);
  // Behind the pinned exact-name groups and the first `keep` recommendations that words found.
  let pinned = 0;
  while (pinned < groups.length && input.pinnedIds.has(groups[pinned]?.documentId ?? ''))
    pinned += 1;
  const insertionIndex = (keep: number) => {
    // A lookup keeps the card that named the diagnosis in first place.
    let index = Math.max(pinned, tuning.requireCardFirst ? 1 : 0);
    let seen = 0;
    for (const [position, group] of groups.entries()) {
      const document = documentIndex.byId.get(group.documentId);
      if (seen >= keep || !document || !isRecommendationDocument(document)) continue;
      seen += 1;
      index = Math.max(index, position + 1);
    }
    return index;
  };
  const weakAt = insertionIndex(tuning.weakKeep);
  const strongAt = insertionIndex(tuning.strongKeep);
  const rest = [...groups];
  // The later position first, so the earlier index stays valid.
  if (weakAt >= strongAt) {
    rest.splice(weakAt, 0, ...weak);
    rest.splice(strongAt, 0, ...strong);
  } else {
    rest.splice(strongAt, 0, ...strong);
    rest.splice(weakAt, 0, ...weak);
  }
  return rest;
}

export function createMedicalCore(options: CreateMedicalCoreOptions): MedicalCore {
  const platform = options.platform ?? 'unknown';
  const seed = options.seed === undefined ? undefined : ContentPackSeedSchema.parse(options.seed);
  let initialized = false;
  let lookupExpansion:
    | { aliases: MedicalAliasRecords; expand: ReturnType<typeof createAliasExpander> }
    | undefined;
  let lookupExpansionBuild:
    | { readonly aliases: MedicalAliasRecords; readonly done: Promise<void> }
    | undefined;
  let indexedDocuments: readonly SearchDocumentDescriptor[] | undefined;
  let documentIndexBuild:
    | {
        readonly documents: readonly SearchDocumentDescriptor[];
        readonly done: Promise<{
          documentIndex: QueryDocumentIndex;
          termIndex: TerminologySearchIndex;
        }>;
      }
    | undefined;
  let spellingPromise: Promise<MedicalAliasRecords> | undefined;
  const colloquialByVocabulary = new WeakMap<MedicalAliasRecords, MedicalAliasRecords>();
  let selectiveReady = false;
  let aliasesPromise: Promise<Result<MedicalAliasRecords, LocalMedError>> | undefined;
  let queryDocumentIndex: QueryDocumentIndex | undefined;
  let terminologyIndex: TerminologySearchIndex | undefined;
  let icdRecommendations: IcdRecommendationIndex | undefined;
  let searchDocumentsPromise: Promise<readonly SearchDocumentDescriptor[]> | undefined;
  let navigationDocumentsPromise:
    | Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>>
    | undefined;
  let lookupDocumentsPromise: typeof navigationDocumentsPromise;
  let documentSummariesPromise:
    | Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>>
    | undefined;

  const initialize = async (): Promise<Result<CoreStatus, LocalMedError>> => {
    try {
      spellingPromise = undefined;
      selectiveReady = false;
      aliasesPromise = undefined;
      lookupExpansion = undefined;
      lookupExpansionBuild = undefined;
      indexedDocuments = undefined;
      documentIndexBuild = undefined;
      documentSummariesPromise = undefined;
      navigationDocumentsPromise = undefined;
      lookupDocumentsPromise = undefined;
      searchDocumentsPromise = undefined;
      queryDocumentIndex = undefined;
      terminologyIndex = undefined;
      icdRecommendations = undefined;
      const health = await options.store.initialize(seed);
      initialized = true;
      return ok({
        state: 'ready',
        schemaVersion: health.schemaVersion,
        contentPackIds: health.contentPackIds,
        documentCount: health.documentCount,
      });
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  const ensureInitialized = async (): Promise<Result<void, LocalMedError>> => {
    if (initialized) return ok(undefined);
    const result = await initialize();
    return result.ok ? ok(undefined) : result;
  };

  const getSearchDocuments = (): Promise<readonly SearchDocumentDescriptor[]> => {
    // Query scoping needs the compact descriptors. The navigation list sorts and projects the
    // whole catalog for the UI, and can still be loading when the first query is typed.
    const loadSearchDocuments = async (): Promise<readonly SearchDocumentDescriptor[]> => {
      if (options.store.listSearchDocuments) {
        const compact = await options.store.listSearchDocuments();
        return mapSliced(compact, (document) => {
          const ageGroups = metadataStrings(document.metadata, 'ageGroups');
          // Keep the adapter's compact descriptor when there is no audience field to add.
          // A store without a compact projection can also appear in a mixed library.
          if (!('version' in document))
            return ageGroups.length ? { ...document, ageGroups } : document;
          return {
            id: document.id,
            title: document.title,
            shortTitle: document.shortTitle,
            sourceType: document.sourceType,
            metadata: document.metadata,
            ageGroups,
          };
        });
      }
      type SearchDocumentSource = {
        readonly id: string;
        readonly title: string;
        readonly shortTitle: string | null;
        readonly sourceType: string;
        readonly metadata?: Readonly<Record<string, unknown>> | null;
      };
      let documents: readonly SearchDocumentSource[];
      if (navigationDocumentsPromise) {
        const result = await navigationDocumentsPromise;
        if (!result.ok) throw result.error;
        documents = result.value;
      } else if (options.store.listNavigationDocuments) {
        documents = await options.store.listNavigationDocuments();
      } else {
        documents = await options.store.listDocuments();
      }
      return mapSliced(documents, (document) => {
        const metadata = document.metadata ?? {};
        return {
          id: document.id,
          title: document.title,
          shortTitle: document.shortTitle,
          sourceType: document.sourceType,
          metadata,
          ageGroups: metadataStrings(metadata, 'ageGroups'),
        } satisfies SearchDocumentDescriptor & { readonly ageGroups: readonly string[] };
      });
    };
    searchDocumentsPromise ??= loadSearchDocuments().catch((error: unknown) => {
      searchDocumentsPromise = undefined;
      queryDocumentIndex = undefined;
      terminologyIndex = undefined;
      throw error;
    });
    return searchDocumentsPromise;
  };

  const getAliases = async (): Promise<
    Result<Awaited<ReturnType<MedicalStore['listAliases']>>, LocalMedError>
  > => {
    aliasesPromise ??= (async () => {
      const ready = await ensureInitialized();
      if (!ready.ok) return err(ready.error);
      try {
        const storeAliases = await filterQueryAliasesSliced(await options.store.listAliases());
        const colloquialAliases = colloquialSingleDrugAliasRecords(storeAliases);
        const aliases =
          colloquialAliases.length > 0 ? [...storeAliases, ...colloquialAliases] : storeAliases;
        // Warm up the indexed medication alias lookup in background slices so the first search
        // never pays a multi-second synchronous preparation stall on phones.
        void prepareMedicationAliasesSliced(aliases);
        return ok(aliases);
      } catch (error) {
        return err(asLocalMedError(error));
      }
    })();
    const result = await aliasesPromise;
    if (!result.ok) aliasesPromise = undefined;
    return result;
  };

  // The spelling matcher needs every drug name, including names far outside the fuzzy window.
  // The general dictionary stays in SQLite. Clinical parsing still gets the complete vocabulary.
  const lookupVocabulary = async (): Promise<Result<MedicalAliasRecords, LocalMedError>> => {
    const ready = await ensureInitialized();
    if (!ready.ok) return err(ready.error);
    const source = options.store.lookupAliases;
    if (!source) return getAliases();
    spellingPromise ??= (async () => {
      const rows = await source.spellingAliases(
        COLLOQUIAL_SINGLE_DRUG_ALIASES.map((entry) => entry.alias),
      );
      const filtered = await filterQueryAliasesSliced(rows);
      const colloquial = colloquialSingleDrugAliasRecords(filtered);
      const vocabulary = [...filtered, ...colloquial];
      colloquialByVocabulary.set(vocabulary, colloquial);
      await Promise.all([
        prepareLookupSpelling(vocabulary, createTimeSlicer()),
        prepareMedicationAliasesSliced(vocabulary),
      ]);
      return vocabulary;
    })();
    try {
      const vocabulary = await spellingPromise;
      selectiveReady = true;
      return ok(vocabulary);
    } catch (error) {
      spellingPromise = undefined;
      return err(asLocalMedError(error));
    }
  };

  const analyze = async (
    query: string,
    includeSuggestions: boolean,
  ): Promise<Result<QueryAnalysis, LocalMedError>> => {
    const aliases = await getAliases();
    if (!aliases.ok) return err(aliases.error);
    return ok(analyzeClinicalQuery(query, aliases.value, includeSuggestions).analysis);
  };

  const getSection = async (sectionId: string): Promise<Result<MedicalSection, LocalMedError>> => {
    try {
      const ready = await ensureInitialized();
      if (!ready.ok) return err(ready.error);
      const section = await options.store.getSection(sectionId);
      if (!section) {
        return err(localMedError('CONTENT_NOT_FOUND', `Section not found: ${sectionId}`));
      }
      const chunks = await options.store.getChunksBySection(sectionId);
      return ok(toMedicalSection(section, chunks));
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  const buildChunkContext = async (
    chunk: ChunkRecord,
    radius: number,
    documentId?: string,
  ): Promise<ChunkContext | null> => {
    const current = documentId ? await options.store.getDocument(documentId) : null;
    const document =
      current?.version.id === chunk.documentVersionId
        ? current
        : await options.store.getDocumentByVersionId(chunk.documentVersionId);
    if (!document) return null;
    const [section, window, sectionChunks] = await Promise.all([
      options.store.getSection(chunk.sectionId, document.id),
      options.store.getChunkWindow(chunk.id, Math.max(0, Math.min(radius, 8)), document.id),
      options.store.getChunksBySection(chunk.sectionId, document.id),
    ]);
    if (!section) return null;
    return {
      document: toDocumentSummary(document),
      section: toMedicalSection(section, sectionChunks),
      focusChunkId: chunk.id,
      chunks: window.map((item) => ({
        id: item.id,
        sectionId: item.sectionId,
        documentVersionId: item.documentVersionId,
        orderIndex: item.orderIndex,
        originalText: item.originalText,
        pageStart: item.pageStart,
        pageEnd: item.pageEnd,
        anchor: item.anchor,
      })),
      previousChunkId: chunk.previousChunkId,
      nextChunkId: chunk.nextChunkId,
    };
  };

  /** The alias expander of lookup queries, rebuilt only when the alias list changes. */
  /**
   * The alias expander of `aliases`, built in slices and once: a search that arrives while the
   * idle warm-up is building it waits for that build instead of starting its own in one piece.
   */
  const ensureLookupExpansion = async (aliases: MedicalAliasRecords): Promise<void> => {
    if (lookupExpansion?.aliases === aliases) return;
    if (lookupExpansionBuild?.aliases !== aliases) {
      lookupExpansionBuild = {
        aliases,
        done: createAliasExpanderSliced(aliases, createTimeSlicer()).then((expand) => {
          // A reset or a newer alias list meanwhile: this build is no longer the wanted one.
          if (lookupExpansionBuild?.aliases === aliases) lookupExpansion = { aliases, expand };
        }),
      };
    }
    await lookupExpansionBuild.done;
  };

  /** The document and terminology indexes of `documents`, built in time slices once per list. */
  const ensureDocumentIndexes = async (
    documents: readonly SearchDocumentDescriptor[],
  ): Promise<{ documentIndex: QueryDocumentIndex; termIndex: TerminologySearchIndex }> => {
    if (indexedDocuments === documents && queryDocumentIndex && terminologyIndex) {
      return { documentIndex: queryDocumentIndex, termIndex: terminologyIndex };
    }
    if (documentIndexBuild?.documents !== documents) {
      documentIndexBuild = {
        documents,
        done: (async () => {
          const slice = createTimeSlicer();
          const documentIndex = await QueryDocumentIndex.createSliced(documents, slice);
          const termIndex = await TerminologySearchIndex.createSliced(documents, slice);
          if (documentIndexBuild?.documents === documents) {
            queryDocumentIndex = documentIndex;
            terminologyIndex = termIndex;
            icdRecommendations = undefined;
            indexedDocuments = documents;
          }
          return { documentIndex, termIndex };
        })(),
      };
    }
    return documentIndexBuild.done;
  };

  const runSearch = async (
    request: SearchRequest,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    const startedAt = performance.now();
    const parsed = { data: request };

    try {
      const lookup = parsed.data.analysisMode === 'lookup';
      const aliasesResult = await (lookup ? lookupVocabulary() : getAliases());
      if (!aliasesResult.ok) return err(aliasesResult.error);
      const selected = lookup
        ? await options.store.lookupAliases?.selectAliases(parsed.data.query)
        : undefined;
      let expansion: ReturnType<typeof expandAliases> | undefined;
      if (selected) {
        const filtered = await filterQueryAliasesSliced(selected.aliases);
        const extra = colloquialByVocabulary.get(aliasesResult.value) ?? [];
        expansion = expandAliases(parsed.data.query, [...filtered, ...extra]);
      } else if (lookup) {
        await ensureLookupExpansion(aliasesResult.value);
        // In short steps, like the expansion: built inside the plan it held the thread whole.
        await prepareLookupSpelling(aliasesResult.value, createTimeSlicer());
      }
      // Subject-based pruning of lookup results is a lexical-search rule: a hybrid result often
      // reaches a document whose title lacks the typed words, by meaning.
      const lexicalOnly = parsed.data.mode === 'lexical' || !options.embedder;
      const informalMixture =
        parsed.data.analysisMode === 'lookup'
          ? matchInformalMixtureQuery(parsed.data.query)
          : undefined;
      let plan: ReturnType<typeof buildLookupQueryPlan> =
        informalMixture !== undefined
          ? buildInformalMixturePlan(parsed.data.query, informalMixture)
          : parsed.data.analysisMode === 'lookup'
            ? buildLookupQueryPlan(
                parsed.data.query,
                aliasesResult.value,
                expansion ?? lookupExpansion?.expand(parsed.data.query),
                { boundShortTerms: lexicalOnly, knownNonDrug: selected?.knownNonDrug ?? false },
              )
            : analyzeClinicalQuery(
                parsed.data.query,
                aliasesResult.value,
                parsed.data.includeSuggestions,
              );
      const identities =
        parsed.data.analysisMode === 'lookup' &&
        !parsed.data.filters.specialties?.length &&
        !parsed.data.filters.ageGroups?.length &&
        !parsed.data.filters.sectionTypes?.length
          ? ((await options.store.lookupCoreIdentities?.(parsed.data.query)) ?? []).filter(
              (hit) =>
                !parsed.data.filters.documentIds?.length ||
                (hit.target.type === 'document' &&
                  parsed.data.filters.documentIds.includes(hit.target.documentId)),
            )
          : [];
      if (plan.branches.length === 0 && identities.length === 0) {
        return err(localMedError('INVALID_REQUEST', 'Search query has no searchable terms.'));
      }

      const documents = await getSearchDocuments();
      const { documentIndex, termIndex } = await ensureDocumentIndexes(documents);
      const terminologyMatch =
        parsed.data.analysisMode === 'lookup' ? termIndex.match(parsed.data.query) : undefined;
      const terminologySearches = terminologyMatch
        ? termIndex.searches(terminologyMatch, parsed.data.filters)
        : [];
      const perBranchLimit = Math.max(parsed.data.limit * 5, 50);
      const runBranchSearches = (
        searches: readonly {
          readonly branch: (typeof plan.branches)[number];
          readonly filters: SearchFilters;
          readonly preferredDocumentIds?: readonly string[];
        }[],
      ) =>
        Promise.all(
          searches.map(async ({ branch, filters, preferredDocumentIds }) => {
            const branchStartedAt = performance.now();
            const branchRequest = {
              ftsQuery: branch.ftsQuery,
              terms: branch.terms,
              filters,
              limit: perBranchLimit,
              diversifyDocuments: parsed.data.analysisMode === 'lookup',
              compactDocumentMetadata: true,
            };
            const preferred = preferredDocumentIds?.length
              ? await options.store.search({
                  ...branchRequest,
                  filters: { ...filters, documentIds: [...preferredDocumentIds] },
                })
              : [];
            const rawHits =
              preferred.length > 0 ? preferred : await options.store.search(branchRequest);
            const hits = informalMixture
              ? rawHits.filter((hit) =>
                  matchesInformalMixtureText(
                    informalMixture,
                    `${hit.document.title} ${hit.section.title} ${hit.chunk.originalText}`,
                  ),
                )
              : rawHits;
            return {
              branch,
              hits,
              diagnostics: {
                id: branch.id,
                label: branch.label,
                ftsQuery: branch.ftsQuery,
                candidateCount: hits.length,
                elapsedMs: performance.now() - branchStartedAt,
                weight: branch.weight,
              },
            };
          }),
        );
      const spelling = 'medicationSpelling' in plan ? plan.medicationSpelling : undefined;
      // Spelling branches for a bare name look for named alternatives. The typed search still
      // checks every source, and a confirmed rewrite gets the usual full-text search.
      const spellingDocumentIds = new Set(
        ('medicationSpellingNames' in plan ? (plan.medicationSpellingNames ?? []) : [])
          .flatMap((name) => [...documentIndex.exactIdentityIds(name)])
          .slice(0, 40),
      );
      const baseBranches = spelling ? spelling.withoutSpelling.branches : plan.branches;
      const [baseSearches, terminologyBranchSearches] = await Promise.all([
        runBranchSearches(baseBranches.map((branch) => ({ branch, filters: parsed.data.filters }))),
        runBranchSearches(terminologySearches),
      ]);
      let spellingSearches: Awaited<ReturnType<typeof runBranchSearches>> = [];
      if (spelling) {
        if (
          hitsContainExactSubject(
            [...baseSearches, ...terminologyBranchSearches].flatMap(({ hits }) => hits),
            spelling.subject,
          )
        ) {
          // The typed word exists in the searched source text, so it is not a misspelling here.
          plan = spelling.withoutSpelling;
          spellingDocumentIds.clear();
        } else {
          const baseIds = new Set(baseBranches.map((branch) => branch.id));
          const alternatives = plan.branches.filter((branch) => !baseIds.has(branch.id));
          const filters = parsed.data.filters;
          const scopedIds = [...spellingDocumentIds].filter(
            (id) => !filters.documentIds?.length || filters.documentIds.includes(id),
          );
          spellingSearches = await runBranchSearches(
            alternatives.map((branch) => ({
              branch,
              filters,
              ...(lexicalOnly && /^[\p{L}]+$/u.test(request.query)
                ? { preferredDocumentIds: scopedIds }
                : {}),
            })),
          );
        }
      }
      // A query that names an audience («менингит у ребёнка») also asks the title column for the
      // subject and the audience together («Вирусные менингиты у детей»): the body text of hundreds
      // of other mentions would otherwise leave that title out of the candidate window.
      const titleRescue = lexicalOnly ? plan.lookupTitleRescue : undefined;
      const titleSearches = titleRescue
        ? await runBranchSearches([{ branch: titleRescue.branch, filters: parsed.data.filters }])
        : [];
      const branchSearches = [
        ...baseSearches,
        ...spellingSearches,
        ...terminologyBranchSearches,
        ...titleSearches,
      ];
      const branchHits = branchSearches.map(({ branch, hits }) => ({ branch, hits }));
      const branchDiagnostics = branchSearches.map(({ diagnostics }) => diagnostics);

      const colloquialCanonical =
        parsed.data.analysisMode === 'lookup' && !informalMixture
          ? colloquialSingleCanonicalTerm(parsed.data.query)
          : undefined;
      const colloquialIdentityIds = colloquialCanonical
        ? documentIndex.exactIdentityIds(colloquialCanonical)
        : new Set<string>();
      const exactAliasDocumentIds = new Set([
        ...documentIndex.exactAliasIds(parsed.data.query),
        ...colloquialIdentityIds,
        ...(terminologyMatch?.documents.map((entry) => entry.documentId) ?? []),
        ...(terminologyMatch?.related.map((entry) => entry.documentId) ?? []),
      ]);
      const exactTitleDocumentIds = documentIndex.exactTitleIds(parsed.data.query);
      const exactNavigationAliasDocumentIds = documentIndex.exactNavigationAliasIds(
        parsed.data.query,
      );
      const exactShortTitleDocumentIds = documentIndex.exactShortTitleIds(parsed.data.query);
      // A typed МКБ-10 code names its own card before any longer code of the same category.
      const exactIcdCardDocumentIds = new Set(documentIndex.exactIcdCardIds(parsed.data.query));
      const exactSecondaryIdentityDocumentIds = new Set([
        ...exactNavigationAliasDocumentIds,
        ...exactShortTitleDocumentIds,
        ...exactIcdCardDocumentIds,
        ...colloquialIdentityIds,
      ]);
      const exactIdentityDocumentIds = new Set([
        ...exactTitleDocumentIds,
        ...exactSecondaryIdentityDocumentIds,
      ]);
      // Keep exact names and every declared meaning through the chunk cutoff for document ranking.
      const lexicalResults = fuseBranchHits(
        branchHits,
        perBranchLimit,
        parsed.data.query,
        exactAliasDocumentIds,
        lexicalOnly && parsed.data.analysisMode === 'lookup',
      );
      const requestedMode = parsed.data.mode;
      let modeUsed: SearchResponse['modeUsed'] = 'lexical';
      let vectorHits: readonly VectorHit[] = [];
      let semanticStatus: SearchResponse['diagnostics']['semantic']['status'] =
        requestedMode === 'lexical' ? 'disabled' : 'fallback';
      let semanticProfileId: string | null = null;
      let semanticElapsedMs = 0;
      let semanticFallbackReason: string | null =
        requestedMode === 'lexical' ? null : 'query-embedder-unavailable';

      if (requestedMode !== 'lexical' && options.embedder) {
        const semanticStartedAt = performance.now();
        try {
          const profiles = await options.store.listEmbeddingProfiles();
          const compatibleProfile = profiles.find((profile) =>
            profilesCompatible(profile, options.embedder?.profile ?? profile),
          );
          if (!compatibleProfile) {
            semanticFallbackReason = 'embedding-profile-mismatch';
          } else {
            semanticProfileId = compatibleProfile.id;
            const queryVector = await options.embedder.embedQuery(
              options.embedder.input === 'original-query'
                ? parsed.data.query
                : semanticQueryText(plan.analysis),
            );
            if (
              queryVector.profileId !== compatibleProfile.id ||
              queryVector.values.length !== compatibleProfile.dimensions
            ) {
              semanticFallbackReason = 'invalid-query-vector';
            } else {
              vectorHits = await options.store.searchVector({
                profileId: compatibleProfile.id,
                vector: queryVector.values,
                norm: queryVector.norm,
                filters: parsed.data.filters,
                limit: Math.max(parsed.data.limit * 5, 50),
              });
              if (vectorHits.length === 0) {
                semanticFallbackReason = 'no-vector-candidates';
              } else {
                semanticStatus = 'used';
                semanticFallbackReason = null;
                modeUsed = requestedMode === 'semantic' ? 'semantic' : 'hybrid';
              }
            }
          }
        } catch (error) {
          semanticFallbackReason =
            error instanceof Error ? `semantic-error:${error.message}` : 'semantic-error';
        } finally {
          semanticElapsedMs = performance.now() - semanticStartedAt;
        }
      }

      const rankedResults =
        modeUsed === 'lexical'
          ? lexicalResults
          : fuseSemanticResults(
              lexicalResults,
              vectorHits,
              plan.terms,
              modeUsed,
              perBranchLimit,
              parsed.data.query,
              exactAliasDocumentIds,
              options.embedder?.fusion ?? LEGACY_SEMANTIC_FUSION,
            );
      // Semantic-only retrieval and hybrid truncation may discard an identity that survived
      // lexical fusion. Reuse its source-backed lexical hits before reading missing identities.
      const retainedResults = mergeExactIdentityResults(
        rankedResults,
        lexicalResults.filter((result) => exactIdentityDocumentIds.has(result.documentId)),
      );
      const retainedDocumentIds = new Set(retainedResults.map((result) => result.documentId));
      const missingExactIdentityDocumentIds = new Set(
        [...exactIdentityDocumentIds].filter((documentId) => !retainedDocumentIds.has(documentId)),
      );
      const missingColloquialIds = new Set(
        [...missingExactIdentityDocumentIds].filter((id) => colloquialIdentityIds.has(id)),
      );
      const missingRegularIdentityIds = new Set(
        [...missingExactIdentityDocumentIds].filter((id) => !colloquialIdentityIds.has(id)),
      );
      const [regularIdentityResults, colloquialIdentityResults] = await Promise.all([
        buildExactIdentityResults(
          options.store,
          missingRegularIdentityIds,
          parsed.data.filters,
          plan.terms,
          baseBranches.slice(0, 1).map((branch) => branch.ftsQuery),
        ),
        buildExactIdentityResults(
          options.store,
          missingColloquialIds,
          parsed.data.filters,
          [...new Set([...plan.terms, ...exactWords(parsed.data.query)])],
          [],
          false,
          true,
        ),
      ]);
      const exactIdentityResults = [...regularIdentityResults, ...colloquialIdentityResults];
      const spellingResults = await buildExactIdentityResults(
        options.store,
        new Set([...spellingDocumentIds].filter((id) => !retainedDocumentIds.has(id))),
        parsed.data.filters,
        plan.terms,
        spellingSearches.map(({ branch }) => branch.ftsQuery),
        true,
      );
      const results = filterSupersededSummaryResults(
        mergeExactIdentityResults(retainedResults, [...exactIdentityResults, ...spellingResults]),
        documentIndex.byId,
      );
      const candidateIds = new Set([
        ...branchHits.flatMap((item) => item.hits.map((hit) => hit.chunk.id)),
        ...vectorHits.map((hit) => hit.chunk.id),
        ...exactIdentityResults.map((result) => result.chunkId),
        ...spellingResults.map((result) => result.chunkId),
      ]);
      const preparedMedicationAliases = await prepareMedicationAliasesSliced(aliasesResult.value);
      const groupedResults = filterSuffixFallbackGroups(
        groupResults(
          results,
          requestedSectionType(plan.analysis.normalizedQuery),
          !/ограничен/u.test(plan.analysis.normalizedQuery),
          plan.analysis.normalizedQuery,
          plan.terms,
          preparedMedicationAliases,
          [...new Set(results.map((result) => result.documentId))].flatMap((id) => {
            const document = documentIndex.byId.get(id);
            return document ? [document] : [];
          }),
          plan.analysis,
          lexicalOnly ? plan.lookupTermGroups : undefined,
        ),
        plan.analysis.normalizedQuery,
        preparedMedicationAliases,
        new Set([...exactIdentityDocumentIds, ...spellingDocumentIds]),
      );
      const subjectGroups =
        parsed.data.analysisMode === 'lookup' && lexicalOnly && !terminologyMatch
          ? dropGroupsWithoutSubject(
              groupedResults,
              plan.lookupTermGroups,
              new Set([
                ...exactIdentityDocumentIds,
                ...spellingDocumentIds,
                ...exactAliasDocumentIds,
              ]),
            )
          : groupedResults;
      const typedProductName = normalizeSurfaceText(parsed.data.query);
      const termRankedGroups = termIndex.rank(subjectGroups, terminologyMatch);
      const rankedGroups = (
        parsed.data.analysisMode === 'lookup' &&
        lexicalOnly &&
        isSymptomPhraseQuery(parsed.data.query)
          ? prioritizeSymptomLevelGroups(termRankedGroups, documentIndex.byId)
          : termRankedGroups
      ).toSorted(
        (left, right) =>
          Number(exactTitleDocumentIds.has(right.documentId)) -
            Number(exactTitleDocumentIds.has(left.documentId)) ||
          // Two documents named exactly as the query («Мигрень»: a recommendation and a general
          // article): the recommendation leads (owner 2026-11-15, roadmap item 12).
          (exactTitleDocumentIds.has(left.documentId) && exactTitleDocumentIds.has(right.documentId)
            ? Number(isRecommendationOrItsPointer(documentIndex.byId.get(right.documentId))) -
              Number(isRecommendationOrItsPointer(documentIndex.byId.get(left.documentId)))
            : 0) ||
          // A trade name typed whole («Аспирин», «Кандид Б») leads, before words that merely begin
          // with it («Аспиринорезистентность», «Кандидоз»): SRCH1.
          Number(namesTypedProduct(right, typedProductName)) -
            Number(namesTypedProduct(left, typedProductName)) ||
          Number(exactSecondaryIdentityDocumentIds.has(right.documentId)) -
            Number(exactSecondaryIdentityDocumentIds.has(left.documentId)) ||
          Number(spellingDocumentIds.has(right.documentId)) -
            Number(spellingDocumentIds.has(left.documentId)),
      );
      const bridgeTuning = icdBridgeTuning(options.icdBridge, parsed.data.analysisMode);
      let finalGroups: readonly SearchResultGroup[] = rankedGroups;
      if (bridgeTuning) {
        icdRecommendations ??= new IcdRecommendationIndex(documents);
        finalGroups = await bridgeIcdRecommendations({
          groups: rankedGroups,
          documentIndex,
          recommendations: icdRecommendations,
          tuning: bridgeTuning,
          store: options.store,
          filters: parsed.data.filters,
          terms: plan.terms,
          ftsQueries: baseBranches.slice(0, 1).map((branch) => branch.ftsQuery),
          query: parsed.data.query,
          pinnedIds: new Set([
            ...exactIdentityDocumentIds,
            ...spellingDocumentIds,
            ...exactAliasDocumentIds,
          ]),
          group: (bridgedResults) =>
            groupResults(
              bridgedResults,
              null,
              false,
              plan.analysis.normalizedQuery,
              plan.terms,
              preparedMedicationAliases,
              [...new Set(bridgedResults.map((result) => result.documentId))].flatMap((id) => {
                const document = documentIndex.byId.get(id);
                return document ? [document] : [];
              }),
              plan.analysis,
              undefined,
            ),
        });
      }
      return ok({
        requestId: requestId(),
        identities,
        normalizedQuery: plan.analysis.normalizedQuery,
        elapsedMs: performance.now() - startedAt,
        modeUsed,
        analysis: plan.analysis,
        suggestions: plan.analysis.suggestions,
        groups: await withMedicationOverviews({
          groups: collapseGroupsByTargetDocument(
            finalGroups,
            documentIndex.byId,
            plan.analysis.normalizedQuery,
          ).slice(0, parsed.data.limit),
          enabled:
            parsed.data.analysisMode === 'lookup' &&
            requestedSectionType(plan.analysis.normalizedQuery) === null &&
            !hasMedicationFormFacts(plan.analysis),
          named: new Set([...exactIdentityDocumentIds, ...exactAliasDocumentIds]),
          documentIndex,
          store: options.store,
          filters: parsed.data.filters,
          terms: plan.terms,
        }),
        diagnostics: {
          ftsQuery: branchDiagnostics.map((branch) => branch.ftsQuery).join(' || '),
          candidateCount: candidateIds.size,
          aliasMatches: plan.aliasMatches,
          terms: plan.terms,
          branches: branchDiagnostics,
          semantic: {
            status: semanticStatus,
            requestedMode,
            profileId: semanticProfileId,
            candidateCount: vectorHits.length,
            elapsedMs: semanticElapsedMs,
            fallbackReason: semanticFallbackReason,
          },
        },
      });
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  /**
   * `SearchRequest.quick` before the first-search indexes exist: the typed words as a text query,
   * grouped like any result, marked `partial`. No aliases, no exact names, no typo correction: the
   * caller repeats the search for those. The indexes are started so that the repeat finds them.
   */
  /** How long a quick answer waits for the store's alias list before going on without it. */
  const QUICK_ALIAS_WAIT_MS = 250;
  /**
   * Up to three canonical terms for exact alias spellings. Discovery uses SQLite index keys.
   * The combined core reuses its alias listing when it arrives in time.
   */
  const indexedCanonicalTerms = async (query: string): Promise<readonly string[]> => {
    const typed = query.trim();
    const wanted = normalizeSurfaceText(typed);
    const spellings = new Set([typed, typed.toLocaleLowerCase('ru-RU'), wanted]);
    for (const spelling of [...spellings]) {
      spellings.add(spelling.toLocaleUpperCase('ru-RU'));
      spellings.add(spelling.charAt(0).toLocaleUpperCase('ru-RU') + spelling.slice(1));
      spellings.add(
        spelling.replace(
          /(^|[\s-])(\p{L})/gu,
          (_match, sep: string, ch: string) => `${sep}${ch.toLocaleUpperCase('ru-RU')}`,
        ),
      );
    }
    const terms = (await options.store.lookupAliasTerms?.([...spellings])) ?? [];
    return [...new Set(terms)].filter((value) => normalizeSurfaceText(value) !== wanted);
  };
  const quickCanonicalTerms = async (query: string): Promise<readonly string[]> => {
    const wanted = query.trim().toLowerCase().replaceAll('ё', 'е');
    if (!wanted) return [];
    const colloquial = colloquialSingleCanonicalTerm(query);
    if (options.store.lookupAliasTerms) {
      const indexed = await indexedCanonicalTerms(query);
      if (colloquial || indexed.length > 0 || options.discoveryOnly) {
        return [...new Set([...(colloquial ? [colloquial] : []), ...indexed])].slice(0, 3);
      }
    } else if (colloquial) {
      return [colloquial];
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const aliases = await Promise.race([
      options.store.listAliases(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), QUICK_ALIAS_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    if (!aliases) return colloquial ? [colloquial] : [];
    const terms = new Set<string>(colloquial ? [colloquial] : []);
    for (const alias of aliases) {
      if (alias.alias.length !== wanted.length) continue;
      if (alias.alias.toLowerCase().replaceAll('ё', 'е') !== wanted) continue;
      if (alias.canonicalTerm.toLowerCase().replaceAll('ё', 'е') === wanted) continue;
      terms.add(alias.canonicalTerm);
      if (terms.size === 3) break;
    }
    return [...terms];
  };
  const term = (plan: ReturnType<typeof buildLookupQueryPlan>): string =>
    plan.analysis.originalQuery;

  const buildInformalMixturePlan = (
    query: string,
    mixture: InformalMixtureMatch,
  ): ReturnType<typeof buildLookupQueryPlan> => {
    const normalizedQuery = normalizeSurfaceText(query);
    const branchMeta = {
      id: 'informal-mixture',
      kind: 'original' as const,
      label: mixture.branchLabel,
      query,
      normalizedQuery,
      terms: mixture.terms,
      weight: 1,
    };
    return {
      analysis: {
        originalQuery: query,
        normalizedQuery,
        facts: [],
        branches: [branchMeta],
        suggestions: [],
        warnings: [],
      },
      branches: [{ ...branchMeta, ftsQuery: mixture.ftsQuery }],
      lookupTermGroups: [],
      aliasMatches: [],
      terms: mixture.terms,
      ftsQuery: mixture.ftsQuery,
    };
  };

  const runQuickSearch = async (
    request: SearchRequest,
    directDocumentIds?: readonly string[],
    medicationCanonicalTerm?: string,
    typedQuery?: string,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    const startedAt = performance.now();
    try {
      const ready = await ensureInitialized();
      if (!ready.ok) return err(ready.error);
      const informalMixture = directDocumentIds
        ? undefined
        : matchInformalMixtureQuery(request.query);
      const plan = informalMixture
        ? buildInformalMixturePlan(request.query, informalMixture)
        : buildLookupQueryPlan(request.query, NO_ALIASES, undefined, {
            boundShortTerms: true,
          });
      // Exact names need no index: the core's own name table (the definition card), and the alias
      // list when the store has it by now — a trade name typed whole («Нурофен») then finds the
      // card of its substance on this first search too.
      const unfiltered =
        !request.filters.specialties?.length &&
        !request.filters.ageGroups?.length &&
        !request.filters.sectionTypes?.length;
      const identities =
        unfiltered && !directDocumentIds && !informalMixture
          ? ((await options.store.lookupCoreIdentities?.(request.query)) ?? []).filter(
              (hit) =>
                !request.filters.documentIds?.length ||
                (hit.target.type === 'document' &&
                  request.filters.documentIds.includes(hit.target.documentId)),
            )
          : [];
      const canonicalTerms =
        directDocumentIds || informalMixture ? [] : await quickCanonicalTerms(request.query);
      const canonicalPlans = canonicalTerms.flatMap((canonicalTerm) => {
        const named = buildLookupQueryPlan(canonicalTerm, NO_ALIASES, undefined, {
          boundShortTerms: true,
        });
        return named.branches.length > 0 ? [named] : [];
      });
      if (plan.branches.length === 0 && identities.length === 0 && canonicalPlans.length === 0) {
        return err(localMedError('INVALID_REQUEST', 'Search query has no searchable terms.'));
      }
      const perBranchLimit = Math.max(request.limit * 5, 50);
      const typedTerms = exactWords(typedQuery ?? request.query);
      const namedGroups: SearchResultGroup[] = [];
      const namedDocuments = new Map<string, MedicalDocumentSummary>();
      for (const named of canonicalPlans) {
        const branch = named.branches[0];
        if (!branch) continue;
        const hits = await options.store.search({
          ftsQuery: branch.ftsQuery,
          terms: branch.terms,
          filters: request.filters,
          limit: perBranchLimit,
          diversifyDocuments: true,
          compactDocumentMetadata: true,
        });
        // Only documents named as the canonical term: the alias names them, not their mentions.
        const wanted = normalizeSurfaceText(named.analysis.normalizedQuery);
        const own = hits.filter(
          (hit) =>
            normalizeSurfaceText(hit.document.title) === wanted ||
            normalizeSurfaceText(hit.document.shortTitle ?? '') === wanted,
        );
        if (own.length === 0) continue;
        for (const hit of own) {
          namedDocuments.set(hit.document.id, toDocumentSummary(hit.document));
        }
        const canonicalTermsWithTyped = [...new Set([...named.terms, ...typedTerms])];
        const fusedNamed = fuseBranchHits(
          [{ branch, hits: own }],
          perBranchLimit,
          term(named),
          new Set(),
          true,
        ).map((result) => {
          const hit = own.find((candidate) => candidate.chunk.id === result.chunkId);
          return hit &&
            isMedicationDescriptor(hit.document) &&
            wanted !== normalizeSurfaceText(request.query)
            ? {
                ...result,
                matchedTerms: [...new Set([...result.matchedTerms, ...canonicalTermsWithTyped])],
                matchedBranches: [EXACT_MEDICATION_ALIAS_LABEL, ...result.matchedBranches],
              }
            : result;
        });
        namedGroups.push(
          ...groupResults(
            fusedNamed,
            null,
            true,
            named.analysis.normalizedQuery,
            canonicalTermsWithTyped,
            EMPTY_PREPARED_MEDICATION_ALIASES,
            own.map((hit) => toDocumentSummary(hit.document)),
            named.analysis,
            named.lookupTermGroups,
          ),
        );
      }
      const branchHits = await Promise.all(
        (directDocumentIds ? plan.branches.slice(0, 1) : plan.branches).map(async (branch) => {
          const branchStartedAt = performance.now();
          const hits = directDocumentIds
            ? (
                await Promise.all(
                  directDocumentIds.map((id) =>
                    readIdentityHit(options.store, id, request.filters, medicationCanonicalTerm),
                  ),
                )
              ).filter((hit): hit is LexicalHit => hit !== null)
            : await options.store.search({
                ftsQuery: branch.ftsQuery,
                terms: branch.terms,
                filters: request.filters,
                limit: perBranchLimit,
                diversifyDocuments: true,
                compactDocumentMetadata: true,
              });
          const filteredHits =
            !directDocumentIds && informalMixture
              ? hits.filter((hit) =>
                  matchesInformalMixtureText(
                    informalMixture,
                    `${hit.document.title} ${hit.section.title} ${hit.chunk.originalText}`,
                  ),
                )
              : hits;
          return {
            branch,
            hits: filteredHits,
            diagnostics: {
              id: branch.id,
              label: branch.label,
              ftsQuery: directDocumentIds ? '' : branch.ftsQuery,
              candidateCount: filteredHits.length,
              elapsedMs: performance.now() - branchStartedAt,
              weight: branch.weight,
            },
          };
        }),
      );
      const directTerms =
        medicationCanonicalTerm !== undefined
          ? [...new Set([...plan.terms, ...typedTerms])]
          : plan.terms;
      const results = directDocumentIds
        ? branchHits.flatMap(({ hits }) =>
            hits.map((hit) =>
              exactIdentityResult(hit, directTerms, false, medicationCanonicalTerm !== undefined),
            ),
          )
        : fuseBranchHits(branchHits, perBranchLimit, request.query, new Set(), true);
      const documents = new Map<string, MedicalDocumentSummary>(namedDocuments);
      for (const { hits } of branchHits) {
        for (const hit of hits) {
          documents.set(hit.document.id, toDocumentSummary(hit.document));
        }
      }
      const groups = groupResults(
        results,
        requestedSectionType(plan.analysis.normalizedQuery),
        !/ограничен/u.test(plan.analysis.normalizedQuery),
        plan.analysis.normalizedQuery,
        plan.terms,
        EMPTY_PREPARED_MEDICATION_ALIASES,
        [...documents.values()],
        plan.analysis,
        plan.lookupTermGroups,
      );
      const namedIds = new Set(namedGroups.map((item) => item.documentId));
      const mergedGroups = [
        ...namedGroups.filter(
          (item, index) =>
            namedGroups.findIndex((other) => other.documentId === item.documentId) === index,
        ),
        ...groups.filter((item) => !namedIds.has(item.documentId)),
      ].map((group) =>
        documents.get(group.documentId)?.metadata?.['contentMode'] === 'module-pointer'
          ? { ...group, contentKind: 'pointer' as const }
          : group,
      );
      const visibleGroups = collapseGroupsByTargetDocument(
        mergedGroups,
        documents,
        plan.analysis.normalizedQuery,
      ).slice(0, request.limit);
      return ok({
        requestId: requestId(),
        identities,
        normalizedQuery: plan.analysis.normalizedQuery,
        elapsedMs: performance.now() - startedAt,
        modeUsed: 'lexical',
        analysis: plan.analysis,
        suggestions: plan.analysis.suggestions,
        groups: visibleGroups,
        matchedDocuments: visibleGroups.flatMap(({ documentId }) => {
          const document = documents.get(documentId);
          return document
            ? [
                {
                  ...document,
                  ageGroups: metadataStrings(document.metadata ?? {}, 'ageGroups'),
                },
              ]
            : [];
        }),
        diagnostics: {
          ftsQuery: branchHits.map(({ diagnostics }) => diagnostics.ftsQuery).join(' || '),
          candidateCount: new Set(branchHits.flatMap(({ hits }) => hits.map((hit) => hit.chunk.id)))
            .size,
          aliasMatches: plan.aliasMatches,
          terms: plan.terms,
          branches: branchHits.map(({ diagnostics }) => diagnostics),
          semantic: {
            status: 'disabled',
            requestedMode: 'lexical',
            profileId: null,
            candidateCount: 0,
            elapsedMs: 0,
            fallbackReason: null,
          },
        },
        partial: true,
      });
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  /** Item 3 (S3): see `name-variant-fallback.ts`; the typed query's response stays unless replaced. */
  // One vocabulary per document index: its names plus the core's exact names of modules not installed.
  const spellingVocabularies = new WeakMap<QueryDocumentIndex, Promise<NameVocabulary>>();
  const readySpellingVocabularies = new WeakMap<QueryDocumentIndex, NameVocabulary>();
  const spellingVocabulary = (index: QueryDocumentIndex): Promise<NameVocabulary> => {
    let vocabulary = spellingVocabularies.get(index);
    if (!vocabulary) {
      vocabulary = (options.store.listCoreIdentityNames?.() ?? Promise.resolve([]))
        .then((names) => index.nameVocabularySliced(names, createTimeSlicer()))
        .then((ready) => {
          readySpellingVocabularies.set(index, ready);
          return ready;
        });
      spellingVocabularies.set(index, vocabulary);
    }
    return vocabulary;
  };

  let preparedNameIndex: Promise<PreparedNameIndex | undefined> | undefined;
  const preparedNames = (): Promise<PreparedNameIndex | undefined> => {
    preparedNameIndex ??=
      options.loadPreparedNameIndex?.().catch((cause: unknown) => {
        console.warn(
          'Prepared discovery name index is unavailable; using the local search.',
          cause,
        );
        return undefined;
      }) ?? Promise.resolve(undefined);
    return preparedNameIndex;
  };

  // A warmed or packaged dictionary can propose a named document before the unrestricted text search.
  // Restrict the early query to exact identities: no broad FTS, no inferred clinical answer.
  // The full pass still owns the correction and ranking, including competing names.
  const quickExactTradeNameSearch = async (
    request: SearchRequest,
    index: Pick<PreparedNameIndex, 'quickNameIds'>,
  ): Promise<{
    readonly response?: Result<SearchResponse, LocalMedError>;
    readonly knownAlias: boolean;
  }> => {
    if (
      !/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+){0,3}$/u.test(request.query) ||
      index.quickNameIds(request.query).size > 0 ||
      matchInformalMixtureQuery(request.query)
    ) {
      return { knownAlias: false };
    }
    const canonicalTerms = await quickCanonicalTerms(request.query);
    if (canonicalTerms.length === 0) return { knownAlias: false };
    const [primaryCanonicalTerm] = canonicalTerms;
    if (canonicalTerms.length !== 1 || !primaryCanonicalTerm) return { knownAlias: true };
    const matchedIds = [...index.quickNameIds(primaryCanonicalTerm)].filter(
      (id) => !request.filters.documentIds?.length || request.filters.documentIds.includes(id),
    );
    if (!matchedIds.length || matchedIds.length > request.limit) return { knownAlias: true };
    const early = await runQuickSearch(
      {
        ...request,
        query: primaryCanonicalTerm,
        filters: { ...request.filters, documentIds: matchedIds },
      },
      matchedIds,
      normalizeSurfaceText(primaryCanonicalTerm),
      request.query,
    );
    if (!early.ok || early.value.groups.length === 0) return { knownAlias: true };
    return {
      knownAlias: true,
      response: ok({
        ...early.value,
        analysis: { ...early.value.analysis, originalQuery: request.query },
      }),
    };
  };

  const quickSpellingSearch = async (
    request: SearchRequest,
    index: Pick<PreparedNameIndex, 'quickNameIds'>,
    vocabulary: NameVocabulary | undefined,
  ): Promise<Result<SearchResponse, LocalMedError> | undefined> => {
    if (
      !vocabulary ||
      options.spellingCorrection === false ||
      !/^[\p{L}]+(?:[ -][\p{L}]+){0,3}$/u.test(request.query) ||
      index.quickNameIds(request.query).size
    )
      return undefined;
    const proposed = await spellingCorrectionAccelerated(
      request.query,
      vocabulary,
      options.wordCorrectionAccelerator,
    );
    if (!proposed) return undefined;
    const { correction } = proposed;
    const ids = [...index.quickNameIds(correction.correctedQuery)].filter(
      (id) => !request.filters.documentIds?.length || request.filters.documentIds.includes(id),
    );
    // Do not turn ambiguous names into another unrestricted search.
    if (ids.length === 0 || ids.length > request.limit) return undefined;
    const result = await runQuickSearch(
      {
        ...request,
        query: correction.correctedQuery,
        filters: { ...request.filters, documentIds: ids },
      },
      ids,
    );
    if (!result.ok || !result.value.groups.length) return undefined;
    return ok({
      ...result.value,
      analysis: { ...result.value.analysis, originalQuery: request.query },
      queryCorrection: correction,
    });
  };

  const withNameVariantFallback = async (
    request: SearchRequest,
    primary: SearchResponse,
    index: QueryDocumentIndex,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    if (matchInformalMixtureQuery(request.query)) return ok(primary);
    if (responseNamesQuery(primary, request.query, index)) {
      if (options.spellingCorrection === false) return ok(primary);
      // Named only by a close word («Внеплания» for «пневмания», «АМОКСИЦИЛЛИН» for
      // «амоксицилин»): a correction whose own search names the corrected words exactly wins.
      if (!responseNamesQuery(primary, request.query, index, 'exact')) {
        const costed = await spellingCorrectionAccelerated(
          request.query,
          await spellingVocabulary(index),
          options.wordCorrectionAccelerator,
        );
        // A close name already answers; only a confident correction (one edit) may replace it.
        const correction = costed && !costed.stretched ? costed.correction : null;
        if (correction) {
          const corrected = await runSearch({ ...request, query: correction.correctedQuery });
          if (
            corrected.ok &&
            responseNamesQuery(corrected.value, correction.correctedQuery, index, 'exact')
          )
            return ok({
              ...corrected.value,
              elapsedMs: primary.elapsedMs + corrected.value.elapsedMs,
              queryCorrection: correction,
            });
        }
      }
      // A drug found for a misspelt name: the box shows the same correction as any other word.
      const spelled = await drugSpellingCorrectionAccelerated(
        primary,
        request.query,
        () => spellingVocabulary(index),
        options.wordCorrectionAccelerator,
      );
      if (!spelled) return ok(primary);
      const corrected = await runSearch({ ...request, query: spelled.correctedQuery });
      if (!corrected.ok || !responseNamesQuery(corrected.value, spelled.correctedQuery, index)) {
        return ok(primary);
      }
      return ok({
        ...corrected.value,
        elapsedMs: primary.elapsedMs + corrected.value.elapsedMs,
        queryCorrection: spelled,
      });
    }
    for (const candidate of nameVariantCandidates(request.query, index)) {
      const alternative = await runSearch({ ...request, query: candidate.query });
      if (!alternative.ok || !responseNamesQuery(alternative.value, candidate.query, index))
        continue;
      return ok({
        ...alternative.value,
        elapsedMs: primary.elapsedMs + alternative.value.elapsedMs,
        queryRewrite: { kind: candidate.kind, query: candidate.query },
      });
    }
    // A misspelt word (roadmap item 19): the corrected query replaces the result only when it
    // names what was corrected to, or found something where the typed query found nothing.
    if (options.spellingCorrection === false) return ok(primary);
    const costed = await spellingCorrectionAccelerated(
      request.query,
      await spellingVocabulary(index),
      options.wordCorrectionAccelerator,
    );
    if (!costed) return ok(primary);
    const { correction, stretched } = costed;
    // Two edits from a name do not replace a hit the typed words already found («мекибил» finds
    // «Мексибел»): another name nearer to the keys would only trade it for a guess.
    if (stretched && responseNamesQuery(primary, request.query, index, 'near')) return ok(primary);
    const corrected = await runSearch({ ...request, query: correction.correctedQuery });
    // An empty answer takes any correction that finds something, except a stretched one (item 24):
    // two edits from a name are trusted only when the result names the corrected words.
    if (
      !corrected.ok ||
      corrected.value.groups.length === 0 ||
      ((primary.groups.length > 0 || stretched) &&
        !responseNamesQuery(corrected.value, correction.correctedQuery, index))
    )
      return ok(primary);
    return ok({
      ...corrected.value,
      elapsedMs: primary.elapsedMs + corrected.value.elapsedMs,
      queryCorrection: correction,
    });
  };

  /**
   * A lookup that names nothing and is a description («боль в груди при вдохе», «таблетки от
   * головы») also runs the clinical hybrid search; the recommendations found by meaning go behind
   * the first lexical group. Names, codes, rewritten and corrected queries are never touched.
   */
  const withDescriptionRecommendations = async (
    request: SearchRequest,
    response: SearchResponse,
    index: QueryDocumentIndex,
  ): Promise<SearchResponse> => {
    // The model reads Russian: Latin names («Candida albicans») are names, not descriptions.
    const words = request.query.match(/[а-яё]{2,}/giu) ?? [];
    if (
      request.mode !== 'lexical' ||
      request.filters.documentIds?.length ||
      response.queryRewrite ||
      response.queryCorrection ||
      response.sourceScope ||
      matchInformalMixtureQuery(request.query) ||
      words.length < DESCRIPTION_MIN_WORDS ||
      responseNamesQuery(response, request.query, index, 'exact')
    )
      return response;
    if (!options.embedder) return response;
    // Ask the model first: without it the clinical search would only repeat lexical work.
    try {
      await options.embedder.embedQuery(request.query);
    } catch {
      return { ...response, descriptionRecommendations: { status: 'model-missing' } };
    }
    const semantic = await runSearch({
      ...request,
      mode: 'hybrid',
      analysisMode: 'clinical',
      limit: Math.max(request.limit, 10),
    });
    if (!semantic.ok || semantic.value.diagnostics.semantic.status !== 'used') return response;
    const present = new Set(response.groups.map((group) => group.documentId));
    const added = semantic.value.groups
      .filter((group) => {
        const document = index.byId.get(group.documentId);
        return (
          document !== undefined &&
          isRecommendationDocument(document) &&
          !present.has(group.documentId) &&
          group.results.some((result) => (result.semanticScore ?? 0) > 0)
        );
      })
      .slice(0, DESCRIPTION_RECOMMENDATIONS);
    if (added.length === 0) return response;
    const [first, ...rest] = response.groups;
    return {
      ...response,
      elapsedMs: response.elapsedMs + semantic.value.elapsedMs,
      groups: first ? [first, ...added, ...rest] : added,
      descriptionRecommendations: {
        status: 'added',
        documentIds: added.map((group) => group.documentId),
      },
    };
  };

  /** The text search with its fallbacks (name variants, spelling, description recommendations). */
  const searchWithFallbacks = async (
    request: SearchRequest,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    const primary = await runSearch(request);
    if (
      options.nameVariants === false ||
      !primary.ok ||
      request.analysisMode !== 'lookup' ||
      !queryDocumentIndex
    )
      return primary;
    const named = await withNameVariantFallback(request, primary.value, queryDocumentIndex);
    if (!named.ok || options.descriptionRecommendations === false) return named;
    return ok(await withDescriptionRecommendations(request, named.value, queryDocumentIndex));
  };

  /**
   * ATC5: a query that is an ATC code or prefix also lists the drugs carrying it, in front of the
   * text hits (`atc-drug-search.ts`). A query with other words, a specialty, an audience or a
   * section filter is not a code lookup and keeps its response.
   */
  const withAtcDrugs = async (
    request: SearchRequest,
    response: SearchResponse,
    directory: DrugCodeDirectory,
    index: QueryDocumentIndex,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    const filters = request.filters;
    if (
      filters.specialties?.length ||
      filters.ageGroups?.length ||
      filters.sectionTypes?.length ||
      parseAtcQuery(request.query) === null
    )
      return ok(response);
    try {
      const found = await atcDrugGroups({
        query: request.query,
        directory,
        index,
        filters,
        limit: request.limit,
        readResults: async (ids) => buildExactIdentityResults(options.store, ids, filters, [], []),
      });
      return ok(
        withAtcGroups({ response, found, query: request.query, index, limit: request.limit }),
      );
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  /**
   * SRCH1 (owner decision 2026-10-14): a query that names a drug class as a whole puts the class
   * card and the drugs of the class in front of the text hits (`drug-class-search.ts`). A query
   * with a specialty, an audience or a section filter is not a class lookup.
   */
  const withDrugClass = async (
    request: SearchRequest,
    response: SearchResponse,
    directory: DrugCodeDirectory,
    index: QueryDocumentIndex,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    const filters = request.filters;
    if (
      !directory.classOf ||
      filters.specialties?.length ||
      filters.ageGroups?.length ||
      filters.sectionTypes?.length
    )
      return ok(response);
    try {
      const found = await drugClassSearch({
        query: request.query,
        directory,
        index,
        filters,
        readResults: async (ids) => buildExactIdentityResults(options.store, ids, filters, [], []),
      });
      return ok(withDrugClassGroups({ response, found, index, limit: request.limit }));
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  /**
   * SRCH1: homeopathic mixtures go behind the ordinary drug cards that name the query
   * (`homeopathy-demotion.ts`). Only when the application's directory says which cards they are.
   */
  const withHomeopathyDemoted = async (
    request: SearchRequest,
    response: SearchResponse,
    directory: DrugCodeDirectory,
    index: QueryDocumentIndex,
  ): Promise<Result<SearchResponse, LocalMedError>> => {
    if (!directory.homeopathicIds) return ok(response);
    try {
      return ok(
        demoteHomeopathicGroups({
          response,
          homeopathic: await directory.homeopathicIds(),
          index,
          query: request.query,
        }),
      );
    } catch (error) {
      return err(asLocalMedError(error));
    }
  };

  return {
    initialize,

    async getCapabilities() {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const health = await options.store.getHealth();
        const embeddingProfiles = await options.store.listEmbeddingProfiles();
        const semanticSearch = Boolean(
          options.embedder &&
            embeddingProfiles.some((profile) =>
              profilesCompatible(profile, options.embedder?.profile ?? profile),
            ),
        );
        return ok({
          lexicalSearch: true,
          queryAnalysis: true,
          ...(options.searchExecution ? { searchExecution: options.searchExecution } : {}),
          semanticSearch,
          embeddingProfileIds: embeddingProfiles.map((profile) => profile.id),
          cloudChat: false,
          localCaseExtraction: true,
          platform,
          sqliteVersion: health.sqliteVersion,
          fts5Available: health.fts5Available,
          storageBackend: health.backend,
          persistentStorage: health.persistent,
          storageInstallation: health.installation,
          storageSizeBytes: health.sizeBytes,
        });
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async listDocuments(): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> {
      documentSummariesPromise ??= (async () => {
        try {
          const ready = await ensureInitialized();
          if (!ready.ok) return err(ready.error);
          const documents = await options.store.listDocuments();
          return ok(await mapSliced(documents, toDocumentSummary));
        } catch (error) {
          return err(asLocalMedError(error));
        }
      })();
      const pending = documentSummariesPromise;
      const result = await pending;
      // Full metadata is needed by a few screens only. Keep the pending read shared and let its
      // result go when the caller has finished using it.
      if (documentSummariesPromise === pending) documentSummariesPromise = undefined;
      await ownTask();
      return result;
    },

    async listNavigationDocuments(projection) {
      const ready = await ensureInitialized();
      if (!ready.ok) return err(ready.error);
      const lookup = projection === 'lookup' && !navigationDocumentsPromise;
      const load = async (): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> => {
        try {
          const documents = await (options.store.listNavigationDocuments
            ? options.store.listNavigationDocuments(lookup ? 'lookup' : undefined)
            : options.store.listDocuments());
          return ok(await mapSliced(documents, toDocumentSummary));
        } catch (error) {
          return err(asLocalMedError(error));
        }
      };
      const pending = (lookup ? lookupDocumentsPromise : navigationDocumentsPromise) ?? load();
      if (lookup) lookupDocumentsPromise = pending;
      else navigationDocumentsPromise = pending;
      const result = await pending;
      if (
        (result.ok && navigationDocumentsPromise === pending) ||
        (!result.ok && lookupDocumentsPromise === pending)
      )
        lookupDocumentsPromise = undefined;
      if (!result.ok && navigationDocumentsPromise === pending)
        navigationDocumentsPromise = undefined;
      await ownTask();
      return result;
    },

    async listSearchDocuments() {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        return ok(await getSearchDocuments());
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async analyzeQuery(untrustedRequest): Promise<Result<QueryAnalysis, LocalMedError>> {
      const parsed = AnalyzeQueryRequestSchema.safeParse(untrustedRequest);
      if (!parsed.success) {
        return err(
          localMedError('INVALID_REQUEST', 'Query-analysis request is invalid.', {
            issues: parsed.error.issues,
          }),
        );
      }
      return analyze(parsed.data.query, parsed.data.includeSuggestions);
    },

    async search(untrustedRequest): Promise<Result<SearchResponse, LocalMedError>> {
      const parsed = SearchRequestSchema.safeParse(untrustedRequest);
      if (!parsed.success) {
        return err(
          localMedError('INVALID_REQUEST', 'Search request is invalid.', {
            issues: parsed.error.issues,
          }),
        );
      }
      // Pasted markup («<img src=x onerror=…>») has no word of the user's in it: nothing to find.
      if (!/[\p{L}\p{N}]/u.test(parsed.data.query.replaceAll(MARKUP_TAG, ' '))) {
        return err(localMedError('INVALID_REQUEST', 'Search query has no searchable terms.'));
      }
      // A ready name dictionary answers before the broad pass, even on the discovery core
      // where the alias expansion and installed modules have deliberately not been loaded.
      const isInformalMixture = Boolean(matchInformalMixtureQuery(parsed.data.query));
      if (
        parsed.data.quick &&
        parsed.data.analysisMode === 'lookup' &&
        parsed.data.mode === 'lexical'
      ) {
        const prepared = options.discoveryOnly ? await preparedNames() : undefined;
        const quickIndex =
          (!lookupExpansion && !selectiveReady) || !queryDocumentIndex
            ? (prepared ?? queryDocumentIndex)
            : undefined;
        let skipSpelling = isInformalMixture;
        if (quickIndex) {
          const exactTrade = await quickExactTradeNameSearch(parsed.data, quickIndex);
          if (exactTrade.response) return exactTrade.response;
          if (exactTrade.knownAlias) skipSpelling = true;
        }
        if (!skipSpelling) {
          if (prepared) {
            const early = await quickSpellingSearch(parsed.data, prepared, prepared.vocabulary);
            if (early) return early;
          } else if (queryDocumentIndex) {
            const early = await quickSpellingSearch(
              parsed.data,
              queryDocumentIndex,
              readySpellingVocabularies.get(queryDocumentIndex),
            );
            if (early) return early;
          }
        }
      }
      // When the first-search indexes are not ready, answer with the typed text now (for both
      // lookup and clinical modes) so cold mobile searches stream early matches instead of waiting
      // tens of seconds for full-catalog indexing across every installed pack.
      if (
        parsed.data.quick === true &&
        ((!lookupExpansion && !selectiveReady) || !queryDocumentIndex)
      ) {
        return runQuickSearch(parsed.data);
      }
      const searched = await searchWithFallbacks(parsed.data);
      if (!searched.ok) return searched;
      const correction = searched.value.queryCorrection;
      // An accepted spelling correction is a lookup of the corrected words, including all
      // catalogue enrichment. Keep the typed query only for display, history and cache identity.
      const effectiveRequest = correction
        ? { ...parsed.data, query: correction.correctedQuery }
        : parsed.data;
      const response = correction
        ? {
            ...searched.value,
            analysis: { ...searched.value.analysis, originalQuery: parsed.data.query },
          }
        : searched.value;
      if (!options.drugCodes || parsed.data.analysisMode !== 'lookup' || !queryDocumentIndex)
        return ok(response);
      const withDrugs = await withAtcDrugs(
        effectiveRequest,
        response,
        options.drugCodes,
        queryDocumentIndex,
      );
      if (!withDrugs.ok) return withDrugs;
      const withClass = await withDrugClass(
        effectiveRequest,
        withDrugs.value,
        options.drugCodes,
        queryDocumentIndex,
      );
      if (!withClass.ok) return withClass;
      return withHomeopathyDemoted(
        effectiveRequest,
        withClass.value,
        options.drugCodes,
        queryDocumentIndex,
      );
    },

    async warmUp(): Promise<void> {
      // One piece per task: a tap or a keystroke waits for one piece at most, not for all of them.
      const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
      if (options.discoveryOnly) {
        if (await preparedNames()) return;
        // Only the mounted discovery catalog: no companion packs, alias expansion or models.
        // A quick query can use the names as soon as they are ready.
        const documents = await getSearchDocuments();
        const { documentIndex } = await ensureDocumentIndexes(documents);
        await spellingVocabulary(documentIndex);
        return;
      }
      const aliases = await lookupVocabulary();
      if (!aliases.ok) return;
      if (!options.store.lookupAliases) await ensureLookupExpansion(aliases.value);
      await pause();
      await prepareLookupSpelling(aliases.value, createTimeSlicer());
      await pause();
      const documents = await getSearchDocuments();
      const { documentIndex } = await ensureDocumentIndexes(documents);
      await pause();
      await documentIndex.warmUpSliced(createTimeSlicer());
      await pause();
      await spellingVocabulary(documentIndex);
      // The drug directory the lookup asks after its text search (homeopathic cards, class words,
      // codes): the application loads megabytes for it on the first call, which was the first
      // search — time the search's own timer never saw.
      const drugCodes = options.drugCodes;
      if (drugCodes) {
        await pause();
        await drugCodes.homeopathicIds?.();
        await pause();
        await drugCodes.entries();
        await pause();
        // Any word: the answer is unused, the class vocabulary is what gets loaded.
        await drugCodes.classOf?.('класс');
      }
    },

    async reference(request) {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const parsed = DefinitionReferenceRequestSchema.safeParse(request);
        if (!parsed.success)
          return err(localMedError('INVALID_REQUEST', 'Invalid reference request.'));
        const reply = await options.store.reference?.(parsed.data);
        if (parsed.data.op === 'search' && reply?.op === 'search') {
          const typed = parsed.data.query.trim();
          const terms =
            (await options.store.lookupAliasTerms?.([
              typed,
              typed.toUpperCase(),
              typed.toLowerCase(),
            ])) ?? (await quickCanonicalTerms(typed));
          const aliasTerms = [...new Set(terms)].filter(
            (term) => normalizeSurfaceText(term) !== normalizeSurfaceText(typed),
          );
          if (aliasTerms.length) return ok({ ...reply, aliasTerms });
        }
        return ok(reply ?? { op: 'unavailable' as const });
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async getDocumentSummary(documentId, projection) {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const document = await (projection
          ? options.store.getDocument(documentId, projection)
          : options.store.getDocument(documentId));
        return document
          ? ok(toDocumentSummary(document))
          : err(localMedError('CONTENT_NOT_FOUND', `Document not found: ${documentId}`));
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async getDocument(documentId): Promise<Result<MedicalDocument, LocalMedError>> {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const document = await options.store.getDocument(documentId);
        if (!document) {
          return err(localMedError('CONTENT_NOT_FOUND', `Document not found: ${documentId}`));
        }
        const [sectionRecords, chunkRecords] = await Promise.all([
          options.store.getSectionsByDocument(documentId),
          options.store.getChunksByDocument(documentId),
        ]);
        const chunksBySection = groupChunksBySection(chunkRecords);
        const sections = sectionRecords.map((section) =>
          toMedicalSection(section, chunksBySection.get(section.id) ?? []),
        );
        return ok(toMedicalDocument(document, sections));
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    getSection,

    async getContext(chunkId, radius = 1): Promise<Result<ChunkContext, LocalMedError>> {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const chunk = await options.store.getChunk(chunkId);
        const context = chunk ? await buildChunkContext(chunk, radius) : null;
        if (!context) {
          return err(localMedError('CONTENT_NOT_FOUND', `Chunk not found: ${chunkId}`));
        }
        return ok(context);
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async getSearchResultContext(
      result: SearchResultContextHint,
      radius = 1,
    ): Promise<Result<ChunkContext, LocalMedError>> {
      try {
        const ready = await ensureInitialized();
        if (!ready.ok) return err(ready.error);
        const context = await resolveSearchResultContext(
          options.store,
          result,
          radius,
          buildChunkContext,
        );
        if (!context) {
          return err(
            localMedError(
              'CONTENT_NOT_FOUND',
              searchResultContextFallbackMessage(result, {
                code: 'CONTENT_NOT_FOUND',
                message: `Chunk not found: ${result.chunkId}`,
              }),
            ),
          );
        }
        return ok(context);
      } catch (error) {
        return err(asLocalMedError(error));
      }
    },

    async ask() {
      return err(
        localMedError(
          'FEATURE_DISABLED',
          'Generative answers are intentionally disabled in LocalMed 0.3.0-alpha.1.',
        ),
      );
    },

    async installContentPack() {
      return err(
        localMedError(
          'FEATURE_DISABLED',
          'Dynamic content-pack installation is planned after the 0.3.0 retrieval milestone.',
        ),
      );
    },

    async close(): Promise<void> {
      await options.store.close();
      initialized = false;
      spellingPromise = undefined;
      selectiveReady = false;
      aliasesPromise = undefined;
      lookupExpansion = undefined;
      lookupExpansionBuild = undefined;
      indexedDocuments = undefined;
      documentIndexBuild = undefined;
      documentSummariesPromise = undefined;
      navigationDocumentsPromise = undefined;
      lookupDocumentsPromise = undefined;
      searchDocumentsPromise = undefined;
      queryDocumentIndex = undefined;
      terminologyIndex = undefined;
      icdRecommendations = undefined;
    },
  };
}
