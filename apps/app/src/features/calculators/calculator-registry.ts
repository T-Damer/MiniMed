import {
  anyAgeScope,
  type CalculatorToolPreview,
  type ContentModuleDownloadTask,
  type ToolAgeScope,
  type ToolDefinitionRecord,
  type ToolSourceLink,
} from '@localmed/contracts';
import {
  CALCULATOR_PACKS_EVENT,
  USER_CALCULATORS_EVENT,
} from '@/features/calculators/calculator-events';
import {
  clearDownloadedCalculatorSchemas,
  clearUserCalculatorSchemas,
  registerDownloadedCalculatorSchema,
  registerStreamedCalculatorSchema,
  registerUserCalculatorSchema,
} from '@/features/calculators/calculator-schema-catalog';
import { validateCalculatorSchema } from '@/features/calculators/calculator-schema-validate';
import type {
  AvailableCalculatorDefinition,
  CalculatorDefinition,
  CalculatorSourceReference,
} from '@/features/calculators/calculator-types';
import { UNIT_CONVERSION_SCHEMA } from '@/features/calculators/unit-conversion-schema';

import {
  userCalculatorBlockingError,
  userCalculatorToSchema,
} from '@/features/calculators/user-calculator/user-calculator-schema';
import type { DownloadTask } from '@/features/downloads/download-queue';
import {
  IDLE_MODULE_DOWNLOAD,
  type ModuleDownloadView,
  moduleDownloadView,
} from '@/features/downloads/module-download-view';
import { TOOL_CATALOG } from '@/features/modules/module-catalog-shell';
import { toolAgeBadge } from '@/features/tools/tool-age-scope';
import {
  listUserCalculators,
  USER_CALCULATORS_STORAGE_KEY,
  type UserCalculator,
} from '@/state/user-calculators';

const DOWNLOADED_CALCULATORS = new Map<string, AvailableCalculatorDefinition>();
/** The doctor's own calculators: kept apart from the downloaded ones, which a module refresh clears. */
const USER_CALCULATORS = new Map<string, AvailableCalculatorDefinition>();
/** Calculators read one at a time from `tools/` (CALCLINK); a module refresh leaves them in place. */
const STREAMED_CALCULATORS = new Map<string, AvailableCalculatorDefinition>();

export const ECG_PHOTO_CALIPER_ID = 'ecg-photo-caliper';

/** The ECG editor takes any age: child norms exist for 11 days–16 years, otherwise it only measures. */
export const ECG_PHOTO_AGE_SCOPE: ToolAgeScope = anyAgeScope(
  'Возрастные группы от 0–6 дней до 18 лет и старше; детские нормы Rijnbeek (2001) охватывают возраст от 11 дней до 16 лет, для остальных возрастов показываются только измерения.',
);

export function clearDownloadedCalculators(): void {
  DOWNLOADED_CALCULATORS.clear();
  clearDownloadedCalculatorSchemas();
}

export const CALCULATOR_REGISTRY: readonly CalculatorDefinition[] = [
  calculatorCatalogDefinition(
    {
      id: UNIT_CONVERSION_SCHEMA.id,
      version: '3.0.0',
      slug: UNIT_CONVERSION_SCHEMA.slug,
      title: UNIT_CONVERSION_SCHEMA.title,
      shortTitle: UNIT_CONVERSION_SCHEMA.shortTitle,
      aliases: UNIT_CONVERSION_SCHEMA.aliases,
    },
    UNIT_CONVERSION_SCHEMA,
    UNIT_CONVERSION_SCHEMA.ageScope,
  ),
  {
    id: ECG_PHOTO_CALIPER_ID,
    bundled: true,
    surface: 'ecg-photo',
    version: '1.4.0',
    slug: ECG_PHOTO_CALIPER_ID,
    state: 'available',
    title: 'Измерения по фото ЭКГ',
    shortTitle: 'Фото ЭКГ',
    aliases: ['ЭКГ фото', 'интервалы ЭКГ', 'RR', 'P', 'PR', 'QRS', 'QTc', 'оценка ЭКГ'],
    summary:
      'Полноэкранная разметка ЭКГ в пять шагов: снимок, калибровка, отведения, точки зубцов и печатное заключение.',
    ageScope: ECG_PHOTO_AGE_SCOPE,
    category: 'cardiology',
    clinical: true,
    formula:
      'Скорость 25/50 мм/с, усиление 5/10/20 мм/мВ; отдельные шкалы X/Y; время = мм / скорость; ЧСС = 60 000 / RR; QTc по Bazett, Fridericia и Framingham. Измерения по проверенным точкам выбранного отведения. Отдельный ввод готовых измерений сохраняет взрослые правила и опциональный HGB по 30 подтверждённым полям.',
    population:
      'Взрослые 18+ с интерпретацией по взрослым правилам и дети по возрастным нормам Rijnbeek (11 дней–16 лет); для остальных возрастов только измерения. Горизонтальная фотография или скриншот стандартной 12-отведённой ЭКГ.',
    limitations: [
      'Перспектива, изгиб бумаги, размытие и неправильная калибровка искажают интервалы.',
      'Взрослые правила доступны после подтверждения возраста 18+, скорости, усиления, двух шкал сетки, областей и точек; отсутствующие интервалы не считаются нормальными.',
      'Интерпретатор не выводит тип блокады из длительности QRS: гипотеза БПНПГ/БЛНПГ появляется только после ручного подтверждения полного набора морфологических критериев.',
      'Паттерн предвозбуждения WPW-типа появляется только при PR <120 мс, QRS >120 мс и вручную подтверждённой дельта-волне; это не устанавливает клинический синдром WPW.',
      'Паттерн фибрилляции предсердий требует ручного подтверждения нерегулярных RR, отсутствия различимых P-волн и нерегулярной предсердной активности; первичный диагноз должен поставить врач по самой записи.',
      'Совпадение одного вольтажного критерия Sokolow–Lyon не подтверждает гипертрофию, а его отсутствие не исключает её.',
      'Без указанного пола QTc оценивается по консервативному порогу >470 мс; при QRS ≥120 мс требуется отдельная оценка QT/JT.',
      'Фото не диагностирует ритм, инфаркт и другую морфологию; числовая модель выдаёт только широкие вероятностные гипотезы и не подтверждает острый инфаркт.',
    ],
    inputs: [
      { input: 'image', required: false },
      { input: 'gridCalibration', unit: 'px/мм', required: false, minimum: 0 },
      { input: 'numericMeasurements', unit: 'мс/мВ', required: false },
    ],
    sources: [
      {
        title: 'AHA/ACCF/HRS ECG standardization, Part I: technology and measurements',
        publisher: 'Journal of the American College of Cardiology',
        version: '2007',
        url: 'https://www.jacc.org/doi/10.1016/j.jacc.2007.01.024',
        reviewedAt: '2026-08-30',
      },
      {
        title: 'AHA/ACCF/HRS ECG standardization, Part III: conduction disturbances',
        publisher: 'Journal of the American College of Cardiology',
        version: '2009',
        url: 'https://www.jacc.org/doi/10.1016/j.jacc.2008.12.013',
        reviewedAt: '2026-08-31',
      },
      {
        title: '2018 ACC/AHA/HRS Guideline on Bradycardia and Cardiac Conduction Delay',
        publisher: 'Circulation',
        version: '2018',
        url: 'https://www.ahajournals.org/doi/10.1161/CIR.0000000000000628',
        reviewedAt: '2026-08-31',
      },
      {
        title: '2023 ACC/AHA/ACCP/HRS Guideline for Atrial Fibrillation',
        publisher: 'Circulation',
        version: '2023',
        url: 'https://www.ahajournals.org/doi/10.1161/CIR.0000000000001193',
        reviewedAt: '2026-08-31',
      },
      {
        title: 'AHA/ACCF/HRS ECG standardization, Part IV: ST, T, U and QT',
        publisher: 'Journal of the American College of Cardiology',
        version: '2009',
        url: 'https://www.jacc.org/doi/10.1016/j.jacc.2008.12.014',
        reviewedAt: '2026-08-30',
      },
      {
        title: 'AHA/ACCF/HRS ECG standardization, Part V: cardiac chamber hypertrophy',
        publisher: 'Journal of the American College of Cardiology',
        version: '2009',
        url: 'https://www.jacc.org/doi/10.1016/j.jacc.2008.12.015',
        reviewedAt: '2026-08-31',
      },
      {
        title: 'Optimal QT interval correction formula in sinus tachycardia',
        publisher: 'PubMed',
        version: '2015',
        url: 'https://pubmed.ncbi.nlm.nih.gov/26552754/',
        reviewedAt: '2026-08-30',
      },
      {
        title: 'PTB-XL+, a comprehensive electrocardiographic feature dataset',
        publisher: 'PhysioNet',
        version: '1.0.1',
        url: 'https://physionet.org/content/ptb-xl-plus/1.0.1/',
        reviewedAt: '2026-08-31',
      },
    ],
  },
];

const CORE_CALCULATOR_CATALOG = TOOL_CATALOG.filter((entry) => entry.kind === 'calculator').map(
  (entry) => calculatorCatalogDefinition(entry, entry.preview, entry.ageScope),
);

export function getCalculatorRegistry(): readonly CalculatorDefinition[] {
  return [
    ...new Map<string, CalculatorDefinition>(
      [
        ...CALCULATOR_REGISTRY,
        ...CORE_CALCULATOR_CATALOG,
        ...STREAMED_CALCULATORS.values(),
        ...DOWNLOADED_CALCULATORS.values(),
        ...USER_CALCULATORS.values(),
      ].map((definition) => [definition.id, definition]),
    ).values(),
  ];
}

export function registerDownloadedCalculator(record: ToolDefinitionRecord): void {
  if (record.kind !== 'calculator') return;
  const validation = validateCalculatorSchema(record.definition);
  if (!validation.ok || !validation.schema) {
    throw new Error(`Calculator payload is invalid: ${validation.errors.join('; ')}`);
  }
  const schema = validation.schema;
  registerDownloadedCalculatorSchema(record);
  DOWNLOADED_CALCULATORS.set(
    record.id,
    calculatorCatalogDefinition(record, schema, schema.ageScope),
  );
}

/**
 * A calculator read on its own (`calculator-stream.ts`): usable at once, without its section's
 * pack. An installed pack's copy of the same tool still wins in the registry and the schema catalog.
 */
export function registerStreamedCalculator(record: ToolDefinitionRecord): void {
  const validation = validateCalculatorSchema(record.definition);
  if (record.kind !== 'calculator' || !validation.ok || !validation.schema) {
    throw new Error(`Calculator payload is invalid: ${validation.errors.join('; ')}`);
  }
  const schema = registerStreamedCalculatorSchema(record);
  STREAMED_CALCULATORS.set(record.id, calculatorCatalogDefinition(record, schema, schema.ageScope));
}

/** Whether a calculator was read on its own and can run although its section is not installed. */
export function isStreamedCalculator(id: string): boolean {
  return STREAMED_CALCULATORS.has(id);
}

/**
 * Makes the doctor's calculators part of the registry and the schema catalog, replacing whatever was
 * registered before. Only finished calculators are registered: a draft with a formula error or no
 * population is listed on «Мои калькуляторы» but cannot run, so it never reaches the generic form.
 */
export function registerUserCalculators(models: readonly UserCalculator[]): void {
  clearUserCalculators();
  for (const model of models) {
    if (userCalculatorBlockingError(model) !== null) continue;
    const schema = userCalculatorToSchema(model);
    registerUserCalculatorSchema(schema);
    USER_CALCULATORS.set(
      schema.id,
      calculatorCatalogDefinition(
        {
          id: schema.id,
          // The edit time doubles as the version a saved result records.
          version: model.updatedAt,
          slug: schema.slug,
          title: schema.title,
          shortTitle: schema.shortTitle,
          aliases: schema.aliases,
        },
        schema,
        schema.ageScope,
      ),
    );
  }
}

export function clearUserCalculators(): void {
  USER_CALCULATORS.clear();
  clearUserCalculatorSchemas();
}

function syncUserCalculators(): void {
  registerUserCalculators(listUserCalculators());
}

// The registry holds the doctor's calculators from the first read on and follows every change made
// here or in another tab, so lists and search never need to know where a calculator came from.
if (typeof window !== 'undefined') {
  syncUserCalculators();
  window.addEventListener(USER_CALCULATORS_EVENT, syncUserCalculators);
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === USER_CALCULATORS_STORAGE_KEY) {
      window.dispatchEvent(new Event(USER_CALCULATORS_EVENT));
      window.dispatchEvent(new Event(CALCULATOR_PACKS_EVENT));
    }
  });
}

/**
 * The document a schema source names in the app's corpus: the tool record's source link with the
 * same title (records list them with the module and document a КР or book has in the app).
 */
function sourceDocument(
  title: string,
  links: readonly ToolSourceLink[] | undefined,
): CalculatorSourceReference['document'] {
  const link = links?.find((candidate) => candidate.title === title && candidate.documentId);
  return link?.documentId ? { moduleId: link.moduleId, documentId: link.documentId } : undefined;
}

function calculatorCatalogDefinition(
  record: Pick<
    ToolDefinitionRecord,
    'id' | 'version' | 'slug' | 'title' | 'shortTitle' | 'aliases'
  > &
    Partial<Pick<ToolDefinitionRecord, 'sources'>>,
  schema: CalculatorToolPreview,
  ageScope: ToolAgeScope,
): AvailableCalculatorDefinition {
  return {
    id: record.id,
    version: record.version,
    slug: record.slug,
    state: 'available',
    title: record.title,
    shortTitle: record.shortTitle,
    aliases: record.aliases,
    summary: schema.summary,
    ageScope,
    category: schema.category,
    tags: schema.tags,
    clinical: schema.clinical,
    formula: schema.formulaDisplay,
    population: schema.population,
    limitations: schema.limitations,
    inputs: schema.inputs.map((input) => ({
      input: input.id,
      ...(input.unit ? { unit: input.unit } : {}),
      ...(input.minimum !== undefined ? { minimum: input.minimum } : {}),
      ...(input.maximum !== undefined ? { maximum: input.maximum } : {}),
      required: input.required,
      ...(input.note ? { note: input.note } : {}),
    })),
    ...(schema.bundled ? { bundled: true } : {}),
    sources: schema.sources.map((source) => {
      const document = sourceDocument(source.title, record.sources);
      return {
        title: source.title,
        publisher: source.publisher,
        version: source.version,
        url: source.url ?? '',
        reviewedAt: source.reviewedAt,
        ...(source.page ? { page: source.page } : {}),
        ...(document ? { document } : {}),
      };
    }),
  };
}

export const AVAILABLE_CALCULATORS: readonly AvailableCalculatorDefinition[] =
  CALCULATOR_REGISTRY.filter(
    (calculator): calculator is AvailableCalculatorDefinition => calculator.state === 'available',
  );

export function findCalculator(
  idOrSlug: string,
  registry: readonly CalculatorDefinition[] = getCalculatorRegistry(),
): CalculatorDefinition | undefined {
  const normalized = idOrSlug === 'ecg' ? ECG_PHOTO_CALIPER_ID : idOrSlug;
  return registry.find(
    (calculator) =>
      calculator.id === normalized ||
      (calculator.state === 'available' && calculator.slug === normalized),
  );
}

export function searchCalculators(query: string): readonly CalculatorDefinition[] {
  const normalized = query.trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const registry = getCalculatorRegistry();
  if (!normalized) return registry;
  return registry.filter((calculator) => {
    const searchable = [
      calculator.title,
      calculator.summary,
      toolAgeBadge(calculator.ageScope).label,
      calculator.category,
      ...(calculator.tags ?? []),
      ...(calculator.state === 'available' ? [calculator.shortTitle, ...calculator.aliases] : []),
    ]
      .join(' ')
      .toLocaleLowerCase('ru-RU')
      .replaceAll('ё', 'е');
    return searchable.includes(normalized);
  });
}

/**
 * How closely a calculator answers a query: 0 when a word of its title starts with the query
 * («score» in «SCORE2 и SCORE2-OP»), 1 when the title holds it, 2 when only its description, tags
 * or aliases do. A list of sections is ordered by its best tool, so the closest hit comes first.
 */
export function calculatorQueryRank(calculator: CalculatorDefinition, query: string): 0 | 1 | 2 {
  const needle = query.trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  if (!needle) return 2;
  const title = calculator.title.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  if (title.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(needle))) return 0;
  return title.includes(needle) ? 1 : 2;
}

/** Dedicated non-calculator surfaces (e.g. ECG photo editor) live under «Аналоговое», not the calculators list. */
export function isCalculatorCatalogItem(definition: CalculatorDefinition): boolean {
  return definition.state !== 'available' || definition.surface !== 'ecg-photo';
}

/**
 * Combines live download state across one or more tool modules for a calculator section or card.
 * Keeps percentages monotonic across multi-module sections while preserving exact single-module `%`.
 */
export function aggregateModuleDownloadView(input: {
  readonly moduleIds: readonly string[];
  readonly installedIds: ReadonlySet<string>;
  readonly queueTasks: readonly DownloadTask[];
  readonly runtimeTasks: readonly ContentModuleDownloadTask[];
  readonly pendingModuleIds: ReadonlySet<string>;
  readonly startingModuleIds: ReadonlySet<string>;
}): ModuleDownloadView {
  if (input.moduleIds.length === 0) return IDLE_MODULE_DOWNLOAD;
  const views = input.moduleIds.map((moduleId) =>
    moduleDownloadView({
      moduleId,
      installed: input.installedIds.has(moduleId),
      queueTasks: input.queueTasks,
      runtimeTasks: input.runtimeTasks,
      pendingModuleIds: input.pendingModuleIds,
      starting: input.startingModuleIds.has(moduleId),
    }),
  );
  if (views.length === 1) return views[0] ?? IDLE_MODULE_DOWNLOAD;

  const downloading = views.filter((view) => view.phase === 'downloading');
  if (downloading.length > 0) {
    const knownFractions = downloading.every((view) => view.fraction !== null);
    if (!knownFractions) {
      return { phase: 'downloading', fraction: null, percent: null };
    }
    const sum = views.reduce(
      (total, view) =>
        total +
        (view.phase === 'installed' ? 1 : view.phase === 'downloading' ? (view.fraction ?? 0) : 0),
      0,
    );
    const fraction = Math.max(0, Math.min(1, sum / views.length));
    const percent = Math.min(99, Math.max(1, Math.floor(fraction * 100)));
    return { phase: 'downloading', fraction, percent };
  }
  if (views.some((view) => view.phase === 'installing')) {
    return { phase: 'installing', fraction: null, percent: null };
  }
  if (views.some((view) => view.phase === 'connecting')) {
    return { phase: 'connecting', fraction: null, percent: null };
  }
  if (views.some((view) => view.phase === 'resuming')) {
    return { phase: 'resuming', fraction: null, percent: null };
  }
  if (views.some((view) => view.phase === 'queued')) {
    return { phase: 'queued', fraction: null, percent: null };
  }
  const paused = views.find((view) => view.phase === 'paused');
  if (paused) return paused;
  if (views.some((view) => view.phase === 'failed')) {
    return { phase: 'failed', fraction: null, percent: null };
  }
  if (views.every((view) => view.phase === 'installed')) {
    return { phase: 'installed', fraction: 1, percent: null };
  }
  return IDLE_MODULE_DOWNLOAD;
}
