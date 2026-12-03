import type { CompiledKrBriefing, MedicalDocumentSummary } from '@localmed/contracts';
import { createEffect, createMemo, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { SkeletonLines } from '@/components/SkeletonLines';
import { krIcd10Codes, krIcd10Titles } from '@/features/clinical/kr-briefing-tabs';
import { icd11ForIcd10Codes } from '@/features/icd11/icd10-icd11-map';
import { ENGLISH_TITLE_MARK, targetCodeText } from '@/features/icd11/icd10-to-icd11-view';
import { icd11BareTitle, icd11TitleCode, isIcd11Document } from '@/features/icd11/icd11-document';
import { openDocumentOverlay } from '@/state/document-navigation';
import { createQuietResource } from '@/state/quiet-resource';

function DiagnosisLink(props: {
  readonly code: string;
  readonly title?: string | undefined;
  readonly navigationCode?: string | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const content = () => (
    <>
      <span class="kr-brief__diagnosis-code">{props.code}</span>
      <Show when={props.title}>
        <span class="kr-brief__diagnosis-title">{props.title}</span>
      </Show>
    </>
  );
  return (
    <Show when={props.onOpenIcd} fallback={<div class="kr-brief__diagnosis">{content()}</div>}>
      {(open) => (
        <button
          type="button"
          class="kr-brief__diagnosis kr-brief__diagnosis--link"
          onClick={() => open()(props.navigationCode ?? props.code)}
        >
          {content()}
          <AppGlyph name="caret-right" class="kr-brief__diagnosis-arrow" />
        </button>
      )}
    </Show>
  );
}

export function KrDiagnosisDetails(props: {
  readonly briefing: CompiledKrBriefing;
  readonly availableDocuments?: readonly MedicalDocumentSummary[] | undefined;
  readonly onOpenIcd?: ((code: string) => void) | undefined;
}): JSX.Element {
  const codes = createMemo(() => krIcd10Codes(props.briefing));
  const titles = createMemo(() => krIcd10Titles(codes(), props.availableDocuments ?? []));
  const mapping = createQuietResource(codes, icd11ForIcd10Codes);
  createEffect(() => {
    const failure = mapping.error();
    if (failure)
      console.warn(
        'Таблица соответствия МКБ не загрузилась.',
        failure instanceof Error ? failure.name : 'unknown',
      );
  });
  const byCode = createMemo(
    () =>
      new Map(
        (mapping.error() ? [] : (mapping.value() ?? [])).map((result) => [
          result.icd10Code,
          result,
        ]),
      ),
  );
  const otherCodes = createMemo(() => {
    const mapped = new Set(
      [...byCode().values()].flatMap((result) => result.all.flatMap((target) => target.code ?? [])),
    );
    return [...new Set(props.briefing.icd11)].filter((code) => !mapped.has(code));
  });
  const otherDocuments = createMemo(() => {
    const wanted = new Set(otherCodes());
    const result = new Map<string, MedicalDocumentSummary>();
    for (const document of props.availableDocuments ?? []) {
      if (!isIcd11Document(document)) continue;
      const code = icd11TitleCode(document.title);
      if (code && wanted.has(code)) result.set(code, document);
    }
    return result;
  });
  const openMapped = (code: string, documentId?: string | null) => {
    if (documentId && props.availableDocuments?.some((document) => document.id === documentId)) {
      openDocumentOverlay(documentId);
    } else {
      props.onOpenIcd?.(code);
    }
  };
  return (
    <div class="kr-brief__diagnoses">
      <Show
        when={!mapping.loading()}
        fallback={<SkeletonLines label="Загружаем соответствия МКБ-11" lines={6} />}
      >
        <For each={codes()}>
          {(code) => (
            <section class="kr-brief__diagnosis-group">
              <DiagnosisLink code={code} title={titles().get(code)} onOpenIcd={props.onOpenIcd} />
              <Show when={byCode().get(code)}>
                {(result) => (
                  <div class="kr-brief__mapping">
                    <span class="kr-brief__mapping-label">МКБ-11 (ВОЗ), справочно</span>
                    <Show when={!result().tablesAgree}>
                      <p class="kr-brief__mapping-note">
                        {result()
                          .labels.map((label) => label.text)
                          .join(' · ')}
                      </p>
                    </Show>
                    <For each={result().all}>
                      {(target) => (
                        <div class="kr-brief__mapping-target">
                          <DiagnosisLink
                            code={targetCodeText(target)}
                            title={target.title}
                            navigationCode={target.code ?? undefined}
                            onOpenIcd={
                              target.code
                                ? (code) => openMapped(code, target.documentId)
                                : undefined
                            }
                          />
                          <Show when={target.titleLanguage === 'en'}>
                            <p class="kr-brief__mapping-note">{ENGLISH_TITLE_MARK}</p>
                          </Show>
                          <Show when={target.clusterParts.length > 0}>
                            <For each={target.clusterParts}>
                              {(part) => (
                                <p class="kr-brief__mapping-note">
                                  {part.code} · {part.title}
                                </p>
                              )}
                            </For>
                          </Show>
                        </div>
                      )}
                    </For>
                  </div>
                )}
              </Show>
            </section>
          )}
        </For>
        <Show when={otherCodes().length > 0}>
          <h3 class="kr-brief__card-title">МКБ-11</h3>
          <For each={otherCodes()}>
            {(code) => {
              const document = () => otherDocuments().get(code);
              return (
                <DiagnosisLink
                  code={code}
                  title={document() ? icd11BareTitle(document()?.title ?? '') : undefined}
                  onOpenIcd={(value) => openMapped(value, document()?.id)}
                />
              );
            }}
          </For>
        </Show>
        <Show when={byCode().values().next().value?.citation}>
          {(citation) => <p class="kr-brief__mapping-note">{citation()}</p>}
        </Show>
      </Show>
    </div>
  );
}
