import type {
  CodedTermRef,
  CompiledDrugForm,
  CompiledDrugRecord,
  DrugCodebookDictionary,
} from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { formatCompactMinAgeYears } from '@/features/medication-safety/age-limits';
import { ConditionTermPopover } from '@/features/medications/codebook/ConditionTermPopover';
import { DrugFormModal } from '@/features/medications/codebook/DrugFormModal';
import {
  type DecodedTerm,
  decodeEffects,
  decodeTermRef,
  routeLabelRu,
} from '@/features/medications/codebook/drug-codebook-load';
import type { ConditionTermContextKind } from '@/features/medications/codebook/drug-unified-model';
import { afterLayersClosed } from '@/state/history-layer';

import '@/features/medications/codebook/drug-codebook-summary.css';

type DetailSheetId =
  | 'indications'
  | 'contraindications'
  | 'caution'
  | 'adverse'
  | 'redFlags'
  | 'monitoring'
  | 'effects'
  | 'children'
  | 'pk'
  | 'antidote';

interface IconTile {
  readonly id: DetailSheetId;
  readonly icon: AppGlyphName;
  readonly label: string;
  readonly value?: string | undefined;
  readonly tone: 'default' | 'accent' | 'warn' | 'danger';
  readonly dashed?: boolean | undefined;
  readonly ariaLabel: string;
}

function DecodedTermList(props: {
  readonly items: readonly DecodedTerm[];
  readonly dict: DrugCodebookDictionary;
  readonly drugName: string;
  readonly contextKind: ConditionTermContextKind;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  return (
    <ul class="drug-cb-sheet__list">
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
            <li class="drug-cb-sheet__item">
              <Show
                when={targetCode()}
                fallback={<span class="drug-cb-sheet__label">{item.label}</span>}
              >
                <ConditionTermPopover
                  term={item}
                  dict={props.dict}
                  drugName={props.drugName}
                  contextKind={props.contextKind}
                  triggerClass="drug-cb-sheet__link"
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

/**
 * Compact first-screen drug summary matching MiniMed's icon-row aesthetic (owner 2026-11-30):
 * - Interactive «Формы и схемы» chips -> Form Modal
 * - One clean row of circular icons with mega-short captions -> clicking any icon opens an
 *   OverlayDialog modal with full decoded ICD-10/11 terms, effects/receptors (with explicit
 *   «предположительно» badges when unconfirmed), pediatric regimens, PK, or specific antidote
 * - Clickable Clinical Recommendation (КР) reference chips
 */
export function DrugCodebookSummary(props: {
  readonly drug: CompiledDrugRecord;
  readonly dict: DrugCodebookDictionary;
  readonly imageUrl?: string | null | undefined;
  readonly onOpenKr?: ((krId: string, sectionId?: string) => void) | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const [selectedForm, setSelectedForm] = createSignal<CompiledDrugForm | null>(null);
  const [openSheet, setOpenSheet] = createSignal<DetailSheetId | null>(null);

  const decodeList = (refs: readonly CodedTermRef[]): readonly DecodedTerm[] =>
    refs.map((ref) => decodeTermRef(ref, props.dict));

  const effects = createMemo(() => decodeEffects(props.drug, props.dict));
  const indications = createMemo(() => decodeList(props.drug.indications));
  const contraindications = createMemo(() => decodeList(props.drug.contraindications));
  const caution = createMemo(() => decodeList(props.drug.caution));
  const adverse = createMemo(() => decodeList(props.drug.adverse));
  const redFlags = createMemo(() => decodeList(props.drug.redFlags));
  const monitoring = createMemo(() => decodeList(props.drug.monitoring));
  const avoidWith = createMemo(() => decodeList(props.drug.combinations.avoid));
  const antidotes = createMemo(() =>
    props.drug.antidotes.flatMap((id) => {
      const entry = props.dict.ant[id];
      return entry ? [entry] : [];
    }),
  );

  const pkItems = createMemo(() => {
    const pk = props.drug.pk;
    if (!pk) return [];
    const rows: { label: string; value: string }[] = [];
    if (pk.tHalfMinH != null || pk.tHalfMaxH != null) {
      const val =
        pk.tHalfMinH != null && pk.tHalfMaxH != null && pk.tHalfMinH !== pk.tHalfMaxH
          ? `${pk.tHalfMinH}–${pk.tHalfMaxH} ч`
          : `${pk.tHalfMinH ?? pk.tHalfMaxH} ч`;
      rows.push({ label: 'Период полувыведения (t½)', value: val });
    }
    if (pk.tmaxMinH != null || pk.tmaxMaxH != null) {
      const val =
        pk.tmaxMinH != null && pk.tmaxMaxH != null && pk.tmaxMinH !== pk.tmaxMaxH
          ? `${pk.tmaxMinH}–${pk.tmaxMaxH} ч`
          : `${pk.tmaxMinH ?? pk.tmaxMaxH} ч`;
      rows.push({ label: 'Время достижения Cmax (Tmax)', value: val });
    }
    if (pk.bioavailPct != null)
      rows.push({ label: 'Биодоступность (F)', value: `${pk.bioavailPct}%` });
    if (pk.proteinBindPct != null) {
      rows.push({ label: 'Связь с белками плазмы', value: `${pk.proteinBindPct}%` });
    }
    if (pk.renalExcrPct != null) {
      rows.push({ label: 'Почечная экскреция', value: `${pk.renalExcrPct}%` });
    }
    if (pk.bbb) rows.push({ label: 'Проникновение через ГЭБ', value: pk.bbb });
    if (pk.cyp && pk.cyp.length > 0)
      rows.push({ label: 'Метаболизм (субстрат)', value: pk.cyp.join(', ') });
    if (pk.cypInh && pk.cypInh.length > 0) {
      rows.push({ label: 'Ингибирует ферменты', value: pk.cypInh.join(', ') });
    }
    if (pk.cypInd && pk.cypInd.length > 0) {
      rows.push({ label: 'Индуцирует ферменты', value: pk.cypInd.join(', ') });
    }
    return rows;
  });

  const shortHalfLife = createMemo(() => {
    const pk = props.drug.pk;
    if (!pk || (pk.tHalfMinH == null && pk.tHalfMaxH == null)) return undefined;
    const v = pk.tHalfMaxH ?? pk.tHalfMinH;
    return v != null ? `${v}ч` : undefined;
  });

  const tiles = createMemo((): readonly IconTile[] => {
    const out: IconTile[] = [];
    if (antidotes().length > 0) {
      out.push({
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
    if (indications().length > 0) {
      out.push({
        id: 'indications',
        icon: 'list-checks',
        label: 'Показания',
        value: String(indications().length),
        tone: 'accent',
        ariaLabel: `Показания (${indications().length})`,
      });
    }
    if (effects().length > 0) {
      const hasUnconf = effects().some((e) => !e.confirmed);
      out.push({
        id: 'effects',
        icon: 'receptor',
        label: 'Эффекты',
        value: String(effects().length),
        tone: 'accent',
        dashed: hasUnconf,
        ariaLabel: `Эффекты и рецепторы (${effects().length})`,
      });
    }
    if (contraindications().length > 0) {
      out.push({
        id: 'contraindications',
        icon: 'stop-circle',
        label: 'Противопок.',
        value: String(contraindications().length),
        tone: 'danger',
        ariaLabel: `Противопоказания (${contraindications().length})`,
      });
    }
    if (caution().length > 0) {
      out.push({
        id: 'caution',
        icon: 'warning',
        label: 'Осторожно',
        value: String(caution().length),
        tone: 'warn',
        ariaLabel: `С осторожностью (${caution().length})`,
      });
    }
    if (adverse().length > 0) {
      out.push({
        id: 'adverse',
        icon: 'heartbeat',
        label: 'Побочные',
        value: String(adverse().length),
        tone: 'default',
        ariaLabel: `Частые побочные эффекты (${adverse().length})`,
      });
    }
    if (redFlags().length > 0) {
      out.push({
        id: 'redFlags',
        icon: 'lightning',
        label: 'Отмена',
        value: String(redFlags().length),
        tone: 'danger',
        ariaLabel: `Красные флаги немедленной отмены (${redFlags().length})`,
      });
    }
    const monTotal = monitoring().length + avoidWith().length;
    if (monTotal > 0) {
      out.push({
        id: 'monitoring',
        icon: 'microscope',
        label: 'Контроль',
        value: String(monTotal),
        tone: 'warn',
        ariaLabel: `Контроль и взаимодействия (${monTotal})`,
      });
    }
    if (props.drug.children) {
      const minAge = props.drug.children.minAgeY;
      out.push({
        id: 'children',
        icon: 'baby',
        label: 'Дети',
        value: minAge != null ? formatCompactMinAgeYears(minAge) : undefined,
        tone: minAge != null && minAge >= 18 ? 'danger' : 'default',
        ariaLabel: 'Особенности применения у детей',
      });
    }
    if (pkItems().length > 0) {
      out.push({
        id: 'pk',
        icon: 'clock',
        label: 'ФК',
        value: shortHalfLife(),
        tone: 'default',
        ariaLabel: 'Фармакокинетика',
      });
    }
    return out;
  });

  const sheetTitle = (): string => {
    const id = openSheet();
    const titles: Record<DetailSheetId, string> = {
      indications: 'Показания к применению',
      contraindications: 'Противопоказания',
      caution: 'С осторожностью',
      adverse: 'Частые побочные эффекты',
      redFlags: 'Красные флаги (немедленная отмена)',
      monitoring: 'Контроль и нежелательные взаимодействия',
      effects: 'Эффекты и рецепторы',
      children: 'Применение у детей',
      pk: 'Фармакокинетика',
      antidote: 'Специфический антидот',
    };
    return id ? `${props.drug.inn} — ${titles[id]}` : props.drug.inn;
  };

  return (
    <section
      class="drug-cb-summary"
      aria-label="Клиническая сводка препарата"
      data-testid="drug-codebook-summary"
    >
      <Show when={props.drug.forms.length > 0}>
        <div class="drug-cb-forms" data-testid="drug-cb-forms">
          <span class="drug-cb-forms__label">Формы:</span>
          <div class="drug-cb-forms__chips">
            <For each={props.drug.forms}>
              {(form) => (
                <button
                  type="button"
                  class="drug-cb-form-chip"
                  data-testid="drug-cb-form-chip"
                  onClick={() => setSelectedForm(form)}
                >
                  <span class="drug-cb-form-chip__name">{form.form}</span>
                  <Show when={form.variantTag}>
                    {(tag) => <span class="drug-cb-form-chip__variant">{tag()}</span>}
                  </Show>
                  <span class="drug-cb-form-chip__route">{routeLabelRu(form.route)}</span>
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      <Show when={tiles().length > 0}>
        <ul
          class="drug-cb-icons"
          aria-label="Ключевые сведения о препарате"
          data-testid="drug-cb-icons"
        >
          <For each={tiles()}>
            {(tile) => (
              <li class="drug-cb-icons__cell">
                <button
                  type="button"
                  class="drug-cb-icon-btn"
                  aria-label={tile.ariaLabel}
                  data-testid={`drug-cb-tile-${tile.id}`}
                  onClick={() => setOpenSheet(tile.id)}
                >
                  <span
                    class={`drug-cb-icon-btn__circle drug-cb-icon-btn__circle--${tile.tone}`}
                    classList={{ 'drug-cb-icon-btn__circle--dashed': Boolean(tile.dashed) }}
                  >
                    <AppGlyph name={tile.icon} class="drug-cb-icon-btn__glyph" />
                    <Show when={tile.value}>
                      {(val) => <span class="drug-cb-icon-btn__pill">{val()}</span>}
                    </Show>
                  </span>
                  <span class="drug-cb-icon-btn__label">{tile.label}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={props.drug.schemas.length > 0}>
        <div class="drug-cb-schemas" data-testid="drug-cb-schemas">
          <span class="drug-cb-schemas__label">В клинических рекомендациях:</span>
          <div class="drug-cb-schemas__links">
            <For each={props.drug.schemas.slice(0, 6)}>
              {(schema) => (
                <button
                  type="button"
                  class="drug-cb-schema-chip"
                  onClick={() => props.onOpenKr?.(schema.krId, schema.sectionId)}
                >
                  {schema.krTitle}
                  <Show when={schema.offLabel}>
                    <span class="drug-cb-schema-chip__tag">off-label</span>
                  </Show>
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      <OverlayDialog
        open={openSheet() !== null}
        title={sheetTitle()}
        onClose={() => setOpenSheet(null)}
      >
        <div class="drug-cb-sheet" data-testid="drug-cb-detail-modal">
          <Show when={openSheet() === 'indications'}>
            <DecodedTermList
              items={indications()}
              dict={props.dict}
              drugName={props.drug.inn}
              contextKind="indications"
              onOpenIcd={
                props.onOpenIcd
                  ? (code) => {
                      setOpenSheet(null);
                      afterLayersClosed(() => props.onOpenIcd?.(code));
                    }
                  : undefined
              }
            />
          </Show>
          <Show when={openSheet() === 'contraindications'}>
            <DecodedTermList
              items={contraindications()}
              dict={props.dict}
              drugName={props.drug.inn}
              contextKind="contraindications"
              onOpenIcd={
                props.onOpenIcd
                  ? (code) => {
                      setOpenSheet(null);
                      afterLayersClosed(() => props.onOpenIcd?.(code));
                    }
                  : undefined
              }
            />
          </Show>
          <Show when={openSheet() === 'caution'}>
            <DecodedTermList
              items={caution()}
              dict={props.dict}
              drugName={props.drug.inn}
              contextKind="caution"
              onOpenIcd={
                props.onOpenIcd
                  ? (code) => {
                      setOpenSheet(null);
                      afterLayersClosed(() => props.onOpenIcd?.(code));
                    }
                  : undefined
              }
            />
          </Show>
          <Show when={openSheet() === 'adverse'}>
            <DecodedTermList
              items={adverse()}
              dict={props.dict}
              drugName={props.drug.inn}
              contextKind="adverse"
              onOpenIcd={
                props.onOpenIcd
                  ? (code) => {
                      setOpenSheet(null);
                      afterLayersClosed(() => props.onOpenIcd?.(code));
                    }
                  : undefined
              }
            />
          </Show>
          <Show when={openSheet() === 'redFlags'}>
            <DecodedTermList
              items={redFlags()}
              dict={props.dict}
              drugName={props.drug.inn}
              contextKind="redFlags"
              onOpenIcd={
                props.onOpenIcd
                  ? (code) => {
                      setOpenSheet(null);
                      afterLayersClosed(() => props.onOpenIcd?.(code));
                    }
                  : undefined
              }
            />
          </Show>
          <Show when={openSheet() === 'monitoring'}>
            <Show when={monitoring().length > 0}>
              <h3 class="drug-cb-sheet__subhead">Мониторинг</h3>
              <DecodedTermList
                items={monitoring()}
                dict={props.dict}
                drugName={props.drug.inn}
                contextKind="monitoring"
                onOpenIcd={
                  props.onOpenIcd
                    ? (code) => {
                        setOpenSheet(null);
                        afterLayersClosed(() => props.onOpenIcd?.(code));
                      }
                    : undefined
                }
              />
            </Show>
            <Show when={avoidWith().length > 0}>
              <h3 class="drug-cb-sheet__subhead">Нежелательные сочетания</h3>
              <DecodedTermList
                items={avoidWith()}
                dict={props.dict}
                drugName={props.drug.inn}
                contextKind="avoid"
                onOpenIcd={
                  props.onOpenIcd
                    ? (code) => {
                        setOpenSheet(null);
                        afterLayersClosed(() => props.onOpenIcd?.(code));
                      }
                    : undefined
                }
              />
            </Show>
          </Show>
          <Show when={openSheet() === 'effects'}>
            <ul class="drug-cb-sheet__effects">
              <For each={effects()}>
                {(eff) => (
                  <li
                    class="drug-cb-sheet__effect"
                    classList={{ 'drug-cb-sheet__effect--unconfirmed': !eff.confirmed }}
                  >
                    <div class="drug-cb-sheet__effect-top">
                      <span class="drug-cb-sheet__effect-name">{eff.label}</span>
                      <Show when={!eff.confirmed}>
                        <span class="drug-cb-effect-pill__flag">
                          предположительно (не подтверждено инструкцией)
                        </span>
                      </Show>
                    </div>
                    <Show when={eff.receptors.length > 0}>
                      <p class="drug-cb-sheet__effect-rec">
                        {eff.receptors
                          .map((r) => (r.zone ? `${r.name} — ${r.zone}` : r.name))
                          .join('; ')}
                      </p>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={openSheet() === 'children' && props.drug.children}>
            {(ch) => (
              <div class="drug-cb-sheet__stack">
                <Show when={ch().minAgeY != null}>
                  <p class="drug-cb-sheet__lead">
                    {(ch().minAgeY ?? 0) >= 18
                      ? 'Противопоказан детям до 18 лет.'
                      : `Разрешён с возраста ${ch().minAgeY} лет.`}
                    {ch().minKg != null ? ` Минимальная масса тела: ${ch().minKg} кг.` : ''}
                  </p>
                </Show>
                <Show when={ch().regimens.length > 0}>
                  <ul class="drug-cb-sheet__list">
                    <For each={ch().regimens}>
                      {(r) => (
                        <li class="drug-cb-sheet__item">
                          <span class="drug-cb-sheet__label">
                            {[
                              r.ind,
                              r.ageMinY != null ? `от ${r.ageMinY} л` : null,
                              r.dMin != null
                                ? `${r.dMin}${r.dMax && r.dMax !== r.dMin ? `–${r.dMax}` : ''} ${r.u ?? ''}${r.perKg ? '/кг' : ''}`
                                : null,
                              r.freqMin != null
                                ? `${r.freqMin}${r.freqMax && r.freqMax !== r.freqMin ? `–${r.freqMax}` : ''} р/сут`
                                : null,
                              r.maxDay != null ? `макс. ${r.maxDay} ${r.u ?? ''}/сут` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
            )}
          </Show>
          <Show when={openSheet() === 'pk'}>
            <dl class="drug-cb-sheet__dl">
              <For each={pkItems()}>
                {(row) => (
                  <div class="drug-cb-sheet__dl-row">
                    <dt class="drug-cb-sheet__dt">{row.label}</dt>
                    <dd class="drug-cb-sheet__dd">{row.value}</dd>
                  </div>
                )}
              </For>
            </dl>
          </Show>
          <Show when={openSheet() === 'antidote'}>
            <ul class="drug-cb-sheet__list">
              <For each={antidotes()}>
                {(a) => (
                  <li class="drug-cb-sheet__item">
                    <span class="drug-cb-sheet__label">{a.ru}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </OverlayDialog>

      <DrugFormModal
        open={selectedForm() !== null}
        drugName={props.drug.inn}
        form={selectedForm()}
        dict={props.dict}
        imageUrl={props.imageUrl}
        onOpenIcd={props.onOpenIcd}
        onClose={() => setSelectedForm(null)}
      />
    </section>
  );
}
