import type { MedicalDocumentSummary, QueryAnalysis, SearchResultGroup } from '@localmed/contracts';
import {
  findNormalizedPhraseIndex,
  GENERIC_QUERY_TERMS,
  isFormOrStrengthToken,
  isLookupSubjectToken,
  isTitleQueryTerm,
  type LookupTermGroup,
  lightStemRussian,
  lookupGroupCovered,
  normalizeSurfaceText,
  PATIENT_CONTEXT_STEMS,
  searchSubjectText,
  tokenize,
} from '@localmed/search-lexical';

const CURRENT_EDITION_QUERY =
  /(?:действующ|актуальн|текущ|сейчас|на\s+сегодня|вместо|замен(?:ил|яет|ен|ён|ить))/u;
const HISTORICAL_EDITION_QUERY =
  /(?:утратил[ао]?\s+сил|историческ|стар(?:ый|ая|ое)|отмен[её]н|недействующ)/u;
const HISTORICAL_DOCUMENT_TEXT = /(?:утратил[ао]?\s+сил|историческ|отмен[её]н|недействующ)/u;
const INSTRUCTION_QUERY =
  /(?:инструкц|показани|противопоказани|побочн|способ[а-я]*\s+применени|дозировк|как\s+(?:принимать|применять|вводить))/u;
const REGISTRY_QUERY =
  /(?:грлс|регистрационн[а-я]*\s+(?:номер|карточк|запис)|регистрац[а-я]*\s+препарат)/u;

type SearchDocumentDescriptor = Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'> & {
  readonly title?: string | undefined;
};

export function matchesNavigationAlias(
  query: string,
  document: Pick<MedicalDocumentSummary, 'metadata'> | undefined,
): boolean {
  const subject = searchSubjectText(query);
  const aliases = document?.metadata?.['navigationAliases'];
  return (
    Array.isArray(aliases) &&
    aliases.some((alias) => typeof alias === 'string' && normalizeSurfaceText(alias) === subject)
  );
}

function compactReference(value: string): string {
  return normalizeSurfaceText(value).replace(/[^0-9a-zа-я]+/gu, '');
}

function legalReferences(value: string): ReadonlySet<string> {
  const normalized = normalizeSurfaceText(value);
  const references = new Set<string>();
  for (const match of normalized.matchAll(
    /(?:^|[^0-9a-zа-я])(\d{2,4}\s*[-–—]?\s*(?:фз|н))(?=$|[^0-9a-zа-я])/gu,
  )) {
    const reference = match[1];
    if (reference) references.add(compactReference(reference));
  }
  return references;
}

function textCoverage(query: string, text: string): number {
  const queryTerms = new Set(
    tokenize(query).filter((term) => term.length >= 4 && !GENERIC_QUERY_TERMS.has(term)),
  );
  const textTerms = tokenize(text);
  const matchedTextTerms = new Set<string>();
  for (const queryTerm of queryTerms) {
    const textTerm = textTerms.find(
      (candidate) => candidate.startsWith(queryTerm) || queryTerm.startsWith(candidate),
    );
    if (textTerm) matchedTextTerms.add(textTerm);
  }
  return Math.min(0.5, matchedTextTerms.size * 0.12);
}

function subjectPhraseBoost(query: string, text: string): number {
  const normalizedQuery = normalizeSurfaceText(query);
  const normalizedText = normalizeSurfaceText(text);
  const pairs: readonly [RegExp, RegExp, number][] = [
    [/групп[а-я]*\s+здоров/u, /групп[а-я]*\s+здоров/u, 0.55],
    [/инвалид/u, /инвалид/u, 0.55],
    [
      /(?:профосмотр|профилактическ[а-я]*\s+(?:медицинск[а-я]*\s+)?осмотр)/u,
      /(?:профосмотр|профилактическ[а-я]*\s+(?:медицинск[а-я]*\s+)?осмотр)/u,
      0.65,
    ],
    [/санатор/u, /санатор/u, 0.4],
    [/туберкул[а-я]*.*групп|групп[а-я]*.*туберкул/u, /туберкул/u, 0.4],
    [/перв[а-я]*\s+помощ/u, /перв[а-я]*\s+помощ/u, 0.4],
    [/педиатр/u, /педиатр/u, 0.35],
  ];
  return pairs.reduce(
    (boost, [queryPattern, textPattern, value]) =>
      queryPattern.test(normalizedQuery) && textPattern.test(normalizedText)
        ? Math.max(boost, value)
        : boost,
    0,
  );
}

function editionStatusBoost(query: string, text: string): number {
  const normalizedQuery = normalizeSurfaceText(query);
  const normalizedText = normalizeSurfaceText(text);
  const historicalDocument = HISTORICAL_DOCUMENT_TEXT.test(normalizedText);
  if (CURRENT_EDITION_QUERY.test(normalizedQuery) && historicalDocument) return -2;
  if (HISTORICAL_EDITION_QUERY.test(normalizedQuery) && historicalDocument) return 0.8;
  // Full act texts make a superseded order as relevant as its replacement for the same clinical question: a
  // query that names neither the old order's number nor the history keeps the current act first.
  if (historicalDocument && !queryNamesDocumentNumber(normalizedQuery, normalizedText)) return -0.6;
  return 0;
}

const LEGAL_NUMBER = /(?<![\p{L}\d])\d{1,4}(?:н|-?фз)(?![\p{L}\d])/gu;

function queryNamesDocumentNumber(normalizedQuery: string, normalizedTitle: string): boolean {
  const titleNumbers = new Set(normalizedTitle.match(LEGAL_NUMBER) ?? []);
  return (normalizedQuery.match(LEGAL_NUMBER) ?? []).some((number) => titleNumbers.has(number));
}

function stemToken(token: string): string {
  return lightStemRussian(token);
}

function tokensMatch(queryToken: string, titleToken: string): boolean {
  if (
    titleToken === queryToken ||
    (Math.min(titleToken.length, queryToken.length) >= 5 &&
      (titleToken.startsWith(queryToken) || queryToken.startsWith(titleToken)))
  ) {
    return true;
  }
  const queryStem = stemToken(queryToken);
  const titleStem = stemToken(titleToken);
  return (
    titleStem === queryStem ||
    (Math.min(titleStem.length, queryStem.length) >= 5 &&
      (titleStem.startsWith(queryStem) || queryStem.startsWith(titleStem)))
  );
}

function isCombinationTitle(title: string, leftoverTerms: readonly string[]): boolean {
  if (/[+/]|(\sи\s)|(\sс\s)/u.test(title)) return true;
  return leftoverTerms.some((term) => !isFormOrStrengthToken(term));
}

/**
 * A document whose title is (or is headed by) the searched name must outrank a document that merely
 * mentions that name in passing or lists it as one ingredient of a combination. Phrase boosts below
 * are tuned for legal/clinical wording and are not strong enough to guarantee this on their own.
 */
function exactTitleMatchBoost(query: string, title: string): number {
  const normalizedQuery = normalizeSurfaceText(query).trim();
  if (!normalizedQuery) return 0;
  const normalizedTitle = normalizeSurfaceText(title).trim();
  if (normalizedTitle === normalizedQuery) return 6;

  const queryTerms = tokenize(normalizedQuery).filter(
    (term) => !isFormOrStrengthToken(term) && isTitleQueryTerm(term),
  );
  if (queryTerms.length === 0) return 0;
  const titleTerms = tokenize(normalizedTitle);
  if (titleTerms.length === 0) return 0;

  const matchedTitleIndexes = queryTerms.map((queryTerm) =>
    titleTerms.findIndex((titleTerm) => tokensMatch(queryTerm, titleTerm)),
  );
  if (matchedTitleIndexes.some((index) => index < 0)) return 0;

  const leftoverTerms = titleTerms.filter(
    (titleTerm, index) =>
      !matchedTitleIndexes.includes(index) &&
      !queryTerms.some((queryTerm) => tokensMatch(queryTerm, titleTerm)),
  );
  const combination = isCombinationTitle(normalizedTitle, leftoverTerms);
  const headedByQuery = matchedTitleIndexes[0] === 0;
  if (combination) return headedByQuery ? 1.2 : 0.8;
  if (normalizedTitle.startsWith(normalizedQuery)) return 5;
  if (headedByQuery && leftoverTerms.every((term) => isFormOrStrengthToken(term))) return 5;
  return headedByQuery ? 4.5 : 3.5;
}

const CHILD_POPULATION_STEMS = new Set(
  ['ребенок', 'ребенк', 'дети', 'детей', 'детям', 'детьми', 'детях', 'детский'].map(stemToken),
);
const ADULT_POPULATION_STEMS = new Set(
  ['взрослый', 'взрослых', 'взрослым', 'взрослыми', 'взрослые'].map(stemToken),
);

function explicitAgePopulation(text: string): 'child' | 'adult' | undefined {
  const stems = tokenize(text).map(stemToken);
  const child = stems.some((stem) => CHILD_POPULATION_STEMS.has(stem));
  const adult = stems.some((stem) => ADULT_POPULATION_STEMS.has(stem));
  return child === adult ? undefined : child ? 'child' : 'adult';
}

function coveredGroupCount(
  group: SearchResultGroup,
  subjectGroups: readonly LookupTermGroup[],
): number {
  const matched = new Set(group.results.flatMap((result) => result.matchedTerms));
  return subjectGroups.filter((word) => lookupGroupCovered(word, matched)).length;
}

/**
 * Lookup only. A hit that shares no subject word with the query (only «таблетки», «ребёнка», a word
 * of an unrelated name) is not a result for it. Never removes the documents in `protectedIds`
 * (exact identities), and keeps everything when the query has no subject word at all.
 */
export function dropGroupsWithoutSubject(
  groups: readonly SearchResultGroup[],
  termGroups: readonly LookupTermGroup[] | undefined,
  protectedIds: ReadonlySet<string>,
): readonly SearchResultGroup[] {
  const subjectGroups = (termGroups ?? []).filter((word) => isLookupSubjectToken(word.token));
  if (subjectGroups.length === 0) return groups;
  return groups.filter(
    (group) => protectedIds.has(group.documentId) || coveredGroupCount(group, subjectGroups) > 0,
  );
}

function hasImmediateFailureContext(query: string, term: string): boolean {
  const normalizedQuery = normalizeSurfaceText(query);
  const normalizedTerm = normalizeSurfaceText(term);
  if (!normalizedTerm) return false;

  let searchFrom = 0;
  while (searchFrom < normalizedQuery.length) {
    const termIndex = normalizedQuery.indexOf(normalizedTerm, searchFrom);
    if (termIndex < 0) return false;

    const before = normalizedQuery.slice(Math.max(0, termIndex - 72), termIndex);
    const after = normalizedQuery.slice(
      termIndex + normalizedTerm.length,
      termIndex + normalizedTerm.length + 72,
    );
    const directAfter =
      /^\s*(?:не\s+(?:помог\p{L}*|сработ\p{L}*|подейств\p{L}*|перенос\p{L}*)|неэффектив\p{L}*)/u.test(
        after,
      );
    const directBefore =
      /(?:нет|без|отсутств\p{L}*)\s+(?:клиническ\p{L}*\s+)?(?:эффект\p{L}*|улучшен\p{L}*|ответ\p{L}*)\s+(?:от|на|после)\s*$/u.test(
        before,
      ) ||
      /(?:эффект\p{L}*|улучшен\p{L}*|ответ\p{L}*)\s+(?:нет|отсутств\p{L}*)\s+(?:от|на|после)\s*$/u.test(
        before,
      );

    if (directAfter || directBefore) return true;
    searchFrom = termIndex + normalizedTerm.length;
  }
  return false;
}

function hasDelayedMedicationFailureContext(query: string, medication: string): boolean {
  if (hasImmediateFailureContext(query, medication)) return true;
  const normalizedQuery = normalizeSurfaceText(query);
  const normalizedMedication = normalizeSurfaceText(medication);
  if (!normalizedMedication) return false;

  let searchFrom = 0;
  while (searchFrom < normalizedQuery.length) {
    const termIndex = normalizedQuery.indexOf(normalizedMedication, searchFrom);
    if (termIndex < 0) return false;
    const after = normalizedQuery.slice(
      termIndex + normalizedMedication.length,
      termIndex + normalizedMedication.length + 112,
    );
    if (
      /(?:эффект\p{L}*|улучшен\p{L}*|ответ\p{L}*)\s+(?:нет|отсутств\p{L}*|не\s+наблюда\p{L}*)/u.test(
        after,
      ) ||
      /(?:ухудш\p{L}*|без\s+улучшен\p{L}*|неэффектив\p{L}*)/u.test(after)
    ) {
      return true;
    }
    searchFrom = termIndex + normalizedMedication.length;
  }
  return false;
}

function failedTreatmentStems(query: string, analysis?: QueryAnalysis): ReadonlySet<string> {
  const failed = new Set<string>();
  for (const fact of analysis?.clinicalContext?.currentMedicines ?? []) {
    if (
      !hasDelayedMedicationFailureContext(query, fact.value) &&
      !hasDelayedMedicationFailureContext(query, fact.normalizedValue)
    ) {
      continue;
    }
    for (const term of tokenize(`${fact.value} ${fact.normalizedValue}`)) {
      failed.add(stemToken(term));
    }
  }
  return failed;
}

function titleTermBoost(
  query: string,
  title: string,
  candidateTerms: readonly ReadonlySet<string>[],
  failedTreatmentTerms: ReadonlySet<string>,
): number {
  const queryTerms = [...new Set(tokenize(query).filter(isTitleQueryTerm))];
  const titleTerms = tokenize(title);
  return queryTerms.reduce((boost, queryTerm) => {
    if (
      failedTreatmentTerms.has(stemToken(queryTerm)) ||
      hasImmediateFailureContext(query, queryTerm)
    ) {
      return boost;
    }
    const titleIndex = titleTerms.findIndex(
      (titleTerm) => !isFormOrStrengthToken(titleTerm) && tokensMatch(queryTerm, titleTerm),
    );
    if (titleIndex < 0) return boost;
    const documentFrequency = candidateTerms.filter((terms) =>
      [...terms].some((term) => !isFormOrStrengthToken(term) && tokensMatch(queryTerm, term)),
    ).length;
    const inverseFrequency = Math.log((candidateTerms.length + 1) / (documentFrequency + 1));
    const specificity = Math.min(1, queryTerm.length * 0.08);
    const headedTitleBoost = titleIndex === 0 ? 0.45 : 0;
    return boost + 1.8 + specificity + headedTitleBoost + inverseFrequency * 0.2;
  }, 0);
}

export function queryGroupRelevanceBoost(query: string, text: string): number {
  const queryReferences = legalReferences(query);
  const textReferences = legalReferences(text);
  const referenceBoost = [...queryReferences].some((reference) => textReferences.has(reference))
    ? 1
    : 0;
  return (
    referenceBoost +
    textCoverage(query, text) +
    subjectPhraseBoost(query, text) +
    editionStatusBoost(query, text)
  );
}

function matchesExactDocumentTitle(query: string, group: SearchResultGroup): boolean {
  const subject = normalizeSurfaceText(searchSubjectText(query)).trim();
  if (!subject) return false;
  return (
    normalizeSurfaceText(group.title).trim() === subject ||
    group.results.some((result) => normalizeSurfaceText(result.title).trim() === subject)
  );
}

function groupRankingText(group: SearchResultGroup): string {
  return [
    group.title,
    ...group.results.flatMap((result) => [
      result.sectionPath.join(' '),
      result.matchedTerms.join(' '),
    ]),
  ].join(' ');
}

function isClinicalRecommendationDocument(document: SearchDocumentDescriptor | undefined): boolean {
  return (
    document?.sourceType === 'clinical_recommendation' ||
    document?.sourceType === 'clinical_recommendation_summary'
  );
}

/**
 * A clinical recommendation, or the core's pointer to one that is not installed yet. Used where
 * the recommendation leads other sources of the same name (owner decision 2026-11-15, roadmap
 * item 12: «КР first»).
 */
export function isRecommendationOrItsPointer(
  document: SearchDocumentDescriptor | undefined,
): boolean {
  if (isClinicalRecommendationDocument(document)) return true;
  return (
    document?.sourceType === 'core_catalog_pointer' &&
    document.metadata?.['catalogFamily'] === 'clinical'
  );
}

/**
 * Coverage fractions are ordering keys that run before the relevance score. Compare coarse tiers
 * (none / under half / at least half / all) so that 0.67 versus 0.6 falls through to the score
 * instead of overriding it.
 */
export function coverageTier(coverage: number): number {
  if (coverage <= 0) return 0;
  if (coverage >= 1) return 3;
  return coverage >= 0.5 ? 2 : 1;
}

function failedTreatmentContextCoverage(
  failedTreatmentTerms: ReadonlySet<string>,
  group: SearchResultGroup,
  document: SearchDocumentDescriptor | undefined,
): number {
  if (failedTreatmentTerms.size === 0 || !isClinicalRecommendationDocument(document)) return 0;
  const words = tokenize(
    [group.title, ...group.results.map((result) => result.snippet)].join(' '),
  ).map(stemToken);
  if (words.length === 0) return 0;
  const matched = [...failedTreatmentTerms].filter((term) =>
    words.some((word) => tokensMatch(term, word)),
  ).length;
  return matched / failedTreatmentTerms.size;
}

function medicationDocumentBoost(
  query: string,
  document: SearchDocumentDescriptor | undefined,
  title: string,
): number {
  if (!document) return 0;
  const normalizedQuery = normalizeSurfaceText(query);
  // Source preference applies to a named medicine, not incidental symptom/body matches.
  const titleTerms = new Set(tokenize(title).map(stemToken));
  if (
    !tokenize(normalizedQuery).some(
      (term) =>
        isTitleQueryTerm(term) && !isFormOrStrengthToken(term) && titleTerms.has(stemToken(term)),
    )
  )
    return 0;
  if (document.sourceType === 'official_drug_instruction') {
    return INSTRUCTION_QUERY.test(normalizedQuery) ? 8 : 0;
  }
  if (document.sourceType === 'official_registry_summary') {
    return REGISTRY_QUERY.test(normalizedQuery) ? 8 : 0;
  }
  const metadata = document.metadata;
  if (
    document.sourceType === 'core_catalog_pointer' &&
    metadata?.['catalogFamily'] === 'medication' &&
    !INSTRUCTION_QUERY.test(normalizedQuery) &&
    !REGISTRY_QUERY.test(normalizedQuery)
  ) {
    return 8;
  }
  return 0;
}

// The four module families `catalog_module_builder.py` generates lightweight core pointers for
// (`_core_pointer_id(..., family)`). Only these declare `targetDocumentId` as "the full record this
// pointer stands in for" — the same metadata key is reused by the unrelated terminology
// discovery/detail mechanism (a *different* pointer-to-document relation, edition-gated elsewhere),
// so this data list keeps the two from being conflated instead of trusting the key name alone.
const CATALOG_POINTER_TARGET_FAMILIES: ReadonlySet<string> = new Set([
  'reference',
  'clinical',
  'medication',
  'legal',
]);

function resolvedGroupIdentity(
  documentId: string,
  documentsById: ReadonlyMap<string, SearchDocumentDescriptor>,
): string {
  const document = documentsById.get(documentId);
  if (document?.sourceType !== 'core_catalog_pointer') return documentId;
  const family = document.metadata?.['catalogFamily'];
  if (typeof family !== 'string' || !CATALOG_POINTER_TARGET_FAMILIES.has(family)) return documentId;
  const target = document.metadata?.['targetDocumentId'];
  return typeof target === 'string' && target.trim() ? target : documentId;
}

const MEDICATION_DEDUP_SOURCE_TYPES = new Set([
  'allmed_reference',
  'official_drug_instruction',
  'official_registry_summary',
]);

function isMedicationDeduplicableDocument(document: SearchDocumentDescriptor | undefined): boolean {
  if (!document) return false;
  if (MEDICATION_DEDUP_SOURCE_TYPES.has(document.sourceType)) return true;
  return (
    document.sourceType === 'core_catalog_pointer' &&
    document.metadata?.['catalogFamily'] === 'medication'
  );
}

const INSTRUCTION_TITLE_SUFFIX_RE =
  /:\s*(?:инструкция(?:\s+по\s+медицинскому\s+применению)?|листок-вкладыш|общая характеристика лекарственного препарата(?:\s*\(охлп\))?|лист изменений к инструкции|регистрационная карточка грлс)\s*$/iu;

/**
 * Normalizes a drug trade/card title for duplicate detection: strips instruction kind suffixes
 * («Изониазид: инструкция по медицинскому применению» → «изониазид»), trademark marks (`®`, `™`),
 * trailing parenthetical form/country qualifiers («Акинетон (таблетки)» → «акинетон»), and extra
 * punctuation/whitespace so all forms/registrations of one drug map to one canonical name.
 */
function canonicalMedicationGroupTitle(title: string): string {
  const withoutSuffix = title
    .replace(INSTRUCTION_TITLE_SUFFIX_RE, '')
    .replace(/[®™©]/gu, '')
    .replace(/\s*\([^)]*\)\s*$/u, '')
    .trim();
  return normalizeSurfaceText(withoutSuffix).trim();
}

/**
 * Normalizes a medication's active substance set (`inn` / `standardizedInn`, or the title of an
 * `esklp.mnn.` substance card). Multi-ingredient combinations keep all sorted components joined
 * with `+` («изониазид+рифампицин») so single-ingredient «изониазид» never collapses with combos.
 */
function canonicalMedicationInnKey(
  group: SearchResultGroup,
  document: SearchDocumentDescriptor | undefined,
): string | undefined {
  if (!document || !isMedicationDeduplicableDocument(document)) return undefined;
  const raw =
    (typeof document.metadata?.['standardizedInn'] === 'string'
      ? document.metadata['standardizedInn']
      : undefined) ??
    (typeof document.metadata?.['inn'] === 'string' ? document.metadata['inn'] : undefined) ??
    (document.id.startsWith('esklp.mnn.') ||
    document.metadata?.['contentMode'] === 'esklp-mnn' ||
    document.sourceType === 'official_registry_summary' ||
    (document.sourceType === 'core_catalog_pointer' &&
      typeof document.metadata?.['targetDocumentId'] === 'string' &&
      document.metadata['targetDocumentId'].startsWith('esklp.mnn.'))
      ? group.title
      : undefined);
  if (!raw?.trim()) return undefined;
  const parts = raw
    .split(/\s*\+\s*/u)
    .map((part) => canonicalMedicationGroupTitle(part))
    .filter(Boolean)
    .toSorted();
  return parts.length > 0 ? parts.join('+') : undefined;
}

function isCanonicalSubstanceGroup(document: SearchDocumentDescriptor | undefined): boolean {
  if (!document) return false;
  if (document.sourceType === 'official_registry_summary') return true;
  if (document.id.startsWith('esklp.mnn.')) return true;
  return (
    document.sourceType === 'core_catalog_pointer' &&
    typeof document.metadata?.['targetDocumentId'] === 'string' &&
    document.metadata['targetDocumentId'].startsWith('esklp.mnn.')
  );
}

/**
 * A standalone INN lookup has one primary substance record. Use explicit substance links
 * and the complete ingredient set, never a substring of a trade name or combination.
 * Both the text retrieval and the title-first presentation use this decision.
 */
export function exactMedicationPrimary<T extends SearchDocumentDescriptor>(
  query: string,
  documents: readonly T[],
): T | undefined {
  const key = normalizeSurfaceText(query).trim();
  if (key.length < 3) return undefined;
  const candidates = documents.filter(
    (document) => isCanonicalSubstanceGroup(document) && medicationIngredientKey(document) === key,
  );
  return (
    candidates.find((document) => document.sourceType === 'official_registry_summary') ??
    candidates[0]
  );
}

function medicationIngredientKey(document: SearchDocumentDescriptor): string | undefined {
  const raw =
    document.metadata?.['standardizedInn'] ??
    document.metadata?.['inn'] ??
    (isCanonicalSubstanceGroup(document) ? document.title : undefined);
  const names = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : [];
  if (!names.length || !names.every((name): name is string => typeof name === 'string'))
    return undefined;
  return (
    names
      .flatMap((name) => name.split(/\s*\+\s*/u))
      .map(canonicalMedicationGroupTitle)
      .filter(Boolean)
      .toSorted()
      .join('+') || undefined
  );
}

export function sharesMedicationSubstance(
  document: SearchDocumentDescriptor,
  primary: SearchDocumentDescriptor,
): boolean {
  if (!isMedicationDeduplicableDocument(document)) return false;
  const key = medicationIngredientKey(primary);
  const ingredient = medicationIngredientKey(document);
  if (ingredient !== undefined) return ingredient === key;
  const target = primary.metadata?.['targetDocumentId'] ?? primary.id;
  return (
    document.id === target ||
    document.metadata?.['targetDocumentId'] === target ||
    document.metadata?.['linkedMnnDocumentId'] === target ||
    document.metadata?.['mnnDocumentId'] === target
  );
}

/** Keep the actual canonical record and its own excerpts; never transfer another drug's chunks. */
export function collapseExactMedicationGroups(
  groups: readonly SearchResultGroup[],
  documentsById: ReadonlyMap<string, SearchDocumentDescriptor>,
  query: string,
): readonly SearchResultGroup[] {
  const candidates = groups.flatMap((group) => {
    const doc = documentsById.get(group.documentId);
    return doc ? [{ ...doc, title: doc.title ?? group.title }] : [];
  });
  const primary = exactMedicationPrimary(query, candidates);
  if (!primary) return groups;
  const lead = groups.find((group) => group.documentId === primary.id);
  if (!lead) return groups;
  return [
    lead,
    ...groups.filter((group) => {
      const doc = documentsById.get(group.documentId);
      return (
        group.documentId !== lead.documentId &&
        (!doc || !sharesMedicationSubstance({ ...doc, title: doc.title ?? group.title }, primary))
      );
    }),
  ];
}

/**
 * Completeness tier for medication cards that share the exact same canonical drug title or INN.
 * A full ЕСКЛП substance card (which opens the unified DrugScreen with all trade names, forms,
 * ATC and the best instruction) beats individual PDF instructions, amendments, Allmed stubs,
 * and pointers.
 */
function medicationCompletenessRank(
  group: SearchResultGroup,
  document: SearchDocumentDescriptor | undefined,
): number {
  if (!document) return 0;
  const contentMode = document.metadata?.['contentMode'];
  const isPointer =
    document.sourceType === 'core_catalog_pointer' ||
    contentMode === 'module-pointer' ||
    group.contentKind === 'pointer';
  const isIncomplete =
    document.metadata?.['incomplete'] === true ||
    document.metadata?.['partial'] === true ||
    document.metadata?.['stub'] === true;
  if (isIncomplete) return 1;
  if (document.sourceType === 'official_registry_summary') {
    return isPointer ? 3 : 6;
  }
  if (document.sourceType === 'official_drug_instruction') {
    if (isPointer) return 3;
    return document.metadata?.['documentKind'] === 'amendment' ? 4 : 5;
  }
  if (document.sourceType === 'core_catalog_pointer') return 3;
  if (document.sourceType === 'allmed_reference') {
    const snippetLength = group.results[0]?.snippet.trim().length ?? 0;
    return snippetLength >= 60 ? 4 : 2;
  }
  return 2;
}

/**
 * True when a drug title is the INN itself or a generic manufacturer variant of that single INN
 * (e.g. «изониазид», «изониазид-акос», «изониазид ферейн», «изониазид убф»), NOT a distinct
 * combination or unrelated branded product.
 */
function isGenericVariantOfInn(titleKey: string, innKey: string): boolean {
  if (!titleKey || !innKey || innKey.includes('+')) return false;
  if (titleKey === innKey) return true;
  if (!titleKey.startsWith(innKey)) return false;
  const rest = titleKey.slice(innKey.length);
  if (!/^[\s-]/u.test(rest)) return false;
  // Do not treat combinations like «изониазид + рифампицин» as a generic single-INN variant.
  return !rest.includes('+');
}

/**
 * A catalog pointer and the full record it points to (for example an ICD core-catalog pointer and
 * the matching mkb.db node) describe one concept under two document ids. Left ungrouped, both
 * survive ranking and spend two of a fixed top-k budget on a single real answer — see
 * docs/research/search-kr-pointers-vs-mkb-2026-09.md. This keeps only the earliest, already
 * best-ranked occurrence of each resolved identity: the caller has already ordered `groups` by
 * every other signal (query relevance, exact-identity tie-breaks, terminology rank), so this pass
 * only drops a later duplicate — it never reorders and never changes which document represents the
 * concept, so an exact top-1 match can never be the one removed.
 *
 * For medication cards that share the exact same canonical trade name (e.g. «Акинетон» and
 * «Акинетон®» across Allmed stubs and official instructions), duplicates collapse to one row at
 * the earliest rank slot, preferring the most complete source record.
 */
function matchesTradeNameQuery(titleKey: string, queryKey: string): boolean {
  if (!titleKey || !queryKey || queryKey.length < 3) return false;
  return (
    titleKey === queryKey ||
    titleKey.startsWith(`${queryKey} `) ||
    titleKey.startsWith(`${queryKey}-`)
  );
}

function findCanonicalSubstanceDocumentForInn(
  innKey: string,
  documentsById: ReadonlyMap<string, SearchDocumentDescriptor>,
): SearchDocumentDescriptor | undefined {
  let best: SearchDocumentDescriptor | undefined;
  let bestRank = -1;
  for (const doc of documentsById.values()) {
    if (!isCanonicalSubstanceGroup(doc)) continue;
    const raw =
      (typeof doc.metadata?.['standardizedInn'] === 'string'
        ? doc.metadata['standardizedInn']
        : undefined) ??
      (typeof doc.metadata?.['inn'] === 'string' ? doc.metadata['inn'] : undefined) ??
      doc.title;
    if (!raw?.trim()) continue;
    const parts = raw
      .split(/\s*\+\s*/u)
      .map((part) => canonicalMedicationGroupTitle(part))
      .filter(Boolean)
      .toSorted();
    if (parts.join('+') !== innKey) continue;
    const rank = doc.sourceType === 'official_registry_summary' ? 3 : 2;
    if (rank > bestRank) {
      best = doc;
      bestRank = rank;
    }
  }
  return best;
}

export function collapseGroupsByTargetDocument(
  groups: readonly SearchResultGroup[],
  documentsById: ReadonlyMap<string, SearchDocumentDescriptor>,
  query?: string,
): readonly SearchResultGroup[] {
  groups = query ? collapseExactMedicationGroups(groups, documentsById, query) : groups;
  const identities = groups.map((group) => resolvedGroupIdentity(group.documentId, documentsById));
  // A reference monograph of the substance (an Allmed card) that carries the substance's own name
  // is the same answer as the registry card of that substance, spelt «Амоксициллин» there and
  // «АМОКСИЦИЛЛИН» here. A monograph of a trade name («Терафлю») is another answer and stays.
  groups.forEach((group, index) => {
    const substance = linkedSubstanceId(group.documentId, documentsById);
    if (substance === undefined) return;
    const title = canonicalMedicationGroupTitle(group.title);
    const sameSubstance = groups.some(
      (other, otherIndex) =>
        otherIndex !== index &&
        identities[otherIndex] === substance &&
        canonicalMedicationGroupTitle(other.title) === title,
    );
    if (sameSubstance) identities[index] = substance;
  });

  // First pass: collapse resolved target identities, never replacing an earlier exact identity.
  const seenIdentities = new Set<string>();
  const uniqueByIdentity: SearchResultGroup[] = [];
  for (let index = 0; index < groups.length; index += 1) {
    const identity = identities[index] ?? '';
    if (seenIdentities.has(identity)) continue;
    seenIdentities.add(identity);
    const group = groups[index];
    if (group)
      uniqueByIdentity.push(
        identity !== group.documentId ? { ...group, targetDocumentId: identity } : group,
      );
  }

  // Second pass: collapse duplicate medication cards with the same canonical trade name
  // (e.g. «Акинетон», «Акинетон®», «Изониазид: инструкция», «Изониазид: листок-вкладыш»),
  // keeping the highest-ranked slot and upgrading to the more complete record.
  const byMedicationTitle = new Map<string, number>();
  const collapsedByTitle: SearchResultGroup[] = [];
  for (const group of uniqueByIdentity) {
    const document = documentsById.get(group.documentId);
    if (!isMedicationDeduplicableDocument(document)) {
      collapsedByTitle.push(group);
      continue;
    }
    const titleKey = canonicalMedicationGroupTitle(group.title);
    if (!titleKey) {
      collapsedByTitle.push(group);
      continue;
    }
    const existingSlot = byMedicationTitle.get(titleKey);
    if (existingSlot === undefined) {
      byMedicationTitle.set(titleKey, collapsedByTitle.length);
      collapsedByTitle.push(group);
      continue;
    }
    const existing = collapsedByTitle[existingSlot];
    if (!existing) continue;
    const existingRank = medicationCompletenessRank(
      existing,
      documentsById.get(existing.documentId),
    );
    const candidateRank = medicationCompletenessRank(group, document);
    if (candidateRank > existingRank) {
      collapsedByTitle[existingSlot] = group;
    }
  }

  // Third pass: collapse manufacturer-suffixed generic instructions / duplicates of the same
  // single-ingredient INN (e.g. «Изониазид-АКОС», «Изониазид-Ферейн», «Изониазид-Дарница») into
  // the single canonical drug card, while preserving multi-ingredient combinations (`innA+innB`).
  //
  // Query-aware trade-name vs INN rule (owner 2026-11-30):
  // - Searching an INN (e.g. «Рисперидон») collapses ALL single-ingredient trade names of that INN
  //   so only the canonical INN card remains.
  // - Searching a trade name (e.g. «Торендо») keeps BOTH the matching trade name AND its canonical
  //   INN card («Рисперидон»), while collapsing other unrelated trade names of that INN.
  const queryKey = query ? canonicalMedicationGroupTitle(query) : '';
  const substanceSlotByInn = new Map<string, number>();
  const matchedTradeNameInns = new Map<string, SearchResultGroup>();
  const collapsed: SearchResultGroup[] = [];
  for (const group of collapsedByTitle) {
    const document = documentsById.get(group.documentId);
    if (!isMedicationDeduplicableDocument(document)) {
      collapsed.push(group);
      continue;
    }
    const innKey = canonicalMedicationInnKey(group, document);
    const titleKey = canonicalMedicationGroupTitle(group.title);
    const isGeneric = innKey !== undefined && isGenericVariantOfInn(titleKey, innKey);
    const isSingleInn = innKey !== undefined && !innKey.includes('+');
    const queryMatchesInn = isSingleInn && queryKey.length >= 3 && queryKey === innKey;
    const tradeMatchesQuery =
      isSingleInn &&
      !isCanonicalSubstanceGroup(document) &&
      !isGeneric &&
      matchesTradeNameQuery(titleKey, queryKey);

    if (tradeMatchesQuery && innKey) {
      matchedTradeNameInns.set(innKey, group);
      collapsed.push(group);
      continue;
    }

    const collapseIntoSubstance =
      innKey !== undefined &&
      (isGeneric || isCanonicalSubstanceGroup(document) || (queryMatchesInn && isSingleInn));

    if (!innKey || !collapseIntoSubstance) {
      collapsed.push(group);
      continue;
    }
    const existingSlot = substanceSlotByInn.get(innKey);
    if (existingSlot === undefined) {
      substanceSlotByInn.set(innKey, collapsed.length);
      collapsed.push(group);
      continue;
    }
    const existing = collapsed[existingSlot];
    if (!existing) continue;
    const existingRank = medicationCompletenessRank(
      existing,
      documentsById.get(existing.documentId),
    );
    const candidateRank = medicationCompletenessRank(group, document);
    if (candidateRank > existingRank) {
      collapsed[existingSlot] = group;
    }
  }

  // If the query matched a branded trade name («Торендо») and its canonical INN substance card
  // («Рисперидон») is not yet present in `collapsed`, synthesize/pair the INN card right after it
  // from `documentsById` so the user always sees «Торендо» + «Рисперидон».
  if (matchedTradeNameInns.size > 0) {
    const enriched: SearchResultGroup[] = [];
    for (const group of collapsed) {
      enriched.push(group);
      const doc = documentsById.get(group.documentId);
      const innKey = canonicalMedicationInnKey(group, doc);
      if (!innKey || matchedTradeNameInns.get(innKey) !== group || substanceSlotByInn.has(innKey)) {
        continue;
      }
      const linkedId = linkedSubstanceId(group.documentId, documentsById);
      const substanceDoc =
        (linkedId ? documentsById.get(linkedId) : undefined) ??
        findCanonicalSubstanceDocumentForInn(innKey, documentsById);
      if (!substanceDoc || enriched.some((g) => g.documentId === substanceDoc.id)) continue;
      substanceSlotByInn.set(innKey, enriched.length);
      const substanceTitle =
        substanceDoc.title ??
        (typeof substanceDoc.metadata?.['standardizedInn'] === 'string'
          ? substanceDoc.metadata['standardizedInn']
          : typeof substanceDoc.metadata?.['inn'] === 'string'
            ? substanceDoc.metadata['inn']
            : innKey);
      enriched.push({
        documentId: substanceDoc.id,
        title: substanceTitle,
        bestScore: Math.max(0, group.bestScore - 0.01),
        categories: group.categories,
        results: group.results.slice(0, 1).map((r) => ({
          ...r,
          documentId: substanceDoc.id,
          documentTitle: substanceTitle,
        })),
        ...(substanceDoc.metadata?.['contentMode'] === 'module-pointer'
          ? { contentKind: 'pointer' as const }
          : {}),
      });
    }
    return enriched;
  }

  return collapsed;
}

/** The ЕСКЛП substance card a reference monograph is linked to, when it declares one. */
function linkedSubstanceId(
  documentId: string,
  documentsById: ReadonlyMap<string, SearchDocumentDescriptor>,
): string | undefined {
  const document = documentsById.get(documentId);
  if (document?.sourceType !== 'allmed_reference') return undefined;
  const substance = document.metadata?.['linkedMnnDocumentId'];
  return typeof substance === 'string' && substance.trim() ? substance : undefined;
}

export function rankSearchGroupsByQuery(
  groups: readonly SearchResultGroup[],
  query: string,
  documents: readonly SearchDocumentDescriptor[] = [],
  analysis?: QueryAnalysis,
  lookupTermGroups?: readonly LookupTermGroup[],
): readonly SearchResultGroup[] {
  const subjectWords = (lookupTermGroups ?? []).filter((word) => isLookupSubjectToken(word.token));
  const failedTreatmentTerms = failedTreatmentStems(query, analysis);
  const originalQuery = query;
  const extractedSubject = searchSubjectText(originalQuery);
  const extractedSubjectStems = tokenize(extractedSubject).map(stemToken);
  const failedTreatmentSubject =
    extractedSubjectStems.length > 0 &&
    extractedSubjectStems.every((stem) => failedTreatmentTerms.has(stem));
  const subjectSearch =
    !failedTreatmentSubject && extractedSubject !== normalizeSurfaceText(originalQuery);
  query = failedTreatmentSubject ? normalizeSurfaceText(originalQuery) : extractedSubject;
  const namedMedication =
    !analysis ||
    analysis.facts.some((fact) => fact.kind === 'medication' && fact.polarity === 'positive');
  // Body weight is a dosing parameter, not a finding: its «Масса» label would otherwise give full
  // finding coverage to any document that merely mentions body mass.
  const weightRanges = (analysis?.clinicalContext?.weight ?? []).map((fact) => fact.range);
  const clinicalPositiveFacts = (
    analysis?.clinicalContext?.positiveFindings ??
    analysis?.facts.filter((fact) => fact.kind === 'symptom' && fact.polarity === 'positive') ??
    []
  ).filter(
    (fact) =>
      !weightRanges.some(
        (range) => range.start === fact.range.start && range.end === fact.range.end,
      ),
  );
  const clinicalNarrative =
    analysis?.intent?.primary !== 'medication' && clinicalPositiveFacts.length > 0;
  const negativeTerms = new Set(
    analysis?.facts
      .filter((fact) => fact.polarity === 'negative')
      .flatMap((fact) => tokenize(fact.normalizedValue).map(stemToken)),
  );
  const rankingExcludedTerms = new Set([
    ...negativeTerms,
    ...(clinicalNarrative ? failedTreatmentTerms : []),
  ]);
  const positiveQuery =
    rankingExcludedTerms.size > 0
      ? tokenize(query)
          .filter((term) => !rankingExcludedTerms.has(stemToken(term)))
          .join(' ')
      : query;
  const evidenceTerms = clinicalNarrative
    ? [
        ...new Set(
          tokenize(query).filter(
            (term) =>
              isTitleQueryTerm(term) &&
              !GENERIC_QUERY_TERMS.has(term) &&
              !negativeTerms.has(stemToken(term)) &&
              !failedTreatmentTerms.has(stemToken(term)),
          ),
        ),
      ]
    : [];
  const positiveFindings = clinicalNarrative
    ? clinicalPositiveFacts
        .map((fact) => {
          const variants = [tokenize(fact.value), tokenize(fact.normalizedValue)];
          if (fact.kind === 'measurement' || fact.kind === 'temperature') {
            variants.push(tokenize(fact.label));
          }
          return variants.filter((terms) => terms.length > 0);
        })
        .filter((variants) => variants.length > 0)
    : [];
  // ponytail: scan the bounded candidate window; use corpus-wide document frequencies if this grows hot.
  const phrase = normalizeSurfaceText(query);
  const hasSourcePhrase = tokenize(phrase).length >= (subjectSearch ? 2 : 3);
  const candidateTerms = groups.map((group) => new Set(tokenize(groupRankingText(group))));
  // Lookup has no clinical intent/facts. A population named in the source title is evidence of
  // scope; broad aliases and mentions of children in an adult excerpt do not change that scope.
  const queryPopulation =
    !analysis || (!analysis.intent && analysis.facts.length === 0 && !analysis.clinicalContext)
      ? explicitAgePopulation(originalQuery)
      : undefined;
  const subjectTerms =
    clinicalNarrative ||
    failedTreatmentTerms.size > 0 ||
    (!queryPopulation &&
      !tokenize(positiveQuery).some((term) => PATIENT_CONTEXT_STEMS.has(stemToken(term))))
      ? []
      : tokenize(positiveQuery).filter(
          (term) =>
            isTitleQueryTerm(term) &&
            !isFormOrStrengthToken(term) &&
            (!queryPopulation ||
              (!CHILD_POPULATION_STEMS.has(stemToken(term)) &&
                !ADULT_POPULATION_STEMS.has(stemToken(term)))),
        );
  const findingWords =
    positiveFindings.length > 0
      ? groups.map((group) =>
          tokenize([group.title, ...group.results.map((result) => result.snippet)].join(' ')),
        )
      : [];
  const clinicalEvidenceCoverages =
    evidenceTerms.length >= 3
      ? groups.map((group) =>
          Math.max(
            0,
            ...group.results.map((result) => {
              const words = tokenize(result.snippet);
              return (
                evidenceTerms.filter((term) => words.some((word) => tokensMatch(term, word)))
                  .length / evidenceTerms.length
              );
            }),
          ),
        )
      : [];
  const documentsById = new Map(documents.map((document) => [document.id, document]));
  return groups
    .map((group, index) => {
      const subjectMatch =
        subjectTerms.length > 0 &&
        tokenize([group.title, ...group.results.map((result) => result.snippet)].join(' ')).some(
          (word) => subjectTerms.some((term) => tokensMatch(term, word)),
        );
      const sourcePopulation = queryPopulation ? explicitAgePopulation(group.title) : undefined;
      return {
        group,
        index,
        exactTitle: matchesExactDocumentTitle(query, group),
        exactAlias: matchesNavigationAlias(query, documentsById.get(group.documentId)),
        // Lookup: the document has every subject word the user typed, not just one of them.
        everyWord:
          subjectWords.length >= 2 &&
          coveredGroupCount(group, subjectWords) === subjectWords.length,
        subjectMatch,
        // Unspecified/combined source ages stay compatible; an unrelated title never gains a tier.
        populationRank:
          !queryPopulation || !subjectMatch
            ? 0
            : sourcePopulation && sourcePopulation !== queryPopulation
              ? 1
              : 2,
        positiveFindingCoverage:
          positiveFindings.length === 0
            ? 0
            : positiveFindings.filter((variants) =>
                variants.some((terms) =>
                  terms.every((term) =>
                    (findingWords[index] ?? []).some((word) => tokensMatch(term, word)),
                  ),
                ),
              ).length / positiveFindings.length,
        sourcePhrase:
          hasSourcePhrase &&
          ((subjectSearch &&
            findNormalizedPhraseIndex(normalizeSurfaceText(group.title), phrase) >= 0) ||
            group.results.some((result) => normalizeSurfaceText(result.snippet).includes(phrase))),
        clinicalEvidenceCoverage: clinicalEvidenceCoverages[index] ?? 0,
        failedTreatmentContextCoverage: failedTreatmentContextCoverage(
          failedTreatmentTerms,
          group,
          documentsById.get(group.documentId),
        ),
        score:
          group.bestScore +
          8 * (clinicalEvidenceCoverages[index] ?? 0) +
          queryGroupRelevanceBoost(positiveQuery, groupRankingText(group)) +
          // Drug-name title boosts must not outweigh legal references and subject sections.
          (documentsById.get(group.documentId)?.sourceType === 'regulatory_act_summary' ||
          documentsById.get(group.documentId)?.metadata?.['notLegalAdvice'] === true
            ? 0
            : titleTermBoost(positiveQuery, group.title, candidateTerms, failedTreatmentTerms)) +
          exactTitleMatchBoost(positiveQuery, group.title) +
          (clinicalNarrative || !namedMedication
            ? 0
            : medicationDocumentBoost(query, documentsById.get(group.documentId), group.title)),
      };
    })
    .toSorted(
      (left, right) =>
        Number(right.exactTitle) - Number(left.exactTitle) ||
        Number(right.exactAlias) - Number(left.exactAlias) ||
        right.populationRank - left.populationRank ||
        Number(right.sourcePhrase) - Number(left.sourcePhrase) ||
        Number(right.subjectMatch) - Number(left.subjectMatch) ||
        Number(right.everyWord) - Number(left.everyWord) ||
        coverageTier(right.positiveFindingCoverage) - coverageTier(left.positiveFindingCoverage) ||
        coverageTier(right.failedTreatmentContextCoverage) -
          coverageTier(left.failedTreatmentContextCoverage) ||
        coverageTier(right.clinicalEvidenceCoverage) -
          coverageTier(left.clinicalEvidenceCoverage) ||
        right.score - left.score ||
        left.index - right.index,
    )
    .map((entry) => entry.group);
}
