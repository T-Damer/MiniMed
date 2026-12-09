/**
 * Local instant medical abbreviation & core clinical terminology glossary for ReaderDictionary.
 * Covers English ICU/ventilation/cardiology/lab abbreviations and frequently unlinked clinical
 * adjectives/terms so tapping any term in a document or КР scheme answers immediately offline.
 */
export interface LocalGlossaryEntry {
  readonly term: string;
  readonly expansion: string;
  readonly detail?: string | undefined;
}

const ENTRIES: readonly (readonly [string, LocalGlossaryEntry])[] = [
  [
    'cmv',
    {
      term: 'CMV',
      expansion:
        'Continuous Mandatory Ventilation — принудительная (управляемая) вентиляция лёгких',
      detail:
        'Режим ИВЛ с заданным дыхательным объёмом (VC-CMV) или давлением (PC-CMV) и фиксированной частотой дыхания; в инфектологии также Cytomegalovirus (цитомегаловирус).',
    },
  ],
  [
    'simv',
    {
      term: 'SIMV',
      expansion:
        'Synchronized Intermittent Mandatory Ventilation — синхронизированная перемежающаяся принудительная ИВЛ',
    },
  ],
  [
    'acv',
    {
      term: 'ACV',
      expansion: 'Assist-Control Ventilation — вспомогательно-принудительная вентиляция лёгких',
    },
  ],
  [
    'psv',
    {
      term: 'PSV',
      expansion: 'Pressure Support Ventilation — вентиляция с поддержкой давлением',
    },
  ],
  [
    'pcv',
    {
      term: 'PCV',
      expansion: 'Pressure-Controlled Ventilation — ИВЛ, управляемая по давлению',
    },
  ],
  [
    'vcv',
    {
      term: 'VCV',
      expansion: 'Volume-Controlled Ventilation — ИВЛ, управляемая по объёму',
    },
  ],
  [
    'peep',
    {
      term: 'PEEP',
      expansion: 'Positive End-Expiratory Pressure — положительное давление в конце выдоха (ПДКВ)',
      detail: 'Предотвращает спадение альвеол в конце выдоха и улучшает оксигенацию при ИВЛ/ОРДС.',
    },
  ],
  [
    'cpap',
    {
      term: 'CPAP',
      expansion:
        'Continuous Positive Airway Pressure — постоянное положительное давление в дыхательных путях',
    },
  ],
  [
    'bipap',
    {
      term: 'BiPAP',
      expansion:
        'Bilevel Positive Airway Pressure — двухуровневое положительное давление в дыхательных путях',
    },
  ],
  [
    'fio2',
    {
      term: 'FiO2',
      expansion:
        'Fraction of Inspired Oxygen — фракция кислорода во вдыхаемой газовой смеси (0,21–1,0)',
    },
  ],
  [
    'spo2',
    {
      term: 'SpO2',
      expansion: 'Насыщение артериальной крови кислородом по пульсоксиметрии (сатурация, %)',
    },
  ],
  [
    'pao2',
    {
      term: 'PaO2',
      expansion: 'Парциальное давление кислорода в артериальной крови (мм рт. ст.)',
    },
  ],
  [
    'paco2',
    {
      term: 'PaCO2',
      expansion: 'Парциальное давление углекислого газа в артериальной крови (мм рт. ст.)',
    },
  ],
  [
    'ards',
    {
      term: 'ARDS / ОРДС',
      expansion: 'Острый респираторный дистресс-синдром (Acute Respiratory Distress Syndrome)',
    },
  ],
  [
    'ордс',
    {
      term: 'ОРДС',
      expansion: 'Острый респираторный дистресс-синдром',
    },
  ],
  [
    'qtc',
    {
      term: 'QTc',
      expansion: 'Корригированный интервал QT на ЭКГ (с поправкой на ЧСС)',
      detail:
        'Удлинение > 450 мс (муж.) / > 460–470 мс (жен.) или > 500 мс повышает риск желудочковой тахикардии типа «пируэт» (torsades de pointes).',
    },
  ],
  [
    'знс',
    {
      term: 'ЗНС',
      expansion: 'Злокачественный нейролептический синдром',
      detail:
        'Жизнеугрожающее осложнение антипсихотической терапии: гипертермия, мышечная ригидность, вегетативная нестабильность, угнетение сознания, повышение КФК.',
    },
  ],
  [
    'эпс',
    {
      term: 'ЭПС',
      expansion:
        'Экстрапирамидные расстройства (лекарственный паркинсонизм, акатизия, дистония, дискинезия)',
    },
  ],
  [
    'ивл',
    {
      term: 'ИВЛ',
      expansion: 'Искусственная вентиляция лёгких',
    },
  ],
  [
    'нивл',
    {
      term: 'НИВЛ',
      expansion: 'Неинвазивная искусственная вентиляция лёгких',
    },
  ],
  [
    'орит',
    {
      term: 'ОРИТ',
      expansion: 'Отделение реанимации и интенсивной терапии',
    },
  ],
  [
    'экг',
    {
      term: 'ЭКГ',
      expansion: 'Электрокардиография / электрокардиограмма',
    },
  ],
  [
    'кфк',
    {
      term: 'КФК',
      expansion: 'Креатинфосфокиназа (маркёр повреждения скелетной мускулатуры и миокарда)',
    },
  ],
  [
    'реципрокный',
    {
      term: 'Реципрокный',
      expansion: 'Взаимный, сопряжённый, зеркально противоположный',
      detail:
        'В кардиологии (ЭКГ): реципрокные изменения — зеркальная депрессия сегмента ST в отведениях, противоположных зоне инфаркта с элевацией ST; в неврологии — реципрокное торможение мышц-антагонистов.',
    },
  ],
];

const GLOSSARY_MAP = new Map<string, LocalGlossaryEntry>(ENTRIES);

export function lookupLocalGlossary(candidates: readonly string[]): LocalGlossaryEntry | undefined {
  for (const raw of candidates) {
    const key = raw.trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
    const exact = GLOSSARY_MAP.get(key);
    if (exact) return exact;
  }
  return undefined;
}
