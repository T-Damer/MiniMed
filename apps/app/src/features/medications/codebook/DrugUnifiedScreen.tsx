import type {
  CompiledDrugForm,
  CompiledDrugRecord,
  CompiledDrugRegimen,
  DrugCodebookDictionary,
  MedicalDocument,
} from '@localmed/contracts';
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { HelpSources } from '@/components/HelpSources';
import { OverlayDialog } from '@/components/OverlayDialog';
import { loadAtcDirectoryEntries } from '@/features/drug-comparison/comparison-atc-directory';
import {
  DrugInteractionReference,
  DrugInteractionReferenceButton,
} from '@/features/drug-interactions/InteractionFindings';
import { drugInteractionBriefs } from '@/features/drug-interactions/interaction-briefs';
import { jumpReaderTo } from '@/features/library/document-reader-scroll';
import { formatCompactMinAgeYears } from '@/features/medication-safety/age-limits';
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
import { AtcCodeSheet } from '@/features/medications/AtcCodeSheet';
import { loadAtcNames } from '@/features/medications/atc-names';
import { atcCodeFromText } from '@/features/medications/atc-text-links';
import type { ClinicalMedicationLink } from '@/features/medications/clinical-medication-links';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { briefInstructionSections } from '@/features/medications/codebook/brief-instruction';
import { ConditionTermPopover } from '@/features/medications/codebook/ConditionTermPopover';
import { DrugFormModal } from '@/features/medications/codebook/DrugFormModal';
import {
  type DecodedTerm,
  decodeEffects,
  decodeTermRef,
  peekDrugCodebook,
  routeLabelRu,
} from '@/features/medications/codebook/drug-codebook-load';
import {
  type AvoidCombinationClass,
  type AvoidCombinationDrug,
  buildTradeNameItems,
  type ChipRowClampResult,
  type ClinicalSectionItem,
  type ConditionTermContextKind,
  cleanAndDedupeCodebookTerms,
  computeChipRowClamp,
  conditionLevelToSeverity,
  type DrugTradeNameItem,
  describeConditionContext,
  extractInstructionListItems,
  filterCardiacTerms,
  filterConditionTerms,
  filterOtotoxicTerms,
  findDocumentSectionAnchor,
  findParentSectionAnchor,
  formatCodebookSafetyDetail,
  formatReceptorAction,
  groupDrugForms,
  localizeRegimenIndication,
  type MatchedKrRef,
  matchKrLinksForIndication,
  mergeConditionLevels,
  normalizeDrugNameKey,
  type OrganSeverity,
  previewClinicalItemText,
  type ResolvedAvoidCombination,
  resolveAvoidCombinations,
  safetyLevelFromCodebook,
  usableBriefText,
} from '@/features/medications/codebook/drug-unified-model';
import { PediatricDrugFacts } from '@/features/medications/codebook/PediatricDrugFacts';
import { lookupPediatricDrug } from '@/features/medications/codebook/pediatric-guide';
import type { DrugAtcCode, DrugRelatedProduct } from '@/features/medications/drug-screen';
import { openMedicationCatalogSearch } from '@/features/medications/medication-navigation';
import {
  type ResolvedMedicationPackagingImage,
  resolveMedicationPackagingImage,
} from '@/features/medications/medication-packaging-images';
import type { MedicationProduct } from '@/features/medications/medication-record';
import { lookupAntiseizureProfile } from '@/features/medications/pharmacology/antiseizure-targets';
import {
  ClinicalTermText,
  KiHintBadge,
} from '@/features/medications/pharmacology/ClinicalTermText';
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
import { ReceptorReference } from '@/features/medications/pharmacology/ReceptorReference';
import { lookupReceptorInfo } from '@/features/medications/pharmacology/receptor-encyclopedia';
import {
  reviewedPharmacology,
  targetEffectRows,
} from '@/features/medications/pharmacology/target-effects';
import { pluralRu } from '@/i18n/labels';
import { openDocumentOverlay } from '@/state/document-navigation';
import { buildOfficialDocumentHash } from '@/state/document-route';
import { afterLayersClosed } from '@/state/history-layer';

import '@/features/medications/codebook/drug-unified-screen.css';

type UnifiedModalId =
  | 'indications'
  | 'effects'
  | 'doseEffects'
  | 'caution'
  | 'adverse'
  | 'redFlags'
  | 'monitoring'
  | 'combinations'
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
  readonly hasData: boolean;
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

function ClinicalItemsBlock(props: {
  readonly kind: 'indications' | 'contraindications';
  readonly items: readonly ClinicalSectionItem[];
  readonly drugName: string;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly documentId?: string | undefined;
  readonly matchedKrs?: ReadonlyMap<ClinicalSectionItem, readonly MatchedKrRef[]> | undefined;
  readonly onJumpAnchor: (anchor: string | null, event: MouseEvent) => void;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
  readonly onOpenKr?: ((krId: string, sectionId?: string) => void) | undefined;
  readonly onOpenRecommendation?: ((link: ClinicalMedicationLink) => void) | undefined;
}): JSX.Element {
  const [expandedKeys, setExpandedKeys] = createSignal<ReadonlySet<number>>(new Set());
  const toggleExpanded = (index: number): void => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };
  const isContra = () => props.kind === 'contraindications';

  return (
    <ul class="drug-uni-clinical-list">
      <For each={props.items}>
        {(item, index) => {
          const preview = () => previewClinicalItemText(item.text);
          const isLong = () => preview().folded;
          const expanded = () => expandedKeys().has(index());
          const shownText = () => (isLong() && !expanded() ? preview().preview : item.text);
          const icdCode = () => item.icd10 ?? item.icd11?.[0] ?? null;
          const matchedKrs = () => props.matchedKrs?.get(item) ?? [];
          const hasLinks = () =>
            Boolean((item.anchor && props.documentId) || icdCode() || matchedKrs().length > 0);

          return (
            <li
              class="drug-uni-clinical-item"
              classList={{
                'drug-uni-clinical-item--danger': isContra(),
                'drug-uni-clinical-item--expandable': isLong(),
                'drug-uni-clinical-item--expanded': isLong() && expanded(),
              }}
            >
              <div class="drug-uni-clinical-item__body">
                <Show
                  when={isLong()}
                  fallback={<p class="drug-uni-clinical-item__text">{shownText()}</p>}
                >
                  <button
                    type="button"
                    class="drug-uni-clinical-item__toggle"
                    aria-expanded={expanded()}
                    onClick={() => toggleExpanded(index())}
                  >
                    <span class="drug-uni-clinical-item__text">{shownText()}</span>
                    <span class="drug-uni-clinical-item__more">
                      {expanded() ? 'Свернуть' : 'Показать ещё'}
                    </span>
                  </button>
                </Show>
                <Show when={hasLinks()}>
                  <div class="drug-uni-clinical-item__links">
                    <Show when={item.anchor && props.documentId}>
                      <a
                        class="drug-uni-clinical-link drug-uni-clinical-link--instruction"
                        href={buildOfficialDocumentHash(
                          props.documentId ?? '',
                          item.anchor ?? undefined,
                        )}
                        onClick={(e) => props.onJumpAnchor(item.anchor, e)}
                      >
                        <AppGlyph name="book-open" class="drug-uni-clinical-link__icon" />
                        Инструкция
                      </a>
                    </Show>
                    <For each={matchedKrs()}>
                      {(kr) => (
                        <button
                          type="button"
                          class="drug-uni-clinical-link drug-uni-clinical-link--kr"
                          title={kr.title}
                          onClick={() => {
                            if (kr.link && props.onOpenRecommendation) {
                              props.onOpenRecommendation(kr.link);
                            } else {
                              props.onOpenKr?.(kr.id, kr.sectionId);
                            }
                          }}
                        >
                          <AppGlyph name="file-text" class="drug-uni-clinical-link__icon" />
                          <span class="drug-uni-clinical-link__text">КР: {kr.title}</span>
                        </button>
                      )}
                    </For>
                    <Show when={icdCode()}>
                      {(code) => (
                        <ConditionTermPopover
                          term={{
                            code: code(),
                            label: item.text,
                            icd10: item.icd10,
                            icd11: item.icd11,
                          }}
                          dict={props.dict}
                          drugName={props.drugName}
                          contextKind={props.kind}
                          triggerClass="drug-uni-clinical-link drug-uni-clinical-link--icd"
                          triggerTitle={[
                            item.icd10 ? `МКБ-10: ${item.icd10}` : null,
                            item.icd11?.[0] ? `МКБ-11: ${item.icd11[0]}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          onOpenIcd={props.onOpenIcd}
                        >
                          {code()}
                        </ConditionTermPopover>
                      )}
                    </Show>
                  </div>
                </Show>
              </div>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

function DecodedTermsBlock(props: {
  readonly items: readonly DecodedTerm[];
  readonly drugName: string;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly contextKind: ConditionTermContextKind;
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
                fallback={<BriefLinkedText text={item.label} class="drug-uni-terms__text" />}
              >
                <ConditionTermPopover
                  term={item}
                  dict={props.dict}
                  drugName={props.drugName}
                  contextKind={props.contextKind}
                  triggerClass="drug-uni-terms__link"
                  triggerTitle={tooltip()}
                  onOpenIcd={props.onOpenIcd}
                >
                  {item.label}
                </ConditionTermPopover>
              </Show>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

const AVOID_CLASS_DRUG_FOLD_LIMIT = 6;
const AVOID_CLASS_DRUG_MIN_HIDDEN = 3;

function mergeUniqueDrugs(
  primary: readonly AvoidCombinationDrug[],
  secondary: readonly AvoidCombinationDrug[],
): readonly AvoidCombinationDrug[] {
  const byKey = new Map<string, AvoidCombinationDrug>();
  for (const drug of primary) byKey.set(normalizeDrugNameKey(drug.inn), drug);
  for (const drug of secondary) {
    const k = normalizeDrugNameKey(drug.inn);
    if (!byKey.has(k)) byKey.set(k, drug);
  }
  return [...byKey.values()];
}

function AvoidClassDrugList(props: {
  readonly drugs: readonly AvoidCombinationDrug[];
  readonly unmatchedMentions?: readonly string[] | undefined;
  readonly onOpenDrug: (drug: AvoidCombinationDrug) => void;
}): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const totalCount = () => props.drugs.length + (props.unmatchedMentions?.length ?? 0);
  const canFold = () =>
    props.drugs.length - AVOID_CLASS_DRUG_FOLD_LIMIT >= AVOID_CLASS_DRUG_MIN_HIDDEN;
  const shownDrugs = () =>
    canFold() && !expanded() ? props.drugs.slice(0, AVOID_CLASS_DRUG_FOLD_LIMIT) : props.drugs;
  const hiddenCount = () => Math.max(0, props.drugs.length - shownDrugs().length);

  return (
    <Show when={totalCount() > 0}>
      <div class="drug-uni-avoid__drugs">
        <For each={shownDrugs()}>
          {(drug) => (
            <button
              type="button"
              class="drug-uni-avoid-drug"
              data-testid={`drug-avoid-drug-${drug.slug}`}
              onClick={() => props.onOpenDrug(drug)}
            >
              <AppGlyph name="pill" class="drug-uni-avoid-drug__icon" />
              <span class="drug-uni-avoid-drug__name">{drug.inn}</span>
            </button>
          )}
        </For>
        <For each={expanded() || !canFold() ? (props.unmatchedMentions ?? []) : []}>
          {(label) => (
            <span class="drug-uni-avoid-drug drug-uni-avoid-drug--plain">
              <span class="drug-uni-avoid-drug__name">{label}</span>
            </span>
          )}
        </For>
        <Show when={canFold()}>
          <button
            type="button"
            class="drug-uni-avoid__more"
            aria-expanded={expanded()}
            onClick={() => setExpanded((v) => !v)}
          >
            <span>
              {expanded()
                ? 'Свернуть'
                : `Показать ещё ${hiddenCount()} ${pluralRu(hiddenCount(), 'препарат', 'препарата', 'препаратов')}`}
            </span>
            <AppGlyph
              name={expanded() ? 'caret-up' : 'caret-down'}
              class="drug-uni-avoid__more-icon"
            />
          </button>
        </Show>
      </div>
    </Show>
  );
}

function AvoidCombinationsBlock(props: {
  readonly items: readonly ResolvedAvoidCombination[];
  readonly drugName: string;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly onOpenAtcClass: (code: string) => void;
  readonly onOpenDrug: (drug: AvoidCombinationDrug) => void;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const [expandedClasses, setExpandedClasses] = createSignal<ReadonlySet<string>>(new Set());
  const toggleClass = (key: string): void => {
    setExpandedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <ul class="drug-uni-avoid-list" data-testid="drug-uni-avoid-list">
      <For each={props.items}>
        {(item) => {
          const isPureCondition = () =>
            Boolean(
              item.conditionTerm &&
                item.classes.length === 0 &&
                item.drugs.length === 0 &&
                item.unmatchedMentions.length === 0,
            );

          const singleClass = (): AvoidCombinationClass | null =>
            item.classes.length === 1 ? (item.classes[0] ?? null) : null;

          const singleClassDrugs = createMemo(() => {
            const cls = singleClass();
            if (!cls) return [];
            return mergeUniqueDrugs(item.drugs, cls.drugs);
          });

          return (
            <li class="drug-uni-avoid-card" data-testid="drug-uni-avoid-item">
              <Show
                when={!isPureCondition()}
                fallback={
                  <Show when={item.conditionTerm}>
                    {(cond) => (
                      <div class="drug-uni-avoid-card__cond-row">
                        <ConditionTermPopover
                          term={cond()}
                          dict={props.dict}
                          drugName={props.drugName}
                          contextKind="avoid"
                          triggerClass="drug-uni-terms__link"
                          onOpenIcd={props.onOpenIcd}
                        >
                          {cond().label}
                        </ConditionTermPopover>
                        <Show when={cond().icd10}>
                          {(icd) => (
                            <span class="drug-uni-avoid-card__icd-tag">МКБ-10: {icd()}</span>
                          )}
                        </Show>
                      </div>
                    )}
                  </Show>
                }
              >
                <div class="drug-uni-avoid-card__head">
                  <span class="drug-uni-avoid-card__title">{item.title}</span>
                  <Show when={item.conditionTerm}>
                    {(cond) => (
                      <ConditionTermPopover
                        term={cond()}
                        dict={props.dict}
                        drugName={props.drugName}
                        contextKind="avoid"
                        triggerClass="drug-uni-clinical-link drug-uni-clinical-link--icd"
                        onOpenIcd={props.onOpenIcd}
                      >
                        {cond().icd10 ?? cond().icd11?.[0] ?? cond().code}
                      </ConditionTermPopover>
                    )}
                  </Show>
                </div>

                <Show when={item.note}>
                  {(note) => <p class="drug-uni-avoid-card__note">{note()}</p>}
                </Show>

                {/* Single ATC class: clickable ATC sheet button + complete drug list directly visible */}
                <Show when={singleClass()}>
                  {(cls) => (
                    <div class="drug-uni-avoid-card__group">
                      <button
                        type="button"
                        class="drug-uni-avoid-class__btn"
                        data-testid={`drug-avoid-atc-${cls().code}`}
                        onClick={() => props.onOpenAtcClass(cls().code)}
                      >
                        <span class="drug-uni-avoid-class__code">{cls().code}</span>
                        <span class="drug-uni-avoid-class__name">{cls().title}</span>
                        <AppGlyph name="arrow-up-right" class="drug-uni-avoid-class__icon" />
                      </button>
                      <AvoidClassDrugList
                        drugs={singleClassDrugs()}
                        unmatchedMentions={item.unmatchedMentions}
                        onOpenDrug={props.onOpenDrug}
                      />
                    </div>
                  )}
                </Show>

                {/* Multiple ATC classes (e.g. CYP3A4 inhibitors): clickable ATC chips + per-class drug expanders + mentioned drugs */}
                <Show when={item.classes.length > 1}>
                  <div class="drug-uni-avoid-classes">
                    <For each={item.classes}>
                      {(cls) => {
                        const expandKey = `${item.key}:${cls.code}`;
                        const isOpen = () => expandedClasses().has(expandKey);
                        return (
                          <div class="drug-uni-avoid-class">
                            <div class="drug-uni-avoid-class__row">
                              <button
                                type="button"
                                class="drug-uni-avoid-class__btn"
                                data-testid={`drug-avoid-atc-${cls.code}`}
                                onClick={() => props.onOpenAtcClass(cls.code)}
                              >
                                <span class="drug-uni-avoid-class__code">{cls.code}</span>
                                <span class="drug-uni-avoid-class__name">{cls.title}</span>
                                <AppGlyph
                                  name="arrow-up-right"
                                  class="drug-uni-avoid-class__icon"
                                />
                              </button>
                              <Show when={cls.drugs.length > 0}>
                                <button
                                  type="button"
                                  class="drug-uni-avoid-class__toggle"
                                  aria-expanded={isOpen()}
                                  data-testid={`drug-avoid-atc-expand-${cls.code}`}
                                  onClick={() => toggleClass(expandKey)}
                                >
                                  <span>
                                    {cls.drugs.length}{' '}
                                    {pluralRu(cls.drugs.length, 'преп.', 'преп.', 'преп.')}
                                  </span>
                                  <AppGlyph
                                    name={isOpen() ? 'caret-up' : 'caret-down'}
                                    class="drug-uni-avoid-class__toggle-icon"
                                  />
                                </button>
                              </Show>
                            </div>
                            <Show when={isOpen() && cls.drugs.length > 0}>
                              <AvoidClassDrugList drugs={cls.drugs} onOpenDrug={props.onOpenDrug} />
                            </Show>
                          </div>
                        );
                      }}
                    </For>
                  </div>
                  <Show when={item.drugs.length > 0 || item.unmatchedMentions.length > 0}>
                    <AvoidClassDrugList
                      drugs={item.drugs}
                      unmatchedMentions={item.unmatchedMentions}
                      onOpenDrug={props.onOpenDrug}
                    />
                  </Show>
                </Show>

                {/* Individual drugs without an ATC class */}
                <Show
                  when={
                    item.classes.length === 0 &&
                    (item.drugs.length > 0 || item.unmatchedMentions.length > 0)
                  }
                >
                  <AvoidClassDrugList
                    drugs={item.drugs}
                    unmatchedMentions={item.unmatchedMentions}
                    onOpenDrug={props.onOpenDrug}
                  />
                </Show>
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
  /** True when the official instruction or full instruction pack for this drug is already loaded. */
  readonly instructionOffer?: JSX.Element;
  readonly onReadInstruction?: (() => void) | undefined;
  readonly fullInstructionLoaded?: boolean | undefined;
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
  /** Optional reader-provided anchor jump (e.g. `chrome.scrollTo`) so lazy sections mount immediately. */
  readonly onJumpToAnchor?: ((anchor: string) => void) | undefined;
}): JSX.Element {
  const [formsExpanded, setFormsExpanded] = createSignal(false);
  const [formRowClamp, setFormRowClamp] = createSignal<ChipRowClampResult>({
    rowCount: 0,
    overflows: false,
    cutoffHeight: null,
    hiddenCount: 0,
    hiddenIndices: new Set(),
  });
  const [formsMeasured, setFormsMeasured] = createSignal(false);
  const [formsGroupsEl, setFormsGroupsEl] = createSignal<HTMLDivElement | undefined>();
  const [selectedForm, setSelectedForm] = createSignal<CompiledDrugForm | null>(null);
  const [selectedTradeName, setSelectedTradeName] = createSignal<DrugTradeNameItem | null>(null);
  const [allTradeNamesOpen, setAllTradeNamesOpen] = createSignal(false);
  const [openModal, setOpenModal] = createSignal<UnifiedModalId | null>(null);
  const [activeAtcCode, setActiveAtcCode] = createSignal<DrugAtcCode | null>(null);
  const [indicationsTab, setIndicationsTab] = createSignal<'indications' | 'contraindications'>(
    'indications',
  );
  const [expandedReceptor, setExpandedReceptor] = createSignal<string | null>(null);

  // Lazy ATC class names & ЕСКЛП drug directory for «Несовместимые комбинации»
  const [atcNamesCatalog, setAtcNamesCatalog] =
    createSignal<Awaited<ReturnType<typeof loadAtcNames>>>();
  const [atcDirectory, setAtcDirectory] =
    createSignal<Awaited<ReturnType<typeof loadAtcDirectoryEntries>>>();
  createEffect(() => {
    if (openModal() !== 'monitoring' || atcNamesCatalog() || atcDirectory()) return;
    // A modal's optional enrichment must not suspend the surrounding reader.
    void Promise.all([loadAtcNames(), loadAtcDirectoryEntries()])
      .then(([names, directory]) => {
        setAtcNamesCatalog(names);
        setAtcDirectory(directory);
      })
      .catch((error: unknown) => console.warn('Unable to load ATC references.', error));
  });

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
  const pediatric = createMemo(() =>
    lookupPediatricDrug(props.compiledDrug?.inn || props.inn || props.drugName),
  );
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

  const antiseizure = createMemo(() => {
    if (psychProfile()) return undefined;
    const inn = props.compiledDrug?.inn || props.inn;
    if (inn?.includes('+')) return undefined;
    return lookupAntiseizureProfile(inn) ?? lookupAntiseizureProfile(props.drugName);
  });

  // Grouped deduplicated dosage forms (collapsed to at most 2 visual rows by default)
  const formGroups = createMemo(() =>
    groupDrugForms(props.compiledDrug?.forms, props.fallbackForms),
  );
  const totalFormsCount = createMemo(() =>
    formGroups().reduce((sum, g) => sum + g.items.length, 0),
  );

  // Reset collapse state when switching to a different drug card
  createEffect(() => {
    const _trackDrug = props.compiledDrug?.slug ?? props.drugName;
    void _trackDrug;
    setFormsExpanded(false);
  });

  // Measure rendered dosage-form chip rows to clamp strictly to ≤2 rows without ever cutting a chip
  createEffect(() => {
    const _groups = formGroups();
    void _groups;
    const container = formsGroupsEl();
    if (!container) return;

    const measure = (): void => {
      if (!container.isConnected) return;
      const baseTop = container.getBoundingClientRect().top;
      const chips = container.querySelectorAll<HTMLElement>('[data-drug-form-chip]');
      const rects = Array.from(chips, (el) => {
        const box = el.getBoundingClientRect();
        return { top: box.top - baseTop, bottom: box.bottom - baseTop };
      });
      setFormRowClamp(computeChipRowClamp(rects, 2));
      setFormsMeasured(true);
    };

    let frame = requestAnimationFrame(measure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
          });
    observer?.observe(container);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    });
  });

  const formsCanCollapse = () => formRowClamp().overflows;
  const formsCollapsed = () =>
    !formsExpanded() && (formsMeasured() ? formRowClamp().overflows : totalFormsCount() > 4);
  const formIndexOffsetByGroup = createMemo<readonly number[]>(() => {
    const offsets: number[] = [];
    let running = 0;
    for (const group of formGroups()) {
      offsets.push(running);
      running += group.items.length;
    }
    return offsets;
  });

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

  // Decoded codebook lists (deduplicated to remove prefix-truncated duplicates)
  const decodeList = (refs: readonly (string | readonly [string, string])[] | undefined) => {
    const d = props.dict;
    if (!d || !refs) return [];
    return cleanAndDedupeCodebookTerms(refs.map((ref) => decodeTermRef(ref, d)));
  };
  const reviewed = createMemo(
    () => reviewedPharmacology[props.compiledDrug?.inn.trim().toLocaleLowerCase('ru') ?? ''],
  );
  const targets = createMemo(() => reviewed()?.targets ?? props.compiledDrug?.targets ?? []);
  const cbEffects = createMemo(() =>
    !antiseizure() && props.compiledDrug && props.dict
      ? (reviewed()?.effects ??
        decodeEffects(props.compiledDrug, props.dict).filter((effect) =>
          usableBriefText(effect.label),
        ))
      : [],
  );
  const targetRows = createMemo(() =>
    openModal() === 'receptors' && props.dict && props.compiledDrug
      ? targetEffectRows(targets(), props.dict.rec, cbEffects())
      : [],
  );
  const indications = createMemo(() => decodeList(props.compiledDrug?.indications));
  const contraindications = createMemo(() => decodeList(props.compiledDrug?.contraindications));
  const caution = createMemo(() =>
    decodeList(props.compiledDrug?.caution).filter(
      (term) =>
        (term.code !== 'Z39.1' || term.note) &&
        !/^перед при[её]мом проконсультироваться с врачом[.]?$/iu.test(term.label),
    ),
  );
  const adverse = createMemo(() => decodeList(props.compiledDrug?.adverse));
  const redFlags = createMemo(() => decodeList(props.compiledDrug?.redFlags));
  const monitoring = createMemo(() => decodeList(props.compiledDrug?.monitoring));
  // Decode raw avoid entries WITHOUT appending «…)» so resolveAvoidCombinations can recover
  // complete ATC classes & drug INNs with zero truncation.
  const rawAvoidWith = createMemo<readonly DecodedTerm[]>(() => {
    const d = props.dict;
    const refs = props.compiledDrug?.combinations.avoid;
    if (!d || !refs) return [];
    return refs.map((ref) => decodeTermRef(ref, d));
  });
  const avoidWith = createMemo<readonly ResolvedAvoidCombination[]>(() =>
    resolveAvoidCombinations({
      terms: rawAvoidWith(),
      pack: peekDrugCodebook()?.pack ?? null,
      atcNames: atcNamesCatalog()?.names ?? null,
      atcDirectory: atcDirectory(),
    }),
  );

  const openIcdFromModal = (code: string): void => {
    if (!props.onOpenIcd) return;
    setOpenModal(null);
    afterLayersClosed(() => {
      props.onOpenIcd?.(code);
    });
  };

  const openCombinationDrug = (drug: AvoidCombinationDrug): void => {
    setOpenModal(null);
    afterLayersClosed(() => {
      if (drug.documentId) {
        openDocumentOverlay(drug.documentId, null, {
          preferSummary: true,
          title: drug.inn,
        });
      } else {
        openMedicationCatalogSearch(drug.inn);
      }
    });
  };

  const openCombinationAtcClass = (code: string): void => {
    setActiveAtcCode(atcCodeFromText(code, code));
  };

  // Complete non-truncated indications & contraindications: prefer full text from the loaded
  // official instruction when available, falling back to cleaned deduplicated codebook entries.
  const indicationsSectionAnchor = createMemo(() =>
    findDocumentSectionAnchor(props.document, 'indications'),
  );
  const contraindicationsSectionAnchor = createMemo(() =>
    findDocumentSectionAnchor(props.document, 'contraindications'),
  );
  const displayIndications = createMemo<readonly ClinicalSectionItem[]>(() => {
    const fromDoc = extractInstructionListItems(instructionDoc(), 'indications');
    if (fromDoc.length > 0) return fromDoc;
    const anchor = indicationsSectionAnchor();
    return indications().map((term) => ({
      text: term.label,
      anchor,
      icd10: term.icd10,
      icd11: term.icd11,
      fromInstruction: false,
    }));
  });
  const displayContraindications = createMemo<readonly ClinicalSectionItem[]>(() => {
    const fromDoc = extractInstructionListItems(instructionDoc(), 'contraindications');
    if (fromDoc.length > 0) return fromDoc;
    const anchor = contraindicationsSectionAnchor();
    return contraindications().map((term) => ({
      text: term.label,
      anchor,
      icd10: term.icd10,
      icd11: term.icd11,
      fromInstruction: false,
    }));
  });
  // Matching every indication against its KR labels is not work for the tile's click handler.
  const indicationKrMatches = createMemo(
    () =>
      new Map(
        displayIndications().map(
          (item) =>
            [
              item,
              matchKrLinksForIndication(
                item.text,
                props.clinicalMedicationLinks,
                props.compiledDrug?.schemas,
              ),
            ] as const,
        ),
      ),
  );
  const isInstructionLoaded = () =>
    props.fullInstructionLoaded === true || Boolean(instructionDoc());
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

  // Child age pill («С 0 л», «С 3 л», «18+», etc.) — never show a more permissive age than
  // an explicit pediatric restriction in the codebook (e.g. bromocriptine 7+ vs misparsed 0).
  const childAgePill = createMemo<string | undefined>(() => {
    const perm = clinical()?.permittedAge;
    const cbMinAgeY = props.compiledDrug?.children?.minAgeY ?? props.compiledDrug?.safety.minAgeY;
    if (perm && perm.status !== 'unknown') {
      if (
        cbMinAgeY != null &&
        cbMinAgeY > 0 &&
        (perm.minAgeDays === null || perm.minAgeDays < cbMinAgeY * 365.25 - 30)
      ) {
        return formatCompactMinAgeYears(cbMinAgeY);
      }
      return perm.badgeLabel;
    }
    if (cbMinAgeY != null) return formatCompactMinAgeYears(cbMinAgeY);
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
    const profile = antiseizure();
    if (profile) return profile.targets.length;
    const targetIds = new Set<string>();
    for (const t of targets()) targetIds.add(t.r);
    for (const e of cbEffects()) {
      for (const r of e.receptors) targetIds.add(r.id);
    }
    return targetIds.size;
  });

  const effectsCount = createMemo(
    () => (psychProfile()?.effects.length ?? (antiseizure() ? 2 : 0)) + cbEffects().length,
  );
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

  const hasConditionData = (id: ConditionId): boolean =>
    Boolean(
      formatCodebookSafetyDetail(props.compiledDrug?.safety, id) ||
        (instructionById().get(id)?.mentions.length ?? 0) > 0 ||
        (id === 'children' &&
          (pediatric() || offLabel() || (props.compiledDrug?.children?.regimens.length ?? 0) > 0)),
    );

  const hasCardiacData = (): boolean =>
    Boolean(
      qtcMetric() ||
        cardiacTerms().length > 0 ||
        (clinical()?.cardiotoxicity.mentions.length ?? 0) > 0,
    );

  const hasOtotoxicData = (): boolean =>
    Boolean(otoTerms().length > 0 || (clinical()?.ototoxicity.mentions.length ?? 0) > 0);

  const interactionRules = createMemo(() => {
    const inn = props.compiledDrug?.inn || props.inn || props.drugName;
    const exact = drugInteractionBriefs(inn);
    if (exact.length || inn.includes('+')) return exact;
    const psych = psychProfile();
    const key = inn.trim().toLowerCase().replace(/[®™]/gu, '');
    const canonical =
      antiseizure()?.inn ??
      (psych && [...psych.inns, ...(psych.aliases ?? [])].includes(key)
        ? psych.inns[0]
        : undefined);
    return canonical ? drugInteractionBriefs(canonical) : exact;
  });
  const combinationRules = createMemo(() =>
    interactionRules().filter((rule) => rule.antiseizureCombination),
  );

  // Build the unified circular icon grid (5 cols on phones, 7 cols on wider screens)
  const tiles = createMemo<readonly UnifiedTile[]>(() => {
    const hasPsych = Boolean(psychProfile());
    const hasUnconfEffects = !hasPsych && cbEffects().some((e) => !e.confirmed);
    const hasTaper = (props.compiledDrug?.forms ?? []).some((f) => f.taper);
    const indCount = displayIndications().length;
    const contraCount = displayContraindications().length;
    const conditionTone = (id: ConditionId): TileTone =>
      hasConditionData(id) ? toneForConditionLevel(conditionLevel(id)) : 'neutral';

    // Core clinical facts
    const row1: UnifiedTile[] = [
      {
        id: 'indications',
        icon: 'list-checks',
        label: 'Показания',
        value: indCount > 0 ? String(indCount) : contraCount > 0 ? `!${contraCount}` : undefined,
        tone: indCount > 0 ? 'accent' : contraCount > 0 ? 'danger' : 'neutral',
        hasData: indCount > 0 || contraCount > 0,
        ariaLabel: `Показания (${indCount}) и противопоказания (${contraCount})`,
      },
      {
        id: 'effects',
        icon: 'lightning',
        label: 'Эффекты',
        value: effectsCount() > 0 ? String(effectsCount()) : undefined,
        tone: effectsCount() > 0 ? 'accent' : 'neutral',
        hasData: effectsCount() > 0,
        dashed: hasUnconfEffects,
        ariaLabel: `Клинические эффекты (${effectsCount()})`,
      },
      {
        id: 'caution',
        icon: 'warning',
        label: 'Осторожно',
        value: caution().length > 0 ? String(caution().length) : undefined,
        tone: caution().length > 0 ? 'warn' : 'neutral',
        hasData: caution().length > 0,
        ariaLabel: `С осторожностью (${caution().length})`,
      },
      {
        id: 'adverse',
        icon: 'pill',
        label: 'Побочные',
        value: adverseCount() > 0 ? String(adverseCount()) : undefined,
        tone: adverseCount() > 0 ? 'warn' : 'neutral',
        hasData: adverseCount() > 0,
        ariaLabel: `Побочные эффекты (${adverseCount()})`,
      },
      {
        id: 'redFlags',
        icon: 'stop-circle',
        label: 'Отмена',
        value: redFlags().length > 0 ? String(redFlags().length) : hasTaper ? '!' : undefined,
        tone: redFlags().length > 0 ? 'danger' : hasTaper ? 'warn' : 'neutral',
        hasData: redFlags().length > 0 || hasTaper,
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
        hasData: monitoring().length + avoidWith().length > 0,
        ariaLabel: `Контроль и несовместимости (${monitoring().length + avoidWith().length})`,
      },
      {
        id: 'children',
        icon: 'baby',
        label: 'Дети',
        value: childAgePill() ?? (offLabel() ? 'off' : undefined),
        tone: conditionTone('children'),
        hasData: hasConditionData('children'),
        ariaLabel: `Применение у детей: ${LEVEL_LABELS[conditionLevel('children')]}`,
      },
    ];

    const combinations = interactionRules().length;
    if (combinations > 0) {
      row1.push({
        id: 'combinations',
        icon: 'flask',
        label: 'Комби\u00adнации',
        value: String(combinations),
        tone: 'accent',
        hasData: true,
        ariaLabel: `Комбинации (${combinations})`,
      });
    }

    // Receptors, dose-dependent effects, schemas (+КР!), pregnancy, lactation, liver, kidney, heart
    const doseTiersCount = psychProfile()?.doseDependentEffects?.length ?? 0;
    const row2: UnifiedTile[] = [
      {
        id: 'receptors',
        icon: 'receptor',
        label: antiseizure() ? 'Мишени' : 'Рецепторы',
        value: receptorTargetsCount() > 0 ? String(receptorTargetsCount()) : undefined,
        tone: receptorTargetsCount() > 0 ? 'accent' : 'neutral',
        hasData: receptorTargetsCount() > 0,
        dashed: !hasPsych && !antiseizure() && targets().some((t) => !t.confirmed),
        ariaLabel: antiseizure()
          ? `Мишени и эффекты (${receptorTargetsCount()})`
          : `Влияние на рецепторы (${receptorTargetsCount()})`,
      },
      ...(doseTiersCount > 0
        ? [
            {
              id: 'doseEffects' as const,
              icon: 'sliders-horizontal' as const,
              label: 'По дозам',
              value: String(doseTiersCount),
              tone: 'accent' as const,
              hasData: true,
              ariaLabel: `Дозозависимые эффекты (${doseTiersCount})`,
            },
          ]
        : []),
      {
        id: 'schemas',
        icon: 'graph',
        label: 'Схемы',
        value:
          krCount() > 0 ? 'КР' : totalSchemasCount() > 0 ? String(totalSchemasCount()) : undefined,
        tone: totalSchemasCount() > 0 ? 'accent' : 'neutral',
        hasData: totalSchemasCount() > 0,
        ariaLabel: `Схемы дозирования и клинические рекомендации (${totalSchemasCount()})`,
      },
      {
        id: 'pregnancy',
        icon: 'pregnant',
        label: 'Берем.',
        tone: conditionTone('pregnancy'),
        hasData: hasConditionData('pregnancy'),
        ariaLabel: `Беременность: ${LEVEL_LABELS[conditionLevel('pregnancy')]}`,
      },
      {
        id: 'lactation',
        icon: 'baby-bottle',
        label: 'ГВ',
        tone: conditionTone('lactation'),
        hasData: hasConditionData('lactation'),
        ariaLabel: `Грудное вскармливание: ${LEVEL_LABELS[conditionLevel('lactation')]}`,
      },
      {
        id: 'liver',
        icon: 'liver',
        label: 'Печень',
        tone: conditionTone('liver'),
        hasData: hasConditionData('liver'),
        ariaLabel: `Печень: ${LEVEL_LABELS[conditionLevel('liver')]}`,
      },
      {
        id: 'kidney',
        icon: 'kidney',
        label: 'Почки',
        tone: conditionTone('kidney'),
        hasData: hasConditionData('kidney'),
        ariaLabel: `Почки: ${LEVEL_LABELS[conditionLevel('kidney')]}`,
      },
      {
        id: 'heart',
        icon: 'heartbeat',
        label: 'Сердце',
        tone: hasCardiacData() ? toneForConditionLevel(cardiacLevel()) : 'neutral',
        hasData: hasCardiacData(),
        ariaLabel: `Кардиотоксичность и QTc: ${LEVEL_LABELS[cardiacLevel()]}`,
      },
    ];

    // Row 3: ototoxicity, elderly, driving, PK, antidote
    const hasPkData = Boolean(halfLifeBadge() || psychProfile()?.pk || props.compiledDrug?.pk);
    const row3: UnifiedTile[] = [
      {
        id: 'ototoxicity',
        icon: 'ear',
        label: 'Слух',
        tone: hasOtotoxicData() ? toneForConditionLevel(ototoxicLevel()) : 'neutral',
        hasData: hasOtotoxicData(),
        ariaLabel: `Ототоксичность: ${LEVEL_LABELS[ototoxicLevel()]}`,
      },
      {
        id: 'elderly',
        icon: 'elderly',
        label: 'Пожилые',
        tone: conditionTone('elderly'),
        hasData: hasConditionData('elderly'),
        ariaLabel: `Пожилые пациенты: ${LEVEL_LABELS[conditionLevel('elderly')]}`,
      },
      {
        id: 'driving',
        icon: 'steering-wheel',
        label: 'За рулём',
        tone: conditionTone('driving'),
        hasData: hasConditionData('driving'),
        ariaLabel: `Управление транспортом: ${LEVEL_LABELS[conditionLevel('driving')]}`,
      },
      {
        id: 'pk',
        icon: 'clock',
        label: 't½ / ФК',
        value: halfLifeBadge(),
        tone: hasPkData ? 'accent' : 'neutral',
        hasData: hasPkData,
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
        hasData: true,
        ariaLabel: `Специфический антидот: ${antidotes()
          .map((a) => a.ru)
          .join(', ')}`,
      });
    }

    return [...row1, ...row2, ...row3];
  });

  const hasAnyDrugData = createMemo(
    () =>
      Boolean(pediatric()) ||
      interactionRules().length > 0 ||
      Boolean(props.compiledDrug) ||
      Boolean(psychProfile()) ||
      Boolean(antiseizure()) ||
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
      readonly hasData: boolean;
    }[] = [
      {
        id: 'pregnancy',
        icon: 'pregnant',
        label: 'Берем.',
        severity: hasConditionData('pregnancy')
          ? conditionLevelToSeverity(conditionLevel('pregnancy'))
          : 'neutral',
        hasData: hasConditionData('pregnancy'),
      },
      {
        id: 'lactation',
        icon: 'baby-bottle',
        label: 'ГВ',
        severity: hasConditionData('lactation')
          ? conditionLevelToSeverity(conditionLevel('lactation'))
          : 'neutral',
        hasData: hasConditionData('lactation'),
      },
      {
        id: 'children',
        icon: 'baby',
        label: childAgePill() ? `Дети ${childAgePill()}` : 'Дети',
        severity: hasConditionData('children')
          ? conditionLevelToSeverity(conditionLevel('children'))
          : 'neutral',
        hasData: hasConditionData('children'),
      },
      {
        id: 'liver',
        icon: 'liver',
        label: 'Печень',
        severity: hasConditionData('liver')
          ? conditionLevelToSeverity(conditionLevel('liver'))
          : 'neutral',
        hasData: hasConditionData('liver'),
      },
      {
        id: 'kidney',
        icon: 'kidney',
        label: 'Почки',
        severity: hasConditionData('kidney')
          ? conditionLevelToSeverity(conditionLevel('kidney'))
          : 'neutral',
        hasData: hasConditionData('kidney'),
      },
      {
        id: 'heart',
        icon: 'heartbeat',
        label: 'Сердце',
        severity: hasCardiacData() ? conditionLevelToSeverity(cardiacLevel()) : 'neutral',
        hasData: hasCardiacData(),
      },
      {
        id: 'ototoxicity',
        icon: 'ear',
        label: 'Слух',
        severity: hasOtotoxicData() ? conditionLevelToSeverity(ototoxicLevel()) : 'neutral',
        hasData: hasOtotoxicData(),
      },
    ];
    return items;
  });

  const jumpToAnchor = (anchor: string | null, event: MouseEvent): void => {
    if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    setOpenModal(null);
    const parentSectionAnchor = findParentSectionAnchor(props.document, anchor);
    // Wait until OverlayDialog releases body scroll lock and pops its history layer; otherwise
    // history.back() + reader-jump-history restore immediately cancels the jump and snaps back.
    afterLayersClosed(() => {
      if (props.onJumpToAnchor) {
        props.onJumpToAnchor(anchor);
        return;
      }
      const startedAt = performance.now();
      requestAnimationFrame(() => {
        jumpReaderTo(
          () => {
            const direct = document.getElementById(anchor);
            if (direct) return direct;
            if (parentSectionAnchor && performance.now() - startedAt > 600) {
              return document.getElementById(parentSectionAnchor);
            }
            return null;
          },
          { align: 'start' },
        );
      });
    });
  };

  const modalTitle = (): string => {
    const m = openModal();
    if (!m) return '';
    const map: Readonly<Record<UnifiedModalId, string>> = {
      indications: 'Показания и противопоказания',
      effects: 'Клинические эффекты',
      doseEffects: 'Дозозависимые эффекты',
      caution: 'Применять с осторожностью',
      adverse: 'Побочные эффекты',
      redFlags: 'Поводы для отмены и риски',
      monitoring: 'Контроль и несовместимости',
      combinations: 'Комбинации',
      children: 'Применение у детей',
      receptors: antiseizure() ? 'Мишени и эффекты' : 'Влияние на рецепторы',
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
    const context = () => describeConditionContext(id, level(), props.compiledDrug?.safety);
    const matchedTerms = () =>
      cleanAndDedupeCodebookTerms([
        ...filterConditionTerms(contraindications(), id),
        ...filterConditionTerms(caution(), id),
        ...filterConditionTerms(redFlags(), id),
      ]);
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
                    ? 'baby-bottle'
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
            <Show
              when={(() => {
                const text = (cbDetail() ?? finding()?.summary)?.trim();
                if (!text) return undefined;
                if (
                  text.toLocaleLowerCase('ru-RU') ===
                  LEVEL_LABELS[level()].toLocaleLowerCase('ru-RU')
                ) {
                  return undefined;
                }
                return text;
              })()}
            >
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
                classList={{
                  'drug-uni-organ-pill--active': openModal() === organ.id,
                  'drug-uni-organ-pill--empty': !organ.hasData,
                }}
                aria-selected={openModal() === organ.id}
                onClick={() => setOpenModal(organ.id)}
              >
                <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                <span class="drug-uni-organ-pill__label">{organ.label}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={context().trimesters.length > 0}>
          <div class="drug-uni-trimesters" data-testid="drug-uni-trimesters">
            <For each={context().trimesters}>
              {(tri) => (
                <span
                  class="drug-uni-trimester-pill"
                  classList={{
                    'drug-uni-trimester-pill--avoid': tri.avoid,
                    'drug-uni-trimester-pill--caution': !tri.avoid,
                  }}
                >
                  <span class="drug-uni-trimester-pill__label">{tri.label}</span>
                  <span class="drug-uni-trimester-pill__status">
                    {tri.avoid ? 'избегать' : 'с осторожностью'}
                  </span>
                </span>
              )}
            </For>
          </div>
        </Show>

        <Show when={(finding()?.mentions.length ?? 0) === 0 && context().explanation}>
          {(explanation) => (
            <section
              class="drug-uni-modal__section"
              data-testid={`drug-uni-condition-summary-${id}`}
            >
              <h3 class="drug-uni-modal__heading">Клиническая суть</h3>
              <p class="drug-uni-modal__text">{explanation()}</p>
            </section>
          )}
        </Show>

        <Show when={(finding()?.mentions.length ?? 0) === 0 && matchedTerms().length > 0}>
          <section class="drug-uni-modal__section">
            <h3 class="drug-uni-modal__heading">Упоминания в кратком справочнике</h3>
            <DecodedTermsBlock
              items={matchedTerms()}
              drugName={props.drugName}
              dict={props.dict}
              contextKind="organ"
              onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
            />
          </section>
        </Show>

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
                    <Show when={localizeRegimenIndication(reg.ind)}>
                      {(ind) => <span class="drug-uni-regimen-item__ind">{ind()}</span>}
                    </Show>
                    <span class="drug-uni-regimen-item__dose">{formatRegimenSummary(reg)}</span>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={isChild && pediatric()}>
          {(entry) => (
            <section class="drug-uni-modal__section">
              <PediatricDrugFacts entry={entry()} />
            </section>
          )}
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

        <Show when={(finding()?.mentions.length ?? 0) === 0 && !isInstructionLoaded()}>
          <p class="drug-uni-modal__pack-note" data-testid="drug-uni-pack-note">
            <AppGlyph name="info" class="drug-uni-modal__pack-note-icon" />
            <span>{context().packHint}</span>
          </p>
        </Show>

        <Show
          when={
            !(isChild && pediatric()) &&
            !cbDetail() &&
            !context().explanation &&
            (finding()?.mentions.length ?? 0) === 0 &&
            isInstructionLoaded()
          }
        >
          <p class="drug-uni-modal__empty">
            Нет данных для этого препарата в загруженной инструкции.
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
              name={kind === 'heart' ? 'heartbeat' : 'ear'}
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
                classList={{
                  'drug-uni-organ-pill--active': openModal() === organ.id,
                  'drug-uni-organ-pill--empty': !organ.hasData,
                }}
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
            <DecodedTermsBlock
              items={terms()}
              drugName={props.drugName}
              dict={props.dict}
              contextKind="organ"
              onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
            />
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
            {isInstructionLoaded()
              ? 'Нет данных для этого препарата в загруженной инструкции.'
              : 'Специфических указаний по этому органу в кратком справочнике не зафиксировано.'}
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
        {/* 4) Unified Expandable Forms grouped by dosage-form paragraphs (collapsed to ≤2 visual rows) */}
        <Show when={formGroups().length > 0}>
          <div class="drug-uni-block" data-testid="drug-uni-forms">
            <div class="drug-uni-block__head">
              <span class="drug-uni-block__title">Формы выпуска</span>
              <Show when={formsCanCollapse()}>
                <button
                  type="button"
                  class="drug-uni-block__toggle"
                  data-testid="drug-uni-forms-toggle"
                  aria-expanded={formsExpanded()}
                  aria-label={
                    formsExpanded()
                      ? 'Свернуть формы выпуска'
                      : `Показать все формы выпуска (${totalFormsCount()})`
                  }
                  onClick={() => setFormsExpanded((v) => !v)}
                >
                  {formsExpanded()
                    ? 'Свернуть'
                    : formRowClamp().hiddenCount > 0
                      ? `Ещё ${formRowClamp().hiddenCount}`
                      : `Все формы (${totalFormsCount()})`}
                  <AppGlyph
                    name={formsExpanded() ? 'caret-up' : 'caret-down'}
                    class="drug-uni-block__toggle-icon"
                  />
                </button>
              </Show>
            </div>
            <div
              class="drug-uni-forms__viewport"
              classList={{ 'drug-uni-forms__viewport--collapsed': formsCollapsed() }}
              style={
                formsCollapsed() && formRowClamp().cutoffHeight != null
                  ? { 'max-height': `${formRowClamp().cutoffHeight}px` }
                  : undefined
              }
            >
              <div ref={setFormsGroupsEl} class="drug-uni-forms__groups">
                <For each={formGroups()}>
                  {(group, groupIndex) => (
                    <div class="drug-uni-forms__paragraph">
                      <span class="drug-uni-forms__cat">{group.title}:</span>
                      <For each={group.items}>
                        {(item, itemIndex) => {
                          const flatIndex = () =>
                            (formIndexOffsetByGroup()[groupIndex()] ?? 0) + itemIndex();
                          const isClipped = () =>
                            formsCollapsed() && formRowClamp().hiddenIndices.has(flatIndex());
                          return (
                            <button
                              type="button"
                              data-drug-form-chip=""
                              class="drug-uni-form-chip"
                              classList={{ 'drug-uni-form-chip--static': !item.compiled }}
                              disabled={!item.compiled}
                              tabIndex={isClipped() ? -1 : undefined}
                              aria-hidden={isClipped() ? 'true' : undefined}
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
                          );
                        }}
                      </For>
                    </div>
                  )}
                </For>
              </div>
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
                  classList={{ 'drug-uni-grid__item--empty': !tile.hasData }}
                  data-testid={`drug-tile-${tile.id}`}
                  aria-label={tile.ariaLabel}
                  title={tile.ariaLabel}
                  onClick={() => {
                    if (tile.id === 'indications') {
                      setIndicationsTab(
                        displayIndications().length > 0 ? 'indications' : 'contraindications',
                      );
                    }
                    setOpenModal(tile.id);
                  }}
                >
                  <span
                    class={`drug-uni-grid__badge drug-uni-grid__badge--${tile.tone}`}
                    classList={{
                      'drug-uni-grid__badge--dashed': tile.dashed === true,
                      'drug-uni-grid__badge--empty': !tile.hasData,
                    }}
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
          <div class="drug-uni-sources">
            <Show
              when={
                (openModal() === 'effects' || openModal() === 'receptors') && reviewed()?.source
              }
            >
              {(source) => (
                <a
                  class="drug-uni-clinical-link"
                  href={source().url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <AppGlyph name="arrow-square-out" class="drug-uni-clinical-link__icon" />
                  {source().label}
                </a>
              )}
            </Show>
            <For each={briefInstructionSections(instructionDoc(), openModal())}>
              {(section) => (
                <a
                  class="drug-uni-clinical-link"
                  href={buildOfficialDocumentHash(instructionDoc()?.id ?? '', section.anchor)}
                  onClick={(e) => jumpToAnchor(section.anchor, e)}
                >
                  <AppGlyph name="book-open" class="drug-uni-clinical-link__icon" />
                  {section.title}
                </a>
              )}
            </For>
            <Show when={!instructionDoc()}>
              <Show when={props.onReadInstruction} fallback={props.instructionOffer}>
                {(read) => (
                  <Button
                    icon={<AppGlyph name="book-open" />}
                    onClick={() => {
                      setOpenModal(null);
                      afterLayersClosed(read());
                    }}
                  >
                    Открыть инструкцию
                  </Button>
                )}
              </Show>
            </Show>
          </div>
          <Show when={openModal() === 'combinations'}>
            <DrugInteractionReference rules={interactionRules()} heading="Важные взаимодействия" />
          </Show>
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
                  Показания ({displayIndications().length})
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
                  Противопоказания ({displayContraindications().length})
                </button>
              </div>

              <div class="drug-uni-organ-strip">
                <For each={organStripItems()}>
                  {(organ) => (
                    <button
                      type="button"
                      class={`drug-uni-organ-pill drug-uni-organ-pill--${organ.severity}`}
                      classList={{ 'drug-uni-organ-pill--empty': !organ.hasData }}
                      onClick={() => setOpenModal(organ.id)}
                    >
                      <AppGlyph name={organ.icon} class="drug-uni-organ-pill__icon" />
                      <span class="drug-uni-organ-pill__label">{organ.label}</span>
                    </button>
                  )}
                </For>
              </div>

              <div
                role="tabpanel"
                class="drug-uni-modal__panel"
                classList={{ 'drug-uni-modal__panel--hidden': indicationsTab() !== 'indications' }}
              >
                <Show
                  when={displayIndications().length > 0}
                  fallback={
                    <p class="drug-uni-modal__empty">
                      {isInstructionLoaded()
                        ? 'Нет данных о показаниях в загруженной инструкции.'
                        : 'Краткий список показаний не закодирован — см. полный текст инструкции ниже.'}
                    </p>
                  }
                >
                  <ClinicalItemsBlock
                    kind="indications"
                    items={displayIndications()}
                    drugName={props.drugName}
                    dict={props.dict}
                    documentId={props.document?.id}
                    matchedKrs={indicationKrMatches()}
                    onJumpAnchor={jumpToAnchor}
                    onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                    onOpenKr={props.onOpenKr}
                    onOpenRecommendation={props.onOpenRecommendation}
                  />
                </Show>

                <Show
                  when={
                    (props.clinicalMedicationLinks?.length ?? 0) > 0 ||
                    (props.compiledDrug?.schemas.length ?? 0) > 0
                  }
                >
                  <section class="drug-uni-modal__section">
                    <h3 class="drug-uni-modal__heading">
                      <AppGlyph name="file-text" class="drug-uni-modal__heading-icon" />
                      Связанные клинические рекомендации (КР)
                    </h3>
                    <ul class="drug-uni-kr-list">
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
                                <span class="drug-uni-kr-btn__title">
                                  {link.recommendationTitle}
                                </span>
                                <Show when={link.evidenceQuote}>
                                  {(quote) => <span class="drug-uni-kr-btn__meta">{quote()}</span>}
                                </Show>
                              </span>
                              <AppGlyph name="arrow-up-right" class="drug-uni-kr-btn__icon" />
                            </button>
                          </li>
                        )}
                      </For>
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
                              </span>
                              <AppGlyph name="arrow-up-right" class="drug-uni-kr-btn__icon" />
                            </button>
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>
                </Show>
              </div>

              <div
                role="tabpanel"
                class="drug-uni-modal__panel"
                classList={{
                  'drug-uni-modal__panel--hidden': indicationsTab() !== 'contraindications',
                }}
              >
                <Show
                  when={displayContraindications().length > 0}
                  fallback={
                    <p class="drug-uni-modal__empty">
                      {isInstructionLoaded()
                        ? 'Нет данных о противопоказаниях в загруженной инструкции.'
                        : 'Противопоказания уточните по органам выше или в полной инструкции.'}
                    </p>
                  }
                >
                  <ClinicalItemsBlock
                    kind="contraindications"
                    items={displayContraindications()}
                    drugName={props.drugName}
                    dict={props.dict}
                    documentId={props.document?.id}
                    onJumpAnchor={jumpToAnchor}
                    onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                  />
                </Show>
              </div>
            </div>
          </Show>

          {/* Effects (crossed with psychiatric clinical effects + codebook effects) */}
          <Show when={openModal() === 'effects'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-effects">
              <Show when={antiseizure()}>
                {(profile) => (
                  <>
                    <For each={[profile().effect, profile().caution]}>
                      {(point) => (
                        <section class="drug-uni-modal__section">
                          <h3 class="drug-uni-modal__heading">{point.title}</h3>
                          <p class="drug-uni-modal__text">
                            <ClinicalTermText text={point.text} />
                          </p>
                        </section>
                      )}
                    </For>
                    <HelpSources sources={profile().sources} />
                  </>
                )}
              </Show>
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
                            <BriefLinkedText text={eff.label} class="drug-uni-cb-effects__name" />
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

              <Show when={!psychProfile() && !antiseizure() && cbEffects().length === 0}>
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
                <DecodedTermsBlock
                  items={caution()}
                  drugName={props.drugName}
                  dict={props.dict}
                  contextKind="caution"
                  onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                />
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
                  <DecodedTermsBlock
                    items={adverse()}
                    drugName={props.drugName}
                    dict={props.dict}
                    contextKind="adverse"
                    onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                  />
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
                <DecodedTermsBlock
                  items={redFlags()}
                  drugName={props.drugName}
                  dict={props.dict}
                  contextKind="redFlags"
                  onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                />
              </Show>
            </div>
          </Show>

          {/* Monitoring & Avoid Combinations */}
          <Show when={openModal() === 'monitoring'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-monitoring">
              <Show when={monitoring().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Лабораторный и клинический контроль</h3>
                  <DecodedTermsBlock
                    items={monitoring()}
                    drugName={props.drugName}
                    dict={props.dict}
                    contextKind="monitoring"
                    onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                  />
                </section>
              </Show>
              <Show when={avoidWith().length > 0}>
                <section class="drug-uni-modal__section">
                  <h3 class="drug-uni-modal__heading">Несовместимые комбинации</h3>
                  <AvoidCombinationsBlock
                    items={avoidWith()}
                    drugName={props.drugName}
                    dict={props.dict}
                    onOpenAtcClass={openCombinationAtcClass}
                    onOpenDrug={openCombinationDrug}
                    onOpenIcd={props.onOpenIcd ? openIcdFromModal : undefined}
                  />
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

          {/* Dose-Dependent Effects (dedicated modal from first-screen button) */}
          <Show when={openModal() === 'doseEffects'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-doseEffects">
              <Show
                when={(psychProfile()?.doseDependentEffects?.length ?? 0) > 0}
                fallback={
                  <p class="drug-uni-modal__empty">
                    Для этого препарата выраженной смены клинического эффекта по диапазонам доз не
                    выделено.
                  </p>
                }
              >
                <div class="drug-uni-severity-banner drug-uni-severity-banner--ok">
                  <span class="drug-uni-severity-banner__badge drug-uni-severity-banner__badge--ok">
                    <AppGlyph name="sliders-horizontal" class="drug-uni-severity-banner__icon" />
                  </span>
                  <div class="drug-uni-severity-banner__copy">
                    <strong class="drug-uni-severity-banner__title">
                      Как меняется действие с ростом дозы
                    </strong>
                    <p class="drug-uni-severity-banner__desc">
                      Разные диапазоны доз подключают разные рецепторные мишени и дают разный
                      клинический эффект.
                    </p>
                  </div>
                </div>
                <ol class="drug-uni-dose-list" data-testid="drug-uni-dose-list">
                  <For each={psychProfile()?.doseDependentEffects ?? []}>
                    {(tier) => (
                      <li class="drug-uni-dose-list__item">
                        <div class="drug-uni-dose-list__top">
                          <span class="drug-uni-dose-list__range">{tier.doseRange}</span>
                          <span class="drug-uni-dose-list__targets">{tier.targets}</span>
                        </div>
                        <p class="drug-uni-modal__text">
                          <ClinicalTermText text={tier.clinicalEffect} />
                        </p>
                        <Show when={tier.note}>
                          {(note) => (
                            <p class="drug-uni-modal__note">
                              <ClinicalTermText text={note()} />
                            </p>
                          )}
                        </Show>
                      </li>
                    )}
                  </For>
                </ol>
                <div class="drug-uni-modal__actions">
                  <button
                    type="button"
                    class="ui-button ui-button--secondary"
                    onClick={() => setOpenModal('receptors')}
                  >
                    <AppGlyph name="receptor" class="drug-uni-modal__action-icon" />
                    Открыть рецепторный профиль
                  </button>
                </div>
              </Show>
            </div>
          </Show>

          {/* Receptors (crossed: interactive DrugReceptorFlower + DoseDependent + Codebook targets!) */}
          <Show when={openModal() === 'receptors'}>
            <div class="drug-uni-modal" data-testid="drug-uni-modal-receptors">
              <DrugInteractionReferenceButton rules={combinationRules()} />
              <Show when={antiseizure()}>
                {(profile) => (
                  <>
                    <DrugReceptorFlower profile={profile()} drugName={props.drugName} />
                    <HelpSources sources={profile().sources} />
                  </>
                )}
              </Show>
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
                                <p class="drug-uni-modal__text">
                                  <ClinicalTermText text={tier.clinicalEffect} />
                                </p>
                                <Show when={tier.note}>
                                  {(note) => (
                                    <p class="drug-uni-modal__note">
                                      <ClinicalTermText text={note()} />
                                    </p>
                                  )}
                                </Show>
                              </li>
                            )}
                          </For>
                        </ol>
                      </section>
                    </Show>
                    <section class="drug-uni-modal__section">
                      <h3 class="drug-uni-modal__heading">
                        <AppGlyph name="receptor" class="drug-uni-modal__heading-icon" />
                        Сродство к рецепторам ({profile().receptors.length})
                      </h3>
                      <ul class="drug-uni-rec-table">
                        <For each={profile().receptors}>
                          {(rec) => {
                            const info = lookupReceptorInfo(rec.receptor);
                            const isOpen = () => expandedReceptor() === rec.receptor;
                            return (
                              <li
                                class={`drug-uni-rec-table__item drug-uni-rec-table__item--${rec.affinity}`}
                                classList={{ 'drug-uni-rec-table__item--open': isOpen() }}
                              >
                                <button
                                  type="button"
                                  class="drug-uni-rec-table__row"
                                  aria-expanded={isOpen()}
                                  data-testid={`drug-rec-row-${rec.receptor}`}
                                  onClick={() =>
                                    setExpandedReceptor((cur) =>
                                      cur === rec.receptor ? null : rec.receptor,
                                    )
                                  }
                                >
                                  <div class="drug-uni-rec-table__main">
                                    <div class="drug-uni-rec-table__head">
                                      <span class="drug-uni-rec-table__name">{rec.receptor}</span>
                                      <span
                                        class={`drug-uni-rec-table__tier drug-uni-rec-table__tier--${rec.affinity}`}
                                      >
                                        {AFFINITY_TIER_LABELS[rec.affinity]}
                                      </span>
                                    </div>
                                    <span class="drug-uni-rec-table__summary">
                                      {rec.action}
                                      {rec.kiNm ? ` · Ki ${rec.kiNm}` : ''}
                                    </span>
                                    <Show when={!isOpen()}>
                                      <span class="drug-uni-rec-table__preview">
                                        {rec.clinicalEffect}
                                      </span>
                                    </Show>
                                  </div>
                                  <AppGlyph
                                    name={isOpen() ? 'caret-up' : 'caret-down'}
                                    class="drug-uni-rec-table__chevron"
                                  />
                                </button>
                                <Show when={isOpen()}>
                                  <div
                                    class="drug-uni-rec-detail"
                                    data-testid={`drug-rec-detail-${rec.receptor}`}
                                  >
                                    <div class="drug-uni-rec-detail__drug">
                                      <div class="drug-uni-rec-detail__action-row">
                                        <span class="drug-uni-rec-detail__action-label">
                                          {rec.action}
                                        </span>
                                        <Show when={rec.kiNm}>
                                          {(ki) => <KiHintBadge kiNm={ki()} inline />}
                                        </Show>
                                      </div>
                                      <p class="drug-uni-rec-detail__line">
                                        <span class="drug-uni-rec-detail__key">Путь / зона: </span>
                                        <ClinicalTermText text={rec.pathway} />
                                      </p>
                                      <p class="drug-uni-rec-detail__line">
                                        <span class="drug-uni-rec-detail__key">
                                          Эффект для {props.drugName}:{' '}
                                        </span>
                                        <ClinicalTermText text={rec.clinicalEffect} />
                                      </p>
                                    </div>
                                    <Show when={info}>
                                      {(meta) => (
                                        <div class="drug-receptor-ref drug-receptor-ref--in-list">
                                          <ReceptorReference info={meta()} action={rec.action} />
                                        </div>
                                      )}
                                    </Show>
                                  </div>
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

              <Show when={!psychProfile() && !antiseizure() && targetRows().length > 0}>
                <section class="drug-uni-modal__section">
                  <ul class="drug-uni-rec-table">
                    <For each={targetRows()}>
                      {(row) => {
                        const formattedAction = formatReceptorAction(row.target.action);
                        return (
                          <li class="drug-uni-rec-table__item">
                            <div class="drug-uni-rec-table__row">
                              <div class="drug-uni-rec-table__main">
                                <div class="drug-uni-rec-table__head">
                                  <span class="drug-uni-rec-table__name">
                                    {row.name ?? 'Мишень без названия'}
                                  </span>
                                  <span
                                    class={`drug-uni-rec-table__action drug-uni-rec-table__action--${formattedAction.tone}`}
                                  >
                                    {formattedAction.label}
                                  </span>
                                  <Show when={!row.target.confirmed}>
                                    <span class="drug-uni-badge drug-uni-badge--dashed">
                                      предположительно
                                    </span>
                                  </Show>
                                </div>
                                <Show
                                  when={
                                    !row.reference &&
                                    !row.alternatives.length &&
                                    !row.effects.length
                                  }
                                >
                                  <span class="drug-uni-rec-table__missing">
                                    В справочнике нет связи с конкретным эффектом.
                                  </span>
                                </Show>
                                <Show when={row.reference}>
                                  {(effect) => (
                                    <span class="drug-uni-rec-table__effect">
                                      <BriefLinkedText text={effect()} />
                                      <Show when={row.source}>
                                        {(source) => (
                                          <a
                                            class="drug-uni-clinical-link"
                                            href={source().url}
                                            target="_blank"
                                            rel="noreferrer"
                                          >
                                            <AppGlyph
                                              name="arrow-square-out"
                                              class="drug-uni-clinical-link__icon"
                                            />
                                            {source().label}
                                          </a>
                                        )}
                                      </Show>
                                    </span>
                                  )}
                                </Show>
                                <For each={row.alternatives}>
                                  {(row) => (
                                    <span class="drug-uni-rec-table__effect">
                                      <span class="drug-uni-rec-table__missing">
                                        {row.label} ·{' '}
                                      </span>
                                      <BriefLinkedText text={row.text} />
                                    </span>
                                  )}
                                </For>

                                <Show when={row.effects.length}>
                                  <For each={row.effects}>
                                    {(effect) => (
                                      <span class="drug-uni-rec-table__effect">
                                        <BriefLinkedText text={effect.label} />
                                        <Show when={!effect.confirmed}>
                                          <span class="drug-uni-badge drug-uni-badge--dashed">
                                            предположительно
                                          </span>
                                        </Show>
                                      </span>
                                    )}
                                  </For>
                                </Show>
                              </div>
                            </div>
                          </li>
                        );
                      }}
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
                                <Show when={localizeRegimenIndication(reg.ind)}>
                                  {(ind) => <span class="drug-uni-regimen-item__ind">{ind()}</span>}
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
                        <div class="drug-uni-pk-card drug-uni-pk-card--wide">
                          <dt class="drug-uni-pk-card__label">Проникновение через ГЭБ</dt>
                          <dd class="drug-uni-pk-card__val">
                            <div class="drug-uni-pk-bbb">
                              <span
                                class={`drug-facts-pk__bbb-badge drug-facts-pk__bbb-badge--${bbb().level}`}
                              >
                                {BBB_LEVEL_LABELS[bbb().level]}
                              </span>
                              <Show when={bbb().pGpSubstrate}>
                                <span class="drug-facts-pk__pgp-badge">Субстрат P-gp</span>
                              </Show>
                            </div>
                            <Show when={bbb().summary}>
                              {(summary) => (
                                <p class="drug-uni-pk-bbb__summary">
                                  <ClinicalTermText text={summary()} />
                                </p>
                              )}
                            </Show>
                          </dd>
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

        {/* ATC Pharmacological Class Sheet (opened from «Несовместимые комбинации») */}
        <AtcCodeSheet
          code={activeAtcCode() ?? undefined}
          origin="text"
          open={activeAtcCode() !== null}
          onClose={() => setActiveAtcCode(null)}
        />
      </section>
    </Show>
  );
}
