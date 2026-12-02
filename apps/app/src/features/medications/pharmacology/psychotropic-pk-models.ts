import {
  type DrugPkModel,
  normalizeInnLookupKey,
} from '@/features/medications/pharmacology/drug-pharmacology-schema';

/**
 * Structured numeric pharmacokinetic models for the 42 curated psychotropic profiles.
 *
 * Every numeric range (t½, Tmax, oral bioavailability F, active-moiety half-life, food effect,
 * and XR/IM/LAI overrides) is attributed to official labels (ГРЛС, FDA DailyMed SPL) and standard
 * psychopharmacology references (Stahl 5e, Maudsley 14e). Used solely to render relative,
 * normalized exposure-shape curves for clinician/research review — never absolute plasma assays.
 */
const PSYCHOTROPIC_PK_MODELS: Readonly<Record<string, DrugPkModel>> = {
  рисперидон: {
    halfLifeHours: [2.5, 4],
    tmaxHours: [1, 2],
    bioavailabilityPct: 70,
    activeFractionHalfLifeHours: [20, 24],
    activeFractionLabel: 'активная фракция (9-ОН-рисперидон)',
    formOverrides: [
      {
        pattern: 'конста|депо|пролонг.*в/м|микросфер',
        label: 'Депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [96, 168],
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Risperdal); Maudsley 14e',
  },
  палиперидон: {
    halfLifeHours: [21, 25],
    tmaxHours: [20, 26],
    bioavailabilityPct: 28,
    formOverrides: [
      {
        pattern: 'ксеплион|пальмитат|тревикта|депо|в/м',
        label: 'Пальмитат депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [600, 1176],
      },
    ],
    foodEffect: {
      withFoodBioavailabilityFactor: 1.5,
      note: 'Приём с высококалорийной пищей повышает Cmax и AUC таблеток OROS на ~50–60%.',
    },
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Invega / Invega Sustenna)',
  },
  кветиапин: {
    halfLifeHours: [6, 7],
    tmaxHours: [1, 2],
    bioavailabilityPct: 9,
    activeFractionHalfLifeHours: [10, 13],
    activeFractionLabel: 'с норкветиапином',
    formOverrides: [
      {
        pattern: 'xr|пролонг|ретард|сероквель\\s+пролонг',
        label: 'Пролонг (XR)',
        roa: 'oral',
        tmaxHours: [5, 7],
        halfLifeHours: [7, 12],
      },
    ],
    foodEffect: {
      withFoodTmaxShiftHours: 0.75,
      withFoodBioavailabilityFactor: 1.15,
      note: 'Пища умеренно замедляет достижение Tmax; жирная пища повышает Cmax формы XR.',
    },
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Seroquel / Seroquel XR); Stahl 5e',
  },
  оланзапин: {
    halfLifeHours: [30, 38],
    tmaxHours: [5, 8],
    bioavailabilityPct: 60,
    formOverrides: [
      {
        pattern: 'в/м|инъекц',
        label: 'Раствор в/м',
        roa: 'im',
        tmaxHours: [0.25, 0.75],
      },
      {
        pattern: 'памоат|депо|зипрекса\\s+адхера',
        label: 'Памоат депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [600, 792],
      },
    ],
    kineticNote: 'Курение индуцирует CYP1A2 и ускоряет клиренс оланзапина примерно на 30–40%.',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Zyprexa); Maudsley 14e',
  },
  арипипразол: {
    halfLifeHours: [65, 85],
    tmaxHours: [3, 5],
    bioavailabilityPct: 87,
    activeFractionHalfLifeHours: [80, 100],
    activeFractionLabel: 'с дегидроарипипразолом',
    formOverrides: [
      {
        pattern: 'мейнтена|депо|пролонг.*в/м',
        label: 'Депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [718, 1116],
      },
    ],
    kineticNote: 'У медленных метаболизаторов CYP2D6 t½ удлиняется до ~146 ч.',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Abilify / Abilify Maintena)',
  },
  карипразин: {
    halfLifeHours: [48, 96],
    tmaxHours: [3, 6],
    bioavailabilityPct: 52,
    activeFractionHalfLifeHours: [168, 504],
    activeFractionLabel: 'с активным метаболитом DDCAR (1–3 нед)',
    kineticNote:
      'Дидесметилкарипразин (DDCAR) накапливается неделями; равновесие достигается к 4–8 неделе.',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Vraylar); Stahl 5e',
  },
  луразидон: {
    halfLifeHours: [18, 31],
    tmaxHours: [1, 3],
    bioavailabilityPct: 19,
    foodEffect: {
      withFoodBioavailabilityFactor: 2.0,
      withFoodTmaxShiftHours: 0.5,
      note: 'Приём с пищей ≥350 ккал увеличивает системную экспозицию примерно в 2 раза.',
    },
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Latuda)',
  },
  алимемазин: {
    halfLifeHours: [3.5, 5],
    tmaxHours: [1, 2],
    bioavailabilityPct: 70,
    formOverrides: [
      {
        pattern: 'в/м|инъекц|раствор',
        label: 'В/м',
        roa: 'im',
        tmaxHours: [0.5, 1],
      },
    ],
    sourceRef: 'ГРЛС (Тералиджен); справочник Видаль/ЕСКЛП',
  },
  сульпирид: {
    halfLifeHours: [7, 9],
    tmaxHours: [3, 6],
    bioavailabilityPct: 27,
    formOverrides: [
      {
        pattern: 'в/м|инъекц',
        label: 'В/м',
        roa: 'im',
        tmaxHours: [0.5, 1],
        bioavailabilityPct: 95,
      },
    ],
    sourceRef: 'ГРЛС (Эглонил); Maudsley 14e',
  },
  амисульприд: {
    halfLifeHours: [11, 13],
    tmaxHours: [1, 4],
    bioavailabilityPct: 48,
    kineticNote: 'Двойной пик абсорбции (~1 ч и 3–4 ч); преимущественно почечное выведение.',
    sourceRef: 'ГРЛС (Солиан); Maudsley 14e',
  },
  галоперидол: {
    halfLifeHours: [14, 26],
    tmaxHours: [2, 6],
    bioavailabilityPct: 60,
    formOverrides: [
      {
        pattern: 'деканоат|депо',
        label: 'Деканоат депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [432, 576],
      },
      {
        pattern: 'в/м|инъекц',
        label: 'В/м',
        roa: 'im',
        tmaxHours: [0.25, 0.5],
        bioavailabilityPct: 95,
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Haldol); Maudsley 14e',
  },
  хлорпромазин: {
    halfLifeHours: [23, 37],
    tmaxHours: [2, 4],
    bioavailabilityPct: 32,
    formOverrides: [
      {
        pattern: 'в/м|инъекц',
        label: 'В/м',
        roa: 'im',
        tmaxHours: [0.5, 1.5],
        bioavailabilityPct: 90,
      },
    ],
    sourceRef: 'ГРЛС (Аминазин); Maudsley 14e',
  },
  хлорпротиксен: {
    halfLifeHours: [8, 12],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 12,
    sourceRef: 'ГРЛС (Труксал); Stahl 5e',
  },
  зуклопентиксол: {
    halfLifeHours: [18, 22],
    tmaxHours: [3, 5],
    bioavailabilityPct: 44,
    formOverrides: [
      {
        pattern: 'акуфаз|ацетат',
        label: 'Акуфаз (в/м)',
        roa: 'im',
        tmaxHours: [24, 36],
        halfLifeHours: [28, 36],
      },
      {
        pattern: 'деканоат|депо',
        label: 'Депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [408, 504],
      },
    ],
    sourceRef: 'ГРЛС (Клопиксол); Maudsley 14e',
  },
  флупентиксол: {
    halfLifeHours: [30, 40],
    tmaxHours: [4, 5],
    bioavailabilityPct: 40,
    formOverrides: [
      {
        pattern: 'деканоат|депо',
        label: 'Депо (в/м)',
        roa: 'depot',
        isDepot: true,
        depotReleaseHalfLifeHours: [360, 456],
      },
    ],
    sourceRef: 'ГРЛС (Флюанксол); Maudsley 14e',
  },
  клозапин: {
    halfLifeHours: [8, 16],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 55,
    activeFractionHalfLifeHours: [12, 20],
    activeFractionLabel: 'с норклозапином',
    kineticNote:
      'Курение ускоряет клиренс (CYP1A2); прекращение курения повышает уровень в плазме.',
    sourceRef: 'ГРЛС (Азалептин); FDA DailyMed SPL (Clozaril); Maudsley 14e',
  },
  бипериден: {
    halfLifeHours: [18, 24],
    tmaxHours: [1, 1.5],
    bioavailabilityPct: 33,
    formOverrides: [
      {
        pattern: 'ретард|пролонг',
        label: 'Пролонг',
        roa: 'oral',
        tmaxHours: [4, 8],
      },
    ],
    sourceRef: 'ГРЛС (Акинетон); Stahl 5e',
  },
  тригексифенидил: {
    halfLifeHours: [5, 10],
    tmaxHours: [1, 1.5],
    bioavailabilityPct: 85,
    sourceRef: 'ГРЛС (Циклодол); FDA DailyMed SPL (Trihexyphenidyl)',
  },
  сертралин: {
    halfLifeHours: [24, 28],
    tmaxHours: [4.5, 8.5],
    bioavailabilityPct: 44,
    foodEffect: {
      withFoodBioavailabilityFactor: 1.25,
      note: 'Пища умеренно повышает Cmax (~25%) и ускоряет всасывание.',
    },
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Zoloft); Stahl 5e',
  },
  эсциталопрам: {
    halfLifeHours: [27, 32],
    tmaxHours: [3, 5],
    bioavailabilityPct: 80,
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Lexapro); Stahl 5e',
  },
  флуоксетин: {
    halfLifeHours: [24, 96],
    tmaxHours: [6, 8],
    bioavailabilityPct: 72,
    activeFractionHalfLifeHours: [168, 360],
    activeFractionLabel: 'с норфлуоксетином (7–15 сут)',
    kineticNote: 'Норфлуоксетин сохраняется в организме до 4–5 недель после отмены.',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Prozac); Maudsley 14e',
  },
  пароксетин: {
    halfLifeHours: [18, 24],
    tmaxHours: [4, 6],
    bioavailabilityPct: 50,
    formOverrides: [
      {
        pattern: 'cr|пролонг|ретард',
        label: 'Контролируемое высвобождение (CR)',
        roa: 'oral',
        tmaxHours: [6, 10],
      },
    ],
    kineticNote: 'Нелинейная кинетика при повышении доз вследствие аутоингибирования CYP2D6.',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Paxil); Stahl 5e',
  },
  флувоксамин: {
    halfLifeHours: [15, 19],
    tmaxHours: [3, 8],
    bioavailabilityPct: 53,
    kineticNote: 'Мощный ингибитор CYP1A2 и CYP2C19.',
    sourceRef: 'ГРЛС (Феварин); FDA DailyMed SPL (Luvox)',
  },
  венлафаксин: {
    halfLifeHours: [4, 6],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 45,
    activeFractionHalfLifeHours: [9, 13],
    activeFractionLabel: 'с O-десметилвенлафаксином (ODV)',
    formOverrides: [
      {
        pattern: 'xr|пролонг|ретард|капсул.*пролонг',
        label: 'Пролонг (XR)',
        roa: 'oral',
        tmaxHours: [5, 6.5],
        halfLifeHours: [9, 13],
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Effexor / Effexor XR)',
  },
  дулоксетин: {
    halfLifeHours: [10, 14],
    tmaxHours: [5, 7],
    bioavailabilityPct: 50,
    foodEffect: {
      withFoodTmaxShiftHours: 3.5,
      note: 'Пища сдвигает Tmax с ~6 ч до ~10 ч, не снижая существенно Cmax.',
    },
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Cymbalta)',
  },
  миртазапин: {
    halfLifeHours: [20, 40],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 50,
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Remeron); Stahl 5e',
  },
  тразодон: {
    halfLifeHours: [5, 9],
    tmaxHours: [1, 2],
    bioavailabilityPct: 65,
    formOverrides: [
      {
        pattern: 'пролонг|ретард|xr|триттико\\s+конта',
        label: 'Пролонг',
        roa: 'oral',
        tmaxHours: [3, 5],
        halfLifeHours: [9, 12],
      },
    ],
    foodEffect: {
      withFoodTmaxShiftHours: 1.0,
      note: 'Приём с пищей сглаживает пик Cmax и сдвигает Tmax примерно на +1 ч.',
    },
    sourceRef: 'ГРЛС (Триттико); FDA DailyMed SPL (Trazodone)',
  },
  вортиоксетин: {
    halfLifeHours: [58, 72],
    tmaxHours: [7, 11],
    bioavailabilityPct: 75,
    sourceRef: 'ГРЛС (Бринтелликс); FDA DailyMed SPL (Trintellix)',
  },
  амитриптилин: {
    halfLifeHours: [10, 28],
    tmaxHours: [2, 6],
    bioavailabilityPct: 48,
    activeFractionHalfLifeHours: [18, 44],
    activeFractionLabel: 'с нортриптилином',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Amitriptyline); Maudsley 14e',
  },
  кломипрамин: {
    halfLifeHours: [21, 32],
    tmaxHours: [2, 6],
    bioavailabilityPct: 50,
    activeFractionHalfLifeHours: [36, 70],
    activeFractionLabel: 'с десметилкломипрамином',
    sourceRef: 'ГРЛС (Анафранил); FDA DailyMed SPL (Anafranil)',
  },
  ламотриджин: {
    halfLifeHours: [25, 33],
    tmaxHours: [1, 3],
    bioavailabilityPct: 98,
    kineticNote: 'Вальпроат удлиняет t½ (~60–70 ч), карбамазепин укорачивает (~13–14 ч).',
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Lamictal); Maudsley 14e',
  },
  'лития карбонат': {
    halfLifeHours: [18, 24],
    tmaxHours: [1, 2],
    bioavailabilityPct: 95,
    formOverrides: [
      {
        pattern: 'пролонг|ретард|седали|контемнол',
        label: 'Пролонг',
        roa: 'oral',
        tmaxHours: [3, 5],
      },
    ],
    kineticNote: 'Выводится почками; пик в ЦНС отстаёт от плазменного на несколько часов.',
    sourceRef: 'ГРЛС (Седалит); FDA DailyMed SPL (Lithium); Maudsley 14e',
  },
  'вальпроевая кислота': {
    halfLifeHours: [9, 16],
    tmaxHours: [1, 4],
    bioavailabilityPct: 90,
    formOverrides: [
      {
        pattern: 'хроно|пролонг|ретард|er|депакин\\s+хроно',
        label: 'Хроно / пролонг',
        roa: 'oral',
        tmaxHours: [3, 8],
      },
    ],
    sourceRef: 'ГРЛС (Депакин); FDA DailyMed SPL (Depakote)',
  },
  карбамазепин: {
    halfLifeHours: [12, 17],
    tmaxHours: [4, 8],
    bioavailabilityPct: 85,
    formOverrides: [
      {
        pattern: 'ретард|пролонг|cr|xr',
        label: 'Ретард',
        roa: 'oral',
        tmaxHours: [6, 12],
      },
    ],
    kineticNote: 'В первые 2–4 недели до аутоиндукции CYP3A4 t½ составляет ~25–65 ч.',
    sourceRef: 'ГРЛС (Финлепсин); FDA DailyMed SPL (Tegretol)',
  },
  гидроксизин: {
    halfLifeHours: [14, 20],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 80,
    sourceRef: 'ГРЛС (Атаракс); FDA DailyMed SPL (Hydroxyzine)',
  },
  буспирон: {
    halfLifeHours: [2, 4],
    tmaxHours: [0.5, 1.5],
    bioavailabilityPct: 4,
    foodEffect: {
      withFoodBioavailabilityFactor: 1.8,
      note: 'Пища повышает биодоступность буспирона примерно в 1.5–2 раза (уменьшает эффект первого прохождения).',
    },
    sourceRef: 'ГРЛС (Спитомин); FDA DailyMed SPL (Buspirone)',
  },
  диазепам: {
    halfLifeHours: [20, 50],
    tmaxHours: [0.5, 1.5],
    bioavailabilityPct: 93,
    activeFractionHalfLifeHours: [36, 100],
    activeFractionLabel: 'с десметилдиазепамом',
    formOverrides: [
      {
        pattern: 'в/м|инъекц',
        label: 'В/м',
        roa: 'im',
        tmaxHours: [1, 2],
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Valium); Maudsley 14e',
  },
  лоразепам: {
    halfLifeHours: [10, 20],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 90,
    formOverrides: [
      {
        pattern: 'сублингв|под\\s+язык',
        label: 'Сублингвально',
        roa: 'sublingual',
        tmaxHours: [0.75, 1.5],
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Ativan); Stahl 5e',
  },
  алпразолам: {
    halfLifeHours: [11, 15],
    tmaxHours: [1, 2],
    bioavailabilityPct: 90,
    formOverrides: [
      {
        pattern: 'xr|пролонг|ретард',
        label: 'Пролонг (XR)',
        roa: 'oral',
        tmaxHours: [5, 11],
      },
    ],
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Xanax / Xanax XR)',
  },
  бромдигидрохлорфенилбензодиазепин: {
    halfLifeHours: [6, 18],
    tmaxHours: [1, 2],
    bioavailabilityPct: 80,
    activeFractionHalfLifeHours: [18, 60],
    activeFractionLabel: 'с активными метаболитами (кумуляция)',
    sourceRef: 'ГРЛС (Феназепам / Элзепам)',
  },
  клоназепам: {
    halfLifeHours: [30, 40],
    tmaxHours: [1, 4],
    bioavailabilityPct: 90,
    sourceRef: 'ГРЛС; FDA DailyMed SPL (Klonopin)',
  },
  тофизопам: {
    halfLifeHours: [6, 8],
    tmaxHours: [1.5, 2.5],
    bioavailabilityPct: 80,
    sourceRef: 'ГРЛС (Грандаксин)',
  },
};

export function lookupPsychotropicPkModel(inns: readonly string[]): DrugPkModel | undefined {
  for (const inn of inns) {
    const found = PSYCHOTROPIC_PK_MODELS[normalizeInnLookupKey(inn)];
    if (found) return found;
  }
  return undefined;
}
