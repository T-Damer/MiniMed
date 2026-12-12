import type { HelpSource } from '@/components/help-sources';
import { references } from '@/features/narcology/sources';

type Unit = 'мин' | 'ч' | 'сут';
export interface Decay {
  readonly unit: Unit;
  readonly min: number;
  readonly max: number;
  readonly label?: string;
  readonly repeat?: boolean;
}
export type Profile = {
  readonly subject: string;
  readonly context?: string | undefined;
  readonly sources: readonly HelpSource[];
} & (
  | { readonly kind: 'decay'; readonly curves: readonly Decay[] }
  | { readonly kind: 'linear'; readonly rates: readonly [number, number]; readonly hours: number }
  | {
      readonly kind: 'samples';
      readonly points: readonly { minutes: number; value: number; below?: boolean }[];
    }
);
const paper = (id: number, title: string): HelpSource => ({
  title,
  publisher: 'PubMed',
  url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
});
function decay(
  subject: string,
  source: HelpSource,
  curves: readonly Decay[],
  context?: string,
): Profile {
  return { kind: 'decay', subject, sources: [source], curves, context };
}
// ARUP Consult, Half-Life column only. Never substitute a detection window.
function arup(subject: string, min: number, max: number, unit: Unit = 'ч', repeat = true): Profile {
  return decay(subject, references.time, [{ min, max, unit, repeat }]);
}
function phase(label: string, value: number, unit: Unit): Decay {
  return { label, min: value, max: value, unit };
}
const toluene = decay(
  'Толуол',
  paper(2818975, 'Толуол в венозной крови после рабочей недели'),
  [
    phase('Быстрая фаза', 9, 'мин'),
    phase('Средняя фаза', 2, 'ч'),
    phase('Медленная фаза', 90, 'ч'),
  ],
  'Венозная кровь после повторного воздействия на работе. Для каждой фазы указана медиана.',
);
const solvent: Profile = {
  ...toluene,
  subject: 'Только толуол, если он есть в составе',
  sources: [
    ...toluene.sources,
    {
      title: 'Толуол в составе бытовых продуктов',
      publisher: 'ATSDR',
      url: 'https://www.ncbi.nlm.nih.gov/books/NBK592508/',
    },
  ],
};
export const profiles = {
  ethanol: {
    kind: 'linear',
    subject: 'Этанол в крови',
    rates: [10, 35],
    hours: 2,
    context:
      'Модель применима на этапе снижения, пока концентрация в крови выше 20 мг/дл. На графике показано, на сколько она снизилась с начала этого этапа.',
    sources: [paper(20304569, 'Скорость выведения этанола из крови')],
  },
  opium: arup('Только морфин в составе опия', 1.3, 6.7, 'ч', false),
  morphine: arup('Морфин', 1.3, 6.7),
  heroin: arup('Героин без учёта активных метаболитов', 2, 6, 'мин'),
  methadone: arup('Метадон', 15, 55),
  fentanyl: arup('Фентанил', 3, 30),
  codeine: arup('Кодеин', 1.2, 3.9),
  tramadol: arup('Трамадол', 4.3, 11),
  thc: decay('Только ТГК в составе продукта', references.time, [
    { label: 'Редкое употребление', min: 20, max: 57, unit: 'ч' },
    { label: 'Частое употребление', min: 3, max: 13, unit: 'сут' },
  ]),
  jwh: decay(
    'Пример из группы · JWH-018',
    paper(28365515, 'JWH-018 и его метаболиты в сыворотке'),
    [phase('Быстрая фаза', 1.3, 'ч'), phase('Медленная фаза', 5.7, 'ч')],
    'Сыворотка после ингаляции. Медианы для двух фаз после начального быстрого спада.',
  ),
  diazepam: arup('Пример из группы · диазепам', 21, 37),
  phenobarbital: arup('Пример из группы · фенобарбитал', 2, 6, 'сут'),
  ghb: decay(
    'Только ГОМК',
    paper(26659543, 'Фармакокинетика ГОМК у здоровых добровольцев'),
    [{ min: 36, max: 39, unit: 'мин' }],
    'Средние значения двух групп после приёма внутрь. Кинетика зависит от дозы. Превращение прекурсоров здесь не учтено.',
  ),
  pregabalin: arup('Прегабалин', 5, 11),
  gabapentin: arup('Габапентин', 5, 9),
  cocaine: arup('Кокаин', 0.7, 1.5),
  amphetamine: arup('Амфетамин', 7, 34),
  methamphetamine: decay('Метамфетамин', references.time, [
    { label: 'D-изомер', min: 6, max: 15, unit: 'ч', repeat: true },
    { label: 'L-изомер', min: 11, max: 16, unit: 'ч', repeat: true },
  ]),
  cathinone: decay(
    'Катинон',
    paper(7910126, 'Катинон в плазме после употребления ката'),
    [phase('Конечная фаза', 260, 'мин')],
    'Среднее значение для катинона в плазме после жевания листьев ката.',
  ),
  ephedrine: decay(
    'Эфедрин',
    {
      title: 'Эфедрин, раздел 12.3',
      publisher: 'DailyMed',
      url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=7b29542f-3a32-4113-bb1c-1fbd280046e2',
    },
    [phase('Плазма после приёма внутрь', 6, 'ч')],
  ),
  ppa: decay('Фенилпропаноламин', paper(2341583, 'Фармакокинетика фенилпропаноламина'), [
    { min: 3.8, max: 4.3, unit: 'ч' },
  ]),
  mdma: arup('МДМА', 4, 12, 'ч', false),
  caffeine: decay(
    'Кофеин',
    {
      title: 'Фармакология кофеина',
      publisher: 'National Academies Press',
      url: 'https://www.ncbi.nlm.nih.gov/books/NBK223801/',
    },
    [{ label: 'Здоровые взрослые', min: 1.5, max: 9.5, unit: 'ч' }],
  ),
  lsd: decay('ЛСД', paper(30883864, 'ЛСД в плазме после приёма внутрь'), [
    { label: 'После приёма внутрь', min: 2.4, max: 7.3, unit: 'ч' },
  ]),
  psilocin: decay(
    'Свободный псилоцин',
    paper(36507738, 'Псилоцин после приёма псилоцибина внутрь'),
    [{ min: 1.4, max: 1.8, unit: 'ч' }],
    'Активный метаболит псилоцибина. Показаны групповые оценки после приёма псилоцибина внутрь.',
  ),
  ketamine: decay(
    'Кетамин',
    paper(7459184, 'Фармакокинетика кетамина у человека'),
    [phase('Распределение', 17, 'мин'), phase('Выведение', 186, 'мин')],
    'Две фазы после внутривенного введения у здоровых добровольцев.',
  ),
  pcp: arup('Фенциклидин', 7, 46),
  nicotine: decay(
    'Только никотин, если он есть в составе',
    {
      title: 'Метаболизм и кинетика никотина',
      publisher: 'Benowitz и соавт.',
      url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2953858/',
    },
    [phase('Плазма', 2, 'ч')],
    'Средний период полувыведения никотина после курения или внутривенного введения. Поступление из конкретного изделия не моделируется.',
  ),
  toluene,
  solvent,
  acetone: decay(
    'Ацетон',
    paper(6797062, 'Ацетон в крови после ингаляции'),
    [phase('Венозная кровь', 6, 'ч'), phase('Артериальная кровь', 4, 'ч')],
    'Приблизительные значения после ингаляции.',
  ),
  nitrous: decay(
    'Закись азота',
    paper(41765373, 'Закись азота в крови после ингаляции'),
    [phase('Быстрая фаза', 2.4, 'мин'), phase('Медленная фаза', 31, 'мин')],
    'Двухкамерная модель после ингаляции.',
  ),
  trihexyphenidyl: decay(
    'Тригексифенидил',
    paper(4037749, 'Тригексифенидил в сыворотке при дистонии'),
    [phase('Пациенты с дистонией', 3.7, 'ч')],
  ),
  tropicamide: {
    kind: 'samples',
    subject: 'Тропикамид в плазме',
    points: [
      { minutes: 5, value: 2.8 },
      { minutes: 60, value: 0.46 },
      { minutes: 120, value: 0.24, below: true },
    ],
    context: 'Измерения после закапывания в глаза. Последнее значение ниже предела определения.',
    sources: [paper(8083562, 'Системное всасывание тропикамида после закапывания')],
  },
  diphenhydramine: decay(
    'Дифенгидрамин',
    paper(2391399, 'Возраст и фармакокинетика дифенгидрамина'),
    [phase('Дети', 5.4, 'ч'), phase('Молодые взрослые', 9.2, 'ч'), phase('Пожилые', 13.5, 'ч')],
    'Средние значения в сыворотке для возрастных групп исследования.',
  ),
} satisfies Record<string, Profile>;

export type Kinetics = keyof typeof profiles;
export function profileFor(key: Kinetics | undefined): Profile | undefined {
  return key && profiles[key];
}
