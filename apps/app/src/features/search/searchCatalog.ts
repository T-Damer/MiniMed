import {
  anyAgeScope,
  type ContentModuleCatalogEntry,
  type MedicalDocumentSummary,
  type ToolAgeScope,
} from '@localmed/contracts';
import { createTimeSlicer } from '@localmed/search-lexical';
import type { AppGlyphName } from '@/components/AppGlyph';
import { infectionResults } from '@/features/antimicrobial-spectrum/lookup';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import {
  ASSESSMENT_SPECIALTIES,
  getAssessmentCatalog,
} from '@/features/assessments/assessment-catalog';
import {
  assessmentPath,
  userQuestionnaireNewPath,
} from '@/features/assessments/assessment-routing';
import { CALCULATOR_SECTIONS } from '@/features/calculators/calculator-packs';
import { getCalculatorRegistry } from '@/features/calculators/calculator-registry';
import { userCalculatorNewPath } from '@/features/calculators/user-calculator/user-calculator-routing';
import { DRUG_COMPARISON_TOOL } from '@/features/drug-comparison/drug-comparison-tool';
import { DRUG_INTERACTION_TOOL } from '@/features/drug-interactions/drug-interaction-tool';
import { FORM_AGE_SCOPE, listFormSearchTools } from '@/features/forms/form-search-tools';
import {
  medicationDocumentGroups,
  medicationGroupLabel,
} from '@/features/medications/medicationGroups';
import { isModuleReleasedWith } from '@/features/modules/local-packaged-modules';
import { loadedModuleCatalog } from '@/features/modules/module-catalog-state';
import { PRESCRIPTION_TOOL } from '@/features/prescription/prescription-tool';
import { PSY_STATUS_TOOL } from '@/features/psy-status/psy-status-tool';
import {
  documentMatchesConditionGroup,
  documentMatchesSearchScope,
  type SearchResultDocumentKind,
  type SearchScope,
  searchResultDocumentKind,
} from '@/features/search/ScopedMedicalCore';
import { filterByAge, type ToolAgeFilter } from '@/features/tools/tool-age-filter';
import { VACCINATION_TOOL } from '@/features/vaccination/vaccination-tool';
import { specialtyLabel } from '@/i18n/labels';
import { getExperimentalModulesEnabled } from '@/state/app-preferences';
import { prepareFuzzyQueryScore } from '@/state/fuzzy-text';

/** Russian one / few / many forms of what a section's count counts. */
export type CountNounForms = readonly [one: string, few: string, many: string];

export const SEARCH_SECTIONS: readonly {
  id: SearchScope;
  label: string;
  icon: AppGlyphName;
  /** What the section's number counts; sections without it are not listed on the home screen. */
  countNoun?: CountNounForms;
}[] = [
  { id: 'all', label: 'Все источники', icon: 'books' },
  { id: 'personal', label: 'Ваши источники', icon: 'folder-open' },
  {
    id: 'conditions',
    label: 'МКБ, симптомы и состояния',
    icon: 'notes',
    // ICD codes, reference articles and symptoms together: one noun would misname most of them.
    countNoun: ['запись', 'записи', 'записей'],
  },
  {
    id: 'icd11',
    label: 'МКБ-11',
    icon: 'list-dashes',
    // Chapters, blocks and code cards of the classification: not diseases, not documents.
    countNoun: ['запись', 'записи', 'записей'],
  },
  {
    id: 'guidelines',
    label: 'Клинические рекомендации',
    icon: 'book-open',
    countNoun: ['рекомендация', 'рекомендации', 'рекомендаций'],
  },
  {
    id: 'medications',
    label: 'Препараты',
    icon: 'prescription',
    // The web catalog counts ESKLP entries per active substance (INN), not trade products.
    countNoun: ['действующее вещество', 'действующих вещества', 'действующих веществ'],
  },
  {
    id: 'legal',
    label: 'Нормативные документы',
    icon: 'scales',
    countNoun: ['документ', 'документа', 'документов'],
  },
  {
    id: 'assessments',
    label: 'Опросники',
    icon: 'list-checks',
    countNoun: ['опросник', 'опросника', 'опросников'],
  },
  {
    id: 'calculators',
    label: 'Калькуляторы',
    icon: 'calculator',
    countNoun: ['калькулятор', 'калькулятора', 'калькуляторов'],
  },
  { id: 'diagnosis', label: 'Клинический разбор', icon: 'brain' },
];

export const CONDITION_GROUPS = [
  { id: 'kind:icd', label: 'Коды и рубрики МКБ' },
  { id: 'kind:symptom', label: 'Симптомы' },
  { id: 'kind:condition', label: 'Состояния' },
  { id: 'kind:syndrome', label: 'Синдромы' },
  { id: 'kind:disease', label: 'Заболевания' },
] as const;

export interface SearchCatalogTool {
  readonly id: string;
  readonly icon: AppGlyphName;
  readonly scope: 'assessments' | 'calculators';
  readonly title: string;
  readonly description: string;
  readonly aliases: readonly string[];
  readonly group: string;
  readonly href: string;
  /** Who the tool is for; the list filter and the card badge read it. */
  readonly ageScope: ToolAgeScope;
  /** An action card that starts making a tool of one's own: it is no tool for a patient, so it has no age badge. */
  readonly createsNew?: true;
}
/** An app route is searchable without adding it to clinical tool inventories or counts. */
export type SearchCatalogResult =
  | SearchCatalogTool
  | (Omit<SearchCatalogTool, 'scope'> & {
      readonly scope: 'app';
      /** A query result without an entry in the persistent quick-tool catalog. */
      readonly transient?: true;
    });

export const SETTINGS_SEARCH_RESULT: SearchCatalogResult = {
  id: 'minimed.app.settings',
  scope: 'app',
  icon: 'system',
  title: 'Настройки',
  description: 'Параметры приложения',
  aliases: ['параметры', 'обновления', 'загрузки', 'тема'],
  group: '',
  href: '#/settings',
  ageScope: anyAgeScope('Функция приложения не зависит от возраста пациента.'),
};

export const FLASHCARDS_SEARCH_RESULT: SearchCatalogResult = {
  id: 'minimed.app.medication-flashcards',
  scope: 'app',
  icon: 'brain',
  title: 'Карточки препаратов',
  description: 'Повторение и заучивание препаратов',
  aliases: ['карточки', 'заучивание', 'обучение', 'тренажер', 'флешкарты'],
  group: '',
  href: '#/modules/documents/medications/flashcards',
  ageScope: anyAgeScope('Функция приложения не зависит от возраста пациента.'),
};

export function searchCatalogTools(): readonly SearchCatalogTool[] {
  return [
    ...getAssessmentCatalog().map(
      (entry): SearchCatalogTool => ({
        id: entry.id,
        scope: 'assessments',
        icon: 'list-checks',
        title: entry.title,
        description: entry.description,
        aliases: entry.aliases,
        group: entry.bankId,
        href: assessmentPath(entry.bankId, entry.slug),
        ageScope: entry.ageScope,
      }),
    ),
    ...getCalculatorRegistry().flatMap((entry): SearchCatalogTool[] =>
      entry.state === 'available'
        ? [
            {
              id: entry.id,
              scope: 'calculators',
              icon: 'calculator',
              title: entry.title,
              description: entry.summary,
              aliases: entry.aliases,
              group: entry.category,
              href: `#/calculators/${encodeURIComponent(entry.slug)}`,
              ageScope: entry.ageScope,
            },
          ]
        : [],
    ),
    // App-level reference tool: listed with the calculators, which already hold the other
    // working tools (ECG caliper, unit conversion).
    {
      id: VACCINATION_TOOL.id,
      scope: 'calculators',
      icon: VACCINATION_TOOL.icon,
      title: VACCINATION_TOOL.title,
      description: VACCINATION_TOOL.description,
      aliases: VACCINATION_TOOL.aliases,
      group: 'pediatrics',
      href: VACCINATION_TOOL.href,
      ageScope: VACCINATION_TOOL.ageScope,
    },
    // Search over the instruction texts of the drug modules, listed with the other working tools.
    {
      id: DRUG_INTERACTION_TOOL.id,
      scope: 'calculators',
      icon: DRUG_INTERACTION_TOOL.icon,
      title: DRUG_INTERACTION_TOOL.title,
      description: DRUG_INTERACTION_TOOL.description,
      aliases: DRUG_INTERACTION_TOOL.aliases,
      group: 'medication',
      href: DRUG_INTERACTION_TOOL.href,
      ageScope: DRUG_INTERACTION_TOOL.ageScope,
    },
    { ...SPECTRUM_TOOL, scope: 'calculators', group: 'medication' },
    // The same drugs side by side: registry rows and quoted instruction sections.
    {
      id: DRUG_COMPARISON_TOOL.id,
      scope: 'calculators',
      icon: DRUG_COMPARISON_TOOL.icon,
      title: DRUG_COMPARISON_TOOL.title,
      description: DRUG_COMPARISON_TOOL.description,
      aliases: DRUG_COMPARISON_TOOL.aliases,
      group: 'medication',
      href: DRUG_COMPARISON_TOOL.href,
      ageScope: DRUG_COMPARISON_TOOL.ageScope,
    },
    // A prescription computed from the official instruction, printed on the official blank.
    {
      id: PRESCRIPTION_TOOL.id,
      scope: 'calculators',
      icon: PRESCRIPTION_TOOL.icon,
      title: PRESCRIPTION_TOOL.title,
      description: PRESCRIPTION_TOOL.description,
      aliases: PRESCRIPTION_TOOL.aliases,
      group: 'medication',
      href: PRESCRIPTION_TOOL.href,
      ageScope: PRESCRIPTION_TOOL.ageScope,
    },
    // The psychiatric status constructor, filled by hand or from a recorded conversation.
    {
      id: PSY_STATUS_TOOL.id,
      scope: 'calculators',
      icon: PSY_STATUS_TOOL.icon,
      title: PSY_STATUS_TOOL.title,
      description: PSY_STATUS_TOOL.description,
      aliases: PSY_STATUS_TOOL.aliases,
      group: 'psychiatry',
      href: PSY_STATUS_TOOL.href,
      ageScope: PSY_STATUS_TOOL.ageScope,
    },
  ];
}
/**
 * Official forms as tool cards. Found by number or name when a query is typed in «Все источники»;
 * they are not part of the calculator and questionnaire sections and their counts.
 */
export function formCatalogTools(): readonly SearchCatalogTool[] {
  return listFormSearchTools().map(
    (form): SearchCatalogTool => ({
      id: form.id,
      scope: 'calculators',
      icon: 'file-text',
      title: form.title,
      description: form.description,
      aliases: form.aliases,
      group: 'forms',
      href: form.href,
      ageScope: FORM_AGE_SCOPE,
    }),
  );
}
export const CUSTOM_QUESTIONNAIRE: SearchCatalogTool = {
  id: 'create-custom-questionnaire',
  icon: 'plus',
  scope: 'assessments',
  title: 'Создать свой опросник',
  description: 'Составьте собственный опросник с вопросами и вариантами ответов.',
  aliases: ['создать свое', 'мой опросник', 'новый', 'конструктор'],
  group: '',
  href: userQuestionnaireNewPath(),
  ageScope: anyAgeScope('Создание своего инструмента: возраст не применим.'),
  createsNew: true,
};
export const CUSTOM_CALCULATOR: SearchCatalogTool = {
  id: 'create-custom-calculator',
  icon: 'plus',
  scope: 'calculators',
  title: 'Создать свой калькулятор',
  description: 'Составьте собственный калькулятор: входные данные, формула и диапазоны результата.',
  aliases: ['создать свое', 'мой калькулятор', 'новый', 'конструктор', 'формула'],
  group: '',
  href: userCalculatorNewPath(),
  ageScope: anyAgeScope('Создание своего инструмента: возраст не применим.'),
  createsNew: true,
};
// The source catalog combines obstetrics and gynecology under one specialty.
export function unifiedSearchSpecialty(group: string): string {
  return group === 'obstetrics' ? 'gynecology' : group;
}

function toolGroupLabel(entry: SearchCatalogTool): string {
  const sections = entry.scope === 'assessments' ? ASSESSMENT_SPECIALTIES : CALCULATOR_SECTIONS;
  return (
    sections.find((section) => section.id === entry.group)?.title ?? specialtyLabel(entry.group)
  );
}

export function matchingCatalogTools(
  rows: readonly SearchCatalogTool[],
  scope: SearchScope,
  group: string | undefined,
  query: string,
  ageFilter: ToolAgeFilter = 'all',
): readonly SearchCatalogResult[] {
  return [...matchingCatalogToolSteps(rows, scope, group, query, ageFilter)].filter(
    (entry): entry is SearchCatalogResult => entry !== undefined,
  );
}

export async function matchingCatalogToolsSliced(
  rows: readonly SearchCatalogTool[],
  scope: SearchScope,
  group: string | undefined,
  query: string,
  signal: AbortSignal,
): Promise<readonly SearchCatalogResult[]> {
  const result: SearchCatalogResult[] = [];
  const slice = createTimeSlicer();
  for (const entry of matchingCatalogToolSteps(rows, scope, group, query, 'all')) {
    if (signal.aborted) return [];
    if (entry) result.push(entry);
    const due = slice();
    if (due) await due;
  }
  return result;
}

function* matchingCatalogToolSteps(
  rows: readonly SearchCatalogTool[],
  scope: SearchScope,
  group: string | undefined,
  query: string,
  ageFilter: ToolAgeFilter,
): Generator<SearchCatalogResult | undefined> {
  // The «create your own» card is an action, not a tool for a patient: no age filter hides it.
  const searching = scope === 'all' && query.trim() !== '';
  if (
    (searching || scope === 'conditions' || scope === 'diagnosis') &&
    !group &&
    ageFilter === 'all'
  )
    yield* infectionResults(query);
  if (searching && !group && toolNamesQuery(SETTINGS_SEARCH_RESULT, query))
    yield SETTINGS_SEARCH_RESULT;
  if (searching && !group && toolNamesQuery(FLASHCARDS_SEARCH_RESULT, query))
    yield FLASHCARDS_SEARCH_RESULT;
  const custom = [
    ...(scope === 'assessments' || searching ? [CUSTOM_QUESTIONNAIRE] : []),
    ...(scope === 'calculators' || searching ? [CUSTOM_CALCULATOR] : []),
  ];
  const candidates = [
    ...custom,
    ...filterByAge(rows, ageFilter),
    ...(searching ? formCatalogTools() : []),
  ];
  const score = prepareFuzzyQueryScore(query);
  for (const entry of candidates) {
    yield (scope === 'all' || entry.scope === scope) &&
    (!group ||
      !entry.group ||
      (scope === 'all' ? unifiedSearchSpecialty(entry.group) : entry.group) === group) &&
    score([entry.title, entry.description, ...entry.aliases, toolGroupLabel(entry)]) > 0
      ? entry
      : undefined;
  }
}
const TOOL_REQUEST_STEMS = [
  'шкал',
  'опросник',
  'анкет',
  'тест',
  'калькулятор',
  'расч',
  'индекс',
  'скрининг',
  'критери',
  'оценк',
  'score',
  'форм',
  'вычисл',
];

function wordsOf(value: string): readonly string[] {
  return (
    value
      .toLowerCase()
      .replaceAll('ё', 'е')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** The query itself asks for a scale, a questionnaire, a calculator or a form («шкала депрессии»). */
export function queryAsksForTool(query: string): boolean {
  return wordsOf(query).some((word) => TOOL_REQUEST_STEMS.some((stem) => word.startsWith(stem)));
}

/**
 * A tool the query names: every typed word is a word of its title, or the query is one of its
 * aliases whole («ИМТ», «070/у»). A bare disease name that a scale only mentions in an inflected
 * form («депрессия» ~ «послеродовой депрессии») names no tool.
 */
export function toolNamesQuery(tool: SearchCatalogResult, query: string): boolean {
  const typed = wordsOf(query);
  if (typed.length === 0) return false;
  const joined = typed.join(' ');
  if (tool.aliases.some((alias) => wordsOf(alias).join(' ') === joined)) return true;
  const title = new Set(wordsOf(tool.title));
  return typed.every((word) => title.has(word));
}

/**
 * Tools wait behind the documents for a bare disease name: the article is the answer, a scale that
 * mentions the disease is a next step. They lead when the query asks for a tool or names one.
 * A drug name is the exception to the second rule (SRCH1): when the first result is the drug
 * itself, the calculators that merely mention it («варфарин» → INR, дозы) follow its card.
 */
export function toolsFollowResults(
  query: string,
  tools: readonly SearchCatalogResult[],
  leadIsDrug = false,
): boolean {
  if (query.trim() === '' || tools.length === 0 || queryAsksForTool(query)) return false;
  return leadIsDrug || !tools.some((tool) => !tool.createsNew && toolNamesQuery(tool, query));
}
export function searchGroupLabel(scope: SearchScope, id: string): string {
  if (scope === 'medications') return medicationGroupLabel(id);
  if (scope === 'conditions' && id.startsWith('kind:'))
    return CONDITION_GROUPS.find((group) => group.id === id)?.label ?? id;
  const labels =
    scope === 'assessments'
      ? ASSESSMENT_SPECIALTIES
      : scope === 'calculators'
        ? CALCULATOR_SECTIONS
        : scope === 'all'
          ? [...ASSESSMENT_SPECIALTIES, ...CALCULATOR_SECTIONS]
          : [];
  return scope === 'all' && specialtyLabel(id) !== id
    ? specialtyLabel(id)
    : (labels.find((entry) => entry.id === id)?.title ?? specialtyLabel(id));
}

export interface SearchCatalogSection {
  readonly id: SearchScope;
  readonly label: string;
  readonly icon: AppGlyphName;
  readonly countNoun?: CountNounForms;
  readonly count?: number;
  readonly groups: readonly {
    readonly id: string;
    readonly label: string;
    readonly count: number;
    readonly documentCount: number;
    readonly kinds: readonly SearchResultDocumentKind[];
  }[];
}
const CLINICAL_RECOMMENDATION_SOURCE_TYPES: ReadonlySet<string> = new Set([
  'clinical_recommendation',
  'clinical_recommendation_summary',
]);

/**
 * The catalog and its counters use the same membership. Typed guideline searches can also
 * surface reference articles, which belong to «Все источники» when browsing.
 */
function documentBelongsToSearchCatalog(
  document: MedicalDocumentSummary,
  sectionId: SearchScope,
): boolean {
  if (!documentMatchesSearchScope(document, sectionId)) return false;
  if (sectionId !== 'guidelines') return true;
  return document.sourceType === 'core_catalog_pointer'
    ? document.metadata?.['catalogFamily'] === 'clinical'
    : CLINICAL_RECOMMENDATION_SOURCE_TYPES.has(document.sourceType);
}

/**
 * `catalogCounts` are the sections' document counts from the catalog manifest. A section's counter
 * names an entity (recommendations, active substances) and must not depend on which packs are
 * mounted in the core, so it takes the manifest's number; without it the mounted documents count.
 * The counter of «Все источники» is the sum of the others (see below).
 */
export function searchCatalogSections(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalogCounts?: Readonly<Partial<Record<SearchScope, number>>>,
): readonly SearchCatalogSection[] {
  const steps = searchCatalogSectionSteps(
    documents,
    tools,
    catalogCounts,
    loadedModuleCatalog()?.modules ?? [],
  );
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Leave time for input and rendering when a new core or catalog arrives. */
export async function searchCatalogSectionsSliced(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalogCounts?: Readonly<Partial<Record<SearchScope, number>>>,
  signal?: AbortSignal,
  modules: readonly ContentModuleCatalogEntry[] = loadedModuleCatalog()?.modules ?? [],
  documentsByScope?: Map<SearchScope, readonly MedicalDocumentSummary[]>,
  preferredScope?: SearchScope,
  onScopeReady?: (scope: SearchScope) => void,
): Promise<readonly SearchCatalogSection[] | undefined> {
  if (signal?.aborted) return undefined;
  const slice = createTimeSlicer(4);
  const steps = searchCatalogSectionSteps(
    documents,
    tools,
    catalogCounts,
    modules,
    documentsByScope,
    preferredScope,
    onScopeReady,
  );
  let step = steps.next();
  while (!step.done) {
    const due = slice();
    if (due) await due;
    if (signal?.aborted) return undefined;
    step = steps.next();
  }
  return step.value;
}

function* searchCatalogSectionSteps(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalogCounts: Readonly<Partial<Record<SearchScope, number>>> | undefined,
  modules: readonly ContentModuleCatalogEntry[],
  documentsByScope?: Map<SearchScope, readonly MedicalDocumentSummary[]>,
  preferredScope?: SearchScope,
  onScopeReady?: (scope: SearchScope) => void,
): Generator<undefined, readonly SearchCatalogSection[], undefined> {
  const sections: SearchCatalogSection[] = [];
  const experimentalEnabled = getExperimentalModulesEnabled();
  const preferred = SEARCH_SECTIONS.find((section) => section.id === preferredScope);
  const order = preferred
    ? [preferred, ...SEARCH_SECTIONS.filter((section) => section !== preferred)]
    : SEARCH_SECTIONS;
  for (const section of order) {
    if (section.id === 'diagnosis' || section.id === 'personal') {
      sections.push({ ...section, groups: [] });
      onScopeReady?.(section.id);
      continue;
    }
    const toolScope = section.id === 'assessments' || section.id === 'calculators';
    const rows = tools.filter((entry) => section.id === 'all' || entry.scope === section.id);
    const counts = new Map<string, number>();
    const documentCounts = new Map<string, number>();
    const kinds = new Map<string, Set<SearchResultDocumentKind>>();
    const add = (
      groups: readonly string[],
      kind: SearchResultDocumentKind,
      document: boolean,
    ): void => {
      for (const group of new Set(groups)) {
        counts.set(group, (counts.get(group) ?? 0) + 1);
        if (document) documentCounts.set(group, (documentCounts.get(group) ?? 0) + 1);
        const present = kinds.get(group) ?? new Set<SearchResultDocumentKind>();
        present.add(kind);
        kinds.set(group, present);
      }
    };
    const conditionCounts = section.id === 'conditions' ? CONDITION_GROUPS.map(() => 0) : undefined;
    const fixedCount = catalogCounts?.[section.id];
    const sectionDocuments: MedicalDocumentSummary[] | undefined =
      documentsByScope && section.id !== 'all' ? [] : undefined;
    let countedDocuments = 0;
    for (const entry of toolScope ? [] : documents) {
      yield;
      if (!documentBelongsToSearchCatalog(entry, section.id)) continue;
      sectionDocuments?.push(entry);
      if (fixedCount === undefined) countedDocuments++;
      if (conditionCounts) {
        CONDITION_GROUPS.forEach((group, index) => {
          if (documentMatchesConditionGroup(entry, group.id)) {
            conditionCounts[index] = (conditionCounts[index] ?? 0) + 1;
          }
        });
      } else {
        add(
          section.id === 'medications'
            ? medicationDocumentGroups(entry)
            : section.id === 'all'
              ? entry.specialties.map(unifiedSearchSpecialty)
              : entry.specialties,
          searchResultDocumentKind(entry),
          true,
        );
      }
    }
    if (sectionDocuments) documentsByScope?.set(section.id, sectionDocuments);
    onScopeReady?.(section.id);
    if (section.id === 'medications') {
      for (const module of modules) {
        yield;
        if (module.kind !== 'medication' || !isModuleReleasedWith(module, experimentalEnabled))
          continue;
        const id = `module:${module.id}`;
        counts.set(id, module.documents.length);
        documentCounts.set(id, module.documents.length);
        kinds.set(id, new Set(['medication']));
      }
    }
    for (const entry of rows) {
      yield;
      add(
        [section.id === 'all' ? unifiedSearchSpecialty(entry.group) : entry.group],
        entry.scope === 'assessments' ? 'assessment' : 'calculator',
        false,
      );
    }
    sections.push({
      ...section,
      count: fixedCount ?? rows.length + countedDocuments,
      groups: conditionCounts
        ? CONDITION_GROUPS.map((group, index) => {
            const count = conditionCounts[index] ?? 0;
            return { ...group, count, documentCount: count, kinds: ['reference'] as const };
          })
        : [...counts]
            .map(([id, count]) => ({
              id,
              count,
              documentCount: documentCounts.get(id) ?? 0,
              kinds: [...(kinds.get(id) ?? [])],
              label: searchGroupLabel(section.id, id),
            }))
            .toSorted((a, b) => a.label.localeCompare(b.label, 'ru')),
    });
    yield;
  }
  if (preferred) {
    const originalOrder = SEARCH_SECTIONS.map((section) => section.id);
    sections.sort(
      (left, right) => originalOrder.indexOf(left.id) - originalOrder.indexOf(right.id),
    );
  }
  if (!catalogCounts) return sections;
  // The all-sources count is the sum of the sections below it. Installed packs do not change it.
  const total = sections
    .filter((section) => section.id !== 'all' && section.id !== 'diagnosis')
    .reduce((sum, section) => sum + (section.count ?? 0), 0);
  return sections.map((section) => (section.id === 'all' ? { ...section, count: total } : section));
}
