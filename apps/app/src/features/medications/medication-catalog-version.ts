import type { CoreStatus, MedicalCore } from '@localmed/contracts';
import { peekContentModuleRuntime } from '@/features/modules/module-runtime-service';
import { coreServesInstalledSet, installedDataVersion } from '@/state/search-data-version';

const versions = new WeakMap<MedicalCore, string>();

/**
 * A completed catalog can survive a core swap for an unrelated module. Use the mounted pack set
 * and its verified installed versions; unknown/local packs conservatively remain in the key.
 * When no version can be established, use the core identity rather than risk reusing stale data.
 */
export function medicationCatalogVersion(
  core: MedicalCore,
  status: CoreStatus | undefined,
): string | MedicalCore {
  const known = versions.get(core);
  if (known) return known;
  const runtime = peekContentModuleRuntime();
  if (!status || !runtime || !coreServesInstalledSet()) return core;
  const kinds = new Map(runtime.getCatalog().modules.map((module) => [module.id, module.kind]));
  const relevant = (id: string): boolean =>
    id === 'minimed.core.ru' || !kinds.has(id) || kinds.get(id) === 'medication';
  const installed = runtime.listInstalled().filter((module) => relevant(module.moduleId));
  const packs = status.contentPackIds.filter(relevant).toSorted().join(',');
  const version = `${status.schemaVersion}|${packs}|${installedDataVersion(installed)}`;
  versions.set(core, version);
  return version;
}
