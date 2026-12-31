import type {
  AnalyzeQueryRequest,
  AskRequest,
  AskResponse,
  ChunkContext,
  CoreCapabilities,
  CoreStatus,
  InstallContentPackRequest,
  InstallContentPackResponse,
  LocalMedError,
  MedicalCore,
  MedicalDocument,
  MedicalDocumentSummary,
  MedicalSection,
  QueryAnalysis,
  QueryFact,
  QueryIntent,
  Result,
  SearchDocumentDescriptor,
  SearchRequest,
  SearchResponse,
  SearchResult,
  SearchResultGroup,
  SourceScope,
} from '@localmed/contracts';
import { EXACT_MEDICATION_ALIAS_LABEL, INFORMAL_MIXTURE_BRANCH_LABEL } from '@localmed/core';
import {
  hasWordPrefix,
  lightStemRussian,
  MEDICATION_SPELLING_LABEL,
  normalizeSurfaceText,
  searchSubjectText,
  tokenize,
} from '@localmed/search-lexical';
import {
  ICD11_SOURCE_TYPE,
  icd11BareTitle,
  icd11TitleCode,
  isIcd11Document,
  isIcd11DocumentId,
} from '@/features/icd11/icd11-document';
import { icdParentCode, icdResultTitle, icdRubricCode } from '@/features/search/icd-result-title';
import { refineResponseHighlights } from '@/features/search/search-highlight';
import type { SearchScope } from '@/features/search/search-scopes';
import { RESULT_TYPE_VISUALS } from '@/features/search/searchResultKindVisuals';
import {
  detectSourceNameIntentSliced,
  type SourceCollection,
  type SourceNameIntent,
  sourceCatalogOfSliced,
} from '@/features/search/source-names';

export type { SearchScope };
export type SearchAudience = 'children' | 'adults';
export type SearchResultDocumentKind = NonNullable<SearchResultGroup['documentKind']>;
export type SearchResultDocumentType = NonNullable<SearchResultGroup['documentType']>;

/**
 * Scopes whose packs carry e5 vectors add semantic candidates when the model is installed (ADR
 * 0008 `auto`: lexical without it): clinical recommendations, and drugs through their indication
 * sections («таблетки от головы»), where exact names still lead (drug name top-1 unchanged in
 * `run-semantic-drugs.ts`). Law, conditions and «Все» stay lexical.
 */
export function searchModeForScope(scope: SearchScope): 'auto' | 'lexical' {
  return scope === 'diagnosis' || scope === 'guidelines' || scope === 'medications'
    ? 'auto'
    : 'lexical';
}

const EMPTY_SCOPE_DOCUMENT_ID = '__minimed_empty_search_scope__';

const SOURCE_TYPES_BY_SCOPE: Readonly<Partial<Record<SearchScope, ReadonlySet<string>>>> = {
  conditions: new Set(['rls_mkb_reference', 'krasotaimedicina_reference']),
  icd11: new Set([ICD11_SOURCE_TYPE]),
  calculators: new Set<string>(),
  assessments: new Set<string>(),
  guidelines: new Set([
    'clinical_recommendation',
    'clinical_recommendation_summary',
    'medical_reference',
  ]),
  medications: new Set([
    'allmed_reference',
    'official_drug_instruction',
    'official_registry_summary',
  ]),
  legal: new Set(['regulatory_act', 'regulatory_act_summary']),
  personal: new Set<string>(),
};

export function documentMatchesSearchScope(
  document: Pick<MedicalDocumentSummary, 'sourceType' | 'metadata'>,
  scope: SearchScope,
): boolean {
  // Personal books, notes and patient cards are searched locally by PersonalNoteMatches, never by the official medical core.
  if (scope === 'personal') return false;
  // WHO ICD-11 is an optional reference: ICD-10 stays the default coding system, so ICD-11 cards
  // are searched only in «Все» (where they carry their own label) and in the «МКБ-11» section,
  // never in a clinical section or in the ICD-10 one. The «МКБ-11» section holds nothing else.
  if (isIcd11Document(document)) return scope === 'all' || scope === 'icd11';
  if (scope === 'icd11') return false;
  if (scope === 'calculators') return searchResultDocumentKind(document) === 'calculator';
  if (scope === 'assessments') return searchResultDocumentKind(document) === 'assessment';
  // Questionnaires and calculators have sections of their own; a tool document whose source type is
  // a reference one (PAEI in «Клинические рекомендации») must not appear in the document sections.
  if (scope !== 'all' && scope !== 'diagnosis') {
    const kind = searchResultDocumentKind(document);
    if (kind === 'assessment' || kind === 'calculator') return false;
  }
  if (scope === 'conditions' && document.metadata?.['terminology']) {
    return ['condition', 'disease', 'syndrome', 'symptom'].includes(
      String(document.metadata['entityType']),
    );
  }
  if (scope === 'conditions' && document.sourceType === 'core_catalog_pointer') {
    return (
      document.metadata?.['catalogFamily'] === 'reference' &&
      ['disease', 'condition', 'syndrome', 'symptom'].includes(
        String(document.metadata?.['entityType']),
      )
    );
  }
  if (document.sourceType === 'core_catalog_pointer') {
    if (scope === 'all' || scope === 'diagnosis') return true;
    const metadata = document.metadata as SearchDocumentKindMetadata | undefined;
    if (metadata?.catalogFamily === 'medication') return scope === 'medications';
    if (metadata?.catalogFamily === 'clinical') return scope === 'guidelines';
    if (metadata?.catalogFamily === 'legal') return scope === 'legal';
    return false;
  }
  const sourceTypes = SOURCE_TYPES_BY_SCOPE[scope];
  return sourceTypes ? sourceTypes.has(document.sourceType) : true;
}

export function documentMatchesConditionGroup(
  document: Pick<MedicalDocumentSummary, 'title' | 'sourceType' | 'metadata'>,
  group: string,
): boolean {
  if (!documentMatchesSearchScope(document, 'conditions')) return false;
  if (group === 'kind:icd') {
    return (
      document.sourceType === 'rls_mkb_reference' ||
      document.metadata?.['sourceType'] === 'rls_mkb_reference'
    );
  }
  let kind = document.metadata?.['entityType'];
  if (!kind && ['rls_mkb_reference', 'krasotaimedicina_reference'].includes(document.sourceType)) {
    // Legacy full packs lack entityType: use the deterministic preparer's source-code rules.
    const code = document.metadata?.['mkbCode'];
    kind = /(?:^|\s)синдром(?:\s|$)/iu.test(document.title)
      ? 'syndrome'
      : typeof code === 'string' && code.startsWith('R')
        ? 'symptom'
        : typeof code === 'string' && /^[STVWXYZ]/u.test(code)
          ? 'condition'
          : 'disease';
  }
  return group.startsWith('kind:') && kind === group.slice(5);
}

export function inferSearchScope(intent: QueryIntent | undefined): SearchScope | undefined {
  if (
    !intent ||
    intent.confidence < 0.55 ||
    intent.primary === 'unknown' ||
    intent.primary === 'mixed'
  ) {
    return undefined;
  }
  if (intent.primary === 'medication') return 'medications';
  if (intent.primary === 'administrative-reference') return 'legal';
  if (intent.primary === 'diagnosis') return 'diagnosis';
  return 'guidelines';
}

const CHILD_AUDIENCE_WORD =
  /(?:ребен|ребён|детск|дет(?:и|ей|ям|ьми|ях)|младен|груднич|новорож|несовершеннолет|подрост|школьник|мальчик|девочк|педиатр)/u;
const ADULT_AUDIENCE_WORD = /(?:взросл|совершеннолет|мужчин|женщин|терапевт)/u;
/** A matched stem such as «ребенк» or «детей» that only names who the query is about. */
const AUDIENCE_TERM =
  /^(?:ребен|ребён|дет|детск|младен|груднич|новорож|несовершеннолет|подрост|школьник|мальчик|девочк|взросл|совершеннолет|мужчин|женщин)/u;

/** A matched term that is no word of the query's subject: the МКБ label, a number or a code. */
const NON_WORD_TERM = /^(?:мкб|\d+|[a-zа-я]\d{2,3})$/u;

/**
 * True when every hit of the group matched only audience words («ребёнка», «детей»): such a
 * source shares the age wording but none of the subject, and must not outrank one that does.
 */
function matchesOnlyAudience(group: SearchResultGroup): boolean {
  const terms = group.results.flatMap((result) => result.matchedTerms);
  return terms.length > 0 && terms.every((term) => AUDIENCE_TERM.test(normalizeSurfaceText(term)));
}

export function inferRequestedAudience(query: string): SearchAudience | undefined {
  const normalized = normalizeSurfaceText(query);
  if (/(?:^|\s)\d{1,2}\s*(?:месяц|месяца|месяцев|мес)(?=\s|$|[,.])/u.test(normalized)) {
    return 'children';
  }

  const years = normalized.match(/(?:^|\s)(\d{1,3})\s*(?:год|года|лет)(?=\s|$|[,.])/u);
  if (years?.[1]) return Number(years[1]) < 18 ? 'children' : 'adults';

  const childSignal = CHILD_AUDIENCE_WORD.test(normalized);
  const adultSignal = ADULT_AUDIENCE_WORD.test(normalized);
  if (childSignal === adultSignal) return undefined;
  return childSignal ? 'children' : 'adults';
}

function intersectDocumentIds(
  available: readonly string[],
  requested: readonly string[] | undefined,
): readonly string[] {
  if (!requested?.length) return available;
  const allowed = new Set(available);
  return requested.filter((documentId) => allowed.has(documentId));
}

function keepExplicitMedicationMatches(response: SearchResponse): SearchResponse {
  const medicationTerms = new Set(
    response.analysis.facts
      .filter((fact) => fact.kind === 'medication' && fact.polarity !== 'negative')
      .flatMap((fact) =>
        tokenize(fact.normalizedValue).flatMap((term) => [term, lightStemRussian(term)]),
      ),
  );
  if (medicationTerms.size === 0) return response;

  return {
    ...response,
    groups: response.groups.filter((group) => {
      const title = normalizeSurfaceText(group.title);
      return (
        group.atcMatch !== undefined ||
        namedByExactMedicationAlias(group) ||
        [...medicationTerms].some((term) => title.includes(term)) ||
        group.results.some((result) =>
          result.matchedTerms.some((term) =>
            medicationTerms.has(lightStemRussian(normalizeSurfaceText(term))),
          ),
        )
      );
    }),
  };
}

const INTERCHANGEABLE_LIQUID_FORM_STEMS = new Set(
  ['суспензия', 'сироп', 'спироп'].flatMap((value) =>
    tokenize(normalizeSurfaceText(value)).map((term) => lightStemRussian(term)),
  ),
);

function stemmedTokens(value: string): readonly string[] {
  return (normalizeSurfaceText(value).match(/[\p{L}\p{N}]+/gu) ?? []).map((term) =>
    lightStemRussian(term),
  );
}

function containsStemmedValue(textStems: ReadonlySet<string>, value: string): boolean {
  const requiredStems = stemmedTokens(value);
  return requiredStems.length > 0 && requiredStems.every((stem) => textStems.has(stem));
}

function containsStructuredMedicationFact(
  textStems: ReadonlySet<string>,
  fact: QueryFact<'dose-form' | 'route' | 'strength'>,
): boolean {
  const requiredStems = stemmedTokens(fact.normalizedValue);
  if (
    fact.kind === 'dose-form' &&
    requiredStems.some((stem) => INTERCHANGEABLE_LIQUID_FORM_STEMS.has(stem))
  ) {
    return [...INTERCHANGEABLE_LIQUID_FORM_STEMS].some((stem) => textStems.has(stem));
  }
  return requiredStems.length > 0 && requiredStems.every((stem) => textStems.has(stem));
}

function medicationContextMatchScore(
  result: SearchResult,
  groupTitle: string,
  isMedicationPointer: boolean,
  medicationFacts: readonly QueryFact<'medication'>[],
  structuredFacts: readonly QueryFact<'dose-form' | 'route' | 'strength'>[],
): number {
  const text = medicationResultText(result, isMedicationPointer ? undefined : groupTitle);
  const textStems = new Set(stemmedTokens(text));
  if (
    !medicationFacts.some((fact) => containsStemmedValue(textStems, fact.value)) ||
    !structuredFacts.every((fact) => containsStructuredMedicationFact(textStems, fact))
  ) {
    return 0;
  }

  const normalizedText = normalizeSurfaceText(text);
  const normalizedSectionPath = normalizeSurfaceText(result.sectionPath.join(' '));
  const exactFactMatches = structuredFacts.reduce(
    (matches, fact) =>
      matches + Number(normalizedText.includes(normalizeSurfaceText(fact.normalizedValue))),
    0,
  );
  const exactSectionMatches = structuredFacts.reduce(
    (matches, fact) =>
      matches + Number(normalizedSectionPath.includes(normalizeSurfaceText(fact.normalizedValue))),
    0,
  );
  return 1 + exactFactMatches + exactSectionMatches * 2;
}

function medicationResultText(result: SearchResult, groupTitle?: string): string {
  return [groupTitle, result.snippet, result.title, ...result.sectionPath, ...result.matchedTerms]
    .filter((value): value is string => Boolean(value))
    .join(' ');
}

function isMedicationSearchDocument(document: SearchDocumentDescriptor): boolean {
  if (searchResultDocumentKind(document) === 'medication') return true;
  if (document.sourceType !== 'rls_mkb_reference') return false;
  const metadata = document.metadata as SearchDocumentKindMetadata | undefined;
  return metadata?.catalogFamily === 'medication' || metadata?.entityType === 'medication';
}

function dropIcd11Groups(response: SearchResponse): SearchResponse {
  return response.groups.some((group) => isIcd11DocumentId(group.documentId))
    ? {
        ...response,
        groups: response.groups.filter((group) => !isIcd11DocumentId(group.documentId)),
      }
    : response;
}

/** The core matched the group's document as a likely misspelling of the typed drug name. */
function namedBySpelling(group: SearchResultGroup): boolean {
  return group.results.some((result) =>
    result.matchedBranches.some((branch) => branch.startsWith(MEDICATION_SPELLING_LABEL)),
  );
}

/** The core matched the group's substance directly from an exact trade-name or colloquial alias. */
function namedByExactMedicationAlias(group: SearchResultGroup): boolean {
  return group.results.some(
    (result) =>
      result.matchedBranches.includes(EXACT_MEDICATION_ALIAS_LABEL) ||
      result.matchedBranches.includes(INFORMAL_MIXTURE_BRANCH_LABEL),
  );
}

/**
 * A catalogue pointer holds only the names of a drug (substance, trade names, forms), so a typed
 * word that one of its fragments matched as itself is a name of the drug. Words the search added by
 * expanding the query (the substance behind a trade name) are not the typed ones.
 */
function listsTypedName(group: SearchResultGroup, typedStems: ReadonlySet<string>): boolean {
  return group.results.some((result) =>
    result.matchedTerms.some((term) => {
      const stem = lightStemRussian(normalizeSurfaceText(term));
      return stem.length >= 3 && typedStems.has(stem);
    }),
  );
}

function filterMedicationDocuments(
  response: SearchResponse,
  documents: readonly SearchDocumentDescriptor[],
  scope: SearchScope,
): SearchResponse {
  const positiveMedicationFacts = response.analysis.facts.filter(
    (fact): fact is QueryFact<'medication'> =>
      fact.kind === 'medication' && fact.polarity === 'positive',
  );
  const clinicalContext = response.analysis.clinicalContext;
  const structuredFacts: readonly QueryFact<'dose-form' | 'route' | 'strength'>[] = [
    ...(clinicalContext?.doseForm ?? []),
    ...(clinicalContext?.route ?? []),
    ...(clinicalContext?.strength ?? []),
  ].filter((fact) => fact.polarity === 'positive');
  const primaryIntent = response.analysis.intent?.primary;
  const excludeByIntent =
    scope !== 'medications' &&
    positiveMedicationFacts.length === 0 &&
    primaryIntent !== 'medication' &&
    primaryIntent !== 'mixed';
  const requireSameResult = positiveMedicationFacts.length > 0 && structuredFacts.length > 0;
  if (!excludeByIntent && !requireSameResult) return response;

  // Lookup queries carry no clinical intent, so a typed drug name is the only medication signal.
  // A provisional dictionary response retains the typed query for generation/cache guards, but
  // its verified correction names the source. The old intent filter hid the early drug card.
  const queryStems = new Set(
    stemmedTokens(response.queryCorrection?.correctedQuery ?? response.analysis.originalQuery),
  );
  const titleNamedInQuery = (title: string): boolean =>
    stemmedTokens(title).some((stem) => stem.length >= 4 && queryStems.has(stem));
  const documentsById = new Map(documents.map((document) => [document.id, document]));
  return {
    ...response,
    groups: response.groups.flatMap((group) => {
      const document = documentsById.get(group.documentId);
      const metadata = document?.metadata as SearchDocumentKindMetadata | undefined;
      if (!document || !isMedicationSearchDocument(document)) return [group];
      const isMedicationPointer =
        document.sourceType === 'core_catalog_pointer' && metadata?.catalogFamily === 'medication';
      // A drug the core found for a misspelt name («обакавир») is named too, if not by its letters;
      // so is one found by the ATC code that was typed (ATC5), and one whose catalogue row lists
      // the typed trade name («Аспирин» → ацетилсалициловая кислота, SRCH1).
      if (excludeByIntent)
        return titleNamedInQuery(group.title) ||
          namedBySpelling(group) ||
          namedByExactMedicationAlias(group) ||
          group.atcMatch !== undefined ||
          (isMedicationPointer && listsTypedName(group, queryStems))
          ? [group]
          : [];
      if (!requireSameResult) return [group];
      const rankedResults = group.results
        .map((result) => ({
          result,
          matchScore: medicationContextMatchScore(
            result,
            group.title,
            isMedicationPointer,
            positiveMedicationFacts,
            structuredFacts,
          ),
        }))
        .filter((entry) => entry.matchScore > 0)
        .toSorted(
          (left, right) =>
            right.matchScore - left.matchScore || right.result.finalScore - left.result.finalScore,
        )
        .map((entry) => entry.result);
      const firstResult = rankedResults[0];
      return firstResult
        ? [{ ...group, bestScore: firstResult.finalScore, results: rankedResults }]
        : [];
    }),
  };
}

function audiencePriority(ageGroups: readonly string[], audience: SearchAudience): number {
  const supportsChildren = ageGroups.some(
    (ageGroup) => ageGroup === 'children' || ageGroup === 'adolescents',
  );
  const supportsAdults = ageGroups.includes('adults');
  if (!supportsChildren && !supportsAdults) return 1;
  if (audience === 'children') return supportsChildren ? 2 : 0;
  return supportsAdults ? 2 : 0;
}

function audienceLabel(ageGroups: readonly string[]): string | undefined {
  const supportsChildren = ageGroups.some(
    (ageGroup) => ageGroup === 'children' || ageGroup === 'adolescents',
  );
  const supportsAdults = ageGroups.includes('adults');
  if (supportsChildren && supportsAdults) return 'Для детей и взрослых';
  if (supportsChildren) return 'Для детей';
  if (supportsAdults) return 'Для взрослых';
  return undefined;
}

interface SearchDocumentKindMetadata {
  readonly sourceType?: unknown;
  readonly documentKind?: unknown;
  readonly terminology?: unknown;
  readonly interactiveAssessmentId?: unknown;
  readonly calculationRequired?: unknown;
  readonly interactiveCalculatorId?: unknown;
  readonly catalogFamily?: unknown;
  readonly entityType?: unknown;
}

export function searchResultDocumentKind(
  document: Pick<MedicalDocumentSummary, 'sourceType' | 'metadata'>,
): SearchResultDocumentKind {
  const metadata = document.metadata as SearchDocumentKindMetadata | undefined;
  if (typeof metadata?.interactiveAssessmentId === 'string') return 'assessment';
  // A document is a calculator only when it names the calculator it opens. `calculationRequired`
  // says that the text is *about* a calculation (the WHO BMI table, the eGFR formulas): it is a
  // reference document, and «Калькулятор» on it opened a reference page (SRCH1, QA 10-14, «ИМТ»).
  if (typeof metadata?.interactiveCalculatorId === 'string') return 'calculator';
  if (document.sourceType === 'core_catalog_pointer') {
    if (metadata?.catalogFamily === 'medication') return 'medication';
    if (metadata?.catalogFamily === 'legal') return 'legal';
    if (metadata?.catalogFamily === 'clinical' && metadata.entityType === 'disease') {
      return 'clinical-recommendation';
    }
    return 'reference';
  }
  if (
    ['allmed_reference', 'official_drug_instruction', 'official_registry_summary'].includes(
      document.sourceType,
    )
  ) {
    return 'medication';
  }
  if (document.sourceType.startsWith('clinical_recommendation')) {
    return 'clinical-recommendation';
  }
  if (document.sourceType.startsWith('regulatory_act')) return 'legal';
  return 'reference';
}

/**
 * What a result's source is in words a reader knows (a guideline, an order, an ICD-10 entry, a
 * definition…), read from the document's source type and catalogue metadata.
 */
export function searchResultDocumentType(
  document: Pick<MedicalDocumentSummary, 'sourceType' | 'metadata'>,
): SearchResultDocumentType {
  if (isIcd11Document(document)) return 'icd11';
  const kind = searchResultDocumentKind(document);
  if (kind === 'legal') {
    const metadata = document.metadata as SearchDocumentKindMetadata | undefined;
    if (metadata?.documentKind === 'приказ') return 'order';
    return metadata?.documentKind === 'федеральный закон' ? 'law' : 'legal';
  }
  if (kind !== 'reference') return kind;
  const metadata = document.metadata as SearchDocumentKindMetadata | undefined;
  if (document.sourceType === 'rls_mkb_reference' || metadata?.sourceType === 'rls_mkb_reference') {
    return 'icd10';
  }
  if (metadata?.terminology || document.sourceType.startsWith('definition_reference')) {
    return 'definition';
  }
  return 'reference';
}

/**
 * True when the group's title carries a subject word of the query (not an audience word): the
 * disease or drug is the document's own topic, not a passing mention in a textbook.
 */
function titleNamesSubject(group: SearchResultGroup, subjectStems: readonly string[]): boolean {
  if (subjectStems.length === 0) return false;
  const title = normalizeSurfaceText(group.title);
  return subjectStems.some((stem) => hasWordPrefix(title, stem));
}

function subjectStemsOf(query: string): readonly string[] {
  return tokenize(query)
    .filter((token) => token.length >= 4 && !AUDIENCE_TERM.test(token))
    .map((token) => lightStemRussian(token))
    .filter((stem) => stem.length >= 4);
}

/**
 * Audience orders sources among subject matches. Only a source whose title names the subject
 * («Вирусные менингиты у детей») gains from a matching audience tag: a pediatric textbook that
 * merely mentions the word does not outrank the disease's own sources for it. A source that matched
 * only audience words follows every subject match.
 */
export function rankSearchGroupsByAudience(
  groups: readonly SearchResultGroup[],
  documents: readonly SearchDocumentDescriptor[],
  audience: SearchAudience | undefined,
  query?: string,
): readonly SearchResultGroup[] {
  const subjectStems = query ? subjectStemsOf(query) : [];
  const documentsById = new Map(documents.map((document) => [document.id, document]));
  const annotated = groups.map((group) => {
    const document = documentsById.get(group.documentId);
    const ageGroups = document?.ageGroups ?? group.ageGroups ?? [];
    const label = audienceLabel(ageGroups);
    return {
      ...group,
      ageGroups,
      ...(document
        ? {
            documentKind: searchResultDocumentKind(document),
            documentType: searchResultDocumentType(document),
          }
        : {}),
      title: label && !group.title.startsWith('Для ') ? `${label} · ${group.title}` : group.title,
    };
  });
  if (!audience) return annotated;

  // Audience decides order only among sources that match the subject; a source that matched
  // nothing but «ребёнка»/«детей» follows every subject match, whatever its age tag.
  const effectivePriority = (entry: { group: SearchResultGroup; titleSubject: boolean }) => {
    const priority = audiencePriority(entry.group.ageGroups ?? [], audience);
    return entry.titleSubject || subjectStems.length === 0 ? priority : Math.min(priority, 1);
  };
  return annotated
    .map((group, index) => ({
      group,
      index,
      audienceOnly: matchesOnlyAudience(group),
      titleSubject: titleNamesSubject(group, subjectStems),
    }))
    .toSorted((left, right) => {
      const subjectDifference = Number(left.audienceOnly) - Number(right.audienceOnly);
      const priorityDifference = effectivePriority(right) - effectivePriority(left);
      return subjectDifference || priorityDifference || left.index - right.index;
    })
    .map((entry) => entry.group);
}

function diagnosisSourcePriority(kind: SearchResultDocumentKind | undefined): number {
  if (kind === 'clinical-recommendation') return 0;
  if (kind === 'reference') return 1;
  return 2;
}

export function rankDiagnosisGroups(
  groups: readonly SearchResultGroup[],
): readonly SearchResultGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .toSorted(
      (left, right) =>
        diagnosisSourcePriority(left.group.documentKind) -
          diagnosisSourcePriority(right.group.documentKind) || left.index - right.index,
    )
    .map((entry) => entry.group);
}

/**
 * `clinical-recommendation` outranks `reference` only; every other kind is data (declared document
 * metadata via `searchResultDocumentKind`), never an id check.
 */
function clinicalCasePriority(kind: SearchResultDocumentKind | undefined): number | undefined {
  if (kind === 'clinical-recommendation') return 0;
  if (kind === 'reference') return 1;
  return undefined;
}

/**
 * A clinical-recommendation source answers a doctor's case-phrased question ("мужчина 60 лет
 * пневмония") better than an ICD/reference card that only names the same code — short reference
 * chunks otherwise win on lexical score alone (docs/research/search-kr-pointers-vs-mkb-2026-09.md).
 * This reorders only the clinical-recommendation/reference subsequence, in place, by document kind;
 * every other kind (medication, legal, calculator, assessment, ...) keeps the exact slot scoring and
 * audience ranking already gave it, so a named medication is never demoted by this pass. Gated on
 * the same age/sex signal `rankSearchGroupsByAudience` already uses, so a plain lookup/name query
 * without that context is untouched. With a `query`, a recommendation that matched only words a
 * synonym brought, and only one such word («ассоциированная» for «пневмония»; neither the subject, the
 * audience nor a code), and does not name the subject in its title, keeps its place.
 */
export function preferClinicalRecommendationForCaseQueries(
  groups: readonly SearchResultGroup[],
  query?: string,
): readonly SearchResultGroup[] {
  const subjectStems = query ? subjectStemsOf(query) : [];
  const matchedOnlySynonymWords = (group: SearchResultGroup): boolean => {
    if (titleNamesSubject(group, subjectStems)) return false;
    const words = group.results
      .flatMap((result) => result.matchedTerms)
      .map((term) => normalizeSurfaceText(term))
      .filter((term) => !AUDIENCE_TERM.test(term) && !NON_WORD_TERM.test(term));
    const distinct = new Set(words.map((word) => lightStemRussian(word)));
    return (
      words.length > 0 &&
      distinct.size === 1 &&
      !words.some((word) => subjectStems.some((s) => word.startsWith(s)))
    );
  };
  const relevantIndexes: number[] = [];
  groups.forEach((group, index) => {
    const priority = clinicalCasePriority(group.documentKind);
    if (priority === undefined) return;
    if (priority === 0 && subjectStems.length > 0 && matchedOnlySynonymWords(group)) return;
    relevantIndexes.push(index);
  });
  if (relevantIndexes.length < 2) return groups;

  const reordered = relevantIndexes
    .map((index) => groups[index])
    .toSorted(
      (left, right) =>
        (clinicalCasePriority(left?.documentKind) ?? 0) -
        (clinicalCasePriority(right?.documentKind) ?? 0),
    );
  const result = [...groups];
  relevantIndexes.forEach((index, position) => {
    const value = reordered[position];
    if (value) result[index] = value;
  });
  return result;
}

function strictLookupIdentityPriority(
  query: string,
  document: SearchDocumentDescriptor | undefined,
  scope: SearchScope,
): number {
  if (!document) return 0;
  const subject = normalizeSurfaceText(searchSubjectText(query)).trim();
  if (!subject) return 0;
  if (normalizeSurfaceText(document.title).trim() === subject) return 2;
  // In the «МКБ-11» section the typed code («BA41.0») leads the rubrics that only start with it, and
  // a card named exactly as typed («Астма», not «CA23 Астма, МКБ-11 (ВОЗ)») leads its sub-rubrics.
  if (scope === 'icd11' && isIcd11Document(document)) {
    const code = icd11TitleCode(document.title);
    if (code !== undefined && normalizeSurfaceText(code).trim() === subject) return 3;
    if (normalizeSurfaceText(icd11BareTitle(document.title)).trim() === subject) return 2;
  }
  const navigationAliases = document.metadata?.['navigationAliases'];
  if (
    Array.isArray(navigationAliases) &&
    navigationAliases.some(
      (alias) => typeof alias === 'string' && normalizeSurfaceText(alias).trim() === subject,
    )
  ) {
    return 1;
  }
  return 0;
}

function preserveStrictIdentities(
  groups: readonly SearchResultGroup[],
  query: string,
  documents: ReadonlyMap<string, SearchDocumentDescriptor>,
  scope: SearchScope,
): readonly SearchResultGroup[] {
  return groups
    .map((group, index) => ({
      group,
      index,
      priority: strictLookupIdentityPriority(query, documents.get(group.documentId), scope),
    }))
    .toSorted((left, right) => right.priority - left.priority || left.index - right.index)
    .map((entry) => entry.group);
}

/** Scopes without documents of the sources a doctor names (tools, personal notes). */
const SOURCE_NAME_EXCLUDED_SCOPES: ReadonlySet<SearchScope> = new Set([
  'personal',
  'calculators',
  'assessments',
]);

/**
 * Collections a doctor names like a source: a kind of document with its reader-facing name
 * («Клинические рекомендации», «МКБ-10», «МКБ-11»), taken from the labels result cards use.
 */
export const SOURCE_COLLECTIONS: readonly SourceCollection[] = [
  {
    id: 'clinical-recommendation',
    label: RESULT_TYPE_VISUALS['clinical-recommendation'].label,
    matches: (document) => searchResultDocumentType(document) === 'clinical-recommendation',
  },
  {
    id: 'icd10',
    label: RESULT_TYPE_VISUALS.icd10.label,
    // A catalogue pointer to an МКБ-10 card carries the code but not the source type.
    matches: (document) =>
      searchResultDocumentType(document) === 'icd10' ||
      typeof document.metadata?.['mkbCode'] === 'string',
  },
  {
    id: 'icd11',
    label: RESULT_TYPE_VISUALS.icd11.label,
    matches: (document) => isIcd11Document(document),
  },
  // The instruction modules of the state register; a result card calls such a text an instruction.
  {
    id: 'grls-instruction',
    label: 'ГРЛС',
    matches: (document) => document.sourceType === 'official_drug_instruction',
  },
];

function sourceScopeOf(
  intent: SourceNameIntent,
  inScope: ReadonlySet<string>,
  documents: readonly SearchDocumentDescriptor[],
): SourceScope {
  // A pointer and the installed document it stands for are one material.
  const materials = new Set<string>();
  for (const document of documents) {
    if (!inScope.has(document.id)) continue;
    const target = document.metadata?.['targetDocumentId'];
    materials.add(typeof target === 'string' ? target : document.id);
  }
  return {
    id: intent.id,
    label: intent.label,
    documentCount: materials.size,
    remainder: intent.remainder,
  };
}

/**
 * A UI-level core view that keeps the public MedicalCore contract intact while constraining
 * retrieval to the source family explicitly chosen by the clinician.
 *
 * Every scope uses the deterministic base core. Optional cloud generation is outside this contract
 * and receives documents only after an explicit user action.
 */
export class ScopedMedicalCore implements MedicalCore {
  public constructor(
    private readonly base: MedicalCore,
    private readonly scope: SearchScope,
    private readonly includedDocumentIds?: ReadonlySet<string>,
  ) {}

  public forScope(scope: SearchScope): ScopedMedicalCore {
    return new ScopedMedicalCore(this.base, scope);
  }

  /** Whether a document belongs to this section (and to its chosen subsection). */
  public acceptsDocument(
    document: Pick<MedicalDocumentSummary, 'id' | 'sourceType' | 'metadata'>,
  ): boolean {
    return (
      documentMatchesSearchScope(document, this.scope) &&
      (!this.includedDocumentIds || this.includedDocumentIds.has(document.id))
    );
  }

  public initialize(): Promise<Result<CoreStatus, LocalMedError>> {
    return this.base.initialize();
  }

  public getCapabilities(): Promise<Result<CoreCapabilities, LocalMedError>> {
    return this.base.getCapabilities();
  }

  public listDocuments(): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> {
    return this.base.listDocuments();
  }

  public listNavigationDocuments(
    projection?: 'lookup',
  ): Promise<Result<readonly MedicalDocumentSummary[], LocalMedError>> {
    return this.base.listNavigationDocuments
      ? this.base.listNavigationDocuments(projection)
      : this.base.listDocuments();
  }

  public listSearchDocuments(): Promise<
    Result<readonly SearchDocumentDescriptor[], LocalMedError>
  > {
    return this.base.listSearchDocuments
      ? this.base.listSearchDocuments()
      : this.base.listDocuments();
  }

  public analyzeQuery(request: AnalyzeQueryRequest): Promise<Result<QueryAnalysis, LocalMedError>> {
    return this.base.analyzeQuery(request);
  }

  public async search(request: SearchRequest): Promise<Result<SearchResponse, LocalMedError>> {
    if (
      request.quick &&
      (this.scope === 'all' || this.scope === 'diagnosis') &&
      !this.includedDocumentIds &&
      request.sourceNames !== true
    ) {
      const result = await this.base.search(request);
      if (!result.ok) return result;
      return {
        ok: true,
        value: refineResponseHighlights(
          await this.presentResponse(request, result.value, result.value.matchedDocuments ?? []),
        ),
      };
    }
    const documents = await this.listSearchDocuments();
    if (!documents.ok) return { ok: false, error: documents.error };

    const named = await this.searchNamedSource(request, documents.value);
    const result = named ?? (await this.searchScoped(request, documents.value));
    // The marks of a snippet are the typed words, whole (search-highlight.ts).
    return result.ok ? { ok: true, value: refineResponseHighlights(result.value) } : result;
  }

  /**
   * A query that starts or ends with the name of a source (derived from the documents' own
   * metadata, `source-names.ts`) is searched inside that source with the rest of the words; a bare
   * name lists the source instead. Undefined when the query names no source in this scope, or
   * when the words found nothing inside it: the typed query is then searched as usual.
   */
  private async searchNamedSource(
    request: SearchRequest,
    documents: readonly SearchDocumentDescriptor[],
  ): Promise<Result<SearchResponse, LocalMedError> | undefined> {
    if (request.sourceNames === false || request.analysisMode !== 'lookup') return undefined;
    if (SOURCE_NAME_EXCLUDED_SCOPES.has(this.scope)) return undefined;
    const intent = await detectSourceNameIntentSliced(
      request.query,
      await sourceCatalogOfSliced(documents, SOURCE_COLLECTIONS),
    );
    if (!intent) return undefined;
    const inScope = new Set(
      documents
        .filter(
          (document) =>
            intent.documentIds.has(document.id) &&
            documentMatchesSearchScope(document, this.scope) &&
            (!this.includedDocumentIds || this.includedDocumentIds.has(document.id)),
        )
        .map((document) => document.id),
    );
    if (inScope.size === 0) return undefined;
    const sourceScope = sourceScopeOf(intent, inScope, documents);
    // A bare name finds no text: the screen lists the source's documents.
    const result =
      intent.remainder === ''
        ? await this.listingResponse(request, documents, intent.exactName)
        : await this.searchScoped({ ...request, query: intent.remainder }, documents, inScope);
    if (!result.ok || (intent.remainder !== '' && result.value.groups.length === 0)) {
      return undefined;
    }
    return {
      ok: true,
      value: {
        ...result.value,
        // The typed text stays the query of the response: the screen matches it to the field.
        analysis: { ...result.value.analysis, originalQuery: request.query.trim() },
        sourceScope,
      },
    };
  }

  /**
   * The response of a query that lists documents instead of finding passages: no groups. A name
   * the query spells in full («МКБ-10») keeps the dictionary meanings an ordinary search finds for
   * it; a short form («КиМ») does not borrow the meanings of an unrelated abbreviation.
   */
  private async listingResponse(
    request: SearchRequest,
    documents: readonly SearchDocumentDescriptor[],
    keepMeanings: boolean,
  ): Promise<Result<SearchResponse, LocalMedError>> {
    if (keepMeanings) {
      const found = await this.searchScoped(request, documents);
      if (found.ok) return { ok: true, value: { ...found.value, groups: [] } };
    }
    const startedAt = performance.now();
    const analysis = await this.base.analyzeQuery({
      query: request.query,
      includeSuggestions: false,
    });
    if (!analysis.ok) return analysis;
    return {
      ok: true,
      value: {
        requestId: globalThis.crypto?.randomUUID?.() ?? `listing-${Date.now()}`,
        normalizedQuery: analysis.value.normalizedQuery,
        elapsedMs: performance.now() - startedAt,
        modeUsed: 'lexical',
        analysis: analysis.value,
        suggestions: [],
        groups: [],
        diagnostics: {
          ftsQuery: '',
          candidateCount: 0,
          aliasMatches: [],
          terms: [],
          branches: [],
          semantic: {
            status: 'disabled',
            requestedMode: 'lexical',
            profileId: null,
            candidateCount: 0,
            elapsedMs: 0,
            fallbackReason: null,
          },
        },
      },
    };
  }

  private async searchScoped(
    request: SearchRequest,
    documents: readonly SearchDocumentDescriptor[],
    /** Only these documents may answer: the documents of a named source. */
    restrictTo?: ReadonlySet<string>,
  ): Promise<Result<SearchResponse, LocalMedError>> {
    const sourceTypes = SOURCE_TYPES_BY_SCOPE[this.scope];
    let result: Result<SearchResponse, LocalMedError>;
    if (!sourceTypes && !restrictTo) {
      result = await this.base.search(request);
    } else {
      const availableDocumentIds = documents
        .filter(
          (document) =>
            documentMatchesSearchScope(document, this.scope) &&
            (!this.includedDocumentIds || this.includedDocumentIds.has(document.id)) &&
            (!restrictTo || restrictTo.has(document.id)),
        )
        .map((document) => document.id);
      const selectedDocumentIds = intersectDocumentIds(
        availableDocumentIds,
        request.filters.documentIds,
      );

      result = await this.base.search({
        ...request,
        filters: {
          ...request.filters,
          // An empty documentIds array means “no filter” in storage adapters, so use an impossible
          // sentinel when the requested source family is not installed.
          documentIds:
            selectedDocumentIds.length > 0 ? [...selectedDocumentIds] : [EMPTY_SCOPE_DOCUMENT_ID],
        },
      });
    }
    return result.ok
      ? { ok: true, value: await this.presentResponse(request, result.value, documents) }
      : result;
  }

  private async presentResponse(
    request: SearchRequest,
    response: SearchResponse,
    documents: readonly SearchDocumentDescriptor[],
  ): Promise<SearchResponse> {
    // Scopes without a source-type list (diagnosis) search the whole core: ICD-11 is dropped here.
    const withoutIcd11 =
      this.scope === 'all' || this.scope === 'icd11' ? response : dropIcd11Groups(response);

    const explicitMedicationResponse =
      this.scope === 'medications' ? keepExplicitMedicationMatches(withoutIcd11) : withoutIcd11;
    // Presentation only looks up the returned groups. Keep each ranking pass off the full catalog.
    const resultIds = new Set(explicitMedicationResponse.groups.map((group) => group.documentId));
    const resultDocuments = documents.filter((document) => resultIds.has(document.id));
    const scopedResponse = filterMedicationDocuments(
      explicitMedicationResponse,
      resultDocuments,
      this.scope,
    );
    const effectiveQuery = scopedResponse.queryCorrection?.correctedQuery ?? request.query;
    const requestedAudience = inferRequestedAudience(effectiveQuery);
    const audienceRanked = rankSearchGroupsByAudience(
      scopedResponse.groups,
      resultDocuments,
      requestedAudience,
      // Narrative cases and hybrid results keep the plain audience order; a lexical lookup names its subject.
      request.analysisMode === 'lookup' && scopedResponse.modeUsed === 'lexical'
        ? effectiveQuery
        : undefined,
    );
    const summaries = new Map(resultDocuments.map((document) => [document.id, document]));
    const ranked =
      this.scope === 'diagnosis'
        ? rankDiagnosisGroups(audienceRanked)
        : requestedAudience
          ? preferClinicalRecommendationForCaseQueries(audienceRanked, effectiveQuery)
          : audienceRanked;
    const strictIdentityRanked = preserveStrictIdentities(
      ranked,
      effectiveQuery,
      summaries,
      this.scope,
    );
    // Search descriptors are deliberately compact and omit the classification path. Resolve
    // parent rubrics from the same catalog when present, otherwise read only the matched leaf.
    const parentCodes = new Set(
      resultDocuments.flatMap((document) => {
        const parent = icdParentCode(document);
        return parent ? [parent] : [];
      }),
    );
    const rubricTitles = new Map<string, string>();
    if (parentCodes.size > 0) {
      for (const document of documents) {
        const code = icdRubricCode(document);
        if (code && parentCodes.has(code)) rubricTitles.set(code, document.title);
      }
    }
    return {
      ...scopedResponse,
      groups: await Promise.all(
        strictIdentityRanked.map(async (group) => {
          const document = summaries.get(group.documentId);
          const contentKind =
            document?.metadata?.['contentMode'] === 'module-pointer'
              ? 'pointer'
              : document?.sourceType.endsWith('_summary')
                ? 'summary'
                : 'full-text';
          const parent = icdParentCode(document);
          const rubric = parent ? rubricTitles.get(parent) : undefined;
          let title = icdResultTitle(group.title, document, rubric);
          if (parent && !rubric && title === group.title && this.base.getDocumentSummary) {
            const summary = await this.base.getDocumentSummary(group.documentId);
            if (summary.ok) title = icdResultTitle(group.title, summary.value);
          }
          return { ...group, title, contentKind };
        }),
      ),
    };
  }

  public get getDocumentSummary(): MedicalCore['getDocumentSummary'] {
    return this.base.getDocumentSummary?.bind(this.base);
  }

  public getDocument(documentId: string): Promise<Result<MedicalDocument, LocalMedError>> {
    return this.base.getDocument(documentId);
  }

  public getSection(sectionId: string): Promise<Result<MedicalSection, LocalMedError>> {
    return this.base.getSection(sectionId);
  }

  public getContext(
    chunkId: string,
    radius?: number,
  ): Promise<Result<ChunkContext, LocalMedError>> {
    return this.base.getContext(chunkId, radius);
  }

  public getSearchResultContext(
    result: Pick<
      SearchResult,
      'chunkId' | 'documentId' | 'sectionId' | 'anchor' | 'title' | 'sectionPath' | 'sectionType'
    >,
    radius?: number,
  ): Promise<Result<ChunkContext, LocalMedError>> {
    return this.base.getSearchResultContext(result, radius);
  }

  public ask(request: AskRequest): Promise<Result<AskResponse, LocalMedError>> {
    return this.base.ask(request);
  }

  public installContentPack(
    request: InstallContentPackRequest,
  ): Promise<Result<InstallContentPackResponse, LocalMedError>> {
    return this.base.installContentPack(request);
  }

  public async close(): Promise<void> {
    // The application owns the underlying cores. A short-lived scoped view must not close them.
  }
}
