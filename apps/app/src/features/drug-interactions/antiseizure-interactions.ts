import type { HelpSource } from '@/components/help-sources';
import type { Rule } from '@/features/drug-interactions/interaction-briefs';
import { lookupAntiseizureProfile } from '@/features/medications/pharmacology/antiseizure-targets';

function smpc(title: string, id: number): HelpSource {
  return {
    title,
    publisher: 'SmPC · eMC',
    detail: 'Разделы 4.3–4.5 и 4.8',
    url: `https://www.medicines.org.uk/emc/product/${id}/smpc`,
  };
}
const review: HelpSource = {
  title: 'Treatment of psychoses in patients with epilepsy: an update',
  publisher: 'Agrawal, Mula',
  year: '2019',
  detail: 'Таблица 2',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6620723/',
};
const clozapine = smpc('Клозапин', 102057);
const quetiapine = smpc('Кветиапин', 100859);
const paliperidone = smpc('Палиперидон, таблетки', 6818);
const olanzapine = smpc('Оланзапин', 3096);
const topiramate = smpc('Топирамат', 1442);
const topiramateStudy: HelpSource = {
  title: 'Топирамат и концентрации четырёх антипсихотиков в плазме',
  publisher: 'Migliardi et al.',
  year: '2007',
  url: 'https://pubmed.ncbi.nlm.nih.gov/17414943/',
};

// Keep the lists explicit. Overlapping adverse effects do not establish a measured PK interaction.
const groups: readonly Rule[] = [
  {
    id: 'lurasidone-inducers',
    drugs: ['луразидон'],
    partners: ['карбамазепин', 'фенитоин', 'фенобарбитал'],
    title: 'Луразидон',
    severity: 'high',
    tags: ['Противопоказано', 'CYP3A4'],
    mechanism:
      'Сильная индукция CYP3A4 резко снижает концентрацию луразидона. Возможна потеря антипсихотического эффекта.',
    detail:
      'Не назначать вместе. Если препараты уже принимаются, оперативно согласовать замену с лечащим врачом. Не отменять противосудорожный препарат резко.',
    sources: [smpc('Луразидон', 101243)],
  },
  {
    id: 'clozapine-carbamazepine',
    drugs: ['клозапин'],
    partners: ['карбамазепин'],
    title: 'Клозапин + карбамазепин',
    severity: 'high',
    tags: ['Агранулоцитоз', 'Не сочетать'],
    mechanism:
      'Оба препарата могут угнетать кроветворение. Кроме того, карбамазепин ускоряет метаболизм клозапина.',
    detail:
      'Подобрать альтернативу. При лихорадке, боли в горле или других признаках инфекции срочно проверить общий анализ крови и абсолютное число нейтрофилов.',
    sources: [clozapine, review],
  },
  {
    id: 'clozapine-valproate',
    drugs: ['клозапин'],
    partners: ['вальпроевая-кислота'],
    title: 'Клозапин + вальпроат',
    severity: 'high',
    tags: ['Начало терапии', 'Миокардит'],
    mechanism:
      'В наблюдательных исследованиях при одновременном приёме вальпроата чаще выявляли миокардит на фоне клозапина. Также описан риск нейтропении.',
    detail:
      'При титрации клозапина пересмотреть необходимость сочетания и контролировать нейтрофилы. Стойкая тахикардия в покое, одышка или боль в груди требуют срочной медицинской оценки.',
    sources: [
      clozapine,
      review,
      {
        title: 'Risk factors for clozapine-induced myocarditis and cardiomyopathy',
        publisher: 'Vickers et al.',
        year: '2022',
        url: 'https://pubmed.ncbi.nlm.nih.gov/35067911/',
      },
    ],
  },
  {
    id: 'clozapine-clonazepam',
    drugs: ['клозапин'],
    partners: ['клоназепам'],
    title: 'Клозапин + клоназепам',
    severity: 'high',
    tags: ['Коллапс', 'Угнетение дыхания'],
    mechanism:
      'Бензодиазепины могут увеличить риск коллапса при начале приёма клозапина. В редких случаях возможна остановка дыхания или сердца.',
    detail:
      'Особое наблюдение при начале совместной терапии. Контролировать сознание, дыхание и артериальное давление. При потере сознания или нарушении дыхания вызвать 112.',
    sources: [clozapine],
  },
  {
    id: 'quetiapine-inducers',
    drugs: ['кветиапин'],
    partners: ['карбамазепин', 'фенитоин'],
    title: 'Кветиапин',
    severity: 'moderate',
    tags: ['CYP3A4', 'Снижение эффекта'],
    mechanism:
      'Ускоряется выведение кветиапина, его концентрация может существенно снизиться. После отмены индуктора концентрация вновь возрастает.',
    detail:
      'Оценить эффективность антипсихотика при добавлении индуктора. При его отмене пересмотреть дозу кветиапина и наблюдать за сонливостью и давлением.',
    sources: [quetiapine, review],
  },
  {
    id: 'aripiprazole-carbamazepine',
    drugs: ['арипипразол'],
    partners: ['карбамазепин'],
    title: 'Арипипразол внутрь + карбамазепин',
    severity: 'moderate',
    tags: ['CYP3A4'],
    mechanism:
      'Карбамазепин ускоряет метаболизм арипипразола и его активного метаболита. Антипсихотический эффект может ослабнуть.',
    detail:
      'При назначении и отмене карбамазепина пересмотреть дозу арипипразола по инструкции к конкретной форме.',
    sources: [smpc('Арипипразол, таблетки', 7074)],
  },
  {
    id: 'paliperidone-carbamazepine',
    drugs: ['палиперидон'],
    partners: ['карбамазепин'],
    title: 'Палиперидон внутрь + карбамазепин',
    severity: 'moderate',
    tags: ['Почечный клиренс'],
    mechanism:
      'Карбамазепин увеличивает почечное выведение палиперидона. Концентрация палиперидона в крови снижается.',
    detail:
      'При начале и прекращении приёма карбамазепина оценить контроль симптомов и пересмотреть дозу таблеток палиперидона.',
    sources: [paliperidone],
  },
  {
    id: 'paliperidone-valproate',
    drugs: ['палиперидон'],
    partners: ['вальпроевая-кислота'],
    title: 'Палиперидон внутрь + вальпроат',
    severity: 'moderate',
    tags: ['Повышение экспозиции'],
    mechanism:
      'В исследовании с дивалпроексом экспозиция палиперидона после приёма таблетки выросла примерно на 50%. Это наблюдение относится к приёму внутрь.',
    detail:
      'Оценить сонливость и экстрапирамидные симптомы. По переносимости пересмотреть дозу таблеток. Данные не переносят на инъекционные формы.',
    sources: [paliperidone],
  },
  {
    id: 'quetiapine-lamotrigine',
    drugs: ['кветиапин'],
    partners: ['ламотриджин'],
    title: 'Кветиапин + ламотриджин',
    severity: 'info',
    tags: ['Обычные таблетки', 'Наблюдательные данные'],
    mechanism:
      'При дозах ламотриджина свыше 200 мг/сут отмечали более низкое отношение концентрации кветиапина к дозе для таблеток немедленного высвобождения. Для пролонгированной формы связь не выявлена.',
    detail:
      'Если эффект кветиапина ослаб, уточнить форму выпуска и динамику доз. При возможности оценить концентрацию кветиапина.',
    sources: [
      {
        title:
          'Dose-dependent effect of lamotrigine on quetiapine serum concentration in patients using instant release tablets',
        publisher: 'Eur J Clin Pharmacol',
        year: '2024',
        url: 'https://pubmed.ncbi.nlm.nih.gov/38396309/',
      },
    ],
  },
  {
    id: 'olanzapine-carbamazepine',
    drugs: ['оланзапин'],
    partners: ['карбамазепин'],
    title: 'Оланзапин + карбамазепин',
    severity: 'moderate',
    tags: ['CYP1A2', 'Прибавка веса'],
    mechanism:
      'Карбамазепин может ускорить метаболизм оланзапина. Оба препарата могут способствовать увеличению массы тела.',
    detail:
      'Оценить контроль симптомов при добавлении и отмене карбамазепина. Отслеживать массу тела, глюкозу и липиды.',
    sources: [review, olanzapine],
  },
  {
    id: 'olanzapine-weight',
    drugs: ['оланзапин'],
    partners: ['вальпроевая-кислота', 'габапентин', 'прегабалин', 'перампанел'],
    title: 'Оланзапин',
    severity: 'moderate',
    tags: ['Прибавка веса'],
    mechanism:
      'Оба препарата могут способствовать увеличению массы тела. При сочетании этот эффект может усиливаться.',
    detail: 'Отслеживать массу тела, глюкозу и липиды.',
    sources: [review, olanzapine],
  },
  {
    id: 'quetiapine-somnolence',
    drugs: ['кветиапин'],
    partners: [
      'леветирацетам',
      'бриварацетам',
      'габапентин',
      'прегабалин',
      'клоназепам',
      'вигабатрин',
      'этосуксимид',
      'перампанел',
    ],
    title: 'Кветиапин',
    severity: 'moderate',
    tags: ['Сонливость', 'Падения'],
    mechanism:
      'Оба препарата могут вызывать сонливость. При совместном приёме она может усилиться. Это оценка по совпадению побочных эффектов.',
    detail:
      'При начале лечения и изменении доз оценить дневную сонливость, устойчивость при ходьбе и падения. При сонливости не управлять транспортом.',
    sources: [review, quetiapine],
  },
  {
    id: 'risperidone-topiramate',
    drugs: ['рисперидон'],
    partners: ['топирамат'],
    title: 'Рисперидон + топирамат',
    severity: 'moderate',
    tags: ['Сонливость', 'Парестезии'],
    mechanism:
      'При приёме топирамата в дозах 250 и 400 мг/сут экспозиция самого рисперидона снижалась на 16 и 33% соответственно. Суммарная экспозиция рисперидона и его активного метаболита статистически значимо не менялась.',
    detail:
      'После добавления топирамата чаще отмечали сонливость, покалывание в конечностях и тошноту. Уточнить переносимость и динамику симптомов после изменения доз.',
    sources: [topiramate, topiramateStudy],
  },
  {
    id: 'quetiapine-balance-топирамат',
    drugs: ['кветиапин'],
    partners: ['топирамат'],
    title: 'Кветиапин + топирамат',
    severity: 'moderate',
    tags: ['Головокружение', 'Падения'],
    mechanism:
      'У 7 пациентов при добавлении топирамата до 200 мг/сут значимого изменения концентрации кветиапина не выявили. Головокружение на фоне топирамата и падение давления при вставании на фоне кветиапина могут повысить риск падений.',
    detail:
      'При головокружении уточнить связь с переменой положения тела, измерить давление лёжа и стоя, оценить устойчивость при ходьбе.',
    sources: [topiramateStudy, topiramate, quetiapine],
  },
  {
    id: 'clozapine-topiramate',
    drugs: ['клозапин'],
    partners: ['топирамат'],
    title: 'Клозапин + топирамат',
    severity: 'info',
    tags: ['Внимание', 'Сонливость'],
    mechanism:
      'У 10 пациентов при добавлении топирамата до 200 мг/сут значимого изменения концентраций клозапина и норклозапина не выявили. Исследование не исключает усиления сонливости.',
    detail:
      'Отслеживать дневную сонливость. Если после добавления топирамата стало труднее сосредоточиться или подбирать слова, уточнить связь с повышением дозы.',
    sources: [topiramateStudy, topiramate, clozapine],
  },
  {
    id: 'olanzapine-topiramate',
    drugs: ['оланзапин'],
    partners: ['топирамат'],
    title: 'Оланзапин + топирамат',
    severity: 'info',
    tags: ['Масса тела', 'Данные исследования'],
    mechanism:
      'В 12-недельном исследовании у 72 пациентов с первым эпизодом шизофрении на оланзапине с топираматом масса тела в среднем снизилась, а на оланзапине с плацебо выросла.',
    detail:
      'Долгосрочный эффект в этом исследовании не оценивали. Продолжать контроль массы тела, глюкозы и липидов на фоне оланзапина.',
    sources: [
      {
        title: 'Топирамат и прибавка массы тела на фоне оланзапина',
        publisher: 'Schizophrenia Research',
        year: '2010',
        url: 'https://pubmed.ncbi.nlm.nih.gov/20207521/',
      },
      olanzapine,
    ],
  },
  {
    id: 'haloperidol-topiramate',
    drugs: ['галоперидол'],
    partners: ['топирамат'],
    title: 'Галоперидол + топирамат',
    severity: 'info',
    tags: ['Метаболит', 'Фармакокинетика'],
    mechanism:
      'При сочетании с топираматом площадь под кривой концентрации восстановленного метаболита галоперидола выросла на 31%. У самого галоперидола изменения максимальной концентрации и площади под кривой не превышали 15%.',
    detail:
      'По изменению концентрации метаболита нельзя судить об усилении антипсихотического эффекта. Влияние галоперидола на концентрацию топирамата в этом исследовании не изучали.',
    sources: [topiramate],
  },
  {
    id: 'quetiapine-balance',
    drugs: ['кветиапин'],
    partners: ['лакосамид', 'окскарбазепин', 'зонисамид', 'руфинамид', 'сультиам'],
    title: 'Кветиапин',
    severity: 'moderate',
    tags: ['Головокружение', 'Падения'],
    mechanism:
      'Головокружение на фоне противосудорожной терапии и ортостатическая гипотензия при приёме кветиапина могут совместно повысить риск падений.',
    detail:
      'При головокружении проверить давление лёжа и стоя, оценить походку и связь симптомов с изменениями доз.',
    sources: [review, quetiapine],
  },
  {
    id: 'benzobarbital-sedation',
    drugs: ['бензобарбитал'],
    partners: ['кветиапин', 'оланзапин'],
    title: 'Бензобарбитал',
    severity: 'moderate',
    tags: ['Угнетение ЦНС'],
    mechanism:
      'В инструкции бензобарбитала описано усиление действия антипсихотиков. Возможны сонливость и замедление реакций.',
    detail:
      'Проверить уровень бодрствования и устойчивость походки после начала совместного приёма.',
    sources: [
      {
        title: 'Бензобарбитал',
        publisher: 'Видаль',
        url: 'https://www.vidal.ru/drugs/molecule/110',
      },
    ],
  },
  {
    id: 'phenosanic-somnolence',
    drugs: ['фенозановая-кислота'],
    partners: ['кветиапин', 'оланзапин'],
    title: 'Фенозановая кислота',
    severity: 'info',
    tags: ['Совпадение эффектов'],
    mechanism:
      'В инструкциях каждого препарата описана сонливость. Степень её усиления при совместном приёме неизвестна.',
    detail: 'Уточнить изменение бодрствования и концентрации внимания после добавления препарата.',
    sources: [
      {
        title: 'Фенозановая кислота',
        publisher: 'Видаль',
        url: 'https://www.vidal.ru/drugs/molecule/2877',
      },
    ],
  },
];

const partnerLabels = new Map([
  ['кветиапин', quetiapine],
  ['оланзапин', olanzapine],
]);

// Keep the title and supporting label specific to the selected partner.
export const antiseizureInteractions: readonly Rule[] = groups.flatMap((group) =>
  group.partners.length === 1
    ? [group]
    : group.partners.map((partner) => {
        const name = partner.replaceAll('-', ' ');
        const label = partnerLabels.get(partner) ?? lookupAntiseizureProfile(name)?.sources[0];
        return {
          ...group,
          partners: [partner],
          id: `${group.id}-${partner}`,
          title: `${group.title} + ${name}`,
          sources: label ? [...group.sources, label] : group.sources,
        };
      }),
);
