import type { ContentModuleCatalog } from '@localmed/contracts';
import type { AppGlyphName } from '@/components/AppGlyph';
import type { ListTileTone } from '@/components/ListRow';

import { CALCULATOR_PACKS_EVENT } from '@/features/calculators/calculator-events';
import { CALCULATOR_REGISTRY } from '@/features/calculators/calculator-registry';
import { getCalculatorSchema } from '@/features/calculators/calculator-schema-catalog';
import type {
  CalculatorCategory,
  CalculatorDefinition,
} from '@/features/calculators/calculator-types';
import { isUserCalculatorId } from '@/features/calculators/user-calculator/user-calculator-ids';

import { loadedModuleCatalog } from '@/features/modules/module-catalog-state';

export type CalculatorSectionId = CalculatorCategory;

export interface CalculatorSectionDefinition {
  readonly id: CalculatorSectionId;
  readonly title: string;
  readonly description: string;
  /** The section's tile in the list (PERF6): an icon and a colour of the app's tile palette. */
  readonly icon: AppGlyphName;
  readonly tone: ListTileTone;
}

export interface CalculatorInstallationState {
  readonly sectionIds: ReadonlySet<CalculatorSectionId>;
  readonly calculatorIds: ReadonlySet<string>;
  readonly installedIds: ReadonlySet<string>;
}

interface StoredCalculatorInstallationSnapshot {
  readonly schemaVersion: 1 | 2;
  readonly sectionIds: readonly CalculatorSectionId[];
  readonly calculatorIds?: readonly string[];
}

const STORAGE_KEY = 'minimed.calculator-packs.v1';
const SECTION_IDS = new Set<CalculatorSectionId>([
  'unit-conversion',
  'anthropometry',
  'renal',
  'fluids',
  'medication',
  'screening',
  'obstetrics',
  'gynecology',
  'emergency',
  'cardiology',
  'gastroenterology',
  'hematology',
  'pediatrics',
  'neonatology',
  'intensive-care',
  'surgery',
  'neurology',
  'pulmonology',
  'endocrinology',
  'laboratory',
  'rheumatology',
  'oncology',
  'urology',
  'custom',
]);

export { CALCULATOR_PACKS_EVENT };

let databaseCalculatorIds: ReadonlySet<string> = new Set();

export function setDatabaseCalculatorIds(ids: readonly string[]): void {
  databaseCalculatorIds = new Set(ids);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CALCULATOR_PACKS_EVENT));
}

/**
 * Usable without any download: the tools that ship with the app (they declare it) and the doctor's
 * own calculators, which exist only on this device and belong to no downloadable section.
 */
export function isAlwaysAvailableCalculator(definition: CalculatorDefinition): boolean {
  return (
    (definition.state === 'available' && definition.bundled === true) ||
    isUserCalculatorId(definition.id)
  );
}

/** «Мои калькуляторы» is a place for the doctor's own tools, never a section to install or remove. */
function isUserSection(sectionId: CalculatorSectionId): boolean {
  return sectionId === 'custom';
}

/** Maps calculator sections to downloadable tool-module catalog ids. */
export const CALCULATOR_SECTION_MODULE_IDS: Readonly<Partial<Record<CalculatorSectionId, string>>> =
  {
    anthropometry: 'minimed.tools.core-clinical.ru',
    renal: 'minimed.tools.core-clinical.ru',
    fluids: 'minimed.tools.core-clinical.ru',
    cardiology: 'minimed.tools.core-clinical.ru',
    hematology: 'minimed.tools.core-clinical.ru',
    gastroenterology: 'minimed.tools.gastroenterology.ru',
    emergency: 'minimed.tools.emergency.ru',
    neonatology: 'minimed.tools.neonatology.ru',
    obstetrics: 'minimed.tools.obstetrics-gynecology.ru',
    gynecology: 'minimed.tools.obstetrics-gynecology.ru',
  };

const CALCULATOR_SECTION_EXTRA_MODULE_IDS: Readonly<
  Partial<Record<CalculatorSectionId, readonly string[]>>
> = {
  anthropometry: ['minimed.tools.pediatrics-growth.ru'],
};

export function moduleIdForCalculatorSection(sectionId: CalculatorSectionId): string | undefined {
  return CALCULATOR_SECTION_MODULE_IDS[sectionId];
}

export function moduleIdsForCalculatorSection(
  sectionId: CalculatorSectionId,
  modules: ContentModuleCatalog['modules'] = loadedModuleCatalog()?.modules ?? [],
): readonly string[] {
  const primary = moduleIdForCalculatorSection(sectionId);
  return [
    ...new Set([
      ...(primary ? [primary] : []),
      ...(CALCULATOR_SECTION_EXTRA_MODULE_IDS[sectionId] ?? []),
      ...modules
        .filter((module) =>
          (module.tools ?? []).some(
            (tool) =>
              tool.kind === 'calculator' &&
              (tool.preview.category === sectionId || tool.preview.tags.includes(sectionId)),
          ),
        )
        .map((module) => module.id),
    ]),
  ];
}

/**
 * Links a calculator section to the clinical-recommendation categories (real ids from
 * catalog.preview.json) it's most relevant to. Sections without an unambiguous specialty match
 * (unit-conversion, medication) are intentionally left unlinked.
 */
export const CALCULATOR_SECTION_CATEGORY_IDS: Readonly<
  Record<CalculatorSectionId, readonly string[]>
> = {
  'unit-conversion': [],
  anthropometry: [
    'minimed.clinical.pediatrics-general.ru',
    'minimed.clinical.endocrinology-metabolic.ru',
  ],
  renal: ['minimed.clinical.nephrology-urology.ru'],
  fluids: ['minimed.clinical.pediatrics-general.ru', 'minimed.clinical.emergency-critical.ru'],
  medication: [],
  screening: ['minimed.clinical.psychiatry-addiction.ru'],
  obstetrics: ['minimed.clinical.obstetrics-gynecology.ru'],
  gynecology: ['minimed.clinical.obstetrics-gynecology.ru'],
  emergency: ['minimed.clinical.emergency-critical.ru', 'minimed.clinical.surgery-trauma.ru'],
  cardiology: ['minimed.clinical.cardiology-vascular.ru'],
  gastroenterology: ['minimed.clinical.gastro-hepatology.ru'],
  hematology: ['minimed.clinical.hematology-oncology.ru'],
  pediatrics: ['minimed.clinical.pediatrics-general.ru'],
  neonatology: ['minimed.clinical.neonatology.ru'],
  'intensive-care': ['minimed.clinical.emergency-critical.ru'],
  surgery: ['minimed.clinical.surgery-trauma.ru'],
  neurology: ['minimed.clinical.neurology-neurosurgery.ru'],
  pulmonology: ['minimed.clinical.respiratory-allergy.ru', 'minimed.clinical.infectious.ru'],
  endocrinology: ['minimed.clinical.endocrinology-metabolic.ru'],
  laboratory: [],
  rheumatology: ['minimed.clinical.rheumatology-immunology.ru'],
  oncology: ['minimed.clinical.hematology-oncology.ru'],
  urology: ['minimed.clinical.nephrology-urology.ru'],
  custom: [],
};

export const CALCULATOR_SECTIONS: readonly CalculatorSectionDefinition[] = [
  {
    id: 'unit-conversion',
    icon: 'scales',
    tone: 'gray',
    title: 'Преобразование единиц',
    description: 'Масса, длина и объём с переводом через базовую единицу.',
  },
  {
    id: 'anthropometry',
    icon: 'chart-line',
    tone: 'teal',
    title: 'Антропометрия',
    description: 'Площадь поверхности тела, z-score и перцентили роста и массы детей.',
  },
  {
    id: 'renal',
    icon: 'drop',
    tone: 'blue',
    title: 'Функция почек',
    description: 'Расчётная СКФ у взрослых и детей с явными возрастными ограничениями.',
  },
  {
    id: 'fluids',
    icon: 'drop-half',
    tone: 'teal',
    title: 'Жидкость и инфузии',
    description: 'Поддерживающая жидкость и пероральная регидратация у детей.',
  },
  {
    id: 'medication',
    icon: 'pill',
    tone: 'purple',
    title: 'Лекарственные расчёты',
    description: 'Дозы, концентрации и правила округления после отдельной проверки источников.',
  },
  {
    id: 'screening',
    icon: 'brain',
    tone: 'purple',
    title: 'Психиатрия',
    description: 'Подсчёт баллов по заполненным шкалам и опросникам.',
  },
  {
    id: 'obstetrics',
    icon: 'baby',
    tone: 'pink',
    title: 'Акушерство',
    description: 'Срок беременности, предполагаемая дата родов и оценка готовности к родам.',
  },
  {
    id: 'gynecology',
    icon: 'circle-half',
    tone: 'pink',
    title: 'Гинекология',
    description: 'Онкологический скрининг и другие гинекологические расчёты.',
  },
  {
    id: 'emergency',
    icon: 'lightning',
    tone: 'orange',
    title: 'Неотложная помощь',
    description: 'Электролиты, кислотно-основное состояние, шок и ожоговая травма.',
  },
  {
    id: 'cardiology',
    icon: 'heartbeat',
    tone: 'pink',
    title: 'Кардиология',
    description: 'Измерения по фото ЭКГ, коррекция QT и риск инсульта при фибрилляции предсердий.',
  },
  {
    id: 'gastroenterology',
    icon: 'fork-knife',
    tone: 'orange',
    title: 'Гастроэнтерология',
    description: 'Неинвазивные индексы фиброза и оценка функции печени.',
  },
  {
    id: 'hematology',
    icon: 'drop',
    tone: 'pink',
    title: 'Гематология',
    description: 'Базовые расчёты нейтрофилов, ретикулоцитов и эритроцитарных индексов.',
  },
  {
    id: 'neonatology',
    icon: 'baby',
    tone: 'teal',
    title: 'Неонатология',
    description: 'Инфузия глюкозы, физиологическая убыль массы и гестационный возраст.',
  },
  {
    id: 'pediatrics',
    icon: 'baby',
    tone: 'green',
    title: 'Педиатрия',
    description: 'Кормления, прикорм и дневной рацион для детей до 3 лет.',
  },
  {
    id: 'intensive-care',
    icon: 'heartbeat',
    tone: 'orange',
    title: 'Реанимация и интенсивная терапия',
    description: 'Тяжесть состояния, сепсис, органная дисфункция и седация.',
  },
  {
    id: 'surgery',
    icon: 'hand',
    tone: 'gray',
    title: 'Хирургия и травма',
    description: 'Тяжесть травмы, периоперационный риск и хирургические шкалы.',
  },
  {
    id: 'neurology',
    icon: 'brain',
    tone: 'purple',
    title: 'Неврология и реабилитация',
    description: 'Инсульт, нейродегенеративные болезни, функциональный статус и уход.',
  },
  {
    id: 'pulmonology',
    icon: 'sphere',
    tone: 'blue',
    title: 'Пульмонология и инфекции',
    description: 'Пневмония, ХОБЛ и инфекционные шкалы.',
  },
  {
    id: 'endocrinology',
    icon: 'flask',
    tone: 'green',
    title: 'Эндокринология и обмен',
    description: 'Инсулинорезистентность, диабет, щитовидная железа и энергообмен.',
  },
  {
    id: 'laboratory',
    icon: 'microscope',
    tone: 'blue',
    title: 'Лабораторные расчёты',
    description: 'Липиды, печёночные и почечные коэффициенты, производные показатели анализов.',
  },
  {
    id: 'rheumatology',
    icon: 'sneaker-move',
    tone: 'teal',
    title: 'Ревматология и дерматология',
    description: 'Активность артритов, СКВ, спондилоартритов и псориаза.',
  },
  {
    id: 'oncology',
    icon: 'cube',
    tone: 'purple',
    title: 'Онкология',
    description: 'Ответ опухоли, функциональный статус и дозы химиопрепаратов.',
  },
  {
    id: 'urology',
    icon: 'drop-half',
    tone: 'blue',
    title: 'Урология',
    description: 'Простатические симптомы, эректильная функция и нефрометрия.',
  },
  {
    id: 'custom',
    icon: 'calculator',
    tone: 'green',
    title: 'Мои калькуляторы',
    description: 'Калькуляторы, которые вы составили сами: данные, формула и диапазоны результата.',
  },
];

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function availableDefinitions(
  definitions: readonly CalculatorDefinition[],
  sectionId: CalculatorSectionId,
): readonly CalculatorDefinition[] {
  return definitions.filter(
    (definition) => belongsToSection(definition, sectionId) && definition.state === 'available',
  );
}

function belongsToSection(
  definition: CalculatorDefinition,
  sectionId: CalculatorSectionId,
): boolean {
  return definition.category === sectionId || (definition.tags ?? []).includes(sectionId);
}

function sectionIdsFromSnapshot(value: unknown): readonly CalculatorSectionId[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const snapshot = value as Partial<StoredCalculatorInstallationSnapshot>;
  if (
    (snapshot.schemaVersion !== 1 && snapshot.schemaVersion !== 2) ||
    !Array.isArray(snapshot.sectionIds)
  )
    return [];
  return [
    ...new Set(
      snapshot.sectionIds.filter(
        (id): id is CalculatorSectionId =>
          typeof id === 'string' && SECTION_IDS.has(id as CalculatorSectionId),
      ),
    ),
  ].toSorted();
}

function calculatorIdsFromSnapshot(value: unknown): readonly string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const snapshot = value as Partial<StoredCalculatorInstallationSnapshot>;
  if (snapshot.schemaVersion !== 2 || !Array.isArray(snapshot.calculatorIds)) return [];
  return [...new Set(snapshot.calculatorIds.filter((id): id is string => typeof id === 'string'))];
}

function installedIdsFromSections(
  sectionIds: ReadonlySet<CalculatorSectionId>,
  calculatorIds: ReadonlySet<string>,
  definitions: readonly CalculatorDefinition[],
): ReadonlySet<string> {
  return new Set(
    definitions
      .filter(
        (definition) =>
          definition.state === 'available' &&
          (CALCULATOR_REGISTRY.some((entry) => entry.id === definition.id) ||
            getCalculatorSchema(definition.id) !== undefined) &&
          (isAlwaysAvailableCalculator(definition) ||
            [...sectionIds].some((sectionId) => belongsToSection(definition, sectionId)) ||
            calculatorIds.has(definition.id) ||
            databaseCalculatorIds.has(definition.id)),
      )
      .map((definition) => definition.id),
  );
}

function stateFromSectionIds(
  sectionIds: readonly CalculatorSectionId[],
  definitions: readonly CalculatorDefinition[],
  calculatorIds: readonly string[] = [],
): CalculatorInstallationState {
  const selected = new Set(sectionIds);
  const selectedCalculators = new Set(
    definitions
      .filter(
        (definition) => definition.state === 'available' && calculatorIds.includes(definition.id),
      )
      .map((definition) => definition.id),
  );
  return {
    sectionIds: selected,
    calculatorIds: selectedCalculators,
    installedIds: installedIdsFromSections(selected, selectedCalculators, definitions),
  };
}

export function loadCalculatorInstallationState(
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): CalculatorInstallationState {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const snapshot = raw ? JSON.parse(raw) : null;
    return stateFromSectionIds(
      sectionIdsFromSnapshot(snapshot),
      definitions,
      calculatorIdsFromSnapshot(snapshot),
    );
  } catch {
    return stateFromSectionIds([], definitions);
  }
}

export function calculatorIdsInSection(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): readonly string[] {
  return definitions
    .filter((definition) => belongsToSection(definition, sectionId))
    .map((definition) => definition.id);
}

export function calculatorsInSection(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): readonly CalculatorDefinition[] {
  return definitions.filter((definition) => belongsToSection(definition, sectionId));
}

export function isCalculatorSectionComplete(
  sectionId: CalculatorSectionId,
  state: CalculatorInstallationState,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): boolean {
  const available = availableDefinitions(definitions, sectionId);
  return (
    available.length > 0 && available.every((definition) => state.installedIds.has(definition.id))
  );
}

export function isCalculatorSectionCore(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): boolean {
  const available = availableDefinitions(definitions, sectionId);
  return (
    available.length > 0 && available.every((definition) => isAlwaysAvailableCalculator(definition))
  );
}

export function isCalculatorSectionFromDatabase(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): boolean {
  const available = availableDefinitions(definitions, sectionId);
  return (
    available.length > 0 &&
    available.every((definition) => databaseCalculatorIds.has(definition.id))
  );
}

function persist(
  sectionIds: ReadonlySet<CalculatorSectionId>,
  calculatorIds: ReadonlySet<string>,
  definitions: readonly CalculatorDefinition[],
): CalculatorInstallationState {
  const snapshot: StoredCalculatorInstallationSnapshot = {
    schemaVersion: 2,
    sectionIds: [...sectionIds].toSorted(),
    calculatorIds: [...calculatorIds].toSorted(),
  };
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {}
  const next = stateFromSectionIds(snapshot.sectionIds, definitions, snapshot.calculatorIds);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CALCULATOR_PACKS_EVENT));
  return next;
}

export function installCalculatorSection(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): CalculatorInstallationState {
  if (
    isUserSection(sectionId) ||
    !SECTION_IDS.has(sectionId) ||
    availableDefinitions(definitions, sectionId).length === 0
  ) {
    return loadCalculatorInstallationState(definitions);
  }
  const current = loadCalculatorInstallationState(definitions);
  const sectionIds = new Set(current.sectionIds);
  const calculatorIds = new Set(current.calculatorIds);
  sectionIds.add(sectionId);
  for (const definition of availableDefinitions(definitions, sectionId)) {
    calculatorIds.delete(definition.id);
  }
  return persist(sectionIds, calculatorIds, definitions);
}

export function installCalculator(
  calculatorId: string,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): CalculatorInstallationState {
  const definition = definitions.find(
    (candidate) => candidate.id === calculatorId && candidate.state === 'available',
  );
  if (!definition || isUserCalculatorId(definition.id)) {
    return loadCalculatorInstallationState(definitions);
  }

  const current = loadCalculatorInstallationState(definitions);
  const sectionIds = new Set(current.sectionIds);
  const calculatorIds = new Set(current.calculatorIds);
  calculatorIds.add(definition.id);
  for (const sectionId of [definition.category, ...(definition.tags ?? [])]) {
    const available = availableDefinitions(definitions, sectionId);
    if (
      available.every(
        (candidate) => current.installedIds.has(candidate.id) || candidate.id === definition.id,
      )
    ) {
      sectionIds.add(sectionId);
      for (const candidate of available) calculatorIds.delete(candidate.id);
    }
  }
  return persist(sectionIds, calculatorIds, definitions);
}

export function removeCalculatorSection(
  sectionId: CalculatorSectionId,
  definitions: readonly CalculatorDefinition[] = CALCULATOR_REGISTRY,
): CalculatorInstallationState {
  const current = loadCalculatorInstallationState(definitions);
  if (isUserSection(sectionId)) return current;
  const sectionIds = new Set(current.sectionIds);
  const calculatorIds = new Set(current.calculatorIds);
  sectionIds.delete(sectionId);
  for (const definition of availableDefinitions(definitions, sectionId)) {
    calculatorIds.delete(definition.id);
  }
  return persist(sectionIds, calculatorIds, definitions);
}
