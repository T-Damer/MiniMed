#!/usr/bin/env bun
/**
 * Deterministic compiler: transforms the 14,642 raw Inkling-v3 drug extraction records
 * (`data/build/drug-properties-inkling/drugs.jsonl`) + authoritative ESKLP/GRLS comparison index +
 * NSI ATC names + MKB-10 (`mkb.db`) + WHO ICD-11 (2026-01 Russian MMS + ICD-10->ICD-11 crosswalk) +
 * КР medication relations/tables into a compact, zero-duplication offline Drug Codebook Pack.
 *
 * Outputs (in `data/build/drug-codebook/`):
 *   - drug-codebook.json       (compiled pack, readable for audit)
 *   - drug-codebook.json.gz    (gzipped pack for app/core companion shipping)
 *   - report.json              (coverage, compression, ICD-10/11 & quality metrics)
 *
 * Usage:
 *   bun scripts/compile-drug-codebook.ts [--out data/build/drug-codebook] [--publish-public]
 */
import { Database } from 'bun:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type {
  CodedAntidoteDictEntry,
  CodedConditionDictEntry,
  CodedEffectDictEntry,
  CodedEffectEntry,
  CodedFormDescriptionEntry,
  CodedReceptorDictEntry,
  CodedTargetEntry,
  CodedTermRef,
  CodedTextbookGroupEntry,
  CompiledDrugChildrenBlock,
  CompiledDrugCodebookPack,
  CompiledDrugForm,
  CompiledDrugKrSchemaRef,
  CompiledDrugPk,
  CompiledDrugRecord,
  CompiledDrugRegimen,
  CompiledDrugSafety,
  CompiledIvProtocol,
  CompiledTherapyStage,
} from '@localmed/contracts';

const DRUGS_JSONL = 'data/build/drug-properties-inkling/drugs.jsonl';
const COMPARISON_INDEX_PATH = 'apps/app/src/features/drug-comparison/data/comparison-index.json';
const MKB_DB_PATH = 'apps/app/public/content/mkb.db';
const ICD10_TO_11_PATH = 'apps/app/src/features/icd11/icd10-icd11-map.json';
const ICD11_RU_ZIP_PATH = 'data/raw/icd11/2026-01/SimpleTabulation-ICD-11-MMS-ru.zip';
const KR_RELATIONS_DIR = 'data/build/clinical-medication-relations';
const KR_TABLES_JSONL = 'data/build/kr-schemas/tables.jsonl';
const KR_BRIEFINGS_JSON = 'data/build/kr-briefs/kr-briefings.json';
const KR_ENCODED_JSONL = 'data/build/kr-encoded/kr.jsonl';

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[«»"'®™()[\]]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function normalizeInnKey(value: string): string {
  const parts = value
    .split(/\s*\+\s*/u)
    .map((p) =>
      p
        .toLowerCase()
        .replaceAll('ё', 'е')
        .replace(/[«»"'®™]/gu, '')
        .replace(/\s+/gu, ' ')
        .trim(),
    )
    .filter(Boolean)
    .toSorted();
  return parts.join('+');
}

function displayInn(raw: string): string {
  const s = raw.trim().replace(/\s+/gu, ' ');
  if (!s) return s;
  if (s === s.toUpperCase()) {
    const low = s.toLowerCase();
    return low.charAt(0).toUpperCase() + low.slice(1);
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* -------------------------------------------------------------------------- */
/* 1. Curated Textbook Clinical Group Map (ATC prefix -> memorable Russian)   */
/* -------------------------------------------------------------------------- */

const TEXTBOOK_GROUPS_BY_ATC: readonly (readonly [
  prefix: string,
  id: string,
  entry: CodedTextbookGroupEntry,
])[] = [
  // Psychiatry & Neurology (N)
  [
    'N05AX',
    'G_AP2',
    { ru: 'Атипичный антипсихотик (II поколения)', short: 'ААП', alt: 'Нейролептик' },
  ],
  [
    'N05AH',
    'G_AP2',
    { ru: 'Атипичный антипсихотик (II поколения)', short: 'ААП', alt: 'Диазепины / оксазепины' },
  ],
  [
    'N05AE',
    'G_AP2',
    { ru: 'Атипичный антипсихотик (II поколения)', short: 'ААП', alt: 'Индольные производные' },
  ],
  [
    'N05AL',
    'G_AP_BENZ',
    { ru: 'Антипсихотик — замещённый бензамид', short: 'Бензамид', alt: 'Нейролептик' },
  ],
  [
    'N05AA',
    'G_AP1',
    { ru: 'Типичный антипсихотик (I поколения)', short: 'ТАП', alt: 'Фенотиазин' },
  ],
  [
    'N05AB',
    'G_AP1',
    { ru: 'Типичный антипсихотик (I поколения)', short: 'ТАП', alt: 'Фенотиазин' },
  ],
  [
    'N05AC',
    'G_AP1',
    { ru: 'Типичный антипсихотик (I поколения)', short: 'ТАП', alt: 'Фенотиазин' },
  ],
  [
    'N05AD',
    'G_AP1',
    { ru: 'Типичный антипсихотик (I поколения)', short: 'ТАП', alt: 'Бутирофенон' },
  ],
  [
    'N05AF',
    'G_AP1',
    { ru: 'Типичный антипсихотик (I поколения)', short: 'ТАП', alt: 'Тиоксантен' },
  ],
  ['N05AN', 'G_LITHIUM', { ru: 'Нормотимик (соли лития)', short: 'Нормотимик' }],
  [
    'N05BA',
    'G_BZD_ANX',
    { ru: 'Бензодиазепиновый анксиолитик', short: 'Бензодиазепин', alt: 'Транквилизатор' },
  ],
  ['N05CD', 'G_BZD_HYP', { ru: 'Бензодиазепиновое снотворное', short: 'Бензодиазепин' }],
  [
    'N05CF',
    'G_Z_DRUG',
    { ru: 'Z-препарат (небензодиазепиновое снотворное)', short: 'Z-снотворное' },
  ],
  ['N05CH', 'G_MELATONIN', { ru: 'Агонист мелатониновых рецепторов', short: 'Мелатонин' }],
  [
    'N06AB',
    'G_SSRI',
    {
      ru: 'СИОЗС (антидепрессант)',
      short: 'СИОЗС',
      alt: 'Селективный ингибитор обратного захвата серотонина',
    },
  ],
  [
    'N06AX16',
    'G_SNRI',
    {
      ru: 'СИОЗСН (антидепрессант)',
      short: 'СИОЗСН',
      alt: 'Ингибитор захвата серотонина и норадреналина',
    },
  ],
  [
    'N06AX21',
    'G_SNRI',
    {
      ru: 'СИОЗСН (антидепрессант)',
      short: 'СИОЗСН',
      alt: 'Ингибитор захвата серотонина и норадреналина',
    },
  ],
  ['N06AX17', 'G_SNRI', { ru: 'СИОЗСН (антидепрессант)', short: 'СИОЗСН' }],
  ['N06AX23', 'G_SNRI', { ru: 'СИОЗСН (антидепрессант)', short: 'СИОЗСН' }],
  [
    'N06AX11',
    'G_NASSA',
    { ru: 'НаССА (норадренергический и серотонинергический антидепрессант)', short: 'НаССА' },
  ],
  [
    'N06AX',
    'G_AD_ATYP',
    { ru: 'Атипичный / мультимодальный антидепрессант', short: 'Антидепрессант' },
  ],
  ['N06AA', 'G_TCA', { ru: 'Трициклический антидепрессант', short: 'ТЦА' }],
  ['N06AF', 'G_MAOI', { ru: 'Необратимый ингибитор МАО', short: 'иМАО' }],
  ['N06AG', 'G_RIMA', { ru: 'Обратимый ингибитор МАО-А', short: 'ОИМАО-А' }],
  ['N06DA', 'G_ACHEI', { ru: 'Ингибитор ацетилхолинэстеразы (при деменции)', short: 'иАХЭ' }],
  [
    'N06DX01',
    'G_NMDA_DEM',
    { ru: 'Антагонист NMDA-рецепторов (при деменции)', short: 'NMDA-блокатор' },
  ],
  ['N06BX', 'G_NOOTROP', { ru: 'Ноотроп / нейропротектор', short: 'Ноотроп' }],
  [
    'N03A',
    'G_AED',
    {
      ru: 'Противоэпилептический препарат (антиконвульсант)',
      short: 'ПЭП',
      alt: 'Часть препаратов используется как нормотимики',
    },
  ],
  [
    'N04AA',
    'G_ANTICHOL_PD',
    { ru: 'Центральный холиноблокатор (корректор ЭПС / паркинсонизма)', short: 'Холиноблокатор' },
  ],
  ['N04BA', 'G_DOPA', { ru: 'Препарат леводопы (противопаркинсонический)', short: 'Леводопа' }],
  ['N04BC', 'G_DOPA_AG', { ru: 'Агонист дофаминовых рецепторов', short: 'Агонист D-рецепторов' }],
  ['N02A', 'G_OPIOID', { ru: 'Опиоидный анальгетик', short: 'Опиоид' }],
  [
    'N02BE',
    'G_ANALG_ANTIPYR',
    { ru: 'Неопиоидный анальгетик-антипиретик', short: 'Анальгетик-антипиретик' },
  ],
  ['N02CC', 'G_TRIPTAN', { ru: 'Триптан (агонист 5-HT1B/1D при мигрени)', short: 'Триптан' }],
  ['N01BB', 'G_LOCAL_ANESTH', { ru: 'Местный анестетик (амидный)', short: 'Местный анестетик' }],
  // Cardiology (C)
  ['C09AA', 'G_ACEI', { ru: 'Ингибитор АПФ', short: 'иАПФ' }],
  [
    'C09BA',
    'G_ACEI_DIUR',
    { ru: 'Комбинация: ингибитор АПФ + диуретик', short: 'иАПФ + диуретик' },
  ],
  ['C09CA', 'G_ARB', { ru: 'Блокатор рецепторов ангиотензина II (сартан)', short: 'БРА / сартан' }],
  ['C09DA', 'G_ARB_DIUR', { ru: 'Комбинация: сартан (БРА) + диуретик', short: 'БРА + диуретик' }],
  ['C09DX', 'G_ARNI', { ru: 'АРНИ / комбинированный блокатор РААС', short: 'АРНИ / БРА+' }],
  ['C07AB', 'G_BB1', { ru: 'Селективный β1-адреноблокатор', short: 'β1-блокатор' }],
  ['C07AA', 'G_BB_NS', { ru: 'Неселективный β-адреноблокатор', short: 'β-блокатор' }],
  ['C07AG', 'G_ABB', { ru: 'α,β-адреноблокатор', short: 'α,β-блокатор' }],
  [
    'C08CA',
    'G_CCB_DHP',
    { ru: 'Блокатор кальциевых каналов (дигидропиридиновый)', short: 'БКК-ДГП' },
  ],
  [
    'C08DA',
    'G_CCB_NDHP',
    { ru: 'Блокатор кальциевых каналов (недигидропиридиновый)', short: 'БКК не-ДГП' },
  ],
  [
    'C08DB',
    'G_CCB_NDHP',
    { ru: 'Блокатор кальциевых каналов (недигидропиридиновый)', short: 'БКК не-ДГП' },
  ],
  ['C03CA', 'G_LOOP_DIUR', { ru: 'Петлевой диуретик', short: 'Петлевой диуретик' }],
  ['C03AA', 'G_THIAZIDE', { ru: 'Тиазидный диуретик', short: 'Тиазид' }],
  ['C03BA', 'G_THIAZIDE_LIKE', { ru: 'Тиазидоподобный диуретик', short: 'Тиазидоподобный' }],
  [
    'C03DA',
    'G_MRA',
    { ru: 'Антагонист минералокортикоидных рецепторов (калийсберегающий)', short: 'АМКР' },
  ],
  ['C10AA', 'G_STATIN', { ru: 'Статин (ингибитор ГМГ-КоА-редуктазы)', short: 'Статин' }],
  ['C10AB', 'G_FIBRATE', { ru: 'Фибрат (гиполипидемический)', short: 'Фибрат' }],
  ['C10AX09', 'G_EZETIMIBE', { ru: 'Ингибитор абсорбции холестерина', short: 'Эзетимиб' }],
  ['C01AA', 'G_GLYCOSIDE', { ru: 'Сердечный гликозид', short: 'Гликозид' }],
  ['C01B', 'G_ANTIARRHYTH', { ru: 'Антиаритмический препарат', short: 'Антиаритмик' }],
  ['C01DA', 'G_NITRATE', { ru: 'Органический нитрат (вазодилататор)', short: 'Нитрат' }],
  [
    'C02AC',
    'G_CENTRAL_ANTIHTN',
    { ru: 'Антигипертензивный препарат центрального действия', short: 'Центральный гипотензивный' },
  ],
  ['C02CA', 'G_ALPHA_BLOCK', { ru: 'α1-адреноблокатор', short: 'α1-блокатор' }],
  // Blood & Coagulation (B)
  ['B01AA', 'G_VKA', { ru: 'Антагонист витамина K (непрямой антикоагулянт)', short: 'АВК' }],
  [
    'B01AB',
    'G_HEPARIN',
    { ru: 'Гепарин / НМГ (парентеральный антикоагулянт)', short: 'Гепарин / НМГ' },
  ],
  ['B01AE', 'G_DOAC_IIA', { ru: 'ПОАК — прямой ингибитор тромбина (IIa)', short: 'ПОАК (IIa)' }],
  ['B01AF', 'G_DOAC_XA', { ru: 'ПОАК — прямой ингибитор фактора Xa', short: 'ПОАК (Xa)' }],
  ['B01AC', 'G_ANTIPLATELET', { ru: 'Антиагрегант', short: 'Антиагрегант' }],
  ['B01AD', 'G_THROMBOLYTIC', { ru: 'Тромболитик (фибринолитик)', short: 'Тромболитик' }],
  ['B02AA', 'G_ANTIFIBRINOLYTIC', { ru: 'Антифибринолитик (гемостатик)', short: 'Гемостатик' }],
  ['B03A', 'G_IRON', { ru: 'Препарат железа (антианемический)', short: 'Препарат железа' }],
  // GI & Metabolism & Endocrinology (A, H)
  ['A02BC', 'G_PPI', { ru: 'Ингибитор протонной помпы', short: 'ИПП' }],
  ['A02BA', 'G_H2_BLOCK', { ru: 'Блокатор H2-гистаминовых рецепторов', short: 'H2-блокатор' }],
  ['A02A', 'G_ANTACID', { ru: 'Антацид', short: 'Антацид' }],
  ['A03FA', 'G_PROKINETIC', { ru: 'Прокинетик', short: 'Прокинетик' }],
  ['A03A', 'G_SPASMOLYTIC', { ru: 'Спазмолитик (ЖКТ)', short: 'Спазмолитик' }],
  [
    'A04AA',
    'G_SETRO',
    { ru: 'Сетрон (антагонист 5-HT3, противорвотный)', short: '5-HT3-блокатор' },
  ],
  ['A06A', 'G_LAXATIVE', { ru: 'Слабительное средство', short: 'Слабительное' }],
  [
    'A07AA',
    'G_GI_ANTIBIOTIC',
    { ru: 'Кишечный антисептик / антибиотик', short: 'Кишечный антимикробный' },
  ],
  ['A07BC', 'G_ENTERO_ADSORB', { ru: 'Энтеросорбент', short: 'Сорбент' }],
  ['A10A', 'G_INSULIN', { ru: 'Инсулин', short: 'Инсулин' }],
  ['A10BA', 'G_BIGUANIDE', { ru: 'Бигуанид (сахароснижающий)', short: 'Бигуанид' }],
  ['A10BB', 'G_SU', { ru: 'Производное сульфонилмочевины', short: 'ПСМ' }],
  ['A10BH', 'G_DPP4', { ru: 'Ингибитор ДПП-4 (глиптин)', short: 'иДПП-4 / глиптин' }],
  ['A10BJ', 'G_GLP1', { ru: 'Агонист рецепторов ГПП-1', short: 'арГПП-1' }],
  ['A10BK', 'G_SGLT2', { ru: 'Ингибитор SGLT2 (глифлозин)', short: 'иНГЛТ-2 / глифлозин' }],
  ['H02AB', 'G_GCS_SYS', { ru: 'Системный глюкокортикостероид', short: 'ГКС системный' }],
  ['H03AA', 'G_THYROID', { ru: 'Тиреоидный гормон', short: 'Гормон ЩЖ' }],
  ['H03BB', 'G_ANTITHYROID', { ru: 'Тиреостатик', short: 'Тиреостатик' }],
  // Anti-infectives (J)
  ['J01CA', 'G_PENICILLIN', { ru: 'Пенициллин широкого спектра', short: 'Пенициллин' }],
  [
    'J01CR',
    'G_PENICILLIN_INH',
    { ru: 'Защищённый пенициллин (+ ингибитор β-лактамаз)', short: 'Защищённый пенициллин' },
  ],
  ['J01DB', 'G_CEPH1', { ru: 'Цефалоспорин I поколения', short: 'Цефалоспорин I' }],
  ['J01DC', 'G_CEPH2', { ru: 'Цефалоспорин II поколения', short: 'Цефалоспорин II' }],
  ['J01DD', 'G_CEPH3', { ru: 'Цефалоспорин III поколения', short: 'Цефалоспорин III' }],
  ['J01DE', 'G_CEPH4', { ru: 'Цефалоспорин IV поколения', short: 'Цефалоспорин IV' }],
  ['J01DH', 'G_CARBAPENEM', { ru: 'Карбапенем (резервный β-лактам)', short: 'Карбапенем' }],
  ['J01FA', 'G_MACROLIDE', { ru: 'Макролид', short: 'Макролид' }],
  ['J01MA', 'G_FQ', { ru: 'Фторхинолон', short: 'Фторхинолон' }],
  ['J01AA', 'G_TETRACYCLINE', { ru: 'Тетрациклин', short: 'Тетрациклин' }],
  ['J01GB', 'G_AMINOGLYC', { ru: 'Аминогликозид', short: 'Аминогликозид' }],
  ['J01XA', 'G_GLYCOPEPTIDE', { ru: 'Гликопептид (анти-MRSA)', short: 'Гликопептид' }],
  [
    'J01XD',
    'G_NITROIMID',
    { ru: 'Нитроимидазол (антианаэробный / антипротозойный)', short: 'Нитроимидазол' },
  ],
  ['J02AC', 'G_AZOLE_AF', { ru: 'Азольный антимикотик (противогрибковый)', short: 'Азол' }],
  [
    'J05AB',
    'G_ANTIVIRAL_NUC',
    { ru: 'Противовирусный аналог нуклеозидов', short: 'Противовирусный' },
  ],
  ['J05AF', 'G_NRTI', { ru: 'НИОТ (антиретровирусный)', short: 'НИОТ / АРТ' }],
  ['J07', 'G_VACCINE', { ru: 'Вакцина', short: 'Вакцина' }],
  // Musculoskeletal & Pain (M)
  ['M01AB', 'G_NSAID', { ru: 'НПВП (нестероидный противовоспалительный)', short: 'НПВП' }],
  ['M01AC', 'G_NSAID_OXICAM', { ru: 'НПВП — оксикам (преимущ. ЦОГ-2)', short: 'НПВП / оксикам' }],
  ['M01AE', 'G_NSAID', { ru: 'НПВП — производное пропионовой кислоты', short: 'НПВП' }],
  ['M01AH', 'G_COXIB', { ru: 'Коксиб (селективный ингибитор ЦОГ-2)', short: 'Коксиб (НПВП)' }],
  ['M01AX', 'G_NSAID', { ru: 'НПВП (нестероидный противовоспалительный)', short: 'НПВП' }],
  ['M03BX', 'G_MYORELAX_C', { ru: 'Миорелаксант центрального действия', short: 'Миорелаксант' }],
  [
    'M04AA',
    'G_GOUT_XO',
    { ru: 'Ингибитор ксантиноксидазы (противоподагрический)', short: 'Уратснижающий' },
  ],
  ['M05BA', 'G_BISPHOSPH', { ru: 'Бисфосфонат (при остеопорозе)', short: 'Бисфосфонат' }],
  // Respiratory & Allergy (R)
  ['R03AC', 'G_SABA_LABA', { ru: 'β2-агонист ингаляционный (бронхолитик)', short: 'β2-агонист' }],
  ['R03BA', 'G_ICS', { ru: 'Ингаляционный глюкокортикостероид', short: 'ИГКС' }],
  [
    'R03BB',
    'G_LAMA_SAMA',
    { ru: 'Ингаляционный антихолинергик (М-холиноблокатор)', short: 'М-холиноблокатор' },
  ],
  ['R03DC', 'G_LTRA', { ru: 'Антагонист лейкотриеновых рецепторов', short: 'АЛТР' }],
  [
    'R06AE',
    'G_AH2',
    { ru: 'Антигистаминный II поколения (неседативный)', short: 'H1-блокатор II' },
  ],
  [
    'R06AX',
    'G_AH2',
    { ru: 'Антигистаминный II поколения (неседативный)', short: 'H1-блокатор II' },
  ],
  ['R06AA', 'G_AH1', { ru: 'Антигистаминный I поколения (седативный)', short: 'H1-блокатор I' }],
  ['R06AC', 'G_AH1', { ru: 'Антигистаминный I поколения (седативный)', short: 'H1-блокатор I' }],
  [
    'R01AA',
    'G_DECONGEST',
    { ru: 'Назальный деконгестант (α-адреномиметик)', short: 'Деконгестант' },
  ],
  ['R01AD', 'G_INCS', { ru: 'Интраназальный глюкокортикостероид', short: 'ИнГКС' }],
  ['R05CB', 'G_MUCOLYTIC', { ru: 'Муколитик / отхаркивающее', short: 'Муколитик' }],
  // Oncology / Immunosuppressants (L)
  [
    'L01X',
    'G_TARGETED_ONC',
    { ru: 'Таргетный противоопухолевый препарат', short: 'Таргетная терапия' },
  ],
  ['L01', 'G_CHEMO', { ru: 'Противоопухолевый препарат (химиотерапия)', short: 'Цитостатик' }],
  ['L04A', 'G_IMMUNOSUPP', { ru: 'Иммунодепрессант / ГИБП', short: 'Иммунодепрессант' }],
  // Dermatology / Ophthalmology / Urology (D, S, G)
  ['D07A', 'G_TOPICAL_GCS', { ru: 'Топический глюкокортикостероид', short: 'Местный ГКС' }],
  [
    'G04CA',
    'G_URO_ALPHA',
    { ru: 'Уроселективный α1-адреноблокатор (при ДГПЖ)', short: 'α1-блокатор (ДГПЖ)' },
  ],
  ['G03A', 'G_COC', { ru: 'Гормональный контрацептив', short: 'Контрацептив' }],
  ['S01E', 'G_ANTIGLAUCOMA', { ru: 'Противоглаукомные глазные капли', short: 'Противоглаукомный' }],
];

/* -------------------------------------------------------------------------- */
/* 2. Curated High-Precision Clinical Term -> ICD-10 / ICD-11 / Custom Map    */
/* -------------------------------------------------------------------------- */

const CLINICAL_SYNONYM_TO_ICD10: readonly (readonly [
  pattern: RegExp,
  icd10: string,
  fallbackRu?: string,
])[] = [
  [
    /^артериальн\w*\s+гипертенз|^гипертоническ\w*\s+болезн|^повышенн\w*\s+(артериальн\w*\s+)?давлен|^аг\b/u,
    'I10',
  ],
  [/хроническ\w*\s+сердечн\w*\s+недостаточн|^хсн\b|сердечн\w*\s+недостаточн/u, 'I50'],
  [/остр\w*\s+инфаркт\w*\s+миокард|инфаркт\w*\s+миокард/u, 'I21'],
  [/стенокарди|ишемическ\w*\s+болезн\w*\s+сердц|\bибс\b/u, 'I20'],
  [/фибрилляц\w*\s+предсерд|мерцательн\w*\s+аритми/u, 'I48'],
  [/тахикарди/u, 'R00.0'],
  [/брадикарди/u, 'R00.1'],
  [/ортостатическ\w*\s+гипотенз/u, 'I95.1'],
  [/артериальн\w*\s+гипотенз|гипотони|снижен\w*\s+ад/u, 'I95'],
  [/удлинен\w*\s+(интервал\w*\s+)?qt/u, 'I45.8'],
  [/атриовентрикулярн\w*\s+блокад|\bав[-\s]?блокад/u, 'I44'],
  [/тромбоз\w*\s+глубоких\s+вен|тгв\b/u, 'I80.2'],
  [/тромбоэмболи\w*\s+легочн|\bтэла\b/u, 'I26'],
  [/ишемическ\w*\s+инсульт|нарушен\w*\s+мозгов\w*\s+кровообращ|\bонмк\b/u, 'I63'],
  [/геморрагическ\w*\s+инсульт|внутричерепн\w*\s+кровоизлиян/u, 'I61'],
  [/бронхиальн\w*\s+астм/u, 'J45'],
  [/\bхобл\b|хроническ\w*\s+обструктивн\w*\s+болезн\w*\s+легк/u, 'J44'],
  [/пневмони/u, 'J18'],
  [/бронхоспазм/u, 'J98.0'],
  [/остр\w*\s+респираторн|\bорви\b|\bорз\b/u, 'J06.9'],
  [/аллергическ\w*\s+ринит/u, 'J30'],
  [/синусит|гайморит/u, 'J01'],
  [/тонзиллит|ангин/u, 'J03'],
  [/остр\w*\s+бронхит/u, 'J20'],
  [/каш[ель]/u, 'R05'],
  [/одышк/u, 'R06.0'],
  [/сахарн\w*\s+диабет\w*\s*2|сд\s*2/u, 'E11'],
  [/сахарн\w*\s+диабет\w*\s*1|сд\s*1/u, 'E10'],
  [/сахарн\w*\s+диабет|\bсд\b/u, 'E14'],
  [/гипогликеми/u, 'E16.2'],
  [/гиперкалиеми/u, 'E87.5'],
  [/гипокалиеми/u, 'E87.6'],
  [/гипонатриеми/u, 'E87.1'],
  [/гиперурикеми/u, 'E79.0'],
  [/подагр/u, 'M10'],
  [/тиреотоксикоз|гипертиреоз/u, 'E05'],
  [/гипотиреоз/u, 'E03.9'],
  [/гиперлипидеми|дислипидеми|гиперхолестеринеми/u, 'E78'],
  [/ожирен/u, 'E66'],
  [/порфири/u, 'E80.2'],
  [/ревматоидн\w*\s+артрит/u, 'M06.9'],
  [/остеоартроз|остеоартрит/u, 'M19'],
  [/анкилозирующ\w*\s+спондилит|болезн\w*\s+бехтерев/u, 'M45'],
  [/остеопороз/u, 'M81'],
  [/миалги|боль\s+в\s+мышц/u, 'M79.1'],
  [/артралги|боль\s+в\s+сустав/u, 'M25.5'],
  [/рабдомиолиз/u, 'M62.8'],
  [/язвенн\w*\s+болезн\w*\s+желудк|\bябж\b/u, 'K25'],
  [/язвенн\w*\s+болезн\w*\s+двенадцатиперстн|\bябдпк\b/u, 'K26'],
  [/гастроэзофагеальн\w*\s+рефлюкс|\bгэрб\b/u, 'K21'],
  [/гастрит/u, 'K29'],
  [/панкреатит/u, 'K85'],
  [/желудочно[-\s]кишечн\w*\s+кровотечен|\bжкк\b/u, 'K92.2'],
  [/печеночн\w*\s+недостаточн/u, 'K72'],
  [/цирроз\w*\s+печен/u, 'K74'],
  [/гепатит/u, 'K75.9'],
  [/диспепси/u, 'K30'],
  [/запор/u, 'K59.0'],
  [/диаре|понос/u, 'K59.1'],
  [/боль\s+в\s+живот|абдоминальн\w*\s+бол/u, 'R10'],
  [/тошнот|рвот/u, 'R11'],
  [/сухост\w*\s+во\s+рту|ксеростоми/u, 'R68.2'],
  [/почечн\w*\s+недостаточн|\bхбп\b|\bхпн\b/u, 'N18'],
  [/остр\w*\s+почечн\w*\s+недостаточн|\bопн\b|\bопп\b/u, 'N17'],
  [/цистит/u, 'N30'],
  [/пиелонефрит/u, 'N11'],
  [/инфекц\w*\s+мочевыводящ|\bимп\b/u, 'N39.0'],
  [/гиперплаз\w*\s+предстательн|\bдгпж\b/u, 'N40'],
  [/задержк\w*\s+моч/u, 'R33'],
  [/головн\w*\s+бол/u, 'R51'],
  [/мигрен/u, 'G43'],
  [/головокружен/u, 'R42'],
  [/сонливост/u, 'R40.0'],
  [/бессонниц/u, 'G47.0'],
  [/эпилепси|судорожн\w*\s+припад|судорог/u, 'G40'],
  [/болезн\w*\s+паркинсон|паркинсонизм/u, 'G20'],
  [/миастени/u, 'G70.0'],
  [/нейропатическ\w*\s+бол|полинейропати/u, 'G62.9'],
  [/тремор/u, 'R25.1'],
  [/обморок|синкоп/u, 'R55'],
  [/шизофрени/u, 'F20'],
  [/биполярн\w*\s+аффективн|\bбар\b|маниакальн/u, 'F31'],
  [/депресси|депрессивн/u, 'F32'],
  [/тревожн\w*\s+расстройств|генерализованн\w*\s+тревог|\bгтр\b/u, 'F41'],
  [/обсессивно[-\s]компульсивн|\bокр\b/u, 'F42'],
  [/паническ\w*\s+расстройств|паническ\w*\s+атак/u, 'F41.0'],
  [/деменц|болезн\w*\s+альцгеймер/u, 'F00'],
  [/суицидальн/u, 'R45.8'],
  [/анафилактическ\w*\s+шок|анафилакси/u, 'T78.2'],
  [/ангионевротическ\w*\s+отек|отек\s+квинке/u, 'T78.3'],
  [
    /аллергическ\w*\s+реакц|гиперчувствительност|повышенн\w*\s+чувствительност|^аллергия\s+на\b/u,
    'T78.4',
  ],
  [/крапивниц/u, 'L50'],
  [/кожный\s+зуд|^зуд\b/u, 'L29'],
  [/кожн\w*\s+сып|^сып[ьи]/u, 'R21'],
  [/синдром\w*\s+стивенса[-\s]джонсон|\bссд\b/u, 'L51.1'],
  [/токсическ\w*\s+эпидермальн\w*\s+некролиз|\bтэн\b|синдром\w*\s+лайелл/u, 'L51.2'],
  [/атопическ\w*\s+дерматит/u, 'L20'],
  [/псориаз/u, 'L40'],
  [/экзем/u, 'L30.9'],
  [/агранулоцитоз|нейтропени|лейкопени/u, 'D70'],
  [/тромбоцитопени/u, 'D69.6'],
  [/анеми/u, 'D64.9'],
  [/кровотечен/u, 'R58'],
  [/глауком|закрытоугольн\w*\s+глауком/u, 'H40'],
  [/конъюнктивит/u, 'H10'],
  [/отит/u, 'H66'],
  [/вич[-\s]?инфекц/u, 'B24'],
  [/туберкулез/u, 'A15'],
  [/герпес/u, 'B00'],
  [/кандидоз/u, 'B37'],
  [/грипп/u, 'J10'],
  [/лихорадк|повышен\w*\s+температур/u, 'R50'],
  [/болев\w*\s+синдром|^боль\b/u, 'R52'],
  [/слабост|утомляемост|астени/u, 'R53'],
  [/периферическ\w*\s+отек|^отек[и]?\b/u, 'R60'],
  [/повышен\w*\s+масс\w*\s+тел|прибавк\w*\s+вес|увеличен\w*\s+масс\w*\s+тел/u, 'R63.5'],
  [/феохромоцитом/u, 'D35.0'],
  [/беременнос/u, 'Z33'],
  [/грудн\w*\s+вскармливан|лактац/u, 'Z39.1'],
];

/* -------------------------------------------------------------------------- */
/* 3. Custom Clinical Vocabularies: Effects, Receptors, Monitoring, Antidotes */
/* -------------------------------------------------------------------------- */

const CANONICAL_RECEPTORS: Readonly<Record<string, CodedReceptorDictEntry>> = {
  R_D2: { name: 'D2-дофаминовые рецепторы', zone: 'ЦНС (мезолимбический / нигростриарный путь)' },
  R_5HT2A: { name: '5-HT2A-серотониновые рецепторы', zone: 'Кора ГМ / ЦНС' },
  R_5HT1A: { name: '5-HT1A-серотониновые рецепторы', zone: 'ЦНС (ядра шва, гиппокамп)' },
  R_5HT3: { name: '5-HT3-серотониновые рецепторы', zone: 'Триггерная зона / ЖКТ' },
  R_SERT: { name: 'SERT (переносчик серотонина)', zone: 'Синаптическая щель ЦНС' },
  R_NET: { name: 'NET (переносчик норадреналина)', zone: 'Синаптическая щель ЦНС' },
  R_H1: { name: 'H1-гистаминовые рецепторы', zone: 'ЦНС / тучные клетки / сосуды' },
  R_H2: { name: 'H2-гистаминовые рецепторы', zone: 'Париетальные клетки желудка' },
  R_GABA_A: { name: 'ГАМК-А рецепторы', zone: 'ЦНС (тормозные синапсы)' },
  R_GABA_B: { name: 'ГАМК-Б рецепторы', zone: 'ЦНС' },
  R_M_CHOL: { name: 'М-холинорецепторы', zone: 'ЦНС / гладкая мускулатура / железы' },
  R_ALPHA1: { name: 'α1-адренорецепторы', zone: 'Сосуды / предстательная железа' },
  R_ALPHA2: { name: 'α2-адренорецепторы', zone: 'ЦНС / пресинаптические окончания' },
  R_BETA1: { name: 'β1-адренорецепторы', zone: 'Миокард / ЮГА почек' },
  R_BETA2: { name: 'β2-адренорецепторы', zone: 'Бронхи / сосуды / матка' },
  R_COX1: { name: 'ЦОГ-1 (циклооксигеназа-1)', zone: 'Тромбоциты / слизистая ЖКТ / почки' },
  R_COX2: { name: 'ЦОГ-2 (циклооксигеназа-2)', zone: 'Очаг воспаления / ЦНС' },
  R_ACE: { name: 'АПФ (ангиотензинпревращающий фермент)', zone: 'Эндотелий сосудов / РААС' },
  R_AT1: { name: 'AT1-рецепторы ангиотензина II', zone: 'Сосуды / надпочечники / почки' },
  R_L_CA: { name: 'Кальциевые каналы L-типа', zone: 'Гладкая мускулатура сосудов / миокард' },
  R_NKCC2: { name: 'Na+/K+/2Cl- котранспортёр (NKCC2)', zone: 'Петля Генле (почки)' },
  R_NCC: { name: 'Na+/Cl- котранспортёр', zone: 'Дистальные канальцы почек' },
  R_HMGCR: { name: 'ГМГ-КоА-редуктаза', zone: 'Гепатоциты (синтез холестерина)' },
  R_PPI: { name: 'H+/K+-АТФаза (протонная помпа)', zone: 'Париетальные клетки желудка' },
  R_MU_OP: { name: 'μ-опиоидные рецепторы', zone: 'ЦНС / спинной мозг' },
  R_NA_CH: { name: 'Потенциалзависимые Na+-каналы', zone: 'Нейроны / кардиомиоциты' },
  R_SGLT2: { name: 'SGLT2 (НГЛТ-2)', zone: 'Проксимальные канальцы почек' },
  R_GLP1: { name: 'Рецепторы ГПП-1', zone: 'Поджелудочная железа / ЦНС' },
  R_GR: { name: 'Глюкокортикоидные рецепторы', zone: 'Внутриклеточные (иммунные клетки, ткани)' },
  R_FXA: { name: 'Фактор свёртывания Xa', zone: 'Каскад коагуляции' },
  R_FIIA: { name: 'Тромбин (фактор IIa)', zone: 'Каскад коагуляции' },
  R_P2Y12: { name: 'P2Y12-рецепторы тромбоцитов', zone: 'Тромбоциты' },
  R_NMDA: { name: 'NMDA-глутаматные рецепторы', zone: 'ЦНС' },
  R_ACHE: { name: 'Ацетилхолинэстераза', zone: 'Синапсы ЦНС / нервно-мышечное соединение' },
};

// ATC prefix -> inferred receptors when instruction did not state pd_targets (marked confirmed: false!)
const ATC_INFERRED_RECEPTORS: readonly (readonly [prefix: string, receptors: readonly string[]])[] =
  [
    ['N05AX', ['R_D2', 'R_5HT2A']],
    ['N05AH', ['R_D2', 'R_5HT2A', 'R_H1']],
    ['N05AA', ['R_D2', 'R_H1', 'R_M_CHOL']],
    ['N05AD', ['R_D2']],
    ['N06AB', ['R_SERT']],
    ['N06AA', ['R_SERT', 'R_NET', 'R_M_CHOL', 'R_H1']],
    ['N05BA', ['R_GABA_A']],
    ['N05CD', ['R_GABA_A']],
    ['N05CF', ['R_GABA_A']],
    ['N02A', ['R_MU_OP']],
    ['C09AA', ['R_ACE']],
    ['C09CA', ['R_AT1']],
    ['C07AB', ['R_BETA1']],
    ['C07AA', ['R_BETA1', 'R_BETA2']],
    ['C08CA', ['R_L_CA']],
    ['C03CA', ['R_NKCC2']],
    ['C03AA', ['R_NCC']],
    ['C10AA', ['R_HMGCR']],
    ['A02BC', ['R_PPI']],
    ['A02BA', ['R_H2']],
    ['A04AA', ['R_5HT3']],
    ['M01AH', ['R_COX2']],
    ['M01A', ['R_COX1', 'R_COX2']],
    ['R03AC', ['R_BETA2']],
    ['R03BB', ['R_M_CHOL']],
    ['R06A', ['R_H1']],
    ['H02AB', ['R_GR']],
    ['B01AF', ['R_FXA']],
    ['B01AE', ['R_FIIA']],
    ['A10BK', ['R_SGLT2']],
    ['A10BJ', ['R_GLP1']],
  ];

const CANONICAL_MONITORING: readonly (readonly [id: string, pattern: RegExp, label: string])[] = [
  ['M_BP', /артериальн\w*\s+давлен|\bад\b|давлен/u, 'Артериальное давление (АД)'],
  ['M_HR', /чсс|пульс|частот\w*\s+сердечн/u, 'ЧСС / пульс'],
  ['M_ECG', /экг|интервал\w*\s+qt/u, 'ЭКГ (вкл. интервал QTc)'],
  [
    'M_RENAL',
    /функц\w*\s+почек|креатинин|скф|клиренс\s+креатинин/u,
    'Функция почек (креатинин / СКФ)',
  ],
  [
    'M_LIVER',
    /функц\w*\s+печен|печеночн\w*\s+фермент|трансаминаз|алт|аст|билирубин/u,
    'Функция печени (АЛТ, АСТ, билирубин)',
  ],
  [
    'M_CBC',
    /общ\w*\s+анализ\w*\s+кров|картин\w*\s+кров|лейкоцит|нейтрофил|тромбоцит|гемоглобин|оак/u,
    'Общий анализ крови (ОАК)',
  ],
  [
    'M_ELECTROLYTES',
    /электролит|калий|натрий|магний|кальций/u,
    'Электролиты крови (K+, Na+, Mg2+)',
  ],
  ['M_GLUCOSE', /глюкоз|гликеми|сахар\s+кров|hba1c/u, 'Глюкоза крови / HbA1c'],
  ['M_COAG', /мно|ачтв|коагулограмм|свертываемост|протромбин/u, 'Коагулограмма (МНО / АЧТВ)'],
  ['M_LIPIDS', /липид|холестерин|лпнп|триглицерид/u, 'Липидный профиль'],
  ['M_WEIGHT', /масс\w*\s+тел|вес\b|имт/u, 'Масса тела / ИМТ'],
  ['M_PROLACTIN', /пролактин/u, 'Уровень пролактина'],
  ['M_TSH', /ттг|гормон\w*\s+щитовидн/u, 'ТТГ / функция щитовидной железы'],
  [
    'M_TDM',
    /концентрац\w*\s+препарат|уровен\w*\s+лития|лекарственн\w*\s+мониторинг/u,
    'Терапевтический лекарственный мониторинг (концентрация в плазме)',
  ],
  ['M_OPHTH', /глазн\w*\s+давлен|вгд|офтальмолог|зрен/u, 'Офтальмологический контроль / ВГД'],
  ['M_CPK', /кфк|креатинфосфокиназ/u, 'КФК (креатинфосфокиназа)'],
];

const VERIFIED_ANTIDOTES: readonly (readonly [
  id: string,
  pattern: RegExp,
  entry: CodedAntidoteDictEntry,
])[] = [
  ['A_NALOXONE', /налоксон/u, { ru: 'Налоксон (антагонист опиоидов)', inn: 'налоксон' }],
  [
    'A_FLUMAZENIL',
    /флумазенил/u,
    { ru: 'Флумазенил (антагонист бензодиазепинов)', inn: 'флумазенил' },
  ],
  [
    'A_NAC',
    /ацетилцистеин/u,
    { ru: 'Ацетилцистеин (при передозировке парацетамола)', inn: 'ацетилцистеин' },
  ],
  [
    'A_PROTAMINE',
    /протамин/u,
    { ru: 'Протамина сульфат (антагонист гепарина)', inn: 'протамина сульфат' },
  ],
  [
    'A_VITK',
    /фитоменадион|витамин\w*\s*k1?|менадион/u,
    { ru: 'Витамин K1 / фитоменадион (антагонист АВК)', inn: 'фитоменадион' },
  ],
  [
    'A_FOLINATE',
    /кальция\s+фолинат|лейковорин|фолинов/u,
    { ru: 'Кальция фолинат (лейковорин)', inn: 'кальция фолинат' },
  ],
  ['A_ATROPINE', /атропин/u, { ru: 'Атропин (М-холиноблокатор)', inn: 'атропин' }],
  [
    'A_SUGAMMADEX',
    /сугаммадекс/u,
    { ru: 'Сугаммадекс (антагонист рокурония/векурония)', inn: 'сугаммадекс' },
  ],
  [
    'A_IDARUCIZUMAB',
    /идаруцизумаб/u,
    { ru: 'Идаруцизумаб (антагонист дабигатрана)', inn: 'идаруцизумаб' },
  ],
  [
    'A_ANDEXANET',
    /андексанет/u,
    { ru: 'Андексанет альфа (антагонист ингибиторов Xa)', inn: 'андексанет альфа' },
  ],
  ['A_DEFEROXAMINE', /дефероксамин/u, { ru: 'Дефероксамин (хелатор железа)', inn: 'дефероксамин' }],
  [
    'A_UNITHIOL',
    /унитиол|димеркапрол/u,
    { ru: 'Унитиол / димеркапрол', inn: 'димеркаптопропансульфонат натрия' },
  ],
  [
    'A_GLUCAGON',
    /глюкагон/u,
    { ru: 'Глюкагон (при передозировке β-блокаторов/инсулина)', inn: 'глюкагон' },
  ],
  [
    'A_CALCIUM',
    /кальция\s+(глюконат|хлорид)/u,
    { ru: 'Кальция глюконат / хлорид', inn: 'кальция глюконат' },
  ],
  [
    'A_PYRIDOXINE',
    /пиридоксин|витамин\w*\s*b6/u,
    { ru: 'Пиридоксин (витамин B6)', inn: 'пиридоксин' },
  ],
  ['A_METHYLENE', /метиленов\w*\s+син/u, { ru: 'Метиленовый синий (при метгемоглобинемии)' }],
  ['A_THIOSULFATE', /тиосульфат\s+натрия/u, { ru: 'Натрия тиосульфат', inn: 'натрия тиосульфат' }],
  ['A_PHYSOSTIGMINE', /физостигмин/u, { ru: 'Физостигмин (при антихолинергическом синдроме)' }],
  [
    'A_NEOSTIGMINE',
    /неостигмин|прозерин/u,
    { ru: 'Неостигмин (прозерин)', inn: 'неостигмина метилсульфат' },
  ],
  [
    'A_BIPERIDEN',
    /бипериден|тригексифенидил/u,
    { ru: 'Бипериден (при острой дистонии / ЭПС)', inn: 'бипериден' },
  ],
  [
    'A_DANTROLENE',
    /дантролен/u,
    { ru: 'Дантролен (при ЗНС / злокачественной гипертермии)', inn: 'дантролен' },
  ],
  ['A_FOMEPIZOLE', /фомепизол/u, { ru: 'Фомепизол (ингибитор алкогольдегидрогеназы)' }],
  [
    'A_LIPID',
    /жиров\w*\s+эмульси|липидн\w*\s+эмульси/u,
    { ru: '20% липидная эмульсия (при токсичности местных анестетиков)' },
  ],
  ['A_MESNA', /месна/u, { ru: 'Месна (уропротектор)', inn: 'месна' }],
  ['A_DEXTROSE', /декстроз|глюкоз\w*\s+в\/в/u, { ru: 'Декстроза (глюкоза) в/в при гипогликемии' }],
];

const FORM_DESCRIPTIONS: Readonly<Record<string, CodedFormDescriptionEntry>> = {
  oral_tab: {
    ru: 'Таблетки для приёма внутрь',
    route: 'oral',
    desc: 'Твёрдая дозированная форма для перорального приёма. Обычно запивают водой; модифицированные/кишечнорастворимые формы нельзя делить или разжёвывать.',
  },
  oral_cap: {
    ru: 'Капсулы для приёма внутрь',
    route: 'oral',
    desc: 'Желатиновая или полимерная оболочка с действующим веществом; проглатывают целиком, если инструкция не разрешает вскрытие.',
  },
  oral_odt: {
    ru: 'Таблетки, диспергируемые в полости рта',
    route: 'oral',
    desc: 'Быстро распадаются на языке без обязательного запивания водой — удобно при дисфагии, у детей и для контроля комплаенса.',
  },
  oral_liquid: {
    ru: 'Раствор / сироп / суспензия / капли внутрь',
    route: 'oral',
    desc: 'Жидкая форма с гибким дозированием по массе тела и возрасту; суспензии требуют взбалтывания перед отмериванием.',
  },
  sublingual: {
    ru: 'Сублингвальная / защёчная форма',
    route: 'sublingual',
    desc: 'Всасывается через слизистую полости рта в обход первичного прохождения через печень — быстрое начало действия.',
  },
  iv: {
    ru: 'Раствор / концентрат / лиофилизат для в/в введения',
    route: 'iv',
    desc: 'Внутривенное (болюсное или инфузионное) введение со 100% биодоступностью и немедленным началом действия; требует контроля совместимости и скорости инфузии.',
  },
  im: {
    ru: 'Раствор / суспензия для в/м введения',
    route: 'im',
    desc: 'Внутримышечное введение (в том числе пролонгированные депо-формы); не вводить внутривенно.',
  },
  sc: {
    ru: 'Раствор для подкожного введения',
    route: 'subcutaneous',
    desc: 'Вводится в подкожно-жировую клетчатку (живот, бедро, плечо) с чередованием мест инъекции.',
  },
  inhaled: {
    ru: 'Ингаляционная форма (аэрозоль / порошок / раствор)',
    route: 'inhaled',
    desc: 'Доставка непосредственно в дыхательные пути с минимальным системным действием; после ИГКС необходимо полоскать рот.',
  },
  nasal: {
    ru: 'Назальный спрей / капли',
    route: 'nasal',
    desc: 'Местное (или интраназальное системное) действие на слизистую полости носа.',
  },
  eye: {
    ru: 'Глазные капли / гель / мазь',
    route: 'ophthalmic',
    desc: 'Стерильная офтальмологическая форма; после вскрытия флакона имеет ограниченный срок хранения.',
  },
  ear: {
    ru: 'Ушные капли',
    route: 'otic',
    desc: 'Местное применение в наружный слуховой проход; перед закапыванием рекомендуется согреть флакон в руке.',
  },
  topical: {
    ru: 'Крем / мазь / гель / лосьон для наружного применения',
    route: 'topical',
    desc: 'Местное нанесение на кожу или слизистые; избегать попадания на открытые раны и в глаза, если не указано иное.',
  },
  transdermal: {
    ru: 'Трансдермальная терапевтическая система (пластырь)',
    route: 'transdermal',
    desc: 'Обеспечивает равномерное пролонгированное высвобождение через неповреждённую кожу; места аппликации чередуют.',
  },
  rectal_vag: {
    ru: 'Суппозитории / свечи (ректальные или вагинальные)',
    route: 'rectal',
    desc: 'Местное или системное действие при невозможности перорального приёма (рвота, ранний детский возраст).',
  },
  other: {
    ru: 'Лекарственная форма',
    route: 'other',
    desc: 'Применяется строго по пути введения и схеме, указанным в официальной инструкции.',
  },
};

function detectFormulaVariantTag(form: string, tradeName: string, inn: string): string | null {
  const txt = `${tradeName} ${form} ${inn}`.toLowerCase().replaceAll('ё', 'е');
  if (/пэгилированн|пегилированн|липосомальн|келикс/u.test(txt)) return 'Липосомальный';
  if (/депо\b|деканоат|пальмитат|пролонгирован\w*\s+действи\w*\s+для\s+внутримышеч/u.test(txt)) {
    return 'Депо (в/м)';
  }
  if (
    /пролонгирован|модифицирован\w*\s+высвобожд|ретард|хроно|орос|\b(?:sr|xr|er|cr|mr|xl)\b|лонг\b|зок\b/u.test(
      txt,
    )
  ) {
    return 'Пролонг';
  }
  if (/диспергиру|ку-?таб|экспресс|рапид/u.test(txt)) return 'Быстрое / диспергируемое';
  if (/сукцинат/u.test(txt)) return 'Сукцинат';
  if (/тартрат/u.test(txt)) return 'Тартрат';
  if (/кали[яй]\b|калиев/u.test(txt)) return 'Калиевая соль';
  if (/кишечнорастворим/u.test(txt)) return 'Кишечнорастворимая';
  return null;
}

function classifyFormDescKey(form: string, route: string): string {
  const f = normalizeText(form);
  if (/диспергиру|рассасыван/u.test(f)) return 'oral_odt';
  if (route === 'sublingual' || /подъязыч|сублингвал|защечн/u.test(f)) return 'sublingual';
  if (route === 'subcutaneous' || /подкожн/u.test(f)) return 'sc';
  if (route === 'iv' || /инфуз|внутривенн/u.test(f)) return 'iv';
  if (route === 'im' || /внутримышечн|инъекц|лиофилизат/u.test(f)) return 'im';
  if (route === 'inhaled' || /ингаляц|аэрозол/u.test(f)) return 'inhaled';
  if (/назальн|в нос/u.test(f)) return 'nasal';
  if (/глазн|офтальм/u.test(f)) return 'eye';
  if (/ушн/u.test(f)) return 'ear';
  if (/пластыр|трансдермал/u.test(f)) return 'transdermal';
  if (/суппозитор|свеч|ректальн|вагинальн/u.test(f)) return 'rectal_vag';
  if (/маз[ьи]|крем|гел[ьи]|наружн|лосьон|паст/u.test(f)) return 'topical';
  if (/капсул/u.test(f)) return 'oral_cap';
  if (/сироп|суспенз|капли|раствор для приема|эликсир/u.test(f)) return 'oral_liquid';
  if (/таблет|драже|гранул|порошок для приема/u.test(f)) return 'oral_tab';
  return 'other';
}

/* -------------------------------------------------------------------------- */
/* 4. Load MKB-10, ICD-11 (2026-01 RU), Comparison Index, КР Relations        */
/* -------------------------------------------------------------------------- */

interface IcdLookup {
  readonly icd10TitleByCode: Map<string, string>;
  readonly icd10ByNormTitle: Map<string, string>;
  readonly icd11TitleByCode: Map<string, string>;
  readonly icd11ByNormTitle: Map<string, string>;
  readonly icd10To11: Map<string, string[]>;
}

function loadIcdLookups(): IcdLookup {
  const icd10TitleByCode = new Map<string, string>();
  const icd10ByNormTitle = new Map<string, string>();

  if (existsSync(MKB_DB_PATH)) {
    const db = new Database(MKB_DB_PATH, { readonly: true });
    const rows = db
      .query(`SELECT title, metadata_json FROM documents WHERE source_type = 'rls_mkb_reference'`)
      .all() as { title: string; metadata_json: string }[];
    for (const row of rows) {
      let code = '';
      try {
        const meta = JSON.parse(row.metadata_json) as { mkbCode?: string };
        code = (meta.mkbCode ?? '').trim().toUpperCase();
      } catch {
        continue;
      }
      if (!code || code.includes('-')) continue;
      const cleanTitle = row.title
        .replace(new RegExp(`^${code.replace('.', '\\.')}\\s+`, 'i'), '')
        .replace(/,\s*МКБ-10$/u, '')
        .trim();
      if (!cleanTitle) continue;
      if (!icd10TitleByCode.has(code)) icd10TitleByCode.set(code, cleanTitle);
      const norm = normalizeText(cleanTitle);
      if (norm.length >= 4 && !icd10ByNormTitle.has(norm)) {
        icd10ByNormTitle.set(norm, code);
      }
    }
    db.close();
  }

  // Load WHO ICD-10 -> ICD-11 crosswalk
  const icd10To11 = new Map<string, string[]>();
  const icd11TitleByCode = new Map<string, string>();
  const icd11ByNormTitle = new Map<string, string>();

  if (existsSync(ICD10_TO_11_PATH)) {
    const raw = JSON.parse(readFileSync(ICD10_TO_11_PATH, 'utf8')) as {
      targets: readonly [string, string, string, number, string][];
      one: Record<string, number | [number, string]>;
      multiple: Record<string, (number | [number, string])[]>;
    };
    const extractTargetCode = (entry: number | [number, string]): string | null => {
      if (typeof entry === 'number') {
        return raw.targets[entry]?.[1] ?? null;
      }
      const idx = entry[0];
      return raw.targets[idx]?.[1] ?? null;
    };
    for (const target of raw.targets) {
      const code = target[1];
      const title = target[2];
      if (code && title) {
        icd11TitleByCode.set(code, title);
        const norm = normalizeText(title);
        if (norm.length >= 4 && !icd11ByNormTitle.has(norm)) {
          icd11ByNormTitle.set(norm, code);
        }
      }
    }
    for (const [icd10, val] of Object.entries(raw.one)) {
      const c = extractTargetCode(val);
      if (c) icd10To11.set(icd10.toUpperCase(), [c]);
    }
    for (const [icd10, arr] of Object.entries(raw.multiple)) {
      const codes = [
        ...new Set(arr.map(extractTargetCode).filter((x): x is string => Boolean(x))),
      ].slice(0, 3);
      if (codes.length > 0 && !icd10To11.has(icd10.toUpperCase())) {
        icd10To11.set(icd10.toUpperCase(), codes);
      }
    }
  }

  // Enrich Russian ICD-11 direct title lookup from SimpleTabulation-ICD-11-MMS-ru.zip
  if (existsSync(ICD11_RU_ZIP_PATH)) {
    const res = spawnSync(
      'unzip',
      ['-p', ICD11_RU_ZIP_PATH, 'SimpleTabulation-ICD-11-MMS-ru.txt'],
      {
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'utf8',
      },
    );
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.split('\n');
      for (let i = 1; i < lines.length; i += 1) {
        const cols = lines[i]?.split('\t');
        if (!cols || cols.length < 6) continue;
        const code = (cols[2] ?? '').trim();
        const titleRaw = (cols[5] ?? '')
          .replace(/^"|"$/gu, '')
          .replace(/^(?:-\s*)+/u, '')
          .trim();
        if (!code || !titleRaw) continue;
        if (!icd11TitleByCode.has(code)) icd11TitleByCode.set(code, titleRaw);
        const norm = normalizeText(titleRaw);
        if (norm.length >= 5 && !icd11ByNormTitle.has(norm)) {
          icd11ByNormTitle.set(norm, code);
        }
      }
    }
  }

  return { icd10TitleByCode, icd10ByNormTitle, icd11TitleByCode, icd11ByNormTitle, icd10To11 };
}

interface ComparisonCardInfo {
  readonly slug: string;
  readonly inn: string;
  readonly atc: readonly string[];
  readonly officialGroups: readonly string[];
  readonly forms: readonly { readonly form: string; readonly strengths: readonly string[] }[];
}

function loadComparisonIndex(): {
  byInnKey: Map<string, ComparisonCardInfo>;
  docIdToInnKey: Map<string, string>;
} {
  const byInnKey = new Map<string, ComparisonCardInfo>();
  const docIdToInnKey = new Map<string, string>();
  if (!existsSync(COMPARISON_INDEX_PATH)) return { byInnKey, docIdToInnKey };

  const raw = JSON.parse(readFileSync(COMPARISON_INDEX_PATH, 'utf8')) as {
    forms: readonly string[];
    cards: readonly {
      s: string;
      n: string;
      a?: readonly string[];
      g?: readonly string[];
      f?: readonly [number, readonly string[], number][];
    }[];
    documents: Record<string, { c: readonly number[]; t?: string }>;
  };

  const cardIndexToKey = new Map<number, string>();
  raw.cards.forEach((card, idx) => {
    const key = normalizeInnKey(card.n);
    if (!key) return;
    cardIndexToKey.set(idx, key);
    const parsedForms = (card.f ?? []).map(([formIdx, strengths]) => ({
      form: raw.forms[formIdx] ?? '',
      strengths: strengths ?? [],
    }));
    byInnKey.set(key, {
      slug: card.s,
      inn: displayInn(card.n),
      atc: card.a ?? [],
      officialGroups: card.g ?? [],
      forms: parsedForms,
    });
  });

  for (const [docId, docMeta] of Object.entries(raw.documents)) {
    const firstIdx = docMeta.c[0];
    if (firstIdx !== undefined) {
      const key = cardIndexToKey.get(firstIdx);
      if (key) docIdToInnKey.set(docId, key);
    }
  }

  return { byInnKey, docIdToInnKey };
}

function loadKrMedicationRelations(): Map<string, CompiledDrugKrSchemaRef[]> {
  const byInnKey = new Map<string, Map<string, CompiledDrugKrSchemaRef>>();
  if (existsSync(KR_RELATIONS_DIR)) {
    for (const file of readdirSync(KR_RELATIONS_DIR)) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(KR_RELATIONS_DIR, file), 'utf8')) as {
          entities?: readonly {
            entityType?: string;
            canonicalName?: string;
            externalIds?: { officialClinicalId?: string };
            metadata?: { sourceDocumentId?: string };
          }[];
        };
        const entities = parsed.entities ?? [];
        const cond = entities.find((e) => e.entityType === 'condition');
        const krId =
          cond?.metadata?.sourceDocumentId ??
          (cond?.externalIds?.officialClinicalId
            ? `kr.rf.${cond.externalIds.officialClinicalId}`
            : null);
        const krTitle = cond?.canonicalName?.trim() ?? '';
        if (!krId || !krTitle) continue;
        for (const ent of entities) {
          if (ent.entityType !== 'medication' || !ent.canonicalName) continue;
          const key = normalizeInnKey(ent.canonicalName);
          if (!key) continue;
          let map = byInnKey.get(key);
          if (!map) {
            map = new Map();
            byInnKey.set(key, map);
          }
          if (!map.has(krId)) {
            map.set(krId, { krId, krTitle });
          }
        }
      } catch {
        // skip unreadable relation file
      }
    }
  }

  // Enrich with sectionId / offLabel from kr-schemas/tables.jsonl
  if (existsSync(KR_TABLES_JSONL)) {
    const lines = readFileSync(KR_TABLES_JSONL, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const t = JSON.parse(line) as {
          kr_id?: string;
          kr_title?: string;
          section_id?: string;
          kind?: string;
          linked_inns?: readonly string[];
          off_label_markers?: readonly string[];
        };
        if (
          !t.kr_id ||
          !t.linked_inns?.length ||
          (t.kind !== 'therapy_dosing' &&
            t.kind !== 'therapy_choice' &&
            t.kind !== 'therapy_titration' &&
            t.kind !== 'infusion_protocol')
        ) {
          continue;
        }
        const offLabel = (t.off_label_markers?.length ?? 0) > 0;
        for (const inn of t.linked_inns) {
          const key = normalizeInnKey(inn);
          if (!key) continue;
          let map = byInnKey.get(key);
          if (!map) {
            map = new Map();
            byInnKey.set(key, map);
          }
          const existing = map.get(t.kr_id);
          map.set(t.kr_id, {
            krId: t.kr_id,
            krTitle: existing?.krTitle || t.kr_title || t.kr_id,
            sectionId: t.section_id ?? existing?.sectionId,
            offLabel: offLabel || existing?.offLabel || undefined,
          });
        }
      } catch {
        // skip malformed line
      }
    }
  }

  // Enrich with structured therapy lines & cross-links from compiled kr-briefings.json
  const LINE_PRIORITY: Readonly<Record<string, number>> = {
    '1st': 6,
    rescue: 5,
    '2nd': 4,
    maintenance: 3,
    prophylaxis: 2,
    alt: 1,
    other: 0,
  };
  const upsertKrRef = (
    rawInn: string,
    krId: string,
    krTitle: string,
    sectionId?: string,
    line?: string,
  ): void => {
    const key = normalizeInnKey(rawInn);
    if (!key) return;
    let map = byInnKey.get(key);
    if (!map) {
      map = new Map();
      byInnKey.set(key, map);
    }
    const existing = map.get(krId);
    const bestLine =
      line &&
      (!existing?.line || (LINE_PRIORITY[line] ?? -1) > (LINE_PRIORITY[existing.line] ?? -1))
        ? line
        : existing?.line;
    map.set(krId, {
      krId,
      krTitle: existing?.krTitle || krTitle || krId,
      sectionId: existing?.sectionId ?? sectionId,
      line: bestLine,
      offLabel: existing?.offLabel,
    });
  };

  if (existsSync(KR_BRIEFINGS_JSON)) {
    try {
      const pack = JSON.parse(readFileSync(KR_BRIEFINGS_JSON, 'utf8')) as {
        briefings?: readonly {
          krId?: string;
          title?: string;
          treatmentLines?: readonly {
            line?: string;
            drugs?: readonly string[];
            sectionId?: string;
          }[];
          crossLinks?: readonly { canonical?: string; sectionId?: string }[];
        }[];
      };
      for (const b of pack.briefings ?? []) {
        if (!b.krId || !b.title) continue;
        for (const tl of b.treatmentLines ?? []) {
          for (const drug of tl.drugs ?? []) {
            upsertKrRef(drug, b.krId, b.title, tl.sectionId ?? 'doc_3', tl.line);
          }
        }
        for (const link of b.crossLinks ?? []) {
          if (link.canonical) {
            upsertKrRef(link.canonical, b.krId, b.title, link.sectionId ?? 'doc_3');
          }
        }
      }
    } catch {
      // skip unreadable kr-briefings.json
    }
  }

  // Enrich with verified encoded КР treatment lines & key_drugs from kr.jsonl
  if (existsSync(KR_ENCODED_JSONL)) {
    const latestKr = new Map<
      string,
      {
        kr_id?: string;
        title?: string;
        data?: {
          treatment_lines?: readonly { line?: string; drugs?: readonly string[] }[];
          key_drugs?: readonly string[];
        };
      }
    >();
    for (const line of readFileSync(KR_ENCODED_JSONL, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as {
          kr_id?: string;
          title?: string;
          data?: {
            treatment_lines?: readonly { line?: string; drugs?: readonly string[] }[];
            key_drugs?: readonly string[];
          };
        };
        if (rec.kr_id) latestKr.set(rec.kr_id, rec);
      } catch {
        // skip
      }
    }
    for (const [krId, rec] of latestKr) {
      const krTitle = rec.title?.trim() ?? krId;
      for (const tl of rec.data?.treatment_lines ?? []) {
        for (const drug of tl.drugs ?? []) {
          upsertKrRef(drug, krId, krTitle, 'doc_3', tl.line);
        }
      }
      for (const drug of rec.data?.key_drugs ?? []) {
        upsertKrRef(drug, krId, krTitle, 'doc_3');
      }
    }
  }

  const out = new Map<string, CompiledDrugKrSchemaRef[]>();
  for (const [k, map] of byInnKey) {
    // Prioritize entries that have an explicit therapy line (1st/rescue/2nd)
    const sorted = [...map.values()].toSorted(
      (a, b) => (LINE_PRIORITY[b.line ?? ''] ?? -1) - (LINE_PRIORITY[a.line ?? ''] ?? -1),
    );
    out.set(k, sorted.slice(0, 24));
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 5. Compiler Core                                                           */
/* -------------------------------------------------------------------------- */

const VALID_CYP_TOKEN = /^(?:CYP\d[A-Z]\d+|UGT\d[A-Z]\d+|P-gp|OATP\w*|BCRP|OCT\d*|MATE\d*)$/iu;

function cleanCypList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const token = item.trim().replace(/^cyp/i, 'CYP').replace(/^ugt/i, 'UGT');
    if (VALID_CYP_TOKEN.test(token)) out.add(token);
  }
  return out.size > 0 ? [...out] : undefined;
}

function resolveTextbookGroups(atcCodes: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const rawAtc of atcCodes) {
    const atc = rawAtc.trim().toUpperCase();
    // Longest prefix wins per ATC code
    let bestId: string | null = null;
    let bestLen = 0;
    for (const [prefix, id] of TEXTBOOK_GROUPS_BY_ATC) {
      if (atc.startsWith(prefix) && prefix.length > bestLen) {
        bestId = id;
        bestLen = prefix.length;
      }
    }
    if (bestId) ids.add(bestId);
  }
  return [...ids];
}

function matchReceptorId(targetName: string): string | null {
  const t = normalizeText(targetName);
  if (/d2|дофамин/u.test(t)) return 'R_D2';
  if (/5-?ht2a/u.test(t)) return 'R_5HT2A';
  if (/5-?ht1a/u.test(t)) return 'R_5HT1A';
  if (/5-?ht3/u.test(t)) return 'R_5HT3';
  if (/sert|захват\w*\s+серотонин/u.test(t)) return 'R_SERT';
  if (/\bnet\b|захват\w*\s+норадреналин/u.test(t)) return 'R_NET';
  if (/h1|н1|гистамин\w*\s*1/u.test(t)) return 'R_H1';
  if (/h2|н2|гистамин\w*\s*2/u.test(t)) return 'R_H2';
  // Subtype is not implied by the transmitter name. Russian instructions use
  // А/A for A and Б/В/B for B (including subscript OCR variants).
  if (/(?:гамк|gaba)[\s_-]*[аa](?![а-яa-z])/u.test(t)) return 'R_GABA_A';
  if (/(?:гамк|gaba)[\s_-]*[бвbβ](?![а-яa-z])/u.test(t)) return 'R_GABA_B';
  if (/м-?холин|мускарин/u.test(t)) return 'R_M_CHOL';
  if (/альфа-?1|α1|a1-?адрен/u.test(t)) return 'R_ALPHA1';
  if (/альфа-?2|α2|a2-?адрен/u.test(t)) return 'R_ALPHA2';
  if (/бета-?1|β1|b1-?адрен/u.test(t)) return 'R_BETA1';
  if (/бета-?2|β2|b2-?адрен/u.test(t)) return 'R_BETA2';
  if (/цог-?1|cox-?1/u.test(t)) return 'R_COX1';
  if (/цог-?2|cox-?2|циклооксигеназ/u.test(t)) return 'R_COX2';
  if (/\bапф\b|\bace\b|ангиотензинпревращ/u.test(t)) return 'R_ACE';
  if (/at1|ат1|ангиотензин\w*\s*ii/u.test(t)) return 'R_AT1';
  if (/кальциев\w*\s+канал/u.test(t)) return 'R_L_CA';
  if (/гмг-?коа|hmg/u.test(t)) return 'R_HMGCR';
  if (/протонн\w*\s+помп|атфаз/u.test(t)) return 'R_PPI';
  if (/опиоид|мю-?рецептор/u.test(t)) return 'R_MU_OP';
  if (/натриев\w*\s+канал/u.test(t)) return 'R_NA_CH';
  if (/sglt2|нглт-?2/u.test(t)) return 'R_SGLT2';
  if (/гпп-?1|glp-?1/u.test(t)) return 'R_GLP1';
  if (/глюкокортикоид/u.test(t)) return 'R_GR';
  if (/фактор\w*\s+xa|\bxa\b/u.test(t)) return 'R_FXA';
  if (/тромбин|фактор\w*\s+iia/u.test(t)) return 'R_FIIA';
  if (/p2y12/u.test(t)) return 'R_P2Y12';
  if (/nmda|нмда/u.test(t)) return 'R_NMDA';
  if (/ацетилхолинэстераз/u.test(t)) return 'R_ACHE';
  return null;
}

class CodebookBuilder {
  readonly usedIcd10: Record<string, string> = {};
  readonly usedIcd11: Record<string, string> = {};
  readonly usedIcd10To11: Record<string, string[]> = {};
  readonly condDict: Record<string, CodedConditionDictEntry> = {};
  private readonly condNormToId = new Map<string, string>();
  private nextCondId = 1;

  readonly effDict: Record<string, CodedEffectDictEntry> = {};
  private readonly effNormToId = new Map<string, string>();
  private nextEffId = 1;

  readonly recDict: Record<string, CodedReceptorDictEntry> = {};
  private readonly recNormToId = new Map<string, string>();
  private nextRecId = 1;

  readonly monDict: Record<string, string> = {};
  private readonly monNormToId = new Map<string, string>();
  private nextMonId = 1;

  readonly antDict: Record<string, CodedAntidoteDictEntry> = {};
  readonly grpDict: Record<string, CodedTextbookGroupEntry> = {};

  constructor(private readonly icd: IcdLookup) {
    for (const [id, entry] of Object.entries(CANONICAL_RECEPTORS)) {
      this.recDict[id] = entry;
    }
  }

  private registerIcd10(code: string): string {
    const c = code.toUpperCase();
    if (!this.usedIcd10[c]) {
      this.usedIcd10[c] = this.icd.icd10TitleByCode.get(c) ?? c;
    }
    const mapped11 = this.icd.icd10To11.get(c) ?? this.icd.icd10To11.get(c.split('.')[0] ?? c);
    if (mapped11 && mapped11.length > 0) {
      this.usedIcd10To11[c] = mapped11;
      for (const c11 of mapped11) {
        if (!this.usedIcd11[c11]) {
          this.usedIcd11[c11] = this.icd.icd11TitleByCode.get(c11) ?? c11;
        }
      }
    }
    return c;
  }

  private registerIcd11(code: string): string {
    if (!this.usedIcd11[code]) {
      this.usedIcd11[code] = this.icd.icd11TitleByCode.get(code) ?? code;
    }
    return `11:${code}`;
  }

  encodeClinicalTerm(raw: string): CodedTermRef | null {
    const trimmed = raw.trim().replace(/\s+/gu, ' ');
    if (!trimmed || trimmed.length < 2) return null;
    const norm = normalizeText(trimmed);
    if (norm === 'regimens' || norm === 'null' || norm === 'нет' || norm === 'не указано') {
      return null;
    }

    // 1. Exact ICD-10 title match
    const exact10 = this.icd.icd10ByNormTitle.get(norm);
    if (exact10) {
      return this.registerIcd10(exact10);
    }

    // 2. Exact ICD-11 Russian title match (especially conditions not directly in ICD-10)
    const exact11 = this.icd.icd11ByNormTitle.get(norm);
    if (exact11) {
      return this.registerIcd11(exact11);
    }

    // 3. Curated synonym -> ICD-10 (preserve qualifier if raw phrase contains extra clinical detail!)
    for (const [pattern, icd10] of CLINICAL_SYNONYM_TO_ICD10) {
      if (pattern.test(norm)) {
        const code = this.registerIcd10(icd10);
        const titleNorm = normalizeText(this.usedIcd10[code] ?? '');
        const hasExtraDetail =
          trimmed.length > Math.max(titleNorm.length + 14, 34) &&
          !/^(?:повышенная\s+чувствительность|гиперчувствительность|аллергия\s+на)\b/u.test(norm) &&
          !/^период грудного вскармливания$/u.test(norm);
        return hasExtraDetail ? [code, trimmed] : code;
      }
    }

    return this.verbatimCondition(trimmed);
  }

  verbatimCondition(trimmed: string): string {
    const norm = normalizeText(trimmed);
    const existing = this.condNormToId.get(norm);
    if (existing) return existing;
    const id = `C${this.nextCondId++}`;
    this.condNormToId.set(norm, id);
    this.condDict[id] = { ru: trimmed.charAt(0).toUpperCase() + trimmed.slice(1) };
    return id;
  }

  encodeMonitoring(raw: string): CodedTermRef | null {
    const trimmed = raw.trim().replace(/\s+/gu, ' ');
    if (!trimmed || trimmed.length < 2) return null;
    const norm = normalizeText(trimmed);
    for (const [id, pattern, label] of CANONICAL_MONITORING) {
      if (pattern.test(norm)) {
        this.monDict[id] = label;
        return trimmed.length > label.length + 16 ? [id, trimmed] : id;
      }
    }
    const existing = this.monNormToId.get(norm);
    if (existing) return existing;
    const id = `M${this.nextMonId++}`;
    this.monNormToId.set(norm, id);
    this.monDict[id] = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    return id;
  }

  encodeReceptor(rawTarget: string, zone?: string | null): string {
    const canonical = matchReceptorId(rawTarget);
    if (canonical) return canonical;
    const trimmed = rawTarget.trim().replace(/\s+/gu, ' ');
    const norm = normalizeText(trimmed);
    const existing = this.recNormToId.get(norm);
    if (existing) return existing;
    const id = `R${this.nextRecId++}`;
    this.recNormToId.set(norm, id);
    this.recDict[id] = { name: trimmed, zone: zone ?? undefined };
    return id;
  }

  encodeEffect(rawEffect: string): CodedEffectEntry | null {
    const trimmed = rawEffect.trim().replace(/\s+/gu, ' ');
    if (trimmed.length < 3) return null;
    // The extraction has independent effect and drug-target lists. Neither a
    // co-occurring target nor ATC membership proves a causal effect–target link.
    // Preserve qualifiers and multi-effect wording instead of collapsing text
    // into an unqualified, sometimes contradictory, canonical label.
    const norm = normalizeText(trimmed);
    const existing = this.effNormToId.get(norm);
    const id = existing ?? `E${this.nextEffId++}`;
    if (!existing) {
      this.effNormToId.set(norm, id);
      this.effDict[id] = { ru: trimmed.charAt(0).toUpperCase() + trimmed.slice(1) };
    }
    return { e: id, confirmed: true };
  }

  encodeAntidote(raw: string | null | undefined): string[] {
    if (!raw || typeof raw !== 'string') return [];
    const norm = normalizeText(raw);
    const out: string[] = [];
    for (const [id, pattern, entry] of VERIFIED_ANTIDOTES) {
      if (pattern.test(norm)) {
        this.antDict[id] = entry;
        out.push(id);
      }
    }
    return out;
  }

  registerTextbookGroup(id: string): void {
    if (this.grpDict[id]) return;
    const found = TEXTBOOK_GROUPS_BY_ATC.find(([, gid]) => gid === id);
    if (found) this.grpDict[id] = found[2];
  }
}

function inferReceptorsFromAtc(atcCodes: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of atcCodes) {
    const atc = raw.trim().toUpperCase();
    for (const [prefix, recs] of ATC_INFERRED_RECEPTORS) {
      if (atc.startsWith(prefix)) {
        for (const r of recs) out.add(r);
        break;
      }
    }
  }
  return [...out];
}

function dedupeCodedRefs(refs: readonly CodedTermRef[], limit: number): CodedTermRef[] {
  const seenBare = new Set<string>();
  const seenCodeNotePrefix = new Set<string>();
  const out: CodedTermRef[] = [];
  for (const ref of refs) {
    const code = typeof ref === 'string' ? ref : ref[0];
    if (typeof ref === 'string') {
      if (seenBare.has(code)) continue;
      seenBare.add(code);
      out.push(ref);
    } else {
      const cleanNote = ref[1].replace(/[<«]+$/u, '').trim();
      const notePrefix = normalizeText(cleanNote)
        .replace(/[,.;:]/gu, '')
        .slice(0, 42);
      const key = `${code}::${notePrefix}`;
      if (seenCodeNotePrefix.has(key)) continue;
      seenCodeNotePrefix.add(key);
      out.push([code, cleanNote]);
    }
    if (out.length >= limit) break;
  }
  return out;
}

const PREGNANCY_RANK: Record<string, number> = {
  contraindicated: 4,
  trimester_restricted: 3,
  caution: 2,
  allowed: 1,
};

const LACTATION_RANK: Record<string, number> = {
  contraindicated: 3,
  caution: 2,
  allowed: 1,
};

const ADJ_RANK: Record<string, number> = {
  contraindicated: 3,
  reduce: 2,
  none: 1,
};

const AVOID_RANK: Record<string, number> = {
  avoid: 3,
  caution: 2,
  allowed: 1,
  none: 1,
};

function pickStricter(
  a: string | null | undefined,
  b: string | null | undefined,
  rank: Record<string, number>,
): string | null {
  const ra = a ? (rank[a] ?? 0) : 0;
  const rb = b ? (rank[b] ?? 0) : 0;
  if (ra === 0 && rb === 0) return null;
  return rb > ra ? (b ?? null) : (a ?? null);
}

interface RawInklingRecord {
  readonly doc_id: string;
  readonly tier: number;
  readonly meta_inn?: string;
  readonly meta_trade_name?: string;
  readonly meta_dosage_form?: string;
  readonly verification?: { readonly status?: string };
  readonly data?: Record<string, unknown>;
}

const CLIPPED_ENCODER_TAIL_RE =
  /(?:ия|ии|ий|ые|ых|ов|ей|ам|ах|ом|ем|ое|ая|ую|ой|ть|ся|ет|ют|ат|ят|ны|на|но|не|ен|ан|ин|он|ун|ок|ек|ик|ак|ов|ев|ат|ит|от|ут|аз|оз|из|ез|ы|и|а|я|о|е|у|ю|ь|й|м|н|р|л|т|д|с|з|в|ф|г|к|х|п|б|ч|ш|щ|ж|ц)$/iu;

const DANGLING_CONNECTOR_RE =
  /(?:^|\s)(?:и|или|а|но|в|во|на|при|для|с|со|по|к|ко|о|об|от|из|у|до|за|под|над|без|не|ни|между|через|как|что|или\/и|и\/или|[а-яё])$/iu;

const OBVIOUS_CLIPPED_END_RE =
  /(?:кле|леч|тера|ингиби|заболев|спе|поче|пече|активи|нейролептик|тубероинфундибулярн|гипер|хр|пентилентетраз|достаточ|недостаточ|примене|препара|концентрац|рецепторн|чувствитель|передозиров|взаимодейст|противопоказ|одновремен|продолжитель|длитель|выражен|сердеч|желудоч|дыхатель|артериаль|вегетатив|нежелатель|побоч|беремен|лактац|вскармлива|наруш|повыш|сниж|уменьш|увелич|измен|развит|возникнов|симпто|синдро|реакц|функц|активн|секрец|метабол|вывед|элимин|абсорб|распредел|связыва|удлине|угнете|стимул|блокир|подавл|ингибир|усиле|ослабл)$/iu;

const instructionTextCache = new Map<string, string | null>();

function readCleanInstructionText(docId: string): string | null {
  if (instructionTextCache.has(docId)) return instructionTextCache.get(docId) ?? null;
  if (!/^drug\.rf\.[a-f0-9]+\.instruction$/u.test(docId)) {
    instructionTextCache.set(docId, null);
    return null;
  }
  const file = join('data/intermediate/grls-full-final', `${docId}.md`);
  if (!existsSync(file)) {
    instructionTextCache.set(docId, null);
    return null;
  }
  const cleaned = readFileSync(file, 'utf8')
    .replace(/<!--.*?-->/gsu, ' ')
    .replace(/([а-яёА-ЯЁ])-\s*\n\s*([а-яёА-ЯЁ])/gu, '$1$2')
    .replace(/([а-яёА-ЯЁ])- (?=[а-яёА-ЯЁ])/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  if (instructionTextCache.size > 200) {
    const firstKey = instructionTextCache.keys().next().value;
    if (firstKey !== undefined) instructionTextCache.delete(firstKey);
  }
  instructionTextCache.set(docId, cleaned);
  return cleaned;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function hasUnclosedParen(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (depth < 0) return true;
  }
  return depth !== 0;
}

/**
 * Systematically repairs LLM-clipped codebook strings using the exact source instruction `.md`
 * (with strict >=2-word anchors) and removes unrecoverable dangling/truncated stubs.
 */
function repairClippedCodebookText(raw: string, docId: string): string | null {
  let text = raw
    .replace(/[\u200b\ufeff]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!text) return null;

  if (text.startsWith('(') && !text.includes(')')) {
    return null;
  }

  text = text.replace(/[,;:/—–-]+\s*$/u, '').trim();
  if (text.length < 3) return null;

  const source = readCleanInstructionText(docId);
  const unclosed = hasUnclosedParen(text);
  const danglingConnector = DANGLING_CONNECTOR_RE.test(text);

  if (source && (unclosed || danglingConnector || /[а-яё]$/iu.test(text))) {
    const tokens = text.match(/[а-яёa-z0-9/.-]+/giu) ?? [];
    if (tokens.length >= 2) {
      const lastToken = tokens[tokens.length - 1] ?? '';
      const anchorSizes = tokens.length >= 3 ? [3, 2] : [2];
      for (const n of anchorSizes) {
        const prefixTokens = tokens.slice(-n, -1);
        if (prefixTokens.every((t) => t.length <= 2)) continue;
        const patternStr = `${prefixTokens.map(escapeRegExp).join('[\\s,;:()«»"–—-]+')}[\\s,;:()«»"–—-]+(${escapeRegExp(lastToken)}[а-яёa-z-]*)`;
        const re = new RegExp(patternStr, 'iu');
        const match = re.exec(source);
        if (!match) continue;
        const matchedLast = match[1] ?? lastToken;
        const afterIdx = match.index + match[0].length;
        const tailInSource = source.slice(afterIdx, afterIdx + 120);

        if (matchedLast.length > lastToken.length) {
          const extraWord = matchedLast.slice(lastToken.length);
          let completed = `${text}${extraWord}`;
          if (hasUnclosedParen(completed)) {
            const closeIdx = tailInSource.indexOf(')');
            if (closeIdx >= 0 && closeIdx <= 90) {
              completed = `${completed}${tailInSource.slice(0, closeIdx + 1)}`;
            }
          } else if (
            /(?:ингибитор\p{L}*|недостаточност\p{L}*|заболеван\p{L}*|лечени\p{L}*|терапи\p{L}*|применен\p{L}*|оболочк\p{L}*)$/iu.test(
              completed,
            )
          ) {
            const phraseMatch =
              /^(\s+[а-яёa-z0-9-]+(?:\s+[а-яёa-z0-9-]+)?(?:\s*\([^)]{2,55}\))?)/iu.exec(
                tailInSource,
              );
            if (phraseMatch && /(?:CYP|QT|МАО|АПФ|АРА|НПВП|СИОЗС|\()/u.test(phraseMatch[1] ?? '')) {
              completed = `${completed}${phraseMatch[1]}`;
            }
          }
          text = completed.replace(/[,;:/—–-]+\s*$/u, '').trim();
          break;
        }
        if (unclosed) {
          const closeIdx = tailInSource.indexOf(')');
          if (closeIdx >= 0 && closeIdx <= 90) {
            text = `${text}${tailInSource.slice(0, closeIdx + 1)}`.trim();
            break;
          }
        } else if (danglingConnector) {
          const clauseMatch = /^(\s+[^.;!\n]{3,65}?)(?=[.;!\n]|$)/u.exec(tailInSource);
          if (clauseMatch?.[1]) {
            const candidate = `${text}${clauseMatch[1]}`.replace(/[,;:/—–-]+\s*$/u, '').trim();
            if (!hasUnclosedParen(candidate) && !DANGLING_CONNECTOR_RE.test(candidate)) {
              text = candidate;
              break;
            }
          }
        }
      }
    }
  }

  if (hasUnclosedParen(text)) {
    const openIdx = text.lastIndexOf('(');
    if (openIdx >= 8) {
      text = text
        .slice(0, openIdx)
        .replace(/[,;:/—–-]+\s*$/u, '')
        .trim();
    } else {
      return null;
    }
  }

  text = text.replace(/[,;:/—–-]+\s*$/u, '').trim();

  if (text.length < 4) return null;
  if (DANGLING_CONNECTOR_RE.test(text)) return null;
  if (text.length >= 30 && OBVIOUS_CLIPPED_END_RE.test(text)) return null;

  return text;
}

function canonicalStrengthKey(raw: string): { key: string; sortVal: number; display: string } {
  const m = raw
    .trim()
    .toLowerCase()
    .replace(',', '.')
    .match(/^(\d+(?:\.\d+)?)\s*(мкг|mcg|µg|ug|мг|mg|г|g|мл|ml|ме|iu|ед|%)(.*)$/u);
  if (!m) {
    return {
      key: raw.trim().toLowerCase(),
      sortVal: Number.POSITIVE_INFINITY,
      display: raw.trim(),
    };
  }
  const val = Number(m[1]);
  const unit = m[2] ?? '';
  const rest = (m[3] ?? '').trim();
  if (!rest) {
    if (unit === 'мкг' || unit === 'mcg' || unit === 'µg' || unit === 'ug') {
      const mg = val / 1000;
      return {
        key: `mass:${mg.toFixed(6)}`,
        sortVal: mg,
        display: val >= 1000 ? `${+(val / 1000).toFixed(3)} мг` : `${val} мкг`,
      };
    }
    if (unit === 'мг' || unit === 'mg') {
      return { key: `mass:${val.toFixed(6)}`, sortVal: val, display: `${val} мг` };
    }
    if (unit === 'г' || unit === 'g') {
      const mg = val * 1000;
      const disp = val < 1 ? `${+(val * 1000).toFixed(3)} мг` : `${val} г`;
      return { key: `mass:${mg.toFixed(6)}`, sortVal: mg, display: disp };
    }
  }
  return { key: `${val}|${unit}|${rest}`, sortVal: val, display: raw.trim() };
}

/** Recover clipped encoder output (54–60 char cuts) from the same edition's prepared instruction. */
function fullInstructionSection(
  rec: RawInklingRecord,
  field: 'indications' | 'contraindications',
  headingRe: RegExp,
): string | undefined {
  const items = rec.data?.[field];
  if (!Array.isArray(items)) return undefined;
  const labels = items.filter((item): item is string => typeof item === 'string');
  const hasClipped = labels.some(
    (label) =>
      hasUnclosedParen(label) ||
      DANGLING_CONNECTOR_RE.test(label) ||
      (label.length >= 54 &&
        label.length <= 60 &&
        /[а-яё]$/iu.test(label) &&
        !CLIPPED_ENCODER_TAIL_RE.test(label)),
  );
  if (!hasClipped) return undefined;
  if (!/^drug\.rf\.[a-f0-9]+\.instruction$/u.test(rec.doc_id)) return undefined;
  const file = join('data/intermediate/grls-full-final', `${rec.doc_id}.md`);
  if (!existsSync(file)) return undefined;
  const section = readFileSync(file, 'utf8')
    .split(/^#{1,6}\s+/mu)
    .find((block) => headingRe.test(block));
  if (!section) return undefined;
  const body = section
    .slice(section.indexOf('\n'))
    .replace(/<!--.*?-->/gsu, '')
    .replace(/([а-яёА-ЯЁ])-\s*\n\s*([а-яёА-ЯЁ])/gu, '$1$2')
    .replace(/\s+/gu, ' ')
    .replace(/([а-яё])- (?=[а-яё])/giu, '$1-')
    .trim();
  return body || undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  let outDir = 'data/build/drug-codebook';
  let publishPublic = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i] ?? outDir;
    if (args[i] === '--publish-public') publishPublic = true;
  }

  console.log(
    '[compile-drug-codebook] Loading MKB-10, WHO ICD-11 (2026-01), ESKLP index, КР links...',
  );
  const icd = loadIcdLookups();
  console.log(
    `  ICD-10 titles: ${icd.icd10TitleByCode.size}, ICD-11 titles: ${icd.icd11TitleByCode.size}, ICD-10->11 crosswalks: ${icd.icd10To11.size}`,
  );
  const comp = loadComparisonIndex();
  console.log(
    `  ESKLP/GRLS comparison cards: ${comp.byInnKey.size}, doc mappings: ${comp.docIdToInnKey.size}`,
  );
  const krRelations = loadKrMedicationRelations();
  console.log(`  КР-linked INNs: ${krRelations.size}`);

  // Deduplicate raw drugs.jsonl by doc_id (latest repaired/verified record wins), then group by canonical INN
  const latestByDocId = new Map<string, RawInklingRecord>();
  const rawLines = readFileSync(DRUGS_JSONL, 'utf8').split('\n');
  for (const line of rawLines) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line) as RawInklingRecord;
    if (rec.doc_id) latestByDocId.set(rec.doc_id, rec);
  }
  const grouped = new Map<string, RawInklingRecord[]>();
  const sourceCount = latestByDocId.size;
  for (const rec of latestByDocId.values()) {
    const mappedKey = comp.docIdToInnKey.get(rec.doc_id);
    const dataInn = typeof rec.data?.['inn'] === 'string' ? rec.data['inn'] : '';
    const rawInn =
      rec.meta_inn?.trim() || dataInn.trim() || rec.meta_trade_name?.trim() || rec.doc_id;
    const key = mappedKey ?? normalizeInnKey(rawInn);
    if (!key) continue;
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = [];
      grouped.set(key, bucket);
    }
    bucket.push(rec);
  }
  console.log(
    `[compile-drug-codebook] Grouped ${sourceCount} records into ${grouped.size} canonical INNs`,
  );

  const builder = new CodebookBuilder(icd);
  const compiledDrugs: CompiledDrugRecord[] = [];
  let totalEffects = 0;
  let unconfirmedEffects = 0;

  const sortedKeys = [...grouped.keys()].toSorted();
  for (const innKey of sortedKeys) {
    const records = grouped.get(innKey) ?? [];
    // Prefer tier 1 and verified records first
    records.sort((a, b) => {
      const av = a.verification?.status === 'verified' ? 0 : 1;
      const bv = b.verification?.status === 'verified' ? 0 : 1;
      if (av !== bv) return av - bv;
      return (a.tier ?? 3) - (b.tier ?? 3);
    });

    const compInfo = comp.byInnKey.get(innKey);
    const primaryData = records[0]?.data ?? {};
    const innName =
      compInfo?.inn ||
      displayInn(
        records[0]?.meta_inn?.trim() ||
          (typeof primaryData['inn'] === 'string' ? primaryData['inn'] : innKey),
      );
    const slug = compInfo?.slug || innKey.replaceAll(/\s+/gu, '-');

    // Authoritative ATC from ESKLP/GRLS; only fall back to consensus LLM ATC if ESKLP lacks it
    const atcCodes: string[] = [...(compInfo?.atc ?? [])];
    if (atcCodes.length === 0) {
      const atcVotes = new Map<string, number>();
      for (const r of records) {
        const a = typeof r.data?.['atc'] === 'string' ? r.data['atc'].trim().toUpperCase() : '';
        if (/^[A-Z]\d{2}[A-Z]{2}\d{2}$/u.test(a)) {
          atcVotes.set(a, (atcVotes.get(a) ?? 0) + 1);
        }
      }
      const best = [...atcVotes.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best) atcCodes.push(best[0]);
    }

    const textbookGroups = resolveTextbookGroups(atcCodes);
    for (const gid of textbookGroups) builder.registerTextbookGroup(gid);

    const tradeNameSet = new Set<string>();
    const sourceDocIds: string[] = [];
    const safety: {
      minAgeY: number | null;
      maxAgeY: number | null;
      childMinKg: number | null;
      elderly: string | null;
      elderlyAgeY: number | null;
      pregnancy: string | null;
      pregAvoidTri: Set<number>;
      lactation: string | null;
      renalAdj: string | null;
      renalRedEgfr: number | null;
      renalContraEgfr: number | null;
      hepaticAdj: string | null;
      hepaticCpContra: string | null;
      alcohol: string | null;
      driving: string | null;
      rx: boolean | null;
    } = {
      minAgeY: null,
      maxAgeY: null,
      childMinKg: null,
      elderly: null,
      elderlyAgeY: null,
      pregnancy: null,
      pregAvoidTri: new Set<number>(),
      lactation: null,
      renalAdj: null,
      renalRedEgfr: null,
      renalContraEgfr: null,
      hepaticAdj: null,
      hepaticCpContra: null,
      alcohol: null,
      driving: null,
      rx: null,
    };

    const allIndications: CodedTermRef[] = [];
    const allContras: CodedTermRef[] = [];
    const allCautions: CodedTermRef[] = [];
    const allAdverse: CodedTermRef[] = [];
    const allRedFlags: CodedTermRef[] = [];
    const allMonitoring: CodedTermRef[] = [];
    const allAvoidWith: CodedTermRef[] = [];
    const allIncompatIv = new Set<string>();
    const antidoteSet = new Set<string>();
    const childRegimens: CompiledDrugRegimen[] = [];
    const confirmedTargetMap = new Map<string, CodedTargetEntry>();
    const conflictingTargets = new Set<string>();
    const rawEffects: string[] = [];
    let bestPk: CompiledDrugPk | null = null;
    let anyVerified = false;

    // Group forms by (normalized form + route + modified formula/salt variant)
    const formBuckets = new Map<
      string,
      {
        form: string;
        route: string;
        variantTag: string | null;
        strengths: Set<string>;
        tradeNames: Set<string>;
        food: string | null;
        rx: boolean | null;
        storageMaxC: number | null;
        shelfOpenD: number | null;
        missedDose: string | null;
        taper: boolean;
        indications: CodedTermRef[];
        regimens: CompiledDrugRegimen[];
        ivProtocols: CompiledIvProtocol[];
        stages: CompiledTherapyStage[];
        sourceDocIds: string[];
      }
    >();

    for (const rec of records) {
      if (rec.verification?.status === 'verified') anyVerified = true;
      sourceDocIds.push(rec.doc_id);
      const d = rec.data ?? {};
      const tn = (
        rec.meta_trade_name || (typeof d['trade_name'] === 'string' ? d['trade_name'] : '')
      )
        .replace(/[®™]/gu, '')
        .trim();
      if (tn) tradeNameSet.add(displayInn(tn));

      // Safety merge
      if (
        typeof d['min_age_y'] === 'number' &&
        (safety.minAgeY === null || d['min_age_y'] < safety.minAgeY)
      ) {
        safety.minAgeY = d['min_age_y'];
      }
      if (typeof d['max_age_y'] === 'number' && safety.maxAgeY === null)
        safety.maxAgeY = d['max_age_y'];
      if (
        typeof d['child_min_kg'] === 'number' &&
        (safety.childMinKg === null || d['child_min_kg'] < safety.childMinKg)
      ) {
        safety.childMinKg = d['child_min_kg'];
      }
      safety.elderly = pickStricter(safety.elderly, d['elderly'] as string | null, AVOID_RANK);
      if (typeof d['elderly_age_y'] === 'number' && safety.elderlyAgeY === null)
        safety.elderlyAgeY = d['elderly_age_y'];
      safety.pregnancy = pickStricter(
        safety.pregnancy,
        d['pregnancy'] as string | null,
        PREGNANCY_RANK,
      );
      if (Array.isArray(d['preg_avoid_tri'])) {
        for (const t of d['preg_avoid_tri']) if (typeof t === 'number') safety.pregAvoidTri.add(t);
      }
      safety.lactation = pickStricter(
        safety.lactation,
        d['lactation'] as string | null,
        LACTATION_RANK,
      );
      safety.renalAdj = pickStricter(safety.renalAdj, d['renal_adj'] as string | null, ADJ_RANK);
      if (typeof d['renal_red_egfr'] === 'number' && safety.renalRedEgfr === null)
        safety.renalRedEgfr = d['renal_red_egfr'];
      if (typeof d['renal_contra_egfr'] === 'number' && safety.renalContraEgfr === null) {
        safety.renalContraEgfr = d['renal_contra_egfr'];
      }
      safety.hepaticAdj = pickStricter(
        safety.hepaticAdj,
        d['hepatic_adj'] as string | null,
        ADJ_RANK,
      );
      if (typeof d['hepatic_cp_contra'] === 'string' && safety.hepaticCpContra === null) {
        safety.hepaticCpContra = d['hepatic_cp_contra'];
      }
      safety.alcohol = pickStricter(safety.alcohol, d['alcohol'] as string | null, AVOID_RANK);
      safety.driving = pickStricter(safety.driving, d['driving'] as string | null, AVOID_RANK);
      if (typeof d['rx'] === 'boolean' && safety.rx === null) safety.rx = d['rx'];

      // Clinical arrays
      const formInds: CodedTermRef[] = [];
      const fullIndication = fullInstructionSection(
        rec,
        'indications',
        /^Показания(?: к применению)?\s*\n/iu,
      );
      const labels = fullIndication
        ? [fullIndication]
        : Array.isArray(d['indications'])
          ? (d['indications'] as string[])
          : [];
      for (const s of labels) {
        const cleaned = fullIndication ? s : repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = fullIndication
          ? builder.verbatimCondition(cleaned)
          : builder.encodeClinicalTerm(cleaned);
        if (ref) {
          allIndications.push(ref);
          formInds.push(ref);
        }
      }
      const fullContra = fullInstructionSection(
        rec,
        'contraindications',
        /^Противопоказания(?: к применению)?\s*\n/iu,
      );
      const contraLabels = fullContra
        ? [fullContra]
        : Array.isArray(d['contraindications'])
          ? (d['contraindications'] as string[])
          : [];
      for (const s of contraLabels) {
        const cleaned = fullContra ? s : repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = fullContra
          ? builder.verbatimCondition(cleaned)
          : builder.encodeClinicalTerm(cleaned);
        if (ref) allContras.push(ref);
      }
      for (const s of Array.isArray(d['caution_in']) ? (d['caution_in'] as string[]) : []) {
        const cleaned = repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = builder.encodeClinicalTerm(cleaned);
        if (ref) allCautions.push(ref);
      }
      for (const s of Array.isArray(d['common_adverse']) ? (d['common_adverse'] as string[]) : []) {
        const cleaned = repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = builder.encodeClinicalTerm(cleaned);
        if (ref) allAdverse.push(ref);
      }
      for (const s of Array.isArray(d['red_flags']) ? (d['red_flags'] as string[]) : []) {
        const cleaned = repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = builder.encodeClinicalTerm(cleaned);
        if (ref) allRedFlags.push(ref);
      }
      for (const s of Array.isArray(d['monitoring']) ? (d['monitoring'] as string[]) : []) {
        const cleaned = repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = builder.encodeMonitoring(cleaned);
        if (ref) allMonitoring.push(ref);
      }
      for (const s of Array.isArray(d['avoid_with']) ? (d['avoid_with'] as string[]) : []) {
        const cleaned = repairClippedCodebookText(s, rec.doc_id);
        if (!cleaned) continue;
        const ref = builder.encodeClinicalTerm(cleaned);
        if (ref) allAvoidWith.push(ref);
      }
      for (const s of Array.isArray(d['incompat_iv']) ? (d['incompat_iv'] as string[]) : []) {
        if (typeof s === 'string' && s.trim()) {
          const cleaned = repairClippedCodebookText(s, rec.doc_id);
          if (cleaned) allIncompatIv.add(cleaned);
        }
      }
      for (const aid of builder.encodeAntidote(d['overdose_antidote'] as string | null)) {
        antidoteSet.add(aid);
      }

      // Targets & Effects (preserve source action disagreements instead of guessing)
      for (const t of Array.isArray(d['pd_targets'])
        ? (d['pd_targets'] as Record<string, unknown>[])
        : []) {
        if (typeof t?.['target'] !== 'string' || !t['target'].trim()) continue;
        if (/эффект(?:ы|ов)?\s*$/iu.test(t['target'])) continue;
        const rawZone = typeof t['zone'] === 'string' ? t['zone'] : null;
        const cleanedZone = rawZone
          ? (repairClippedCodebookText(rawZone, rec.doc_id) ?? null)
          : null;
        const rid = builder.encodeReceptor(t['target'], cleanedZone);
        const action = typeof t['action'] === 'string' ? t['action'].trim().toLowerCase() : 'other';
        const existing = confirmedTargetMap.get(rid);
        if (!existing) {
          confirmedTargetMap.set(rid, { r: rid, action, zone: cleanedZone, confirmed: true });
        } else {
          // Differences between extracted instructions are not evidence for one preferred action.
          if (action !== 'other' && existing.action !== 'other' && existing.action !== action) {
            conflictingTargets.add(rid);
          }
          const resolvedAction = conflictingTargets.has(rid)
            ? 'other'
            : existing.action === 'other'
              ? action
              : existing.action;
          confirmedTargetMap.set(rid, {
            ...existing,
            action: resolvedAction,
            zone: existing.zone ?? cleanedZone,
          });
        }
      }
      for (const e of Array.isArray(d['pd_effects']) ? (d['pd_effects'] as string[]) : []) {
        if (typeof e === 'string' && e.trim()) {
          const cleaned = repairClippedCodebookText(e, rec.doc_id);
          if (cleaned) rawEffects.push(cleaned);
        }
      }

      // PK (pick richest PK record)
      const rawPk = d['pk'] as Record<string, unknown> | null | undefined;
      if (rawPk && typeof rawPk === 'object') {
        const cleaned: CompiledDrugPk = {
          tHalfMinH: typeof rawPk['t_half_min_h'] === 'number' ? rawPk['t_half_min_h'] : undefined,
          tHalfMaxH: typeof rawPk['t_half_max_h'] === 'number' ? rawPk['t_half_max_h'] : undefined,
          tmaxMinH: typeof rawPk['tmax_min_h'] === 'number' ? rawPk['tmax_min_h'] : undefined,
          tmaxMaxH: typeof rawPk['tmax_max_h'] === 'number' ? rawPk['tmax_max_h'] : undefined,
          bioavailPct:
            typeof rawPk['bioavail_pct'] === 'number' ? rawPk['bioavail_pct'] : undefined,
          proteinBindPct:
            typeof rawPk['protein_bind_pct'] === 'number' ? rawPk['protein_bind_pct'] : undefined,
          renalExcrPct:
            typeof rawPk['renal_excr_pct'] === 'number' ? rawPk['renal_excr_pct'] : undefined,
          bbb: typeof rawPk['bbb'] === 'string' ? rawPk['bbb'] : undefined,
          cyp: cleanCypList(rawPk['cyp']),
          cypInh: cleanCypList(rawPk['cyp_inh']),
          cypInd: cleanCypList(rawPk['cyp_ind']),
          activeMetabolite:
            typeof rawPk['active_metabolite'] === 'boolean'
              ? rawPk['active_metabolite']
              : undefined,
        };
        const fieldCount = Object.values(cleaned).filter((v) => v !== undefined).length;
        const bestCount = bestPk ? Object.values(bestPk).filter((v) => v !== undefined).length : 0;
        if (fieldCount > bestCount) bestPk = cleaned;
      }

      // Dosage Form & Regimens bucket (splitting modified salt/delivery/liposomal variants!)
      const rawFormCandidate =
        typeof d['dosage_form'] === 'string' && d['dosage_form'].trim()
          ? d['dosage_form'].trim()
          : '';
      const rawForm =
        (rawFormCandidate && !hasUnclosedParen(rawFormCandidate) && rawFormCandidate.length <= 72
          ? rawFormCandidate
          : rec.meta_dosage_form?.trim() ||
            repairClippedCodebookText(rawFormCandidate, rec.doc_id)) || 'Форма не указана';
      let route = typeof d['route'] === 'string' && d['route'].trim() ? d['route'].trim() : 'other';
      if (rawForm === 'Форма не указана' || rawForm === 'не указана') {
        if (route === 'inhaled') route = 'other';
      }
      const variantTag = detectFormulaVariantTag(rawForm, tn, innName);
      const formKey = `${normalizeText(rawForm).slice(0, 48)}::${route}::${variantTag ?? ''}`;
      let fb = formBuckets.get(formKey);
      if (!fb) {
        fb = {
          form: rawForm.charAt(0).toUpperCase() + rawForm.slice(1),
          route,
          variantTag,
          strengths: new Set<string>(),
          tradeNames: new Set<string>(),
          food: null,
          rx: null,
          storageMaxC: null,
          shelfOpenD: null,
          missedDose: null,
          taper: false,
          indications: [],
          regimens: [],
          ivProtocols: [],
          stages: [],
          sourceDocIds: [],
        };
        formBuckets.set(formKey, fb);
      }
      fb.sourceDocIds.push(rec.doc_id);
      if (tn) fb.tradeNames.add(displayInn(tn));
      if (typeof d['food'] === 'string' && !fb.food) fb.food = d['food'];
      if (typeof d['rx'] === 'boolean' && fb.rx === null) fb.rx = d['rx'];
      if (typeof d['storage_max_c'] === 'number' && fb.storageMaxC === null) {
        fb.storageMaxC = d['storage_max_c'];
      }
      if (typeof d['shelf_open_d'] === 'number' && fb.shelfOpenD === null) {
        fb.shelfOpenD = d['shelf_open_d'];
      }
      if (typeof d['missed_dose'] === 'string' && !fb.missedDose) fb.missedDose = d['missed_dose'];
      if (d['taper'] === true) fb.taper = true;
      for (const ref of formInds) fb.indications.push(ref);

      if (Array.isArray(d['strengths'])) {
        for (const st of d['strengths'] as { v?: number; u?: string }[]) {
          if (typeof st?.v === 'number' && typeof st?.u === 'string') {
            fb.strengths.add(`${st.v} ${st.u}`);
          }
        }
      }
      if (Array.isArray(d['regimens'])) {
        for (const r of d['regimens'] as Record<string, unknown>[]) {
          const mapped: CompiledDrugRegimen = {
            ind: typeof r['ind'] === 'string' ? r['ind'] : null,
            state: typeof r['state'] === 'string' ? r['state'] : null,
            pop: typeof r['pop'] === 'string' ? r['pop'] : null,
            ageMinY: typeof r['age_min_y'] === 'number' ? r['age_min_y'] : null,
            dMin: typeof r['d_min'] === 'number' ? r['d_min'] : null,
            dMax: typeof r['d_max'] === 'number' ? r['d_max'] : null,
            u: typeof r['u'] === 'string' ? r['u'] : null,
            perKg: r['per_kg'] === true ? true : undefined,
            freqMin: typeof r['freq_min'] === 'number' ? r['freq_min'] : null,
            freqMax: typeof r['freq_max'] === 'number' ? r['freq_max'] : null,
            intervalH: typeof r['interval_h'] === 'number' ? r['interval_h'] : null,
            intervalD: typeof r['interval_d'] === 'number' ? r['interval_d'] : null,
            maxDay: typeof r['max_day'] === 'number' ? r['max_day'] : null,
            durMinD: typeof r['dur_min_d'] === 'number' ? r['dur_min_d'] : null,
            durMaxD: typeof r['dur_max_d'] === 'number' ? r['dur_max_d'] : null,
          };
          if (fb.regimens.length < 8) fb.regimens.push(mapped);
          if ((mapped.pop === 'child' || mapped.pop === 'neonate') && childRegimens.length < 8) {
            childRegimens.push(mapped);
          }
        }
      }
      if (Array.isArray(d['iv_protocols'])) {
        for (const iv of d['iv_protocols'] as Record<string, unknown>[]) {
          if (fb.ivProtocols.length >= 4) break;
          fb.ivProtocols.push({
            dilSol: typeof iv['dil_sol'] === 'string' ? iv['dil_sol'] : null,
            volMlMin: typeof iv['vol_ml_min'] === 'number' ? iv['vol_ml_min'] : null,
            volMlMax: typeof iv['vol_ml_max'] === 'number' ? iv['vol_ml_max'] : null,
            rateMin: typeof iv['rate_min'] === 'number' ? iv['rate_min'] : null,
            rateMax: typeof iv['rate_max'] === 'number' ? iv['rate_max'] : null,
            rateU: typeof iv['rate_u'] === 'string' ? iv['rate_u'] : null,
            durMinM: typeof iv['dur_min_m'] === 'number' ? iv['dur_min_m'] : null,
            durMaxM: typeof iv['dur_max_m'] === 'number' ? iv['dur_max_m'] : null,
            device: typeof iv['device'] === 'string' ? iv['device'] : null,
            rateDep: typeof iv['rate_dep'] === 'string' ? iv['rate_dep'] : null,
          });
        }
      }
      if (Array.isArray(d['stages'])) {
        for (const st of d['stages'] as Record<string, unknown>[]) {
          if (fb.stages.length >= 4) break;
          fb.stages.push({
            step: typeof st['step'] === 'number' ? st['step'] : null,
            phase: typeof st['phase'] === 'string' ? st['phase'] : null,
            route: typeof st['route'] === 'string' ? st['route'] : null,
            dose: typeof st['dose'] === 'string' ? st['dose'] : null,
            days: typeof st['days'] === 'number' ? st['days'] : null,
            repeatD: typeof st['repeat_d'] === 'number' ? st['repeat_d'] : null,
          });
        }
      }
    }

    // Preserve extracted effects; drug-level receptor targets are a separate list.
    const effectsSeen = new Set<string>();
    const encodedEffects: CodedEffectEntry[] = [];
    for (const rawEff of rawEffects) {
      const entry = builder.encodeEffect(rawEff);
      if (!entry || effectsSeen.has(entry.e)) continue;
      effectsSeen.add(entry.e);
      encodedEffects.push(entry);
      totalEffects += 1;
      if (!entry.confirmed) unconfirmedEffects += 1;
      if (encodedEffects.length >= 8) break;
    }

    // If no confirmed targets, also attach ATC-inferred targets explicitly flagged confirmed: false
    const targets: CodedTargetEntry[] = [...confirmedTargetMap.values()];
    if (targets.length === 0) {
      for (const rid of inferReceptorsFromAtc(atcCodes)) {
        targets.push({
          r: rid,
          action: 'inferred',
          zone: builder.recDict[rid]?.zone ?? null,
          confirmed: false,
        });
      }
    }

    // Build compiled forms list (drop empty "Форма не указана" buckets when real forms exist)
    const rawFormBuckets = [...formBuckets.values()];
    const hasNamedForm = rawFormBuckets.some((fb) => fb.form !== 'Форма не указана');
    const filteredFormBuckets = hasNamedForm
      ? rawFormBuckets.filter((fb) => fb.form !== 'Форма не указана' || fb.regimens.length > 0)
      : rawFormBuckets;
    const compiledForms: CompiledDrugForm[] = filteredFormBuckets.slice(0, 14).map((fb) => {
      const dedupedStrengths = new Map<string, { sortVal: number; display: string }>();
      for (const rawStrength of fb.strengths) {
        const parsed = canonicalStrengthKey(rawStrength);
        if (!dedupedStrengths.has(parsed.key)) {
          dedupedStrengths.set(parsed.key, { sortVal: parsed.sortVal, display: parsed.display });
        }
      }
      const sortedStrengths = [...dedupedStrengths.values()]
        .toSorted((a, b) => a.sortVal - b.sortVal || a.display.localeCompare(b.display, 'ru-RU'))
        .map((item) => item.display)
        .slice(0, 12);
      return {
        form: fb.form,
        route: fb.route,
        variantTag: fb.variantTag ?? undefined,
        descKey: classifyFormDescKey(fb.form, fb.route),
        strengths: sortedStrengths,
        tradeNames: fb.tradeNames.size > 0 ? [...fb.tradeNames].slice(0, 12) : undefined,
        food: fb.food ?? undefined,
        rx: fb.rx ?? undefined,
        storageMaxC: fb.storageMaxC ?? undefined,
        shelfOpenD: fb.shelfOpenD ?? undefined,
        missedDose: fb.missedDose ?? undefined,
        taper: fb.taper || undefined,
        indications: fb.indications.length > 0 ? dedupeCodedRefs(fb.indications, 8) : undefined,
        regimens: fb.regimens,
        ivProtocols: fb.ivProtocols.length > 0 ? fb.ivProtocols : undefined,
        stages: fb.stages.length > 0 ? fb.stages : undefined,
        sourceDocIds: fb.sourceDocIds.slice(0, 6),
      };
    });

    const compiledSafety: CompiledDrugSafety = {
      minAgeY: safety.minAgeY ?? undefined,
      maxAgeY: safety.maxAgeY ?? undefined,
      childMinKg: safety.childMinKg ?? undefined,
      elderly: safety.elderly ?? undefined,
      elderlyAgeY: safety.elderlyAgeY ?? undefined,
      pregnancy: safety.pregnancy ?? undefined,
      pregAvoidTri: safety.pregAvoidTri.size > 0 ? [...safety.pregAvoidTri].toSorted() : undefined,
      lactation: safety.lactation ?? undefined,
      renalAdj: safety.renalAdj ?? undefined,
      renalRedEgfr: safety.renalRedEgfr ?? undefined,
      renalContraEgfr: safety.renalContraEgfr ?? undefined,
      hepaticAdj: safety.hepaticAdj ?? undefined,
      hepaticCpContra: safety.hepaticCpContra ?? undefined,
      alcohol: safety.alcohol ?? undefined,
      driving: safety.driving ?? undefined,
      rx: safety.rx ?? undefined,
    };

    const childrenBlock: CompiledDrugChildrenBlock | null =
      safety.minAgeY !== null || safety.childMinKg !== null || childRegimens.length > 0
        ? {
            minAgeY: safety.minAgeY,
            minKg: safety.childMinKg,
            regimens: childRegimens,
          }
        : null;

    compiledDrugs.push({
      slug,
      inn: innName,
      atc: atcCodes,
      textbookGroups,
      officialGroups: [...(compInfo?.officialGroups ?? [])],
      tradeNames: [...tradeNameSet].toSorted().slice(0, 30),
      aliases: [],
      safety: compiledSafety,
      effects: encodedEffects,
      targets,
      pk: bestPk,
      indications: dedupeCodedRefs(allIndications, 12),
      contraindications: dedupeCodedRefs(allContras, 12),
      caution: dedupeCodedRefs(allCautions, 10),
      adverse: dedupeCodedRefs(allAdverse, 12),
      redFlags: dedupeCodedRefs(allRedFlags, 8),
      monitoring: dedupeCodedRefs(allMonitoring, 8),
      children: childrenBlock,
      combinations: {
        avoid: dedupeCodedRefs(allAvoidWith, 10),
        incompatIv: allIncompatIv.size > 0 ? [...allIncompatIv].slice(0, 6) : undefined,
      },
      schemas: krRelations.get(innKey) ?? [],
      antidotes: [...antidoteSet],
      forms: compiledForms,
      sourceDocIds: sourceDocIds.slice(0, 12),
      verified: anyVerified,
    });
  }

  // Prune unused formDesc and recDict entries
  const usedRecs = new Set<string>();
  const usedFormDescs = new Set<string>();
  for (const drug of compiledDrugs) {
    for (const t of drug.targets) usedRecs.add(t.r);
    for (const e of drug.effects) {
      for (const r of e.r ?? []) usedRecs.add(r);
    }
    for (const f of drug.forms) {
      if (f.descKey) usedFormDescs.add(f.descKey);
    }
  }
  const prunedRec: Record<string, CodedReceptorDictEntry> = {};
  for (const r of usedRecs) {
    if (builder.recDict[r]) prunedRec[r] = builder.recDict[r];
  }
  const prunedFormDesc: Record<string, CodedFormDescriptionEntry> = {};
  for (const fd of usedFormDescs) {
    if (FORM_DESCRIPTIONS[fd]) prunedFormDesc[fd] = FORM_DESCRIPTIONS[fd];
  }

  const pack: CompiledDrugCodebookPack = {
    schemaVersion: 1,
    builtAt: new Date().toISOString(),
    stats: {
      sourceRecords: sourceCount,
      uniqueDrugs: compiledDrugs.length,
      icd10CodesUsed: Object.keys(builder.usedIcd10).length,
      icd11CodesUsed: Object.keys(builder.usedIcd11).length,
      customConditions: Object.keys(builder.condDict).length,
      effectsCount: Object.keys(builder.effDict).length,
      receptorsCount: Object.keys(prunedRec).length,
      textbookGroupsCount: Object.keys(builder.grpDict).length,
    },
    dict: {
      icd10: builder.usedIcd10,
      icd11: builder.usedIcd11,
      icd10To11: builder.usedIcd10To11,
      cond: builder.condDict,
      eff: builder.effDict,
      rec: prunedRec,
      mon: builder.monDict,
      ant: builder.antDict,
      grp: builder.grpDict,
      formDesc: prunedFormDesc,
    },
    drugs: compiledDrugs,
  };

  mkdirSync(outDir, { recursive: true });
  const jsonStr = JSON.stringify(pack).replaceAll('\u00ad', '');
  const jsonPath = join(outDir, 'drug-codebook.json');
  const gzPath = join(outDir, 'drug-codebook.json.gz');
  writeFileSync(jsonPath, jsonStr, 'utf8');
  const gzBuf = gzipSync(Buffer.from(jsonStr, 'utf8'), { level: 9 });
  writeFileSync(gzPath, gzBuf);

  const report = {
    builtAt: pack.builtAt,
    stats: pack.stats,
    drugsWithTextbookGroup: compiledDrugs.filter((d) => d.textbookGroups.length > 0).length,
    drugsWithAtc: compiledDrugs.filter((d) => d.atc.length > 0).length,
    drugsWithKrSchemas: compiledDrugs.filter((d) => d.schemas.length > 0).length,
    drugsWithAntidotes: compiledDrugs.filter((d) => d.antidotes.length > 0).length,
    drugsWithChildren: compiledDrugs.filter((d) => d.children !== null).length,
    totalEffects,
    unconfirmedEffects,
    jsonBytes: statSync(jsonPath).size,
    gzBytes: gzBuf.byteLength,
  };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

  if (publishPublic) {
    mkdirSync('apps/app/public/content', { recursive: true });
    writeFileSync('apps/app/public/content/drug-codebook.json.gz', gzBuf);
  }

  console.log('[compile-drug-codebook] Done!');
  console.log(JSON.stringify(report, null, 2));
}

main();
