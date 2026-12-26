import type {
  CompiledDrugCodebookPack,
  CompiledDrugForm,
  CompiledDrugKrSchemaRef,
  CompiledDrugRecord,
  CompiledDrugSafety,
  CompiledIvProtocol,
  DrugCodebookDictionary,
  MedicalDocument,
} from '@localmed/contracts';
import type { AtcDirectoryEntry } from '@localmed/search-lexical';

import { icd10ChapterOf } from '@/features/icd11/icd10-chapters';
import type { ConditionId, ConditionLevel } from '@/features/medication-safety/drug-conditions';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import type { DecodedTerm } from '@/features/medications/codebook/drug-codebook-load';
import { uniqueDoseStrengths } from '@/features/medications/dose-strength';
import { type DrugRelatedProduct, displayDrugName } from '@/features/medications/drug-screen';
import type { MedicationProduct } from '@/features/medications/medication-record';
import { CLINICAL_TERM_GLOSSARY } from '@/features/medications/pharmacology/clinical-terms';

export type DrugFormCategoryId =
  | 'tablets'
  | 'capsules'
  | 'solutions'
  | 'powders'
  | 'topical'
  | 'other';

export interface DrugFormGroupItem {
  readonly key: string;
  readonly label: string;
  readonly variantTag?: string | undefined;
  readonly strengths: readonly string[];
  readonly compiled?: CompiledDrugForm | undefined;
}

export interface DrugFormGroup {
  readonly id: DrugFormCategoryId;
  readonly title: string;
  readonly items: readonly DrugFormGroupItem[];
}

export interface DrugTradeNameItem {
  readonly name: string;
  readonly key: string;
  readonly highlighted: boolean;
  readonly country?: string | undefined;
  readonly countryTitle?: string | undefined;
  readonly manufacturer?: string | undefined;
  readonly variantTags: readonly string[];
  readonly forms: readonly string[];
  readonly strengths: readonly string[];
  readonly product?: MedicationProduct | undefined;
  /** True only when this trade name has an instruction document distinct from the currently open card. */
  readonly hasDistinctInstruction: boolean;
}

export type OrganSeverity = 'danger' | 'warn' | 'ok' | 'neutral';

export interface ModalOrganBadge {
  readonly id: 'liver' | 'kidney' | 'heart' | 'ear' | 'pregnancy' | 'lactation' | 'children';
  readonly label: string;
  readonly severity: OrganSeverity;
  readonly detail: string;
}

const FORM_CATEGORY_TITLES: Readonly<Record<DrugFormCategoryId, string>> = {
  tablets: 'Таблетки',
  capsules: 'Капсулы',
  solutions: 'Растворы и инъекции',
  powders: 'Порошки и гранулы',
  topical: 'Наружные и местные',
  other: 'Прочие формы',
};

const FORM_CATEGORY_ORDER: readonly DrugFormCategoryId[] = [
  'tablets',
  'capsules',
  'solutions',
  'powders',
  'topical',
  'other',
];

export function isCombinationDrugName(name: string | null | undefined): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  return /\s*\+\s*/u.test(trimmed) || /\[[^[\]]+\+[^[\]]+\]/u.test(trimmed);
}

export type ReceptorActionTone = 'agonist' | 'antagonist' | 'partial' | 'modulator' | 'neutral';

export interface FormattedReceptorAction {
  readonly label: string;
  readonly tone: ReceptorActionTone;
}

/** Localizes raw English receptor action tokens into Russian labels with semantic colour tones. */
export function formatReceptorAction(action: string | null | undefined): FormattedReceptorAction {
  const norm = (action ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/gu, '_');
  switch (norm) {
    case 'agonist':
    case 'full_agonist':
    case 'direct_agonist':
      return { label: 'Агонист', tone: 'agonist' };
    case 'activator':
    case 'stimulator':
    case 'opener':
      return { label: 'Активатор', tone: 'agonist' };
    case 'partial_agonist':
      return { label: 'Частичный агонист', tone: 'partial' };
    case 'inverse_agonist':
      return { label: 'Обратный агонист', tone: 'antagonist' };
    case 'antagonist':
    case 'competitive_antagonist':
    case 'non_competitive_antagonist':
      return { label: 'Антагонист', tone: 'antagonist' };
    case 'inhibitor':
    case 'reuptake_inhibitor':
      return { label: 'Ингибитор', tone: 'antagonist' };
    case 'blocker':
    case 'channel_blocker':
      return { label: 'Блокатор', tone: 'antagonist' };
    case 'modulator':
    case 'allosteric_modulator':
      return { label: 'Модулятор', tone: 'modulator' };
    case 'pam':
    case 'positive_allosteric_modulator':
      return { label: 'Позитивный модулятор', tone: 'agonist' };
    case 'nam':
    case 'negative_allosteric_modulator':
      return { label: 'Негативный модулятор', tone: 'antagonist' };
    case 'inducer':
      return { label: 'Индуктор', tone: 'modulator' };
    case 'substrate':
      return { label: 'Субстрат', tone: 'neutral' };
    case 'binder':
    case 'ligand':
      return { label: 'Связывание', tone: 'neutral' };
    default:
      if (!norm || norm === 'other' || norm === 'unknown') {
        return { label: 'Взаимодействие', tone: 'neutral' };
      }
      if (/antagonist/u.test(norm)) return { label: 'Антагонист', tone: 'antagonist' };
      if (/agonist/u.test(norm)) return { label: 'Агонист', tone: 'agonist' };
      if (/inhibit/u.test(norm)) return { label: 'Ингибитор', tone: 'antagonist' };
      if (/block/u.test(norm)) return { label: 'Блокатор', tone: 'antagonist' };
      if (/modulat/u.test(norm)) return { label: 'Модулятор', tone: 'modulator' };
      return { label: action?.trim() || 'Взаимодействие', tone: 'neutral' };
  }
}

export function normalizeDrugNameKey(value: string): string {
  return value
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/[®™«»"']/gu, '')
    .replace(/\s*\([^()]*\)\s*$/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function classifyDrugFormCategory(formName: string, route?: string): DrugFormCategoryId {
  const lower = formName.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  if (/(таблет|драже|пастил|леденц|пилюл)/u.test(lower)) return 'tablets';
  if (/капсул/u.test(lower)) return 'capsules';
  if (/(порош|гранул|саше|сбор|брикет)/u.test(lower)) {
    if (/(инъекц|инфуз|внутривен|внутримышеч)/u.test(lower)) return 'solutions';
    return 'powders';
  }
  if (
    /(маз[ьи]|крем|гел[ьи]|спре|аэрозол|пластыр|суппозит|свеч|пен[аы]|шампун|паст[аы]|линимент|лосьон|эмульсия для наруж|раствор для наруж|капли глазн|капли ушн|капли назал|глазн)/u.test(
      lower,
    ) ||
    route === 'topical' ||
    route === 'transdermal' ||
    route === 'ophthalmic' ||
    route === 'otic' ||
    route === 'nasal' ||
    route === 'rectal' ||
    route === 'vaginal'
  ) {
    return 'topical';
  }
  if (
    /(раствор|инъекц|инфуз|концентрат|суспенз|эмульс|сироп|капл|эликсир|лиофилизат|настойк)/u.test(
      lower,
    ) ||
    route === 'iv' ||
    route === 'im' ||
    route === 'subcutaneous' ||
    route === 'inhaled'
  ) {
    return 'solutions';
  }
  return 'other';
}

function capitalizeFirst(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toLocaleUpperCase('ru-RU') + trimmed.slice(1);
}

function formDedupeKey(label: string, variantTag?: string): string {
  const base = label
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/[^a-zа-я0-9]+/gu, ' ')
    .trim();
  return variantTag ? `${base}|${variantTag.toLocaleLowerCase('ru-RU')}` : base;
}

/**
 * Merges compiled codebook forms and fallback registry form labels into deduplicated clinical
 * paragraphs (Таблетки / Капсулы / Растворы и инъекции / Порошки и гранулы / Наружные / Прочие).
 * Compiled forms take priority so loading the full instruction never duplicates form entries.
 */
export function groupDrugForms(
  compiledForms: readonly CompiledDrugForm[] | undefined,
  fallbackFormStrings: readonly string[] | undefined,
): readonly DrugFormGroup[] {
  const buckets = new Map<DrugFormCategoryId, DrugFormGroupItem[]>();
  const seen = new Set<string>();
  const seenCategories = new Set<DrugFormCategoryId>();

  const pushItem = (category: DrugFormCategoryId, item: DrugFormGroupItem): void => {
    const list = buckets.get(category) ?? [];
    list.push(item);
    buckets.set(category, list);
  };

  for (const form of compiledForms ?? []) {
    const label = capitalizeFirst(form.form);
    if (!label) continue;
    const key = formDedupeKey(label, form.variantTag);
    if (seen.has(key)) continue;
    seen.add(key);
    const category = classifyDrugFormCategory(label, form.route);
    seenCategories.add(category);
    pushItem(category, {
      key,
      label,
      ...(form.variantTag ? { variantTag: form.variantTag } : {}),
      strengths: uniqueDoseStrengths(form.strengths),
      compiled: form,
    });
  }

  // Only add fallback strings when not already represented by compiled codebook forms
  // (or when compiledForms is absent), avoiding duplicate rows when the full document loads.
  const hasCompiled = (compiledForms?.length ?? 0) > 0;
  for (const raw of fallbackFormStrings ?? []) {
    const label = capitalizeFirst(raw);
    if (!label) continue;
    const key = formDedupeKey(label);
    if (seen.has(key)) continue;
    const category = classifyDrugFormCategory(label);
    // If compiled codebook forms already populate this exact category, skip verbose ESKLP
    // duplicates like «таблетки, покрытые плёночной оболочкой» alongside «Таблетки».
    if (hasCompiled && seenCategories.has(category)) continue;
    seen.add(key);
    pushItem(category, {
      key,
      label,
      strengths: [],
    });
  }

  const groups: DrugFormGroup[] = [];
  for (const id of FORM_CATEGORY_ORDER) {
    const items = buckets.get(id);
    if (items && items.length > 0) {
      groups.push({ id, title: FORM_CATEGORY_TITLES[id], items });
    }
  }
  return groups;
}

function matchesHighlighted(candidate: string, highlighted: string | null | undefined): boolean {
  if (!highlighted?.trim()) return false;
  const target = normalizeDrugNameKey(highlighted);
  const norm = normalizeDrugNameKey(candidate);
  if (!target || !norm) return false;
  return (
    norm === target ||
    norm.startsWith(`${target} `) ||
    norm.startsWith(`${target}-`) ||
    target.startsWith(`${norm} `) ||
    target.startsWith(`${norm}-`)
  );
}

/**
 * Builds the unified trade-name list for a substance card:
 * - Filters out trade names identical to the canonical INN (so «Ибупрофен» doesn't list «Ибупрофен» as a brand).
 * - Merges codebook tradeNames with ESKLP related products, carrying manufacturer/country, variant tags,
 *   dosage forms, strengths, and whether a distinct instruction document exists.
 * - Promotes the searched/highlighted trade name to index 0.
 */
export function buildTradeNameItems(options: {
  readonly inn: string;
  readonly compiledDrug?: CompiledDrugRecord | null | undefined;
  readonly relatedProducts?: readonly DrugRelatedProduct[] | undefined;
  readonly highlightedTradeName?: string | null | undefined;
  readonly currentDocumentId?: string | null | undefined;
}): readonly DrugTradeNameItem[] {
  const innKey = normalizeDrugNameKey(options.inn);
  const byKey = new Map<string, DrugTradeNameItem>();

  // Index form metadata (variantTag, dosage form, strengths) per trade name from compiled codebook.
  const formsByTn = new Map<
    string,
    { variants: Set<string>; forms: Set<string>; strengths: Set<string> }
  >();
  for (const form of options.compiledDrug?.forms ?? []) {
    for (const tn of form.tradeNames ?? []) {
      const k = normalizeDrugNameKey(tn);
      if (!k) continue;
      let bucket = formsByTn.get(k);
      if (!bucket) {
        bucket = { variants: new Set(), forms: new Set(), strengths: new Set() };
        formsByTn.set(k, bucket);
      }
      if (form.variantTag) bucket.variants.add(form.variantTag);
      if (form.form) bucket.forms.add(capitalizeFirst(form.form));
      for (const s of uniqueDoseStrengths(form.strengths).slice(0, 6)) bucket.strengths.add(s);
    }
  }

  // First ingest ESKLP related products (they carry manufacturer, country, presentations, instructionDocumentId).
  for (const rel of options.relatedProducts ?? []) {
    const key = normalizeDrugNameKey(rel.name);
    if (!key || (innKey && key === innKey)) continue;
    const cbMeta = formsByTn.get(key);
    const productForms = new Set<string>(cbMeta?.forms ?? []);
    const productStrengths = new Set<string>(cbMeta?.strengths ?? []);
    for (const pres of rel.product.presentations) {
      if (pres.dosageForm) productForms.add(capitalizeFirst(pres.dosageForm));
      if (pres.strength) productStrengths.add(pres.strength);
    }
    const instId = rel.product.instructionDocumentId;
    const isCombination =
      isCombinationDrugName(options.inn) || isCombinationDrugName(rel.product.inn);
    const hasDistinctInstruction = Boolean(
      isCombination &&
        instId &&
        (!options.currentDocumentId || instId !== options.currentDocumentId),
    );
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        name: rel.name,
        key,
        highlighted: matchesHighlighted(rel.name, options.highlightedTradeName),
        ...(rel.country ? { country: rel.country } : {}),
        ...(rel.countryTitle ? { countryTitle: rel.countryTitle } : {}),
        ...(rel.product.manufacturer || rel.product.holder
          ? { manufacturer: rel.product.holder ?? rel.product.manufacturer ?? undefined }
          : {}),
        variantTags: [...(cbMeta?.variants ?? [])],
        forms: [...productForms],
        strengths: uniqueDoseStrengths([...productStrengths]),
        product: rel.product,
        hasDistinctInstruction,
      });
    } else if (hasDistinctInstruction && !existing.hasDistinctInstruction) {
      byKey.set(key, { ...existing, product: rel.product, hasDistinctInstruction: true });
    }
  }

  // Then add codebook trade names not already present from ESKLP (works completely offline from core!).
  for (const tn of options.compiledDrug?.tradeNames ?? []) {
    const key = normalizeDrugNameKey(tn);
    if (!key || (innKey && key === innKey) || byKey.has(key)) continue;
    const cbMeta = formsByTn.get(key);
    byKey.set(key, {
      name: tn,
      key,
      highlighted: matchesHighlighted(tn, options.highlightedTradeName),
      variantTags: [...(cbMeta?.variants ?? [])],
      forms: [...(cbMeta?.forms ?? [])],
      strengths: uniqueDoseStrengths([...(cbMeta?.strengths ?? [])]),
      hasDistinctInstruction: false,
    });
  }

  const items = [...byKey.values()];
  items.sort((a, b) => {
    if (a.highlighted !== b.highlighted) return a.highlighted ? -1 : 1;
    if (a.variantTags.length !== b.variantTags.length) {
      return b.variantTags.length - a.variantTags.length;
    }
    return a.name.localeCompare(b.name, 'ru-RU');
  });
  return items;
}

function parseCodebookSafetyToken(value: string | null | undefined): ConditionLevel {
  if (!value) return 'unknown';
  const lower = value.toLocaleLowerCase('ru-RU').trim();
  if (
    /^(contra|contraindicated|avoid|prohibited|forbid|no|false|противопоказ|запрещ|нельзя)/u.test(
      lower,
    ) ||
    lower.includes('противопоказ')
  ) {
    return 'contraindicated';
  }
  if (
    /^(caution|warn|adjust|reduce|monitor|risk|trimester|осторож|коррекц|сниз|контрол|огранич)/u.test(
      lower,
    ) ||
    lower.includes('осторож') ||
    lower.includes('коррекц')
  ) {
    return 'caution';
  }
  if (/^(allow|allowed|safe|ok|yes|none|no_adjust|допуст|разреш|возможн|без корр)/u.test(lower)) {
    return 'allowed';
  }
  return 'unknown';
}

export function safetyLevelFromCodebook(
  safety: CompiledDrugSafety | null | undefined,
  id: ConditionId,
): ConditionLevel {
  if (!safety) return 'unknown';
  switch (id) {
    case 'pregnancy':
      if (safety.pregAvoidTri && safety.pregAvoidTri.length >= 3) return 'contraindicated';
      if (safety.pregAvoidTri && safety.pregAvoidTri.length > 0) return 'caution';
      return parseCodebookSafetyToken(safety.pregnancy);
    case 'lactation':
      return parseCodebookSafetyToken(safety.lactation);
    case 'children':
      if (safety.minAgeY != null) {
        if (safety.minAgeY >= 18) return 'contraindicated';
        if (safety.minAgeY > 0) return 'caution';
        return 'allowed';
      }
      return 'unknown';
    case 'elderly':
      return parseCodebookSafetyToken(safety.elderly);
    case 'liver':
      if (safety.hepaticCpContra) return 'contraindicated';
      return parseCodebookSafetyToken(safety.hepaticAdj);
    case 'kidney':
      if (safety.renalContraEgfr != null) return 'contraindicated';
      if (safety.renalRedEgfr != null) return 'caution';
      return parseCodebookSafetyToken(safety.renalAdj);
    case 'driving':
      return parseCodebookSafetyToken(safety.driving);
  }
}

export function mergeConditionLevels(
  instructionLevel: ConditionLevel | undefined,
  codebookLevel: ConditionLevel,
): ConditionLevel {
  if (instructionLevel && instructionLevel !== 'unknown') return instructionLevel;
  return codebookLevel;
}

export function formatCodebookSafetyDetail(
  safety: CompiledDrugSafety | null | undefined,
  id: ConditionId,
): string | null {
  if (!safety) return null;
  switch (id) {
    case 'pregnancy': {
      const parts: string[] = [];
      if (safety.pregnancy) parts.push(humanizeSafetyToken(safety.pregnancy));
      if (safety.pregAvoidTri && safety.pregAvoidTri.length > 0) {
        parts.push(`избегать в ${safety.pregAvoidTri.join(', ')} трим.`);
      }
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    case 'lactation':
      return safety.lactation ? humanizeSafetyToken(safety.lactation) : null;
    case 'children': {
      const parts: string[] = [];
      if (safety.minAgeY != null) {
        parts.push(
          safety.minAgeY >= 18
            ? 'Противопоказано до 18 лет'
            : safety.minAgeY === 0
              ? 'Разрешено с рождения (0+)'
              : `Разрешено с ${safety.minAgeY} лет`,
        );
      }
      if (safety.childMinKg != null) parts.push(`от ${safety.childMinKg} кг`);
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    case 'elderly':
      return safety.elderly ? humanizeSafetyToken(safety.elderly) : null;
    case 'liver': {
      const parts: string[] = [];
      if (safety.hepaticAdj) parts.push(humanizeSafetyToken(safety.hepaticAdj));
      if (safety.hepaticCpContra)
        parts.push(`противопоказано при Child-Pugh ${safety.hepaticCpContra}`);
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    case 'kidney': {
      const parts: string[] = [];
      if (safety.renalAdj) parts.push(humanizeSafetyToken(safety.renalAdj));
      if (safety.renalRedEgfr != null) parts.push(`коррекция при СКФ < ${safety.renalRedEgfr}`);
      if (safety.renalContraEgfr != null) {
        parts.push(`противопоказано при СКФ < ${safety.renalContraEgfr}`);
      }
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    case 'driving':
      return safety.driving ? humanizeSafetyToken(safety.driving) : null;
  }
}

function humanizeSafetyToken(raw: string): string {
  const lower = raw.toLocaleLowerCase('ru-RU').trim();
  const map: Readonly<Record<string, string>> = {
    contraindicated: 'Противопоказано',
    avoid: 'Избегать применения',
    caution: 'С осторожностью',
    adjust: 'Требуется коррекция дозы',
    reduce: 'Снизить дозу',
    monitor: 'Под контролем врача',
    allowed: 'Допустимо по показаниям',
    safe: 'Допустимо',
    none: 'Коррекция не требуется',
    no_adjust: 'Коррекция не требуется',
  };
  return map[lower] ?? raw;
}

export function conditionLevelToSeverity(level: ConditionLevel): OrganSeverity {
  if (level === 'contraindicated') return 'danger';
  if (level === 'caution') return 'warn';
  if (level === 'allowed') return 'ok';
  return 'neutral';
}

const CARDIAC_TERM_RE =
  /(аритм|тахикард|брадикард|qt|кардио|миокард|инфаркт|сердеч|ав-блок|удлинен)/iu;
const OTO_TERM_RE = /(ототокс|тугоух|глухот|шум в уш|вестибул|слух|кохлеар)/iu;

export function filterCardiacTerms(terms: readonly DecodedTerm[]): readonly DecodedTerm[] {
  return terms.filter((t) => CARDIAC_TERM_RE.test(t.label));
}

export function filterOtotoxicTerms(terms: readonly DecodedTerm[]): readonly DecodedTerm[] {
  return terms.filter((t) => OTO_TERM_RE.test(t.label));
}

/* ------------------------------------------------------------------------------------------ */
/* IV protocol formatting, codebook deduplication & full instruction indication extraction    */
/* ------------------------------------------------------------------------------------------ */

const IV_DILUENT_LABELS: Readonly<Record<string, string>> = {
  nacl_09: '0,9% NaCl',
  nacl_045: '0,45% NaCl',
  glucose_5: '5% декстроза',
  glucose_10: '10% декстроза',
  dextrose_5: '5% декстроза',
  water: 'вода для инъекций',
  ringer: 'р-р Рингера',
  hartmann: 'р-р Хартмана',
};

const IV_RATE_UNIT_LABELS: Readonly<Record<string, string>> = {
  gtt_min: 'кап/мин',
  drops_min: 'кап/мин',
  ml_h: 'мл/ч',
  ml_min: 'мл/мин',
  mg_min: 'мг/мин',
  mg_h: 'мг/ч',
  mcg_kg_min: 'мкг/кг/мин',
};

const IV_DEVICE_LABELS: Readonly<Record<string, string>> = {
  drip: 'капельно',
  bolus: 'струйно',
  pump: 'инфузоматом',
  syringe_pump: 'шприцевым насосом',
};

/** Formats a compiled IV infusion protocol into a readable Russian line, or null when empty. */
export function formatIvProtocolLine(iv: CompiledIvProtocol): string | null {
  const parts: string[] = [];
  if (iv.dilSol) {
    const label = IV_DILUENT_LABELS[iv.dilSol] ?? iv.dilSol;
    parts.push(`Растворитель: ${label}`);
  }
  if (iv.volMlMin != null) {
    const range =
      iv.volMlMax != null && iv.volMlMax !== iv.volMlMin
        ? `${iv.volMlMin}–${iv.volMlMax}`
        : `${iv.volMlMin}`;
    parts.push(`объём ${range} мл`);
  }
  if (iv.device) {
    const dev = IV_DEVICE_LABELS[iv.device] ?? iv.device;
    parts.push(dev);
  }
  if (iv.rateMin != null) {
    const range =
      iv.rateMax != null && iv.rateMax !== iv.rateMin
        ? `${iv.rateMin}–${iv.rateMax}`
        : `${iv.rateMin}`;
    const unit = iv.rateU ? (IV_RATE_UNIT_LABELS[iv.rateU] ?? iv.rateU) : '';
    parts.push(`скорость ${range}${unit ? ` ${unit}` : ''}`);
  }
  if (iv.durMinM != null) {
    const range =
      iv.durMaxM != null && iv.durMaxM !== iv.durMinM
        ? `${iv.durMinM}–${iv.durMaxM}`
        : `${iv.durMinM}`;
    parts.push(`время ${range} мин`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function normalizeTermComparison(text: string): string {
  return text
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/[^a-zа-я0-9]+/gu, ' ')
    .trim();
}

/**
 * Cleans obvious extractor truncation artefacts (dangling unclosed parenthesis or trailing stray
 * digit like `(в составе комплексной 1`) and collapses prefix duplicates emitted from multiple
 * instructions (e.g. `...геморрагического ин` vs `...геморрагического инс`), keeping the fullest
 * wording.
 */
export function cleanCodebookLabel(raw: string): string {
  let text = raw.replace(/\s+/gu, ' ').trim();
  if (!text) return '';
  // Remove a stray trailing lone digit after a Russian word (OCR/token cut like «комплексной 1»).
  text = text.replace(/([а-яё]{3,})\s+\d$/iu, '$1');
  // Remove a dangling unmatched opening paren at the end if nothing meaningful follows.
  const openCount = (text.match(/\(/gu) ?? []).length;
  const closeCount = (text.match(/\)/gu) ?? []).length;
  if (openCount > closeCount) {
    const lastOpen = text.lastIndexOf('(');
    const tail = text.slice(lastOpen + 1).trim();
    if (tail.length < 4) {
      text = text.slice(0, lastOpen).trim();
    } else {
      text = `${text}…)`;
    }
  }
  // Remove unmatched stray closing paren at the very end when there is no opening paren.
  if (closeCount > openCount && text.endsWith(')')) {
    text = text.slice(0, -1).trim();
  }
  return text.charAt(0).toLocaleUpperCase('ru-RU') + text.slice(1);
}

/**
 * Thresholds for folding a single long clinical paragraph (AGENTS.md: fold only when hiding ≥ 3
 * lines — never chop off a few trailing words with «…»).
 */
export const CLINICAL_ITEM_FOLD_MIN_LENGTH = 360;
const CLINICAL_ITEM_PREVIEW_TARGET = 260;
const CLINICAL_ITEM_MIN_HIDDEN_CHARS = 100;
const TRAILING_DANGLING_WORD_RE =
  /(?:[\s,;:]+(?:в|во|на|при|для|и|или|а|с|со|по|к|ко|о|об|от|из|у|до|за|под|над|без|не|но))+$/iu;

/**
 * Builds a clean, semantically intact preview for very long clinical items (ending at a sentence,
 * semicolon, or full word boundary with no dangling preposition), or leaves shorter items whole.
 */
export function previewClinicalItemText(text: string): {
  readonly folded: boolean;
  readonly preview: string;
} {
  const trimmed = text.trim();
  if (trimmed.length <= CLINICAL_ITEM_FOLD_MIN_LENGTH) {
    return { folded: false, preview: trimmed };
  }
  const minCut = Math.floor(CLINICAL_ITEM_PREVIEW_TARGET * 0.6);
  const searchWindow = trimmed.slice(0, CLINICAL_ITEM_PREVIEW_TARGET + 50);
  let cut = -1;
  for (const sep of ['. ', '; ']) {
    const idx = searchWindow.lastIndexOf(sep);
    if (idx >= minCut) cut = Math.max(cut, idx + 1);
  }
  if (cut < minCut) {
    const spaceIdx = trimmed.slice(0, CLINICAL_ITEM_PREVIEW_TARGET).lastIndexOf(' ');
    cut = spaceIdx >= minCut ? spaceIdx : CLINICAL_ITEM_PREVIEW_TARGET;
  }
  let head = trimmed.slice(0, cut).replace(/[,;:\s]+$/u, '');
  if (!head.endsWith('.')) {
    head = head.replace(TRAILING_DANGLING_WORD_RE, '').replace(/[,;:\s]+$/u, '');
  }
  if (head.length < minCut || trimmed.length - head.length < CLINICAL_ITEM_MIN_HIDDEN_CHARS) {
    return { folded: false, preview: trimmed };
  }
  return {
    folded: true,
    preview: head.endsWith('.') ? `${head} …` : `${head}…`,
  };
}

/** Old packs can contain cut clauses even when there is no longer duplicate to compare against. */
export function usableBriefText(text: string): boolean {
  return (
    !/(?:^|\s)(?:назы|в перв(?:ые)?|с другими|одновременное (?:назначение|нана)|на скорость психомоторной|при абдоминаь)$/iu.test(
      text.trim(),
    ) &&
    !/\([^()]*$/u.test(text) &&
    !/…|\.\.\./u.test(text)
  );
}

/** Deduplicates decoded codebook terms, preferring longer complete labels over truncated prefixes. */
export function cleanAndDedupeCodebookTerms(terms: readonly DecodedTerm[]): readonly DecodedTerm[] {
  const cleaned = terms
    .filter((term) => usableBriefText(term.label))
    .map((term) => ({
      ...term,
      label: cleanCodebookLabel(term.label),
      norm: normalizeTermComparison(term.label).replace(
        'одновременное назначение препарата с ',
        'одновременное назначение с ',
      ),
    }))
    .filter((item) => item.label.length > 0 && item.norm.length > 0);

  // Sort longest first so a fuller phrase subsumes shorter prefix-truncated variants.
  const ordered = cleaned.toSorted((a, b) => b.norm.length - a.norm.length);
  const kept: Array<(typeof cleaned)[number]> = [];
  for (const candidate of ordered) {
    const duplicate = kept.some(
      (existing) =>
        existing.norm === candidate.norm ||
        (candidate.norm.length >= 16 && existing.norm.startsWith(candidate.norm)),
    );
    if (duplicate) continue;
    kept.push(candidate);
  }
  // Restore original relative order of the surviving items.
  const survivingSet = new Set(kept);
  return cleaned.filter((item) => survivingSet.has(item)).map(({ norm: _norm, ...term }) => term);
}

export interface ClinicalSectionItem {
  readonly text: string;
  readonly anchor: string | null;
  readonly icd10?: string | undefined;
  readonly icd11?: readonly string[] | undefined;
  readonly fromInstruction: boolean;
}

const INDICATION_SECTION_RE = /(?:^|\b)показан/iu;
const CONTRA_SECTION_RE = /противопоказан/iu;

/** Finds the anchor of the official instruction's Indications or Contraindications section. */
export function findDocumentSectionAnchor(
  document: MedicalDocument | undefined,
  kind: 'indications' | 'contraindications',
): string | null {
  if (!document) return null;
  for (const section of document.sections) {
    const title = section.title.trim();
    if (kind === 'contraindications') {
      if (CONTRA_SECTION_RE.test(title)) return section.anchor;
    } else if (INDICATION_SECTION_RE.test(title) && !CONTRA_SECTION_RE.test(title)) {
      return section.anchor;
    }
  }
  return null;
}

const LEAD_IN_RE =
  /^(?:показания к применению|противопоказания(?:\s+к\s+применению)?|препарат\s+применя(?:ют|ется)\s+при|применение\s+препарата\s+противопоказано(?:\s+при)?|применяют\s+при)[:\s—–-]*$/iu;

function splitInstructionItems(rawText: string): readonly string[] {
  const normalized = rawText
    .replace(/\r\n?/gu, '\n')
    .replace(/(?<=[а-яё,])\n+(?=[а-яё])/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .trim();
  if (!normalized) return [];

  // Split by explicit bullets/newlines/semicolons first while preserving full sentences.
  const rawParts = normalized
    .split(/\n+|\s*[•●▪◦]\s*|;\s*/u)
    .flatMap((line) => line.split(/(?:^|\s)[–—-]\s+(?=[А-ЯЁа-яё])/u))
    .map((part) => part.replace(/^\s*(?:\d+[.)]\s*|[-–—•●▪◦]\s*)/u, '').trim())
    .map((part) => part.replace(/[;,\s]+$/u, '').trim())
    .filter((part) => part.length >= 4 && !LEAD_IN_RE.test(part));

  // If the section is a single sentence/paragraph without bullet markers, keep it whole.
  if (rawParts.length === 0) {
    const cleaned = normalized.replace(/[;\s]+$/u, '').trim();
    return cleaned.length >= 4 && !LEAD_IN_RE.test(cleaned) ? [cleaned] : [];
  }

  return rawParts.map((part) => part.charAt(0).toLocaleUpperCase('ru-RU') + part.slice(1));
}

/**
 * Extracts complete, non-truncated indication or contraindication items directly from the loaded
 * official instruction document, preserving each section's exact anchor for one-tap navigation.
 */
export function extractInstructionListItems(
  document: MedicalDocument | undefined,
  kind: 'indications' | 'contraindications',
): readonly ClinicalSectionItem[] {
  if (!document) return [];
  const items: ClinicalSectionItem[] = [];
  const seen = new Set<string>();

  for (const section of document.sections) {
    const title = section.title.trim();
    const matches =
      kind === 'contraindications'
        ? CONTRA_SECTION_RE.test(title)
        : INDICATION_SECTION_RE.test(title) && !CONTRA_SECTION_RE.test(title);
    if (!matches) continue;

    for (const chunk of section.chunks) {
      const text = chunk.originalText.trim();
      if (!text) continue;
      for (const piece of splitInstructionItems(text)) {
        const key = normalizeTermComparison(piece);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        items.push({
          text: piece,
          anchor: chunk.anchor || section.anchor,
          fromInstruction: true,
        });
      }
    }
  }
  return items;
}

export interface MatchedKrRef {
  readonly id: string;
  readonly title: string;
  readonly sectionId?: string | undefined;
  readonly link?: ClinicalMedicationLink | undefined;
}

const KR_STOP_WORDS = new Set([
  'острый',
  'период',
  'фаза',
  'терапия',
  'лечение',
  'составе',
  'комплексной',
  'сочетании',
  'другими',
  'препаратами',
  'нарушения',
  'расстройства',
  'заболевания',
  'синдром',
  'болезнь',
  'болезни',
  'при',
  'для',
  'или',
  'после',
  'взрослых',
  'детей',
  'у',
]);

function significantStems(text: string): readonly string[] {
  return normalizeTermComparison(text)
    .split(' ')
    .filter((w) => w.length >= 4 && !KR_STOP_WORDS.has(w))
    .map((w) => w.slice(0, Math.min(w.length, 6)));
}

const REGIMEN_ENGLISH_EXACT: Readonly<Record<string, string>> = {
  'initial titration': 'Стартовое титрование',
  'start titration': 'Стартовое титрование',
  titration: 'Титрование дозы',
  'initial dose': 'Стартовая доза',
  'starting dose': 'Стартовая доза',
  initial: 'Стартовая доза',
  start: 'Стартовая доза',
  maintenance: 'Поддерживающая доза',
  'maintenance dose': 'Поддерживающая доза',
  'maintenance therapy': 'Поддерживающая терапия',
  'maintenance remission': 'Поддерживающая ремиссия',
  'induction remission': 'Индукция ремиссии',
  adults: 'Взрослые',
  adult: 'Взрослые',
  'adults (incl. elderly)': 'Взрослые (вкл. пожилых)',
  children: 'Дети',
  child: 'Дети',
  'children/adolescents': 'Дети и подростки',
  elderly: 'Пожилые',
  recommended: 'Рекомендуемая доза',
  'recommended dose': 'Рекомендуемая доза',
  'recommended daily dose': 'Рекомендуемая суточная доза',
  standard: 'Стандартный режим',
  general: 'Общий режим',
  'all indications': 'По всем показаниям',
  acute: 'Острая фаза',
  'acute pain': 'Острая боль',
  'acute nausea vomiting': 'Острая тошнота и рвота',
  'acute congestive heart failure': 'Острая сердечная недостаточность',
  prophylaxis: 'Профилактика',
  treatment: 'Лечение',
  topical: 'Наружно',
  oral: 'Внутрь',
  iv: 'Внутривенно',
  im: 'Внутримышечно',
  parenteral: 'Парентерально',
  systemic: 'Системно',
  max: 'Максимальная доза',
  'renal impairment': 'Почечная недостаточность',
  'renal insufficiency': 'Почечная недостаточность',
  hemodialysis: 'Гемодиализ',
  'good tolerance': 'При хорошей переносимости',
  'adults underweight or poor tolerance': 'Взрослые (малый вес / сниженная переносимость)',
  'adults with significant sedative effect': 'Взрослые при выраженной седации',
  sleep: 'Нарушения сна',
  bph: 'ДГПЖ (доброкачественная гиперплазия простаты)',
  'pain/muscle spasm': 'Боль и мышечный спазм',
  'myasthenia gravis': 'Миастения гравис',
  'menopause symptoms': 'Симптомы менопаузы',
  'type 2 diabetes mellitus (adults)': 'Сахарный диабет 2 типа (взрослые)',
  gargle: 'Полоскание',
  'covid-19': 'COVID-19',
};

/**
 * Translates English extractor keys in `regimen.ind` (e.g. `initial titration`, `maintenance`,
 * `children 6-12 years`, `adults_and_children_over_15`) into clean Russian labels and cleans
 * stray truncation artefacts on Russian descriptions.
 */
export function localizeRegimenIndication(raw: string | null | undefined): string {
  if (!raw?.trim()) return '';
  const collapsed = raw.replace(/_/gu, ' ').replace(/\s+/gu, ' ').trim();
  const lower = collapsed.toLowerCase();

  const exact = REGIMEN_ENGLISH_EXACT[lower];
  if (exact) return exact;

  // Dynamic age-range English patterns produced by extractor
  const adultsAndChildrenOver = lower.match(/^adults and children over (\d+)$/u);
  if (adultsAndChildrenOver) {
    return `Взрослые и дети старше ${adultsAndChildrenOver[1]} лет`;
  }
  const adultsAndChildrenRange = lower.match(
    /^(?:adults and children|children)\s+(\d+)\s*[-–]\s*(\d+)\s*(?:years?|y)?(?:\s+and adults)?$/u,
  );
  if (adultsAndChildrenRange) {
    const prefix = lower.includes('adults') ? 'Взрослые и дети' : 'Дети';
    return `${prefix} ${adultsAndChildrenRange[1]}–${adultsAndChildrenRange[2]} лет`;
  }
  const childrenMonths = lower.match(/^children\s+(\d+)\s*[-–]\s*(\d+)\s*months?$/u);
  if (childrenMonths) {
    return `Дети ${childrenMonths[1]}–${childrenMonths[2]} мес.`;
  }
  const childrenUnder = lower.match(/^children under (\d+)$/u);
  if (childrenUnder) {
    return `Дети до ${childrenUnder[1]} лет`;
  }
  const adolescentsRange = lower.match(/^adolescents\s+(\d+)\s*[-–]\s*(\d+)\s*(?:years?|y)?$/u);
  if (adolescentsRange) {
    return `Подростки ${adolescentsRange[1]}–${adolescentsRange[2]} лет`;
  }
  const childrenShortRange = lower.match(/^children\s+(\d+)\s+(\d+)$/u);
  if (childrenShortRange) {
    return `Дети ${childrenShortRange[1]}–${childrenShortRange[2]} лет`;
  }

  return cleanCodebookLabel(collapsed);
}

/** Matches clinical guidelines (КР) relevant to a specific indication item by clinical stems. */
export function matchKrLinksForIndication(
  indicationText: string,
  clinicalLinks: readonly ClinicalMedicationLink[] | undefined,
  compiledSchemas: readonly CompiledDrugKrSchemaRef[] | undefined,
): readonly MatchedKrRef[] {
  const stems = new Set(significantStems(indicationText));
  if (stems.size === 0) return [];
  const results: MatchedKrRef[] = [];
  const seen = new Set<string>();

  for (const link of clinicalLinks ?? []) {
    if (seen.has(link.pointerDocumentId)) continue;
    const krStems = significantStems(link.recommendationTitle);
    if (krStems.some((s) => stems.has(s))) {
      seen.add(link.pointerDocumentId);
      results.push({
        id: link.pointerDocumentId,
        title: link.recommendationTitle,
        sectionId: link.sourceAnchor || undefined,
        link,
      });
    }
  }

  for (const schema of compiledSchemas ?? []) {
    if (seen.has(schema.krId)) continue;
    const krStems = significantStems(schema.krTitle);
    if (krStems.some((s) => stems.has(s))) {
      seen.add(schema.krId);
      results.push({
        id: schema.krId,
        title: schema.krTitle,
        sectionId: schema.sectionId,
      });
    }
  }
  return results.slice(0, 2);
}

/** Finds the parent section anchor for a given chunk or section anchor in a MedicalDocument. */
export function findParentSectionAnchor(
  document: MedicalDocument | undefined,
  anchor: string | null | undefined,
): string | null {
  if (!document || !anchor) return null;
  for (const section of document.sections) {
    if (section.anchor === anchor) return section.anchor;
    if (section.chunks.some((chunk) => chunk.anchor === anchor)) {
      return section.anchor;
    }
  }
  return null;
}

const CONDITION_TERM_PATTERNS: Readonly<Partial<Record<ConditionId, RegExp>>> = {
  pregnancy: /(беремен|триместр|плод|тератоген|эмбриотокс)/iu,
  lactation: /(лактац|грудн\p{L}*\s+(?:вскармл|молок|кормл)|кормл\p{L}*\s+груд|кормящ)/iu,
  liver: /(печен|гепатит|цирроз|чайлд|child-pugh|трансаминаз)/iu,
  kidney: /(почеч|почк|скф|клиренс\s+креатинин|гемодиализ|диализ|нефро)/iu,
  elderly: /(пожил|старческ|65\s*лет|75\s*лет)/iu,
  driving: /(транспорт|автомобил|механизм|вожден|концентрац\p{L}*\s+вниман)/iu,
};

/** Filters decoded codebook terms relevant to a given safety condition (e.g. pregnancy/lactation). */
export function filterConditionTerms(
  terms: readonly DecodedTerm[],
  id: ConditionId,
): readonly DecodedTerm[] {
  const pattern = CONDITION_TERM_PATTERNS[id];
  if (!pattern) return [];
  return terms.filter((term) => pattern.test(term.label));
}

export interface ConditionTrimesterBadge {
  readonly trimester: 1 | 2 | 3;
  readonly label: string;
  readonly avoid: boolean;
}

export interface ConditionContextSummary {
  readonly explanation: string | null;
  readonly trimesters: readonly ConditionTrimesterBadge[];
  readonly packHint: string;
}

const TRIMESTER_ROMAN: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'I трим.',
  2: 'II трим.',
  3: 'III трим.',
};

/**
 * Produces concrete structured clinical context for safety condition modals (especially Pregnancy
 * and Lactation) so clinicians never see only a bare «Противопоказано» / «С осторожностью» tag
 * without explanation or guidance on where the full official text lives.
 */
export function describeConditionContext(
  id: ConditionId,
  level: ConditionLevel,
  safety: CompiledDrugSafety | null | undefined,
): ConditionContextSummary {
  if (id === 'pregnancy') {
    const avoidSet = new Set(safety?.pregAvoidTri ?? []);
    const trimesters: ConditionTrimesterBadge[] =
      avoidSet.size > 0
        ? ([1, 2, 3] as const).map((tri) => ({
            trimester: tri,
            label: TRIMESTER_ROMAN[tri],
            avoid: avoidSet.has(tri),
          }))
        : [];

    const avoidList = ([1, 2, 3] as const)
      .filter((tri) => avoidSet.has(tri))
      .map((tri) => TRIMESTER_ROMAN[tri].replace(' трим.', ''));

    let explanation: string | null = null;
    if (avoidList.length > 0 && avoidList.length < 3) {
      explanation = `Не рекомендуется применять в ${avoidList.join(', ')} триместре беременности; в остальные сроки — только при превышении пользы для матери над риском для плода.`;
    } else if (level === 'contraindicated') {
      explanation =
        'Применение при беременности противопоказано: в справочнике отмечен риск для плода либо отсутствие подтверждённой безопасности применения.';
    } else if (level === 'caution') {
      explanation =
        'Применение возможно только если ожидаемая польза для матери превышает потенциальный риск для плода (безопасность ограничена или недостаточно изучена).';
    } else if (level === 'allowed') {
      explanation = 'Допустимо при беременности по показаниям в терапевтических дозах.';
    }

    return {
      explanation,
      trimesters,
      packHint:
        'Точные формулировки по триместрам, рискам для плода и условиям назначения доступны в полном наборе инструкций.',
    };
  }

  if (id === 'lactation') {
    let explanation: string | null = null;
    if (level === 'contraindicated') {
      explanation =
        'Противопоказано в период грудного вскармливания: препарат проникает в грудное молоко либо безопасность для ребёнка не изучалась (на время терапии ГВ прекращают).';
    } else if (level === 'caution') {
      explanation =
        'При грудном вскармливании применяют с осторожностью после оценки пользы и риска: данные о проникновении в грудное молоко ограничены или требуется наблюдение за ребёнком.';
    } else if (level === 'allowed') {
      explanation = 'Допустимо в период грудного вскармливания по показаниям.';
    }
    return {
      explanation,
      trimesters: [],
      packHint:
        'Точные данные о проникновении в грудное молоко и рекомендации по продолжению ГВ доступны в полном наборе инструкций.',
    };
  }

  if (id === 'liver') {
    let explanation: string | null = null;
    if (safety?.hepaticCpContra) {
      explanation = `Противопоказано при тяжёлой печёночной недостаточности (класс ${safety.hepaticCpContra} по Child-Pugh); при более лёгких нарушениях оценивают необходимость снижения дозы.`;
    } else if (level === 'contraindicated') {
      explanation = 'Применение противопоказано при выраженных нарушениях функции печени.';
    } else if (level === 'caution') {
      explanation =
        'При нарушениях функции печени требуется осторожность, контроль ферментов или коррекция дозы.';
    } else if (level === 'allowed') {
      explanation = 'Коррекция дозы при нарушениях функции печени обычно не требуется.';
    }
    return {
      explanation,
      trimesters: [],
      packHint:
        'Подробные режимы коррекции дозы по классам Child-Pugh доступны в полном наборе инструкций.',
    };
  }

  if (id === 'kidney') {
    let explanation: string | null = null;
    if (safety?.renalContraEgfr != null || safety?.renalRedEgfr != null) {
      const parts: string[] = [];
      if (safety.renalRedEgfr != null) {
        parts.push(`снижение дозы при СКФ < ${safety.renalRedEgfr} мл/мин`);
      }
      if (safety.renalContraEgfr != null) {
        parts.push(`противопоказано при СКФ < ${safety.renalContraEgfr} мл/мин`);
      }
      explanation = `При снижении функции почек: ${parts.join('; ')}.`;
    } else if (level === 'contraindicated') {
      explanation = 'Применение противопоказано при тяжёлой почечной недостаточности.';
    } else if (level === 'caution') {
      explanation =
        'При снижении функции почек требуется осторожность, контроль СКФ/креатинина или коррекция дозы.';
    } else if (level === 'allowed') {
      explanation = 'Коррекция дозы при нарушениях функции почек обычно не требуется.';
    }
    return {
      explanation,
      trimesters: [],
      packHint:
        'Подробные пороги СКФ/клиренса креатинина и данные по диализу доступны в полном наборе инструкций.',
    };
  }

  if (id === 'elderly') {
    let explanation: string | null = null;
    if (level === 'contraindicated') {
      explanation = 'Применение у пожилых пациентов противопоказано по данным справочника.';
    } else if (level === 'caution') {
      explanation =
        'У пожилых пациентов требуется осторожность, более низкая стартовая доза и постепенное титрование из-за сниженного клиренса и риска нежелательных реакций.';
    } else if (level === 'allowed') {
      explanation = 'Специальная коррекция дозы у пожилых пациентов обычно не требуется.';
    }
    return {
      explanation,
      trimesters: [],
      packHint:
        'Точные возрастные ограничения и стартовые дозы для пожилых доступны в полном наборе инструкций.',
    };
  }

  if (id === 'driving') {
    let explanation: string | null = null;
    if (level === 'contraindicated') {
      explanation =
        'На период терапии следует воздержаться от управления транспортом и работы с точными механизмами.';
    } else if (level === 'caution') {
      explanation =
        'Может вызывать сонливость, головокружение или замедление психомоторных реакций — требуется осторожность при управлении транспортом.';
    } else if (level === 'allowed') {
      explanation = 'Не оказывает значимого влияния на способность управлять транспортом.';
    }
    return {
      explanation,
      trimesters: [],
      packHint:
        'Подробные указания о влиянии на скорость реакций доступны в полном наборе инструкций.',
    };
  }

  return {
    explanation: null,
    trimesters: [],
    packHint:
      'Подробные возрастные ограничения и расчёт доз для детей доступны в полном наборе инструкций.',
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Dosage-form 2-row visual clamp measurement                                                 */
/* ------------------------------------------------------------------------------------------ */

export interface ChipRowRect {
  readonly top: number;
  readonly bottom: number;
}

export interface ChipRowClampResult {
  readonly rowCount: number;
  readonly overflows: boolean;
  readonly cutoffHeight: number | null;
  readonly hiddenCount: number;
  readonly hiddenIndices: ReadonlySet<number>;
}

/**
 * Groups measured dosage-form chip vertical coordinates into visual rows and determines whether
 * they exceed `maxRows` (default 2). When everything fits within `maxRows`, `overflows` is false
 * and no toggle button is shown (AGENTS.md fold rule).
 */
export function computeChipRowClamp(
  chipRects: readonly ChipRowRect[],
  maxRows = 2,
  rowTolerancePx = 6,
): ChipRowClampResult {
  if (chipRects.length === 0) {
    return {
      rowCount: 0,
      overflows: false,
      cutoffHeight: null,
      hiddenCount: 0,
      hiddenIndices: new Set(),
    };
  }

  interface RowBucket {
    top: number;
    maxBottom: number;
    indices: number[];
  }
  const rows: RowBucket[] = [];

  for (let i = 0; i < chipRects.length; i += 1) {
    const rect = chipRects[i];
    if (!rect) continue;
    const match = rows.find((row) => Math.abs(row.top - rect.top) <= rowTolerancePx);
    if (match) {
      if (rect.bottom > match.maxBottom) match.maxBottom = rect.bottom;
      match.indices.push(i);
    } else {
      rows.push({ top: rect.top, maxBottom: rect.bottom, indices: [i] });
    }
  }

  rows.sort((a, b) => a.top - b.top);
  if (rows.length <= maxRows) {
    return {
      rowCount: rows.length,
      overflows: false,
      cutoffHeight: null,
      hiddenCount: 0,
      hiddenIndices: new Set(),
    };
  }

  const lastVisibleRow = rows[maxRows - 1];
  const hiddenIndices = new Set<number>();
  for (let r = maxRows; r < rows.length; r += 1) {
    for (const idx of rows[r]?.indices ?? []) hiddenIndices.add(idx);
  }

  return {
    rowCount: rows.length,
    overflows: true,
    cutoffHeight: lastVisibleRow ? Math.ceil(lastVisibleRow.maxBottom) + 2 : null,
    hiddenCount: hiddenIndices.size,
    hiddenIndices,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Incompatible combinations: full ATC class + drug INN resolution (zero truncation)          */
/* ------------------------------------------------------------------------------------------ */

export interface AvoidCombinationDrug {
  readonly inn: string;
  readonly slug: string;
  readonly atc: readonly string[];
  /** Canonical `esklp.mnn.<slug>` document id when the substance has an offline card. */
  readonly documentId?: string | undefined;
}

export interface AvoidCombinationClass {
  readonly code: string;
  readonly title: string;
  readonly drugs: readonly AvoidCombinationDrug[];
}

export interface ResolvedAvoidCombination {
  readonly key: string;
  /** Clean, never-truncated Russian title. */
  readonly title: string;
  /** Optional closed clinical explanation or qualifier (e.g. «удлиняющие QT», «риск глаукомы»). */
  readonly note?: string | undefined;
  readonly classes: readonly AvoidCombinationClass[];
  readonly drugs: readonly AvoidCombinationDrug[];
  /** Complete drug names mentioned in source text that are absent from the local drug registry. */
  readonly unmatchedMentions: readonly string[];
  /** Present when this entry references an ICD-coded clinical condition (e.g. R00.1 Брадикардия). */
  readonly conditionTerm?: DecodedTerm | undefined;
}

interface AvoidClassRule {
  readonly pattern: RegExp;
  readonly codes: readonly string[];
  readonly fallbackTitles: Readonly<Record<string, string>>;
  /** Optional canonical title when the raw string itself was truncated mid-word. */
  readonly canonicalTitle?: string | undefined;
}

const AVOID_CLASS_RULES: readonly AvoidClassRule[] = [
  {
    pattern:
      /антиаритмическ\p{L}*\s+(?:средств\p{L}*|препарат\p{L}*)?\s*класс\p{L}*\s*(?:i|1)\s*a\b/iu,
    codes: ['C01BA'],
    fallbackTitles: { C01BA: 'Антиаритмические препараты, класс IA' },
    canonicalTitle: 'Антиаритмические препараты класса IA',
  },
  {
    pattern:
      /антиаритмическ\p{L}*\s+(?:средств\p{L}*|препарат\p{L}*)?\s*класс\p{L}*\s*(?:i|1)\s*b\b/iu,
    codes: ['C01BB'],
    fallbackTitles: { C01BB: 'Антиаритмические препараты, класс IB' },
    canonicalTitle: 'Антиаритмические препараты класса IB',
  },
  {
    pattern:
      /антиаритмическ\p{L}*\s+(?:средств\p{L}*|препарат\p{L}*)?\s*класс\p{L}*\s*(?:i|1)\s*c\b/iu,
    codes: ['C01BC'],
    fallbackTitles: { C01BC: 'Антиаритмические препараты, класс IC' },
    canonicalTitle: 'Антиаритмические препараты класса IC',
  },
  {
    pattern:
      /антиаритмическ\p{L}*\s+(?:средств\p{L}*|препарат\p{L}*)?\s*класс\p{L}*\s*(?:iii|3)\b/iu,
    codes: ['C01BD'],
    fallbackTitles: { C01BD: 'Антиаритмические препараты, класс III' },
    canonicalTitle: 'Антиаритмические препараты класса III',
  },
  {
    pattern: /антиаритмическ/iu,
    codes: ['C01B'],
    fallbackTitles: { C01B: 'Антиаритмические препараты, классы I и III' },
  },
  {
    pattern: /(?:ингибитор\p{L}*|мощн\p{L}*\s+изофермент\p{L}*)\s+cyp\s*3a4|cyp\s*3a4/iu,
    codes: ['J02AC', 'J02AB', 'J01FA', 'J05AE'],
    fallbackTitles: {
      J02AC: 'Производные триазола и тетразола',
      J02AB: 'Производные имидазола',
      J01FA: 'Макролиды',
      J05AE: 'Ингибиторы ВИЧ-протеаз',
    },
    canonicalTitle: 'Мощные ингибиторы CYP3A4',
  },
  {
    pattern:
      /(?:противогрибков\p{L}*\s+азол|азолов\p{L}*\s+противогрибков|производн\p{L}*\s+триазол)/iu,
    codes: ['J02AC', 'J02AB'],
    fallbackTitles: {
      J02AC: 'Производные триазола и тетразола',
      J02AB: 'Производные имидазола',
    },
  },
  {
    pattern: /макролид/iu,
    codes: ['J01FA'],
    fallbackTitles: { J01FA: 'Макролиды' },
  },
  {
    pattern: /ингибитор\p{L}*\s+(?:вич-)?протеаз/iu,
    codes: ['J05AE'],
    fallbackTitles: { J05AE: 'Ингибиторы ВИЧ-протеаз' },
  },
  {
    pattern: /\bсиозсн\b/iu,
    codes: ['N06AX'],
    fallbackTitles: { N06AX: 'Другие антидепрессанты (вкл. СИОЗСН)' },
  },
  {
    pattern:
      /(?:\bсиозс\b|селективн\p{L}*\s+ингибитор\p{L}*\s+обратн\p{L}*\s+захват\p{L}*\s+серотонин)/iu,
    codes: ['N06AB'],
    fallbackTitles: { N06AB: 'Селективные ингибиторы обратного захвата серотонина (СИОЗС)' },
  },
  {
    pattern: /(?:\bтца\b|трициклическ\p{L}*\s+антидепрессант|три-\s*или\s*тетрац)/iu,
    codes: ['N06AA'],
    fallbackTitles: { N06AA: 'Неселективные ингибиторы обратного захвата моноаминов (ТЦА)' },
    canonicalTitle: 'Трициклические и тетрациклические антидепрессанты',
  },
  {
    pattern: /(?:\bимао\b|ингибитор\p{L}*\s+(?:мао|моноаминоксидаз))/iu,
    codes: ['N06AF', 'N06AG', 'N04BD'],
    fallbackTitles: {
      N06AF: 'Неселективные ингибиторы МАО',
      N06AG: 'Ингибиторы МАО типа A',
      N04BD: 'Ингибиторы МАО типа B',
    },
  },
  {
    pattern: /(?:бета|β)-?\s*(?:адрено)?блокатор/iu,
    codes: ['C07'],
    fallbackTitles: { C07: 'Бета-адреноблокаторы' },
  },
  {
    pattern: /(?:блокатор\p{L}*\s+кальциев\p{L}*\s+канал|антагонист\p{L}*\s+кальц)/iu,
    codes: ['C08'],
    fallbackTitles: { C08: 'Блокаторы кальциевых каналов' },
  },
  {
    pattern: /(?:\bнпвп\b|\bнпвс\b|нестероидн\p{L}*\s+противовоспалительн)/iu,
    codes: ['M01A'],
    fallbackTitles: { M01A: 'Нестероидные противовоспалительные препараты (НПВП)' },
  },
  {
    pattern: /(?:непрям\p{L}*\s+антикоагулянт|антагонист\p{L}*\s+витамин\p{L}*\s*[kк])/iu,
    codes: ['B01AA'],
    fallbackTitles: { B01AA: 'Антагонисты витамина K (непрямые антикоагулянты)' },
  },
  {
    pattern: /антикоагулянт/iu,
    codes: ['B01AA', 'B01AB', 'B01AE', 'B01AF'],
    fallbackTitles: {
      B01AA: 'Антагонисты витамина K',
      B01AB: 'Группа гепарина',
      B01AE: 'Прямые ингибиторы тромбина',
      B01AF: 'Прямые ингибиторы фактора Xa',
    },
  },
  {
    pattern: /антиагрегант/iu,
    codes: ['B01AC'],
    fallbackTitles: { B01AC: 'Ингибиторы агрегации тромбоцитов (антиагреганты)' },
  },
  {
    pattern: /(?:\bиапф\b|ингибитор\p{L}*\s+апф)/iu,
    codes: ['C09A', 'C09B'],
    fallbackTitles: {
      C09A: 'Ингибиторы АПФ',
      C09B: 'Ингибиторы АПФ в комбинации',
    },
  },
  {
    pattern: /(?:\bбра\b|\bара\b|сартан|антагонист\p{L}*\s+рецептор\p{L}*\s+ангиотензин)/iu,
    codes: ['C09C', 'C09D'],
    fallbackTitles: {
      C09C: 'Антагонисты рецепторов ангиотензина II',
      C09D: 'Антагонисты ангиотензина II в комбинации',
    },
  },
  {
    pattern: /калийсберегающ\p{L}*\s+диуретик/iu,
    codes: ['C03D'],
    fallbackTitles: { C03D: 'Калийсберегающие диуретики' },
  },
  {
    pattern: /тиазидн\p{L}*\s+диуретик/iu,
    codes: ['C03A'],
    fallbackTitles: { C03A: 'Тиазидные диуретики' },
  },
  {
    pattern: /петлев\p{L}*\s+диуретик/iu,
    codes: ['C03C'],
    fallbackTitles: { C03C: 'Петлевые диуретики' },
  },
  {
    pattern: /(?:диуретик|мочегонн)/iu,
    codes: ['C03'],
    fallbackTitles: { C03: 'Диуретики' },
  },
  {
    pattern: /сердечн\p{L}*\s+гликозид/iu,
    codes: ['C01AA'],
    fallbackTitles: { C01AA: 'Гликозиды наперстянки (сердечные гликозиды)' },
  },
  {
    pattern: /барбитурат/iu,
    codes: ['N05CA', 'N03AA'],
    fallbackTitles: {
      N05CA: 'Барбитураты (снотворные)',
      N03AA: 'Барбитураты и их производные (противоэпилептические)',
    },
  },
  {
    pattern: /аминогликозид/iu,
    codes: ['J01G'],
    fallbackTitles: { J01G: 'Аминогликозиды' },
  },
  {
    pattern: /тетрациклин/iu,
    codes: ['J01AA'],
    fallbackTitles: { J01AA: 'Тетрациклины' },
  },
  {
    pattern: /(?:фторхинолон|хинолон)/iu,
    codes: ['J01M'],
    fallbackTitles: { J01M: 'Антибактериальные препараты, производные хинолона' },
  },
  {
    pattern: /(?:\bгкс\b|глюкокортикостероид|кортикостероид)/iu,
    codes: ['H02A'],
    fallbackTitles: { H02A: 'Кортикостероиды для системного применения' },
  },
  {
    pattern: /(?:нейролептик|антипсихотик|антипсихотическ)/iu,
    codes: ['N05A'],
    fallbackTitles: { N05A: 'Антипсихотические средства' },
  },
  {
    pattern: /(?:бензодиазепин|транквилизатор|анксиолитик)/iu,
    codes: ['N05B'],
    fallbackTitles: { N05B: 'Анксиолитики' },
  },
  {
    pattern: /(?:снотворн|седативн)/iu,
    codes: ['N05C'],
    fallbackTitles: { N05C: 'Снотворные и седативные средства' },
  },
  {
    pattern: /(?:противосудорожн|противоэпилептическ)/iu,
    codes: ['N03'],
    fallbackTitles: { N03: 'Противоэпилептические препараты' },
  },
  {
    pattern: /(?:статин|ингибитор\p{L}*\s+гмг-коа)/iu,
    codes: ['C10AA'],
    fallbackTitles: { C10AA: 'Ингибиторы ГМГ-КоА-редуктазы (статины)' },
  },
  {
    pattern: /нитрат/iu,
    codes: ['C01DA'],
    fallbackTitles: { C01DA: 'Органические нитраты' },
  },
  {
    pattern: /(?:опиоид|наркотическ\p{L}*\s+анальгетик)/iu,
    codes: ['N02A'],
    fallbackTitles: { N02A: 'Опиоиды' },
  },
  {
    pattern: /(?:антихолинергическ|м-?холиноблок|холинолитик)/iu,
    codes: ['A03B', 'N04A', 'R03BB'],
    fallbackTitles: {
      A03B: 'Препараты белладонны и её производные',
      N04A: 'Антихолинергические средства (противопаркинсонические)',
      R03BB: 'Антихолинергические средства (ингаляционные)',
    },
  },
  {
    pattern: /(?:пероральн\p{L}*|оральн\p{L}*|гормональн\p{L}*)\s+контрацептив/iu,
    codes: ['G03A'],
    fallbackTitles: { G03A: 'Гормональные контрацептивы системного действия' },
  },
  {
    pattern: /противокашлев/iu,
    codes: ['R05D', 'R05F'],
    fallbackTitles: {
      R05D: 'Противокашлевые препараты',
      R05F: 'Противокашлевые препараты в комбинации с отхаркивающими',
    },
  },
  {
    pattern: /ингибитор\p{L}*\s+фдэ/iu,
    codes: ['G04BE'],
    fallbackTitles: { G04BE: 'Препараты для лечения эректильной дисфункции (ингибиторы ФДЭ-5)' },
  },
  {
    pattern: /препарат\p{L}*\s+лития|\bлитий\b/iu,
    codes: ['N05AN'],
    fallbackTitles: { N05AN: 'Препараты лития' },
  },
  {
    pattern: /гипогликемическ/iu,
    codes: ['A10B'],
    fallbackTitles: { A10B: 'Гипогликемические препараты, кроме инсулинов' },
  },
  {
    pattern: /(?:\bипп\b|ингибитор\p{L}*\s+протонн\p{L}*\s+(?:помп|насос))/iu,
    codes: ['A02BC'],
    fallbackTitles: { A02BC: 'Ингибиторы протонного насоса' },
  },
  {
    pattern: /антацид/iu,
    codes: ['A02A'],
    fallbackTitles: { A02A: 'Антациды' },
  },
  {
    pattern: /антигистаминн/iu,
    codes: ['R06A'],
    fallbackTitles: { R06A: 'Антигистаминные средства системного действия' },
  },
  {
    pattern: /цитостатик/iu,
    codes: ['L01'],
    fallbackTitles: { L01: 'Противоопухолевые препараты' },
  },
  {
    pattern: /иммунодепрессант/iu,
    codes: ['L04A'],
    fallbackTitles: { L04A: 'Иммунодепрессанты' },
  },
  {
    pattern: /антибиотик/iu,
    codes: ['J01'],
    fallbackTitles: { J01: 'Антибактериальные препараты системного действия' },
  },
];

const LOOKALIKE_CLASS_MAP: Readonly<Record<string, string>> = {
  а: 'a',
  в: 'b',
  с: 'c',
  е: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  т: 't',
  х: 'x',
};

function normalizeRomanAndLatinLookalikes(text: string): string {
  // Normalize mixed Cyrillic/Latin lookalikes inside class labels («IА» -> «IA», «СYP3A4» -> «CYP3A4»).
  // Note: JS `\b` is ASCII-only, so use Unicode letter/number boundaries.
  return text
    .replace(
      /(?<![\p{L}\p{N}])([IVX1-4])([АВСa-cавс])(?![\p{L}\p{N}])/gu,
      (_, roman: string, letter: string) => {
        const mapped = LOOKALIKE_CLASS_MAP[letter.toLowerCase()] ?? letter;
        return `${roman}${mapped.toUpperCase()}`;
      },
    )
    .replace(
      /(?<![\p{L}\p{N}])[СC][УY][РP]\s*(\d[A-ZА-Я]\d)(?![\p{L}\p{N}])/giu,
      (_, suffix: string) => {
        const clean = [...suffix.toLowerCase()]
          .map((ch) => LOOKALIKE_CLASS_MAP[ch] ?? ch)
          .join('')
          .toUpperCase();
        return `CYP${clean}`;
      },
    );
}

const NON_DRUG_STOPWORDS = new Set([
  'препарат',
  'препараты',
  'препаратов',
  'препаратами',
  'средство',
  'средства',
  'средств',
  'средствами',
  'лекарство',
  'лекарства',
  'лекарственные',
  'лекарственных',
  'форма',
  'формы',
  'пероральные',
  'пероральный',
  'оральные',
  'мощные',
  'мощных',
  'сильные',
  'сильных',
  'другие',
  'других',
  'прочие',
  'прочих',
  'класс',
  'класса',
  'группа',
  'группы',
  'ингибитор',
  'ингибиторы',
  'ингибиторов',
  'индуктор',
  'индукторы',
  'индукторов',
  'блокатор',
  'блокаторы',
  'блокаторов',
  'антагонист',
  'антагонисты',
  'антагонистов',
  'агонист',
  'агонисты',
  'производные',
  'производных',
  'содержащие',
  'вызывающие',
  'вызывающих',
  'удлиняющие',
  'удлиняющих',
  'угнетающие',
  'угнетающих',
  'повышающие',
  'снижающие',
  'усиливающие',
  'усиление',
  'снижение',
  'повышение',
  'увеличение',
  'уменьшение',
  'риск',
  'эффект',
  'эффекта',
  'действие',
  'действия',
  'прием',
  'приема',
  'применение',
  'применении',
  'совместное',
  'совместном',
  'одновременный',
  'одновременное',
  'одновременном',
  'назначение',
  'терапия',
  'терапии',
  'интервал',
  'интервала',
  'изофермент',
  'изофермента',
  'печень',
  'печени',
  'почки',
  'почек',
  'кровь',
  'крови',
  'раствор',
  'таблетки',
  'капсулы',
  'внутрь',
  'включая',
  'также',
  'кроме',
  'например',
  'особенно',
]);

interface DrugLookupIndex {
  readonly byExact: ReadonlyMap<string, AvoidCombinationDrug>;
  readonly monoKeys: readonly { readonly key: string; readonly drug: AvoidCombinationDrug }[];
  readonly byAtcPrefix: ReadonlyMap<string, readonly AvoidCombinationDrug[]>;
}

const drugLookupCache = new WeakMap<
  CompiledDrugCodebookPack,
  { readonly dir: readonly AtcDirectoryEntry[] | undefined; readonly index: DrugLookupIndex }
>();

function buildDrugLookupIndex(
  pack: CompiledDrugCodebookPack | null | undefined,
  atcDirectory?: readonly AtcDirectoryEntry[] | undefined,
): DrugLookupIndex {
  if (pack) {
    const cached = drugLookupCache.get(pack);
    if (cached && cached.dir === atcDirectory) return cached.index;
  }

  const byExact = new Map<string, AvoidCombinationDrug>();
  const dirByKey = new Map<string, AtcDirectoryEntry>();

  for (const entry of atcDirectory ?? []) {
    const label = displayDrugName(entry.name);
    const key = normalizeDrugNameKey(label);
    if (key && !dirByKey.has(key)) dirByKey.set(key, entry);
    const slugKey = normalizeDrugNameKey(entry.id.replace(/^esklp\.mnn\./u, ''));
    if (slugKey && !dirByKey.has(slugKey)) dirByKey.set(slugKey, entry);
  }

  for (const rec of pack?.drugs ?? []) {
    const key = normalizeDrugNameKey(rec.inn);
    if (!key) continue;
    const dirEntry = dirByKey.get(key) ?? dirByKey.get(normalizeDrugNameKey(rec.slug));
    const mergedAtc = [
      ...new Set([...rec.atc.map((c) => c.toUpperCase()), ...(dirEntry?.codes ?? [])]),
    ];
    const drug: AvoidCombinationDrug = {
      inn: rec.inn,
      slug: rec.slug,
      atc: mergedAtc,
      ...(dirEntry
        ? { documentId: dirEntry.id }
        : mergedAtc.length > 0
          ? { documentId: `esklp.mnn.${rec.slug}` }
          : {}),
    };
    const prev = byExact.get(key);
    if (!prev || (drug.atc.length > prev.atc.length && !prev.documentId)) {
      byExact.set(key, drug);
    }
  }

  for (const entry of atcDirectory ?? []) {
    const inn = displayDrugName(entry.name);
    const key = normalizeDrugNameKey(inn);
    if (!key || byExact.has(key)) continue;
    byExact.set(key, {
      inn,
      slug: entry.id.replace(/^esklp\.mnn\./u, ''),
      atc: entry.codes,
      documentId: entry.id,
    });
  }

  const monoKeys: { readonly key: string; readonly drug: AvoidCombinationDrug }[] = [];
  const prefixBuckets = new Map<string, Map<string, AvoidCombinationDrug>>();
  const prefixLengths = [1, 3, 4, 5, 7] as const;

  for (const [key, drug] of byExact) {
    if (!drug.inn.includes('+') && !drug.inn.includes('[') && key.length >= 4) {
      monoKeys.push({ key, drug });
    }
    for (const rawCode of drug.atc) {
      const code = rawCode.toUpperCase();
      for (const len of prefixLengths) {
        if (code.length < len) continue;
        const prefix = code.slice(0, len);
        let bucket = prefixBuckets.get(prefix);
        if (!bucket) {
          bucket = new Map();
          prefixBuckets.set(prefix, bucket);
        }
        if (!bucket.has(key)) bucket.set(key, drug);
      }
    }
  }

  const byAtcPrefix = new Map<string, readonly AvoidCombinationDrug[]>();
  for (const [prefix, map] of prefixBuckets) {
    const sorted = [...map.values()].sort((a, b) => {
      const aCombo = a.inn.includes('+') ? 1 : 0;
      const bCombo = b.inn.includes('+') ? 1 : 0;
      if (aCombo !== bCombo) return aCombo - bCombo;
      return a.inn.localeCompare(b.inn, 'ru-RU');
    });
    byAtcPrefix.set(prefix, sorted);
  }

  const index: DrugLookupIndex = { byExact, monoKeys, byAtcPrefix };
  if (pack) {
    drugLookupCache.set(pack, { dir: atcDirectory, index });
  }
  return index;
}

const GENERIC_ATC_NAME_RE = /^(?:другие|прочие)\s+(?:препараты|средства|вещества)\b/iu;

function matchAtcNamesFromCatalog(
  normalizedText: string,
  atcNames: Readonly<Record<string, string>> | null | undefined,
): readonly string[] {
  if (!atcNames) return [];
  const lower = normalizedText.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const matches: { code: string; score: number }[] = [];

  for (const [code, rawTitle] of Object.entries(atcNames)) {
    if (code.length < 3 || code.length > 5) continue;
    const title = rawTitle.trim();
    if (title.length < 6 || GENERIC_ATC_NAME_RE.test(title)) continue;
    const base = title.split(/[,(;]/u)[0]?.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е').trim();
    if (!base || base.length < 6) continue;
    const words = base.split(/\s+/u).filter((w) => w.length >= 4 && !NON_DRUG_STOPWORDS.has(w));
    if (words.length === 0) continue;
    // Require full stem presence for every significant word in the ATC group title.
    const stems = words.map((w) =>
      w.slice(0, Math.min(w.length, w.length >= 7 ? w.length - 2 : w.length - 1)),
    );
    if (stems.length === 1 && (stems[0]?.length ?? 0) < 6) continue;
    const allPresent = stems.every((stem) => lower.includes(stem));
    if (allPresent) {
      matches.push({ code, score: code.length * 10 + base.length });
    }
  }

  if (matches.length === 0) return [];
  matches.sort((a, b) => b.score - a.score);
  // Keep most-specific codes, dropping ancestor prefixes when a child already matched.
  const kept: string[] = [];
  for (const item of matches) {
    if (kept.some((existing) => existing.startsWith(item.code) || item.code.startsWith(existing))) {
      continue;
    }
    kept.push(item.code);
    if (kept.length >= 3) break;
  }
  return kept;
}

const RUSSIAN_CASE_SUFFIXES = [
  'ами',
  'ями',
  'ом',
  'ем',
  'ой',
  'ей',
  'ов',
  'ев',
  'ам',
  'ям',
  'ах',
  'ях',
  'а',
  'я',
  'у',
  'ю',
  'е',
  'и',
  'ы',
] as const;

function drugMatchesAnyAtcCode(
  drug: AvoidCombinationDrug,
  matchedCodes: ReadonlySet<string>,
): boolean {
  if (matchedCodes.size === 0 || drug.atc.length === 0) return true;
  return drug.atc.some((code) => {
    const upper = code.toUpperCase();
    for (const target of matchedCodes) {
      if (upper.startsWith(target)) return true;
    }
    return false;
  });
}

function lookupDrugToken(
  rawToken: string,
  index: DrugLookupIndex,
  allowUniquePrefix: boolean,
  matchedCodes: ReadonlySet<string>,
): { readonly drug: AvoidCombinationDrug; readonly viaPrefix: boolean } | null {
  const norm = normalizeDrugNameKey(rawToken);
  if (norm.length < 4 || NON_DRUG_STOPWORDS.has(norm)) return null;

  const exact = index.byExact.get(norm);
  if (exact) return { drug: exact, viaPrefix: false };

  // Match Russian singular/plural inflections on single-word drug INNs (e.g. «кетоконазола» -> «кетоконазол»).
  if (!norm.includes(' ') && norm.length >= 5) {
    for (const suffix of RUSSIAN_CASE_SUFFIXES) {
      if (norm.length - suffix.length < 4 || !norm.endsWith(suffix)) continue;
      const stem = norm.slice(0, -suffix.length);
      if (NON_DRUG_STOPWORDS.has(stem)) continue;
      const hit =
        index.byExact.get(stem) ?? index.byExact.get(`${stem}а`) ?? index.byExact.get(`${stem}я`);
      if (hit) return { drug: hit, viaPrefix: false };
    }
  }

  // Unique prefix recovery for truncated final token (e.g. «дофет» -> «Дофетилид»,
  // «итраконаз» -> «Итраконазол», «саквина» -> «Саквинавир»).
  // Guards against false positives (e.g. «гидрох» -> «Гидрохлоротиазид»):
  // - must match uniquely across all monocomponent INNs
  // - prefix must cover at least 55% of the candidate INN length
  // - when an ATC class matched, candidate must not belong to an unrelated ATC class
  if (allowUniquePrefix && !norm.includes(' ') && norm.length >= 5) {
    let found: AvoidCombinationDrug | null = null;
    for (const entry of index.monoKeys) {
      if (entry.key.startsWith(norm) && entry.key.length > norm.length) {
        if (found) return null; // ambiguous
        found = entry.drug;
      }
    }
    if (
      found &&
      norm.length / normalizeDrugNameKey(found.inn).length >= 0.55 &&
      drugMatchesAnyAtcCode(found, matchedCodes)
    ) {
      return { drug: found, viaPrefix: true };
    }
  }

  return null;
}

const DRUG_SUFFIX_RE =
  /(?:мицин|назол|навир|превир|пирамид|хинидин|амид|арон|тилид|лол|прил|сартан|статин|зол|вир|циллин|спорин|парин|зепам|фенак|профен|ксабан|гатра|тидин|празол|серон|триптан|флоксацин|циклин|каин|мид)$/iu;

function extractDrugsFromText(
  rawText: string,
  index: DrugLookupIndex,
  isTruncated: boolean,
  matchedCodes: ReadonlySet<string>,
): {
  readonly drugs: readonly AvoidCombinationDrug[];
  readonly unmatchedMentions: readonly string[];
  readonly recoveredTruncatedToken: boolean;
} {
  const drugsByKey = new Map<string, AvoidCombinationDrug>();
  const unmatched = new Set<string>();
  let recoveredTruncatedToken = false;

  const segments = rawText
    .replace(/[()[\]]/gu, ',')
    .split(/[,;/]+|\s+(?:и|или|включая|в\s+том\s+числе|таких\s+как|как)\s+/iu)
    .map((part) => part.replace(/^[\s–—-]+|[\s–—.,:;…]+$/gu, '').trim())
    .filter((part) => part.length >= 4);

  const canTryLastPrefix = isTruncated || (!/[.)]\s*$/u.test(rawText) && segments.length >= 2);

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i] ?? '';
    const isLast = i === segments.length - 1;
    const direct = lookupDrugToken(seg, index, canTryLastPrefix && isLast, matchedCodes);
    if (direct) {
      drugsByKey.set(normalizeDrugNameKey(direct.drug.inn), direct.drug);
      if (direct.viaPrefix) recoveredTruncatedToken = true;
      continue;
    }

    // Try scanning individual words inside multi-word segments («пероральные формы кетоконазола»).
    const words = seg.split(/\s+/u).filter((w) => w.length >= 5);
    let matchedWord = false;
    for (let w = 0; w < words.length; w += 1) {
      const word = words[w] ?? '';
      const isLastWord = isLast && w === words.length - 1;
      const hit = lookupDrugToken(word, index, canTryLastPrefix && isLastWord, matchedCodes);
      if (hit) {
        drugsByKey.set(normalizeDrugNameKey(hit.drug.inn), hit.drug);
        if (hit.viaPrefix) recoveredTruncatedToken = true;
        matchedWord = true;
      }
    }

    // Preserve complete single-word drug names absent from local registry (e.g. «телитромицин»),
    // while dropping broken truncated final fragments (like «гидрох»).
    if (
      !matchedWord &&
      !(isTruncated && isLast) &&
      !seg.includes(' ') &&
      seg.length >= 6 &&
      DRUG_SUFFIX_RE.test(seg)
    ) {
      const clean = capitalizeFirst(seg.replace(/[.,:;)]+$/gu, ''));
      if (clean) unmatched.add(clean);
    }
  }

  return {
    drugs: [...drugsByKey.values()],
    unmatchedMentions: [...unmatched],
    recoveredTruncatedToken,
  };
}

function cleanCombinationTitle(
  raw: string,
  canonicalFallback?: string | undefined,
): {
  readonly title: string;
  readonly note?: string | undefined;
  readonly wasTruncated: boolean;
  readonly hadTrailingOther: boolean;
} {
  let text = normalizeRomanAndLatinLookalikes(raw.replace(/\s+/gu, ' ').trim());
  const hadEllipsis = /(?:\.{2,}|…)\s*$/u.test(text);
  text = text.replace(/(?:\.{2,}|…)\s*$/gu, '').trim();

  const openCount = (text.match(/\(/gu) ?? []).length;
  const closeCount = (text.match(/\)/gu) ?? []).length;
  const hasUnclosedParen = openCount > closeCount;
  const hadTrailingOther = /\s+(?:и|или)\s+других$/iu.test(text);
  const hasTrailingCut =
    hadEllipsis || hasUnclosedParen || hadTrailingOther || /[-,]\s*$/u.test(text);

  let note: string | undefined;

  if (hasUnclosedParen) {
    const lastOpen = text.lastIndexOf('(');
    const before = text
      .slice(0, lastOpen)
      .trim()
      .replace(/[,;:\s]+$/u, '');
    if (before.length >= 4) {
      text = before;
    }
  } else if (closeCount > openCount && text.endsWith(')')) {
    text = text.slice(0, -1).trim();
  } else if (openCount === 1 && closeCount === 1) {
    const parenMatch = text.match(/^(.+?)\s*\(([^()]+)\)\s*$/u);
    if (parenMatch?.[1] && parenMatch[2]) {
      const head = parenMatch[1].trim();
      const inside = parenMatch[2].trim();
      // Keep short clinical mechanism notes separate from the headline.
      if (
        head.length >= 4 &&
        /^(?:риск|усиление|снижение|повышение|опасность|развитие|угнетение|возможно|затруднение)/iu.test(
          inside,
        )
      ) {
        text = head;
        note = capitalizeFirst(inside);
      }
    }
  }

  // Strip dangling trailing prepositions/conjunctions left by extractor cuts (e.g. «..., в», «... или других»).
  text = text
    .replace(/,\s*[а-яё]{1,3}$/iu, '')
    .replace(/\s+(?:и|или)\s+других$/iu, '')
    .replace(/[,;:\s–—-]+$/u, '')
    .trim();

  if (hadEllipsis && canonicalFallback) {
    return {
      title: canonicalFallback,
      ...(note ? { note } : {}),
      wasTruncated: true,
      hadTrailingOther,
    };
  }
  if (!text && canonicalFallback) {
    return {
      title: canonicalFallback,
      ...(note ? { note } : {}),
      wasTruncated: true,
      hadTrailingOther,
    };
  }
  return {
    title: capitalizeFirst(text),
    ...(note ? { note } : {}),
    wasTruncated: hasTrailingCut,
    hadTrailingOther,
  };
}

/**
 * Resolves raw `combinations.avoid` codebook references into complete, non-truncated entries with:
 * - Clickable ATC pharmacological classes (populated with ALL matching drugs from the codebook & directory)
 * - Clickable individual drug INNs parsed from the text
 * - Clickable ICD/condition entries (like R00.1 «Брадикардия неуточнённая»)
 * Never appends `…` truncation markers.
 */
export function resolveAvoidCombinations(options: {
  readonly terms: readonly DecodedTerm[];
  readonly pack?: CompiledDrugCodebookPack | null | undefined;
  readonly atcNames?: Readonly<Record<string, string>> | null | undefined;
  readonly atcDirectory?: readonly AtcDirectoryEntry[] | undefined;
}): readonly ResolvedAvoidCombination[] {
  const index = buildDrugLookupIndex(options.pack, options.atcDirectory);
  interface InternalResolved extends ResolvedAvoidCombination {
    readonly classSig: string;
    readonly hadTrailingOther: boolean;
  }
  const rawResults: InternalResolved[] = [];

  for (let i = 0; i < options.terms.length; i += 1) {
    const term = options.terms[i];
    if (!term) continue;
    const rawLabel = term.label.replace(/\s+/gu, ' ').trim();
    if (!rawLabel) continue;

    const normForMatch = normalizeRomanAndLatinLookalikes(rawLabel);

    // 1. Match ATC pharmacological classes via schema rules first, then automatic atc-names.json lookup.
    const matchedCodes = new Set<string>();
    const fallbackTitles = new Map<string, string>();
    let canonicalTitle: string | undefined;

    for (const rule of AVOID_CLASS_RULES) {
      if (!rule.pattern.test(normForMatch)) continue;
      // Avoid generic fallback rule if a more specific sibling already matched (e.g. C01BA before C01B).
      const dominated = rule.codes.every((c) =>
        [...matchedCodes].some((existing) => existing.startsWith(c) && existing.length > c.length),
      );
      if (dominated) continue;
      for (const code of rule.codes) {
        matchedCodes.add(code);
        const fb = rule.fallbackTitles[code];
        if (fb && !fallbackTitles.has(code)) fallbackTitles.set(code, fb);
      }
      if (rule.canonicalTitle && !canonicalTitle) {
        canonicalTitle = rule.canonicalTitle;
      }
    }

    if (matchedCodes.size === 0 && options.atcNames) {
      for (const code of matchAtcNamesFromCatalog(normForMatch, options.atcNames)) {
        matchedCodes.add(code);
      }
    }

    // 2. Build clean non-truncated title and determine whether raw text had an extractor cut.
    const {
      title: cleanedTitle,
      note,
      wasTruncated,
      hadTrailingOther,
    } = cleanCombinationTitle(rawLabel, canonicalTitle);

    // 3. Extract individual drug INNs mentioned in the raw string (including inside truncated parens).
    const {
      drugs: parsedDrugs,
      unmatchedMentions,
      recoveredTruncatedToken,
    } = extractDrugsFromText(rawLabel, index, wasTruncated, matchedCodes);

    // 4. Populate each matched ATC class with ALL drugs in that class from codebook + directory.
    const classes: AvoidCombinationClass[] = [...matchedCodes].map((code) => ({
      code,
      title: capitalizeFirst(options.atcNames?.[code] ?? fallbackTitles.get(code) ?? code),
      drugs: index.byAtcPrefix.get(code) ?? [],
    }));

    // 5. Detect ICD-coded clinical conditions (e.g. R00.1 «Брадикардия неуточненная»).
    const hasIcd = Boolean(term.icd10 || (term.icd11 && term.icd11.length > 0));
    const isPureCondition =
      hasIcd && classes.length === 0 && parsedDrugs.length === 0 && unmatchedMentions.length === 0;

    // If the entry is a pure comma-separated list of drugs (or had a cut final drug recovered like
    // «саквина» -> «Саквинавир»), rebuild its title cleanly from complete resolved drug names.
    const isPureDrugList =
      classes.length === 0 &&
      !isPureCondition &&
      parsedDrugs.length + unmatchedMentions.length >= 2 &&
      (wasTruncated || recoveredTruncatedToken);

    let finalTitle = cleanedTitle;
    if (isPureDrugList && !hadTrailingOther) {
      finalTitle = [...parsedDrugs.map((d) => d.inn), ...unmatchedMentions].join(', ');
    } else if (classes.length === 1 && canonicalTitle && wasTruncated) {
      finalTitle = canonicalTitle;
    }

    const classSig = classes
      .map((c) => c.code)
      .toSorted()
      .join('+');

    rawResults.push({
      key: `${term.code}-${i}`,
      title: finalTitle || cleanedTitle,
      ...(note ? { note } : {}),
      classes,
      drugs: parsedDrugs,
      unmatchedMentions,
      ...(hasIcd ? { conditionTerm: { ...term, label: capitalizeFirst(term.label) } } : {}),
      classSig,
      hadTrailingOther,
    });
  }

  // Merge entries that refer to the exact same pharmacological ATC class set (e.g. Domperidone's
  // duplicate «Антиаритмические средства класса IА» + «Антиаритмические препараты класса IA»
  // and multiple overlapping CYP3A4 entries), preserving all mentioned drugs without duplication.
  const merged: InternalResolved[] = [];
  const byClassSig = new Map<string, number>();
  const seenTextKey = new Set<string>();

  for (const item of rawResults) {
    if (item.classSig && !item.conditionTerm) {
      const existingIdx = byClassSig.get(item.classSig);
      if (existingIdx !== undefined) {
        const prev = merged[existingIdx];
        if (prev) {
          const drugMap = new Map<string, AvoidCombinationDrug>();
          for (const d of prev.drugs) drugMap.set(normalizeDrugNameKey(d.inn), d);
          for (const d of item.drugs) drugMap.set(normalizeDrugNameKey(d.inn), d);
          const mergedUnmatched = [
            ...new Set([...prev.unmatchedMentions, ...item.unmatchedMentions]),
          ];
          // Prefer the cleaner/shorter non-garbled headline when merging duplicate class entries.
          const betterTitle =
            prev.title.length <= item.title.length && prev.title.length >= 12
              ? prev.title
              : item.title;
          merged[existingIdx] = {
            ...prev,
            title: betterTitle,
            ...(prev.note || item.note ? { note: prev.note ?? item.note } : {}),
            drugs: [...drugMap.values()],
            unmatchedMentions: mergedUnmatched,
          };
          continue;
        }
      }
      byClassSig.set(item.classSig, merged.length);
    }

    const textKey = `${normalizeTermComparison(item.title)}|${item.drugs.map((d) => d.slug).join(',')}`;
    if (textKey && seenTextKey.has(textKey)) continue;
    if (textKey) seenTextKey.add(textKey);

    merged.push(item);
  }

  // Drop bare prefix-duplicate entries without classes (e.g. «Пероральные формы кетоконазола, эритромицина или других»
  // when a CYP3A4 card already lists кетоконазол + эритромицин).
  const allClassEntryDrugs = new Set<string>();
  for (const entry of merged) {
    if (entry.classes.length === 0) continue;
    for (const d of entry.drugs) allClassEntryDrugs.add(normalizeDrugNameKey(d.inn));
    for (const cls of entry.classes) {
      for (const d of cls.drugs) allClassEntryDrugs.add(normalizeDrugNameKey(d.inn));
    }
  }

  return merged
    .filter((entry) => {
      if (entry.classes.length > 0 || entry.conditionTerm) return true;
      const normTitle = normalizeTermComparison(entry.title);
      const isPrefixOfAnother = merged.some((other) => {
        if (other === entry) return false;
        const otherNorm = normalizeTermComparison(other.title);
        return (
          normTitle.length >= 16 &&
          otherNorm.length > normTitle.length &&
          otherNorm.startsWith(normTitle)
        );
      });
      if (isPrefixOfAnother) return false;
      if (
        entry.hadTrailingOther &&
        entry.drugs.length > 0 &&
        entry.unmatchedMentions.length === 0 &&
        entry.drugs.every((d) => allClassEntryDrugs.has(normalizeDrugNameKey(d.inn)))
      ) {
        return false;
      }
      return true;
    })
    .map(({ classSig: _sig, hadTrailingOther: _other, ...cleanItem }) => cleanItem);
}

/* ------------------------------------------------------------------------------------------ */
/* Inline Condition / ICD Definition Tooltip Model                                            */
/* ------------------------------------------------------------------------------------------ */

export type ConditionTermContextKind =
  | 'indications'
  | 'contraindications'
  | 'caution'
  | 'adverse'
  | 'redFlags'
  | 'monitoring'
  | 'avoid'
  | 'organ';

export interface ConditionTermIcd10Info {
  readonly code: string;
  readonly title: string | null;
  readonly chapterRoman: string | null;
  readonly chapterTitle: string | null;
}

export interface ConditionTermIcd11Info {
  readonly code: string;
  readonly title: string | null;
}

export interface ConditionTermDetail {
  readonly title: string;
  readonly customNote?: string | undefined;
  readonly icd10?: ConditionTermIcd10Info | undefined;
  readonly icd11: readonly ConditionTermIcd11Info[];
  readonly definition?: string | undefined;
  readonly contextDescription: string;
  readonly openIcdCode?: string | undefined;
}

const ICD10_CHAPTER_TITLES_RU: Readonly<Record<string, string>> = {
  I: 'Некоторые инфекционные и паразитарные болезни',
  II: 'Новообразования',
  III: 'Болезни крови, кроветворных органов и иммунной системы',
  IV: 'Болезни эндокринной системы, расстройства питания и обмена веществ',
  V: 'Психические расстройства и расстройства поведения',
  VI: 'Болезни нервной системы',
  VII: 'Болезни глаза и его придаточного аппарата',
  VIII: 'Болезни уха и сосцевидного отростка',
  IX: 'Болезни системы кровообращения',
  X: 'Болезни органов дыхания',
  XI: 'Болезни органов пищеварения',
  XII: 'Болезни кожи и подкожной клетчатки',
  XIII: 'Болезни костно-мышечной системы и соединительной ткани',
  XIV: 'Болезни мочеполовой системы',
  XV: 'Беременность, роды и послеродовой период',
  XVI: 'Отдельные состояния, возникающие в перинатальном периоде',
  XVII: 'Врождённые аномалии, деформации и хромосомные нарушения',
  XVIII: 'Симптомы, признаки и отклонения от нормы',
  XIX: 'Травмы, отравления и некоторые другие последствия внешних причин',
  XX: 'Внешние причины заболеваемости и смертности',
  XXI: 'Факторы, влияющие на состояние здоровья населения',
  XXII: 'Коды для особых целей',
};

interface CuratedConditionDefinition {
  readonly pattern: RegExp;
  readonly icdPrefixes?: readonly string[] | undefined;
  readonly definition: string;
}

const CURATED_CONDITION_DEFINITIONS: readonly CuratedConditionDefinition[] = [
  {
    pattern: /брадикард/iu,
    icdPrefixes: ['R00.1'],
    definition:
      'Снижение частоты сердечных сокращений ниже 60 уд/мин (у взрослых). При сочетании с препаратами, удлиняющими интервал QT, дополнительно повышает риск желудочковых аритмий.',
  },
  {
    pattern: /тахикард/iu,
    icdPrefixes: ['R00.0', 'I47'],
    definition:
      'Учащение сердечных сокращений выше 90–100 уд/мин в покое; может отражать как реакцию на терапию, так и нарушение ритма сердца.',
  },
  {
    pattern: /удлинен\p{L}*\s+(?:интервал\p{L}*\s+)?qt|пируэт|torsades/iu,
    icdPrefixes: ['I45.8', 'I47.2'],
    definition:
      'Замедление реполяризации желудочков на ЭКГ (QTc > 470 мс), повышающее риск полиморфной желудочковой тахикардии типа «пируэт».',
  },
  {
    pattern: /гипокалием/iu,
    icdPrefixes: ['E87.6'],
    definition:
      'Снижение концентрации калия в сыворотке крови (< 3,5 ммоль/л); провоцирует нарушения ритма и усиливает аритмогенность препаратов, удлиняющих QT.',
  },
  {
    pattern: /гиперкалием/iu,
    icdPrefixes: ['E87.5'],
    definition:
      'Повышение концентрации калия в сыворотке крови (> 5,0–5,5 ммоль/л), создающее риск нарушений проводимости и остановки сердца.',
  },
  {
    pattern: /гипомагнием/iu,
    icdPrefixes: ['E83.4'],
    definition:
      'Снижение уровня магния в крови; повышает нервно-мышечную возбудимость и риск желудочковых аритмий при удлинении интервала QT.',
  },
  {
    pattern: /гипонатрием/iu,
    icdPrefixes: ['E87.1'],
    definition:
      'Снижение уровня натрия в сыворотке крови (< 135 ммоль/л); может проявляться слабостью, спутанностью сознания и судорогами.',
  },
  {
    pattern: /гипогликем/iu,
    icdPrefixes: ['E16.2'],
    definition:
      'Снижение уровня глюкозы в крови (< 3,9 ммоль/л) с вегетативными симптомами (потливость, тремор, тахикардия) и риском нейрогликопении.',
  },
  {
    pattern: /глауком/iu,
    icdPrefixes: ['H40'],
    definition:
      'Заболевание глаза, сопровождающееся повышением внутриглазного давления и повреждением зрительного нерва; особенно уязвима закрытоугольная форма.',
  },
  {
    pattern: /миастен|myasthenia/iu,
    icdPrefixes: ['G70.0'],
    definition:
      'Аутоиммунное нарушение нервно-мышечной передачи с патологической утомляемостью скелетных мышц; ряд препаратов может усиливать мышечную слабость.',
  },
  {
    pattern: /ортостатическ\p{L}*\s+гипотенз/iu,
    icdPrefixes: ['I95.1'],
    definition:
      'Резкое снижение артериального давления при переходе в вертикальное положение, вызывающее головокружение и риск обморока.',
  },
  {
    pattern: /артериальн\p{L}*\s+гипотенз|гипотони/iu,
    icdPrefixes: ['I95'],
    definition:
      'Снижение артериального давления ниже целевых значений (< 90/60 мм рт. ст.), способное ухудшать перфузию органов и вызывать головокружение.',
  },
  {
    pattern: /артериальн\p{L}*\s+гипертенз/iu,
    icdPrefixes: ['I10', 'I11', 'I15'],
    definition:
      'Стойкое повышение артериального давления (≥ 140/90 мм рт. ст.), требующее контроля при назначении препаратов, влияющих на сосудистый тонус и объём жидкости.',
  },
  {
    pattern: /почечн\p{L}*\s+недостаточн/iu,
    icdPrefixes: ['N17', 'N18', 'N19'],
    definition:
      'Снижение фильтрационной и выделительной функции почек; замедляет выведение препаратов и их метаболитов, требуя коррекции дозы или отмены.',
  },
  {
    pattern: /печеночн\p{L}*\s+недостаточн|печёночн\p{L}*\s+недостаточн/iu,
    icdPrefixes: ['K72'],
    definition:
      'Нарушение метаболической и детоксикационной функции печени; повышает системную экспозицию препаратов с печёночным клиренсом.',
  },
  {
    pattern: /пролактином|гиперпролактинем/iu,
    icdPrefixes: ['E22.1'],
    definition:
      'Избыточная секреция пролактина (в т. ч. пролактин-секретирующая опухоль гипофиза); антагонисты дофаминовых рецепторов дополнительно повышают уровень пролактина.',
  },
  {
    pattern: /кровотечен/iu,
    icdPrefixes: ['R58', 'K92'],
    definition:
      'Истечение крови из сосудистого русла (в т. ч. желудочно-кишечное); требует особой осторожности при применении препаратов, влияющих на гемостаз или слизистую ЖКТ.',
  },
  {
    pattern: /язвенн\p{L}*\s+болезн|язва\s+желудк|язва\s+двенадцатиперст/iu,
    icdPrefixes: ['K25', 'K26', 'K27'],
    definition:
      'Дефект слизистой оболочки желудка или двенадцатиперстной кишки с риском кровотечения и перфорации.',
  },
  {
    pattern: /бронхиальн\p{L}*\s+астм|бронхоспазм/iu,
    icdPrefixes: ['J45', 'J98.0'],
    definition:
      'Хроническое воспаление и гиперреактивность дыхательных путей с эпизодами обратимой бронхообструкции.',
  },
  {
    pattern: /ангионевротическ\p{L}*\s+отек|отек\s+квинке/iu,
    icdPrefixes: ['T78.3'],
    definition:
      'Острый локальный отёк кожи, подкожной клетчатки или слизистых (опасен при вовлечении гортани); требует немедленной отмены провоцирующего препарата.',
  },
  {
    pattern: /анафилакс|анафилактическ/iu,
    icdPrefixes: ['T78.2', 'T88.6'],
    definition:
      'Тяжёлая системная реакция гиперчувствительности немедленного типа с угрозой бронхоспазма и падения АД.',
  },
  {
    pattern: /агранулоцитоз|нейтропен/iu,
    icdPrefixes: ['D70'],
    definition:
      'Выраженное снижение числа нейтрофилов в крови, резко повышающее риск тяжёлых бактериальных инфекций; требует немедленного контроля ОАК и отмены препарата.',
  },
  {
    pattern: /тромбоцитопен/iu,
    icdPrefixes: ['D69'],
    definition:
      'Снижение количества тромбоцитов в крови (< 150×10⁹/л), повышающее риск кровоточивости.',
  },
  {
    pattern: /рабдомиолиз/iu,
    icdPrefixes: ['M62.8'],
    definition:
      'Острое разрушение скелетной мышечной ткани с ростом КФК и миоглобинурией, способное вызвать острое повреждение почек.',
  },
  {
    pattern: /эпилепс|судорог|судорожн/iu,
    icdPrefixes: ['G40', 'R56'],
    definition:
      'Склонность к повторяющимся эпилептическим приступам; ряд препаратов снижает порог судорожной готовности.',
  },
  {
    pattern: /паркинсон/iu,
    icdPrefixes: ['G20', 'G21'],
    definition:
      'Синдром, обусловленный дефицитом дофамина в нигростриарной системе (брадикинезия, ригидность, тремор); усиливается блокаторами D₂-рецепторов.',
  },
  {
    pattern: /феохромоцитом/iu,
    icdPrefixes: ['D35.0'],
    definition:
      'Катехоламин-продуцирующая опухоль надпочечников; провоцирующие препараты способны вызвать тяжёлый гипертонический криз.',
  },
  {
    pattern: /порфир/iu,
    icdPrefixes: ['E80.2'],
    definition:
      'Наследственное нарушение синтеза гема; некоторые лекарства индуцируют ферменты печени и провоцируют острые приступы порфирии.',
  },
  {
    pattern: /синдром\s+стивенса|токсическ\p{L}*\s+эпидермальн\p{L}*\s+некролиз/iu,
    icdPrefixes: ['L51.1', 'L51.2'],
    definition:
      'Тяжёлая лекарственная кожная реакция с отслойкой эпидермиса и поражением слизистых; показание к немедленной отмене препарата.',
  },
  {
    pattern: /шизофрен/iu,
    icdPrefixes: ['F20'],
    definition:
      'Хроническое психическое расстройство с сочетанием продуктивных (бред, галлюцинации), негативных и когнитивных симптомов.',
  },
  {
    pattern: /депресс/iu,
    icdPrefixes: ['F32', 'F33'],
    definition:
      'Аффективное расстройство со стойким снижением настроения, утратой интересов и энергии (ангедонией).',
  },
  {
    pattern: /тошнот\p{L}*\s+и\s+рвот|рвот/iu,
    icdPrefixes: ['R11'],
    definition:
      'Симптом раздражения рвотного центра или триггерной зоны ЖКТ различного происхождения (лекарственного, гастроэнтерологического, вестибулярного).',
  },
  {
    pattern: /сердечн\p{L}*\s+недостаточн/iu,
    icdPrefixes: ['I50'],
    definition:
      'Клинический синдром нарушения насосной функции сердца с задержкой жидкости, одышкой и снижением толерантности к нагрузке.',
  },
];

function lookupConditionDefinition(title: string, icd10: string | undefined): string | undefined {
  const upperIcd = icd10?.toUpperCase();
  for (const entry of CURATED_CONDITION_DEFINITIONS) {
    if (upperIcd && entry.icdPrefixes?.some((p) => upperIcd.startsWith(p))) {
      return entry.definition;
    }
    if (entry.pattern.test(title)) {
      return entry.definition;
    }
  }
  // Check shared clinical abbreviations glossary (ЭПС, ЗНС, QTc, БАР, ГТР, ОКР, ПТСР, РАС...).
  const lower = title.toLocaleLowerCase('ru-RU');
  for (const entry of CLINICAL_TERM_GLOSSARY) {
    if (
      lower.includes(entry.label.toLocaleLowerCase('ru-RU')) ||
      lower.includes(entry.expansion.toLocaleLowerCase('ru-RU'))
    ) {
      return `${entry.expansion}: ${entry.description}`;
    }
  }
  return undefined;
}

function buildContextDescription(kind: ConditionTermContextKind, drugName: string): string {
  switch (kind) {
    case 'indications':
      return `Показание к применению препарата «${drugName}».`;
    case 'contraindications':
      return `Противопоказание: состояние, при котором применение «${drugName}» не допускается.`;
    case 'caution':
      return `Состояние, требующее осторожности и наблюдения при приёме «${drugName}».`;
    case 'adverse':
      return `Возможная нежелательная реакция на фоне терапии «${drugName}».`;
    case 'redFlags':
      return `Повод для немедленной отмены «${drugName}» и пересмотра тактики.`;
    case 'monitoring':
      return `Параметр клинического или лабораторного контроля при лечении «${drugName}».`;
    case 'avoid':
      return `Несовместимое состояние или риск при назначении «${drugName}».`;
    case 'organ':
      return `Значимое ограничение по органной безопасности для «${drugName}».`;
  }
}

/**
 * Builds rich inline definition & ICD-10/11 tooltip data for any condition term in a drug card,
 * completely offline from the already-loaded `DrugCodebookDictionary` + chapter & glossary tables.
 */
export function buildConditionTermDetail(options: {
  readonly term: DecodedTerm;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly drugName: string;
  readonly contextKind: ConditionTermContextKind;
}): ConditionTermDetail {
  const { term, dict, drugName, contextKind } = options;
  const icd10Code = term.icd10;
  const icd10Title = icd10Code ? (dict?.icd10[icd10Code] ?? null) : null;
  const chapterRoman = icd10Code ? icd10ChapterOf(icd10Code) : null;
  const chapterTitle = chapterRoman ? (ICD10_CHAPTER_TITLES_RU[chapterRoman] ?? null) : null;

  const icd11List: ConditionTermIcd11Info[] = (term.icd11 ?? []).map((code) => ({
    code,
    title: dict?.icd11[code] ?? null,
  }));

  const cleanedLabel = cleanCodebookLabel(term.label);
  const canonicalTitle = icd10Title ? capitalizeFirst(icd10Title) : cleanedLabel;
  const labelDiffers =
    Boolean(icd10Title) &&
    normalizeTermComparison(cleanedLabel) !== normalizeTermComparison(icd10Title ?? '');

  const definition =
    lookupConditionDefinition(canonicalTitle, icd10Code) ??
    (labelDiffers ? lookupConditionDefinition(cleanedLabel, icd10Code) : undefined);

  const openIcdCode = icd10Code ?? term.icd11?.[0];

  return {
    title: canonicalTitle || term.code,
    ...(labelDiffers ? { customNote: cleanedLabel } : {}),
    ...(icd10Code
      ? {
          icd10: {
            code: icd10Code,
            title: icd10Title,
            chapterRoman,
            chapterTitle,
          },
        }
      : {}),
    icd11: icd11List,
    ...(definition ? { definition } : {}),
    contextDescription: buildContextDescription(contextKind, drugName),
    ...(openIcdCode ? { openIcdCode } : {}),
  };
}
