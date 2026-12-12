import {
  type PediatricRegimen,
  pediatricRegimens,
} from '@/features/medications/codebook/pediatric-regimens';

// Source: Stahl & Grady, Prescriber's Guide – Children and Adolescents, vol. 1 (2018),
// ISBN 9781108446563. PDF folios, including preliminary pages. Historical US indications. Selected topics only, never a monitoring protocol.
// The lower bound for a group of formulations does not apply to every formulation.
export const topics = [
  'Показания в США',
  'Вне инструкции',
  'Обследования',
  'Родителям',
  'Безопасность',
  'Рост и развитие',
  'Предупреждения',
  'Противопоказания',
  'Дозирование',
  'Взаимодействия',
  'Оценка эффекта',
  'Особые группы',
  'Мнение авторов',
  'Литература',
] as const;
export interface GuideEntry {
  readonly name: string;
  readonly adverseEffects: string;
  readonly monitoring?: string;
  readonly offLabelTopics?: string;
  readonly en: keyof typeof pediatricRegimens;
  readonly pages: readonly number[];
  readonly end: number;
  readonly indications: readonly {
    readonly label: string;
    readonly min: number;
    readonly max?: number;
  }[];
}
export const guideEntries: readonly GuideEntry[] = [
  {
    name: 'Дексамфетамин',
    en: 'Amphetamine-D',
    adverseEffects: 'Бессонница, головная боль, снижение массы тела',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [18, 19, 20, 21, 24, 27, 34, 36, 40, 46, 53, 62, 71, 82],
    end: 82,
    indications: [
      { label: 'СДВГ, зависит от формы', min: 3, max: 16 },
      { label: 'Нарколепсия', min: 6 },
    ],
  },
  {
    name: 'Амфетамин (D,L)',
    en: 'Amphetamine-D,L',
    adverseEffects: 'Бессонница, головная боль, снижение массы тела',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [88, 89, 90, 91, 94, 97, 104, 106, 110, 117, 124, 133, 142, 153],
    end: 153,
    indications: [
      { label: 'СДВГ, зависит от формы', min: 3 },
      { label: 'Нарколепсия', min: 6 },
    ],
  },
  {
    name: 'Арипипразол',
    en: 'Aripiprazole',
    adverseEffects: 'Акатизия, тремор, тошнота, увеличение массы тела',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [159, 160, 161, 162, 165, 168, 176, 177, 181, 187, 192, 200, 210, 219],
    end: 219,
    indications: [
      { label: 'Шизофрения', min: 13 },
      { label: 'Маниакальные или смешанные эпизоды при БАР I', min: 10 },
      { label: 'Раздражительность при аутизме', min: 6, max: 17 },
      { label: 'Синдром Туретта', min: 6, max: 18 },
    ],
  },
  {
    name: 'Азенапин',
    en: 'Asenapine',
    adverseEffects: 'Седация, головокружение, утомляемость, акатизия',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [225, 226, 227, 228, 231, 234, 241, 242, 246, 252, 257, 265, 275, 284],
    end: 284,
    indications: [{ label: 'Маниакальные или смешанные эпизоды при БАР I', min: 10 }],
  },
  {
    name: 'Атомоксетин',
    en: 'Atomoxetine',
    adverseEffects: 'Утомляемость, сонливость, тошнота',
    monitoring: 'Артериальное давление, рост и масса тела, пульс',
    pages: [290, 291, 292, 293, 296, 299, 306, 307, 311, 317, 322, 331, 340, 351],
    end: 351,
    indications: [{ label: 'СДВГ', min: 6 }],
  },
  {
    name: 'Бупропион',
    en: 'Bupropion',
    adverseEffects: 'Сухость во рту, бессонница, тревога, тремор',
    monitoring: 'Артериальное давление, рост и масса тела',
    offLabelTopics: 'Депрессивные расстройства, СДВГ',
    pages: [357, 358, 359, 360, 363, 366, 373, 374, 378, 384, 390, 399, 408, 418],
    end: 418,
    indications: [],
  },
  {
    name: 'Хлорпромазин',
    en: 'Chlorpromazine',
    adverseEffects: 'Акатизия, запор, снижение артериального давления',
    monitoring: 'Рост, масса тела, артериальное давление и глюкоза крови',
    offLabelTopics: 'Шизофрения, биполярное расстройство',
    pages: [424, 425, 426, 427, 430, 433, 440, 441, 445, 452, 457, 465, 477, 486],
    end: 486,
    indications: [],
  },
  {
    name: 'Циталопрам',
    en: 'Citalopram',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    offLabelTopics: 'Депрессия, ОКР, паническое расстройство',
    pages: [492, 493, 494, 495, 498, 501, 508, 509, 513, 519, 524, 533, 542, 552],
    end: 552,
    indications: [],
  },
  {
    name: 'Кломипрамин',
    en: 'Clomipramine',
    adverseEffects: 'Запор, сухость во рту, увеличение массы тела',
    monitoring: 'ЭКГ, масса тела, глюкоза и холестерин крови',
    pages: [558, 559, 560, 561, 564, 567, 574, 575, 579, 585, 590, 599, 608, 619],
    end: 619,
    indications: [{ label: 'ОКР', min: 10 }],
  },
  {
    name: 'Клонидин',
    en: 'Clonidine',
    adverseEffects: 'Сухость во рту, седация, снижение артериального давления',
    monitoring: 'Артериальное давление и пульс',
    offLabelTopics: 'Тики, синдром Туретта',
    pages: [625, 626, 627, 628, 631, 634, 641, 642, 646, 652, 657, 665, 674, 685],
    end: 685,
    indications: [{ label: 'СДВГ, пролонгированная форма', min: 6, max: 17 }],
  },
  {
    name: 'Клозапин',
    en: 'Clozapine',
    adverseEffects: 'Запор, седация, увеличение массы тела',
    monitoring: 'ЭКГ, показатели функции печени, глюкоза и липиды крови',
    offLabelTopics: 'Шизофрения, психотические расстройства',
    pages: [691, 692, 693, 695, 698, 701, 709, 710, 714, 720, 727, 735, 746, 756],
    end: 756,
    indications: [],
  },
  {
    name: 'Дулоксетин',
    en: 'Duloxetine',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [762, 763, 764, 765, 768, 771, 778, 779, 783, 789, 795, 804, 813, 823],
    end: 823,
    indications: [{ label: 'Генерализованное тревожное расстройство', min: 7 }],
  },
  {
    name: 'Эсциталопрам',
    en: 'Escitalopram',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    offLabelTopics: 'ОКР, паническое расстройство',
    pages: [829, 830, 831, 832, 835, 838, 845, 846, 850, 856, 861, 870, 879, 889],
    end: 889,
    indications: [{ label: 'Большое депрессивное расстройство', min: 12 }],
  },
  {
    name: 'Флуоксетин',
    en: 'Fluoxetine',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    offLabelTopics: 'Паническое расстройство, ПТСР',
    pages: [895, 896, 897, 898, 901, 904, 911, 912, 916, 922, 927, 936, 945, 955],
    end: 955,
    indications: [
      { label: 'Большое депрессивное расстройство', min: 8 },
      { label: 'ОКР', min: 7 },
      { label: 'Биполярная депрессия, только комбинация оланзапина и флуоксетина', min: 10 },
    ],
  },
  {
    name: 'Флуфеназин',
    en: 'Fluphenazine',
    adverseEffects: 'Акатизия, головокружение, запор',
    monitoring: 'Рост, масса тела, артериальное давление и глюкоза крови',
    offLabelTopics: 'Психотические расстройства',
    pages: [961, 962, 963, 964, 967, 970, 977, 978, 982, 988, 993, 1001, 1013, 1022],
    end: 1022,
    indications: [],
  },
  {
    name: 'Флувоксамин',
    en: 'Fluvoxamine',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    offLabelTopics: 'Паническое расстройство, ПТСР',
    pages: [1028, 1029, 1030, 1031, 1034, 1037, 1044, 1045, 1049, 1055, 1060, 1069, 1078, 1088],
    end: 1088,
    indications: [{ label: 'ОКР', min: 8 }],
  },
  {
    name: 'Гуанфацин',
    en: 'Guanfacine',
    adverseEffects: 'Седация, утомляемость, снижение артериального давления',
    monitoring: 'Артериальное давление и пульс',
    offLabelTopics: 'Тики, синдром Туретта',
    pages: [1094, 1095, 1096, 1097, 1100, 1103, 1110, 1111, 1115, 1121, 1126, 1134, 1143, 1154],
    end: 1154,
    indications: [{ label: 'СДВГ, пролонгированная форма', min: 6, max: 17 }],
  },
  {
    name: 'Галоперидол',
    en: 'Haloperidol',
    adverseEffects: 'Акатизия, седация, снижение артериального давления',
    monitoring: 'Рост, масса тела, артериальное давление и глюкоза крови',
    offLabelTopics: 'Шизофрения, биполярное расстройство',
    pages: [1160, 1161, 1162, 1163, 1166, 1169, 1176, 1177, 1181, 1187, 1192, 1200, 1210, 1219],
    end: 1219,
    indications: [],
  },
  {
    name: 'Лисдексамфетамин',
    en: 'Lisdexamfetamine',
    adverseEffects: 'Бессонница, головная боль, снижение массы тела',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [1225, 1226, 1227, 1228, 1231, 1234, 1241, 1243, 1247, 1253, 1259, 1267, 1276, 1287],
    end: 1287,
    indications: [{ label: 'СДВГ', min: 6 }],
  },
  {
    name: 'Литий',
    en: 'Lithium',
    adverseEffects: 'Тремор, диарея, тошнота, увеличение массы тела',
    monitoring: 'Функция щитовидной железы, масса тела, ЭКГ',
    offLabelTopics: 'Биполярное расстройство',
    pages: [1293, 1294, 1295, 1296, 1299, 1302, 1309, 1310, 1314, 1320, 1325, 1333, 1343, 1353],
    end: 1353,
    indications: [],
  },
  {
    name: 'Луразидон',
    en: 'Lurasidone',
    adverseEffects: 'Акатизия, головокружение, тошнота',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [1359, 1360, 1361, 1362, 1365, 1368, 1375, 1376, 1380, 1386, 1391, 1399, 1409, 1418],
    end: 1418,
    indications: [
      { label: 'Шизофрения', min: 13 },
      { label: 'Биполярная депрессия', min: 10 },
    ],
  },
  {
    name: 'Дексметилфенидат',
    en: 'Methylphenidate-D',
    adverseEffects: 'Бессонница, головная боль, снижение массы тела',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [1424, 1425, 1426, 1427, 1430, 1433, 1440, 1442, 1446, 1452, 1458, 1466, 1475, 1486],
    end: 1486,
    indications: [{ label: 'СДВГ', min: 6 }],
  },
  {
    name: 'Метилфенидат',
    en: 'Methylphenidate-D,L',
    adverseEffects: 'Бессонница, головная боль, снижение массы тела',
    monitoring: 'Артериальное давление, рост и масса тела',
    pages: [1492, 1493, 1494, 1495, 1498, 1501, 1508, 1510, 1514, 1520, 1527, 1536, 1545, 1556],
    end: 1556,
    indications: [{ label: 'СДВГ, зависит от формы', min: 6 }],
  },
  {
    name: 'Оланзапин',
    en: 'Olanzapine',
    adverseEffects: 'Седация, сухость во рту, увеличение массы тела',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [1562, 1563, 1564, 1565, 1568, 1571, 1578, 1579, 1583, 1589, 1594, 1602, 1612, 1621],
    end: 1621,
    indications: [
      { label: 'Шизофрения', min: 13 },
      { label: 'Маниакальные или смешанные эпизоды при БАР I', min: 13 },
      { label: 'Биполярная депрессия, только комбинация оланзапина и флуоксетина', min: 10 },
    ],
  },
  {
    name: 'Палиперидон',
    en: 'Paliperidone',
    adverseEffects: 'Тремор, акатизия, увеличение массы тела',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [1627, 1628, 1629, 1630, 1633, 1636, 1643, 1644, 1648, 1654, 1659, 1667, 1677, 1686],
    end: 1686,
    indications: [{ label: 'Шизофрения', min: 12 }],
  },
  {
    name: 'Пароксетин',
    en: 'Paroxetine',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    offLabelTopics: 'ОКР, паническое расстройство, ПТСР',
    pages: [1692, 1693, 1694, 1695, 1698, 1701, 1708, 1709, 1713, 1720, 1726, 1735, 1744, 1754],
    end: 1754,
    indications: [],
  },
  {
    name: 'Пимозид',
    en: 'Pimozide',
    adverseEffects: 'Акатизия, запор, снижение артериального давления',
    monitoring: 'ЭКГ, масса тела, артериальное давление',
    pages: [1760, 1761, 1762, 1763, 1766, 1769, 1776, 1777, 1781, 1787, 1792, 1800, 1811, 1820],
    end: 1820,
    indications: [{ label: 'Тики при синдроме Туретта', min: 8 }],
  },
  {
    name: 'Кветиапин',
    en: 'Quetiapine',
    adverseEffects: 'Увеличение массы тела, головокружение, седация',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [1826, 1827, 1828, 1829, 1832, 1835, 1842, 1843, 1847, 1853, 1858, 1866, 1876, 1885],
    end: 1885,
    indications: [
      { label: 'Шизофрения', min: 13 },
      { label: 'Маниакальные или смешанные эпизоды при БАР I', min: 10 },
    ],
  },
  {
    name: 'Рисперидон',
    en: 'Risperidone',
    adverseEffects: 'Акатизия, тремор, тошнота',
    monitoring: 'Рост, масса тела, артериальное давление, глюкоза и липиды крови',
    pages: [1891, 1892, 1893, 1894, 1897, 1900, 1907, 1908, 1912, 1918, 1923, 1931, 1941, 1950],
    end: 1950,
    indications: [
      { label: 'Шизофрения', min: 13 },
      { label: 'Маниакальные или смешанные эпизоды при БАР I', min: 10 },
      { label: 'Раздражительность при аутизме', min: 5, max: 16 },
    ],
  },
  {
    name: 'Сертралин',
    en: 'Sertraline',
    adverseEffects: 'Тошнота, диарея, бессонница, возбуждение',
    offLabelTopics: 'Паническое расстройство, ПТСР, генерализованное тревожное расстройство',
    pages: [1956, 1957, 1958, 1959, 1962, 1965, 1972, 1973, 1977, 1983, 1988, 1997, 2006, 2016],
    end: 2016,
    indications: [{ label: 'ОКР', min: 6 }],
  },
  {
    name: 'Тразодон',
    en: 'Trazodone',
    adverseEffects: 'Тошнота, запор, головокружение, седация',
    offLabelTopics: 'Бессонница, депрессия',
    pages: [2022, 2023, 2024, 2025, 2028, 2031, 2038, 2039, 2043, 2049, 2054, 2062, 2071, 2081],
    end: 2081,
    indications: [],
  },
  {
    name: 'Вальпроат',
    en: 'Valproate',
    adverseEffects: 'Седация, тремор, тошнота',
    monitoring: 'Показатели функции печени, общий анализ крови, тромбоциты',
    offLabelTopics: 'Биполярное расстройство',
    pages: [2087, 2088, 2089, 2090, 2093, 2096, 2103, 2104, 2108, 2114, 2119, 2127, 2137, 2147],
    end: 2147,
    indications: [{ label: 'Эпилепсия, отдельные типы приступов', min: 10 }],
  },
  {
    name: 'Венлафаксин',
    en: 'Venlafaxine',
    adverseEffects: 'Бессонница, возбуждение, тремор, головная боль',
    monitoring: 'Артериальное давление, рост и масса тела',
    offLabelTopics: 'Паническое расстройство, ПТСР',
    pages: [2153, 2154, 2155, 2156, 2159, 2162, 2169, 2170, 2174, 2180, 2186, 2195, 2204, 2214],
    end: 2214,
    indications: [],
  },
];
export function indicationsAtAge(entry: GuideEntry, age: number | undefined) {
  return entry.indications.filter(
    (i) => age === undefined || (i.min <= age && (i.max === undefined || age <= i.max)),
  );
}

export function regimenFor(entry: GuideEntry): PediatricRegimen {
  return pediatricRegimens[entry.en];
}

export function dosesAtAge(entry: GuideEntry, age: number | undefined) {
  const doses = regimenFor(entry).doses;
  if (age === undefined) return doses;
  // The first picker option is a band ("under one year"), not an exact age of zero.
  return doses.filter(
    (dose) =>
      dose.min !== null &&
      dose.max !== null &&
      (age === 0 ? dose.min < 1 : dose.min <= age) &&
      age <= dose.max,
  );
}

// A separate index keeps historical evidence accessible even when the regional pack has no INN.
const aliases: Readonly<Record<string, readonly string[]>> = {
  Литий: ['Лития карбонат', 'Lithium carbonate'],
  Вальпроат: ['Вальпроат натрия', 'Вальпроевая кислота', 'Valproic acid', 'Sodium valproate'],
  Дексамфетамин: ['Dextroamphetamine', 'Dexamfetamine'],
  Дексметилфенидат: ['Dexmethylphenidate'],
  Метилфенидат: ['Methylphenidate'],
};
const byInn = new Map<string, GuideEntry>();
for (const entry of guideEntries) {
  for (const key of [entry.name, entry.en, ...(aliases[entry.name] ?? [])])
    byInn.set(key.toLowerCase(), entry);
}
export function lookupPediatricDrug(inn: string) {
  return byInn.get(inn.trim().toLowerCase());
}
