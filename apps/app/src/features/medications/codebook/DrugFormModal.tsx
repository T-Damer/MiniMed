import type {
  CompiledDrugForm,
  CompiledDrugRegimen,
  CompiledIvProtocol,
  DrugCodebookDictionary,
} from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { ConditionTermPopover } from '@/features/medications/codebook/ConditionTermPopover';
import { decodeTermRef, routeLabelRu } from '@/features/medications/codebook/drug-codebook-load';
import {
  cleanAndDedupeCodebookTerms,
  formatIvProtocolLine,
  localizeRegimenIndication,
  previewClinicalItemText,
} from '@/features/medications/codebook/drug-unified-model';
import { pluralRu } from '@/i18n/labels';
import { afterLayersClosed } from '@/state/history-layer';

import '@/features/medications/codebook/drug-form-modal.css';

const FOOD_LABELS: Readonly<Record<string, string>> = {
  with_food: 'Во время еды',
  before_food: 'До еды',
  after_food: 'После еды',
  empty_stomach: 'Натощак',
  independent: 'Независимо от приёма пищи',
};

const POP_LABELS: Readonly<Record<string, string>> = {
  adult: 'Взрослые',
  child: 'Дети',
  neonate: 'Новорождённые',
  elderly: 'Пожилые',
  all: 'Все группы',
};

const STATE_LABELS: Readonly<Record<string, string>> = {
  acute: 'Острая фаза',
  maintenance: 'Поддерживающая',
  prophylaxis: 'Профилактика',
  mild: 'Лёгкое течение',
  moderate: 'Средняя тяжесть',
  severe: 'Тяжёлое течение',
  critical: 'Критическое состояние',
  perioperative: 'Периоперационно',
  rehab: 'Реабилитация',
};

function routeGlyph(route: string): AppGlyphName {
  if (route === 'iv' || route === 'im' || route === 'subcutaneous') return 'drop-half';
  if (route === 'ophthalmic' || route === 'otic' || route === 'nasal') return 'drop';
  if (route === 'topical' || route === 'transdermal') return 'skin-layers';
  return 'pill';
}

function popGlyph(pop: string | null | undefined): AppGlyphName {
  if (pop === 'child' || pop === 'neonate') return 'baby';
  if (pop === 'elderly') return 'elderly';
  return 'users';
}

function stateGlyph(state: string | null | undefined): AppGlyphName {
  if (state === 'acute' || state === 'critical' || state === 'severe') return 'lightning';
  return 'clock';
}

function formatRegimenDose(r: CompiledDrugRegimen): string {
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
  if (r.maxDay != null) {
    parts.push(`макс. ${r.maxDay} ${r.u ?? ''}/сут`.trim());
  }
  if (r.durMinD != null || r.durMaxD != null) {
    const dur =
      r.durMinD != null && r.durMaxD != null && r.durMinD !== r.durMaxD
        ? `${r.durMinD}–${r.durMaxD} дн`
        : `${r.durMinD ?? r.durMaxD} дн`;
    parts.push(`курс ${dur}`);
  }
  return parts.join(' · ');
}

function regimenDedupeKey(r: CompiledDrugRegimen): string {
  return [
    (r.ind ?? '').toLocaleLowerCase('ru-RU').replace(/\s+/gu, ' ').trim(),
    r.pop ?? '',
    r.ageMinY ?? '',
    r.state ?? '',
    formatRegimenDose(r),
  ].join('|');
}

export function DrugFormModal(props: {
  readonly open: boolean;
  readonly drugName: string;
  readonly form: CompiledDrugForm | null;
  readonly dict: DrugCodebookDictionary | null;
  readonly imageUrl?: string | null | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
  readonly onClose: () => void;
}): JSX.Element {
  const formDesc = () => {
    const f = props.form;
    const d = props.dict;
    if (!f || !d || !f.descKey) return null;
    return d.formDesc[f.descKey] ?? null;
  };

  const decodedIndications = createMemo(() => {
    const f = props.form;
    const d = props.dict;
    if (!f?.indications || !d) return [];
    return cleanAndDedupeCodebookTerms(f.indications.map((ref) => decodeTermRef(ref, d)));
  });

  const uniqueRegimens = createMemo(() => {
    const f = props.form;
    if (!f) return [];
    const seen = new Set<string>();
    const list: CompiledDrugRegimen[] = [];
    for (const reg of f.regimens) {
      const key = regimenDedupeKey(reg);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(reg);
    }
    return list;
  });

  const ivProtocolLines = createMemo(() => {
    const protocols: readonly CompiledIvProtocol[] = props.form?.ivProtocols ?? [];
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const iv of protocols) {
      const line = formatIvProtocolLine(iv);
      if (!line || seen.has(line)) continue;
      seen.add(line);
      lines.push(line);
    }
    return lines;
  });

  return (
    <OverlayDialog
      open={props.open && props.form !== null}
      title={props.form ? `${props.drugName} — ${props.form.form}` : props.drugName}
      onClose={props.onClose}
    >
      <Show when={props.form}>
        {(form) => (
          <div class="drug-form-modal" data-testid="drug-form-modal">
            <div class="drug-form-modal__hero">
              <Show when={props.imageUrl}>
                {(url) => (
                  <img
                    src={url()}
                    alt={form().form}
                    class="drug-form-modal__photo"
                    decoding="async"
                  />
                )}
              </Show>
              <div class="drug-form-modal__intro">
                <div class="drug-form-modal__badges">
                  <span class="drug-form-modal__badge drug-form-modal__badge--route">
                    <AppGlyph name={routeGlyph(form().route)} class="drug-form-modal__badge-icon" />
                    {routeLabelRu(form().route)}
                  </span>
                  <Show when={form().food && FOOD_LABELS[form().food ?? '']}>
                    <span class="drug-form-modal__badge">
                      <AppGlyph name="fork-knife" class="drug-form-modal__badge-icon" />
                      {FOOD_LABELS[form().food ?? '']}
                    </span>
                  </Show>
                  <Show when={form().rx !== undefined && form().rx !== null}>
                    <span class="drug-form-modal__badge">
                      <AppGlyph name="prescription" class="drug-form-modal__badge-icon" />
                      {form().rx ? 'По рецепту' : 'Без рецепта'}
                    </span>
                  </Show>
                  <Show when={form().storageMaxC != null}>
                    <span class="drug-form-modal__badge">
                      <AppGlyph name="info" class="drug-form-modal__badge-icon" />
                      до {form().storageMaxC} °C
                    </span>
                  </Show>
                  <Show when={form().shelfOpenD != null}>
                    <span class="drug-form-modal__badge">
                      <AppGlyph name="clock" class="drug-form-modal__badge-icon" />
                      после вскрытия {form().shelfOpenD} дн
                    </span>
                  </Show>
                </div>
                <Show when={formDesc()}>
                  {(desc) => <p class="drug-form-modal__desc">{desc().desc}</p>}
                </Show>
              </div>
            </div>

            <Show when={form().strengths.length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">
                  <AppGlyph name="scales" class="drug-form-modal__heading-icon" />
                  Дозировки выпуска
                </h3>
                <ul class="drug-form-modal__chips">
                  <For each={form().strengths}>
                    {(strength) => <li class="drug-form-modal__chip">{strength}</li>}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={decodedIndications().length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">
                  <AppGlyph name="list-checks" class="drug-form-modal__heading-icon" />
                  Показания для этой формы
                </h3>
                <ul class="drug-form-modal__list">
                  <For each={decodedIndications()}>
                    {(item) => {
                      const code = () => item.icd10 ?? item.icd11?.[0] ?? null;
                      const preview = () => previewClinicalItemText(item.label);
                      const [expanded, setExpanded] = createSignal(false);
                      const shownLabel = () =>
                        preview().folded && !expanded() ? preview().preview : item.label;
                      return (
                        <li class="drug-form-modal__list-item">
                          <AppGlyph name="check" class="drug-form-modal__item-icon" />
                          <div class="drug-form-modal__list-body">
                            <Show
                              when={preview().folded}
                              fallback={
                                <span class="drug-form-modal__list-label">{item.label}</span>
                              }
                            >
                              <button
                                type="button"
                                class="drug-form-modal__list-toggle"
                                aria-expanded={expanded()}
                                onClick={() => setExpanded((prev) => !prev)}
                              >
                                <span class="drug-form-modal__list-label">{shownLabel()}</span>
                                <span class="drug-form-modal__list-more">
                                  {expanded() ? 'Свернуть' : 'Показать ещё'}
                                </span>
                              </button>
                            </Show>
                            <Show when={code()}>
                              {(icd) => (
                                <ConditionTermPopover
                                  term={item}
                                  dict={props.dict}
                                  drugName={props.drugName}
                                  contextKind="indications"
                                  triggerClass="drug-form-modal__icd-chip"
                                  triggerTitle={[
                                    item.icd10 ? `МКБ-10: ${item.icd10}` : null,
                                    item.icd11?.[0] ? `МКБ-11: ${item.icd11[0]}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                  onOpenIcd={
                                    props.onOpenIcd
                                      ? (targetCode) => {
                                          props.onClose();
                                          afterLayersClosed(() => props.onOpenIcd?.(targetCode));
                                        }
                                      : undefined
                                  }
                                >
                                  МКБ {icd()}
                                </ConditionTermPopover>
                              )}
                            </Show>
                          </div>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={uniqueRegimens().length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">
                  <AppGlyph name="calendar" class="drug-form-modal__heading-icon" />
                  Режимы дозирования
                </h3>
                <ul class="drug-form-modal__regimens">
                  <For each={uniqueRegimens()}>
                    {(reg) => {
                      const indLabel = () => localizeRegimenIndication(reg.ind);
                      const popLabel = () => {
                        if (!reg.pop || !POP_LABELS[reg.pop]) return null;
                        const base = POP_LABELS[reg.pop];
                        if (reg.ageMinY == null) return base;
                        return `${base} от ${reg.ageMinY} ${pluralRu(reg.ageMinY, 'года', 'лет', 'лет')}`;
                      };
                      const stateLabel = () =>
                        reg.state ? (STATE_LABELS[reg.state] ?? null) : null;
                      return (
                        <li class="drug-form-modal__regimen">
                          <Show when={indLabel()}>
                            {(ind) => (
                              <div class="drug-form-modal__regimen-title">
                                <AppGlyph
                                  name="list-checks"
                                  class="drug-form-modal__regimen-icon"
                                />
                                <span class="drug-form-modal__regimen-ind">{ind()}</span>
                              </div>
                            )}
                          </Show>
                          <div class="drug-form-modal__regimen-meta">
                            <span class="drug-form-modal__regimen-tag drug-form-modal__regimen-tag--route">
                              <AppGlyph
                                name={routeGlyph(form().route)}
                                class="drug-form-modal__regimen-tag-icon"
                              />
                              {routeLabelRu(form().route)}
                            </span>
                            <Show when={popLabel()}>
                              {(label) => (
                                <span class="drug-form-modal__regimen-tag">
                                  <AppGlyph
                                    name={popGlyph(reg.pop)}
                                    class="drug-form-modal__regimen-tag-icon"
                                  />
                                  {label()}
                                </span>
                              )}
                            </Show>
                            <Show when={stateLabel()}>
                              {(label) => (
                                <span class="drug-form-modal__regimen-tag drug-form-modal__regimen-tag--phase">
                                  <AppGlyph
                                    name={stateGlyph(reg.state)}
                                    class="drug-form-modal__regimen-tag-icon"
                                  />
                                  {label()}
                                </span>
                              )}
                            </Show>
                          </div>
                          <Show when={formatRegimenDose(reg)}>
                            {(dose) => (
                              <p class="drug-form-modal__regimen-dose">
                                <AppGlyph
                                  name="scales"
                                  class="drug-form-modal__regimen-dose-icon"
                                />
                                <span>{dose()}</span>
                              </p>
                            )}
                          </Show>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={ivProtocolLines().length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">
                  <AppGlyph name="drop-half" class="drug-form-modal__heading-icon" />
                  В/в разведение и инфузия
                </h3>
                <ul class="drug-form-modal__list">
                  <For each={ivProtocolLines()}>
                    {(line) => (
                      <li class="drug-form-modal__list-item">
                        <AppGlyph name="drop-half" class="drug-form-modal__item-icon" />
                        <span class="drug-form-modal__list-label">{line}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            </Show>
          </div>
        )}
      </Show>
    </OverlayDialog>
  );
}
