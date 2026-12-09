import { segmentTextWithAtcCodes } from '@/features/medications/atc-text-links';
import { segmentTextWithToolLinks } from '@/features/tool-links/document-tool-links';

/** Case-insensitive medical syndromes and clinical terms. */
const CLINICAL_SYNDROME_RE = new RegExp(
  [
    '(?:злокачественн\\p{L}*\\s+нейролептическ\\p{L}*\\s+синдром\\p{L}*)',
    '(?:серотонинов\\p{L}*\\s+синдром\\p{L}*)',
    '(?:антихолинергическ\\p{L}*\\s+синдром\\p{L}*)',
    '(?:синдром\\p{L}*\\s+(?:отмены|стивенса\\s*[-–]\\s*джонсона|лайелла|удлинен\\p{L}*\\s+интервала\\s+qt|слабости\\s+синусов\\p{L}*\\s+узла|рейе|рейн[оа]|гиперстимуляц\\p{L}*))',
    '(?:тахикарди\\p{L}*\\s+типа\\s+[«"]?пируэт[»"]?)',
    '(?:torsades\\s+de\\s+pointes)',
    '(?:агранулоцитоз\\p{L}*|лейкопени\\p{L}*|нейтропени\\p{L}*|тромбоцитопени\\p{L}*|панцитопени\\p{L}*)',
    '(?:гиперпролактинеми\\p{L}*|гипонатриеми\\p{L}*|гиперкалиеми\\p{L}*|гипокалиеми\\p{L}*|гипогликеми\\p{L}*|гипергликеми\\p{L}*)',
    '(?:ортостатическ\\p{L}*\\s+гипотензи\\p{L}*|артериальн\\p{L}*\\s+гипотензи\\p{L}*|артериальн\\p{L}*\\s+гипертензи\\p{L}*)',
    '(?:закрытоугольн\\p{L}*\\s+глауком\\p{L}*|экстрапирамидн\\p{L}*\\s+расстройств\\p{L}*|поздн\\p{L}*\\s+дискинези\\p{L}*)',
    '(?:атриовентрикулярн\\p{L}*\\s+блокад\\p{L}*|удлинени\\p{L}*\\s+интервала\\s+qtc?)',
    '(?:остр\\p{L}*\\s+делир\\p{L}*|остр\\p{L}*\\s+задержк\\p{L}*\\s+мочи|рабдомиолиз\\p{L}*|гепатотоксичност\\p{L}*|нефротоксичност\\p{L}*|ототоксичност\\p{L}*|кардиотоксичност\\p{L}*)',
    '(?:анафилактическ\\p{L}*\\s+шок\\p{L}*|ангионевротическ\\p{L}*\\s+от[её]к\\p{L}*|от[её]к\\p{L}*\\s+квинке)',
  ].join('|'),
  'giu',
);

/** Strict-case English & Russian medical abbreviations (never matches ordinary «Ваш»). */
const CLINICAL_ABBREV_RE = new RegExp(
  [
    '(?<![A-Za-z0-9])(?:CMV|SIMV|ACV|PSV|PCV|VCV|PEEP|CPAP|BiPAP|APRV|HFOV|FiO2|SpO2|PaO2|PaCO2|SaO2|EtCO2|ARDS|MODS|DIC|ICU|ECG|EEG|EMG|MRI|CT|PET|GFR|eGFR|CKD|AKI|COPD|CHF|ACS|STEMI|NSTEMI|DVT|PE|TIA|CVA|NYHA|QTc|QT|PR|QRS|AV|SVT|AF|VT|VF|CYP\\d[A-Z]\\d{1,2}|MAO|SSRI|SNRI|TCA|NSAID|ACE|ARB|PPI|INR|APTT|PT|CRP|PCT|BNP|NT-proBNP|ALT|AST|GGT|ALP|LDH|CPK|CK|TSH|FT4|HbA1c|CBC|WBC|RBC|PLT|ESR|BMI|BSA|MAP|CVP|ICP|CPP|GCS|RASS|SOFA|qSOFA|APACHE|SAPS|NEWS2|NIHSS|CHA2DS2-VASc|HAS-BLED|MELD|CURB-65)(?![A-Za-z0-9])',
    '(?<![А-ЯЁа-яё])(?:ЭКГ|ЭЭГ|ЭхоКГ|МРТ|КТ|УЗИ|ИВЛ|НИВЛ|ЭКМО|ОРИТ|СКФ|ХБП|ОПП|ХОБЛ|ХСН|ОКС|ОНМК|ТИА|ТЭЛА|ТГВ|АД|ЧСС|ЧДД|ЦВД|ВЧД|КФК|АЛТ|АСТ|ГГТ|ЩФ|ЛДГ|МНО|АЧТВ|ПТИ|СРБ|ПКТ|СОЭ|ОАК|ОАМ|ТТГ|СТГ|АКТГ|МАО|АПФ|АРА|НПВП|СИОЗС|СИОЗСН|ТЦА|ИПП|ЦНС|ЖКТ|ССС|ЭПС|ЗНС|ИМТ|ППТ|ШКГ|ВАШ|АВ-блокада|ОРДС|ДВС)(?![А-ЯЁа-яё])',
  ].join('|'),
  'gu',
);

export type BriefTextToken =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'calculator'; readonly value: string; readonly slug: string }
  | { readonly kind: 'assessment'; readonly value: string; readonly slug: string }
  | { readonly kind: 'atc'; readonly value: string; readonly code: string }
  | { readonly kind: 'term'; readonly value: string; readonly query: string };

function segmentByRegex(
  chunk: string,
  regex: RegExp,
): readonly (
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'term'; readonly value: string; readonly query: string }
)[] {
  regex.lastIndex = 0;
  const out: (
    | { readonly kind: 'text'; readonly value: string }
    | { readonly kind: 'term'; readonly value: string; readonly query: string }
  )[] = [];
  let cursor = 0;
  for (const match of chunk.matchAll(regex)) {
    const index = match.index ?? 0;
    const matched = match[0];
    if (!matched) continue;
    if (index > cursor) out.push({ kind: 'text', value: chunk.slice(cursor, index) });
    out.push({ kind: 'term', value: matched, query: matched });
    cursor = index + matched.length;
  }
  if (cursor < chunk.length) out.push({ kind: 'text', value: chunk.slice(cursor) });
  return out;
}

/**
 * Splits a clinical brief or scheme string into plain text + inline clickable links for
 * calculators, assessments, ATC codes, syndromes, and English/Russian medical abbreviations.
 */
export function segmentBriefText(text: string): readonly BriefTextToken[] {
  if (!text) return [];
  const toolSegments = segmentTextWithToolLinks(text);
  const tokens: BriefTextToken[] = [];

  for (const seg of toolSegments) {
    if (seg.kind === 'calculator') {
      tokens.push({ kind: 'calculator', value: seg.value, slug: seg.slug });
      continue;
    }
    if (seg.kind === 'assessment') {
      tokens.push({ kind: 'assessment', value: seg.value, slug: seg.slug });
      continue;
    }
    for (const atcSeg of segmentTextWithAtcCodes(seg.value)) {
      if (atcSeg.kind === 'atc') {
        tokens.push({ kind: 'atc', value: atcSeg.value, code: atcSeg.code });
        continue;
      }
      for (const synSeg of segmentByRegex(atcSeg.value, CLINICAL_SYNDROME_RE)) {
        if (synSeg.kind === 'term') {
          tokens.push(synSeg);
          continue;
        }
        tokens.push(...segmentByRegex(synSeg.value, CLINICAL_ABBREV_RE));
      }
    }
  }
  return tokens;
}
