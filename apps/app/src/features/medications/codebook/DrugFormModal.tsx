import type {
  CompiledDrugForm,
  CompiledDrugRegimen,
  DrugCodebookDictionary,
} from '@localmed/contracts';
import { For, type JSX, Show } from 'solid-js';

import { OverlayDialog } from '@/components/OverlayDialog';
import { decodeTermRef, routeLabelRu } from '@/features/medications/codebook/drug-codebook-load';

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

  const decodedIndications = () => {
    const f = props.form;
    const d = props.dict;
    if (!f?.indications || !d) return [];
    return f.indications.map((ref) => decodeTermRef(ref, d));
  };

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
                    {routeLabelRu(form().route)}
                  </span>
                  <Show when={form().food && FOOD_LABELS[form().food ?? '']}>
                    <span class="drug-form-modal__badge">{FOOD_LABELS[form().food ?? '']}</span>
                  </Show>
                  <Show when={form().rx !== undefined && form().rx !== null}>
                    <span class="drug-form-modal__badge">
                      {form().rx ? 'По рецепту' : 'Без рецепта'}
                    </span>
                  </Show>
                  <Show when={form().storageMaxC != null}>
                    <span class="drug-form-modal__badge">до {form().storageMaxC} °C</span>
                  </Show>
                  <Show when={form().shelfOpenD != null}>
                    <span class="drug-form-modal__badge">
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
                <h3 class="drug-form-modal__heading">Дозировки выпуска</h3>
                <ul class="drug-form-modal__chips">
                  <For each={form().strengths}>
                    {(strength) => <li class="drug-form-modal__chip">{strength}</li>}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={decodedIndications().length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">Показания для этой формы</h3>
                <ul class="drug-form-modal__list">
                  <For each={decodedIndications()}>
                    {(item) => {
                      const code = () => item.icd10 ?? item.icd11?.[0] ?? null;
                      return (
                        <li class="drug-form-modal__list-item">
                          <Show
                            when={code()}
                            fallback={<span class="drug-form-modal__list-label">{item.label}</span>}
                          >
                            {(icd) => (
                              <button
                                type="button"
                                class="drug-cb-sheet__link"
                                title={[
                                  item.icd10 ? `МКБ-10: ${item.icd10}` : null,
                                  item.icd11?.[0] ? `МКБ-11: ${item.icd11[0]}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                                onClick={() => props.onOpenIcd?.(icd())}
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
              </section>
            </Show>

            <Show when={form().regimens.length > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">Режимы дозирования</h3>
                <ul class="drug-form-modal__regimens">
                  <For each={form().regimens}>
                    {(reg) => (
                      <li class="drug-form-modal__regimen">
                        <div class="drug-form-modal__regimen-head">
                          <Show when={reg.ind}>
                            {(ind) => <span class="drug-form-modal__regimen-ind">{ind()}</span>}
                          </Show>
                          <Show when={reg.pop && POP_LABELS[reg.pop]}>
                            <span class="drug-form-modal__regimen-tag">
                              {POP_LABELS[reg.pop ?? '']}
                              {reg.ageMinY != null ? ` от ${reg.ageMinY} л` : ''}
                            </span>
                          </Show>
                          <Show when={reg.state && STATE_LABELS[reg.state]}>
                            <span class="drug-form-modal__regimen-tag">
                              {STATE_LABELS[reg.state ?? '']}
                            </span>
                          </Show>
                        </div>
                        <Show when={formatRegimenDose(reg)}>
                          {(dose) => <p class="drug-form-modal__regimen-dose">{dose()}</p>}
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={(form().ivProtocols?.length ?? 0) > 0}>
              <section class="drug-form-modal__section">
                <h3 class="drug-form-modal__heading">В/в разведение и инфузия</h3>
                <ul class="drug-form-modal__list">
                  <For each={form().ivProtocols}>
                    {(iv) => (
                      <li class="drug-form-modal__list-item">
                        <span class="drug-form-modal__list-label">
                          {[
                            iv.dilSol ? `Растворитель: ${iv.dilSol}` : null,
                            iv.volMlMin != null
                              ? `объём ${iv.volMlMin}${iv.volMlMax && iv.volMlMax !== iv.volMlMin ? `–${iv.volMlMax}` : ''} мл`
                              : null,
                            iv.rateMin != null
                              ? `скорость ${iv.rateMin}${iv.rateMax && iv.rateMax !== iv.rateMin ? `–${iv.rateMax}` : ''} ${iv.rateU ?? ''}`
                              : null,
                            iv.durMinM != null
                              ? `время ${iv.durMinM}${iv.durMaxM && iv.durMaxM !== iv.durMinM ? `–${iv.durMaxM}` : ''} мин`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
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
