import type { DrugCodebookDictionary } from '@localmed/contracts';
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { useNarrowViewport } from '@/components/narrow-viewport';
import { SheetPopover } from '@/components/SheetPopover';
import { type Icd10Icd11Result, icd11ForIcd10 } from '@/features/icd11/icd10-icd11-map';
import type { DecodedTerm } from '@/features/medications/codebook/drug-codebook-load';
import {
  buildConditionTermDetail,
  type ConditionTermContextKind,
  type ConditionTermIcd11Info,
} from '@/features/medications/codebook/drug-unified-model';

import '@/features/medications/codebook/drug-unified-screen.css';

/**
 * In-place definition & ICD-10/11 tooltip popover for clinical conditions inside drug modals.
 * Clicking a condition (e.g. «Брадикардия неуточнённая» R00.1) opens this crisp popover right
 * inside the modal without navigating away to Search. An explicit secondary button lets the
 * clinician open the full ICD card only when desired.
 */
export function ConditionTermPopover(props: {
  readonly term: DecodedTerm;
  readonly dict?: DrugCodebookDictionary | null | undefined;
  readonly drugName: string;
  readonly contextKind: ConditionTermContextKind;
  readonly triggerClass: string;
  readonly triggerLabel?: string | undefined;
  readonly triggerTitle?: string | undefined;
  readonly stopTriggerClick?: boolean | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const narrow = useNarrowViewport();
  const [open, setOpen] = createSignal(false);
  const [whoMap, setWhoMap] = createSignal<Icd10Icd11Result | null>(null);

  const detail = createMemo(() =>
    buildConditionTermDetail({
      term: props.term,
      dict: props.dict,
      drugName: props.drugName,
      contextKind: props.contextKind,
    }),
  );

  // Lazily enrich ICD-11 titles/codes from WHO mapping only when the tooltip actually opens.
  createEffect(() => {
    if (!open()) return;
    const icd10Code = detail().icd10?.code;
    if (!icd10Code) return;
    const existing = detail().icd11;
    if (existing.length > 0 && existing.every((item) => item.title)) return;
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    void icd11ForIcd10(icd10Code)
      .then((result) => {
        if (!stale && result) setWhoMap(result);
      })
      .catch(() => {
        // Offline mapping chunk is optional; synchronous codebook data stays visible.
      });
  });

  const resolvedIcd11 = createMemo<readonly ConditionTermIcd11Info[]>(() => {
    const base = detail().icd11;
    const mapped = whoMap();
    if (!mapped || mapped.all.length === 0) return base;
    if (base.length === 0) {
      return mapped.all
        .filter((t): t is typeof t & { readonly code: string } => Boolean(t.code))
        .slice(0, 3)
        .map((t) => ({ code: t.code, title: t.title || null }));
    }
    const byCode = new Map<string, string>();
    for (const target of mapped.all) {
      if (target.code && target.title) byCode.set(target.code, target.title);
    }
    return base.map((item) => ({
      code: item.code,
      title: item.title ?? byCode.get(item.code) ?? null,
    }));
  });

  return (
    <SheetPopover
      open={open()}
      onOpenChange={setOpen}
      title={detail().title}
      triggerClass={props.triggerClass}
      triggerLabel={props.triggerLabel ?? `${detail().title} — определение и код МКБ`}
      {...(props.triggerTitle !== undefined ? { triggerTitle: props.triggerTitle } : {})}
      {...(props.stopTriggerClick !== undefined
        ? { stopTriggerClick: props.stopTriggerClick }
        : {})}
      trigger={props.children}
      contentClass="drug-term-pop"
    >
      <div class="drug-term-pop__body" data-testid="drug-term-definition-popover">
        <Show when={!narrow()}>
          <div class="drug-term-pop__head">
            <strong class="drug-term-pop__title">{detail().title}</strong>
            <button
              type="button"
              class="drug-term-pop__close"
              aria-label="Закрыть определение"
              onClick={() => setOpen(false)}
            >
              <AppGlyph name="close" class="drug-term-pop__close-icon" />
            </button>
          </div>
        </Show>

        <Show when={detail().customNote}>
          {(note) => <p class="drug-term-pop__note">{note()}</p>}
        </Show>

        <Show when={detail().icd10 || resolvedIcd11().length > 0}>
          <div class="drug-term-pop__codes">
            <Show when={detail().icd10}>
              {(icd10) => (
                <div class="drug-term-pop__code-row">
                  <span class="drug-term-pop__badge drug-term-pop__badge--icd10">
                    МКБ-10: {icd10().code}
                  </span>
                  <Show when={icd10().chapterRoman && icd10().chapterTitle}>
                    <span class="drug-term-pop__chapter">
                      Класс {icd10().chapterRoman}: {icd10().chapterTitle}
                    </span>
                  </Show>
                </div>
              )}
            </Show>
            <Show when={resolvedIcd11().length > 0}>
              <div class="drug-term-pop__icd11-list">
                <For each={resolvedIcd11()}>
                  {(entry) => (
                    <div class="drug-term-pop__code-row">
                      <span class="drug-term-pop__badge drug-term-pop__badge--icd11">
                        МКБ-11: {entry.code}
                      </span>
                      <Show when={entry.title}>
                        {(title) => <span class="drug-term-pop__icd11-title">{title()}</span>}
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Show>

        <Show when={detail().definition}>
          {(def) => <p class="drug-term-pop__definition">{def()}</p>}
        </Show>

        <p class="drug-term-pop__context">{detail().contextDescription}</p>

        <Show when={props.onOpenIcd && detail().openIcdCode}>
          <div class="drug-term-pop__actions">
            <button
              type="button"
              class="drug-term-pop__action"
              data-testid="drug-term-open-icd"
              onClick={() => {
                const code = detail().openIcdCode;
                setOpen(false);
                if (code) props.onOpenIcd?.(code);
              }}
            >
              <AppGlyph name="arrow-up-right" class="drug-term-pop__action-icon" />
              <span>Открыть карточку МКБ</span>
            </button>
          </div>
        </Show>
      </div>
    </SheetPopover>
  );
}
