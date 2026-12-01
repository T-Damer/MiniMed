import type { CompiledDrugForm, CompiledDrugRecord, CompiledDrugSafety } from '@localmed/contracts';

import type { ConditionId, ConditionLevel } from '@/features/medication-safety/drug-conditions';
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
