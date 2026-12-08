import { createMemo, createSignal, createUniqueId, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { ClinicalGlyph } from '@/components/ClinicalGlyph';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import { formatModuleBytes } from '@/features/modules/module-display';
import {
  LARGE_DOWNLOAD_BYTES,
  moduleDownloadPlan,
} from '@/features/onboarding/onboarding-downloads';
import {
  installState,
  recommendationsLabel,
  type Section,
  type SectionDrugGroup,
  sectionGlyph,
  substancesLabel,
} from '@/features/sections/section-model';
import {
  pendingSizeLabel,
  type SectionStatus,
  sectionSummary,
  selectionTotalLabel,
} from '@/features/sections/section-plan';
import { type SectionDownload, useSectionDownload } from '@/features/sections/use-section-download';
import { pluralRu } from '@/i18n/labels';

import '@/features/sections/section-downloads.css';

/** Where the list sits: inside the tour card (its body scrolls) or on a settings page. */
export type SectionDownloadsVariant = 'onboarding' | 'page';

/**
 * «Скачать по разделам»: a specialty is picked as a whole (its recommendations and the drug
 * packages they name), shown with what it contains and how much is left to download. One
 * component for the tour and Settings → Загрузки; the downloads go through the shared queue.
 */
export function SectionDownloads(props: {
  readonly onContentChanged: () => Promise<void>;
  readonly variant?: SectionDownloadsVariant;
}): JSX.Element {
  const download = useSectionDownload(props.onContentChanged);
  const [pendingRemoval, setPendingRemoval] = createSignal<readonly Section[]>([]);
  const removableSelection = createMemo(() =>
    (download.sections() ?? []).filter(
      (section) =>
        download.isSelected(section.id) &&
        download.status(section).queue === null &&
        (section.clinical.some(download.isInstalled) ||
          section.drugGroups.some((group) => group.modules.some(download.isInstalled))),
    ),
  );
  const removablePlan = createMemo(() => download.removalPlan(removableSelection()));
  const clearRemovableSelection = (): void => {
    for (const section of removableSelection()) {
      if (download.isSelected(section.id)) download.toggleSection(section.id);
    }
  };
  const removeSelectionLabel = (): string => {
    if (download.removingIds().size > 0) return 'Удаляем…';
    const count = removableSelection().length;
    const plan = removablePlan();
    const size = plan.bytes > 0 ? ` · ${formatModuleBytes(plan.bytes)}` : '';
    return `Удалить · ${count} ${pluralRu(count, 'раздел', 'раздела', 'разделов')}${size}`;
  };
  const variant = () => props.variant ?? 'page';
  const availableSections = createMemo(() =>
    (download.sections() ?? []).filter(
      (section) => download.status(section).install !== 'complete',
    ),
  );
  const installedSections = createMemo(() =>
    (download.sections() ?? []).filter(
      (section) => download.status(section).install === 'complete',
    ),
  );
  const selectedAvailableCount = createMemo(
    () => availableSections().filter((section) => download.isSelected(section.id)).length,
  );
  const allAvailableSelected = () =>
    availableSections().length > 0 && selectedAvailableCount() === availableSections().length;
  const toggleAllAvailable = (): void => {
    const list = availableSections();
    const shouldSelect = !allAvailableSelected();
    for (const section of list) {
      if (download.isSelected(section.id) !== shouldSelect) download.toggleSection(section.id);
    }
  };
  const totalLabel = () => {
    const count = variant() === 'page' ? selectedAvailableCount() : download.selectedCount();
    return selectionTotalLabel(count, download.plan());
  };
  const startDisabled = () => {
    const count = variant() === 'page' ? selectedAvailableCount() : download.selectedCount();
    return count === 0 || download.plan().pending.length === 0;
  };

  const renderActionBar = (): JSX.Element => (
    <div
      class="section-downloads__bar"
      classList={{ 'section-downloads__bar--sticky': variant() === 'onboarding' }}
    >
      <Button
        class="section-downloads__start"
        variant="primary"
        disabled={startDisabled()}
        icon={<AppGlyph name="download" />}
        onClick={() => void download.start()}
      >
        {download.problem() && download.selectedCount() > 0
          ? `Повторить · ${totalLabel()}`
          : totalLabel()}
      </Button>
      <Show when={(download.plan().bytes ?? 0) >= LARGE_DOWNLOAD_BYTES}>
        <p class="section-downloads__hint">Файл большой — лучше по Wi‑Fi. Загрузка идёт в фоне.</p>
      </Show>
    </div>
  );

  return (
    <div class="section-downloads" data-testid="section-downloads">
      <Show
        when={download.sections()}
        fallback={
          <p class="section-downloads__note" role="status">
            {download.failed() ? 'Список разделов не загрузился.' : 'Загружаем список разделов…'}
          </p>
        }
      >
        {(sections) => (
          <Show
            when={sections().length > 0}
            fallback={<p class="section-downloads__note">Разделы пока недоступны.</p>}
          >
            <Show
              when={variant() === 'page'}
              fallback={
                <>
                  <ul class="section-downloads__list" aria-label="Разделы медицины">
                    <For each={sections()}>
                      {(section) => <SectionItem section={section} download={download} />}
                    </For>
                  </ul>
                  {renderActionBar()}
                </>
              }
            >
              <Show when={availableSections().length > 0}>
                <div class="section-downloads__group-block">
                  <div class="section-downloads__group-head">
                    <h3 class="section-downloads__group-heading">
                      Доступно для загрузки{' '}
                      <span class="section-downloads__group-count">
                        {availableSections().length}
                      </span>
                    </h3>
                    <Show when={availableSections().length > 1}>
                      <button
                        type="button"
                        class="section-downloads__select-all"
                        onClick={toggleAllAvailable}
                      >
                        {allAvailableSelected() ? 'Снять выбор' : 'Выбрать все'}
                      </button>
                    </Show>
                  </div>
                  {renderActionBar()}
                  <ul class="section-downloads__list" aria-label="Доступные для загрузки разделы">
                    <For each={availableSections()}>
                      {(section) => <SectionItem section={section} download={download} />}
                    </For>
                  </ul>
                </div>
              </Show>
              <Show when={installedSections().length > 0}>
                <div class="section-downloads__group-block section-downloads__group-block--installed">
                  <div class="section-downloads__group-head">
                    <h3 class="section-downloads__group-heading">
                      Скачано на устройство{' '}
                      <span class="section-downloads__group-count">
                        {installedSections().length}
                      </span>
                    </h3>
                    <Show when={removableSelection().length > 0}>
                      <button
                        type="button"
                        class="section-downloads__select-all"
                        disabled={download.removingIds().size > 0}
                        onClick={clearRemovableSelection}
                      >
                        Снять выбор
                      </button>
                    </Show>
                  </div>
                  <ul class="section-downloads__list" aria-label="Скачанные разделы">
                    <For each={installedSections()}>
                      {(section) => <SectionItem section={section} download={download} />}
                    </For>
                  </ul>
                </div>
              </Show>
            </Show>
          </Show>
        )}
      </Show>
      <Show when={removablePlan().modules.length > 0 || download.removingIds().size > 0}>
        <section
          class="section-downloads__remove-bar"
          classList={{ 'section-downloads__remove-bar--onboarding': variant() === 'onboarding' }}
          aria-label="Удаление выбранных разделов"
        >
          <Button
            class="section-downloads__remove-action"
            variant="secondary"
            disabled={download.removingIds().size > 0}
            icon={<AppGlyph name="trash" class="section-downloads__remove-glyph" />}
            onClick={() => setPendingRemoval(removableSelection())}
          >
            {removeSelectionLabel()}
          </Button>
          <Button
            class="section-downloads__remove-clear"
            variant="icon"
            aria-label="Снять выбор удаляемых разделов"
            title="Снять выбор"
            disabled={download.removingIds().size > 0}
            icon={<AppGlyph name="close" class="section-downloads__remove-clear-glyph" />}
            onClick={clearRemovableSelection}
          />
        </section>
      </Show>
      <ConfirmationDialog
        open={pendingRemoval().length > 0}
        title="Удалить выбранное с устройства?"
        description={removalDescription(pendingRemoval(), download)}
        confirmLabel="Удалить"
        danger
        onConfirm={() => {
          const sections = pendingRemoval();
          setPendingRemoval([]);
          void download.removeSections(sections);
        }}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval([]);
        }}
      />
    </div>
  );
}

/** «Кардиология»: рекомендации и препараты, нужные только ей. Освободится около 210 МБ. */
function removalDescription(sections: readonly Section[], download: SectionDownload): string {
  if (sections.length === 0) return '';
  const plan = download.removalPlan(sections);
  const freed = plan.bytes > 0 ? ` Освободится около ${formatModuleBytes(plan.bytes)}.` : '';
  const shared = plan.keptShared > 0 ? ' Препараты, нужные другим разделам, останутся.' : '';
  const names = sections.map((section) => `«${section.title}»`).join(', ');
  const action = sections.length === 1 ? 'будет удалён' : 'будут удалены';
  return `${names} ${action} с устройства.${freed}${shared} Скачать можно снова.`;
}

function SectionItem(props: {
  readonly section: Section;
  readonly download: SectionDownload;
}): JSX.Element {
  const detailsId = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const status = (): SectionStatus => props.download.status(props.section);
  const complete = () => status().install === 'complete';
  const selected = () => props.download.isSelected(props.section.id);
  const queueText = (): string => {
    const { queue, progress } = status();
    if (queue === null) return '';
    const fraction = progress.byteProgress;
    if (queue === 'paused') return 'на паузе';
    if (queue === 'queued') return 'в очереди';
    return fraction === null ? 'скачивается…' : `скачивается · ${Math.floor(fraction * 100)} %`;
  };

  return (
    <li
      class="section-downloads__item"
      classList={{
        'section-downloads__item--selected': selected(),
        'section-downloads__item--complete': complete(),
      }}
    >
      <div class="section-downloads__row">
        <label class="section-downloads__select">
          <span class="section-downloads__selection">
            <ClinicalGlyph
              class={`section-downloads__glyph${complete() ? ' section-downloads__glyph--muted' : ''}`}
              name={sectionGlyph(props.section.id)}
            />
            <input
              class="section-downloads__check section-downloads__check--section"
              type="checkbox"
              checked={selected()}
              disabled={props.download.removingIds().size > 0}
              aria-label={`Выбрать «${props.section.title}»`}
              onChange={() => props.download.toggleSection(props.section.id)}
            />
          </span>
          <span class="section-downloads__copy">
            <span class="section-downloads__title">{props.section.title}</span>
            <span class="section-downloads__summary">
              {sectionSummary(props.section, props.download.skipped(), status())}
            </span>
          </span>
        </label>
        <Show when={status().queue !== null}>
          <span class="section-downloads__queue" role="status">
            <DownloadProgressMark
              class="section-downloads__mark"
              state={
                status().queue === 'queued' || status().queue === 'paused' ? 'queued' : 'running'
              }
              progress={status().progress.byteProgress}
            />
            <span class="section-downloads__queue-text">{queueText()}</span>
          </span>
        </Show>
        <button
          class="section-downloads__expand"
          type="button"
          aria-expanded={open()}
          aria-controls={detailsId}
          aria-label={`Состав раздела «${props.section.title}»`}
          onClick={() => setOpen((value) => !value)}
        >
          <AppGlyph
            name="caret-down"
            class={`section-downloads__caret${open() ? ' section-downloads__caret--open' : ''}`}
          />
        </button>
      </div>
      <Show when={open()}>
        <SectionContents id={detailsId} section={props.section} download={props.download} />
      </Show>
    </li>
  );
}

function SectionContents(props: {
  readonly id: string;
  readonly section: Section;
  readonly download: SectionDownload;
}): JSX.Element {
  const isInstalled = props.download.isInstalled;
  const clinicalPlan = () => moduleDownloadPlan(props.section.clinical, isInstalled);
  const clinicalState = () => installState(props.section.clinical, isInstalled);
  return (
    <div class="section-downloads__details" id={props.id}>
      <section class="section-downloads__part">
        <h4 class="section-downloads__part-title">Клинические рекомендации</h4>
        <p class="section-downloads__part-text">
          {[
            recommendationsLabel(props.section.clinical.length),
            pendingSizeLabel(clinicalPlan(), clinicalState()),
          ]
            .filter((part) => part !== '')
            .join(' · ')}
        </p>
      </section>
      <Show when={props.section.drugGroups.length > 0}>
        <section class="section-downloads__part">
          <h4 class="section-downloads__part-title">Препараты</h4>
          <p class="section-downloads__part-text">
            Группы АТХ с препаратами, которые названы в рекомендациях раздела: реестр ЕСКЛП и
            официальные инструкции ГРЛС. Ненужную группу можно снять.
          </p>
          <ul class="section-downloads__groups">
            <For each={props.section.drugGroups}>
              {(group) => (
                <DrugGroupRow section={props.section} group={group} download={props.download} />
              )}
            </For>
          </ul>
        </section>
      </Show>
      <section class="section-downloads__part section-downloads__part--soon">
        <h4 class="section-downloads__part-title">Формы</h4>
        <p class="section-downloads__part-text">Скоро: формы документов по специальности.</p>
      </section>
    </div>
  );
}

function DrugGroupRow(props: {
  readonly section: Section;
  readonly group: SectionDrugGroup;
  readonly download: SectionDownload;
}): JSX.Element {
  const plan = () => moduleDownloadPlan(props.group.modules, props.download.isInstalled);
  const state = () => installState(props.group.modules, props.download.isInstalled);
  return (
    <li class="section-downloads__group">
      <label class="section-downloads__group-select">
        <input
          class="section-downloads__check"
          type="checkbox"
          checked={props.download.isGroupIncluded(props.section.id, props.group.id)}
          onChange={() => props.download.toggleGroup(props.section.id, props.group.id)}
        />
        <span class="section-downloads__copy">
          <span class="section-downloads__group-title">{props.group.title}</span>
          <span class="section-downloads__summary">
            {[
              `${substancesLabel(props.group.medicationCount)} из рекомендаций`,
              pendingSizeLabel(plan(), state()),
            ]
              .filter((part) => part !== '')
              .join(' · ')}
          </span>
        </span>
      </label>
    </li>
  );
}
