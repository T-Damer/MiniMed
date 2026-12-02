/**
 * Schema-first mini-glossary of recurring pharmacology & clinical abbreviations shown inside
 * receptor descriptions, pharmacokinetics, and dose-dependent effect cards.
 * Keeps explanations factual and concise (AGENTS.md: no disclaimers, plain facts).
 */

export interface ClinicalTermEntry {
  readonly key: string;
  readonly label: string;
  readonly expansion: string;
  readonly description: string;
}

export const KI_EXPLANATION =
  'Ki — константа ингибирования (в нМ): показывает концентрацию, при которой препарат занимает половину рецепторов. Чем меньше число, тем сильнее сродство (< 1 нМ — очень высокое, 1–10 нМ — высокое, 10–100 нМ — умеренное).';

export const CLINICAL_TERM_GLOSSARY: readonly ClinicalTermEntry[] = [
  {
    key: 'ЭПС',
    label: 'ЭПС',
    expansion: 'Экстрапирамидные симптомы',
    description:
      'Двигательные нарушения при блокаде D₂-рецепторов в нигростриарном пути: лекарственный паркинсонизм, острая дистония, акатизия и поздняя дискинезия.',
  },
  {
    key: 'ГЭБ',
    label: 'ГЭБ',
    expansion: 'Гематоэнцефалический барьер',
    description:
      'Физиологический барьер между кровеносной системой и тканью головного мозга, ограничивающий проникновение гидрофильных веществ в ЦНС.',
  },
  {
    key: 'P-gp',
    label: 'P-gp',
    expansion: 'P-гликопротеин (ABCB1)',
    description:
      'Транспортный белок-насос в клетках ГЭБ и кишечника, который активно выводит ряд препаратов обратно в кровоток и снижает их концентрацию в мозге.',
  },
  {
    key: 'GPCR',
    label: 'GPCR',
    expansion: 'Рецептор, сопряжённый с G-белком',
    description:
      'Метаботропный мембранный рецептор, передающий сигнал внутрь клетки через каскад вторичных посредников (цАМФ, IP₃/DAG).',
  },
  {
    key: 'цАМФ',
    label: 'цАМФ',
    expansion: 'Циклический аденозинмонофосфат',
    description:
      'Внутриклеточный вторичный посредник, регулирующий активность протеинкиназ, ионных каналов и транскрипцию генов.',
  },
  {
    key: 'QTc',
    label: 'QTc',
    expansion: 'Корригированный интервал QT',
    description:
      'Показатель реполяризации желудочков на ЭКГ с поправкой на ЧСС; удлинение (> 470 мс, особенно > 500 мс) повышает риск желудочковой тахикардии типа «пируэт».',
  },
  {
    key: 'ЗНС',
    label: 'ЗНС',
    expansion: 'Злокачественный нейролептический синдром',
    description:
      'Редкое жизнеугрожающее осложнение терапии антипсихотиками: гипертермия, мышечная ригидность, вегетативная нестабильность, угнетение сознания и рост КФК.',
  },
  {
    key: 'СИОЗСН',
    label: 'СИОЗСН',
    expansion: 'Селективные ингибиторы обратного захвата серотонина и норадреналина',
    description:
      'Антидепрессанты двойного действия (венлафаксин, дулоксетин), блокирующие транспортёры SERT и NET.',
  },
  {
    key: 'СИОЗС',
    label: 'СИОЗС',
    expansion: 'Селективные ингибиторы обратного захвата серотонина',
    description:
      'Антидепрессанты, избирательно блокирующие обратный захват серотонина через транспортёр SERT.',
  },
  {
    key: 'ТЦА',
    label: 'ТЦА',
    expansion: 'Трициклические антидепрессанты',
    description:
      'Класс антидепрессантов (амитриптилин, кломипрамин и др.), сочетающих ингибирование SERT/NET с блокадой H₁, M₁ и α₁-рецепторов.',
  },
  {
    key: 'РАС',
    label: 'РАС',
    expansion: 'Расстройства аутистического спектра',
    description:
      'Группа расстройств нейроразвития с особенностями социальной коммуникации и ограниченным, повторяющимся поведением.',
  },
  {
    key: 'ОКР',
    label: 'ОКР',
    expansion: 'Обсессивно-компульсивное расстройство',
    description:
      'Тревожное расстройство с навязчивыми мыслями (обсессиями) и повторяющимися действиями (компульсиями).',
  },
  {
    key: 'ГТР',
    label: 'ГТР',
    expansion: 'Генерализованное тревожное расстройство',
    description:
      'Стойкая чрезмерная тревога и беспокойство по широкому кругу повседневных событий в течение месяцев.',
  },
  {
    key: 'БАР',
    label: 'БАР',
    expansion: 'Биполярное аффективное расстройство',
    description:
      'Аффективное расстройство с чередованием депрессивных и маниакальных или гипоманиакальных эпизодов.',
  },
  {
    key: 'ПТСР',
    label: 'ПТСР',
    expansion: 'Посттравматическое стрессовое расстройство',
    description:
      'Расстройство, развивающееся после психотравмирующего события: навязчивые воспоминания, избегание, гипервозбудимость.',
  },
  {
    key: 'СДВГ',
    label: 'СДВГ',
    expansion: 'Синдром дефицита внимания и гиперактивности',
    description:
      'Расстройство нейроразвития с трудностями концентрации внимания, импульсивностью и двигательной гиперактивностью.',
  },
  {
    key: 'ЦНС',
    label: 'ЦНС',
    expansion: 'Центральная нервная система',
    description: 'Головной и спинной мозг.',
  },
];

const GLOSSARY_BY_KEY = new Map<string, ClinicalTermEntry>(
  CLINICAL_TERM_GLOSSARY.map((entry) => [entry.key, entry]),
);

const ESCAPED_KEYS = CLINICAL_TERM_GLOSSARY.map((entry) =>
  entry.key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'),
).sort((a, b) => b.length - a.length);

const TERM_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${ESCAPED_KEYS.join('|')})(?![\\p{L}\\p{N}])`,
  'gu',
);

export type ClinicalTextSegment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'term'; readonly value: string; readonly entry: ClinicalTermEntry };

/** Splits a Russian clinical sentence into plain text and interactive glossary term tokens. */
export function tokenizeClinicalTerms(text: string): readonly ClinicalTextSegment[] {
  if (!text) return [];
  const segments: ClinicalTextSegment[] = [];
  let cursor = 0;
  TERM_PATTERN.lastIndex = 0;

  for (let match = TERM_PATTERN.exec(text); match !== null; match = TERM_PATTERN.exec(text)) {
    const token = match[1];
    if (!token) continue;
    const start = match.index;
    const entry = GLOSSARY_BY_KEY.get(token);
    if (!entry) continue;
    if (start > cursor) {
      segments.push({ kind: 'text', value: text.slice(cursor, start) });
    }
    segments.push({ kind: 'term', value: token, entry });
    cursor = start + token.length;
  }

  if (cursor < text.length) {
    segments.push({ kind: 'text', value: text.slice(cursor) });
  }
  return segments;
}
