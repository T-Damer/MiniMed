import type {
  CompiledDrugForm,
  CompiledDrugRecord,
  CompiledDrugRegimen,
  DrugCodebookDictionary,
  MedicalDocument,
} from '@localmed/contracts';
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { jumpReaderTo } from '@/features/library/document-reader-scroll';
import {
  documentClinicalExtraction,
  type ExtractedInstructionRegimen,
  type ToxicityFinding,
} from '@/features/medication-safety/drug-clinical-extract';
import {
  CONDITION_LABELS,
  type ConditionFinding,
  type ConditionId,
  type ConditionLevel,
  type ConditionMention,
  documentConditions,
  LEVEL_LABELS,
} from '@/features/medication-safety/drug-conditions';
import { lookupPediatricOffLabel } from '@/features/medication-safety/pediatric-off-label';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import { DrugFormModal } from '@/features/medications/codebook/DrugFormModal';
import {
  type DecodedTerm,
  decodeEffects,
  decodeTermRef,
  routeLabelRu,
} from '@/features/medications/codebook/drug-codebook-load';
import {
  buildTradeNameItems,
  conditionLevelToSeverity,
  type DrugTradeNameItem,
  filterCardiacTerms,
  filterOtotoxicTerms,
  formatCodebookSafetyDetail,
  groupDrugForms,
  mergeConditionLevels,
  type OrganSeverity,
  safetyLevelFromCodebook,
} from '@/features/medications/codebook/drug-unified-model';
import type { DrugRelatedProduct } from '@/features/medications/drug-screen';
import {
  type ResolvedMedicationPackagingImage,
  resolveMedicationPackagingImage,
} from '@/features/medications/medication-packaging-images';
import type { MedicationProduct } from '@/features/medications/medication-record';
import { CLINICAL_EFFECT_MANAGEMENT } from '@/features/medications/pharmacology/clinical-effect-management';
import { DrugReceptorFlower } from '@/features/medications/pharmacology/DrugReceptorFlower';
import { DrugUsageSchemaView } from '@/features/medications/pharmacology/DrugUsageSchemaView';
import {
  AFFINITY_TIER_LABELS,
  BBB_LEVEL_LABELS,
  CLINICAL_EFFECT_LEVEL_TEXT,
  CLINICAL_EFFECT_META,
  type ClinicalEffectLevel,
  type DrugClinicalEffectMetric,
  effectiveRegimenBranches,
  sedationActivationBalance,
  splitEffectsByCategory,
} from '@/features/medications/pharmacology/drug-pharmacology-schema';
import { lookupDrugPharmacology } from '@/features/medications/pharmacology/psychotropic-pharmacology';
import { lookupReceptorInfo } from '@/features/medications/pharmacology/receptor-encyclopedia';
import { buildOfficialDocumentHash } from '@/state/document-route';

import '@/features/medications/codebook/drug-unified-screen.css';

type UnifiedModalId =
  | 'indications'
  | 'effects'
  | 'caution'
  | 'adverse'
  | 'redFlags'
  | 'monitoring'
  | 'children'
  | 'receptors'
  | 'schemas'
  | 'pregnancy'
  | 'lactation'
  | 'liver'
  | 'kidney'
  | 'heart'
  | 'ototoxicity'
  | 'elderly'
  | 'driving'
  | 'pk'
  | 'antidote';

type TileTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';

interface UnifiedTile {
  readonly id: UnifiedModalId;
  readonly icon: AppGlyphName;
  readonly label: string;
  readonly value?: string | undefined;
  readonly tone: TileTone;
  readonly dashed?: boolean | undefined;
  readonly ariaLabel: string;
}

const SEVERITY_LABEL: Readonly<Record<OrganSeverity, string>> = {
  danger: 'Противопоказано / высокий риск',
  warn: 'С осторожностью / коррекция',
  ok: 'Допустимо по показаниям',
  neutral: 'Уточните по инструкции',
};

function shortHalfLife(
  psychHalfLife: string | undefined,
  codebookMin?: number,
  codebookMax?: number,
): string | undefined {
  if (psychHalfLife) {
    const match = psychHalfLife.match(/~?\d+(?:[.,–-]\d+)?\s*(?:ч|сут|дн)/iu);
    if (match) return match[0].replace(/\s+/gu, '');
  }
  const v = codebookMax ?? codebookMin;
  return v != null ? `${v}ч` : undefined;
}

function formatRegimenSummary(r: CompiledDrugRegimen): string {
  const parts: string[] = [];
  if (r.dMin != null || r.dMax != null) {
    const dose =
      r.dMin != null && r.dMax != null && r.dMin !== r.dMax
        ? `${r.dMin}–${r.dMax}`
        : `${r.dMin ?? r.dMax}`;
    const unit = r.u ? ` ${r.u}${r.perKg ? '/кг' : ''}` : '';
    parts.push(`${dose}${unit}`);
  }
  if (r.freqMin != null || r.freqMax != null) {
    const freq =
      r.freqMin != null && r.freqMax != null && r.freqMin !== r.freqMax
        ? `${r.freqMin}–${r.freqMax} р/сут`
        : `${r.freqMin ?? r.freqMax} р/сут`;
    parts.push(freq);
  } else if (r.intervalH != null) {
    parts.push(`каждые ${r.intervalH} ч`);
  } else if (r.intervalD != null) {
    parts.push(`раз в ${r.intervalD} дн`);
  }
  if (r.maxDay != null) parts.push(`макс. ${r.maxDay} ${r.u ?? ''}/сут`.trim());
  if (r.durMinD != null || r.durMaxD != null) {
    const dur =
      r.durMinD != null && r.durMaxD != null && r.durMinD !== r.durMaxD
        ? `${r.durMinD}–${r.durMaxD} дн`
        : `${r.durMinD ?? r.durMaxD} дн`;
    parts.push(`курс ${dur}`);
  }
  return parts.join(' · ');
}

function groupMentionsBySection(
  mentions: readonly ConditionMention[],
): readonly { title: string; mentions: readonly ConditionMention[] }[] {
  const groups = new Map<string, ConditionMention[]>();
  for (const mention of mentions) {
    const list = groups.get(mention.sectionTitle) ?? [];
    list.push(mention);
    groups.set(mention.sectionTitle, list);
  }
  return [...groups].map(([title, list]) => ({ title, mentions: list }));
}

function toneForConditionLevel(level: ConditionLevel): TileTone {
  if (level === 'contraindicated') return 'danger';
  if (level === 'caution') return 'warn';
  if (level === 'allowed') return 'ok';
  return 'neutral';
}

function effectMetricTone(metric: DrugClinicalEffectMetric): 'neutral' | 'ok' | 'warn' | 'danger' {
  if (metric.level === 0) return 'neutral';
  const meta = CLINICAL_EFFECT_META[metric.kind];
  if (meta.polarity === 'therapeutic') return 'ok';
  if (meta.polarity === 'neutral') return metric.level >= 3 ? 'warn' : 'neutral';
  return metric.level >= 3 ? 'danger' : metric.level === 2 ? 'warn' : 'neutral';
}

function IntensityBars(props: {
  readonly level: ClinicalEffectLevel;
  readonly tone: 'neutral' | 'ok' | 'warn' | 'danger';
}): JSX.Element {
  return (
    <span class={`drug-uni-bars drug-uni-bars--${props.tone}`} aria-hidden="true">
      <For each={[1, 2, 3] as const}>
        {(step) => (
          <span
            class="drug-uni-bars__cell"
            classList={{ 'drug-uni-bars__cell--filled': props.level >= step }}
          />
        )}
      </For>
    </span>
  );
}

function DecodedTermsBlock(props: {
  readonly items: readonly DecodedTerm[];
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  return (
    <ul class="drug-uni-terms">
      <For each={props.items}>
        {(item) => {
          const targetCode = () => item.icd10 ?? item.icd11?.[0] ?? null;
          const tooltip = () => {
            const parts: string[] = [];
            if (item.icd10) parts.push(`МКБ-10: ${item.icd10}`);
            if (item.icd11?.[0]) parts.push(`МКБ-11: ${item.icd11[0]}`);
            return parts.length > 0 ? parts.join(' · ') : undefined;
          };
          return (
            <li class="drug-uni-terms__item">
              <Show
                when={targetCode()}
                fallback={<span class="drug-uni-terms__text">{item.label}</span>}
              >
                {(code) => (
                  <button
                    type="button"
                    class="drug-uni-terms__link"
                    title={tooltip()}
                    onClick={() => props.onOpenIcd?.(code())}
                  >
                    {item.label}
                  </button>
                )}
              </Show>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

function TradeNameDetailModal(props: {
  readonly item: DrugTradeNameItem | null;
  readonly innName: string;
  readonly fallbackImageUrl?: string | null | undefined;
  readonly onOpenInstruction?: ((product: MedicationProduct) => void) | undefined;
  readonly onClose: () => void;
}): JSX.Element {
  const [packImage, setPackImage] = createSignal<ResolvedMedicationPackagingImage | null>(null);

  createEffect(() => {
    const item = props.item;
    setPackImage(null);
    const ref = item?.product?.imageReference;
    if (!ref) return;
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    void resolveMedicationPackagingImage(ref).then((resolved) => {
      if (!stale) setPackImage(resolved);
    });
  });

  const shownImageUrl = () => packImage()?.url ?? props.fallbackImageUrl ?? null;

  return (
    <OverlayDialog
      open={props.item !== null}
      title={props.item?.name ?? ''}
      subtitle={`Торговое название · МНН: ${props.innName}`}
      onClose={props.onClose}
    >
      <Show when={props.item}>
        {(tn) => (
          <div class="drug-uni-tn-modal" data-testid="drug-tn-modal">
            <div class="drug-uni-tn-modal__hero">
              <Show when={shownImageUrl()}>
                {(url) => (
                  <img
                    src={url()}
                    alt={`Упаковка ${tn().name}`}
                    class="drug-uni-tn-modal__photo"
                    decoding="async"
                  />
                )}
              </Show>
              <div class="drug-uni-tn-modal__facts">
                <Show when={tn().manufacturer || tn().country}>
                  <p class="drug-uni-tn-modal__meta">
                    <Show when={tn().manufacturer}>
                      {(mfg) => <span class="drug-uni-tn-modal__mfg">{mfg()}</span>}
                    </Show>
                    <Show when={tn().country}>
                      {(country) => (
                        <span class="drug-uni-tn-modal__country" title={tn().countryTitle}>
                          {country()}
                        </span>
                      )}
                    </Show>
                  </p>
                </Show>

                <Show
                  when={tn().variantTags.length > 0}
                  fallback={
                    <p class="drug-uni-tn-modal__same">
                      <AppGlyph name="check" class="drug-uni-tn-modal__same-icon" />
                      Стандартная форма МНН {props.innName}
                    </p>
                  }
                >
                  <div class="drug-uni-tn-modal__variants">
                    <span class="drug-uni-tn-modal__label">Отличия от базового МНН:</span>
                    <div class="drug-uni-tn-modal__chips">
                      <For each={tn().variantTags}>
                        {(tag) => (
                          <span class="drug-uni-tn-modal__chip drug-uni-tn-modal__chip--accent">
                            {tag}
                          </span>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>
              </div>
            </div>

            <Show when={tn().forms.length > 0}>
              <section class="drug-uni-modal__section">
                <h3 class="drug-uni-modal__heading">Формы выпуска этого ТН</h3>
                <ul class="drug-uni-tn-modal__chips">
                  <For each={tn().forms}>
                    {(form) => <li class="drug-uni-tn-modal__chip">{form}</li>}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={tn().strengths.length > 0}>
              <section class="drug-uni-modal__section">
                <h3 class="drug-uni-modal__heading">Дозировки</h3>
                <ul class="drug-uni-tn-modal__chips">
                  <For each={tn().strengths}>
                    {(strength) => <li class="drug-uni-tn-modal__chip">{strength}</li>}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={tn().hasDistinctInstruction && tn().product && props.onOpenInstruction}>
              <div class="drug-uni-tn-modal__actions">
                <button
                  type="button"
                  class="ui-button ui-button--primary"
                  onClick={() => {
                    const product = tn().product;
                    props.onClose();
                    if (product) props.onOpenInstruction?.(product);
                  }}
                >
                  <AppGlyph name="book-open" class="drug-uni-tn-modal__btn-icon" />
                  Открыть инструкцию этого ТН
                </button>
              </div>
            </Show>
          </div>
        )}
      </Show>
    </OverlayDialog>
  );
}

/**
 * Unified core Drug First Screen (owner 2026-12-01):
 * 1. Grouped expandable Forms (by dosage-form paragraphs, zero duplication when full doc loads)
 * 2. Trade Names chip block (filters INN-identical names, opens packaging/differences modal)
 * 3. Single unified 7-column circular icon grid combining:
 *    - Core offline drug-codebook (`CompiledDrugRecord`)
 *    - Full official instruction conditions & toxicity extraction (`documentConditions`, `documentClinicalExtraction`)
 *    - Psychiatric pharmacology (`DrugReceptorFlower`, `DrugUsageSchemaView`, dose-dependent effects, intensity meters)
 *    - Clickable Clinical Recommendations (КР) directly inside the «Схемы» modal
 */
export function DrugUnifiedScreen(props: {
  readonly drugName: string;
  readonly inn: string;
  readonly document?: MedicalDocument | undefined;
  readonly compiledDrug?: CompiledDrugRecord | null | undefined;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly fallbackForms?: readonly string[] | undefined;
  readonly relatedProducts?: readonly DrugRelatedProduct[] | undefined;
  readonly highlightedTradeName?: string | null | undefined;
  readonly clinicalMedicationLinks?: readonly ClinicalMedicationLink[] | undefined;
  readonly imageUrl?: string | null | undefined;
  readonly candidates?: readonly (string | null | undefined)[] | undefined;
  readonly onSelectProduct?: ((product: MedicationProduct) => void) | undefined;
  readonly onOpenKr?: ((krId: string, sectionId?: string) => void) | undefined;
  readonly onOpenRecommendation?: ((link: ClinicalMedicationLink) => void) | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
  readonly onCompare?: (() => void) | undefined;
  readonly onInteractions?: (() => void) | undefined;
}): JSX.Element {
  const [formsExpanded, setFormsExpanded] = createSignal(false);
  const [selectedForm, setSelectedForm] = createSignal<CompiledDrugForm | null>(null);
  const [selectedTradeName, setSelectedTradeName] = createSignal<DrugTradeNameItem | null>(null);
  const [allTradeNamesOpen, setAllTradeNamesOpen] = createSignal(false);
  const [openModal, setOpenModal] = createSignal<UnifiedModalId | null>(null);
  const [indicationsTab, setIndicationsTab] = createSignal<'indications' | 'contraindications'>(
    'indications',
  );
  const [expandedReceptor, setExpandedReceptor] = createSignal<string | null>(null);

  // Full instruction safety & clinical extractions (only when full instruction is mounted)
  const instructionDoc = createMemo(() =>
    props.document?.sourceType === 'official_drug_instruction' ? props.document : undefined,
  );
  const instructionConditions = createMemo<readonly ConditionFinding[]>(() => {
    const doc = instructionDoc();
    return doc ? (documentConditions(doc) ?? []) : [];
  });
  const instructionById = createMemo(() => {
    const map = new Map<ConditionId, ConditionFinding>();
    for (const f of instructionConditions()) map.set(f.id, f);
    return map;
  });
  const clinical = createMemo(() => {
    const doc = instructionDoc();
    return doc ? documentClinicalExtraction(doc) : null;
  });
  const offLabel = createMemo(() =>
    lookupPediatricOffLabel(
      props.inn,
      props.compiledDrug?.inn,
      props.highlightedTradeName,
      props.drugName,
    ),
  );

  // Psychiatric pharmacology profile (crossed directly into the unified grid!)
  const psychProfile = createMemo(() => {
    const ordered = [
      props.inn,
      props.compiledDrug?.inn,
      ...(props.candidates ?? []),
      props.drugName,
    ];
    for (const candidate of ordered) {
      const match = lookupDrugPharmacology(candidate);
      if (match) return match;
    }
    return null;
  });

  // Grouped deduplicated dosage forms
  const formGroups = createMemo(() =>
    groupDrugForms(props.compiledDrug?.forms, props.fallbackForms),
  );
  const visibleFormGroups = createMemo(() =>
    formsExpanded() || formGroups().length <= 2 ? formGroups() : formGroups().slice(0, 2),
  );
  const totalFormsCount = createMemo(() =>
    formGroups().reduce((sum, g) => sum + g.items.length, 0),
  );

  // Trade names (INN-identical names filtered out!)
  const tradeNames = createMemo(() =>
    buildTradeNameItems({
      inn: props.inn || props.compiledDrug?.inn || props.drugName,
      compiledDrug: props.compiledDrug,
      relatedProducts: props.relatedProducts,
      highlightedTradeName: props.highlightedTradeName,
      currentDocumentId: props.document?.id,
    }),
  );
  const visibleTradeNames = createMemo(() => tradeNames().slice(0, 3));
  const hiddenTradeNamesCount = createMemo(() => Math.max(0, tradeNames().length - 3));

  // Decoded codebook lists
  const decodeList = (refs: readonly (string | readonly [string, string])[] | undefined) => {
    const d = props.dict;
    if (!d || !refs) return [];
    return refs.map((ref) => decodeTermRef(ref, d));
  };
  const cbEffects = createMemo(() =>
    props.compiledDrug && props.dict ? decodeEffects(props.compiledDrug, props.dict) : [],
  );
  const indications = createMemo(() => decodeList(props.compiledDrug?.indications));
  const contraindications = createMemo(() => decodeList(props.compiledDrug?.contraindications));
  const caution = createMemo(() => decodeList(props.compiledDrug?.caution));
  const adverse = createMemo(() => decodeList(props.compiledDrug?.adverse));
  const redFlags = createMemo(() => decodeList(props.compiledDrug?.redFlags));
  const monitoring = createMemo(() => decodeList(props.compiledDrug?.monitoring));
  const avoidWith = createMemo(() => decodeList(props.compiledDrug?.combinations.avoid));
  const antidotes = createMemo(() => {
    const d = props.dict;
    if (!d || !props.compiledDrug) return [];
    return props.compiledDrug.antidotes.flatMap((id) => {
      const entry = d.ant[id];
      return entry ? [entry] : [];
    });
  });

  // Safety levels merged across full instruction + compiled codebook
  const conditionLevel = (id: ConditionId): ConditionLevel =>
    mergeConditionLevels(
      instructionById().get(id)?.level,
      safetyLevelFromCodebook(props.compiledDrug?.safety, id),
    );

  // Cardiac & ototoxic combined assessments
  const cardiacTerms = createMemo(() => [
    ...filterCardiacTerms(contraindications()),
    ...filterCardiacTerms(redFlags()),
    ...filterCardiacTerms(adverse()),
  ]);
  const qtcMetric = createMemo(() => psychProfile()?.effects.find((e) => e.kind === 'qtc') ?? null);
  const cardiacLevel = createMemo<ConditionLevel>(() => {
    const tox = clinical()?.cardiotoxicity;
    if (tox && tox.mentions.length > 0) return tox.level;
    const qtc = qtcMetric();
    if (qtc && qtc.level >= 3) return 'contraindicated';
    if (qtc && qtc.level >= 1) return 'caution';
    if (filterCardiacTerms(contraindications()).length > 0) return 'contraindicated';
    if (cardiacTerms().length > 0) return 'caution';
    return 'unknown';
  });

  const otoTerms = createMemo(() => [
    ...filterOtotoxicTerms(contraindications()),
    ...filterOtotoxicTerms(redFlags()),
    ...filterOtotoxicTerms(adverse()),
  ]);
  const ototoxicLevel = createMemo<ConditionLevel>(() => {
    const tox = clinical()?.ototoxicity;
    if (tox && tox.mentions.length > 0) return tox.level;
    if (filterOtotoxicTerms(contraindications()).length > 0) return 'contraindicated';
    if (otoTerms().length > 0) return 'caution';
    return 'unknown';
  });

  // Child age pill (`0+`, `6+`, `18+`, etc.)
  const childAgePill = createMemo<string | undefined>(() => {
    const perm = clinical()?.permittedAge;
    if (perm && perm.status !== 'unknown') return perm.badgeLabel;
    const minAge = props.compiledDrug?.children?.minAgeY ?? props.compiledDrug?.safety.minAgeY;
    if (minAge != null) return minAge >= 18 ? '18+' : `${minAge}+`;
    return undefined;
  });

  // Regimens & KR schemas count (ALWAYS available from core!)
  const formRegimensCount = createMemo(() =>
    (props.compiledDrug?.forms ?? []).reduce((sum, f) => sum + f.regimens.length, 0),
  );
  const krCount = createMemo(
    () => (props.compiledDrug?.schemas.length ?? 0) + (props.clinicalMedicationLinks?.length ?? 0),
  );
  const totalSchemasCount = createMemo(() => {
    const profile = psychProfile();
    const psychCount = profile ? effectiveRegimenBranches(profile).length : 0;
    const instCount = clinical()?.regimens.length ?? 0;
    return psychCount + formRegimensCount() + instCount + krCount();
  });

  const receptorTargetsCount = createMemo(() => {
    const psychCount = psychProfile()?.receptors.length ?? 0;
    if (psychCount > 0) return psychCount;
    const targetIds = new Set<string>();
    for (const t of props.compiledDrug?.targets ?? []) targetIds.add(t.r);
    for (const e of cbEffects()) {
      for (const r of e.receptors) targetIds.add(r.id);
    }
    return targetIds.size;
  });

  const effectsCount = createMemo(() => (psychProfile()?.effects.length ?? 0) + cbEffects().length);
  const adverseCount = createMemo(() => {
    const profile = psychProfile();
    const psychAdverse = profile
      ? splitEffectsByCategory(profile.effects).adverse.filter((m) => m.level > 0).length
      : 0;
    return adverse().length + psychAdverse;
  });

  const halfLifeBadge = createMemo(() =>
    shortHalfLife(
      psychProfile()?.pk.halfLife,
      props.compiledDrug?.pk?.tHalfMinH,
      props.compiledDrug?.pk?.tHalfMaxH,
    ),
  );

  // Build the unified 7-column circular icon grid in the user's exact priority order!
  const tiles = createMemo<readonly UnifiedTile[]>(() => {
    const hasPsych = Boolean(psychProfile());
    const hasUnconfEffects = !hasPsych && cbEffects().some((e) => !e.confirmed);
    const hasTaper = (props.compiledDrug?.forms ?? []).some((f) => f.taper);

    // Row 1 (slots 1–7): most urgent clinical facts
    const row1: UnifiedTile[] = [
      {
        id: 'indications',
        icon: 'list-checks',
        label: 'Показания',
        value:
          indications().length > 0
            ? String(indications().length)
            : contraindications().length > 0
              ? `!${contraindications().length}`
              : undefined,
        tone:
          indications().length > 0
            ? 'accent'
            : contraindications().length > 0
              ? 'danger'
              : 'neutral',
        ariaLabel: `Показания (${indications().length}) и противопоказания (${contraindications().length})`,
      },
      {
        id: 'effects',
        icon: 'lightning',
        label: 'Эффекты',
        value: effectsCount() > 0 ? String(effectsCount()) : undefined,
        tone: effectsCount() > 0 ? 'accent' : 'neutral',
        dashed: hasUnconfEffects,
        ariaLabel: `Клинические эффекты (${effectsCount()})`,
      },
      {
        id: 'caution',
        icon: 'warning',
        label: 'Осторожно',
        value: caution().length > 0 ? String(caution().length) : undefined,
        tone: caution().length > 0 ? 'warn' : 'neutral',
        ariaLabel: `С осторожностью (${caution().length})`,
      },
      {
        id: 'adverse',
        icon: 'pill',
        label: 'Побочные',
        value: adverseCount() > 0 ? String(adverseCount()) : undefined,
        tone: adverseCount() > 0 ? 'warn' : 'neutral',
        ariaLabel: `Побочные эффекты (${adverseCount()})`,
      },
      {
        id: 'redFlags',
        icon: 'stop-circle',
        label: 'Отмена',
        value: redFlags().length > 0 ? String(redFlags().length) : hasTaper ? '!' : undefined,
        tone: redFlags().length > 0 ? 'danger' : hasTaper ? 'warn' : 'neutral',
        ariaLabel: `Поводы для отмены (${redFlags().length})`,
      },
      {
        id: 'monitoring',
        icon: 'microscope',
        label: 'Контроль',
        value:
          monitoring().length + avoidWith().length > 0
            ? String(monitoring().length + avoidWith().length)
            : undefined,
        tone: monitoring().length + avoidWith().length > 0 ? 'accent' : 'neutral',
        ariaLabel: `Контроль и несовместимости (${monitoring().length + avoidWith().length})`,
      },
      {
        id: 'children',
        icon: 'baby',
        label: 'Дети',
        value: childAgePill() ?? (offLabel() ? 'off' : undefined),
        tone: toneForConditionLevel(conditionLevel('children')),
        ariaLabel: `Применение у детей: ${LEVEL_LABELS[conditionLevel('children')]}`,
      },
    ];

    // Row 2 (slots 8–14): receptors, schemas (+КР!), pregnancy, lactation, liver, kidney, heart
    const row2: UnifiedTile[] = [
      {
        id: 'receptors',
        icon: 'flower',
        label: 'Рецепторы',
        value: receptorTargetsCount() > 0 ? String(receptorTargetsCount()) : undefined,
        tone: receptorTargetsCount() > 0 ? 'accent' : 'neutral',
        dashed: !hasPsych && (props.compiledDrug?.targets ?? []).some((t) => !t.confirmed),
        ariaLabel: `Влияние на рецепторы (${receptorTargetsCount()})`,
      },
      {
        id: 'schemas',
        icon: 'graph',
        label: 'Схемы',
        value:
          krCount() > 0 ? 'КР' : totalSchemasCount() > 0 ? String(totalSchemasCount()) : undefined,
        tone: totalSchemasCount() > 0 ? 'accent' : 'neutral',
        ariaLabel: `Схемы дозирования и клинические рекомендации (${totalSchemasCount()})`,
      },
      {
        id: 'pregnancy',
        icon: 'pregnant',
        label: 'Беременн.',
        tone: toneForConditionLevel(conditionLevel('pregnancy')),
        ariaLabel: `Беременность: ${LEVEL_LABELS[conditionLevel('pregnancy')]}`,
      },
      {
        id: 'lactation',
        icon: 'drop',
        label: 'ГВ',
        tone: toneForConditionLevel(conditionLevel('lactation')),
        ariaLabel: `Грудное вскармливание: ${LEVEL_LABELS[conditionLevel('lactation')]}`,
      },
      {
        id: 'liver',
        icon: 'liver',
        label: 'Печень',
        tone: toneForConditionLevel(conditionLevel('liver')),
        ariaLabel: `Печень: ${LEVEL_LABELS[conditionLevel('liver')]}`,
      },
      {
        id: 'kidney',
        icon: 'kidney',
        label: 'Почки',
        tone: toneForConditionLevel(conditionLevel('kidney')),
        ariaLabel: `Почки: ${LEVEL_LABELS[conditionLevel('kidney')]}`,
      },
      {
        id: 'heart',
        icon: 'heartbeat',
        label: 'Сердце',
        tone: toneForConditionLevel(cardiacLevel()),
        ariaLabel: `Кардиотоксичность и QTc: ${LEVEL_LABELS[cardiacLevel()]}`,
      },
    ];

    // Row 3 (same 7-col grid): ototoxicity, elderly, driving, PK, antidote
    const row3: UnifiedTile[] = [
      {
        id: 'ototoxicity',
        icon: 'speaker-high',
        label: 'Ототокс.',
        tone: toneForConditionLevel(ototoxicLevel()),
        ariaLabel: `Ототоксичность: ${LEVEL_LABELS[ototoxicLevel()]}`,
      },
      {
        id: 'elderly',
        icon: 'elderly',
        label: 'Пожилые',
        tone: toneForConditionLevel(conditionLevel('elderly')),
        ariaLabel: `Пожилые пациенты: ${LEVEL_LABELS[conditionLevel('elderly')]}`,
      },
      {
        id: 'driving',
        icon: 'steering-wheel',
        label: 'За рулём',
        tone: toneForConditionLevel(conditionLevel('driving')),
        ariaLabel: `Управление транспортом: ${LEVEL_LABELS[conditionLevel('driving')]}`,
      },
      {
        id: 'pk',
        icon: 'clock',
        label: 't½ / ФК',
        value: halfLifeBadge(),
        tone:
          halfLifeBadge() || psychProfile()?.pk || props.compiledDrug?.pk ? 'accent' : 'neutral',
        ariaLabel: `Фармакокинетика${halfLifeBadge() ? `: t½ ${halfLifeBadge()}` : ''}`,
      },
    ];

    if (antidotes().length > 0) {
      row3.push({
        id: 'antidote',
        icon: 'lifebuoy',
        label: 'Антидот',
        value: '!',
        tone: 'danger',
        ariaLabel: `Специфический антидот: ${antidotes()
          .map((a) => a.ru)
          .join(', ')}`,
      });
    }

    return [...row1, ...row2, ...row3];
  });

  const hasAnyDrugData = createMemo(
    () =>
      Boolean(props.compiledDrug) ||
      Boolean(psychProfile()) ||
      instructionConditions().length > 0 ||
      formGroups().length > 0 ||
      tradeNames().length > 0,
  );

  // Organ visual summary strip for modals (instant orientation with icons + severity colors!)
  const organStripItems = createMemo(() => {
    const items: {
      readonly id: UnifiedModalId;
      readonly icon: AppGlyphName;
      readonly label: string;
      readonly severity: OrganSeverity;
    }[] = [
      {
        id: 'pregnancy',
        icon: 'pregnant',
        label: 'Берем.',
        severity: conditionLevelToSeverity(conditionLevel('pregnancy')),
      },
      {
        id: 'lactation',
        icon: 'drop',
        label: 'ГВ',
        severity: conditionLevelToSeverity(conditionLevel('lactation')),
      },
      {
        id: 'children',
        icon: 'baby',
        label: childAgePill() ? `Дети ${childAgePill()}` : 'Дети',
        severity: conditionLevelToSeverity(conditionLevel('children')),
      },
      {
        id: 'liver',
        icon: 'liver',
        label: 'Печень',
        severity: conditionLevelToSeverity(conditionLevel('liver')),
      },
      {
        id: 'kidney',
        icon: 'kidney',
        label: 'Почки',
        severity: conditionLevelToSeverity(conditionLevel('kidney')),
      },
      {
        id: 'heart',
        icon: 'heartbeat',
        label: 'Сердце',
        severity: conditionLevelToSeverity(cardiacLevel()),
      },
      {
        id: 'ototoxicity',
        icon: 'speaker-high',
        label: 'Слух',
        severity: conditionLevelToSeverity(ototoxicLevel()),
      },
    ];
    return items;
  });

  const jumpToAnchor = (anchor: string | null, event: MouseEvent): void => {
    if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    setOpenModal(null);
    jumpReaderTo(() => document.getElementById(anchor), { align: 'start' });
  };

  const modalTitle = (): string => {
    const m = openModal();
    if (!m) return '';
    const map: Readonly<Record<UnifiedModalId, string>> = {
      indications: 'Показания и противопоказания',
      effects: 'Клинические эффекты',
      caution: 'Применять с осторожностью',
      adverse: 'Побочные эффекты',
      redFlags: 'Поводы для отмены и риски',
      monitoring: 'Контроль и несовместимости',
      children: 'Применение у детей',
      receptors: 'Влияние на рецепторы',
      schemas: 'Схемы применения и КР',
      pregnancy: CONDITION_LABELS.pregnancy,
      lactation: CONDITION_LABELS.lactation,
      liver: CONDITION_LABELS.liver,
      kidney: CONDITION_LABELS.kidney,
      heart: 'Сердце и кардиотоксичность',
      ototoxicity: 'Слух и ототоксичность',
      elderly: CONDITION_LABELS.elderly,
      driving: CONDITION_LABELS.driving,
      pk: 'Фармакокинетика',
      antidote: 'Специфический антидот',
    };
    return `${props.drugName} — ${map[m]}`;
  };

  const renderConditionModalBody = (id: ConditionId): JSX.Element => {
    const level = () => conditionLevel(id);
    const severity = () => conditionLevelToSeverity(level());
    const cbDetail = () => formatCodebookSafetyDetail(props.compiledDrug?.safety, id);
    const finding = () => instructionById().get(id) ?? null;
    const isChild = id === 'children';

    return (
      <div class="drug-uni-modal" data-testid={`drug-uni-modal-${id}`}>
        <div class={`drug-uni-severity-banner drug-uni-severity-banner--${severity()}`}>
          <span
            class={`drug-uni-severity-banner__badge drug-uni-severity-banner__badge--${severity()}`}
          >
            <AppGlyph
              name={
                id === 'pregnancy'
                  ? 'pregnant'
                  : id === 'lactation'
                    ? 'drop'
                    : id === 'children'
                      ? 'baby'
                      : id === 'liver'
                        ? 'liver'
                        : id === 'kidney'
                          ? 'kidney'
                          : id === 'elderly'
                            ? 'elderly'
                            : 'steering-wheel'
              }
              class="drug-uni-severity-banner__icon"
            />
          </span>
          <div class="drug-uni-severity-banner__copy">
            <strong class="drug-uni-severity-banner__title">{LEVEL_LABELS[level()]}</strong>
            <Show when={cbDetail() ?? finding()?.summary}>
              {(summary) => <p class="drug-uni-severity-banner__desc">{summary()}</p>}
            </Show>
          </div>
        </div>

        <div class="drug-uni-organ-strip" role="tablist" aria-label="Быстрый переход по органам">
          <For each={organStripItems()}>
            {(organ) => (
              <button
                type="button"
                role="tab"
                class={`drug-uni-organ-pill drug-uni-organ-pill--${organ.severity}`}
                classList={{ 'drug-uni-organ-pill--active': openModal() === organ.id }}
                aria-selected={openModal() === organ.id}
                onClick={() => setOpenModal(organ.id)}
              >
                <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                <span class="drug-uni-organ-pill__label">{organ.label}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={isChild && offLabel()}>
          {(entry) => (
            <section class="drug-uni-modal__section drug-uni-modal__section--warn">
              <h3 class="drug-uni-modal__heading">
                <AppGlyph name="baby" class="drug-uni-modal__heading-icon" />
                Детская практика · off-label ({entry().offLabelAgeRange})
              </h3>
              <p class="drug-uni-modal__text">
                {entry().indication}: {entry().lowDoseRegimen}
              </p>
            </section>
          )}
        </Show>

        <Show when={isChild && (props.compiledDrug?.children?.regimens.length ?? 0) > 0}>
          <section class="drug-uni-modal__section">
            <h3 class="drug-uni-modal__heading">Детские режимы дозирования</h3>
            <ul class="drug-uni-regimen-list">
              <For each={props.compiledDrug?.children?.regimens ?? []}>
                {(reg) => (
                  <li class="drug-uni-regimen-item">
                    <Show when={reg.ind}>
                      <span class="drug-uni-regimen-item__ind">{reg.ind}</span>
                    </Show>
                    <span class="drug-uni-regimen-item__dose">{formatRegimenSummary(reg)}</span>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={(finding()?.mentions.length ?? 0) > 0}>
          <section class="drug-uni-modal__section">
            <h3 class="drug-uni-modal__heading">Из официальной инструкции</h3>
            <For each={groupMentionsBySection(finding()?.mentions ?? [])}>
              {(group) => (
                <div class="drug-uni-excerpt-group">
                  <p class="drug-uni-excerpt-group__title">{group.title}</p>
                  <ul class="drug-uni-excerpt-group__list">
                    <For each={group.mentions}>
                      {(mention) => (
                        <li class="drug-uni-excerpt-group__item">
                          <span class="drug-uni-excerpt-group__text">{mention.text}</span>
                          <Show when={mention.anchor && props.document?.id}>
                            <a
                              class="drug-uni-excerpt-group__jump"
                              href={buildOfficialDocumentHash(
                                props.document?.id ?? '',
                                mention.anchor ?? undefined,
                              )}
                              onClick={(e) => jumpToAnchor(mention.anchor, e)}
                            >
                              Перейти к разделу
                            </a>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </div>
              )}
            </For>
          </section>
        </Show>

        <Show when={!cbDetail() && (finding()?.mentions.length ?? 0) === 0}>
          <p class="drug-uni-modal__empty">
            Подробные ограничения для этой группы появятся после загрузки полного набора инструкций.
          </p>
        </Show>
      </div>
    );
  };

  const renderToxicityModalBody = (kind: 'heart' | 'ototoxicity'): JSX.Element => {
    const level = () => (kind === 'heart' ? cardiacLevel() : ototoxicLevel());
    const severity = () => conditionLevelToSeverity(level());
    const tox: () => ToxicityFinding | null = () =>
      kind === 'heart' ? (clinical()?.cardiotoxicity ?? null) : (clinical()?.ototoxicity ?? null);
    const terms = () => (kind === 'heart' ? cardiacTerms() : otoTerms());

    return (
      <div class="drug-uni-modal" data-testid={`drug-uni-modal-${kind}`}>
        <div class={`drug-uni-severity-banner drug-uni-severity-banner--${severity()}`}>
          <span
            class={`drug-uni-severity-banner__badge drug-uni-severity-banner__badge--${severity()}`}
          >
            <AppGlyph
              name={kind === 'heart' ? 'heartbeat' : 'speaker-high'}
              class="drug-uni-severity-banner__icon"
            />
          </span>
          <div class="drug-uni-severity-banner__copy">
            <strong class="drug-uni-severity-banner__title">{SEVERITY_LABEL[severity()]}</strong>
            <Show when={tox()?.summary}>
              {(s) => <p class="drug-uni-severity-banner__desc">{s()}</p>}
            </Show>
          </div>
        </div>

        <div class="drug-uni-organ-strip" role="tablist" aria-label="Быстрый переход по органам">
          <For each={organStripItems()}>
            {(organ) => (
              <button
                type="button"
                role="tab"
                class={`drug-uni-organ-pill drug-uni-organ-pill--${organ.severity}`}
                classList={{ 'drug-uni-organ-pill--active': openModal() === organ.id }}
                aria-selected={openModal() === organ.id}
                onClick={() => setOpenModal(organ.id)}
              >
                <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                <span class="drug-uni-organ-pill__label">{organ.label}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={kind === 'heart' && qtcMetric()}>
          {(qtc) => (
            <section class="drug-uni-modal__section">
              <div class="drug-uni-metric-row">
                <span class="drug-uni-metric-row__name">Удлинение интервала QTc</span>
                <IntensityBars level={qtc().level} tone={effectMetricTone(qtc())} />
                <span class="drug-uni-metric-row__level">
                  {CLINICAL_EFFECT_LEVEL_TEXT[qtc().level]}
                </span>
              </div>
              <Show when={qtc().note}>
                {(note) => <p class="drug-uni-modal__text">{note()}</p>}
              </Show>
            </section>
          )}
        </Show>

        <Show when={terms().length > 0}>
          <section class="drug-uni-modal__section">
            <h3 class="drug-uni-modal__heading">Отмеченные риски</h3>
            <DecodedTermsBlock items={terms()} onOpenIcd={props.onOpenIcd} />
          </section>
        </Show>

        <Show when={(tox()?.mentions.length ?? 0) > 0}>
          <section class="drug-uni-modal__section">
            <h3 class="drug-uni-modal__heading">Из официальной инструкции</h3>
            <For each={groupMentionsBySection(tox()?.mentions ?? [])}>
              {(group) => (
                <div class="drug-uni-excerpt-group">
                  <p class="drug-uni-excerpt-group__title">{group.title}</p>
                  <ul class="drug-uni-excerpt-group__list">
                    <For each={group.mentions}>
                      {(mention) => (
                        <li class="drug-uni-excerpt-group__item">
                          <span class="drug-uni-excerpt-group__text">{mention.text}</span>
                          <Show when={mention.anchor && props.document?.id}>
                            <a
                              class="drug-uni-excerpt-group__jump"
                              href={buildOfficialDocumentHash(
                                props.document?.id ?? '',
                                mention.anchor ?? undefined,
                              )}
                              onClick={(e) => jumpToAnchor(mention.anchor, e)}
                            >
                              Перейти к разделу
                            </a>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </div>
              )}
            </For>
          </section>
        </Show>

        <Show when={terms().length === 0 && (tox()?.mentions.length ?? 0) === 0 && !qtcMetric()}>
          <p class="drug-uni-modal__empty">
            Специфических указаний по этому органу в кратком справочнике не зафиксировано.
          </p>
        </Show>
      </div>
    );
  };

  return (
    <Show when={hasAnyDrugData()}>
      <section
        class="drug-uni-screen"
        aria-label="Основные сведения о препарате"
        data-testid="drug-unified-screen"
      >
        {/* 4) Unified Expandable Forms grouped by dosage-form paragraphs */}
        <Show when={formGroups().length > 0}>
          <div class="drug-uni-block" data-testid="drug-uni-forms">
            <div class="drug-uni-block__head">
              <span class="drug-uni-block__title">Формы выпуска</span>
              <Show when={formGroups().length > 2}>
                <button
                  type="button"
                  class="drug-uni-block__toggle"
                  aria-expanded={formsExpanded()}
                  onClick={() => setFormsExpanded((v) => !v)}
                >
                  {formsExpanded() ? 'Свернуть' : `Все формы (${totalFormsCount()})`}
                  <AppGlyph
                    name={formsExpanded() ? 'caret-up' : 'caret-down'}
                    class="drug-uni-block__toggle-icon"
                  />
                </button>
              </Show>
            </div>
            <div class="drug-uni-forms__groups">
              <For each={visibleFormGroups()}>
                {(group) => (
                  <div class="drug-uni-forms__paragraph">
                    <span class="drug-uni-forms__cat">{group.title}:</span>
                    <div class="drug-uni-forms__chips">
                      <For each={group.items}>
                        {(item) => (
                          <button
                            type="button"
                            class="drug-uni-form-chip"
                            classList={{ 'drug-uni-form-chip--static': !item.compiled }}
                            disabled={!item.compiled}
                            onClick={() => {
                              if (item.compiled) setSelectedForm(item.compiled);
                            }}
                          >
                            <span class="drug-uni-form-chip__name">{item.label}</span>
                            <Show when={item.variantTag}>
                              {(tag) => <span class="drug-uni-form-chip__variant">{tag()}</span>}
                            </Show>
                            <Show when={item.strengths.length > 0}>
                              <span class="drug-uni-form-chip__strength">
                                {item.strengths.slice(0, 2).join(', ')}
                                {item.strengths.length > 2 ? '…' : ''}
                              </span>
                            </Show>
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>

        {/* 5) Trade Names chip block (2–3 items + clickable «Ещё N ›», opens packaging/differences modal) */}
        <Show when={tradeNames().length > 0}>
          <div class="drug-uni-block" data-testid="drug-uni-trade-names">
            <div class="drug-uni-block__head">
              <span class="drug-uni-block__title">Торговые названия</span>
            </div>
            <div class="drug-uni-tn__row">
              <For each={visibleTradeNames()}>
                {(item) => (
                  <button
                    type="button"
                    class="drug-uni-tn-chip"
                    classList={{ 'drug-uni-tn-chip--highlighted': item.highlighted }}
                    data-testid={item.highlighted ? 'drug-trade-highlighted' : undefined}
                    onClick={() => setSelectedTradeName(item)}
                  >
                    <span class="drug-uni-tn-chip__name">{item.name}</span>
                    <Show when={item.variantTags[0]}>
                      {(tag) => <span class="drug-uni-tn-chip__tag">{tag()}</span>}
                    </Show>
                    <Show when={item.country}>
                      {(country) => <span class="drug-uni-tn-chip__country">{country()}</span>}
                    </Show>
                  </button>
                )}
              </For>
              <Show when={hiddenTradeNamesCount() > 0}>
                <button
                  type="button"
                  class="drug-uni-tn-more"
                  data-testid="drug-uni-tn-more"
                  aria-haspopup="dialog"
                  onClick={() => setAllTradeNamesOpen(true)}
                >
                  <span>Ещё {hiddenTradeNamesCount()}</span>
                  <AppGlyph name="caret-right" class="drug-uni-tn-more__icon" />
                </button>
              </Show>
            </div>
          </div>
        </Show>

        {/* 6) Unified 7-column circular icon grid (Row 1: core clinical, Row 2: receptors/schemas/organs, Row 3+: rest) */}
        <ul
          class="drug-uni-grid"
          aria-label="Быстрый клинический профиль препарата"
          data-testid="drug-uni-grid"
        >
          <For each={tiles()}>
            {(tile) => (
              <li class="drug-uni-grid__cell">
                <button
                  type="button"
                  class="drug-uni-grid__item"
                  data-testid={`drug-tile-${tile.id}`}
                  aria-label={tile.ariaLabel}
                  title={tile.ariaLabel}
                  onClick={() => {
                    if (tile.id === 'indications') {
                      setIndicationsTab(
                        indications().length > 0 ? 'indications' : 'contraindications',
                      );
                    }
                    setOpenModal(tile.id);
                  }}
                >
                  <span
                    class={`drug-uni-grid__badge drug-uni-grid__badge--${tile.tone}`}
                    classList={{ 'drug-uni-grid__badge--dashed': tile.dashed === true }}
                  >
                    <AppGlyph name={tile.icon} class="drug-uni-grid__glyph" />
                    <Show when={tile.value}>
                      {(val) => <span class="drug-uni-grid__val">{val()}</span>}
                    </Show>
                  </span>
                  <span class="drug-uni-grid__label">{tile.label}</span>
                </button>
              </li>
            )}
          </For>
        </ul>

        {/* Form Modal */}
        <DrugFormModal
          open={selectedForm() !== null}
          drugName={props.drugName}
          form={selectedForm()}
          dict={props.dict ?? null}
          imageUrl={props.imageUrl}
          onOpenIcd={props.onOpenIcd}
          onClose={() => setSelectedForm(null)}
        />

        {/* Single Trade-Name Packaging & Differences Modal */}
        <TradeNameDetailModal
          item={selectedTradeName()}
          innName={props.inn || props.compiledDrug?.inn || props.drugName}
          fallbackImageUrl={props.imageUrl}
          onOpenInstruction={props.onSelectProduct}
          onClose={() => setSelectedTradeName(null)}
        />

        {/* All Trade Names Sheet */}
        <OverlayDialog
          open={allTradeNamesOpen()}
          title={`Торговые названия (${tradeNames().length})`}
          subtitle={`МНН: ${props.inn || props.compiledDrug?.inn || props.drugName}`}
          onClose={() => setAllTradeNamesOpen(false)}
        >
          <ul class="drug-uni-tn-list">
            <For each={tradeNames()}>
              {(item) => (
                <li class="drug-uni-tn-list__item">
                  <button
                    type="button"
                    class="drug-uni-tn-list__btn"
                    classList={{ 'drug-uni-tn-list__btn--highlighted': item.highlighted }}
                    onClick={() => {
                      setAllTradeNamesOpen(false);
                      setSelectedTradeName(item);
                    }}
                  >
                    <span class="drug-uni-tn-list__main">
                      <span class="drug-uni-tn-list__name">{item.name}</span>
                      <Show when={item.variantTags.length > 0}>
                        <span class="drug-uni-tn-list__variants">
                          {item.variantTags.join(' · ')}
                        </span>
                      </Show>
                    </span>
                    <Show when={item.country}>
                      {(country) => <span class="drug-uni-tn-list__country">{country()}</span>}
                    </Show>
                    <AppGlyph name="caret-right" class="drug-uni-tn-list__arrow" />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </OverlayDialog>

        {/* Unified Detail Modal */}
        <OverlayDialog
          open={openModal() !== null}
          title={modalTitle()}
          onClose={() => setOpenModal(null)}
        >
          {/* Indications & Contraindications */}
          <Show when={openModal() === 'indications'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-indications">
              <div class="drug-uni-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  class="drug-uni-tabs__btn"
                  classList={{ 'drug-uni-tabs__btn--active': indicationsTab() === 'indications' }}
                  aria-selected={indicationsTab() === 'indications'}
                  onClick={() => setIndicationsTab('indications')}
                >
                  <AppGlyph name="list-checks" class="drug-uni-tabs__icon" />
                  Показания ({indications().length})
                </button>
                <button
                  type="button"
                  role="tab"
                  class="drug-uni-tabs__btn drug-uni-tabs__btn--danger"
                  classList={{
                    'drug-uni-tabs__btn--active': indicationsTab() === 'contraindications',
                  }}
                  aria-selected={indicationsTab() === 'contraindications'}
                  onClick={() => setIndicationsTab('contraindications')}
                >
                  <AppGlyph name="stop-circle" class="drug-uni-tabs__icon" />
                  Противопоказания ({contraindications().length})
                </button>
              </div>

              <div class="drug-uni-organ-strip">
                <For each={organStripItems()}>
                  {(organ) => (
                    <button
                      type="button"
                      class={`drug-uni-organ-pill drug-uni-organ-pill--${organ.severity}`}
                      onClick={() => setOpenModal(organ.id)}
                    >
                      <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                      <span class="drug-uni-organ-pill__label">{organ.label}</span>
                    </button>
                  )}
                </For>
              </div>

              <Show when={indicationsTab() === 'indications'}>
                <Show
                  when={indications().length > 0}
                  fallback={
                    <p class="drug-uni-modal__empty">
                      Краткий список показаний не закодирован — см. полный текст инструкции ниже.
                    </p>
                  }
                >
                  <DecodedTermsBlock items={indications()} onOpenIcd={props.onOpenIcd} />
                </Show>
              </Show>

              <Show when={indicationsTab() === 'contraindications'}>
                <Show
                  when={contraindications().length > 0}
                  fallback={
                    <p class="drug-uni-modal__empty">
                      Противопоказания уточните по органам выше или в полной инструкции.
                    </p>
                  }
                >
                  <DecodedTermsBlock items={contraindications()} onOpenIcd={props.onOpenIcd} />
                </Show>
              </Show>
            </div>
          </Show>

          {/* Effects (crossed with psychiatric clinical effects + codebook effects) */}
          <Show when={openModal() === 'effects'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-effects">
              <Show when={psychProfile()}>
                {(profile) => {
                  const balance = () => sedationActivationBalance(profile().effects);
                  const therapeutic = () =>
                    splitEffectsByCategory(profile().effects).therapeutic.filter(
                      (m) => m.level > 0,
                    );
                  return (
                    <>
                      <div class="drug-uni-severity-banner drug-uni-severity-banner--ok">
                        <span class="drug-uni-severity-banner__badge drug-uni-severity-banner__badge--ok">
                          <AppGlyph name="brain" class="drug-uni-severity-banner__icon" />
                        </span>
                        <div class="drug-uni-severity-banner__copy">
                          <strong class="drug-uni-severity-banner__title">{balance().label}</strong>
                          <p class="drug-uni-severity-banner__desc">
                            Психофармакологический профиль активности
                          </p>
                        </div>
                      </div>
                      <section class="drug-uni-modal__section">
                        <h3 class="drug-uni-modal__heading">Терапевтические и базовые эффекты</h3>
                        <ul class="drug-uni-effects-list">
                          <For each={therapeutic()}>
                            {(metric) => {
                              const meta = CLINICAL_EFFECT_META[metric.kind];
                              const tone = effectMetricTone(metric);
                              return (
                                <li class="drug-uni-effects-list__item">
                                  <div class="drug-uni-metric-row">
                                    <AppGlyph name={meta.glyph} class="drug-uni-metric-row__icon" />
                                    <span class="drug-uni-metric-row__name">{meta.label}</span>
                                    <IntensityBars level={metric.level} tone={tone} />
                                    <span class="drug-uni-metric-row__level">
                                      {CLINICAL_EFFECT_LEVEL_TEXT[metric.level]}
                                    </span>
                                  </div>
                                  <Show when={metric.note}>
                                    {(note) => <p class="drug-uni-modal__note">{note()}</p>}
                                  </Show>
                                </li>
                              );
                            }}
                          </For>
                        </ul>
                      </section>
                    </>
                  );
                }}
              </Show>

              <Show when={cbEffects().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Фармакологические эффекты</h3>
                  <ul class="drug-uni-cb-effects">
                    <For each={cbEffects()}>
                      {(eff) => (
                        <li class="drug-uni-cb-effects__item">
                          <div class="drug-uni-cb-effects__head">
                            <span class="drug-uni-cb-effects__name">{eff.label}</span>
                            <Show when={!eff.confirmed}>
                              <span class="drug-uni-badge drug-uni-badge--dashed">
                                предположительно
                              </span>
                            </Show>
                          </div>
                          <Show when={eff.receptors.length > 0}>
                            <div class="drug-uni-cb-effects__recs">
                              <For each={eff.receptors}>
                                {(r) => (
                                  <span class="drug-uni-rec-chip">
                                    {r.name}
                                    {r.zone ? ` · ${r.zone}` : ''}
                                  </span>
                                )}
                              </For>
                            </div>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>

              <Show when={!psychProfile() && cbEffects().length === 0}>
                <p class="drug-uni-modal__empty">
                  Фармакологические эффекты доступны в полном тексте инструкции.
                </p>
              </Show>
            </div>
          </Show>

          {/* Caution */}
          <Show when={openModal() === 'caution'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-caution">
              <div class="drug-uni-organ-strip">
                <For each={organStripItems()}>
                  {(organ) => (
                    <button
                      type="button"
                      class={`drug-uni-organ-pill drug-uni-organ-pill--${organ.severity}`}
                      onClick={() => setOpenModal(organ.id)}
                    >
                      <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                      <span class="drug-uni-organ-pill__label">{organ.label}</span>
                    </button>
                  )}
                </For>
              </div>
              <Show
                when={caution().length > 0}
                fallback={
                  <p class="drug-uni-modal__empty">
                    Выберите нужный орган выше для подробных ограничений.
                  </p>
                }
              >
                <DecodedTermsBlock items={caution()} onOpenIcd={props.onOpenIcd} />
              </Show>
            </div>
          </Show>

          {/* Adverse (crossed with psychotropic side-effect severity meters!) */}
          <Show when={openModal() === 'adverse'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-adverse">
              <Show when={psychProfile()}>
                {(profile) => {
                  const items = () =>
                    splitEffectsByCategory(profile().effects).adverse.filter((m) => m.level > 0);
                  return (
                    <Show when={items().length > 0}>
                      <section class="drug-uni-modal__section">
                        <h3 class="drug-uni-modal__heading">
                          Профиль нежелательных явлений (выраженность)
                        </h3>
                        <ul class="drug-uni-effects-list">
                          <For each={items()}>
                            {(metric) => {
                              const meta = CLINICAL_EFFECT_META[metric.kind];
                              const tone = effectMetricTone(metric);
                              const mgmt = CLINICAL_EFFECT_MANAGEMENT[metric.kind];
                              return (
                                <li class="drug-uni-effects-list__item">
                                  <div class="drug-uni-metric-row">
                                    <AppGlyph name={meta.glyph} class="drug-uni-metric-row__icon" />
                                    <span class="drug-uni-metric-row__name">{meta.label}</span>
                                    <IntensityBars level={metric.level} tone={tone} />
                                    <span class="drug-uni-metric-row__level">
                                      {CLINICAL_EFFECT_LEVEL_TEXT[metric.level]}
                                    </span>
                                  </div>
                                  <Show when={metric.note ?? mgmt?.monitoring}>
                                    {(tip) => <p class="drug-uni-modal__note">{tip()}</p>}
                                  </Show>
                                </li>
                              );
                            }}
                          </For>
                        </ul>
                      </section>
                    </Show>
                  );
                }}
              </Show>
              <Show when={adverse().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Частые и значимые побочные реакции</h3>
                  <DecodedTermsBlock items={adverse()} onOpenIcd={props.onOpenIcd} />
                </section>
              </Show>
              <Show when={adverseCount() === 0}>
                <p class="drug-uni-modal__empty">
                  Список побочных реакций доступен в полной инструкции препарата.
                </p>
              </Show>
            </div>
          </Show>

          {/* Red Flags / Discontinuation */}
          <Show when={openModal() === 'redFlags'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-redFlags">
              <div class="drug-uni-severity-banner drug-uni-severity-banner--danger">
                <span class="drug-uni-severity-banner__badge drug-uni-severity-banner__badge--danger">
                  <AppGlyph name="stop-circle" class="drug-uni-severity-banner__icon" />
                </span>
                <div class="drug-uni-severity-banner__copy">
                  <strong class="drug-uni-severity-banner__title">
                    Немедленная отмена и синдром отмены
                  </strong>
                  <Show when={(props.compiledDrug?.forms ?? []).some((f) => f.taper)}>
                    <p class="drug-uni-severity-banner__desc">
                      Требуется постепенное снижение дозы (резкая отмена нежелательна).
                    </p>
                  </Show>
                </div>
              </div>
              <Show
                when={redFlags().length > 0}
                fallback={
                  <p class="drug-uni-modal__empty">
                    Специфических красных флагов немедленной отмены в кратком справочнике не
                    отмечено.
                  </p>
                }
              >
                <DecodedTermsBlock items={redFlags()} onOpenIcd={props.onOpenIcd} />
              </Show>
            </div>
          </Show>

          {/* Monitoring & Avoid Combinations */}
          <Show when={openModal() === 'monitoring'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-monitoring">
              <Show when={monitoring().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Лабораторный и клинический контроль</h3>
                  <DecodedTermsBlock items={monitoring()} onOpenIcd={props.onOpenIcd} />
                </section>
              </Show>
              <Show when={avoidWith().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Несовместимые комбинации</h3>
                  <DecodedTermsBlock items={avoidWith()} onOpenIcd={props.onOpenIcd} />
                </section>
              </Show>
              <Show when={props.onInteractions || props.onCompare}>
                <div class="drug-uni-modal__actions">
                  <Show when={props.onInteractions}>
                    <button
                      type="button"
                      class="ui-button ui-button--secondary"
                      onClick={() => {
                        setOpenModal(null);
                        props.onInteractions?.();
                      }}
                    >
                      Проверить взаимодействия
                    </button>
                  </Show>
                  <Show when={props.onCompare}>
                    <button
                      type="button"
                      class="ui-button ui-button--secondary"
                      onClick={() => {
                        setOpenModal(null);
                        props.onCompare?.();
                      }}
                    >
                      Сравнить аналоги
                    </button>
                  </Show>
                </div>
              </Show>
              <Show when={monitoring().length === 0 && avoidWith().length === 0}>
                <p class="drug-uni-modal__empty">
                  Специальных обязательных лабораторных маркеров контроля не выделено.
                </p>
              </Show>
            </div>
          </Show>

          {/* Receptors (crossed: interactive DrugReceptorFlower + DoseDependent + Codebook targets!) */}
          <Show when={openModal() === 'receptors'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-receptors">
              <Show when={psychProfile()}>
                {(profile) => (
                  <>
                    <DrugReceptorFlower profile={profile()} drugName={props.drugName} />
                    <Show when={(profile().doseDependentEffects?.length ?? 0) > 0}>
                      <section class="drug-uni-modal__section">
                        <h3 class="drug-uni-modal__heading">
                          <AppGlyph
                            name="sliders-horizontal"
                            class="drug-uni-modal__heading-icon"
                          />
                          Дозозависимые эффекты
                        </h3>
                        <ol class="drug-uni-dose-list">
                          <For each={profile().doseDependentEffects ?? []}>
                            {(tier) => (
                              <li class="drug-uni-dose-list__item">
                                <div class="drug-uni-dose-list__top">
                                  <span class="drug-uni-dose-list__range">{tier.doseRange}</span>
                                  <span class="drug-uni-dose-list__targets">{tier.targets}</span>
                                </div>
                                <p class="drug-uni-modal__text">{tier.clinicalEffect}</p>
                              </li>
                            )}
                          </For>
                        </ol>
                      </section>
                    </Show>
                    <section class="drug-uni-modal__section">
                      <h3 class="drug-uni-modal__heading">Сродство к рецепторам</h3>
                      <ul class="drug-uni-rec-table">
                        <For each={profile().receptors}>
                          {(rec) => {
                            const info = lookupReceptorInfo(rec.receptor);
                            const isOpen = () => expandedReceptor() === rec.receptor;
                            return (
                              <li class="drug-uni-rec-table__item">
                                <button
                                  type="button"
                                  class="drug-uni-rec-table__row"
                                  onClick={() =>
                                    setExpandedReceptor((cur) =>
                                      cur === rec.receptor ? null : rec.receptor,
                                    )
                                  }
                                >
                                  <span class="drug-uni-rec-table__name">{rec.receptor}</span>
                                  <span class="drug-uni-rec-table__tier">
                                    {AFFINITY_TIER_LABELS[rec.affinity]}
                                  </span>
                                  <span class="drug-uni-rec-table__action">{rec.action}</span>
                                </button>
                                <Show when={isOpen() && info}>
                                  {(meta) => (
                                    <p class="drug-uni-modal__note">
                                      {meta().fullName} — {meta().mechanism}
                                    </p>
                                  )}
                                </Show>
                              </li>
                            );
                          }}
                        </For>
                      </ul>
                    </section>
                  </>
                )}
              </Show>

              <Show when={!psychProfile() && (props.compiledDrug?.targets.length ?? 0) > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Молекулярные мишени</h3>
                  <ul class="drug-uni-rec-table">
                    <For each={props.compiledDrug?.targets ?? []}>
                      {(t) => {
                        const rec = () => props.dict?.rec[t.r];
                        return (
                          <li class="drug-uni-rec-table__item">
                            <div class="drug-uni-rec-table__row">
                              <span class="drug-uni-rec-table__name">{rec()?.name ?? t.r}</span>
                              <span class="drug-uni-rec-table__action">{t.action}</span>
                              <Show when={!t.confirmed}>
                                <span class="drug-uni-badge drug-uni-badge--dashed">
                                  предположительно
                                </span>
                              </Show>
                            </div>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </section>
              </Show>

              <Show when={!psychProfile() && cbEffects().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Связанные эффекты и рецепторы</h3>
                  <ul class="drug-uni-cb-effects">
                    <For each={cbEffects()}>
                      {(eff) => (
                        <li class="drug-uni-cb-effects__item">
                          <div class="drug-uni-cb-effects__head">
                            <span class="drug-uni-cb-effects__name">{eff.label}</span>
                            <Show when={!eff.confirmed}>
                              <span class="drug-uni-badge drug-uni-badge--dashed">
                                предположительно
                              </span>
                            </Show>
                          </div>
                          <Show when={eff.receptors.length > 0}>
                            <div class="drug-uni-cb-effects__recs">
                              <For each={eff.receptors}>
                                {(r) => <span class="drug-uni-rec-chip">{r.name}</span>}
                              </For>
                            </div>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>

              <Show when={receptorTargetsCount() === 0}>
                <p class="drug-uni-modal__empty">
                  Рецепторный профиль для этого препарата пока не детализирован.
                </p>
              </Show>
            </div>
          </Show>

          {/* Schemas + Clickable Clinical Recommendations (КР) */}
          <Show when={openModal() === 'schemas'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-schemas">
              {/* Clickable Clinical Recommendations right inside «Схемы»! */}
              <Show when={krCount() > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">
                    <AppGlyph name="book-open" class="drug-uni-modal__heading-icon" />
                    Клинические рекомендации (КР)
                  </h3>
                  <ul class="drug-uni-kr-list">
                    <For each={props.compiledDrug?.schemas ?? []}>
                      {(schema) => (
                        <li class="drug-uni-kr-list__item">
                          <button
                            type="button"
                            class="drug-uni-kr-btn"
                            onClick={() => {
                              setOpenModal(null);
                              props.onOpenKr?.(schema.krId, schema.sectionId);
                            }}
                          >
                            <span class="drug-uni-kr-btn__copy">
                              <span class="drug-uni-kr-btn__title">{schema.krTitle}</span>
                              <Show when={schema.line || schema.offLabel}>
                                <span class="drug-uni-kr-btn__meta">
                                  {schema.line ? `Линия: ${schema.line}` : ''}
                                  {schema.offLabel ? ' · off-label' : ''}
                                </span>
                              </Show>
                            </span>
                            <AppGlyph name="arrow-up-right" class="drug-uni-kr-btn__icon" />
                          </button>
                        </li>
                      )}
                    </For>
                    <For each={props.clinicalMedicationLinks ?? []}>
                      {(link) => (
                        <li class="drug-uni-kr-list__item">
                          <button
                            type="button"
                            class="drug-uni-kr-btn"
                            onClick={() => {
                              setOpenModal(null);
                              props.onOpenRecommendation?.(link);
                            }}
                          >
                            <span class="drug-uni-kr-btn__copy">
                              <span class="drug-uni-kr-btn__title">{link.recommendationTitle}</span>
                              <Show when={link.evidenceQuote}>
                                <span class="drug-uni-kr-btn__meta">{link.evidenceQuote}</span>
                              </Show>
                            </span>
                            <AppGlyph name="arrow-up-right" class="drug-uni-kr-btn__icon" />
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>

              {/* Psychiatric interactive usage schema (titration, target, max, maintenance) */}
              <Show when={psychProfile()}>
                {(profile) => (
                  <section class="drug-uni-modal__section">
                    <DrugUsageSchemaView
                      profile={profile()}
                      clinicalLinks={props.clinicalMedicationLinks}
                      onOpenRecommendation={(link) => {
                        setOpenModal(null);
                        props.onOpenRecommendation?.(link);
                      }}
                    />
                  </section>
                )}
              </Show>

              {/* Codebook form-level dosing regimens */}
              <Show when={formRegimensCount() > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Схемы дозирования по формам</h3>
                  <For
                    each={(props.compiledDrug?.forms ?? []).filter((f) => f.regimens.length > 0)}
                  >
                    {(form) => (
                      <div class="drug-uni-schema-group">
                        <div class="drug-uni-schema-group__head">
                          <span class="drug-uni-schema-group__title">{form.form}</span>
                          <span class="drug-uni-schema-group__route">
                            {routeLabelRu(form.route)}
                          </span>
                        </div>
                        <ul class="drug-uni-regimen-list">
                          <For each={form.regimens}>
                            {(reg) => (
                              <li class="drug-uni-regimen-item">
                                <Show when={reg.ind}>
                                  <span class="drug-uni-regimen-item__ind">{reg.ind}</span>
                                </Show>
                                <span class="drug-uni-regimen-item__dose">
                                  {formatRegimenSummary(reg)}
                                </span>
                              </li>
                            )}
                          </For>
                        </ul>
                      </div>
                    )}
                  </For>
                </section>
              </Show>

              {/* Full-instruction extracted regimens */}
              <Show when={(clinical()?.regimens.length ?? 0) > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Режимы из официальной инструкции</h3>
                  <ul class="drug-uni-regimen-list">
                    <For each={clinical()?.regimens ?? []}>
                      {(reg: ExtractedInstructionRegimen) => (
                        <li class="drug-uni-regimen-item">
                          <span class="drug-uni-regimen-item__ind">
                            {reg.cohortLabel}
                            {reg.route ? ` · ${reg.route}` : ''}
                          </span>
                          <span class="drug-uni-regimen-item__dose">{reg.text}</span>
                          <Show when={reg.anchor && props.document?.id}>
                            <a
                              class="drug-uni-excerpt-group__jump"
                              href={buildOfficialDocumentHash(
                                props.document?.id ?? '',
                                reg.anchor ?? undefined,
                              )}
                              onClick={(e) => jumpToAnchor(reg.anchor, e)}
                            >
                              Перейти к разделу
                            </a>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>

              <Show when={totalSchemasCount() === 0}>
                <p class="drug-uni-modal__empty">
                  Схемы дозирования появятся после загрузки набора инструкций препарата.
                </p>
              </Show>
            </div>
          </Show>

          {/* Organ & Safety Condition Modals */}
          <Show when={openModal() === 'children'}>{renderConditionModalBody('children')}</Show>
          <Show when={openModal() === 'pregnancy'}>{renderConditionModalBody('pregnancy')}</Show>
          <Show when={openModal() === 'lactation'}>{renderConditionModalBody('lactation')}</Show>
          <Show when={openModal() === 'liver'}>{renderConditionModalBody('liver')}</Show>
          <Show when={openModal() === 'kidney'}>{renderConditionModalBody('kidney')}</Show>
          <Show when={openModal() === 'elderly'}>{renderConditionModalBody('elderly')}</Show>
          <Show when={openModal() === 'driving'}>{renderConditionModalBody('driving')}</Show>

          {/* Heart & Ototoxicity Modals */}
          <Show when={openModal() === 'heart'}>{renderToxicityModalBody('heart')}</Show>
          <Show when={openModal() === 'ototoxicity'}>{renderToxicityModalBody('ototoxicity')}</Show>

          {/* Pharmacokinetics */}
          <Show when={openModal() === 'pk'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-pk">
              <Show when={psychProfile()?.pk}>
                {(pk) => (
                  <dl class="drug-uni-pk-grid">
                    <div class="drug-uni-pk-card">
                      <dt class="drug-uni-pk-card__label">Период полувыведения (t½)</dt>
                      <dd class="drug-uni-pk-card__val">{pk().halfLife}</dd>
                    </div>
                    <Show when={pk().activeMetabolites}>
                      {(met) => (
                        <div class="drug-uni-pk-card">
                          <dt class="drug-uni-pk-card__label">Активные метаболиты</dt>
                          <dd class="drug-uni-pk-card__val">{met()}</dd>
                        </div>
                      )}
                    </Show>
                    <Show when={pk().bbb}>
                      {(bbb) => (
                        <div class="drug-uni-pk-card">
                          <dt class="drug-uni-pk-card__label">Проникновение через ГЭБ</dt>
                          <dd class="drug-uni-pk-card__val">{BBB_LEVEL_LABELS[bbb().level]}</dd>
                        </div>
                      )}
                    </Show>
                    <Show when={pk().metabolism}>
                      {(met) => (
                        <div class="drug-uni-pk-card">
                          <dt class="drug-uni-pk-card__label">Метаболизм</dt>
                          <dd class="drug-uni-pk-card__val">{met()}</dd>
                        </div>
                      )}
                    </Show>
                    <Show when={pk().tmax}>
                      {(tmax) => (
                        <div class="drug-uni-pk-card">
                          <dt class="drug-uni-pk-card__label">Время Cmax (Tmax)</dt>
                          <dd class="drug-uni-pk-card__val">{tmax()}</dd>
                        </div>
                      )}
                    </Show>
                    <Show when={pk().steadyState}>
                      {(ss) => (
                        <div class="drug-uni-pk-card">
                          <dt class="drug-uni-pk-card__label">Равновесная концентрация</dt>
                          <dd class="drug-uni-pk-card__val">{ss()}</dd>
                        </div>
                      )}
                    </Show>
                  </dl>
                )}
              </Show>
              <Show when={!psychProfile()?.pk && props.compiledDrug?.pk}>
                {(pk) => (
                  <dl class="drug-uni-pk-grid">
                    <Show when={pk().tHalfMinH != null || pk().tHalfMaxH != null}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Период полувыведения (t½)</dt>
                        <dd class="drug-uni-pk-card__val">
                          {pk().tHalfMinH != null &&
                          pk().tHalfMaxH != null &&
                          pk().tHalfMinH !== pk().tHalfMaxH
                            ? `${pk().tHalfMinH}–${pk().tHalfMaxH} ч`
                            : `${pk().tHalfMinH ?? pk().tHalfMaxH} ч`}
                        </dd>
                      </div>
                    </Show>
                    <Show when={pk().tmaxMinH != null || pk().tmaxMaxH != null}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Время достижения Cmax</dt>
                        <dd class="drug-uni-pk-card__val">
                          {pk().tmaxMinH != null &&
                          pk().tmaxMaxH != null &&
                          pk().tmaxMinH !== pk().tmaxMaxH
                            ? `${pk().tmaxMinH}–${pk().tmaxMaxH} ч`
                            : `${pk().tmaxMinH ?? pk().tmaxMaxH} ч`}
                        </dd>
                      </div>
                    </Show>
                    <Show when={pk().bioavailPct != null}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Биодоступность (F)</dt>
                        <dd class="drug-uni-pk-card__val">{pk().bioavailPct}%</dd>
                      </div>
                    </Show>
                    <Show when={pk().proteinBindPct != null}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Связь с белками плазмы</dt>
                        <dd class="drug-uni-pk-card__val">{pk().proteinBindPct}%</dd>
                      </div>
                    </Show>
                    <Show when={pk().renalExcrPct != null}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Почечная экскреция</dt>
                        <dd class="drug-uni-pk-card__val">{pk().renalExcrPct}%</dd>
                      </div>
                    </Show>
                    <Show when={(pk().cyp?.length ?? 0) > 0}>
                      <div class="drug-uni-pk-card">
                        <dt class="drug-uni-pk-card__label">Метаболизм (CYP)</dt>
                        <dd class="drug-uni-pk-card__val">{pk().cyp?.join(', ')}</dd>
                      </div>
                    </Show>
                  </dl>
                )}
              </Show>
              <Show when={!psychProfile()?.pk && !props.compiledDrug?.pk}>
                <p class="drug-uni-modal__empty">
                  Фармакокинетические параметры доступны в полной инструкции препарата.
                </p>
              </Show>
            </div>
          </Show>

          {/* Antidote */}
          <Show when={openModal() === 'antidote'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-antidote">
              <div class="drug-uni-severity-banner drug-uni-severity-banner--danger">
                <span class="drug-uni-severity-banner__badge drug-uni-severity-banner__badge--danger">
                  <AppGlyph name="lifebuoy" class="drug-uni-severity-banner__icon" />
                </span>
                <div class="drug-uni-severity-banner__copy">
                  <strong class="drug-uni-severity-banner__title">Специфический антидот</strong>
                  <p class="drug-uni-severity-banner__desc">
                    {antidotes()
                      .map((a) => (a.inn ? `${a.ru} (${a.inn})` : a.ru))
                      .join(', ')}
                  </p>
                </div>
              </div>
            </div>
          </Show>
        </OverlayDialog>
      </section>
    </Show>
  );
}
