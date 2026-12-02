import type {
  CompiledDrugForm,
  CompiledDrugKrSchemaRef,
  CompiledDrugRecord,
  CompiledDrugSafety,
  CompiledIvProtocol,
  MedicalDocument,
} from '@localmed/contracts';

import type { ConditionId, ConditionLevel } from '@/features/medication-safety/drug-conditions';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import type { DecodedTerm } from '@/features/medications/codebook/drug-codebook-load';
import type { DrugRelatedProduct } from '@/features/medications/drug-screen';
import type { MedicationProduct } from '@/features/medications/medication-record';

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
      strengths: form.strengths,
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
      for (const s of form.strengths.slice(0, 4)) bucket.strengths.add(s);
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
    const hasDistinctInstruction = Boolean(
      instId && (!options.currentDocumentId || instId !== options.currentDocumentId),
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
        strengths: [...productStrengths],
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
      strengths: [...(cbMeta?.strengths ?? [])],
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

/** Deduplicates decoded codebook terms, preferring longer complete labels over truncated prefixes. */
export function cleanAndDedupeCodebookTerms(terms: readonly DecodedTerm[]): readonly DecodedTerm[] {
  const cleaned = terms
    .map((term) => ({
      ...term,
      label: cleanCodebookLabel(term.label),
      norm: normalizeTermComparison(term.label),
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
