import {
  ADDITIONAL_NEUROLOGY_CARDS,
  CARDIOLOGY_CARDS,
} from '@/features/medications/flashcards/specialty-flashcards';
import type { MedicationProduct } from '@/features/medications/medication-record';
import {
  CLINICAL_EFFECT_LEVEL_TEXT,
  CLINICAL_EFFECT_META,
  type DrugPharmacologyProfile,
  normalizeInnLookupKey,
} from '@/features/medications/pharmacology/drug-pharmacology-schema';
import {
  lookupDrugPharmacology,
  PSYCHOTROPIC_PHARMACOLOGY_PROFILES,
} from '@/features/medications/pharmacology/psychotropic-pharmacology';
import type { ItemCollectionsState } from '@/state/item-collections';

export interface MedicationFlashcardFact {
  readonly label: string;
  readonly value: string;
}

export interface MedicationFlashcard {
  readonly id: string;
  /** Primary drug name / INN shown on the front (in term→facts mode). */
  readonly title: string;
  /** Trade names or short class cue. */
  readonly subtitle: string;
  /** Compact hint shown on the prompt side in facts→drug mode. */
  readonly promptClue: string;
  /** Structured facts revealed on the back of the card. */
  readonly facts: readonly MedicationFlashcardFact[];
  /** Optional INN / query to jump to the medication card in MiniMed. */
  readonly lookupQuery: string;
  /** Optional direct official document id when built from user collections. */
  readonly documentId?: string;
}

export type FlashcardDeckOrigin = 'preset' | 'collection' | 'custom';

export interface MedicationFlashcardDeck {
  readonly kind?: 'clinical';
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly origin: FlashcardDeckOrigin;
  readonly cards: readonly MedicationFlashcard[];
}

export type FlashcardStudyDirection = 'drug-to-facts' | 'facts-to-drug';

export interface FlashcardSessionState {
  readonly queue: readonly MedicationFlashcard[];
  readonly knownIds: readonly string[];
  readonly repeatCount: number;
  readonly totalUnique: number;
}

function capitalizeRu(value: string): string {
  const trimmed = value.trim();
  return trimmed ? trimmed.charAt(0).toLocaleUpperCase('ru-RU') + trimmed.slice(1) : trimmed;
}

function cardFromPharmacologyProfile(profile: DrugPharmacologyProfile): MedicationFlashcard {
  const inn = capitalizeRu(profile.inns[0] ?? 'Препарат');
  const topReceptors = profile.receptors
    .slice(0, 4)
    .map((item) => `${item.receptor} (${item.action.split(',')[0]})`)
    .join('; ');
  const keyEffects = profile.effects
    .filter((metric) => metric.level >= 2)
    .toSorted((left, right) => right.level - left.level)
    .slice(0, 4)
    .map(
      (metric) =>
        `${CLINICAL_EFFECT_META[metric.kind].shortLabel} ${CLINICAL_EFFECT_LEVEL_TEXT[metric.level]}`,
    )
    .join(', ');
  const doseShift = profile.doseDependentEffects
    ?.map((tier) => `${tier.doseRange}: ${tier.clinicalEffect}`)
    .join(' · ');

  const facts: MedicationFlashcardFact[] = [
    { label: 'Класс', value: profile.classLabel },
    { label: 'Мишени / рецепторы', value: topReceptors },
    {
      label: 't½ и доза',
      value: `${profile.pk.halfLife}${profile.pk.typicalDose ? ` · ${profile.pk.typicalDose}` : ''}`,
    },
  ];
  if (keyEffects) facts.push({ label: 'Ключевые эффекты', value: keyEffects });
  if (profile.pk.metabolism) facts.push({ label: 'Метаболизм', value: profile.pk.metabolism });
  if (doseShift) facts.push({ label: 'Дозозависимость', value: doseShift });

  return {
    id: `psych:${normalizeInnLookupKey(inn)}`,
    title: inn,
    subtitle: profile.aliases?.length
      ? profile.aliases.slice(0, 2).map(capitalizeRu).join(', ')
      : profile.classLabel,
    promptClue: `${profile.classLabel}. Мишени: ${profile.receptors
      .slice(0, 3)
      .map((item) => item.receptor)
      .join(', ')}. ${keyEffects || profile.pk.halfLife}`,
    facts,
    lookupQuery: inn,
  };
}

const NEUROLOGY_CARDS: readonly MedicationFlashcard[] = [
  {
    id: 'neuro:levetiracetam',
    title: 'Леветирацетам',
    subtitle: 'Противоэпилептический (SV2A)',
    promptClue:
      'Связывает белок синаптических везикул SV2A; почти без CYP-взаимодействий, почечный клиренс',
    facts: [
      {
        label: 'Механизм',
        value: 'Модуляция белка синаптических везикул SV2A (снижает выброс глутамата)',
      },
      {
        label: 'Показания',
        value:
          'Фокальные и генерализованные тонико-клонические/миоклонические приступы; статус (2-я линия)',
      },
      {
        label: 'Доза (взр.)',
        value: 'Старт 500 мг 2 р/сут → 1000–1500 мг 2 р/сут (коррекция по СКФ)',
      },
      {
        label: 'Риски',
        value:
          'Раздражительность, поведенческие сдвиги (агрессия, депрессия), сонливость; коррекция при ХБП',
      },
    ],
    lookupQuery: 'леветирацетам',
  },
  {
    id: 'neuro:carbamazepine',
    title: 'Карбамазепин',
    subtitle: 'Блокатор Na⁺-каналов · сильный индуктор CYP3A4',
    promptClue:
      'Препарат выбора при невралгии тройничного нерва и фокальной эпилепсии; аутоиндукция CYP3A4',
    facts: [
      {
        label: 'Механизм',
        value: 'Блокада потенциал-зависимых Na⁺-каналов в инактивированном состоянии',
      },
      { label: 'Показания', value: 'Фокальные приступы, невралгия тройничного нерва, БАР' },
      { label: 'Доза (взр.)', value: '200–1200 мг/сут (плавная титрация; TDM 4–12 мкг/мл)' },
      {
        label: 'Риски',
        value:
          'Гипонатриемия, ССД/ТЭН (HLA-B*1502), аплазия костного мозга, атаксия; ухудшает абсансы/миоклонии',
      },
    ],
    lookupQuery: 'карбамазепин',
  },
  {
    id: 'neuro:valproate',
    title: 'Вальпроевая кислота',
    subtitle: 'Широкий спектр ПЭП · ингибитор CYP/UGT',
    promptClue:
      'Базовый препарат при идиопатической генерализованной эпилепсии (абсансы, миоклонии); высокий тератогенный риск',
    facts: [
      {
        label: 'Механизм',
        value: 'Ингибирование ГАМК-трансаминазы + блокада Na⁺ и T-Ca²⁺ каналов',
      },
      {
        label: 'Показания',
        value: 'Генерализованные и фокальные приступы, эпистатус, профилактика мигрени, БАР',
      },
      { label: 'Доза (взр.)', value: '600–2000 мг/сут (TDM 50–100 мкг/мл)' },
      {
        label: 'Риски',
        value:
          'Тератогенность (противопоказан женщинам репродуктивного возраста без строгой программы), гепатотоксичность, гипераммониемия, тромбоцитопения, набор веса',
      },
    ],
    lookupQuery: 'вальпроевая кислота',
  },
  {
    id: 'neuro:lamotrigine',
    title: 'Ламотриджин',
    subtitle: 'Блокатор Na⁺-каналов · строгая медленная титрация',
    promptClue:
      'Фокальная/генерализованная эпилепсия и биполярная депрессия; вальпроат удваивает его уровень',
    facts: [
      { label: 'Механизм', value: 'Стабилизация Na⁺-каналов → снижение высвобождения глутамата' },
      {
        label: 'Показания',
        value:
          'Фокальные и некоторые генерализованные приступы; профилактика депрессивных эпизодов при БАР',
      },
      {
        label: 'Доза (взр.)',
        value: 'Старт 25 мг (с вальпроатом 25 мг через день!) → целевая 100–400 мг/сут',
      },
      {
        label: 'Риски',
        value:
          'Синдром Стивенса–Джонсона при быстрой титрации; кожные высыпания требуют немедленной оценки',
      },
    ],
    lookupQuery: 'ламотриджин',
  },
  {
    id: 'neuro:topiramate',
    title: 'Топирамат',
    subtitle: 'ПЭП и профилактика мигрени',
    promptClue:
      'Блокада Na⁺/AMPA, усиление ГАМК-А, ингибитор карбоангидразы → снижение веса, парестезии, нефролитиаз',
    facts: [
      {
        label: 'Механизм',
        value:
          'Блокада Na⁺ и AMPA/каинатных рецепторов, усиление ГАМК-А, ингибирование карбоангидразы',
      },
      {
        label: 'Показания',
        value: 'Эпилепсия (фокальная и генерализованная), профилактика мигрени',
      },
      {
        label: 'Доза (взр.)',
        value: 'Мигрень 50–100 мг/сут; эпилепсия 100–400 мг/сут (титрация с 25 мг)',
      },
      {
        label: 'Риски',
        value:
          'Когнитивное замедление, парестезии, нефролитиаз, острая миопия/глаукома, снижение веса, тератогенность',
      },
    ],
    lookupQuery: 'топирамат',
  },
  {
    id: 'neuro:gabapentin',
    title: 'Габапентин',
    subtitle: 'α2δ-лиганд Ca²⁺-каналов',
    promptClue:
      'Первая линия нейропатической боли; насыщаемое всасывание и 100% почечное выведение',
    facts: [
      {
        label: 'Механизм',
        value: 'Связывание с α2δ-субъединицей потенциал-зависимых Ca²⁺-каналов',
      },
      {
        label: 'Показания',
        value:
          'Нейропатическая боль (постгерпетическая, диабетическая), доп. терапия фокальных приступов',
      },
      { label: 'Доза (взр.)', value: '300 мг/сут → 900–3600 мг/сут в 3 приёма (коррекция по СКФ)' },
      {
        label: 'Риски',
        value:
          'Головокружение, сонливость, периферические отёки; усиление угнетения дыхания с опиоидами',
      },
    ],
    lookupQuery: 'габапентин',
  },
  {
    id: 'neuro:pregabalin',
    title: 'Прегабалин',
    subtitle: 'α2δ-лиганд с линейной фармакокинетикой',
    promptClue:
      'Нейропатическая боль, фибромиалгия и ГТР; линейная биодоступность >90%, приём 2 р/сут',
    facts: [
      { label: 'Механизм', value: 'Лиганд α2δ-субъединицы пресинаптических Ca²⁺-каналов' },
      { label: 'Показания', value: 'Нейропатическая боль, ГТР, фибромиалгия, фокальная эпилепсия' },
      { label: 'Доза (взр.)', value: '150–600 мг/сут в 2 приёма (коррекция по СКФ)' },
      {
        label: 'Риски',
        value: 'Головокружение, седация, отёки, набор веса, риск злоупотребления и синдрома отмены',
      },
    ],
    lookupQuery: 'прегабалин',
  },
  {
    id: 'neuro:levodopa',
    title: 'Леводопа + Карбидопа / Бенсеразид',
    subtitle: 'Предшественник дофамина + ингибитор ДДК',
    promptClue:
      'Самая эффективная терапия моторных симптомов болезни Паркинсона; феномен «истощения дозы» и дискинезии',
    facts: [
      {
        label: 'Механизм',
        value:
          'Леводопа пересекает ГЭБ → превращается в дофамин; карбидопа/бенсеразид блокируют периферическую ДДК',
      },
      { label: 'Показания', value: 'Болезнь Паркинсона (гипокинезия, ригидность, тремор)' },
      {
        label: 'Приём',
        value: 'За 30–40 мин до еды (белок пищи конкурирует за транспорт через ГЭБ)',
      },
      {
        label: 'Риски',
        value:
          'Моторные флуктуации, дискинезии, ортостаз, тошнота, зрительные галлюцинации; резкая отмена → ЗНС-подобный синдром',
      },
    ],
    lookupQuery: 'леводопа',
  },
  {
    id: 'neuro:sumatriptan',
    title: 'Суматриптан',
    subtitle: 'Агонист 5-HT₁B/1D (триптан)',
    promptClue:
      'Купирование приступа мигрени; противопоказан при ИБС, неконтролируемой АГ и инсульте',
    facts: [
      {
        label: 'Механизм',
        value: 'Агонизм 5-HT₁B/1D → сужение менингеальных сосудов и торможение выброса CGRP',
      },
      {
        label: 'Показания',
        value:
          'Острое купирование приступа мигрени и кластерной головной боли (в начале фазы боли)',
      },
      { label: 'Доза (взр.)', value: '50–100 мг внутрь (повтор ≥2 ч, макс. 200–300 мг/сут)' },
      {
        label: 'Риски',
        value:
          'Коронарный спазм (противопоказан при ИБС/ТИА/инсульте), абузусная ГБ при >10 дн/мес',
      },
    ],
    lookupQuery: 'суматриптан',
  },
  {
    id: 'neuro:baclofen',
    title: 'Баклофен',
    subtitle: 'Агонист ГАМК-B (центральный миорелаксант)',
    promptClue:
      'Спастичность при РС и поражении спинного мозга; резкая отмена вызывает тяжёлый синдром отмены и судороги',
    facts: [
      {
        label: 'Механизм',
        value:
          'Агонизм ГАМК-B рецепторов спинного мозга → торможение моно- и полисинаптических рефлексов',
      },
      {
        label: 'Показания',
        value: 'Спастичность при рассеянном склерозе, травмах спинного мозга, ДЦП',
      },
      {
        label: 'Доза (взр.)',
        value: 'Старт 5 мг 3 р/сут → обычно 30–75 мг/сут (отмена только постепенно!)',
      },
      {
        label: 'Риски',
        value:
          'Мышечная слабость, седация, гипотензия; при резкой отмене — делирий, гипертермия, судороги',
      },
    ],
    lookupQuery: 'баклофен',
  },
  {
    id: 'neuro:tizanidine',
    title: 'Тизанидин',
    subtitle: 'Центральный α₂-агонист (миорелаксант)',
    promptClue:
      'Миорелаксант при спастичности и миофасциальной боли; категорически несовместим с флувоксамином и ципрофлоксацином',
    facts: [
      {
        label: 'Механизм',
        value:
          'Агонизм центральных α₂-адренорецепторов → подавление полисинаптических спинальных рефлексов',
      },
      { label: 'Показания', value: 'Болезненный мышечный спазм, спастичность при поражении ЦНС' },
      { label: 'Доза (взр.)', value: '2–4 мг 1–3 р/сут (макс. 36 мг/сут при спастичности)' },
      {
        label: 'Риски',
        value:
          'Гипотензия, выраженная седация, гепатотоксичность; мощное взаимодействие с ингибиторами CYP1A2 (флувоксамин, ципрофлоксацин)',
      },
    ],
    lookupQuery: 'тизанидин',
  },
  {
    id: 'neuro:memantine',
    title: 'Мемантин',
    subtitle: 'Неконкурентный антагонист NMDA',
    promptClue:
      'Умеренная и тяжёлая болезнь Альцгеймера; снижает глутаматную эксайтотоксичность, титрация по 5 мг/нед',
    facts: [
      {
        label: 'Механизм',
        value:
          'Потенциал-зависимый антагонизм NMDA-рецепторов → защита от патологического шума глутамата',
      },
      { label: 'Показания', value: 'Деменция средней и тяжёлой степени при болезни Альцгеймера' },
      {
        label: 'Доза (взр.)',
        value: '5 → 10 → 15 → 20 мг/сут (+5 мг каждую неделю; при тяжёлой ХБП макс. 10 мг)',
      },
      {
        label: 'Риски',
        value:
          'Головокружение, головная боль, запор, спутанность; редкое снижение судорожного порога',
      },
    ],
    lookupQuery: 'мемантин',
  },
];

const ICU_CARDS: readonly MedicationFlashcard[] = [
  {
    id: 'icu:epinephrine',
    title: 'Эпинефрин (Адреналин)',
    subtitle: 'α₁, α₂, β₁, β₂-адреномиметик',
    promptClue:
      'Препарат первой линии при анафилаксии (в/м в бедро) и остановке кровообращения (СЛР)',
    facts: [
      {
        label: 'Механизм',
        value:
          'Стимуляция β₁/β₂ (малые дозы: ЧСС, сократимость, бронходилатация) и α₁ (высокие дозы: вазоконстрикция)',
      },
      {
        label: 'Анафилаксия',
        value:
          '0,3–0,5 мг (взр.) / 0,01 мг/кг (дети) в/м в переднебоковую поверхность бедра; повтор через 5–15 мин',
      },
      { label: 'СЛР', value: '1 мг в/в (или в/к) каждые 3–5 мин' },
      {
        label: 'Риски',
        value:
          'Тахиаритмии, ишемия миокарда, резкая АГ (особенно при в/в болюсе без показаний), некроз при экстравазации',
      },
    ],
    lookupQuery: 'эпинефрин',
  },
  {
    id: 'icu:norepinephrine',
    title: 'Норэпинефрин (Норадреналин)',
    subtitle: 'Вазопрессор 1-й линии при септическом шоке',
    promptClue:
      'Мощный α₁ + умеренный β₁-агонист; поднимает САД ≥65 мм рт. ст. при минимальной тахикардии',
    facts: [
      {
        label: 'Механизм',
        value: 'Преимущественно α₁-вазоконстрикция + умеренное β₁-инотропное действие',
      },
      {
        label: 'Показания',
        value: 'Септический и дистрибутивный шок (вазопрессор 1-й линии), рефрактерная гипотензия',
      },
      {
        label: 'Инфузия',
        value:
          '0,05–1+ мкг/кг/мин в/в через инфузомат (предпочтительно ЦВК; периферия — кратковременно с контролем)',
      },
      {
        label: 'Риски',
        value: 'Ишемия тканей и некроз при экстравазации, аритмии, периферический вазоспазм',
      },
    ],
    lookupQuery: 'норэпинефрин',
  },
  {
    id: 'icu:atropine',
    title: 'Атропин',
    subtitle: 'М-холиноблокатор · симптоматическая брадикардия',
    promptClue:
      'Симптоматическая синусовая брадикардия, АВ-блокада узлового уровня и отравление ФОС',
    facts: [
      {
        label: 'Механизм',
        value:
          'Конкурентная блокада M₂-рецепторов синусового и АВ-узла (снятие вагусного торможения)',
      },
      {
        label: 'Брадикардия',
        value:
          '0,5–1 мг в/в каждые 3–5 мин (макс. 3 мг); дозы <0,5 мг могут вызывать парадоксальную брадикардию',
      },
      {
        label: 'Отравление ФОС',
        value: 'Высокие титруемые дозы до атропинизации (исчезновение бронхореи)',
      },
      {
        label: 'Риски',
        value:
          'Неэффективен при инфранодальной АВ-блокаде II (Мобитц II) / III ст.; делирий, тахикардия, задержка мочи',
      },
    ],
    lookupQuery: 'атропин',
  },
  {
    id: 'icu:amiodarone',
    title: 'Амиодарон',
    subtitle: 'Антиаритмик III класса (K⁺/Na⁺/Ca²⁺/β)',
    promptClue:
      'Рефрактерная ФЖ/ЖТ без пульса (300 мг в/в), нестабильные ЖТ и контроль ритма при ФП',
    facts: [
      {
        label: 'Механизм',
        value:
          'Блокада калиевых каналов (удлиняет потенциал действия) + свойства классов I, II, IV',
      },
      {
        label: 'СЛР / ЖТ',
        value:
          'ФЖ/ЖТ без пульса: 300 мг в/в после 3-го разряда (+150 мг); стабильная ЖТ: 150 мг за 10 мин → инфузия',
      },
      { label: 'Фармакокинетика', value: 'Огромный t½ (25–100 суток), разведение на 5% декстрозе' },
      {
        label: 'Риски',
        value:
          'Гипотензия при быстром введении, брадикардия, QTc, при длительном приёме — щитовидная железа, лёгкие, печень, роговица',
      },
    ],
    lookupQuery: 'амиодарон',
  },
  {
    id: 'icu:magnesium',
    title: 'Магния сульфат',
    subtitle: 'Torsades de pointes · эклампсия · тяжёлая астма',
    promptClue:
      'Препарат выбора при пируэтной тахикардии (TdP) и профилактике/купировании судорог при преэклампсии',
    facts: [
      {
        label: 'Механизм',
        value:
          'Физиологический антагонист Ca²⁺, стабилизация мембран кардиомиоцитов и ЦНС, бронходилатация',
      },
      {
        label: 'Дозировки',
        value:
          'TdP / тяжёлая астма: 2 г в/в за 10–20 мин; эклампсия: 4 г в/в насыщение → 1 г/ч инфузия',
      },
      {
        label: 'Мониторинг',
        value: 'Коленные рефлексы, ЧДД, диурез (при передозировке антидот — кальция глюконат!)',
      },
      {
        label: 'Риски',
        value: 'Угнетение дыхания, гипотензия, арефлексия, АВ-блокада при почечной недостаточности',
      },
    ],
    lookupQuery: 'магния сульфат',
  },
  {
    id: 'icu:propofol',
    title: 'Пропофол',
    subtitle: 'В/в анестетик и седация на ИВЛ (ГАМК-А)',
    promptClue:
      'Быстрая индукция и управляемая седация на ИВЛ; риск гипотензии и синдрома инфузии пропофола (PRIS)',
    facts: [
      {
        label: 'Механизм',
        value: 'Потенцирование ГАМК-А рецепторов (быстрое начало 30 с, быстрое пробуждение)',
      },
      {
        label: 'Дозы',
        value: 'Индукция 1,5–2,5 мг/кг в/в (снижать при шоке/пожилым!); седация ОРИТ 0,3–4 мг/кг/ч',
      },
      {
        label: 'Риски',
        value:
          'Вазодилатация/гипотензия, апноэ, гипертриглицеридемия, PRIS (метаболический ацидоз, рабдомиолиз, брадикардия при >4 мг/кг/ч >48 ч)',
      },
    ],
    lookupQuery: 'пропофол',
  },
  {
    id: 'icu:midazolam',
    title: 'Мидазолам',
    subtitle: 'Короткодействующий бензодиазепин (ГАМК-А)',
    promptClue:
      'Эпистатус (в/м 10 мг / в/в), процедурная седация и седация в ОРИТ; антидот — флумазенил',
    facts: [
      {
        label: 'Механизм',
        value:
          'Аллостерическая модуляция ГАМК-А рецепторов (анксиолизис, амнезия, противосудорожный эффект)',
      },
      {
        label: 'Показания',
        value: 'Эпилептический статус (1-я линия при отсутствии в/в доступа — 10 мг в/м), седация',
      },
      {
        label: 'Риски',
        value:
          'Угнетение дыхания, гипотензия, кумуляция активного метаболита при ХБП, повышенный риск делирия в ОРИТ',
      },
    ],
    lookupQuery: 'мидазолам',
  },
  {
    id: 'icu:naloxone',
    title: 'Налоксон',
    subtitle: 'Антагонист μ-опиоидных рецепторов',
    promptClue:
      'Антидот при передозировке опиоидов и угнетении дыхания; действует короче многих опиоидов (30–90 мин)',
    facts: [
      { label: 'Механизм', value: 'Конкурентный антагонизм опиоидных рецепторов (μ > κ, δ)' },
      {
        label: 'Дозировка',
        value:
          'Титровать по 0,04–0,4 мг в/в каждые 2–3 мин до восстановления дыхания (не до полного пробуждения при зависимости)',
      },
      {
        label: 'Риски',
        value:
          'Рецидив угнетения дыхания через 30–60 мин (нужно наблюдение!), острая опиоидная абстиненция, отёк лёгких',
      },
    ],
    lookupQuery: 'налоксон',
  },
  {
    id: 'icu:flumazenil',
    title: 'Флумазенил',
    subtitle: 'Антагонист бензодиазепинового сайта ГАМК-А',
    promptClue:
      'Реверсия ятрогенной бензодиазепиновой седации; опасен судорогами при смешанных передозировках с ТЦА',
    facts: [
      {
        label: 'Механизм',
        value: 'Конкурентная блокада бензодиазепинового сайта рецептора ГАМК-А',
      },
      { label: 'Дозировка', value: '0,2 мг в/в за 15–30 с, повторно по 0,1–0,2 мг (макс. 1–2 мг)' },
      {
        label: 'Риски',
        value:
          'Противопоказан при сочетанной передозировке ТЦА/проконвульсантов и хронической зависимости (риск рефрактерных судорог); короткий t½ (~50 мин)',
      },
    ],
    lookupQuery: 'флумазенил',
  },
  {
    id: 'icu:txa',
    title: 'Транексамовая кислота',
    subtitle: 'Антифибринолитик (ингибитор плазминогена)',
    promptClue:
      'Травматическое и послеродовое кровотечение — наибольшая польза в первые 3 часа (CRASH-2 / WOMAN)',
    facts: [
      {
        label: 'Механизм',
        value: 'Блокирует лизин-связывающие сайты плазминогена → тормозит фибринолиз',
      },
      {
        label: 'Дозировка',
        value: '1 г в/в за 10 мин в первые ≤3 ч от травмы/кровотечения, затем 1 г инфузией за 8 ч',
      },
      {
        label: 'Риски',
        value:
          'Тромбоэмболии, дозозависимые судороги (при высоких дозах и ХБП); введение >3 ч после травмы не улучшает выживаемость',
      },
    ],
    lookupQuery: 'транексамовая кислота',
  },
  {
    id: 'icu:furosemide',
    title: 'Фуросемид',
    subtitle: 'Петлевой диуретик (NKCC2) · ототоксичность при болюсе',
    promptClue:
      'Острый кардиогенный отёк лёгких и перегрузка объёмом; высокие быстрые в/в дозы ототоксичны',
    facts: [
      {
        label: 'Механизм',
        value: 'Ингибирование Na⁺-K⁺-2Cl⁻-котранспортёра в восходящей петле Генле',
      },
      {
        label: 'Дозировка',
        value:
          '20–40 мг в/в медленно (при хроническом приёме — 1–2,5× домашняя доза; скорость ≤4 мг/мин при больших дозах)',
      },
      {
        label: 'Риски',
        value:
          'Гипокалиемия, гипомагниемия, гиповолемия, метаболический алкалоз, обратимая/стойкая ототоксичность при быстром болюсе',
      },
    ],
    lookupQuery: 'фуросемид',
  },
  {
    id: 'icu:dexamethasone',
    title: 'Дексаметазон',
    subtitle: 'Глюкокортикостероид без минералокортикоидной активности',
    promptClue:
      'Отёк мозга при опухолях, тяжёлый круп, бактериальный менингит (до/с антибиотиком), кислородозависимый COVID-19',
    facts: [
      {
        label: 'Механизм',
        value:
          'Мощное противовоспалительное и мембраностабилизирующее действие (t½ биологич. 36–54 ч)',
      },
      {
        label: 'Дозировки',
        value:
          'Менингит: 0,15 мг/кг (взр. 10 мг) в/в каждые 6 ч ×4 сут; круп у детей: 0,15–0,6 мг/кг однократно; отёк мозга: 8–10 мг в/в → 4 мг 4 р/сут',
      },
      {
        label: 'Риски',
        value: 'Гипергликемия, делирий/психоз, желудочно-кишечное кровотечение, иммуносупрессия',
      },
    ],
    lookupQuery: 'дексаметазон',
  },
];

export const READY_FLASHCARD_DECKS: readonly MedicationFlashcardDeck[] = [
  {
    id: 'preset:psychiatry',
    title: 'Психиатрия',
    subtitle:
      'Антипсихотики, антидепрессанты, нормотимики, анксиолитики (рецепторы, эффекты, дозы)',
    origin: 'preset',
    cards: PSYCHOTROPIC_PHARMACOLOGY_PROFILES.map(cardFromPharmacologyProfile),
  },
  {
    id: 'preset:neurology',
    title: 'Неврология',
    subtitle:
      'Противоэпилептические, болезнь Паркинсона, мигрень, нейропатическая боль, спастичность',
    origin: 'preset',
    cards: [...NEUROLOGY_CARDS, ...ADDITIONAL_NEUROLOGY_CARDS],
  },
  {
    id: 'preset:cardiology',
    title: 'Кардиология',
    subtitle:
      'Гипертензия, сердечная недостаточность, аритмии, липиды и антитромботическая терапия',
    origin: 'preset',
    cards: CARDIOLOGY_CARDS,
  },
  {
    id: 'preset:icu',
    title: 'Реанимация (ОРИТ)',
    subtitle: 'Вазопрессоры, антиаритмики, седация на ИВЛ, антидоты, неотложная терапия',
    origin: 'preset',
    cards: ICU_CARDS,
  },
];

function buildCardFromProductOrTitle(
  id: string,
  title: string,
  productsByKey: ReadonlyMap<string, MedicationProduct>,
  documentId?: string,
): MedicationFlashcard {
  const key = normalizeInnLookupKey(title);
  const pharmacology = lookupDrugPharmacology(title);
  if (pharmacology) {
    const base = cardFromPharmacologyProfile(pharmacology);
    return {
      ...base,
      id,
      title: title.trim() || base.title,
      ...(documentId ? { documentId } : {}),
    };
  }
  const product = productsByKey.get(key);
  if (product) {
    const form = product.presentations[0];
    const facts: MedicationFlashcardFact[] = [
      { label: 'МНН', value: product.inn || '—' },
      {
        label: 'Форма и дозировка',
        value: [form?.dosageForm, form?.strength].filter(Boolean).join(' · ') || 'По инструкции',
      },
    ];
    if (product.pharmacotherapeuticGroups.length > 0) {
      facts.push({ label: 'Группа', value: product.pharmacotherapeuticGroups.join('; ') });
    }
    if (product.shortDescription) {
      facts.push({ label: 'Описание', value: product.shortDescription.slice(0, 220) });
    }
    return {
      id,
      title: product.tradeName || title,
      subtitle: product.inn || product.registrationStatus,
      promptClue:
        `${product.pharmacotherapeuticGroups[0] ?? 'Препарат'}. ${form?.dosageForm ?? ''} ${form?.strength ?? ''}`.trim(),
      facts,
      lookupQuery: product.inn || product.tradeName,
      documentId:
        product.instructionDocumentId ?? product.mnnDocumentId ?? product.registrationDocumentId,
    };
  }
  return {
    id,
    title: title.trim() || id,
    subtitle: 'Из вашего набора',
    promptClue: 'Откройте карточку препарата для проверки дозировок и противопоказаний',
    facts: [{ label: 'Источник', value: 'Сохранённый препарат из пользовательской коллекции' }],
    lookupQuery: title.trim() || id,
    ...(documentId ? { documentId } : {}),
  };
}

/**
 * Builds flashcard decks from the doctor's own favourites and named collections (`item-collections.ts`).
 */
export function buildUserCollectionDecks(
  collectionsState: ItemCollectionsState,
  products: readonly MedicationProduct[],
): readonly MedicationFlashcardDeck[] {
  const productsByKey = new Map<string, MedicationProduct>();
  for (const product of products) {
    if (product.tradeName) productsByKey.set(normalizeInnLookupKey(product.tradeName), product);
    if (product.inn) productsByKey.set(normalizeInnLookupKey(product.inn), product);
  }
  const productIds = new Set<string>();
  for (const product of products) {
    productIds.add(product.registrationDocumentId);
    if (product.mnnDocumentId) productIds.add(product.mnnDocumentId);
    if (product.instructionDocumentId) productIds.add(product.instructionDocumentId);
  }

  const isMedicationRef = (item: {
    readonly kind: string;
    readonly id: string;
    readonly title?: string;
    readonly documentKind?: string;
  }): boolean => {
    if (item.kind !== 'document') return false;
    if (item.documentKind === 'medication') return true;
    if (productIds.has(item.id)) return true;
    if (item.id.includes('esklp.') || item.id.includes('grls.') || item.id.includes('allmed.')) {
      return true;
    }
    return Boolean(item.title && lookupDrugPharmacology(item.title));
  };

  const decks: MedicationFlashcardDeck[] = [];
  const favMeds = collectionsState.favorites.filter(isMedicationRef);
  if (favMeds.length > 0) {
    decks.push({
      id: 'user:favorites',
      title: 'Избранные препараты',
      subtitle: 'Препараты, отмеченные звёздочкой на этом устройстве',
      origin: 'collection',
      cards: favMeds.map((item) =>
        buildCardFromProductOrTitle(
          `fav:${item.id}`,
          item.title ?? item.id,
          productsByKey,
          item.id,
        ),
      ),
    });
  }

  for (const collection of collectionsState.collections) {
    const meds = collection.items.filter(isMedicationRef);
    if (meds.length === 0) continue;
    decks.push({
      id: `user:${collection.id}`,
      title: collection.name,
      subtitle: 'Ваш набор препаратов',
      origin: 'collection',
      cards: meds.map((item) =>
        buildCardFromProductOrTitle(
          `col:${collection.id}:${item.id}`,
          item.title ?? item.id,
          productsByKey,
          item.id,
        ),
      ),
    });
  }

  return decks;
}

/** Builds a custom flashcard deck from an ad-hoc list of selected catalog products. */
export function buildCustomFlashcardDeck(
  selectedProducts: readonly MedicationProduct[],
): MedicationFlashcardDeck {
  const productsByKey = new Map<string, MedicationProduct>();
  for (const product of selectedProducts) {
    if (product.tradeName) productsByKey.set(normalizeInnLookupKey(product.tradeName), product);
    if (product.inn) productsByKey.set(normalizeInnLookupKey(product.inn), product);
  }
  return {
    id: 'custom:selection',
    title: 'Мой выбор',
    subtitle: 'Выбранные вручную препараты из каталога',
    origin: 'custom',
    cards: selectedProducts.map((product) =>
      buildCardFromProductOrTitle(
        `custom:${product.registrationDocumentId}:${product.tradeName}`,
        product.tradeName || product.inn,
        productsByKey,
        product.instructionDocumentId ?? product.mnnDocumentId ?? product.registrationDocumentId,
      ),
    ),
  };
}

export function createFlashcardSession(
  cards: readonly MedicationFlashcard[],
): FlashcardSessionState {
  return {
    queue: [...cards],
    knownIds: [],
    repeatCount: 0,
    totalUnique: cards.length,
  };
}

/**
 * Advances a flashcard session:
 * - `'know'` removes the current card and records it as learned.
 * - `'repeat'` reinserts the current card 2–3 cards later in the queue so it comes back soon.
 */
export function advanceFlashcardSession(
  state: FlashcardSessionState,
  verdict: 'know' | 'repeat',
): FlashcardSessionState {
  const [current, ...rest] = state.queue;
  if (!current) return state;
  if (verdict === 'know') {
    const knownIds = state.knownIds.includes(current.id)
      ? state.knownIds
      : [...state.knownIds, current.id];
    return {
      ...state,
      queue: rest,
      knownIds,
    };
  }
  const insertAt = Math.min(rest.length, 2);
  const nextQueue = [...rest.slice(0, insertAt), current, ...rest.slice(insertAt)];
  return {
    ...state,
    queue: nextQueue,
    repeatCount: state.repeatCount + 1,
  };
}
