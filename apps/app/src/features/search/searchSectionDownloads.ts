import type {
  ContentModuleCatalog,
  ContentModuleCatalogEntry,
  MedicalDocumentSummary,
} from '@localmed/contracts';
import { createTimeSlicer } from '@localmed/search-lexical';
import { CALCULATOR_REGISTRY } from '@/features/calculators/calculator-registry';
import { isUserCalculatorId } from '@/features/calculators/user-calculator/user-calculator-ids';
import { ICD11_COLLECTION } from '@/features/icd11/icd11-document';
import { medicationDocumentGroups } from '@/features/medications/medicationGroups';
import { isModuleReleasedWith } from '@/features/modules/local-packaged-modules';
import {
  parseModulePointerMetadata,
  selectModuleForPointer,
} from '@/features/modules/module-pointer-install';
import {
  documentMatchesConditionGroup,
  documentMatchesSearchScope,
  type SearchScope,
} from '@/features/search/ScopedMedicalCore';
import {
  CONDITION_GROUPS,
  SEARCH_SECTIONS,
  type SearchCatalogTool,
  unifiedSearchSpecialty,
} from '@/features/search/searchCatalog';

import { getExperimentalModulesEnabled } from '@/state/app-preferences';

export interface SearchDownloadBlock {
  readonly modules: readonly ContentModuleCatalogEntry[];
  readonly local: boolean;
  readonly unavailable: boolean;
}
export const EMPTY_SEARCH_DOWNLOAD_BLOCK: SearchDownloadBlock = {
  modules: [],
  local: false,
  unavailable: false,
};

/** Before the first pass has finished: nothing is offered yet. */
export const NO_DOWNLOAD_BLOCKS: ReadonlyMap<string, SearchDownloadBlock> = new Map();

let lastBlocks:
  | {
      readonly documents: readonly MedicalDocumentSummary[];
      readonly tools: readonly SearchCatalogTool[];
      readonly catalog: ContentModuleCatalog;
      readonly experimentalEnabled: boolean;
      readonly blocks: ReadonlyMap<string, SearchDownloadBlock>;
    }
  | undefined;

/**
 * Use document membership and declared tool ids, never a module's title or broad specialty tag.
 * The search home and its section picker ask with the same lists, so the last answer is kept: the
 * pass walks every catalog document and every document of the core.
 */
export function searchSectionDownloadBlocks(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalog: ContentModuleCatalog,
): ReadonlyMap<string, SearchDownloadBlock> {
  const experimentalEnabled = getExperimentalModulesEnabled();
  if (
    lastBlocks &&
    lastBlocks.documents === documents &&
    lastBlocks.tools === tools &&
    lastBlocks.catalog === catalog &&
    lastBlocks.experimentalEnabled === experimentalEnabled
  ) {
    return lastBlocks.blocks;
  }
  const steps = searchSectionDownloadBlockSteps(documents, tools, catalog, experimentalEnabled);
  let step = steps.next();
  while (!step.done) step = steps.next();
  lastBlocks = { documents, tools, catalog, experimentalEnabled, blocks: step.value };
  return step.value;
}

let slicedBlocks:
  | {
      readonly documents: readonly MedicalDocumentSummary[];
      readonly tools: readonly SearchCatalogTool[];
      readonly catalog: ContentModuleCatalog;
      readonly experimentalEnabled: boolean;
      readonly blocks: Promise<ReadonlyMap<string, SearchDownloadBlock>>;
    }
  | undefined;

/**
 * {@link searchSectionDownloadBlocks} in slices: with every module installed the pass was one
 * 1.4 s step on a phone (performance log 0.6.104). Callers with the same lists share one run.
 */
export function searchSectionDownloadBlocksSliced(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalog: ContentModuleCatalog,
): Promise<ReadonlyMap<string, SearchDownloadBlock>> {
  const experimentalEnabled = getExperimentalModulesEnabled();
  if (
    lastBlocks &&
    lastBlocks.documents === documents &&
    lastBlocks.tools === tools &&
    lastBlocks.catalog === catalog &&
    lastBlocks.experimentalEnabled === experimentalEnabled
  ) {
    return Promise.resolve(lastBlocks.blocks);
  }
  if (
    slicedBlocks &&
    slicedBlocks.documents === documents &&
    slicedBlocks.tools === tools &&
    slicedBlocks.catalog === catalog &&
    slicedBlocks.experimentalEnabled === experimentalEnabled
  ) {
    return slicedBlocks.blocks;
  }
  const run = async (): Promise<ReadonlyMap<string, SearchDownloadBlock>> => {
    const slice = createTimeSlicer();
    const steps = searchSectionDownloadBlockSteps(documents, tools, catalog, experimentalEnabled);
    let step = steps.next();
    while (!step.done) {
      const due = slice();
      if (due) await due;
      step = steps.next();
    }
    lastBlocks = { documents, tools, catalog, experimentalEnabled, blocks: step.value };
    return step.value;
  };
  const blocks = run();
  slicedBlocks = { documents, tools, catalog, experimentalEnabled, blocks };
  return blocks;
}

/** The pass itself; it yields after each catalog module and each document so a caller may pause. */
function* searchSectionDownloadBlockSteps(
  documents: readonly MedicalDocumentSummary[],
  tools: readonly SearchCatalogTool[],
  catalog: ContentModuleCatalog,
  experimentalEnabled: boolean,
): Generator<undefined, ReadonlyMap<string, SearchDownloadBlock>, undefined> {
  // One read of the «Experimental» switch for the whole pass: per module and per document it was
  // two storage reads each time (0.4 s per install queue at phone speed).
  const isReleased = (module: ContentModuleCatalogEntry): boolean =>
    isModuleReleasedWith(module, experimentalEnabled);
  const byDocument = new Map<string, ContentModuleCatalogEntry[]>();
  const byTool = new Map<string, ContentModuleCatalogEntry[]>();
  for (const module of catalog.modules) {
    for (const document of module.documents) {
      yield;
      if (
        !module.artifacts.some(
          (artifact) =>
            artifact.id === document.indexArtifactId &&
            artifact.kind === 'index' &&
            artifact.required &&
            artifact.url &&
            artifact.sha256,
        )
      )
        continue;
      const matches = byDocument.get(document.documentId) ?? [];
      matches.push(module);
      byDocument.set(document.documentId, matches);
    }
    for (const tool of module.tools ?? []) {
      yield;
      const key = `${tool.kind}/${tool.id}`;
      const matches = byTool.get(key) ?? [];
      matches.push(module);
      byTool.set(key, matches);
    }
    yield;
  }
  const blocks = new Map<
    string,
    { modules: Map<string, ContentModuleCatalogEntry>; local: boolean; unavailable: boolean }
  >();
  const add = (
    scope: SearchScope,
    groups: readonly string[],
    module: ContentModuleCatalogEntry | undefined,
    local: boolean,
  ): void => {
    for (const group of new Set(['', ...groups])) {
      const key = `${scope}/${group}`;
      const block = blocks.get(key) ?? { modules: new Map(), local: false, unavailable: false };
      if (module) block.modules.set(module.id, module);
      block.local ||= local;
      block.unavailable ||= !module && !local;
      blocks.set(key, block);
    }
  };
  // The fresh core need not already contain pointers for every downloadable medication pack.
  for (const module of catalog.modules) {
    if (module.kind !== 'medication' || !isReleased(module)) continue;
    add('medications', [`module:${module.id}`], module, false);
    add('all', [], module, false);
  }
  // The ICD-11 pack lists no documents in the catalog (no core pointer targets it): its section is
  // offered from the module entry itself, and «Все источники» offers it with the others.
  for (const module of catalog.modules) {
    if (module.collection !== ICD11_COLLECTION || !isReleased(module)) continue;
    add('icd11', [], module, false);
    add('all', [], module, false);
  }
  for (const document of documents) {
    const pointer = parseModulePointerMetadata(document.metadata);
    const isPointer =
      document.sourceType === 'core_catalog_pointer' ||
      document.metadata?.['contentMode'] === 'module-pointer';
    const candidates = byDocument.get(pointer?.targetDocumentId ?? document.id) ?? [];
    const module = pointer
      ? (selectModuleForPointer(pointer, { ...catalog, modules: candidates }, [], isReleased) ??
        undefined)
      : isPointer
        ? undefined
        : candidates.find(isReleased);
    const local = !isPointer && !module;
    for (const section of SEARCH_SECTIONS) {
      if (
        section.id === 'diagnosis' ||
        section.id === 'assessments' ||
        section.id === 'calculators' ||
        !documentMatchesSearchScope(document, section.id)
      )
        continue;
      const groups =
        section.id === 'medications'
          ? medicationDocumentGroups(document)
          : section.id === 'conditions'
            ? CONDITION_GROUPS.filter((group) =>
                documentMatchesConditionGroup(document, group.id),
              ).map((group) => group.id)
            : section.id === 'all'
              ? document.specialties.map(unifiedSearchSpecialty)
              : document.specialties;
      add(section.id, groups, module, local);
    }
    yield;
  }
  for (const tool of tools) {
    yield;
    const candidates =
      byTool.get(`${tool.scope === 'assessments' ? 'assessment' : 'calculator'}/${tool.id}`) ?? [];
    const module = candidates.find(isReleased);
    const local =
      tool.scope === 'calculators' &&
      (CALCULATOR_REGISTRY.some((entry) => entry.id === tool.id) || isUserCalculatorId(tool.id));
    add(tool.scope, [tool.group], module, local);
    add('all', [unifiedSearchSpecialty(tool.group)], module, local);
  }
  return new Map(
    [...blocks].map(([key, block]) => [key, { ...block, modules: [...block.modules.values()] }]),
  );
}
