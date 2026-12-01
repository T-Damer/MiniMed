import { normalizeInnLookupKey } from '@/features/medications/pharmacology/drug-pharmacology-schema';

/**
 * Structured pediatric off-label reference data (adult drugs used in reduced pediatric doses).
 *
 * Per `docs/REFERENCE_SOURCE_POLICY.md`:
 * - Every record carries explicit source attribution (Kinderformularium, BNFC, WHO Model Formulary
 *   for Children / EMLc, Russian Ministry of Health Clinical Guidelines, RF Government Order 1180-r).
 * - Records remain explicitly marked `status: 'reference-draft'` and supplement — never replace —
 *   the official GRLS/ESKLP instruction text or institutional/clinical-guideline review.
 */

export type PediatricOffLabelSourceKind =
  | 'kinderformularium'
  | 'bnfc'
  | 'who-emlc'
  | 'rf-kr'
  | 'rf-1180r';

export interface PediatricOffLabelSourceRef {
  readonly kind: PediatricOffLabelSourceKind;
  readonly title: string;
  readonly publisher: string;
  readonly year: number;
  readonly url?: string;
}

export interface PediatricOffLabelRecord {
  readonly id: string;
  readonly inns: readonly string[];
  readonly aliases?: readonly string[];
  /** What the official Russian GRLS label usually states for age. */
  readonly officialLabelAge: string;
  /** Pediatric age group covered by the off-label reference regimen. */
  readonly offLabelAgeRange: string;
  /** Clinical indication where reduced pediatric off-label dosing is documented. */
  readonly indication: string;
  /** ICD-10 group codes matching RF Government Order №1180-р where applicable. */
  readonly icd10Groups: readonly string[];
  /** Whether the indication group falls within RF Government Order №1180-р (when backed by КР). */
  readonly rf1180rGroupEligible: boolean;
  /** Reduced pediatric starting / maintenance / weight-based regimen summary. */
  readonly lowDoseRegimen: string;
  /** Key safety monitoring parameters in children. */
  readonly monitoring: string;
  readonly status: 'reference-draft';
  readonly sources: readonly PediatricOffLabelSourceRef[];
}

const SRC_KINDERFORMULARIUM: PediatricOffLabelSourceRef = {
  kind: 'kinderformularium',
  title: 'Kinderformularium (Dutch Paediatric Formulary — Off-Label Dosing Database)',
  publisher: 'NKFK / Radboudumc',
  year: 2025,
  url: 'https://www.kinderformularium.nl/',
};

const SRC_BNFC: PediatricOffLabelSourceRef = {
  kind: 'bnfc',
  title: 'BNF for Children (BNFC — Unlicensed & Off-Label Paediatric Regimens)',
  publisher: 'BMJ Group / Pharmaceutical Press / RCPCH',
  year: 2025,
  url: 'https://bnfc.nice.org.uk/',
};

const SRC_WHO_EMLC: PediatricOffLabelSourceRef = {
  kind: 'who-emlc',
  title:
    'WHO Model Formulary for Children & WHO Model List of Essential Medicines for Children (EMLc)',
  publisher: 'World Health Organization',
  year: 2025,
  url: 'https://www.who.int/groups/expert-committee-on-selection-and-use-of-essential-medicines',
};

const SRC_RF_1180R: PediatricOffLabelSourceRef = {
  kind: 'rf-1180r',
  title:
    'Распоряжение Правительства РФ № 1180-р (перечень заболеваний для off-label у детей по КР)',
  publisher: 'Правительство РФ (ст. 37 ч. 14.1 323-ФЗ)',
  year: 2022,
};

const SRC_RF_KR: PediatricOffLabelSourceRef = {
  kind: 'rf-kr',
  title: 'Клинические рекомендации Минздрава РФ (педиатрические и психиатрические разделы)',
  publisher: 'Минздрав РФ',
  year: 2024,
};

export const PEDIATRIC_OFF_LABEL_RECORDS: readonly PediatricOffLabelRecord[] = [
  {
    id: 'ped-offlabel-risperidone',
    inns: ['рисперидон', 'risperidone'],
    aliases: ['рисполепт', 'торендо'],
    officialLabelAge: 'В РФ официально с 5 лет (РАС/поведенческие) и с 13 лет (шизофрения)',
    offLabelAgeRange: 'Дети 5–12 лет (малые дозы при тиках / тяжёлой агрессии)',
    indication:
      'Тяжёлые тики / синдром Туретта, выраженная агрессия при расстройствах развития (малые дозы)',
    icd10Groups: ['F84', 'F95'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 0,25 мг/сут (<20 кг) или 0,5 мг/сут (≥20 кг); титрация по 0,25–0,5 мг не чаще 1 раза в 5–7 дней; обычно 0,5–2 мг/сут.',
    monitoring: 'Масса тела/ИМТ, рост, пролактин (при симптомах), ЭПС, глюкоза и липиды.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_RF_KR, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-sertraline',
    inns: ['сертралин', 'sertraline'],
    aliases: ['золофт', 'серената', 'асентра'],
    officialLabelAge: 'В РФ официально с 6 лет только при ОКР; депрессия/тревога — 18+',
    offLabelAgeRange: 'Дети и подростки 6–17 лет (депрессия, тревожные расстройства)',
    indication:
      'Депрессивный эпизод и тревожные расстройства у детей/подростков в редуцированных стартовых дозах',
    icd10Groups: ['F32', 'F40', 'F41', 'F42'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 12,5–25 мг 1 р/сут утром; титрация по 25 мг с интервалом 1–2 нед; поддерживающая обычно 50–100 мг/сут (макс. 200 мг у подростков).',
    monitoring:
      'Поведенческая активация, суицидальные мысли (первые 4 недели), сон, аппетит, рост.',
    status: 'reference-draft',
    sources: [SRC_BNFC, SRC_KINDERFORMULARIUM, SRC_RF_KR, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-fluoxetine',
    inns: ['флуоксетин', 'fluoxetine'],
    aliases: ['прозак'],
    officialLabelAge: 'В части российских инструкций указан возраст 18+',
    offLabelAgeRange: 'Дети и подростки с 8 лет',
    indication: 'Умеренный и тяжёлый депрессивный эпизод, ОКР у детей и подростков',
    icd10Groups: ['F32', 'F42'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 10 мг/сут (у детей с низкой массой возможен приём 10 мг через день или раствор); через 1–2 нед при необходимости 20 мг/сут.',
    monitoring: 'Активация, бессонница, суицидальный риск в первые 4 недели, масса тела и рост.',
    status: 'reference-draft',
    sources: [SRC_BNFC, SRC_KINDERFORMULARIUM, SRC_WHO_EMLC, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-aripiprazole',
    inns: ['арипипразол', 'aripiprazole'],
    aliases: ['абилифай', 'зилаксера'],
    officialLabelAge: 'В РФ официально с 13–15 лет (шизофрения/БАР)',
    offLabelAgeRange: 'Дети 6–12 лет (малые дозы)',
    indication: 'Синдром Туретта, выраженная раздражительность/аутоагрессия при РАС (малые дозы)',
    icd10Groups: ['F84', 'F95'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 1–2 мг/сут (дробление или раствор), титрация до 2,5–5 мг/сут (у подростков при необходимости до 10 мг/сут).',
    monitoring: 'Акатизия, сонливость, масса тела, липиды и глюкоза.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-quetiapine',
    inns: ['кветиапин', 'quetiapine'],
    aliases: ['сероквель', 'квентиакс'],
    officialLabelAge: 'В РФ официально с 18 лет (в ряде стран с 10–13 лет при БАР/шизофрении)',
    offLabelAgeRange: 'Подростки 10–17 лет',
    indication:
      'Маниакальные и депрессивные эпизоды при БАР, психотические расстройства у подростков',
    icd10Groups: ['F20', 'F30', 'F31'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 25 мг 1–2 р/сут с постепенной титрацией по 25–50 мг/сут до 150–400 мг/сут (разделённые дозы или XR).',
    monitoring: 'Масса тела, АД (ортостаз), глюкоза/липиды, ТТГ/св.Т4, ЭКГ (QTc).',
    status: 'reference-draft',
    sources: [SRC_BNFC, SRC_KINDERFORMULARIUM, SRC_RF_KR, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-amitriptyline',
    inns: ['амитриптилин', 'amitriptyline'],
    officialLabelAge: 'В РФ официально с 6 лет (энурез) / с 12–18 лет (депрессия)',
    offLabelAgeRange: 'Дети 6–17 лет (малые дозы)',
    indication:
      'Нейропатическая боль, профилактика частой мигрени и хронической головной боли напряжения',
    icd10Groups: ['G43', 'G44', 'G50-G59'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      '0,25–0,5 мг/кг (обычно 5–10 мг) на ночь; при необходимости медленное повышение до 1 мг/кг/сут (не выше 25–50 мг у детей).',
    monitoring: 'ЭКГ до старта и при повышении дозы (QRS/QTc), сонливость, сухость во рту, АД.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_WHO_EMLC, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-propranolol',
    inns: ['пропранолол', 'propranolol'],
    aliases: ['анаприлин'],
    officialLabelAge: 'Большинство российских таблетированных форм маркированы 18+',
    offLabelAgeRange: 'Младенцы с 1–5 мес (гемангиома) и дети с 3–6 лет (мигрень / аритмии)',
    indication:
      'Инфантильные гемангиомы высокого риска, профилактика мигрени, наджелудочковые тахиаритмии',
    icd10Groups: ['D18', 'G43', 'I47'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Гемангиома: старт 1 мг/кг/сут в 2 приёма → 2–3 мг/кг/сут; профилактика мигрени: 0,5–2 мг/кг/сут в 2–3 приёма.',
    monitoring:
      'ЧСС, АД, глюкоза крови (профилактика гипогликемии — давать с кормлением!), бронхоспазм.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_WHO_EMLC, SRC_RF_KR, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-gabapentin',
    inns: ['габапентин', 'gabapentin'],
    aliases: ['нейронтин', 'конвалис'],
    officialLabelAge: 'В РФ официально с 3–12 лет (эпилепсия), нейропатическая боль — 18+',
    offLabelAgeRange: 'Дети 2–17 лет (нейропатическая боль / паллиативная помощь)',
    indication:
      'Нейропатическая боль и висцеральная гипералгезия в педиатрии и паллиативной помощи',
    icd10Groups: ['G50-G59', 'Z51.5'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 5–10 мг/кг/сут в 1–2 приёма, постепенная титрация до 15–30 мг/кг/сут в 3 приёма.',
    monitoring: 'Сонливость, атаксия, поведенческие изменения, функция почек (СКФ).',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-amlodipine',
    inns: ['амлодипин', 'amlodipine'],
    aliases: ['норваск'],
    officialLabelAge: 'В РФ большинство инструкций указывают ограничение до 18 лет',
    offLabelAgeRange: 'Дети от 1 года до 17 лет',
    indication: 'Артериальная гипертензия у детей (в т.ч. ренопаренхиматозная)',
    icd10Groups: ['I10', 'I15', 'N18'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 0,06–0,1 мг/кг 1 р/сут (обычно 1,25–2,5 мг); титрация через 1–2 нед до 0,3 мг/кг/сут (макс. 5–10 мг/сут).',
    monitoring: 'АД, ЧСС, периферические отёки, гиперплазия дёсен.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_WHO_EMLC, SRC_RF_KR, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-spironolactone',
    inns: ['спиронолактон', 'spironolactone'],
    aliases: ['верошпирон'],
    officialLabelAge: 'В РФ таблетки обычно с 3 лет; у младенцев — вне инструкции',
    offLabelAgeRange: 'Новорождённые и дети до 3 лет (малые дробные дозы)',
    indication:
      'Хроническая сердечная недостаточность при ВПС, бронхолёгочная дисплазия, отёчный синдром',
    icd10Groups: ['I50', 'P27.1', 'Q20-Q28'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      '1–3 мг/кг/сут в 1–2 приёма (у недоношенных/новорождённых обычно 1–2 мг/кг/сут).',
    monitoring: 'Калий и натрий сыворотки, креатинин/СКФ, диурез.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_WHO_EMLC, SRC_RF_1180R],
  },
  {
    id: 'ped-offlabel-ondansetron',
    inns: ['ондансетрон', 'ondansetron'],
    aliases: ['зофран', 'латран'],
    officialLabelAge:
      'Официально при химиотерапии/послеоперационно (с 1–6 мес); при гастроэнтерите — off-label',
    offLabelAgeRange: 'Дети от 6 мес до 17 лет',
    indication:
      'Неукротимая рвота при остром гастроэнтерите для обеспечения оральной регидратации (однократная малая доза)',
    icd10Groups: ['A08', 'A09'],
    rf1180rGroupEligible: false,
    lowDoseRegimen:
      'Однократно 0,15 мг/кг внутрь (8–15 кг: 2 мг; 15–30 кг: 4 мг; >30 кг: 4–8 мг, макс. 8 мг).',
    monitoring: 'Интервал QTc (исключить врождённый LQTS и тяжёлую гипокалиемию), усиление диареи.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_WHO_EMLC],
  },
  {
    id: 'ped-offlabel-melatonin',
    inns: ['мелатонин', 'melatonin'],
    aliases: ['мелаксен', 'циркадин'],
    officialLabelAge: 'В РФ лекарственные формы обычно 18+',
    offLabelAgeRange: 'Дети с 2–3 лет и подростки',
    indication: 'Нарушения засыпания и циркадного ритма при РАС, СДВГ и задержке фазы сна',
    icd10Groups: ['F84', 'F90', 'G47.2'],
    rf1180rGroupEligible: true,
    lowDoseRegimen:
      'Старт 0,5–1 мг за 30–60 мин до сна; при недостаточном эффекте повышение до 2–3 мг (у подростков до 5 мг).',
    monitoring: 'Дневник сна, утренняя сонливость; пересмотр необходимости каждые 3–6 месяцев.',
    status: 'reference-draft',
    sources: [SRC_KINDERFORMULARIUM, SRC_BNFC, SRC_RF_1180R],
  },
];

const OFF_LABEL_BY_KEY: ReadonlyMap<string, PediatricOffLabelRecord> = (() => {
  const index = new Map<string, PediatricOffLabelRecord>();
  for (const record of PEDIATRIC_OFF_LABEL_RECORDS) {
    for (const inn of record.inns) {
      index.set(normalizeInnLookupKey(inn), record);
    }
    for (const alias of record.aliases ?? []) {
      index.set(normalizeInnLookupKey(alias), record);
    }
  }
  return index;
})();

export function lookupPediatricOffLabel(
  ...candidates: readonly (string | null | undefined)[]
): PediatricOffLabelRecord | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const key = normalizeInnLookupKey(candidate);
    if (!key) continue;
    const exact = OFF_LABEL_BY_KEY.get(key);
    if (exact) return exact;
    const beforeColon = key.split(':')[0]?.trim() ?? key;
    const exactBeforeColon = OFF_LABEL_BY_KEY.get(beforeColon);
    if (exactBeforeColon) return exactBeforeColon;
    const firstToken = beforeColon.split(/[\s-]+/u)[0] ?? '';
    if (firstToken.length >= 4) {
      const byFirst = OFF_LABEL_BY_KEY.get(firstToken);
      if (byFirst) return byFirst;
    }
  }
  return null;
}
