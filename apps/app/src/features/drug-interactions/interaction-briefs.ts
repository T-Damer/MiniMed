import type { HelpSource } from '@/components/help-sources';
import { antiseizureInteractions } from '@/features/drug-interactions/antiseizure-interactions';
import { ALCOHOL_ITEM_ID } from '@/features/drug-interactions/interaction-check';
import type { PharmacologyInteractionFinding } from '@/features/medications/pharmacology/pharmacology-interactions';

const risperidoneSources: readonly HelpSource[] = [
  {
    title: 'Рисперидон-КРКА, таблетки. Общая характеристика препарата',
    publisher: 'КРКА',
    year: '2023',
    detail: 'Разделы 4.4 и 4.5, с. 7–8, 13–17',
    url: 'https://www.krka.ru/_assets/Risperidon-KRKA_CU_SmPC_25.09.2023.pdf',
  },
  {
    title: 'Лекарства, удлиняющие интервал QT',
    publisher: 'NHS Specialist Pharmacy Service',
    url: 'https://www.sps.nhs.uk/articles/commonly-used-medicines-associated-with-qt-interval-prolongation/',
  },
];

interface InteractionBrief extends PharmacologyInteractionFinding {
  readonly antiseizureCombination?: boolean;
  /** Exact interaction index slugs. Never infer a class from free text. */
  readonly partners: readonly string[];
}

const risperidone: readonly InteractionBrief[] = [
  {
    id: 'paliperidone',
    partners: ['палиперидон'],
    title: 'Палиперидон',
    severity: 'high',
    tags: ['Не рекомендуется'],
    mechanism: 'Палиперидон — активный метаболит рисперидона. Их действие может суммироваться.',
    detail: 'Одновременное применение не рекомендуется.',
  },
  {
    id: 'furosemide',
    partners: ['фуросемид'],
    title: 'Фуросемид у пожилых с деменцией',
    severity: 'high',
    tags: ['Оценить риск'],
    mechanism:
      'В двух из четырёх исследований смертность при сочетании была выше, чем при приёме каждого препарата отдельно. Причина неизвестна.',
    detail: 'Сопоставить пользу и риск сочетания, предупредить обезвоживание.',
  },
  {
    id: 'qt',
    partners: ['амиодарон', 'соталол', 'амитриптилин'],
    title: 'Амиодарон, соталол или амитриптилин',
    severity: 'high',
    tags: ['QT'],
    mechanism: 'Удлинение интервала QT повышает риск опасных желудочковых аритмий.',
    detail:
      'Оценить факторы риска, особенно дефицит калия и магния. При повышенном риске рассмотреть контроль ЭКГ и электролитов.',
  },
  {
    id: 'sedation',
    partners: [ALCOHOL_ITEM_ID, 'морфин', 'фентанил', 'диазепам', 'лоразепам'],
    title: 'Алкоголь, морфин, фентанил, диазепам или лоразепам',
    severity: 'moderate',
    tags: ['Седация'],
    mechanism: 'Могут усиливаться сонливость и заторможенность.',
    detail:
      'Исключить алкоголь. При сочетании с опиоидами или бензодиазепинами оценить выраженность седации.',
  },
  {
    id: 'inhibition',
    partners: ['флуоксетин', 'пароксетин'],
    title: 'Флуоксетин или пароксетин',
    severity: 'moderate',
    tags: ['CYP2D6'],
    mechanism:
      'Замедляют метаболизм рисперидона. Его концентрация растёт, концентрация суммарной активной фракции может меняться меньше.',
    detail:
      'При добавлении или отмене антидепрессанта врачу следует пересмотреть дозу рисперидона.',
  },
  {
    id: 'induction',
    antiseizureCombination: true,
    partners: ['карбамазепин'],
    title: 'Карбамазепин',
    severity: 'moderate',
    tags: ['CYP3A4', 'P-gp'],
    mechanism: 'Снижает концентрацию активной фракции рисперидона. Эффект может ослабнуть.',
    detail: 'При добавлении или отмене карбамазепина врачу следует пересмотреть дозу рисперидона.',
  },
];

const emergencySources: readonly HelpSource[] = [
  {
    title: 'Первая помощь при отравлении',
    publisher: 'Poison Control',
    url: 'https://www.poison.org/first-aid-for-poisonings',
  },
  {
    title: 'Первая помощь и психологическая поддержка',
    publisher: 'МЧС России',
    year: '2024',
    url: 'https://psi.mchs.gov.ru/uploads/resource/2024-09-18/pervaya-pomoshch-i-psihologicheskaya-podderzhka_1726672110372847724.pdf#page=41',
  },
];
const sedativeSources: readonly HelpSource[] = [
  {
    title: 'Опиоиды и бензодиазепины',
    publisher: 'FDA',
    year: '2016',
    url: 'https://www.fda.gov/drugs/food-and-drug-administration-overdose-prevention-framework/new-safety-measures-announced-opioid-analgesics-prescription-opioid-cough-products-and',
  },
  {
    title: 'Передозировка опиоидов',
    publisher: 'ВОЗ',
    url: 'https://www.who.int/news-room/fact-sheets/detail/opioid-overdose',
  },
];
const opioids = ['морфин', 'фентанил', 'трамадол'];
const benzodiazepines = [
  'диазепам',
  'алпразолам',
  'клоназепам',
  'лоразепам',
  'мидазолам',
  'бромдигидрохлорфенилбензодиазепин',
];
const nsaids = ['ибупрофен', 'напроксен', 'диклофенак', 'кеторолак', 'кетопрофен', 'мелоксикам'];

export interface Rule extends InteractionBrief {
  readonly drugs: readonly string[];
  readonly sources: readonly HelpSource[];
}

export const interactionRules: readonly Rule[] = [
  ...antiseizureInteractions.map((rule) => ({ ...rule, antiseizureCombination: true })),
  ...risperidone.map((entry) => ({
    ...entry,
    drugs: ['рисперидон'],
    title: `Рисперидон внутрь + ${entry.title}`,
    sources: risperidoneSources,
  })),
  {
    id: 'benzo-alcohol',
    drugs: benzodiazepines,
    partners: [ALCOHOL_ITEM_ID],
    title: 'Бензодиазепин + алкоголь',
    severity: 'high',
    tags: ['Угнетение ЦНС'],
    mechanism:
      'Алкоголь усиливает седативное действие. Возможны потеря сознания и угнетение дыхания.',
    detail:
      'Если сочетание уже принято, срочно обратиться за медицинской помощью. Не оставлять человека одного, следить за дыханием.',
    sources: [
      {
        title: 'Безопасность бензодиазепинов',
        publisher: 'FDA',
        year: '2020',
        url: 'https://www.fda.gov/drugs/drug-safety-and-availability/fda-requiring-boxed-warning-updated-improve-safe-use-benzodiazepine-drug-class',
      },
    ],
  },
  {
    id: 'opioid-sedative',
    drugs: opioids,
    partners: [...benzodiazepines, ALCOHOL_ITEM_ID],
    title: 'Опиоид + бензодиазепин или алкоголь',
    severity: 'high',
    tags: ['Угнетение дыхания'],
    mechanism: 'Суммируется угнетение ЦНС. Возможны глубокая сонливость, редкое дыхание и кома.',
    detail:
      'При трудном пробуждении или нарушении дыхания немедленно вызвать 112. При подозрении на передозировку опиоидом применить доступный налоксон по инструкции, наблюдать до приезда помощи.',
    sources: sedativeSources,
  },
  {
    id: 'tramadol-serotonin',
    drugs: ['трамадол'],
    partners: [
      'сертралин',
      'циталопрам',
      'эсциталопрам',
      'пароксетин',
      'флуоксетин',
      'флувоксамин',
      'дулоксетин',
      'венлафаксин',
      'амитриптилин',
      'кломипрамин',
      'имипрамин',
    ],
    title: 'Трамадол + серотонинергический антидепрессант',
    severity: 'high',
    tags: ['Серотониновый синдром'],
    mechanism:
      'Усиление серотонинергической передачи. Характерны возбуждение, потливость, тремор, клонус и гиперрефлексия.',
    detail:
      'При подозрении на синдром срочно вызвать 112. Сообщить о начале лечения и недавних изменениях доз.',
    sources: [
      {
        title: 'Опиоиды и серотонинергические средства',
        publisher: 'Medsafe',
        year: '2022',
        url: 'https://www.medsafe.govt.nz/Profs/PUArticles/September2022/Opioids-and-serotonergic%20medicines-risk-of-serotonin-syndrome.html',
      },
    ],
  },
  {
    id: 'warfarin-nsaid',
    drugs: ['варфарин'],
    partners: nsaids,
    title: 'Варфарин + НПВП',
    severity: 'high',
    tags: ['Кровотечение'],
    mechanism: 'На фоне антикоагуляции НПВП повышают риск кровотечения, в том числе из ЖКТ.',
    detail:
      'Согласовать обезболивание с врачом. При рвоте кровью, чёрном стуле или неостанавливающемся кровотечении вызвать 112.',
    sources: [
      {
        title: 'Варфарин. Кровотечения и сочетания с лекарствами',
        publisher: 'NHS',
        url: 'https://www.nhs.uk/medicines/warfarin/',
      },
    ],
  },
  {
    id: 'lithium-nsaid',
    drugs: ['лития-карбонат'],
    partners: nsaids,
    title: 'Лития карбонат + НПВП',
    severity: 'high',
    tags: ['Токсичность лития'],
    mechanism:
      'Концентрация лития может вырасти. Признаки интоксикации включают рвоту, грубый тремор, шаткость и спутанность сознания.',
    detail:
      'При этих признаках нужна экстренная оценка. Врачу срочно проверить литий в крови, электролиты и функцию почек.',
    sources: [
      {
        title: 'Литий и другие препараты',
        publisher: 'NHS',
        url: 'https://www.nhs.uk/medicines/lithium/',
      },
      {
        title: 'Контроль терапии литием',
        publisher: 'NHS SPS',
        url: 'https://sps.nhs.uk/monitorings/lithium-monitoring/',
      },
    ],
  },
  {
    id: 'sildenafil-nitrates',
    drugs: ['силденафил'],
    partners: ['нитроглицерин', 'изосорбида-динитрат', 'изосорбида-мононитрат'],
    title: 'Силденафил + нитраты',
    severity: 'high',
    tags: ['Гипотензия', 'Противопоказано'],
    mechanism:
      'Сосудорасширяющие эффекты складываются. Возможно резкое падение артериального давления.',
    detail:
      'Если уже приняли вместе, срочно обратиться за медицинской помощью. При боли в груди или обмороке вызвать 112. Сообщить время приёма силденафила, не принимать нитраты при такой боли.',
    sources: [
      {
        title: 'Силденафил и нитраты',
        publisher: 'NHS',
        url: 'https://www.nhs.uk/medicines/sildenafil-viagra/',
      },
    ],
  },
];

export function sourcesForInteractions(rules: readonly Rule[]): readonly HelpSource[] {
  return [...new Set([...rules.flatMap((rule) => rule.sources), ...emergencySources])];
}
export const briefSources = sourcesForInteractions(interactionRules);

export function interactionBriefs(first: string, second?: string): readonly Rule[] {
  const matches = (rule: Rule, a: string, b?: string) =>
    rule.drugs.includes(a) && (b === undefined || rule.partners.includes(b));
  return interactionRules.filter(
    (rule) =>
      matches(rule, first, second) ||
      (second === undefined ? rule.partners.includes(first) : matches(rule, second, first)),
  );
}

export function drugInteractionBriefs(inn: string): readonly Rule[] {
  return interactionBriefs(inn.trim().toLocaleLowerCase('ru-RU').replace(/\s+/gu, '-'));
}
