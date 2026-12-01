import type { MedicalDocument } from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import { jumpReaderTo } from '@/features/library/document-reader-scroll';
import { buildOfficialDocumentHash } from '@/state/document-route';
import {
  documentClinicalExtraction,
  type ExtractedInstructionRegimen,
  type ToxicityFinding,
} from './drug-clinical-extract';
import {
  CONDITION_LABELS,
  CONDITION_SHORT_LABELS,
  type ConditionFinding,
  type ConditionId,
  type ConditionMention,
  documentConditions,
  LEVEL_LABELS,
} from './drug-conditions';
import { lookupPediatricOffLabel } from './pediatric-off-label';
import '@/features/medication-safety/drug-conditions.css';

type ExtraSheetId = 'cardiotoxicity' | 'ototoxicity' | 'regimens';

const CONDITION_GLYPHS: Readonly<Record<ConditionId, AppGlyphName>> = {
  pregnancy: 'pregnant',
  lactation: 'drop',
  children: 'baby',
  elderly: 'elderly',
  liver: 'liver',
  kidney: 'kidney',
  driving: 'steering-wheel',
};

/** The sentences of one condition, grouped by the section they were found in. */
function bySection(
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

/**
 * The condition row of a drug card («как у Видаля», owner 2026-11-03): pregnancy, breastfeeding,
 * children, the elderly, liver, kidneys, driving — red, amber, green or grey from the instruction
 * open on screen (`drug-conditions.ts`). A tap opens a sheet with the sentences behind the colour.
 */
export function DrugConditionRow(props: { readonly document: MedicalDocument }): JSX.Element {
  const findings = createMemo(() => documentConditions(props.document) ?? []);
  const clinical = createMemo(() => documentClinicalExtraction(props.document));
  const offLabel = createMemo(() => {
    const meta = props.document.metadata;
    const inn = typeof meta['inn'] === 'string' ? meta['inn'] : null;
    const stdInn = typeof meta['standardizedInn'] === 'string' ? meta['standardizedInn'] : null;
    const trade = typeof meta['tradeName'] === 'string' ? meta['tradeName'] : null;
    return lookupPediatricOffLabel(inn, stdInn, trade, props.document.title);
  });
  const [openId, setOpenId] = createSignal<ConditionId | null>(null);
  const [extraSheet, setExtraSheet] = createSignal<ExtraSheetId | null>(null);
  const open = createMemo(() => findings().find((finding) => finding.id === openId()) ?? null);
  const hasAnything = () =>
    findings().some((finding) => finding.mentions.length > 0) ||
    Boolean(
      clinical()?.cardiotoxicity.mentions.length ||
        clinical()?.ototoxicity.mentions.length ||
        clinical()?.regimens.length ||
        offLabel(),
    );

  const jumpToAnchor = (anchor: string | null, event: MouseEvent): void => {
    if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    setOpenId(null);
    setExtraSheet(null);
    jumpReaderTo(() => document.getElementById(anchor), { align: 'start' });
  };

  const childAgePill = (): string | null => {
    const age = clinical()?.permittedAge;
    if (!age || age.status === 'unknown') return null;
    return age.badgeLabel;
  };

  const hasExtraChips = (): boolean => {
    const data = clinical();
    return Boolean(
      (data && data.cardiotoxicity.mentions.length > 0) ||
        (data && data.ototoxicity.mentions.length > 0) ||
        (data && data.regimens.length > 0) ||
        offLabel(),
    );
  };

  const activeToxicity = (): ToxicityFinding | null => {
    const which = extraSheet();
    if (which === 'cardiotoxicity') return clinical()?.cardiotoxicity ?? null;
    if (which === 'ototoxicity') return clinical()?.ototoxicity ?? null;
    return null;
  };

  const activeRegimens = (): readonly ExtractedInstructionRegimen[] =>
    extraSheet() === 'regimens' ? (clinical()?.regimens ?? []) : [];

  const badge = (finding: ConditionFinding, small = false): JSX.Element => (
    <span
      class={`drug-conditions__badge drug-conditions__badge--${finding.level}`}
      classList={{ 'drug-conditions__badge--small': small }}
    >
      <AppGlyph name={CONDITION_GLYPHS[finding.id]} class="drug-conditions__glyph" />
      <Show when={!small && finding.id === 'children' && childAgePill()}>
        {(pill) => <span class="drug-conditions__age-pill">{pill()}</span>}
      </Show>
    </span>
  );

  return (
    <Show when={hasAnything()}>
      <ul class="drug-conditions" data-testid="drug-conditions">
        <For each={findings()}>
          {(finding) => (
            <li class="drug-conditions__cell">
              <button
                type="button"
                class="drug-conditions__item"
                aria-label={`${CONDITION_LABELS[finding.id]}: ${finding.summary}`}
                title={`${CONDITION_LABELS[finding.id]}: ${finding.summary}`}
                data-condition={finding.id}
                data-level={finding.level}
                onClick={() => setOpenId(finding.id)}
              >
                {badge(finding)}
                <span class="drug-conditions__label">{CONDITION_SHORT_LABELS[finding.id]}</span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={hasExtraChips()}>
        <div class="drug-clinical-chips" data-testid="drug-clinical-chips">
          <Show when={(clinical()?.cardiotoxicity.mentions.length ?? 0) > 0}>
            <button
              type="button"
              class={`drug-clinical-chip drug-clinical-chip--${clinical()?.cardiotoxicity.level ?? 'caution'}`}
              data-testid="drug-chip-cardiotoxicity"
              onClick={() => setExtraSheet('cardiotoxicity')}
            >
              <AppGlyph name="heartbeat" class="drug-clinical-chip__icon" />
              Кардиотоксичность
            </button>
          </Show>
          <Show when={(clinical()?.ototoxicity.mentions.length ?? 0) > 0}>
            <button
              type="button"
              class={`drug-clinical-chip drug-clinical-chip--${clinical()?.ototoxicity.level ?? 'caution'}`}
              data-testid="drug-chip-ototoxicity"
              onClick={() => setExtraSheet('ototoxicity')}
            >
              <AppGlyph name="speaker-high" class="drug-clinical-chip__icon" />
              Ототоксичность
            </button>
          </Show>
          <Show when={(clinical()?.regimens.length ?? 0) > 0}>
            <button
              type="button"
              class="drug-clinical-chip drug-clinical-chip--accent"
              data-testid="drug-chip-regimens"
              onClick={() => setExtraSheet('regimens')}
            >
              <AppGlyph name="list-checks" class="drug-clinical-chip__icon" />
              Схемы дозирования ({clinical()?.regimens.length ?? 0})
            </button>
          </Show>
          <Show when={offLabel()}>
            <button
              type="button"
              class="drug-clinical-chip drug-clinical-chip--offlabel"
              data-testid="drug-chip-pediatric-offlabel"
              onClick={() => setOpenId('children')}
            >
              <AppGlyph name="baby" class="drug-clinical-chip__icon" />
              Дети · off-label
            </button>
          </Show>
        </div>
      </Show>
      <OverlayDialog
        open={open() !== null}
        title={open() ? CONDITION_LABELS[open()?.id ?? 'pregnancy'] : ''}
        class="drug-conditions-sheet"
        onClose={() => setOpenId(null)}
      >
        <Show when={open()}>
          {(finding) => (
            <div class="drug-conditions-sheet__body" data-testid="drug-conditions-sheet">
              <div class="drug-conditions-sheet__switch" role="tablist">
                <For each={findings()}>
                  {(other) => (
                    <button
                      type="button"
                      role="tab"
                      class="drug-conditions-sheet__tab"
                      classList={{
                        'drug-conditions-sheet__tab--active': other.id === finding().id,
                      }}
                      aria-selected={other.id === finding().id}
                      aria-label={CONDITION_LABELS[other.id]}
                      onClick={() => setOpenId(other.id)}
                    >
                      {badge(other, true)}
                    </button>
                  )}
                </For>
              </div>
              <p
                class={`drug-conditions-sheet__verdict drug-conditions-sheet__verdict--${finding().level}`}
              >
                {finding().summary}
              </p>
              <Show when={finding().id === 'children' && clinical()?.permittedAge}>
                {(age) => (
                  <div class="drug-age-banner" data-testid="drug-permitted-age-banner">
                    <span class={`drug-age-banner__badge drug-age-banner__badge--${age().status}`}>
                      {age().badgeLabel}
                    </span>
                    <span class="drug-age-banner__text">{age().summary}</span>
                  </div>
                )}
              </Show>
              <Show
                when={finding().mentions.length > 0}
                fallback={
                  <p class="drug-conditions-sheet__empty">В инструкции об этом не сказано</p>
                }
              >
                <For each={bySection(finding().mentions)}>
                  {(group) => (
                    <section class="drug-conditions-sheet__group">
                      <h3 class="drug-conditions-sheet__section">{group.title}</h3>
                      <For each={group.mentions}>
                        {(mention) => (
                          <a
                            class="drug-conditions-sheet__quote"
                            href={buildOfficialDocumentHash(
                              props.document.id,
                              mention.anchor ?? undefined,
                            )}
                            onClick={(event) => jumpToAnchor(mention.anchor, event)}
                          >
                            <span
                              class={`drug-conditions-sheet__dot drug-conditions-sheet__dot--${mention.level ?? 'unknown'}`}
                              title={mention.level ? LEVEL_LABELS[mention.level] : undefined}
                            />
                            <span class="drug-conditions-sheet__text">{mention.text}</span>
                          </a>
                        )}
                      </For>
                    </section>
                  )}
                </For>
              </Show>
              <Show when={finding().id === 'children' && offLabel()}>
                {(record) => (
                  <section
                    class="drug-offlabel-card"
                    aria-label="Справочные данные off-label у детей"
                    data-testid="drug-pediatric-offlabel-card"
                  >
                    <div class="drug-offlabel-card__head">
                      <strong class="drug-offlabel-card__title">
                        Off-label у детей (малые дозы)
                      </strong>
                      <span class="drug-offlabel-card__badge">Справочник · черновик</span>
                    </div>
                    <p class="drug-offlabel-card__line">
                      <span class="drug-offlabel-card__label">Официальная инструкция: </span>
                      {record().officialLabelAge}
                    </p>
                    <p class="drug-offlabel-card__line">
                      <span class="drug-offlabel-card__label">Возраст (off-label): </span>
                      {record().offLabelAgeRange}
                    </p>
                    <p class="drug-offlabel-card__line">
                      <span class="drug-offlabel-card__label">Показания: </span>
                      {record().indication} ({record().icd10Groups.join(', ')})
                    </p>
                    <p class="drug-offlabel-card__regimen">
                      <span class="drug-offlabel-card__label">Редуцированная схема: </span>
                      {record().lowDoseRegimen}
                    </p>
                    <p class="drug-offlabel-card__line">
                      <span class="drug-offlabel-card__label">Контроль: </span>
                      {record().monitoring}
                    </p>
                    <Show when={record().rf1180rGroupEligible}>
                      <p class="drug-offlabel-card__rf">
                        Нозологическая группа входит в перечень № 1180-р (при наличии в КР Минздрава
                        РФ).
                      </p>
                    </Show>
                    <ul class="drug-offlabel-card__sources">
                      <For each={record().sources}>
                        {(source) => (
                          <li class="drug-offlabel-card__source">
                            {source.title} — {source.publisher}, {source.year}
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>
                )}
              </Show>
            </div>
          )}
        </Show>
      </OverlayDialog>

      <OverlayDialog
        open={extraSheet() !== null}
        title={
          extraSheet() === 'cardiotoxicity'
            ? 'Кардиотоксичность и QTc'
            : extraSheet() === 'ototoxicity'
              ? 'Ототоксичность и слух'
              : 'Схемы применения из инструкции'
        }
        class="drug-conditions-sheet"
        onClose={() => setExtraSheet(null)}
      >
        <Show when={activeToxicity()}>
          {(toxicity) => (
            <div class="drug-conditions-sheet__body" data-testid="drug-toxicity-sheet">
              <p
                class={`drug-conditions-sheet__verdict drug-conditions-sheet__verdict--${toxicity().level}`}
              >
                {toxicity().summary}
              </p>
              <For each={bySection(toxicity().mentions)}>
                {(group) => (
                  <section class="drug-conditions-sheet__group">
                    <h3 class="drug-conditions-sheet__section">{group.title}</h3>
                    <For each={group.mentions}>
                      {(mention) => (
                        <a
                          class="drug-conditions-sheet__quote"
                          href={buildOfficialDocumentHash(
                            props.document.id,
                            mention.anchor ?? undefined,
                          )}
                          onClick={(event) => jumpToAnchor(mention.anchor, event)}
                        >
                          <span
                            class={`drug-conditions-sheet__dot drug-conditions-sheet__dot--${mention.level ?? 'unknown'}`}
                          />
                          <span class="drug-conditions-sheet__text">{mention.text}</span>
                        </a>
                      )}
                    </For>
                  </section>
                )}
              </For>
            </div>
          )}
        </Show>
        <Show when={extraSheet() === 'regimens'}>
          <div class="drug-conditions-sheet__body" data-testid="drug-regimens-sheet">
            <For each={activeRegimens()}>
              {(item) => (
                <a
                  class="drug-regimen-extract"
                  href={buildOfficialDocumentHash(props.document.id, item.anchor ?? undefined)}
                  onClick={(event) => jumpToAnchor(item.anchor, event)}
                >
                  <div class="drug-regimen-extract__head">
                    <span
                      class={`drug-regimen-extract__cohort drug-regimen-extract__cohort--${item.cohort}`}
                    >
                      {item.cohortLabel}
                    </span>
                    <Show when={item.route}>
                      {(route) => <span class="drug-regimen-extract__route">{route()}</span>}
                    </Show>
                  </div>
                  <span class="drug-regimen-extract__text">{item.text}</span>
                </a>
              )}
            </For>
          </div>
        </Show>
      </OverlayDialog>
    </Show>
  );
}
