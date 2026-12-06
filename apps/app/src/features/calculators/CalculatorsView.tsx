import type {
  CalculatorSchema,
  ContentModuleCatalogEntry,
  ContentModuleDownloadTask,
} from '@localmed/contracts';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DateField } from '@/components/DateField';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import { createDebouncedValue } from '@/components/debounced-value';
import { HelpSources } from '@/components/HelpSources';
import { ListGroup, ListRow } from '@/components/ListRow';
import { NavBack } from '@/components/NavBack';
import { notifyWithOpen } from '@/components/notify';
import { OverlayDialog } from '@/components/OverlayDialog';
import { Page } from '@/components/Page';
import { PatientPickerRow } from '@/components/PatientPickerRow';
import { QueryEmptyState } from '@/components/QueryEmptyState';
import { SkeletonLines } from '@/components/SkeletonLines';
import { Heading } from '@/components/Text';
import { CalculatorChart } from '@/features/calculators/CalculatorChart';
import {
  CalculatorSourcesBody,
  calculatorHelpSources,
} from '@/features/calculators/CalculatorInfo';
import { USER_CALCULATORS_EVENT } from '@/features/calculators/calculator-events';
import { consumeCalculatorLaunchDraft } from '@/features/calculators/calculator-launch-draft';
import {
  calculatorLinkValues,
  calculatorRouteQuery,
  shareCalculatorLink,
} from '@/features/calculators/calculator-link';
import { calculatorNumberInputAttributes } from '@/features/calculators/calculator-number-input';
import type {
  CalculatorInstallationState,
  CalculatorSectionId,
} from '@/features/calculators/calculator-packs';
import {
  CALCULATOR_PACKS_EVENT,
  CALCULATOR_SECTION_CATEGORY_IDS,
  CALCULATOR_SECTIONS,
  calculatorsInSection,
  installCalculator,
  installCalculatorSection,
  isCalculatorSectionComplete,
  isCalculatorSectionCore,
  isCalculatorSectionFromDatabase,
  loadCalculatorInstallationState,
  moduleIdForCalculatorSection,
  moduleIdsForCalculatorSection,
  removeCalculatorSection,
  setDatabaseCalculatorIds,
} from '@/features/calculators/calculator-packs';
import {
  calculationRecordOutputs,
  printCalculationRecord,
  shareCalculationRecord,
} from '@/features/calculators/calculator-print';
import {
  aggregateModuleDownloadView,
  calculatorQueryRank,
  clearDownloadedCalculators,
  findCalculator,
  getCalculatorRegistry,
  isCalculatorCatalogItem,
  isStreamedCalculator,
  registerDownloadedCalculator,
  searchCalculators,
} from '@/features/calculators/calculator-registry';
import { calculatorSectionPath } from '@/features/calculators/calculator-routing';
import {
  calculatorResultLayout,
  calculatorUsesPatientData,
  getCalculatorSchema,
} from '@/features/calculators/calculator-schema-catalog';
import {
  applyCalculatorInputChange,
  type CalculatorInputFact,
  type CalculatorSchemaEvaluation,
  calculatorInputFacts,
  calculatorInputOptions,
  calculatorInputSummary,
  calculatorSchemaInputsReady,
  calculatorSchemaMissingInputs,
  evaluateCalculatorSchema,
  initialCalculatorSchemaValues,
  toStoredCalculationResult,
} from '@/features/calculators/calculator-schema-engine';
import { streamCalculator } from '@/features/calculators/calculator-stream';
import type {
  AvailableCalculatorDefinition,
  CalculatorDefinition,
} from '@/features/calculators/calculator-types';
import type { StoredCalculationResult } from '@/features/calculators/clinical-calculations';
import { unitForQuantity } from '@/features/calculators/countable-unit';
import { EcgPhotoCaliper } from '@/features/calculators/EcgPhotoCaliper';
import { parsePediatricFeedingPlan } from '@/features/calculators/pediatric-feeding-plan';
import { RecentCalculatorsRow } from '@/features/calculators/RecentCalculatorsRow';
import { ScoreScale } from '@/features/calculators/ScoreScale';
import { scaledValueIds, warningsBesideScales } from '@/features/calculators/score-scale';
import { MyCalculatorsCard } from '@/features/calculators/user-calculator/MyCalculatorsCard';
import { UserCalculatorEditorPage } from '@/features/calculators/user-calculator/UserCalculatorEditorPage';
import { UserCalculatorsPage } from '@/features/calculators/user-calculator/UserCalculatorsPage';
import {
  parseUserCalculatorRoute,
  userCalculatorEditPath,
  userCalculatorNewPath,
  userCalculatorsPath,
} from '@/features/calculators/user-calculator/user-calculator-routing';
import type { DownloadTask } from '@/features/downloads/download-queue';
import { getDownloadQueue } from '@/features/downloads/download-service';
import {
  IDLE_MODULE_DOWNLOAD,
  isModuleDownloadBusy,
  type ModuleDownloadView,
  moduleDownloadStatusLabel,
} from '@/features/downloads/module-download-view';
import { FormFillFromConversation } from '@/features/form-fill/FormFillFromConversation';
import { calculatorConversationBinding } from '@/features/form-fill/form-fill-bindings';
import {
  contentModuleNeedsInstall,
  isModuleReleased,
} from '@/features/modules/local-packaged-modules';
import { MODULE_CATALOG, moduleForTool } from '@/features/modules/module-catalog';
import { formatModuleBytes } from '@/features/modules/module-display';
import { getContentModuleRuntime } from '@/features/modules/module-runtime-service';
import { listPendingModuleInstalls } from '@/features/modules/pending-module-installs';
import {
  attachedResultNoteTitle,
  snapshotCalculationForNote,
} from '@/features/notes/note-attached-results';
import { ItemFavoriteButton, toolItem } from '@/features/search/ToolPinControls';
import { PatientAgeNotice } from '@/features/tools/PatientAgeNotice';
import { ToolAgeBadge } from '@/features/tools/ToolAgeBadge';
import { ToolAgeFilterBar } from '@/features/tools/ToolAgeFilterBar';
import { filterByAge, type ToolAgeFilter } from '@/features/tools/tool-age-filter';
import { createToolAgeFilter } from '@/features/tools/tool-age-filter-state';
import { navigateBack, visitRoute } from '@/state/app-back';
import {
  getExperimentalModulesEnabled,
  getSpecialtyProfiles,
  getSplitNavigation,
  subscribeAppPreferences,
} from '@/state/app-preferences';
import {
  type CalculationRecord,
  createCalculationRecord,
  deleteCalculationRecord,
  loadCalculationHistory,
  saveCalculationRecord,
} from '@/state/calculation-history';
import { motionRate } from '@/state/motion';
import type { PatientProfile, PatientVaultSnapshot } from '@/state/patient-domain';
import { addPatientNote, createPatientCard, loadPatientNotes } from '@/state/patient-notes';
import {
  patientBoundCalculatorInputs,
  recordCalculatorResultForPatient,
} from '@/state/patient-tool-recording';
import {
  acknowledgePatientVaultUiCleared,
  isPatientVaultUnlocked,
  PATIENT_VAULT_EVENT,
  PATIENT_VAULT_LOCK_EVENT,
  readPatientVault,
} from '@/state/patient-vault';
import { loadRecentCalculatorIds, rememberRecentCalculator } from '@/state/recent-calculators';
import { rankCalculatorSectionsByProfile } from '@/state/specialty-profiles';
import { leaveTool, returnFromTool } from '@/state/tool-navigation';
import {
  createUserCalculator,
  listUserCalculators,
  type UserCalculator,
} from '@/state/user-calculators';

import './calculator-download-progress.css';

function readPendingModuleIds(): ReadonlySet<string> {
  try {
    return new Set(listPendingModuleInstalls().map((pending) => pending.moduleId));
  } catch {
    return new Set();
  }
}

function downloadMarkState(view: ModuleDownloadView): 'queued' | 'running' {
  return view.phase === 'queued' || view.phase === 'paused' ? 'queued' : 'running';
}

function CalculatorDownloadBar(props: {
  readonly view: ModuleDownloadView;
  readonly label: string;
  readonly class?: string;
}): JSX.Element {
  const determinate = () => props.view.fraction !== null;
  const scaleX = () => Math.max(0.02, Math.min(1, props.view.fraction ?? 0));
  return (
    <div
      class={`calculator-download-bar${props.class ? ` ${props.class}` : ''}`}
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.view.percent ?? undefined}
      data-testid="calculator-download-progress-bar"
    >
      <span
        class="calculator-download-bar__fill"
        classList={{ 'calculator-download-bar__fill--indeterminate': !determinate() }}
        style={determinate() ? { transform: `scaleX(${scaleX()})` } : undefined}
      />
    </div>
  );
}

/** The calculator address without the values a link carries after `?` (`calculator-link.ts`). */
function currentRoute(): string {
  return window.location.hash.replace(/^#\/?/u, '').split('?')[0] ?? '';
}

function relatedCategoriesForSection(
  sectionId: CalculatorSectionId,
): readonly { readonly id: string; readonly title: string }[] {
  return CALCULATOR_SECTION_CATEGORY_IDS[sectionId]
    .map((categoryId) => MODULE_CATALOG.categories.find((category) => category.id === categoryId))
    .filter((category) => category !== undefined)
    .map((category) => ({ id: category.id, title: category.title }));
}

function openRecommendationCategory(categoryId: string): void {
  window.location.hash = `#/modules/documents/category/${encodeURIComponent(categoryId)}`;
}

function formatNumber(value: number, precision = 4): string {
  return new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: precision,
    minimumFractionDigits: 0,
  }).format(value);
}

function maxSchemaStep(schema: CalculatorSchema): number {
  return Math.max(
    0,
    ...schema.inputs.map((input) => input.step),
    ...schema.steps.map((step) => step.stepRequired),
  );
}

function CalculatorCard(props: {
  readonly definition: CalculatorDefinition;
  readonly installed: boolean;
  readonly downloadView: ModuleDownloadView;
  readonly onOpen: (definition: AvailableCalculatorDefinition) => void;
  readonly onInstall: (definition: AvailableCalculatorDefinition) => void;
}): JSX.Element {
  const definition = props.definition;
  const disabled = (): boolean => definition.state !== 'available' || !props.installed;
  const busy = (): boolean => !props.installed && isModuleDownloadBusy(props.downloadView);
  const statusLabel = (): string => moduleDownloadStatusLabel(props.downloadView);
  const availableDefinition = (): AvailableCalculatorDefinition | undefined =>
    definition.state === 'available' ? definition : undefined;
  return (
    <Card class={`calculator-card${disabled() ? ' calculator-card--disabled' : ''}`}>
      <div class="calculator-card-meta" classList={{ 'calculator-card__muted': disabled() }}>
        <ToolAgeBadge scope={definition.ageScope} />
        <span>
          {definition.category === 'custom'
            ? 'Авторский'
            : definition.clinical
              ? 'Клинический'
              : 'Служебный'}
        </span>
        <span>
          {definition.state === 'planned'
            ? 'В плане'
            : props.installed
              ? 'На устройстве'
              : busy()
                ? statusLabel()
                : 'После скачивания'}
        </span>
      </div>
      <h2 classList={{ 'calculator-card__muted': disabled() }}>{definition.title}</h2>
      <p classList={{ 'calculator-card__muted': disabled() }}>{definition.summary}</p>
      <Show when={definition.state === 'available' && props.installed}>
        <button
          type="button"
          class="calculator-card-open-hit-area"
          aria-label={`Открыть «${definition.title}»`}
          data-testid={`calculator-open-${definition.id}`}
          onClick={() => {
            const available = availableDefinition();
            if (available) props.onOpen(available);
          }}
        />
      </Show>
      <Show when={definition.state === 'available'}>
        <div class="calculator-card__pins">
          <ItemFavoriteButton item={toolItem(definition.id, definition.title)} />
        </div>
      </Show>
      {definition.state === 'available' ? (
        !props.installed ? (
          <>
            <Show when={busy()}>
              <div class="calculator-card__progress" role="status">
                <span class="calculator-card__progress-label">{statusLabel()}</span>
                <CalculatorDownloadBar
                  view={props.downloadView}
                  label={`Загрузка «${definition.title}»`}
                />
              </div>
            </Show>
            <div class="calculator-card__actions">
              <Button
                type="button"
                variant="icon"
                class="calculator-card__download"
                classList={{ 'calculator-card__download--busy': busy() }}
                disabled={busy()}
                aria-label={
                  busy()
                    ? `${statusLabel()} — ${definition.title}`
                    : `Скачать «${definition.title}»${downloadSizeSuffix(definition)}`
                }
                title={
                  busy()
                    ? statusLabel()
                    : `Скачать «${definition.title}»${downloadSizeSuffix(definition)}`
                }
                onClick={() => {
                  const available = availableDefinition();
                  if (available && !busy()) props.onInstall(available);
                }}
                icon={
                  <Show
                    when={busy()}
                    fallback={<AppGlyph class="calculator-card__download-icon" name="download" />}
                  >
                    <DownloadProgressMark
                      state={downloadMarkState(props.downloadView)}
                      progress={props.downloadView.fraction}
                      busy={props.downloadView.fraction === null}
                    />
                  </Show>
                }
              />
            </div>
          </>
        ) : null
      ) : (
        <small class="calculator-card__muted">{definition.sourceRequirement}</small>
      )}
    </Card>
  );
}

/** Total download size in one figure: module names are an implementation detail here. */
function downloadSize(modules: readonly ContentModuleCatalogEntry[]): string {
  return formatModuleBytes(
    modules.reduce((sum, module) => sum + (module.sizes.downloadBytes ?? 0), 0),
  );
}

/** « · 3,4 МБ» for the module that carries a calculator, from the catalog; empty when unknown. */
function downloadSizeSuffix(definition: AvailableCalculatorDefinition): string {
  const moduleId =
    moduleForTool(definition.id)?.id ?? moduleIdForCalculatorSection(definition.category);
  const bytes = MODULE_CATALOG.modules.find((module) => module.id === moduleId)?.sizes
    .downloadBytes;
  return typeof bytes === 'number' ? ` · ${formatModuleBytes(bytes)}` : '';
}

/** «Скачать · 3,4 МБ»: the catalog size of what the download adds; plain «Скачать» when nothing is fetched. */
function downloadActionLabel(modules: readonly ContentModuleCatalogEntry[]): string {
  return modules.length === 0 ? 'Скачать' : `Скачать · ${downloadSize(modules)}`;
}

function CalculatorSectionCard(props: {
  readonly section: (typeof CALCULATOR_SECTIONS)[number];
  readonly installation: CalculatorInstallationState;
  readonly definitions: readonly CalculatorDefinition[];
  readonly downloadableModules: readonly ContentModuleCatalogEntry[];
  readonly downloadLabel: string;
  readonly downloadView: ModuleDownloadView;
  /** While a search is on: the titles of the tools in this section that match it. */
  readonly matchedTitles?: readonly string[] | undefined;
  readonly onOpenSection: (sectionId: CalculatorSectionId) => void;
  readonly onInstall: (sectionId: CalculatorSectionId) => void;
  readonly onRemove: (sectionId: CalculatorSectionId) => void;
}): JSX.Element {
  const allSectionDefinitions = () => calculatorsInSection(props.section.id, props.definitions);
  const availableCount = () =>
    allSectionDefinitions().filter((definition) => definition.state === 'available').length;
  const installedCount = () =>
    allSectionDefinitions().filter(
      (definition) =>
        definition.state === 'available' && props.installation.installedIds.has(definition.id),
    ).length;
  const complete = () =>
    isCalculatorSectionComplete(props.section.id, props.installation, props.definitions);
  const core = () => isCalculatorSectionCore(props.section.id, props.definitions);
  const bundled = () =>
    core() || isCalculatorSectionFromDatabase(props.section.id, props.definitions);
  const hasDownloads = () => props.downloadableModules.length > 0;
  const busy = () => isModuleDownloadBusy(props.downloadView);
  const statusLabel = () => moduleDownloadStatusLabel(props.downloadView);
  const removable = () => !busy() && !hasDownloads() && !bundled() && complete();

  /** A short value at the row's end: live progress while downloading, download size, or offline count. */
  const value = (): JSX.Element | undefined =>
    busy() ? (
      <span
        class="calculator-download-status"
        data-testid={`calculator-section-status-${props.section.id}`}
      >
        {statusLabel()}
      </span>
    ) : hasDownloads() ? (
      downloadSize(props.downloadableModules)
    ) : availableCount() === 0 ? (
      'Скоро'
    ) : bundled() ? undefined : (
      `${installedCount()} из ${availableCount()}`
    );

  return (
    <ListRow
      class="calculator-section"
      mainClass="calculator-section__main"
      data-testid={`calculator-section-${props.section.id}`}
      icon={props.section.icon}
      tone={props.section.tone}
      title={props.section.title}
      aria-label={`Открыть раздел «${props.section.title}»`}
      subtitle={
        <Show
          when={props.matchedTitles && props.matchedTitles.length > 0 ? props.matchedTitles : null}
          fallback={props.section.description}
        >
          {(titles) =>
            `${titles().slice(0, 3).join(' · ')}${titles().length > 3 ? ` · ещё ${titles().length - 3}` : ''}`
          }
        </Show>
      }
      value={value()}
      onClick={() => props.onOpenSection(props.section.id)}
      action={
        busy() || hasDownloads() || (availableCount() > 0 && !bundled()) ? (
          <button
            type="button"
            class="list-action"
            classList={{ 'list-action--remove': removable(), 'list-action--busy': busy() }}
            disabled={busy()}
            aria-label={
              busy()
                ? `${statusLabel()} — ${props.section.title}`
                : removable()
                  ? `Удалить раздел «${props.section.title}»`
                  : `${props.downloadLabel} — ${props.section.title}`
            }
            title={busy() ? statusLabel() : removable() ? 'Удалить раздел' : props.downloadLabel}
            onClick={() => {
              if (busy()) return;
              if (removable()) props.onRemove(props.section.id);
              else props.onInstall(props.section.id);
            }}
          >
            <Show
              when={busy()}
              fallback={
                <AppGlyph class="list-action__icon" name={removable() ? 'trash' : 'download'} />
              }
            >
              <DownloadProgressMark
                state={downloadMarkState(props.downloadView)}
                progress={props.downloadView.fraction}
                busy={props.downloadView.fraction === null}
              />
            </Show>
          </button>
        ) : undefined
      }
      details={
        busy() ? (
          <CalculatorDownloadBar
            class="calculator-download-bar--row"
            view={props.downloadView}
            label={`Загрузка раздела «${props.section.title}»`}
          />
        ) : undefined
      }
    />
  );
}

function CalculatorSectionPage(props: {
  readonly section: (typeof CALCULATOR_SECTIONS)[number];
  readonly installation: CalculatorInstallationState;
  readonly definitions: readonly CalculatorDefinition[];
  readonly downloadableModules: readonly ContentModuleCatalogEntry[];
  readonly downloadLabel: string;
  readonly downloadView: ModuleDownloadView;
  readonly calculatorDownloadView: (definition: CalculatorDefinition) => ModuleDownloadView;
  readonly ageFilter: ToolAgeFilter;
  readonly onAgeFilter: (filter: ToolAgeFilter) => void;
  readonly onOpen: (definition: AvailableCalculatorDefinition) => void;
  readonly onInstallCalculator: (definition: AvailableCalculatorDefinition) => void;
  readonly onBack: () => void;
  readonly onInstall: (sectionId: CalculatorSectionId) => void;
  readonly onRemove: (sectionId: CalculatorSectionId) => void;
}): JSX.Element {
  const definitions = () => calculatorsInSection(props.section.id, props.definitions);
  const visibleDefinitions = () => filterByAge(definitions(), props.ageFilter);
  const availableCount = () =>
    definitions().filter((definition) => definition.state === 'available').length;
  const complete = () =>
    isCalculatorSectionComplete(props.section.id, props.installation, props.definitions);
  const core = () => isCalculatorSectionCore(props.section.id, props.definitions);
  const bundled = () =>
    core() || isCalculatorSectionFromDatabase(props.section.id, props.definitions);
  const hasDownloads = () => props.downloadableModules.length > 0;
  const busy = () => isModuleDownloadBusy(props.downloadView);
  const statusLabel = () => moduleDownloadStatusLabel(props.downloadView);
  const removable = () => !busy() && !hasDownloads() && !bundled() && complete();

  return (
    <section class="calculator-section-page">
      <Page
        hero={PAGE_HEROES.calculators}
        class="calculator-section-page-header"
        navigation={
          <NavBack
            class="calculator-section-back"
            aria-label="К разделам калькуляторов"
            title="К разделам"
            onClick={props.onBack}
          />
        }
        title={<Heading depth={2}>{props.section.title}</Heading>}
        description={props.section.description}
        actions={
          <Show when={busy() || hasDownloads() || (!bundled() && availableCount() > 0)}>
            <Button
              type="button"
              variant="icon"
              class="calculator-section-action"
              classList={{
                'calculator-section-remove': removable(),
                'calculator-section-action--busy': busy(),
              }}
              disabled={busy()}
              aria-label={
                busy()
                  ? `${statusLabel()} — ${props.section.title}`
                  : removable()
                    ? `Удалить раздел «${props.section.title}»`
                    : `${props.downloadLabel} — ${props.section.title}`
              }
              title={busy() ? statusLabel() : removable() ? 'Удалить раздел' : props.downloadLabel}
              onClick={() => {
                if (busy()) return;
                if (removable()) props.onRemove(props.section.id);
                else props.onInstall(props.section.id);
              }}
              icon={
                <Show
                  when={busy()}
                  fallback={
                    <AppGlyph
                      class="calculator-section-action-icon"
                      name={removable() ? 'trash' : 'download'}
                    />
                  }
                >
                  <DownloadProgressMark
                    state={downloadMarkState(props.downloadView)}
                    progress={props.downloadView.fraction}
                    busy={props.downloadView.fraction === null}
                  />
                </Show>
              }
            />
          </Show>
        }
        headerFilter={
          availableCount() > 0
            ? {
                title: 'Фильтр калькуляторов',
                active: props.ageFilter !== 'all',
                content: (
                  <ToolAgeFilterBar
                    what={['калькулятор', 'калькулятора', 'калькуляторов']}
                    class="calculator-section-page__age-filter"
                    value={props.ageFilter}
                    onChange={props.onAgeFilter}
                    hidden={definitions().length - visibleDefinitions().length}
                  />
                ),
              }
            : undefined
        }
      />
      <Show when={busy() || hasDownloads()}>
        <div class="calculator-section-page__status" role="status">
          <Show
            when={busy()}
            fallback={`${props.downloadLabel} · ${downloadSize(props.downloadableModules)}`}
          >
            <div class="calculator-download-inline">
              <div class="calculator-download-inline__head">
                <DownloadProgressMark
                  state={downloadMarkState(props.downloadView)}
                  progress={props.downloadView.fraction}
                  busy={props.downloadView.fraction === null}
                />
                <span class="calculator-download-inline__label">{statusLabel()}</span>
              </div>
              <CalculatorDownloadBar
                view={props.downloadView}
                label={`Загрузка раздела «${props.section.title}»`}
              />
            </div>
          </Show>
        </div>
      </Show>
      <Show when={availableCount() === 0}>
        <p class="calculator-section-page__status" role="status">
          В этом разделе пока нет доступных калькуляторов. Инструменты находятся в подготовке.
        </p>
      </Show>
      <Show when={relatedCategoriesForSection(props.section.id).length > 0}>
        <div class="calculator-section-related">
          <span>По теме:</span>
          <For each={relatedCategoriesForSection(props.section.id)}>
            {(category) => (
              <button type="button" onClick={() => openRecommendationCategory(category.id)}>
                {category.title}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={availableCount() > 0 && visibleDefinitions().length === 0}>
        <p class="calculator-section-page__status" role="status">
          Для выбранного возраста в этом разделе нет калькуляторов. Выберите «Все», чтобы увидеть
          остальные.
        </p>
      </Show>
      <div class="calculator-catalog-grid">
        <For each={visibleDefinitions()}>
          {(definition) => (
            <CalculatorCard
              definition={definition}
              installed={props.installation.installedIds.has(definition.id)}
              downloadView={props.calculatorDownloadView(definition)}
              onOpen={props.onOpen}
              onInstall={props.onInstallCalculator}
            />
          )}
        </For>
      </div>
    </section>
  );
}

function CalculatorInputTooltip(props: {
  readonly inputId: string;
  readonly label: string;
  readonly text: string;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const tooltipId = `calculator-input-${props.inputId}-tooltip`;
  let root: HTMLSpanElement | undefined;
  createEffect(() => {
    if (!open()) return;
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && !root?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    onCleanup(() => document.removeEventListener('pointerdown', closeOnOutsidePointer));
  });
  return (
    <span class="calculator-form__tooltip" ref={root}>
      <button
        type="button"
        class="calculator-form__tooltip-button"
        aria-label={`Подсказка: ${props.label}`}
        aria-expanded={open()}
        aria-controls={tooltipId}
        onClick={() => setOpen((current) => !current)}
      >
        ?
      </button>
      <Show when={open()}>
        <span id={tooltipId} class="calculator-form__tooltip-content" role="tooltip">
          {props.text}
        </span>
      </Show>
    </span>
  );
}

function CalculatorForm(props: {
  readonly definition: AvailableCalculatorDefinition;
  readonly initialValues?: Readonly<Record<string, string | number>>;
  readonly inline?: boolean;
  readonly onRecord: (record: CalculationRecord) => void;
  /** The user changed a field: a result computed from the old values no longer matches the form. */
  readonly onEdit?: () => void;
  readonly onMessage: (message: string) => void;
}): JSX.Element {
  const [subjectLabel, setSubjectLabel] = createSignal('');
  const [patientId, setPatientId] = createSignal('');
  const [episodeId, setEpisodeId] = createSignal('');
  const [patientSnapshot, setPatientSnapshot] = createSignal<PatientVaultSnapshot>();
  // Generic input store for every schema-driven calculator (CALCULATOR_SCHEMA_BY_ID) — one field per
  // `schema.inputs[].id`, rendered dynamically below. Adding a new schema calculator needs no new signal.
  const [schemaValues, setSchemaValues] = createSignal<Record<string, string>>({});
  const [schemaStep, setSchemaStep] = createSignal(0);
  // A field the user has changed: only then does a disabled «Рассчитать» say what it is waiting for.
  const [schemaTouched, setSchemaTouched] = createSignal(false);
  const [schemaPreview, setSchemaPreview] = createSignal<CalculatorSchemaEvaluation>();
  let patientRefreshRequest = 0;
  const refreshPatients = (): void => {
    const request = ++patientRefreshRequest;
    if (!isPatientVaultUnlocked()) {
      const protectedForm = patientId() !== '';
      setPatientSnapshot(undefined);
      setPatientId('');
      setEpisodeId('');
      if (protectedForm) {
        setSubjectLabel('');
        setSchemaValues({});
        setSchemaPreview(undefined);
      }
      acknowledgePatientVaultUiCleared();
      return;
    }
    void readPatientVault()
      .then((snapshot) => {
        if (request === patientRefreshRequest && isPatientVaultUnlocked())
          setPatientSnapshot(snapshot);
      })
      .catch((cause) => {
        if (request !== patientRefreshRequest) return;
        setPatientSnapshot(undefined);
        props.onMessage(cause instanceof Error ? cause.message : 'Не удалось прочитать пациентов.');
      });
  };
  onMount(() => {
    refreshPatients();
    window.addEventListener(PATIENT_VAULT_EVENT, refreshPatients);
    window.addEventListener(PATIENT_VAULT_LOCK_EVENT, refreshPatients);
  });
  onCleanup(() => {
    patientRefreshRequest += 1;
    window.removeEventListener(PATIENT_VAULT_EVENT, refreshPatients);
    window.removeEventListener(PATIENT_VAULT_LOCK_EVENT, refreshPatients);
  });
  const schemaHasNextStep = (): boolean => {
    const schema = getCalculatorSchema(props.definition.id);
    return schema !== undefined && schemaStep() < maxSchemaStep(schema);
  };
  const missingInputLabels = (): readonly string[] => {
    const schema = getCalculatorSchema(props.definition.id);
    return schema ? calculatorSchemaMissingInputs(schema, schemaValues(), schemaStep()) : [];
  };
  const missingInputsHint = (): string => {
    if (!schemaTouched()) return '';
    const labels = missingInputLabels();
    return labels.length === 0 ? '' : `Нужно заполнить: ${labels.join(', ')}.`;
  };
  const schemaInputsReady = (): boolean => {
    const schema = getCalculatorSchema(props.definition.id);
    return (
      schema === undefined || calculatorSchemaInputsReady(schema, schemaValues(), schemaStep())
    );
  };
  const setSchemaValue = (id: string, fieldValue: string): void => {
    const schema = getCalculatorSchema(props.definition.id);
    props.onEdit?.();
    setSchemaTouched(true);
    setSchemaValues((previous) =>
      schema
        ? applyCalculatorInputChange(schema, previous, id, fieldValue)
        : { ...previous, [id]: fieldValue },
    );
  };
  const schemaDefinitionId = createMemo(() => props.definition.id);
  // «Заполнить по беседе» where the calculator declares how a conversation fills it.
  const conversationBinding = createMemo(() =>
    calculatorConversationBinding(getCalculatorSchema(props.definition.id)),
  );
  // A <select> shows its first <option> by default without firing onChange, so the reactive store never
  // learns that value on its own — without this, submitting before touching every dropdown reports the
  // untouched ones as missing. Reset to each select input's first option whenever the calculator changes.
  createEffect(
    on([schemaDefinitionId, () => props.initialValues], () => {
      const schema = getCalculatorSchema(props.definition.id);
      if (!schema) return;
      // A patient chosen for the previous tool stays only where the new one works with a card, and
      // then its fields fill the new inputs; a tool that takes typed numbers never writes to a card.
      const patient = calculatorUsesPatientData(schema) ? selectedPatient() : undefined;
      if (!patient && patientId() !== '') {
        setPatientId('');
        setEpisodeId('');
        setSubjectLabel('');
      }
      const snapshot = patientSnapshot();
      const bound =
        patient && snapshot ? patientBoundCalculatorInputs(schema, patient, snapshot) : {};
      setSchemaValues({
        ...initialCalculatorSchemaValues(schema),
        ...Object.fromEntries(
          Object.entries(bound).map(([id, fieldValue]) => [id, String(fieldValue)]),
        ),
        ...consumeCalculatorLaunchDraft(props.definition.id, schema.inputs),
        ...Object.fromEntries(
          Object.entries(props.initialValues ?? {}).map(([id, fieldValue]) => [
            id,
            String(fieldValue),
          ]),
        ),
      });
      setSchemaStep(0);
      setSchemaPreview(undefined);
      setSchemaTouched(false);
    }),
  );
  const usesPatientData = (): boolean =>
    calculatorUsesPatientData(getCalculatorSchema(props.definition.id));
  const patientProfiles = (): readonly PatientProfile[] => patientSnapshot()?.profiles ?? [];
  const selectedPatient = (): PatientProfile | undefined =>
    patientProfiles().find((profile) => profile.id === patientId());
  const patientEpisodes = () =>
    patientSnapshot()?.episodes.filter(
      (episode) => episode.patientId === patientId() && episode.status === 'open',
    ) ?? [];
  const selectPatient = (nextPatientId: string): void => {
    if (patientId() && patientId() !== nextPatientId) {
      setSchemaValues({});
      setSchemaPreview(undefined);
    }
    setPatientId(nextPatientId);
    setEpisodeId('');
    const patient = patientProfiles().find((profile) => profile.id === nextPatientId);
    setSubjectLabel(patient?.displayName ?? '');
    const schema = getCalculatorSchema(props.definition.id);
    const snapshot = patientSnapshot();
    if (patient && schema && snapshot) {
      const bound = patientBoundCalculatorInputs(schema, patient, snapshot);
      setSchemaValues((previous) => ({
        ...previous,
        ...Object.fromEntries(Object.entries(bound).map(([key, value]) => [key, String(value)])),
      }));
    }
  };

  const saveRecord = async (
    result: StoredCalculationResult,
    inputSummary: string,
    rawInputs: Readonly<Record<string, string | number>>,
  ): Promise<void> => {
    const record = createCalculationRecord({
      calculatorId: props.definition.id,
      subjectLabel: subjectLabel(),
      inputSummary,
      result,
      ...(patientId() ? { patientId: patientId() } : {}),
      ...(episodeId() ? { episodeId: episodeId() } : {}),
      definitionVersion: props.definition.version,
      normalizedInputs: rawInputs,
    });
    if (patientId()) {
      try {
        const schema = getCalculatorSchema(props.definition.id);
        const measurementDate = rawInputs['measurement_date'];
        const saved = await recordCalculatorResultForPatient({
          patientId: patientId(),
          ...(episodeId() ? { episodeId: episodeId() } : {}),
          recordId: record.id,
          calculatorId: props.definition.id,
          calculatorVersion: props.definition.version,
          title: props.definition.title,
          ...(schema ? { schema } : {}),
          result,
          rawInputs,
          occurredAt:
            typeof measurementDate === 'string'
              ? `${measurementDate}T00:00:00.000Z`
              : record.createdAt,
        });
        // Writing into a protected card is confirmed in words; the local save below is not (the
        // result's own header says it, and a toast would cover the result heading).
        props.onMessage(
          saved.created
            ? 'Результат записан в защищённую карточку.'
            : (saved.reason ?? 'Результат рассчитан без записи в динамику.'),
        );
      } catch (cause) {
        props.onMessage(
          cause instanceof Error ? cause.message : 'Не удалось записать результат в карточку.',
        );
        return;
      }
    } else {
      saveCalculationRecord(record);
    }
    props.onRecord(record);
  };

  const submit = async (): Promise<void> => {
    // Every calculator renders and submits through its declarative schema; the screen holds no
    // per-calculator case. See calculator-schema-catalog.ts.
    const schema = getCalculatorSchema(props.definition.id);
    if (!schema) {
      props.onMessage('Этот калькулятор пока недоступен.');
      return;
    }
    const isFinalStep = schemaStep() >= maxSchemaStep(schema);
    const evaluation = isFinalStep
      ? evaluateCalculatorSchema(schema, schemaValues())
      : evaluateCalculatorSchema(schema, schemaValues(), { maxStep: schemaStep() });
    if (!evaluation.ok) {
      props.onMessage(evaluation.error);
      return;
    }
    if (!isFinalStep) {
      setSchemaPreview(evaluation);
      setSchemaStep((step) => step + 1);
      props.onMessage('Базовая схема готова. Введите текущие потери для пересчёта.');
      return;
    }
    setSchemaPreview(undefined);
    const inputSummary = calculatorInputSummary(schema, schemaValues());
    await saveRecord(toStoredCalculationResult(evaluation), inputSummary, schemaValues());
  };

  return (
    <form
      noValidate
      class="calculator-form paper-card"
      classList={{ 'calculator-form--inline': props.inline ?? false }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Show when={usesPatientData()}>
        <PatientPickerRow
          profiles={patientProfiles()}
          patientId={patientId()}
          unlocked={patientSnapshot() !== undefined && isPatientVaultUnlocked()}
          onPatientChange={selectPatient}
          onSnapshotChange={(snapshot) => {
            patientRefreshRequest += 1;
            setPatientSnapshot(snapshot);
          }}
        />
        <PatientAgeNotice
          scope={props.definition.ageScope}
          birthDate={selectedPatient()?.birthDate}
        />
      </Show>

      <Show when={selectedPatient()}>
        <label class="calculator-form__field calculator-wide-field">
          <span>Осмотр</span>
          <select
            class="calculator-form__select"
            data-testid="calculator-episode-select"
            value={episodeId()}
            onChange={(event) => setEpisodeId(event.currentTarget.value)}
          >
            <option value="">Отдельное событие</option>
            <For each={patientEpisodes()}>
              {(episode) => (
                <option value={episode.id}>
                  {episode.title} · {new Date(episode.startedAt).toLocaleDateString('ru-RU')}
                </option>
              )}
            </For>
          </select>
        </label>
      </Show>

      <Show when={conversationBinding()}>
        {(binding) => (
          <FormFillFromConversation
            binding={binding()}
            onApply={(values) => {
              for (const [id, value] of values) setSchemaValue(id, String(value));
            }}
          />
        )}
      </Show>

      {/* Every declarative calculator (CALCULATOR_SCHEMA_BY_ID) renders its form here from
         schema.inputs — no hand-coded fields per calculator. Add one to calculator-schema-catalog.ts
         and it appears with no changes to this component. */}
      <Show when={getCalculatorSchema(props.definition.id)}>
        {(schema) => (
          <For each={schema().inputs.filter((input) => input.step <= schemaStep())}>
            {(input) => {
              const groupedRequirement = schema().inputRequirements.find((requirement) =>
                requirement.inputIds.includes(input.id),
              );
              const disabled = (): boolean =>
                input.requiresInput !== undefined && !schemaValues()[input.requiresInput];
              const disabledTitle = (): string | undefined => {
                if (!disabled()) return undefined;
                const required = schema().inputs.find(
                  (candidate) => candidate.id === input.requiresInput,
                );
                return required ? `Сначала заполните поле «${required.label}».` : undefined;
              };
              return (
                <div
                  class="calculator-form__field"
                  classList={{ 'calculator-form__field--checkbox': input.kind === 'checkbox' }}
                >
                  <div class="calculator-form__label-row">
                    <label class="calculator-form__label" for={`calculator-input-${input.id}`}>
                      {input.label}
                      {input.unit ? `, ${input.unit}` : ''}
                      {input.note ? ` — ${input.note}` : ''}
                      <Show when={input.required || groupedRequirement}>
                        <span
                          class="calculator-form__required-marker"
                          title={
                            input.required
                              ? 'Обязательное поле'
                              : 'Обязательно заполнить хотя бы одно поле этой группы'
                          }
                          aria-hidden="true"
                        >
                          *
                        </span>
                      </Show>
                    </label>
                    <Show when={input.labelTooltip}>
                      {(tooltip) => (
                        <CalculatorInputTooltip
                          inputId={input.id}
                          label={input.label}
                          text={tooltip()}
                        />
                      )}
                    </Show>
                  </div>
                  {input.kind === 'checkbox' ? (
                    <input
                      id={`calculator-input-${input.id}`}
                      class="calculator-form__checkbox"
                      type="checkbox"
                      disabled={disabled()}
                      title={disabledTitle()}
                      checked={(schemaValues()[input.id] ?? '0') === '1'}
                      onChange={(event) =>
                        setSchemaValue(input.id, event.currentTarget.checked ? '1' : '0')
                      }
                    />
                  ) : (input.options?.length ?? 0) > 0 ? (
                    <select
                      id={`calculator-input-${input.id}`}
                      class="calculator-form__select"
                      disabled={disabled()}
                      title={disabledTitle()}
                      value={
                        schemaValues()[input.id] ??
                        String(calculatorInputOptions(input, schemaValues())[0]?.value ?? '')
                      }
                      onChange={(event) => setSchemaValue(input.id, event.currentTarget.value)}
                    >
                      <For each={calculatorInputOptions(input, schemaValues())}>
                        {(option) => <option value={String(option.value)}>{option.label}</option>}
                      </For>
                    </select>
                  ) : input.kind === 'date' ? (
                    <DateField
                      id={`calculator-input-${input.id}`}
                      label={input.label}
                      hideLabel
                      disabled={disabled()}
                      value={schemaValues()[input.id] ?? ''}
                      onChange={(next) => setSchemaValue(input.id, next)}
                    />
                  ) : input.kind === 'text' ? (
                    <input
                      id={`calculator-input-${input.id}`}
                      type="text"
                      disabled={disabled()}
                      title={disabledTitle()}
                      value={schemaValues()[input.id] ?? ''}
                      onInput={(event) => setSchemaValue(input.id, event.currentTarget.value)}
                    />
                  ) : (
                    <input
                      id={`calculator-input-${input.id}`}
                      type="number"
                      {...calculatorNumberInputAttributes(input)}
                      disabled={disabled()}
                      title={disabledTitle()}
                      value={schemaValues()[input.id] ?? ''}
                      onInput={(event) => setSchemaValue(input.id, event.currentTarget.value)}
                    />
                  )}
                </div>
              );
            }}
          </For>
        )}
      </Show>

      <Show when={getCalculatorSchema(props.definition.id)}>
        {(schema) => (
          <For
            each={schema().inputRequirements.filter(
              (requirement) =>
                !requirement.inputIds.some((id) => {
                  const value = schemaValues()[id];
                  return value !== undefined && value !== '';
                }),
            )}
          >
            {(requirement) => (
              <p class="calculator-form__requirement" role="note">
                * {requirement.message}
              </p>
            )}
          </For>
        )}
      </Show>

      <Show when={schemaPreview()}>
        {(preview) => (
          <section class="calculator-step-preview" aria-live="polite">
            <p class="calculator-step-preview__title">Базовая схема</p>
            <div class="calculator-output-list">
              <For each={preview().outputs}>
                {(output) =>
                  output.kind === 'visual' ? (
                    <CalculatorChart title={output.label} spec={output.chart} />
                  ) : (
                    <div>
                      <span>{output.label}</span>
                      <strong>
                        {output.kind === 'text'
                          ? output.text
                          : output.kind === 'number'
                            ? `${formatNumber(output.value, output.displayPrecision)} ${unitForQuantity(output.value, output.displayPrecision, output.unit)}`
                            : ''}
                      </strong>
                    </div>
                  )
                }
              </For>
            </div>
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                setSchemaStep(0);
                setSchemaPreview(undefined);
              }}
            >
              Изменить возраст и массу
            </Button>
            <Show when={preview().warnings.length > 0}>
              <div class="calculator-warnings">
                <For each={preview().warnings}>{(warning) => <p>{warning.message}</p>}</For>
              </div>
            </Show>
          </section>
        )}
      </Show>

      <Show when={!schemaInputsReady() && missingInputsHint()}>
        {(hint) => (
          <p class="calculator-form__missing" role="status" data-testid="calculator-missing">
            {hint()}
          </p>
        )}
      </Show>
      <Button
        class="calculator-submit"
        type="submit"
        variant="primary"
        data-testid="calculator-submit"
        disabled={!schemaInputsReady()}
        icon={<AppGlyph name="calculator" />}
      >
        <Show when={schemaHasNextStep()} fallback="Рассчитать и сохранить">
          Показать схему
        </Show>
      </Button>
    </form>
  );
}

/** What the result was calculated from, as label/value pairs instead of one dense line. */
function InputFacts(props: {
  readonly record: CalculationRecord;
  readonly definition: AvailableCalculatorDefinition;
}): JSX.Element {
  const facts = (): readonly CalculatorInputFact[] => {
    const schema = getCalculatorSchema(props.definition.id);
    const inputs = props.record.normalizedInputs;
    // A converter's own result lines («Исходное значение 2,5 кг», «Результат 2 500 г») already say it.
    return schema?.clinical && inputs ? calculatorInputFacts(schema, inputs) : [];
  };
  return (
    <Show
      when={facts().length > 0}
      fallback={
        <Show
          when={
            props.record.inputSummary.trim() && getCalculatorSchema(props.definition.id)?.clinical
          }
        >
          <p class="calculator-input-facts__summary">{props.record.inputSummary}</p>
        </Show>
      }
    >
      <dl class="calculator-input-facts" aria-label="Исходные данные">
        <For each={facts()}>
          {(fact) => (
            <div class="calculator-input-facts__item">
              <dt class="calculator-input-facts__label">{fact.label}</dt>
              <Show when={fact.value}>
                {(value) => <dd class="calculator-input-facts__value">{value()}</dd>}
              </Show>
            </div>
          )}
        </For>
      </dl>
    </Show>
  );
}

function CalculationResultPanel(props: {
  readonly record: CalculationRecord;
  readonly definition: AvailableCalculatorDefinition;
  readonly inline?: boolean;
  readonly onDelete?: () => void;
  readonly onMessage: (message: string) => void;
}): JSX.Element {
  const [notes, setNotes] = createSignal(loadPatientNotes());
  const [noteOpen, setNoteOpen] = createSignal(false);
  const [detailsOpen, setDetailsOpen] = createSignal<'formula' | 'sources' | null>(null);
  const [selectedCardId, setSelectedCardId] = createSignal('');
  const [newCardTitle, setNewCardTitle] = createSignal('');

  const outputs = () => calculationRecordOutputs(props.record);
  // A value drawn on a score scale is not repeated as a plain tile, nor is the text the scale writes.
  const plainOutputs = () => {
    const scaled = scaledValueIds(props.record.result.scales);
    return outputs().filter((item) => item.id === undefined || !scaled.has(item.id));
  };
  // A warning every calculator repeats («используйте как часть клинического решения») is not
  // drawn under the result: it waits in «Источники и ограничения».
  const GENERAL_WARNING_CODES: ReadonlySet<string> = new Set(['decision-support']);
  const besideWarnings = () =>
    warningsBesideScales(props.record.result.warnings, props.record.result.scales).filter(
      (warning) => !GENERAL_WARNING_CODES.has(warning.code),
    );
  const generalWarnings = () =>
    props.record.result.warnings.filter((warning) => GENERAL_WARNING_CODES.has(warning.code));
  const feedingPlan = () =>
    calculatorResultLayout(props.record.calculatorId) === 'feeding-plan' &&
    'textValues' in props.record.result
      ? parsePediatricFeedingPlan(props.record.result.textValues)
      : undefined;

  const saveToNote = (): void => {
    let cardId = selectedCardId();
    if (!cardId) {
      const title = newCardTitle().trim() || props.record.subjectLabel.trim();
      if (!title) {
        props.onMessage('Выберите карточку пациента или укажите название новой карточки.');
        return;
      }
      const next = createPatientCard(title, 'Карточка создана из медицинского калькулятора.');
      cardId = next.cards[0]?.id ?? '';
      setNotes(next);
      setSelectedCardId(cardId);
    }
    if (!cardId) {
      props.onMessage('Не удалось создать карточку пациента.');
      return;
    }
    const attachment = snapshotCalculationForNote(props.record);
    const next = addPatientNote(cardId, '', null, { attachedResults: [attachment] });
    const saved = next.notes
      .filter((note) => note.cardId === cardId)
      .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    if (!saved?.attachedResults?.some((item) => item.recordId === attachment.recordId)) {
      props.onMessage('Не удалось записать расчёт в заметку.');
      return;
    }
    setNotes(next);
    setNoteOpen(false);
    props.onMessage('Расчёт записан в карточку пациента.');
  };

  let resultElement: HTMLElement | undefined;
  // A fresh result is brought into view (it lands below the form); smooth unless animations are off.
  createEffect(
    on(
      () => props.record.id,
      () => {
        if (props.inline) return;
        const frame = requestAnimationFrame(() => {
          resultElement?.scrollIntoView({
            behavior: motionRate() === 0 ? 'auto' : 'smooth',
            block: 'start',
          });
        });
        onCleanup(() => cancelAnimationFrame(frame));
      },
    ),
  );

  return (
    <section
      ref={resultElement}
      class="calculator-result paper-card"
      classList={{ 'calculator-result--inline': props.inline ?? false }}
      data-testid="calculator-result"
    >
      <Show
        when={feedingPlan()}
        fallback={
          <>
            <header>
              <p class="archive-kicker">
                {props.record.patientId
                  ? 'Результат в защищённой карточке'
                  : 'Результат · сохранён на устройстве'}
              </p>
              <h2>{props.definition.shortTitle}</h2>
            </header>
            <Show when={plainOutputs().length > 0}>
              <div
                class="calculator-output-list"
                classList={{ 'calculator-output-list--dense': plainOutputs().length > 3 }}
              >
                <For each={plainOutputs()}>
                  {(item) => (
                    <div>
                      <span>{item.label}</span>
                      <strong>{item.display}</strong>
                    </div>
                  )}
                </For>
              </div>
            </Show>
            <For each={props.record.result.scales ?? []}>
              {(scale) => <ScoreScale spec={scale} />}
            </For>
            <For each={props.record.result.visuals ?? []}>
              {(chart, index) => (
                <CalculatorChart
                  title={chart.title ?? `График ${index() + 1}`}
                  spec={chart}
                  {...(chart.heightPx === undefined ? {} : { heightPx: chart.heightPx })}
                />
              )}
            </For>
            <InputFacts record={props.record} definition={props.definition} />
            <div class="calculator-result-details">
              <Button
                variant="icon"
                class="calculator-result-details__button"
                aria-label="Формула и шаги"
                title="Формула и шаги"
                icon={<AppGlyph name="list" />}
                onClick={() => setDetailsOpen('formula')}
              />
              <Button
                variant="icon"
                class="calculator-result-details__button"
                aria-label="Источники и ограничения"
                title="Источники и ограничения"
                icon={<AppGlyph name="book-open" />}
                onClick={() => setDetailsOpen('sources')}
              />
            </div>
            <Show when={besideWarnings().length > 0}>
              <div class="calculator-warnings">
                <For each={besideWarnings()}>{(warning) => <p>{warning.message}</p>}</For>
              </div>
            </Show>
          </>
        }
      >
        {(plan) => (
          <article class="calculator-output-list calculator-output-list--feeding feeding-ration">
            <header class="feeding-ration__header">
              <p class="feeding-ration__kicker">Рацион на один день</p>
              <h2 class="feeding-ration__title">Рацион ребёнка</h2>
              <p class="feeding-ration__meta">
                {props.record.subjectLabel || 'Имя не указано'} · {plan().details}
              </p>
            </header>
            <p class="feeding-ration__guide">{plan().guide}</p>
            <dl class="feeding-ration__summary">
              <div class="feeding-ration__summary-item">
                <dt class="feeding-ration__summary-label">Частота</dt>
                <dd class="feeding-ration__summary-value">{plan().frequency}</dd>
              </div>
              <div class="feeding-ration__summary-item">
                <dt class="feeding-ration__summary-label">За сутки</dt>
                <dd class="feeding-ration__summary-value">{plan().dailyVolume}</dd>
              </div>
              <div class="feeding-ration__summary-item">
                <dt class="feeding-ration__summary-label">Калорийность</dt>
                <dd class="feeding-ration__summary-value">{plan().dailyCalories}</dd>
              </div>
            </dl>
            <Show when={plan().allergyPlan}>
              <p class="feeding-ration__allergy">{plan().allergyPlan}</p>
            </Show>
            <section class="feeding-ration__table-wrap" aria-label="Кормления">
              <table class="feeding-ration__table">
                <thead>
                  <tr>
                    <th class="feeding-ration__heading" scope="col">
                      Время
                    </th>
                    <th class="feeding-ration__heading" scope="col">
                      Что предложить
                    </th>
                    <th class="feeding-ration__heading" scope="col">
                      Объём
                    </th>
                    <th class="feeding-ration__heading" scope="col">
                      Ккал
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={plan().meals}>
                    {(meal) => (
                      <tr class="feeding-ration__meal">
                        <th class="feeding-ration__cell feeding-ration__cell--time" scope="row">
                          {meal.time}
                        </th>
                        <td class="feeding-ration__cell">{meal.food}</td>
                        <td class="feeding-ration__cell feeding-ration__cell--number">
                          {meal.volume}
                        </td>
                        <td class="feeding-ration__cell feeding-ration__cell--number">
                          {meal.calories}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </section>
            <Show when={plan().calendar.length > 0}>
              <section class="feeding-ration__calendar">
                <h3 class="feeding-ration__calendar-title">Календарь введения прикорма</h3>
                <ol class="feeding-ration__calendar-list">
                  <For each={plan().calendar}>
                    {(item) => (
                      <li class="feeding-ration__calendar-item">
                        <b class="feeding-ration__calendar-day">{item.day}</b>
                        {item.instruction}
                      </li>
                    )}
                  </For>
                </ol>
              </section>
            </Show>
            <span class="feeding-ration__emoji" aria-hidden="true">
              👩‍🍼
            </span>
          </article>
        )}
      </Show>

      <div class="calculator-result-actions">
        <Button
          variant="icon"
          aria-label="Распечатать"
          title="Распечатать"
          icon={<AppGlyph name="printer" />}
          onClick={() =>
            printCalculationRecord(props.record, attachedResultNoteTitle(notes(), props.record.id))
          }
        />
        <Button
          variant="icon"
          aria-label="Поделиться"
          title="Поделиться"
          icon={<AppGlyph name="share" />}
          onClick={() => {
            void shareCalculationRecord(props.record)
              .then((mode) => {
                props.onMessage(
                  mode === 'shared' ? 'Расчёт передан.' : 'Расчёт и ссылка скопированы.',
                );
              })
              .catch(() => props.onMessage('Не удалось поделиться расчётом.'));
          }}
        />
        <Button
          variant="icon"
          class="calculator-result-actions__record"
          aria-label="Записать"
          title="Записать в карточку пациента"
          icon={<AppGlyph name="notes" />}
          data-testid="calculator-save-note"
          onClick={() => setNoteOpen((open) => !open)}
        />
        <Show when={props.onDelete}>
          {(onDelete) => (
            <Button
              variant="icon"
              class="calculator-result-actions__delete"
              aria-label="Удалить"
              title="Удалить"
              icon={<AppGlyph name="trash" />}
              onClick={onDelete()}
            />
          )}
        </Show>
      </div>

      <OverlayDialog
        open={detailsOpen() !== null}
        title={detailsOpen() === 'formula' ? 'Формула и шаги' : 'Источники и ограничения'}
        onClose={() => setDetailsOpen(null)}
      >
        <Show when={detailsOpen() === 'formula'}>
          <p>{props.record.result.formula}</p>
          <ol class="calculator-trace">
            <For each={props.record.result.trace}>
              {(step) => (
                <li>
                  <strong>{step.label}</strong>
                  <code>{step.expression}</code>
                  <span>
                    {formatNumber(step.value, 8)} {unitForQuantity(step.value, 8, step.unit)}
                  </span>
                </li>
              )}
            </For>
          </ol>
        </Show>
        <Show when={detailsOpen() === 'sources'}>
          <CalculatorSourcesBody definition={props.definition} />
          <HelpSources sources={calculatorHelpSources(props.definition)} defaultOpen />
          <For each={generalWarnings()}>{(warning) => <p>{warning.message}</p>}</For>
        </Show>
      </OverlayDialog>

      <Show when={noteOpen()}>
        <div class="calculator-note-panel">
          <label>
            <span>Существующая карточка</span>
            <select
              class="calculator-note-panel__select"
              value={selectedCardId()}
              onChange={(event) => setSelectedCardId(event.currentTarget.value)}
            >
              <option value="">Создать новую карточку</option>
              <For each={notes().cards}>
                {(card) => <option value={card.id}>{card.title}</option>}
              </For>
            </select>
          </label>
          <Show when={!selectedCardId()}>
            <label>
              <span>Название новой карточки</span>
              <input
                class="calculator-note-panel__input"
                value={newCardTitle()}
                placeholder={props.record.subjectLabel || 'Пациент'}
                onInput={(event) => setNewCardTitle(event.currentTarget.value)}
              />
            </label>
          </Show>
          <Button
            type="button"
            class="calculator-note-panel__save"
            variant="primary"
            onClick={saveToNote}
          >
            Записать результат
          </Button>
        </div>
      </Show>
    </section>
  );
}

export function InlineCalculatorWorkspace(props: {
  readonly definition: AvailableCalculatorDefinition;
  readonly initialValues?: Readonly<Record<string, string | number>>;
}): JSX.Element {
  const [activeRecord, setActiveRecord] = createSignal<CalculationRecord>();
  const notify = (message: string): void => {
    toast(message, { duration: 3200 });
  };
  const clearProtectedResult = (): void => {
    if (activeRecord()?.patientId) setActiveRecord(undefined);
  };

  createEffect(() => {
    const calculatorId = props.definition.id;
    setActiveRecord((record) => (record?.calculatorId === calculatorId ? record : undefined));
  });
  onMount(() => window.addEventListener(PATIENT_VAULT_LOCK_EVENT, clearProtectedResult));
  onCleanup(() => window.removeEventListener(PATIENT_VAULT_LOCK_EVENT, clearProtectedResult));

  return (
    <div class="inline-calculator-workspace">
      <Show
        when={props.definition.surface === 'ecg-photo'}
        fallback={
          <CalculatorForm
            definition={props.definition}
            {...(props.initialValues === undefined ? {} : { initialValues: props.initialValues })}
            inline
            onMessage={notify}
            onRecord={setActiveRecord}
            onEdit={() => setActiveRecord(undefined)}
          />
        }
      >
        <EcgPhotoCaliper />
      </Show>
      <Show when={activeRecord()}>
        {(record) => (
          <CalculationResultPanel
            record={record()}
            definition={props.definition}
            inline
            onMessage={notify}
          />
        )}
      </Show>
    </div>
  );
}

export function CalculatorsView(): JSX.Element {
  const floating = new URLSearchParams(window.location.search).has('minimed-floating');
  const [route, setRoute] = createSignal(currentRoute());
  // The values a calculator link carries (`#/calculators/<id>?<input>=<value>`).
  const [linkQuery, setLinkQuery] = createSignal(calculatorRouteQuery(window.location.hash));
  const [query, setQuery] = createSignal('');
  const settledQuery = createDebouncedValue(query, 150);
  const [installation, setInstallation] = createSignal<CalculatorInstallationState>(
    loadCalculatorInstallationState(getCalculatorRegistry()),
  );
  const [toolsReady, setToolsReady] = createSignal(false);
  const [toolsError, setToolsError] = createSignal('');
  const [calculatorRegistry, setCalculatorRegistry] = createSignal(getCalculatorRegistry());
  const [experimentalModulesEnabled, setExperimentalModulesEnabled] = createSignal(
    getExperimentalModulesEnabled(),
  );
  const [specialtyProfiles, setSpecialtyProfiles] = createSignal<readonly string[]>(
    getSpecialtyProfiles(),
  );
  const [history, setHistory] = createSignal<readonly CalculationRecord[]>(
    loadCalculationHistory(),
  );
  const [activeRecord, setActiveRecord] = createSignal<CalculationRecord>();
  const [pendingDeletion, setPendingDeletion] = createSignal<{
    readonly kind: 'section' | 'record';
    readonly id: string;
    readonly title: string;
  } | null>(null);
  const refresh = (): void => {
    const next = currentRoute();
    // Every root tab shares one global location.hash, and this view stays mounted (hidden, not
    // unmounted) while another tab is active — a hashchange for a different tab is not our concern.
    // Reacting to it would null out `selected()` and unmount the open CalculatorForm, silently
    // discarding whatever the user had already typed in.
    if (next !== '' && !next.startsWith('calculators')) return;
    if (!document.documentElement.classList.contains('using-root-view-transition')) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    setRoute(next);
    setLinkQuery(calculatorRouteQuery(window.location.hash));
  };
  const refreshInstallation = (): void => {
    setInstallation(loadCalculatorInstallationState(calculatorRegistry()));
  };
  const [userCalculatorCount, setUserCalculatorCount] = createSignal(listUserCalculators().length);
  // The registry already follows the doctor's calculators; this view only has to re-read it.
  const refreshUserCalculators = (): void => {
    const next = getCalculatorRegistry();
    setCalculatorRegistry(next);
    setInstallation(loadCalculatorInstallationState(next));
    setUserCalculatorCount(listUserCalculators().length);
  };
  let downloadedToolsRefresh: Promise<void> | undefined;
  const refreshDownloadedTools = (): Promise<void> => {
    if (downloadedToolsRefresh) return downloadedToolsRefresh;
    downloadedToolsRefresh = (async () => {
      const runtime = getContentModuleRuntime(MODULE_CATALOG);
      await runtime.whenLocalPackagedModulesReady();
      const definitions = await runtime.listInstalledToolDefinitions();
      clearDownloadedCalculators();
      definitions.forEach(registerDownloadedCalculator);
      const next = getCalculatorRegistry();
      setCalculatorRegistry(next);
      setDatabaseCalculatorIds(
        definitions
          .filter((definition) => definition.kind === 'calculator')
          .map((definition) => definition.id),
      );
      setInstallation(loadCalculatorInstallationState(next));
      setToolsError('');
      setToolsReady(true);
    })()
      .catch((cause: unknown) => {
        setToolsError(
          cause instanceof Error ? cause.message : 'Не удалось прочитать локальные инструменты.',
        );
        throw cause;
      })
      .finally(() => {
        downloadedToolsRefresh = undefined;
      });
    return downloadedToolsRefresh;
  };
  const downloadQueue = getDownloadQueue();
  const [queueTasks, setQueueTasks] = createSignal<readonly DownloadTask[]>(downloadQueue.list());
  const [pendingModuleIds, setPendingModuleIds] = createSignal<ReadonlySet<string>>(
    readPendingModuleIds(),
  );
  const [runtimeTasks, setRuntimeTasks] = createSignal<readonly ContentModuleDownloadTask[]>(
    getContentModuleRuntime(MODULE_CATALOG).listTasks(),
  );
  const [startingModuleIds, setStartingModuleIds] = createSignal<ReadonlySet<string>>(new Set());
  const markModulesStarting = (moduleIds: readonly string[], active: boolean): void => {
    if (moduleIds.length === 0) return;
    setStartingModuleIds((previous) => {
      const next = new Set(previous);
      for (const moduleId of moduleIds) {
        if (active) next.add(moduleId);
        else next.delete(moduleId);
      }
      return next;
    });
  };
  let unsubscribeToolTasks: (() => void) | undefined;
  let unsubscribeDownloadQueue: (() => void) | undefined;
  let unsubscribeAppPreferences: (() => void) | undefined;
  const handleStorage = (event: StorageEvent): void => {
    if (!event.key || event.key === 'minimed.calculator-packs.v1') refreshInstallation();
  };
  const clearProtectedResult = (): void => {
    if (activeRecord()?.patientId) setActiveRecord(undefined);
  };
  onMount(() => {
    window.addEventListener('hashchange', refresh);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(CALCULATOR_PACKS_EVENT, refreshInstallation);
    window.addEventListener(USER_CALCULATORS_EVENT, refreshUserCalculators);
    window.addEventListener(PATIENT_VAULT_LOCK_EVENT, clearProtectedResult);
    const syncQueue = (): void => {
      setQueueTasks(downloadQueue.list());
      setPendingModuleIds(readPendingModuleIds());
    };
    syncQueue();
    unsubscribeDownloadQueue = downloadQueue.subscribe(syncQueue);
    const runtime = getContentModuleRuntime(MODULE_CATALOG);
    setRuntimeTasks(runtime.listTasks());
    unsubscribeToolTasks = runtime.subscribe((task) => {
      setRuntimeTasks(runtime.listTasks());
      if (task.state === 'completed')
        void refreshDownloadedTools().catch((cause: unknown) => notify(String(cause)));
    });
    unsubscribeAppPreferences = subscribeAppPreferences((preferences) => {
      setExperimentalModulesEnabled(preferences.experimentalModulesEnabled);
      setSpecialtyProfiles(preferences.specialtyProfiles);
    });
    void refreshDownloadedTools().catch((cause: unknown) => notify(String(cause)));
  });
  onCleanup(() => window.removeEventListener('hashchange', refresh));
  onCleanup(() => window.removeEventListener('storage', handleStorage));
  onCleanup(() => window.removeEventListener(CALCULATOR_PACKS_EVENT, refreshInstallation));
  onCleanup(() => window.removeEventListener(USER_CALCULATORS_EVENT, refreshUserCalculators));
  onCleanup(() => window.removeEventListener(PATIENT_VAULT_LOCK_EVENT, clearProtectedResult));
  onCleanup(() => unsubscribeToolTasks?.());
  onCleanup(() => unsubscribeDownloadQueue?.());
  onCleanup(() => unsubscribeAppPreferences?.());
  const notify = (text: string): void => {
    toast(text, { duration: 3200 });
  };

  const slug = createMemo(() => route().split('/')[1] ?? '');
  // The form stays mounted when the link goes from one tool straight to another; the result of the
  // tool left behind must not stay under the new one's title.
  createEffect(on(slug, () => setActiveRecord(undefined), { defer: true }));
  const userRoute = createMemo(() => parseUserCalculatorRoute(route()));
  // `#/calculators/mine/new` makes a draft and continues in its editor; replacing the entry keeps
  // «back» from creating a second draft.
  createEffect(
    on(
      () => userRoute()?.kind,
      (kind) => {
        if (kind !== 'new') return;
        // `on` keeps the body untracked: saving fires events whose handlers read other signals, and
        // tracking those would run this effect again before the new hash arrives (a second draft).
        try {
          const created = createUserCalculator();
          window.location.replace(
            `${window.location.pathname}${window.location.search}${userCalculatorEditPath(created.id)}`,
          );
        } catch (cause) {
          notify(cause instanceof Error ? cause.message : 'Не удалось создать калькулятор.');
          window.location.hash = userCalculatorsPath();
        }
      },
    ),
  );
  const openUserCalculator = (model: UserCalculator): void => {
    setActiveRecord(undefined);
    visitRoute(`#/calculators/${encodeURIComponent(model.id)}`);
  };
  const showMyCalculatorsCard = (): boolean => {
    const needle = settledQuery().trim().toLocaleLowerCase('ru-RU');
    return (
      needle === '' ||
      'мои калькуляторы'.includes(needle) ||
      searched().some((definition) => definition.category === 'custom')
    );
  };
  const selectedSection = createMemo(() => {
    const parts = route().split('/');
    if (parts[1] !== 'section') return undefined;
    return CALCULATOR_SECTIONS.find((section) => section.id === parts[2]);
  });
  const routeDefinition = createMemo(() => {
    calculatorRegistry();
    return slug() ? findCalculator(slug()) : undefined;
  });
  // A calculator whose section is not installed is read on its own (`calculator-stream.ts`): the
  // page shows skeleton lines meanwhile and the section download only when the read fails.
  const [streaming, setStreaming] = createSignal<'idle' | 'loading' | 'failed'>('idle');
  // A link to a tool this build does not know (renamed, removed, mistyped) says so above the list
  // instead of silently showing the list.
  const unknownSlug = createMemo(
    () =>
      slug() !== '' &&
      slug() !== 'section' &&
      !userRoute() &&
      !routeDefinition() &&
      streaming() !== 'loading',
  );
  const runnable = (definition: CalculatorDefinition | undefined): boolean =>
    definition?.state === 'available' &&
    (installation().installedIds.has(definition.id) || isStreamedCalculator(definition.id));
  createEffect(
    on(slug, (current) => {
      setStreaming('idle');
      if (!current || current === 'section' || userRoute()) return;
      const definition = untrack(routeDefinition);
      if (definition && (definition.state !== 'available' || untrack(() => runnable(definition)))) {
        return;
      }
      let id = current;
      try {
        id = definition?.id ?? decodeURIComponent(current);
      } catch {
        return;
      }
      setStreaming('loading');
      void streamCalculator(id).then((result) => {
        if (untrack(slug) !== current) return;
        if (result === 'ready') {
          setCalculatorRegistry(getCalculatorRegistry());
          setStreaming('idle');
        } else {
          setStreaming('failed');
        }
      });
    }),
  );
  const selected = createMemo<AvailableCalculatorDefinition | undefined>(() => {
    const definition = routeDefinition();
    return definition?.state === 'available' && runnable(definition) ? definition : undefined;
  });
  // The link's values for the open calculator, the same object while they stay the same (the form
  // refills itself whenever this changes).
  const linkValues = createMemo<Readonly<Record<string, string>>>(
    () => {
      const definition = selected();
      const schema = definition ? getCalculatorSchema(definition.id) : undefined;
      return schema ? calculatorLinkValues(linkQuery(), schema.inputs) : {};
    },
    {},
    { equals: (left, right) => JSON.stringify(left) === JSON.stringify(right) },
  );
  const [ageFilter, setAgeFilter] = createToolAgeFilter();
  const [recentIds, setRecentIds] = createSignal(loadRecentCalculatorIds());
  // A calculator counts as used once its workspace opens, from the list, a search card or a link.
  // Dedicated non-calculator surfaces (e.g. ECG photo editor) stay out of the calculators list.
  createEffect(
    on(selected, (definition) => {
      if (definition && isCalculatorCatalogItem(definition)) {
        setRecentIds(rememberRecentCalculator(definition.id));
      }
    }),
  );
  const catalogDefinitions = createMemo(() => calculatorRegistry().filter(isCalculatorCatalogItem));
  const recentCalculators = createMemo(() => {
    const registry = catalogDefinitions();
    const installed = installation().installedIds;
    return filterByAge(
      recentIds().flatMap((id) => {
        const definition = findCalculator(id, registry);
        return definition?.state === 'available' && installed.has(definition.id)
          ? [definition]
          : [];
      }),
      ageFilter(),
    );
  });
  const searched = createMemo(() => {
    calculatorRegistry();
    return searchCalculators(settledQuery()).filter(isCalculatorCatalogItem);
  });
  const filtered = createMemo(() => filterByAge(searched(), ageFilter()));
  /** The tools of a section that the search matches, closest first. */
  const sectionMatches = (sectionId: CalculatorSectionId): readonly CalculatorDefinition[] =>
    calculatorsInSection(sectionId, filtered()).toSorted(
      (left, right) =>
        calculatorQueryRank(left, settledQuery()) - calculatorQueryRank(right, settledQuery()),
    );
  // With a search on, the section holding the closest hit comes first; otherwise profile-matched
  // specialty sections rise to the top cleanly.
  const visibleSections = createMemo(() => {
    const sections = rankCalculatorSectionsByProfile(
      CALCULATOR_SECTIONS.filter(
        (section) =>
          section.id !== 'custom' && calculatorsInSection(section.id, filtered()).length > 0,
      ),
      specialtyProfiles(),
    );
    if (settledQuery().trim() === '') return sections;
    const best = (sectionId: CalculatorSectionId): number =>
      Math.min(
        ...sectionMatches(sectionId).map((tool) => calculatorQueryRank(tool, settledQuery())),
      );
    return sections.toSorted((left, right) => best(left.id) - best(right.id));
  });
  const installedModules = createMemo(() => {
    calculatorRegistry();
    return new Map(
      getContentModuleRuntime(MODULE_CATALOG)
        .listInstalled()
        .map((module) => [module.moduleId, module] as const),
    );
  });
  const installedModuleIds = createMemo<ReadonlySet<string>>(
    () => new Set(installedModules().keys()),
  );
  const downloadableModulesForSection = (
    sectionId: CalculatorSectionId,
  ): readonly ContentModuleCatalogEntry[] => {
    experimentalModulesEnabled();
    const moduleIds = moduleIdsForCalculatorSection(sectionId, MODULE_CATALOG.modules);
    const sectionAlreadyAvailable =
      isCalculatorSectionCore(sectionId, catalogDefinitions()) ||
      isCalculatorSectionFromDatabase(sectionId, catalogDefinitions());
    const candidateIds = sectionAlreadyAvailable
      ? moduleIds.filter((moduleId) => moduleId !== moduleIdForCalculatorSection(sectionId))
      : moduleIds;
    return candidateIds
      .map((moduleId) => MODULE_CATALOG.modules.find((module) => module.id === moduleId))
      .filter(
        (module): module is ContentModuleCatalogEntry =>
          module !== undefined &&
          isModuleReleased(module) &&
          contentModuleNeedsInstall(module, installedModules().get(module.id)),
      );
  };

  const sectionDownloadView = (sectionId: CalculatorSectionId): ModuleDownloadView => {
    const moduleIds = downloadableModulesForSection(sectionId).map((module) => module.id);
    if (moduleIds.length === 0) return IDLE_MODULE_DOWNLOAD;
    return aggregateModuleDownloadView({
      moduleIds,
      installedIds: installedModuleIds(),
      queueTasks: queueTasks(),
      runtimeTasks: runtimeTasks(),
      pendingModuleIds: pendingModuleIds(),
      startingModuleIds: startingModuleIds(),
    });
  };

  const calculatorDownloadView = (definition: CalculatorDefinition): ModuleDownloadView => {
    if (definition.state !== 'available' || installation().installedIds.has(definition.id)) {
      return IDLE_MODULE_DOWNLOAD;
    }
    const moduleId =
      moduleForTool(definition.id)?.id ?? moduleIdForCalculatorSection(definition.category);
    if (!moduleId) return IDLE_MODULE_DOWNLOAD;
    return aggregateModuleDownloadView({
      moduleIds: [moduleId],
      installedIds: installedModuleIds(),
      queueTasks: queueTasks(),
      runtimeTasks: runtimeTasks(),
      pendingModuleIds: pendingModuleIds(),
      startingModuleIds: startingModuleIds(),
    });
  };

  const sectionDownloadLabel = (sectionId: CalculatorSectionId): string => {
    const modules = downloadableModulesForSection(sectionId);
    if (modules.some((module) => installedModules().has(module.id))) return 'Есть обновление';
    return isCalculatorSectionComplete(sectionId, installation(), catalogDefinitions())
      ? 'Скачать дополнения'
      : 'Скачать раздел';
  };

  const openCalculator = (definition: AvailableCalculatorDefinition): void => {
    setActiveRecord(undefined);
    window.location.hash = `#/calculators/${definition.slug}`;
  };

  const backToCatalog = (): void => {
    setActiveRecord(undefined);
    navigateBack(getSplitNavigation() ? '#/calculators' : '#/search');
  };

  const backFromCalculator = (): void => {
    setActiveRecord(undefined);
    if (returnFromTool()) return;
    const definition = selected();
    if (!getSplitNavigation()) {
      navigateBack('#/search');
      return;
    }
    if (definition?.state === 'available') {
      navigateBack(calculatorSectionPath(definition.category));
      return;
    }
    backToCatalog();
  };

  const openSection = (sectionId: CalculatorSectionId): void => {
    setQuery('');
    window.location.hash = calculatorSectionPath(sectionId);
  };

  const installToolModule = async (moduleId: string | undefined, refresh = true): Promise<void> => {
    if (!moduleId) return;
    const runtime = getContentModuleRuntime(MODULE_CATALOG);
    const module = MODULE_CATALOG.modules.find((entry) => entry.id === moduleId);
    if (!module) throw new Error('Модуль инструментов не найден в каталоге.');
    const installed = runtime.listInstalled().find((item) => item.moduleId === moduleId);
    if (!contentModuleNeedsInstall(module, installed)) return;
    const task = runtime.install(module);
    const completed = await runtime.wait(task.id);
    if (completed.state !== 'completed') {
      throw new Error('Не удалось скачать модуль инструментов.');
    }
    if (refresh) await refreshDownloadedTools();
  };

  const installSection = (sectionId: CalculatorSectionId): void => {
    if (isModuleDownloadBusy(sectionDownloadView(sectionId))) return;
    const modules = downloadableModulesForSection(sectionId);
    const hasBundledCalculator = calculatorsInSection(sectionId, catalogDefinitions()).some(
      (definition) => definition.state === 'available',
    );
    if (modules.length === 0 && !hasBundledCalculator) return;
    const moduleIds = modules.map((module) => module.id);
    markModulesStarting(moduleIds, true);
    void (async () => {
      // One notice that turns from «Скачиваем…» into the result the moment the download is done;
      // connecting the tools afterwards runs in the background and never keeps the notice up.
      const notice = toast.loading('Скачиваем модуль…');
      try {
        for (const module of modules) await installToolModule(module.id, false);
        const section = CALCULATOR_SECTIONS.find((candidate) => candidate.id === sectionId);
        notifyWithOpen(
          `«${section?.title ?? 'Раздел'}» скачан. Инструменты доступны офлайн.`,
          () => {
            window.location.hash = calculatorSectionPath(sectionId);
          },
          { id: notice },
        );
        await refreshDownloadedTools();
        setInstallation(installCalculatorSection(sectionId, calculatorRegistry()));
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : 'Не удалось скачать раздел.', {
          id: notice,
        });
      } finally {
        markModulesStarting(moduleIds, false);
      }
    })();
  };
  const requestInstallCalculator = (definition: AvailableCalculatorDefinition): void => {
    if (isModuleDownloadBusy(calculatorDownloadView(definition))) return;
    const moduleId =
      moduleForTool(definition.id)?.id ?? moduleIdForCalculatorSection(definition.category);
    if (moduleId) markModulesStarting([moduleId], true);
    void (async () => {
      const notice = toast.loading('Скачиваем модуль…');
      try {
        await installToolModule(moduleId, false);
        notifyWithOpen(
          `«${definition.title}» скачан. Инструмент доступен офлайн.`,
          () => openCalculator(definition),
          { id: notice },
        );
        await refreshDownloadedTools();
        if (!getCalculatorSchema(definition.id))
          throw new Error('Схема инструмента отсутствует в скачанном модуле.');
        setInstallation(installCalculator(definition.id, calculatorRegistry()));
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : 'Не удалось скачать инструмент.', {
          id: notice,
        });
      } finally {
        if (moduleId) markModulesStarting([moduleId], false);
      }
    })();
  };

  const removeSection = (sectionId: CalculatorSectionId): void => {
    const section = CALCULATOR_SECTIONS.find((candidate) => candidate.id === sectionId);
    if (section) setPendingDeletion({ kind: 'section', id: sectionId, title: section.title });
  };

  const requestDeleteRecord = (record: CalculationRecord): void => {
    const definition = findCalculator(record.calculatorId);
    setPendingDeletion({
      kind: 'record',
      id: record.id,
      title: definition?.state === 'available' ? definition.shortTitle : 'Расчёт',
    });
  };

  const confirmDeletion = (): void => {
    const pending = pendingDeletion();
    setPendingDeletion(null);
    if (!pending) return;
    if (pending.kind === 'section') {
      setInstallation(
        removeCalculatorSection(pending.id as CalculatorSectionId, calculatorRegistry()),
      );
      notify('Раздел удалён. История расчётов сохранена.');
      return;
    }
    setHistory(deleteCalculationRecord(pending.id));
    setActiveRecord(undefined);
    notify('Расчёт удалён.');
  };

  const openHistoryRecord = (record: CalculationRecord): void => {
    const definition = findCalculator(record.calculatorId);
    if (definition?.state !== 'available') return;
    setActiveRecord(record);
    window.location.hash = `#/calculators/${definition.slug}`;
  };

  return (
    <section class="calculators-page page-surface page-grain" aria-label="Медицинские калькуляторы">
      <Show
        when={userRoute()}
        keyed
        fallback={
          <Show
            when={selected()}
            fallback={
              <Show
                when={selectedSection()}
                fallback={
                  <Show
                    when={
                      routeDefinition()?.state === 'available' &&
                      !installation().installedIds.has(routeDefinition()?.id ?? '')
                        ? routeDefinition()
                        : undefined
                    }
                    fallback={
                      <>
                        <Page
                          hero={PAGE_HEROES.calculators}
                          class="calculators-heading"
                          {...(getSplitNavigation()
                            ? {}
                            : {
                                navigation: (
                                  <NavBack
                                    class="knowledge-back-button"
                                    aria-label="Назад"
                                    onClick={backToCatalog}
                                  />
                                ),
                              })}
                          icon={<AppGlyph name="calculator" class="page__icon-glyph" />}
                          title={<Heading depth={1}>Калькуляторы</Heading>}
                          headerSearch={{
                            value: query(),
                            onInput: setQuery,
                            placeholder: 'Калькуляторы',
                            ariaLabel: 'Поиск калькуляторов',
                          }}
                          headerFilter={{
                            title: 'Фильтр калькуляторов',
                            active: ageFilter() !== 'all',
                            content: (
                              <ToolAgeFilterBar
                                what={['калькулятор', 'калькулятора', 'калькуляторов']}
                                class="calculators-heading__age-filter"
                                value={ageFilter()}
                                onChange={setAgeFilter}
                                hidden={searched().length - filtered().length}
                              />
                            ),
                          }}
                        />
                        <Show when={unknownSlug()}>
                          <p class="calculators-heading__missing" role="status">
                            Инструмент по этой ссылке не найден.
                          </p>
                        </Show>

                        <Show when={showMyCalculatorsCard()}>
                          <MyCalculatorsCard
                            count={userCalculatorCount()}
                            onOpen={() => {
                              setQuery('');
                              window.location.hash = userCalculatorsPath();
                            }}
                          />
                        </Show>

                        <Show when={settledQuery().trim() === ''}>
                          <RecentCalculatorsRow
                            calculators={recentCalculators()}
                            onOpen={openCalculator}
                          />
                        </Show>

                        <Show
                          when={filtered().length > 0 || showMyCalculatorsCard()}
                          fallback={
                            <QueryEmptyState
                              {...(searched().length > 0
                                ? {
                                    message:
                                      'Для выбранного возраста ничего не найдено. Выберите «Все», чтобы увидеть остальные.',
                                  }
                                : {})}
                            />
                          }
                        >
                          <ListGroup class="calculator-section-list" label="Разделы калькуляторов">
                            <For each={visibleSections()}>
                              {(section) => (
                                <CalculatorSectionCard
                                  section={section}
                                  matchedTitles={
                                    settledQuery().trim() === ''
                                      ? undefined
                                      : sectionMatches(section.id).map((tool) => tool.title)
                                  }
                                  installation={installation()}
                                  definitions={catalogDefinitions()}
                                  downloadableModules={downloadableModulesForSection(section.id)}
                                  downloadLabel={sectionDownloadLabel(section.id)}
                                  downloadView={sectionDownloadView(section.id)}
                                  onOpenSection={openSection}
                                  onInstall={installSection}
                                  onRemove={removeSection}
                                />
                              )}
                            </For>
                          </ListGroup>
                        </Show>

                        <Show when={history().length > 0}>
                          <section class="calculator-history">
                            <h2>Последние расчёты</h2>
                            <div>
                              <For each={history()}>
                                {(record) => (
                                  <button type="button" onClick={() => openHistoryRecord(record)}>
                                    <strong>
                                      {findCalculator(record.calculatorId, calculatorRegistry())
                                        ?.title ?? record.calculatorId}
                                    </strong>
                                    <span>{record.subjectLabel || record.inputSummary}</span>
                                    <small>
                                      {new Intl.DateTimeFormat('ru-RU', {
                                        dateStyle: 'short',
                                        timeStyle: 'short',
                                      }).format(new Date(record.createdAt))}
                                    </small>
                                  </button>
                                )}
                              </For>
                            </div>
                          </section>
                        </Show>
                      </>
                    }
                  >
                    {(definition) => {
                      const section = CALCULATOR_SECTIONS.find(
                        (candidate) => candidate.id === definition().category,
                      );
                      const downloadView = () => sectionDownloadView(definition().category);
                      const busy = () => isModuleDownloadBusy(downloadView());
                      return (
                        <section class="calculator-pack-required">
                          <Page
                            hero={PAGE_HEROES.calculators}
                            class="calculator-pack-required__header"
                            navigation={
                              <NavBack
                                class="knowledge-back-button"
                                aria-label="К разделам калькуляторов"
                                onClick={backToCatalog}
                              />
                            }
                            title={
                              <Heading depth={3} class="calculator-subpage-title">
                                {definition().title}
                              </Heading>
                            }
                            description={section?.title ?? 'Раздел калькуляторов'}
                          />
                          <div class="calculator-pack-required__body paper-card" role="status">
                            <Show
                              when={toolsReady() && !toolsError() && streaming() !== 'loading'}
                              fallback={
                                <Show
                                  when={toolsError()}
                                  fallback={
                                    <SkeletonLines label="Открываем калькулятор" lines={3} />
                                  }
                                >
                                  <p class="calculator-pack-required__text">{toolsError()}</p>
                                </Show>
                              }
                            >
                              <p class="calculator-pack-required__text">
                                Инструмент входит в раздел «{section?.title ?? 'калькуляторов'}».
                                Скачайте его один раз — дальше работает без сети.
                              </p>
                              <Button
                                class="calculator-pack-required__download"
                                variant="primary"
                                disabled={busy()}
                                icon={
                                  <Show when={busy()} fallback={<AppGlyph name="download" />}>
                                    <DownloadProgressMark
                                      state={downloadMarkState(downloadView())}
                                      progress={downloadView().fraction}
                                      busy={downloadView().fraction === null}
                                    />
                                  </Show>
                                }
                                onClick={() => installSection(definition().category)}
                              >
                                {busy()
                                  ? moduleDownloadStatusLabel(downloadView())
                                  : downloadActionLabel(
                                      downloadableModulesForSection(definition().category),
                                    )}
                              </Button>
                              <Show when={busy()}>
                                <div class="calculator-pack-required__progress">
                                  <CalculatorDownloadBar
                                    view={downloadView()}
                                    label={`Загрузка раздела «${section?.title ?? 'калькуляторов'}»`}
                                  />
                                </div>
                              </Show>
                            </Show>
                          </div>
                        </section>
                      );
                    }}
                  </Show>
                }
              >
                {(section) => (
                  <CalculatorSectionPage
                    section={section()}
                    installation={installation()}
                    definitions={catalogDefinitions()}
                    downloadableModules={downloadableModulesForSection(section().id)}
                    downloadLabel={sectionDownloadLabel(section().id)}
                    downloadView={sectionDownloadView(section().id)}
                    calculatorDownloadView={calculatorDownloadView}
                    ageFilter={ageFilter()}
                    onAgeFilter={setAgeFilter}
                    onOpen={openCalculator}
                    onBack={backToCatalog}
                    onInstall={installSection}
                    onInstallCalculator={requestInstallCalculator}
                    onRemove={removeSection}
                  />
                )}
              </Show>
            }
          >
            {(definition) => (
              <Show
                when={definition().surface !== 'ecg-photo'}
                fallback={
                  // The ECG editor is a full-screen flow with no description page behind it.
                  <EcgPhotoCaliper onExit={leaveTool} />
                }
              >
                <div class="calculator-workspace">
                  <Page
                    hero={floating ? undefined : PAGE_HEROES.calculators}
                    class="calculator-subpage-header"
                    navigation={
                      <NavBack
                        class="knowledge-back-button"
                        aria-label="Назад"
                        onClick={backFromCalculator}
                      />
                    }
                    title={
                      <Heading
                        depth={3}
                        class={
                          floating
                            ? 'calculator-subpage-title calculator-subpage-title--compact'
                            : 'calculator-subpage-title'
                        }
                      >
                        {definition().title}
                      </Heading>
                    }
                    titleFill={floating}
                    description={floating ? undefined : definition().summary}
                    helpTitle={floating ? 'Как это работает' : 'Информация'}
                    help={
                      <>
                        <p>{definition().summary}</p>
                        <CalculatorSourcesBody definition={definition()} />
                      </>
                    }
                    helpSources={calculatorHelpSources(definition())}
                    actions={
                      <div class="calculator-subpage-actions">
                        <Show when={definition().category !== 'custom'}>
                          <Button
                            type="button"
                            variant="icon"
                            class="calculator-subpage-share"
                            aria-label="Ссылка на калькулятор"
                            title="Ссылка на калькулятор"
                            icon={<AppGlyph name="share" />}
                            onClick={() => {
                              void shareCalculatorLink({
                                calculatorId: definition().id,
                                title: definition().title,
                                inputs: getCalculatorSchema(definition().id)?.inputs ?? [],
                              })
                                .then((mode) => {
                                  if (mode === 'copied') notify('Ссылка скопирована.');
                                })
                                .catch((cause: unknown) => {
                                  // Closing the share sheet is not a failure.
                                  if (
                                    cause instanceof DOMException &&
                                    cause.name === 'AbortError'
                                  ) {
                                    return;
                                  }
                                  notify('Не удалось поделиться ссылкой.');
                                });
                            }}
                          />
                        </Show>
                        <Show when={definition().category === 'custom'}>
                          <Button
                            type="button"
                            variant="icon"
                            class="calculator-subpage-edit"
                            data-testid="calculator-edit-own"
                            aria-label="Изменить калькулятор"
                            title="Изменить калькулятор"
                            icon={<AppGlyph name="edit" />}
                            onClick={() => {
                              // calculator ⇄ editor is a round trip, not a pile of entries
                              visitRoute(userCalculatorEditPath(definition().slug));
                            }}
                          />
                        </Show>
                      </div>
                    }
                  />

                  <CalculatorForm
                    definition={definition()}
                    initialValues={linkValues()}
                    onMessage={notify}
                    onRecord={(record) => {
                      setActiveRecord(record);
                      setHistory(loadCalculationHistory());
                    }}
                    onEdit={() => setActiveRecord(undefined)}
                  />

                  <Show when={activeRecord()}>
                    {(record) => (
                      <CalculationResultPanel
                        record={record()}
                        definition={definition()}
                        onMessage={notify}
                        onDelete={() => {
                          requestDeleteRecord(record());
                        }}
                      />
                    )}
                  </Show>
                </div>
              </Show>
            )}
          </Show>
        }
      >
        {(current) =>
          current.kind === 'edit' ? (
            <UserCalculatorEditorPage
              id={current.id}
              onBack={() => navigateBack(userCalculatorsPath())}
              onOpen={openUserCalculator}
              onMessage={notify}
            />
          ) : current.kind === 'new' ? null : (
            <UserCalculatorsPage
              onBack={() => navigateBack('#/calculators')}
              onCreate={() => {
                window.location.hash = userCalculatorNewPath();
              }}
              onOpen={openUserCalculator}
              onEdit={(id) => {
                window.location.hash = userCalculatorEditPath(id);
              }}
              onMessage={notify}
            />
          )
        }
      </Show>

      <ConfirmationDialog
        open={pendingDeletion() !== null}
        title="Удалить?"
        description={`«${pendingDeletion()?.title ?? ''}» будет удалён. Это действие нельзя отменить.`}
        confirmLabel="Удалить"
        danger
        onConfirm={confirmDeletion}
        onOpenChange={(open) => {
          if (!open) setPendingDeletion(null);
        }}
      />
    </section>
  );
}
