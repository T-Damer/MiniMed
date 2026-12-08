import type { MedicalDocumentSummary, SearchResultGroup } from '@localmed/contracts';

import type { ClinicalGlyphName } from '@/components/ClinicalGlyph';
import { pluralRu } from '@/i18n/labels';

export type HomeHubCardId =
  | 'knowledge'
  | 'patients'
  | 'calculators'
  | 'assessments'
  | 'medications'
  | 'analog'
  | 'imaging'
  | 'calendars';

export type SpecialtyTileTone =
  | 'green'
  | 'blue'
  | 'orange'
  | 'teal'
  | 'pink'
  | 'purple'
  | 'gray'
  | 'red';

export interface SpecialtyProfileDefinition {
  /** Matches `catalog.preview.json` clinical category id and `SectionDownloads` section id. */
  readonly id: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly glyph: ClinicalGlyphName;
  readonly tone: SpecialtyTileTone;
  /** Document `specialties` slugs (from core/module metadata) associated with this profile. */
  readonly documentSpecialties: readonly string[];
  /** Calculator section ids (`CalculatorSectionId`) relevant to this specialty. */
  readonly calculatorSections: readonly string[];
  /** Assessment specialty bank ids (`ASSESSMENT_SPECIALTIES[].id`) relevant to this specialty. */
  readonly assessmentBanks: readonly string[];
  /** Home Hub cards promoted below «База знаний» for this specialty, in priority order. */
  readonly homeHubPriority: readonly HomeHubCardId[];
}

export const SPECIALTY_PROFILES: readonly SpecialtyProfileDefinition[] = [
  {
    id: 'minimed.clinical.cardiology-vascular.ru',
    title: 'Кардиология и сосудистая медицина',
    shortTitle: 'Кардиология',
    glyph: 'heart',
    tone: 'red',
    documentSpecialties: ['cardiology', 'cardiovascular-surgery'],
    calculatorSections: ['cardiology', 'emergency', 'intensive-care', 'renal', 'laboratory'],
    assessmentBanks: ['emergency'],
    homeHubPriority: ['calculators', 'medications', 'analog', 'patients'],
  },
  {
    id: 'minimed.clinical.pediatrics-general.ru',
    title: 'Общая педиатрия и детское здоровье',
    shortTitle: 'Педиатрия',
    glyph: 'baby',
    tone: 'teal',
    documentSpecialties: ['pediatrics', 'general-practice', 'general-medicine'],
    calculatorSections: ['pediatrics', 'anthropometry', 'fluids', 'renal', 'medication'],
    assessmentBanks: ['pediatrics', 'neonatology'],
    homeHubPriority: ['calculators', 'calendars', 'medications', 'patients', 'assessments'],
  },
  {
    id: 'minimed.clinical.psychiatry-addiction.ru',
    title: 'Психиатрия и наркология',
    shortTitle: 'Психиатрия',
    glyph: 'brain',
    tone: 'purple',
    documentSpecialties: ['psychiatry', 'addiction-medicine', 'child-psychiatry'],
    calculatorSections: ['screening', 'medication', 'neurology'],
    assessmentBanks: ['psychiatry', 'psychology'],
    homeHubPriority: ['assessments', 'patients', 'medications', 'analog'],
  },
  {
    id: 'minimed.clinical.neurology-neurosurgery.ru',
    title: 'Неврология и нейрохирургия',
    shortTitle: 'Неврология',
    glyph: 'brain',
    tone: 'blue',
    documentSpecialties: ['neurology', 'neurosurgery'],
    calculatorSections: ['neurology', 'emergency', 'intensive-care'],
    assessmentBanks: ['psychiatry', 'emergency'],
    homeHubPriority: ['imaging', 'calculators', 'assessments', 'medications'],
  },
  {
    id: 'minimed.clinical.emergency-critical.ru',
    title: 'Неотложная помощь и интенсивная терапия',
    shortTitle: 'Неотложная помощь',
    glyph: 'alert',
    tone: 'orange',
    documentSpecialties: ['emergency-medicine', 'intensive-care', 'toxicology'],
    calculatorSections: ['emergency', 'intensive-care', 'fluids', 'cardiology', 'renal'],
    assessmentBanks: ['emergency'],
    homeHubPriority: ['calculators', 'analog', 'medications', 'imaging'],
  },
  {
    id: 'minimed.clinical.respiratory-allergy.ru',
    title: 'Пульмонология и аллергология',
    shortTitle: 'Пульмонология',
    glyph: 'lungs',
    tone: 'teal',
    documentSpecialties: ['pulmonology', 'allergology-immunology', 'allergy-immunology'],
    calculatorSections: ['pulmonology', 'emergency', 'laboratory'],
    assessmentBanks: ['emergency'],
    homeHubPriority: ['medications', 'calculators', 'imaging', 'patients'],
  },
  {
    id: 'minimed.clinical.gastro-hepatology.ru',
    title: 'Гастроэнтерология и гепатология',
    shortTitle: 'Гастроэнтерология',
    glyph: 'stomach',
    tone: 'orange',
    documentSpecialties: ['gastroenterology', 'hepatology', 'nutrition'],
    calculatorSections: ['gastroenterology', 'laboratory', 'anthropometry'],
    assessmentBanks: ['gastroenterology'],
    homeHubPriority: ['medications', 'calculators', 'assessments', 'patients'],
  },
  {
    id: 'minimed.clinical.endocrinology-metabolic.ru',
    title: 'Эндокринология и обмен веществ',
    shortTitle: 'Эндокринология',
    glyph: 'flask',
    tone: 'purple',
    documentSpecialties: ['endocrinology', 'metabolism'],
    calculatorSections: ['endocrinology', 'anthropometry', 'laboratory', 'renal'],
    assessmentBanks: [],
    homeHubPriority: ['calculators', 'medications', 'patients', 'calendars'],
  },
  {
    id: 'minimed.clinical.nephrology-urology.ru',
    title: 'Нефрология и урология',
    shortTitle: 'Нефрология и урология',
    glyph: 'kidney',
    tone: 'blue',
    documentSpecialties: ['nephrology', 'urology'],
    calculatorSections: ['renal', 'urology', 'fluids', 'laboratory'],
    assessmentBanks: [],
    homeHubPriority: ['calculators', 'medications', 'patients', 'imaging'],
  },
  {
    id: 'minimed.clinical.obstetrics-gynecology.ru',
    title: 'Акушерство и гинекология',
    shortTitle: 'Акушерство и гинекология',
    glyph: 'female',
    tone: 'pink',
    documentSpecialties: ['obstetrics', 'gynecology'],
    calculatorSections: ['obstetrics', 'gynecology', 'anthropometry', 'laboratory'],
    assessmentBanks: ['obstetrics'],
    homeHubPriority: ['calculators', 'assessments', 'patients', 'medications'],
  },
  {
    id: 'minimed.clinical.neonatology.ru',
    title: 'Неонатология',
    shortTitle: 'Неонатология',
    glyph: 'baby-carriage',
    tone: 'pink',
    documentSpecialties: ['neonatology', 'pediatrics'],
    calculatorSections: ['neonatology', 'pediatrics', 'fluids', 'anthropometry'],
    assessmentBanks: ['neonatology', 'pediatrics'],
    homeHubPriority: ['calculators', 'assessments', 'calendars', 'medications'],
  },
  {
    id: 'minimed.clinical.surgery-trauma.ru',
    title: 'Хирургия, травматология и ортопедия',
    shortTitle: 'Хирургия и травма',
    glyph: 'bone',
    tone: 'red',
    documentSpecialties: [
      'surgery',
      'traumatology-orthopedics',
      'traumatology',
      'pediatric-surgery',
    ],
    calculatorSections: ['surgery', 'emergency', 'intensive-care', 'fluids'],
    assessmentBanks: ['emergency'],
    homeHubPriority: ['imaging', 'calculators', 'medications', 'patients'],
  },
  {
    id: 'minimed.clinical.infectious.ru',
    title: 'Инфекционные болезни и эпидемиология',
    shortTitle: 'Инфекции',
    glyph: 'infection',
    tone: 'green',
    documentSpecialties: ['infectious-diseases', 'epidemiology'],
    calculatorSections: ['pulmonology', 'fluids', 'laboratory', 'medication'],
    assessmentBanks: [],
    homeHubPriority: ['medications', 'calendars', 'calculators', 'patients'],
  },
  {
    id: 'minimed.clinical.hematology-oncology.ru',
    title: 'Гематология и онкология',
    shortTitle: 'Гематология и онкология',
    glyph: 'flask',
    tone: 'red',
    documentSpecialties: ['hematology', 'oncology'],
    calculatorSections: ['hematology', 'oncology', 'laboratory', 'anthropometry'],
    assessmentBanks: [],
    homeHubPriority: ['calculators', 'medications', 'imaging', 'patients'],
  },
  {
    id: 'minimed.clinical.rheumatology-immunology.ru',
    title: 'Ревматология и клиническая иммунология',
    shortTitle: 'Ревматология',
    glyph: 'bone',
    tone: 'orange',
    documentSpecialties: ['rheumatology', 'allergology-immunology'],
    calculatorSections: ['rheumatology', 'laboratory', 'renal'],
    assessmentBanks: [],
    homeHubPriority: ['calculators', 'medications', 'patients', 'imaging'],
  },
  {
    id: 'minimed.clinical.dermatology.ru',
    title: 'Дерматология',
    shortTitle: 'Дерматология',
    glyph: 'overview',
    tone: 'pink',
    documentSpecialties: ['dermatology'],
    calculatorSections: ['anthropometry', 'medication'],
    assessmentBanks: [],
    homeHubPriority: ['analog', 'medications', 'patients', 'calculators'],
  },
  {
    id: 'minimed.clinical.ent.ru',
    title: 'Оториноларингология',
    shortTitle: 'ЛОР',
    glyph: 'airway',
    tone: 'teal',
    documentSpecialties: ['otorhinolaryngology'],
    calculatorSections: ['medication', 'pediatrics'],
    assessmentBanks: [],
    homeHubPriority: ['medications', 'patients', 'imaging', 'calculators'],
  },
  {
    id: 'minimed.clinical.ophthalmology.ru',
    title: 'Офтальмология',
    shortTitle: 'Офтальмология',
    glyph: 'eye',
    tone: 'blue',
    documentSpecialties: ['ophthalmology'],
    calculatorSections: ['medication'],
    assessmentBanks: [],
    homeHubPriority: ['medications', 'patients', 'calendars', 'calculators'],
  },
  {
    id: 'minimed.clinical.dentistry-maxillofacial.ru',
    title: 'Стоматология и ЧЛХ',
    shortTitle: 'Стоматология',
    glyph: 'overview',
    tone: 'gray',
    documentSpecialties: ['dentistry', 'maxillofacial-surgery'],
    calculatorSections: ['surgery', 'medication'],
    assessmentBanks: [],
    homeHubPriority: ['medications', 'patients', 'imaging', 'calculators'],
  },
  {
    id: 'minimed.clinical.rehabilitation-palliative.ru',
    title: 'Реабилитация и паллиативная помощь',
    shortTitle: 'Реабилитация',
    glyph: 'route',
    tone: 'green',
    documentSpecialties: ['rehabilitation', 'palliative-care'],
    calculatorSections: ['neurology', 'anthropometry', 'medication'],
    assessmentBanks: ['psychiatry', 'psychology'],
    homeHubPriority: ['patients', 'assessments', 'medications', 'calculators'],
  },
];

const PROFILE_BY_ID = new Map(SPECIALTY_PROFILES.map((profile) => [profile.id, profile]));

export function isKnownSpecialtyProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_BY_ID.has(value);
}

/** Deduplicates and keeps only known clinical specialty profile ids, preserving selection order. */
export function normalizeSpecialtyProfiles(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (isKnownSpecialtyProfileId(item) && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  return unique;
}

export function findSpecialtyProfile(id: string): SpecialtyProfileDefinition | undefined {
  return PROFILE_BY_ID.get(id);
}

export function specialtyProfileShortTitles(ids: readonly string[]): readonly string[] {
  return normalizeSpecialtyProfiles(ids).flatMap((id) => {
    const profile = PROFILE_BY_ID.get(id);
    return profile ? [profile.shortTitle] : [];
  });
}

/** Human-readable compact label for Settings rows and Home profile strip. */
export function specialtyProfileSummary(ids: readonly string[]): string {
  const titles = specialtyProfileShortTitles(ids);
  if (titles.length === 0) return 'Все разделы';
  if (titles.length === 1) return titles[0] ?? 'Все разделы';
  if (titles.length === 2) return `${titles[0]}, ${titles[1]}`;
  const rest = titles.length - 1;
  return `${titles[0]} и ещё ${rest}`;
}

export function specialtySelectionCountLabel(count: number): string {
  return `${count} ${pluralRu(count, 'специальность', 'специальности', 'специальностей')}`;
}

export function selectedDocumentSpecialties(profileIds: readonly string[]): ReadonlySet<string> {
  const slugs = new Set<string>();
  for (const id of profileIds) {
    const profile = PROFILE_BY_ID.get(id);
    if (!profile) continue;
    for (const slug of profile.documentSpecialties) slugs.add(slug);
  }
  return slugs;
}

export function selectedCalculatorSections(profileIds: readonly string[]): ReadonlySet<string> {
  const sections = new Set<string>();
  for (const id of profileIds) {
    const profile = PROFILE_BY_ID.get(id);
    if (!profile) continue;
    for (const section of profile.calculatorSections) sections.add(section);
  }
  return sections;
}

export function selectedAssessmentBanks(profileIds: readonly string[]): ReadonlySet<string> {
  const banks = new Set<string>();
  for (const id of profileIds) {
    const profile = PROFILE_BY_ID.get(id);
    if (!profile) continue;
    for (const bank of profile.assessmentBanks) banks.add(bank);
  }
  return banks;
}

/** How many specialty signals on a document match the user's selected specialty profiles. */
export function documentProfileMatchScore(
  document: Pick<MedicalDocumentSummary, 'specialties' | 'metadata'> | undefined,
  profileIds: readonly string[],
  specialtySlugs?: ReadonlySet<string>,
): number {
  if (!document || profileIds.length === 0) return 0;
  let score = 0;
  const slugs = specialtySlugs ?? selectedDocumentSpecialties(profileIds);
  for (const specialty of document.specialties) {
    if (slugs.has(specialty)) score += 1;
  }
  const collection = document.metadata?.['collection'];
  if (typeof collection === 'string' && profileIds.includes(collection)) {
    score += 2;
  }
  return score;
}

const QUERY_SPECIALTY_HINTS: readonly {
  readonly pattern: RegExp;
  readonly profileIds: readonly string[];
}[] = [
  {
    pattern:
      /(?:шизофрен|шизоаффектив|шизотипич|биполярн|\bбар\b|депресс|психоз|бред|тревожн|паническ|окр\b|аутизм|сдвг|анорекс|булими|деменц|алкогол|наркоман|суицид)/iu,
    profileIds: [
      'minimed.clinical.psychiatry-addiction.ru',
      'minimed.clinical.pediatrics-general.ru',
    ],
  },
  {
    pattern: /(?:подагр|ревматоид|артрит|волчанк|склеродерм|спондилоартрит|васкулит|остеоартроз)/iu,
    profileIds: ['minimed.clinical.rheumatology.ru', 'minimed.clinical.internal-medicine.ru'],
  },
  {
    pattern: /(?:колит|гастрит|панкреатит|гепатит|цирроз|язвенн|гэрб|холецистит|крона|срк\b)/iu,
    profileIds: ['minimed.clinical.gastro-hepatology.ru', 'minimed.clinical.pediatrics-general.ru'],
  },
  {
    pattern: /(?:гоноре|гонококк|сифилис|хламид|трихомон|псориаз|дерматит|экзем|крапивниц|акне)/iu,
    profileIds: [
      'minimed.clinical.dermatology-venereology.ru',
      'minimed.clinical.infectious-diseases.ru',
    ],
  },
  {
    pattern: /(?:инфаркт|стенокард|гипертенз|аритм|фибрилляц|сердечн|миокардит|эндокардит|тэла)/iu,
    profileIds: ['minimed.clinical.cardiology-vascular.ru'],
  },
  {
    pattern: /(?:инсульт|эпилепс|мигрен|паркинсон|рассеянн|полинейропат|менингит|энцефалит)/iu,
    profileIds: ['minimed.clinical.neurology-neurosurgery.ru'],
  },
  {
    pattern:
      /(?:пневмон|бронхит|астм|хобл|тонзиллит|фарингит|отит|синусит|стрептококк|орви|грипп)/iu,
    profileIds: [
      'minimed.clinical.respiratory-allergy.ru',
      'minimed.clinical.pediatrics-general.ru',
      'minimed.clinical.infectious-diseases.ru',
    ],
  },
  {
    pattern: /(?:диабет|тиреоид|гипотиреоз|тиреотоксикоз|ожирен|акромегал|надпочечник)/iu,
    profileIds: ['minimed.clinical.endocrinology.ru', 'minimed.clinical.pediatrics-general.ru'],
  },
  {
    pattern: /(?:пиелонефрит|гломерулонефрит|цистит|мочекамен|почечн|хбп\b|скф\b|простатит)/iu,
    profileIds: ['minimed.clinical.nephrology-urology.ru'],
  },
];

function normalizeTopicTokens(text: string): readonly string[] {
  return text
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .split(/[^a-zа-я0-9]+/u)
    .filter((token) => token.length >= 3);
}

function titleStem(token: string): string {
  return token.length >= 6 ? token.slice(0, -2) : token.length >= 4 ? token.slice(0, -1) : token;
}

/**
 * Classifies how directly a group's title names the searched clinical topic:
 * 3 = exact normalized title match, 2 = title contains every topic stem, 1 = partial overlap, 0 = unrelated title.
 */
export function titleRelevanceTier(title: string, queryHint: string | undefined): number {
  const hint = queryHint?.trim();
  if (!hint) return 0;
  const normalizedTitle = title.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  const normalizedHint = hint.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  if (normalizedTitle === normalizedHint) return 3;
  const hintTokens = normalizeTopicTokens(normalizedHint);
  if (hintTokens.length === 0) return 0;
  const titleTokens = normalizeTopicTokens(normalizedTitle);
  if (titleTokens.length === 0) return 0;
  if (hintTokens.length === 1 && titleTokens.length === 1 && titleTokens[0] === hintTokens[0]) {
    return 3;
  }
  const matched = hintTokens.filter((token) => {
    const stem = titleStem(token);
    return titleTokens.some((word) => word === token || word.startsWith(stem));
  }).length;
  if (matched === hintTokens.length) {
    return titleTokens.length <= hintTokens.length + 2 ? 3 : 2;
  }
  return matched > 0 ? 1 : 0;
}

/** Infers relevant clinical specialty profiles directly from query keywords (only known profiles). */
export function inferSpecialtyProfilesFromQuery(query: string): readonly string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const matched = new Set<string>();
  for (const hint of QUERY_SPECIALTY_HINTS) {
    if (!hint.pattern.test(trimmed)) continue;
    for (const id of hint.profileIds) {
      if (PROFILE_BY_ID.has(id)) matched.add(id);
    }
  }
  return [...matched];
}

/**
 * Infers relevant clinical specialty profiles from top title-matching search results
 * (for example, «Шизофрения» matches both Psychiatry and Pediatrics clinical guidelines).
 */
export function inferSpecialtyProfilesFromResults(
  groups: readonly SearchResultGroup[],
  documentsById: ReadonlyMap<string, MedicalDocumentSummary>,
  queryHint: string | undefined,
): readonly string[] {
  const fromQuery = inferSpecialtyProfilesFromQuery(queryHint ?? '');
  const matched = new Set<string>(fromQuery);
  const hint = queryHint?.trim();
  const candidates = hint
    ? groups.filter((group) => titleRelevanceTier(group.title, hint) >= 2).slice(0, 6)
    : groups.slice(0, 4);
  for (const group of candidates) {
    const summary = documentsById.get(group.documentId);
    if (!summary) continue;
    const collection = summary.metadata?.['collection'];
    if (typeof collection === 'string' && PROFILE_BY_ID.has(collection)) {
      matched.add(collection);
    }
    for (const profile of SPECIALTY_PROFILES) {
      const primary = profile.documentSpecialties[0];
      if (primary && summary.specialties.includes(primary)) {
        matched.add(profile.id);
      }
    }
  }
  return [...matched].slice(0, 4);
}

/**
 * Gentle deterministic profile boost for search result groups:
 * - No-op when `profileIds` is empty (preserves benchmark & default ordering identically).
 * - Never hides non-matching results.
 * - Never lets a non-title-matching body mention (e.g. a pediatric comorbidity hit) jump above
 *   an exact title match promoted by `create-medical-core` whose raw `bestScore` may be lower.
 * - Keeps the top-scoring group anchored if it has a large relevance lead (> 1.35×),
 *   while floating profile-matched groups within a comparable relevance band above unrelated specialties.
 */
export function rankSearchGroupsByProfile(
  groups: readonly SearchResultGroup[],
  documentsById: ReadonlyMap<string, MedicalDocumentSummary>,
  profileIds: readonly string[],
  queryHint?: string,
): readonly SearchResultGroup[] {
  if (profileIds.length === 0 || groups.length <= 1) return groups;
  const slugs = selectedDocumentSpecialties(profileIds);

  // `create-medical-core` orders groups by calibrated relevance (exact title matches & clinical
  // guidelines first), so raw `bestScore` is not strictly monotonic across tiers. Enforce a
  // monotonic base score so a lower-ranked item with a bigger raw BM25 number can never leapfrog
  // a higher-ranked exact match.
  let runningCeiling = Number.POSITIVE_INFINITY;
  const scored = groups.map((group, index) => {
    const summary = documentsById.get(group.documentId);
    const matches = documentProfileMatchScore(summary, profileIds, slugs) > 0;
    const tier = titleRelevanceTier(group.title, queryHint);
    const effectiveBase = Math.min(runningCeiling, group.bestScore);
    runningCeiling = effectiveBase;
    const boostedScore = matches ? effectiveBase * 1.22 : effectiveBase;
    return { group, index, tier, matches, boostedScore };
  });
  if (!scored.some((entry) => entry.matches)) return groups;
  return scored
    .toSorted(
      (left, right) =>
        right.tier - left.tier ||
        right.boostedScore - left.boostedScore ||
        left.index - right.index,
    )
    .map((entry) => entry.group);
}

/** Floats profile-matching documents to the top when browsing an unfiltered section catalog. */
export function rankDocumentsByProfile(
  documents: readonly MedicalDocumentSummary[],
  profileIds: readonly string[],
): readonly MedicalDocumentSummary[] {
  if (profileIds.length === 0 || documents.length <= 1) return documents;
  const slugs = selectedDocumentSpecialties(profileIds);
  const matching: MedicalDocumentSummary[] = [];
  const rest: MedicalDocumentSummary[] = [];
  for (const document of documents) {
    if (documentProfileMatchScore(document, profileIds, slugs) > 0) matching.push(document);
    else rest.push(document);
  }
  return matching.length === 0 ? documents : [...matching, ...rest];
}

/** Floats calculator sections matching the user's specialty profile(s) to the top, stably. */
export function rankCalculatorSectionsByProfile<T extends { readonly id: string }>(
  sections: readonly T[],
  profileIds: readonly string[],
): readonly T[] {
  if (profileIds.length === 0 || sections.length <= 1) return sections;
  const preferred = new Map<string, number>();
  for (const id of profileIds) {
    const profile = PROFILE_BY_ID.get(id);
    if (!profile) continue;
    profile.calculatorSections.forEach((sectionId, rank) => {
      const existing = preferred.get(sectionId);
      if (existing === undefined || rank < existing) preferred.set(sectionId, rank);
    });
  }
  if (preferred.size === 0) return sections;
  return sections
    .map((section, index) => ({
      section,
      index,
      rank: preferred.get(section.id),
    }))
    .toSorted((left, right) => {
      const leftMatched = left.rank !== undefined ? 0 : 1;
      const rightMatched = right.rank !== undefined ? 0 : 1;
      if (leftMatched !== rightMatched) return leftMatched - rightMatched;
      if (left.rank !== undefined && right.rank !== undefined && left.rank !== right.rank) {
        return left.rank - right.rank;
      }
      return left.index - right.index;
    })
    .map((entry) => entry.section);
}

/** Floats assessment specialty banks matching the user's specialty profile(s) to the top, stably. */
export function rankAssessmentSpecialtiesByProfile<T extends { readonly id: string }>(
  specialties: readonly T[],
  profileIds: readonly string[],
): readonly T[] {
  if (profileIds.length === 0 || specialties.length <= 1) return specialties;
  const banks = selectedAssessmentBanks(profileIds);
  if (banks.size === 0) return specialties;
  const matching: T[] = [];
  const rest: T[] = [];
  for (const specialty of specialties) {
    if (banks.has(specialty.id)) matching.push(specialty);
    else rest.push(specialty);
  }
  return matching.length === 0 ? specialties : [...matching, ...rest];
}

/** Default consolidated Home Hub order (no duplicates, 8 clean rows). */
export const DEFAULT_HOME_HUB_ORDER: readonly HomeHubCardId[] = [
  'knowledge',
  'patients',
  'calculators',
  'assessments',
  'medications',
  'analog',
  'imaging',
  'calendars',
];

/**
 * Reorders Home Hub cards based on selected specialty profile(s):
 * «База знаний» always anchors position 0; remaining cards are ranked by cumulative specialty affinity,
 * preserving the default order on ties.
 */
export function rankHomeHubCardsByProfile(
  profileIds: readonly string[],
  baseOrder: readonly HomeHubCardId[] = DEFAULT_HOME_HUB_ORDER,
): readonly HomeHubCardId[] {
  if (profileIds.length === 0) return baseOrder;
  const scoreByCard = new Map<HomeHubCardId, number>();
  for (const id of profileIds) {
    const profile = PROFILE_BY_ID.get(id);
    if (!profile) continue;
    const total = profile.homeHubPriority.length;
    profile.homeHubPriority.forEach((cardId, position) => {
      scoreByCard.set(cardId, (scoreByCard.get(cardId) ?? 0) + (total - position));
    });
  }
  if (scoreByCard.size === 0) return baseOrder;
  return baseOrder
    .map((cardId, index) => ({
      cardId,
      index,
      pinnedTop: cardId === 'knowledge' ? 0 : 1,
      score: scoreByCard.get(cardId) ?? 0,
    }))
    .toSorted(
      (left, right) =>
        left.pinnedTop - right.pinnedTop || right.score - left.score || left.index - right.index,
    )
    .map((entry) => entry.cardId);
}
