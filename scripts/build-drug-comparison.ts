/**
 * Builds the drug-comparison index (CMP1) from the released ГРЛС / holder-site instruction
 * modules, the ЕСКЛП cards and the ГРЛС register.
 *
 *   bun scripts/build-drug-comparison.ts
 *
 * Inputs and checks are those of `scripts/build-medication-safety.ts`: the published `.db.zst` of
 * the instruction modules (SHA-256 checked against the catalog) and the ЕСКЛП МНН cards. In
 * addition the ГРЛС register export `data/raw/official-grls-registry/catalog-*.json` gives the
 * conditions of dispensing (По рецепту / Без рецепта) of the valid registrations of each card.
 * Output: `apps/app/src/features/drug-comparison/data/comparison-index.json` (a lazy chunk) and
 * `data/build/drug-comparison/report.json`. The index holds registry facts and a map of which
 * sections each instruction has, never instruction text. Every decompressed module is deleted
 * after it is read.
 */
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ComparisonBuildCard,
  type ComparisonBuildDocument,
  createComparisonBuilder,
  type Dispensing,
  registryFacts,
} from '../apps/app/src/features/drug-comparison/comparison-build';
import { normalizeAtcCode, parseAtcConsensus } from '../apps/app/src/features/medications/atc-code';
import { normalizeRegistrationKey } from '../apps/app/src/features/medications/mfg-country';

const ROOT = resolve(import.meta.dirname, '..');
/** The checkout that holds the ignored local `data/` and `output/` (the main one, from a worktree). */
const DATA_ROOT = process.env['MINIMED_DATA_ROOT'] ?? ROOT;
const CATALOG = join(ROOT, 'apps/app/src/features/modules/catalog.preview.json');
/**
 * The ЕСКЛП МНН cards come from the modules the catalog publishes (`ESKLP_MODULE_DIRECTORY`, SHA-256
 * checked), whose `atcCodes`/`atcConsensusCodes` and `smnnNodes[].atcConsensus` carry the ATC fill
 * (`atc_fill.py`) and whose strengths are repaired (str1/str2). `CMP1_ESKLP_DIR` may point at an
 * already decoded set instead. The original build `data/build/release-esklp` has neither: FIX-BATCH2
 * (2026-11-06) rebuilt the index from it and lost every agreed code pair (13 → 0), so a source without
 * one is refused (E2E-MAIN, 2026-11-09).
 */
const ESKLP_DECODED_DIRECTORY = process.env['CMP1_ESKLP_DIR'];
const ESKLP_MODULE_DIRECTORY = join(
  DATA_ROOT,
  'output/module-zstd-esklp-str2-2026-10-20/esklp-2026-08-28-str2',
);
const GRLS_DIRECTORY = join(DATA_ROOT, 'data/raw/official-grls-registry');
const OUTPUT = join(ROOT, 'apps/app/src/features/drug-comparison/data/comparison-index.json');
const REPORT = join(DATA_ROOT, 'data/build/drug-comparison/report.json');
const MODULE_DIRECTORIES = [
  'output/module-zstd-grls-refresh-2026-12-11/grls-instructions-2026.12.11-4a325b73b609-kd1',
  'output/module-zstd-grls-fb2-2026-11-06/grls-instructions-2026.11.06-9a01334d2a42-kd1',
  'output/module-zstd-manufacturer-h2-2026-10-20/manufacturer-instructions-2026.10.20-cb9d2ece8ef5',
].map((directory) => join(DATA_ROOT, directory));
/**
 * The EAEU sister-register module (2026-10-26) is not read: its documents would become a card's first
 * document and replace the Russian instruction the indexes quote (FIX-BATCH2 found an interaction pair
 * losing two sentences). Adding it is a change of its own, with the review records updated.
 */
const NOT_INDEXED = new Set(['minimed.medications.instructions.eaeu-sister-register.ru']);
/** Already decompressed modules (a directory of `<module id>.db`), to skip the zstd step. */
const DECODED_DIRECTORY = process.env['CMP1_DECODED_DIR'] ?? process.env['SAFE1_DECODED_DIR'];

/** Statuses of a ГРЛС registration that is in force (the others are expired, cancelled or changed). */
const VALID_STATUSES = new Set([
  'Действующий',
  'Выдано по правилам ЕАЭС',
  'Действует, на подтверждении государственной регистрации',
  'Действует, в иностранных упаковках',
]);

interface CatalogModule {
  readonly id: string;
  readonly version: string;
  readonly artifacts: readonly { readonly sha256: string }[];
}

function sha256File(path: string): string {
  return `sha256:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => (typeof item === 'string' && item.trim() ? [item.trim()] : []))
    : [];
}

/** `[agreed code, registry stub]` of the nodes that carry an `atcConsensus` (ATC3). */
function agreedCodes(
  metadata: Record<string, unknown>,
): readonly { readonly code: string; readonly registry: string }[] {
  const nodes = metadata['smnnNodes'];
  if (!Array.isArray(nodes)) return [];
  const pairs = new Map<string, { code: string; registry: string }>();
  for (const node of nodes as readonly Record<string, unknown>[]) {
    const consensus = parseAtcConsensus(node['atcConsensus']);
    const registry = typeof node['atcCode'] === 'string' ? normalizeAtcCode(node['atcCode']) : null;
    if (consensus && registry) {
      pairs.set(`${consensus.code}|${registry.code}`, {
        code: consensus.code,
        registry: registry.code,
      });
    }
  }
  return [...pairs.values()];
}

/** The catalog's ЕСКЛП modules (`minimed.medications.<group>.ru`, not the instruction or Allmed ones). */
function esklpModules(catalog: { modules: readonly CatalogModule[] }): readonly CatalogModule[] {
  return catalog.modules
    .filter((module) => /^minimed\.medications\.[a-z-]+\.ru$/u.test(module.id))
    .filter((module) => !module.id.startsWith('minimed.medications.instructions.'))
    .filter((module) => /\bstr\d+$|^\d{4}-\d{2}-\d{2}/u.test(module.version))
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

function loadEsklpCards(
  modules: readonly CatalogModule[],
  scratch: string,
): { cards: readonly ComparisonBuildCard[]; edition: string } {
  const rows: ComparisonBuildCard[] = [];
  let edition = '';
  for (const module of modules) {
    let file = ESKLP_DECODED_DIRECTORY ? join(ESKLP_DECODED_DIRECTORY, `${module.id}.db`) : '';
    if (!file || !existsSync(file)) {
      const source = join(ESKLP_MODULE_DIRECTORY, `${module.id}.db.zst`);
      const artifact = module.artifacts[0];
      if (!existsSync(source) || !artifact) {
        throw new Error(`The published file of ${module.id} is missing (${source})`);
      }
      const digest = sha256File(source);
      if (digest !== artifact.sha256) {
        throw new Error(`${source}: ${digest} does not match the catalog (${artifact.sha256})`);
      }
      file = join(scratch, `${module.id}.db`);
      const result = Bun.spawnSync(['zstd', '-d', '-q', '-f', source, '-o', file]);
      if (result.exitCode !== 0) throw new Error(`zstd failed on ${source}`);
    }
    const database = new Database(file, { readonly: true });
    const query = database.query<{ id: string; title: string; metadata_json: string }, []>(
      "select id, title, metadata_json from documents where id like 'esklp.mnn.%'",
    );
    for (const row of query.all()) {
      const metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
      const facts = registryFacts(metadata, normalizeRegistrationKey);
      edition = textOf(metadata['sourceEdition']) ?? edition;
      rows.push({
        id: row.id,
        name: textOf(metadata['standardizedInn']) ?? row.title,
        synonyms: stringList(metadata['inn']),
        components: stringList(metadata['componentInns']),
        // The registry's codes and, beside them, the codes sources agree on where it has a stub.
        atcCodes: [
          ...stringList(metadata['atcCodes']),
          ...stringList(metadata['atcConsensusCodes']),
        ],
        atcAgreed: agreedCodes(metadata),
        registrationKeys: [...facts.registrations].toSorted(),
        facts,
      });
    }
    database.close();
    if (file.startsWith(scratch)) rmSync(file, { force: true });
  }
  if (!rows.some((row) => row.atcAgreed.length > 0)) {
    throw new Error('No ЕСКЛП card carries an agreed ATC pair: the source lacks the ATC fill');
  }
  return { cards: rows.toSorted((a, b) => a.id.localeCompare(b.id)), edition };
}

function loadRegister(): { register: Map<string, Dispensing>; edition: string } {
  const files = readdirSync(GRLS_DIRECTORY)
    .filter((name) => /^catalog-\d{2}\.\d{2}\.\d{4}\.json$/u.test(name))
    .toSorted((left, right) => {
      const key = (name: string): string => name.slice(8, 18).split('.').toReversed().join('');
      return key(left).localeCompare(key(right));
    });
  const file = files.at(-1);
  if (!file) throw new Error('No ГРЛС register export (catalog-DD.MM.YYYY.json) in data/raw');
  const catalog = JSON.parse(readFileSync(join(GRLS_DIRECTORY, file), 'utf8')) as {
    sourceEdition: string;
    records: readonly Record<string, unknown>[];
  };
  const register = new Map<string, Dispensing>();
  for (const record of catalog.records) {
    const number = textOf(record['registrationNumber']);
    if (!number || !VALID_STATUSES.has(textOf(record['status']) ?? '')) continue;
    const status = textOf(record['prescriptionStatus']);
    const value: Dispensing =
      status === 'По рецепту'
        ? 'rx'
        : status === 'Без рецепта'
          ? 'otc'
          : status === 'Смешанные условия отпуска'
            ? 'mixed'
            : 'unknown';
    register.set(normalizeRegistrationKey(number), value);
  }
  return { register, edition: catalog.sourceEdition };
}

function registrationNumbersOf(metadata: Record<string, unknown>): readonly string[] {
  const numbers = new Set<string>();
  const primary = textOf(metadata['registrationNumber']);
  if (primary) numbers.add(primary);
  for (const key of ['requestedRegistrationNumbers', 'registrationNumbers']) {
    for (const value of stringList(metadata[key])) numbers.add(value);
  }
  const matches = metadata['registrationMatches'];
  if (Array.isArray(matches)) {
    for (const item of matches as readonly Record<string, unknown>[]) {
      const value = textOf(item['registrationNumber']);
      if (value) numbers.add(value);
    }
  }
  return [...numbers].map(normalizeRegistrationKey).toSorted();
}

function* readModule(database: Database): Generator<ComparisonBuildDocument> {
  const documents = database
    .query<{ id: string; metadata_json: string; current_version_id: string }, []>(
      'select id, metadata_json, current_version_id from documents order by id',
    )
    .all();
  const sectionsOfVersion = new Map<
    string,
    { type: string | null; title: string; hasText: boolean }[]
  >();
  const sections = database.query<
    { version: string; type: string | null; title: string; has: number },
    []
  >(
    `select s.document_version_id as version, s.section_type as type, s.title as title,
            exists(select 1 from chunks c where c.section_id = s.id and trim(c.original_text) <> '') as has
       from sections s order by s.document_version_id, s.order_index`,
  );
  for (const row of sections.all()) {
    const list = sectionsOfVersion.get(row.version);
    const entry = { type: row.type, title: row.title, hasText: row.has === 1 };
    if (list) list.push(entry);
    else sectionsOfVersion.set(row.version, [entry]);
  }
  for (const document of documents) {
    const metadata = JSON.parse(document.metadata_json) as Record<string, unknown>;
    yield {
      id: document.id,
      kind: textOf(metadata['documentKind']) ?? 'unknown',
      sourceClass: metadata['sourceClass'] === 'manufacturer-site' ? 'manufacturer-site' : 'grls',
      tradeName: textOf(metadata['tradeName']),
      inn: textOf(metadata['inn']),
      dosageForm: textOf(metadata['dosageForm']),
      registrationKeys: registrationNumbersOf(metadata),
      sections: sectionsOfVersion.get(document.current_version_id) ?? [],
    };
  }
}

function main(): void {
  const catalog = JSON.parse(readFileSync(CATALOG, 'utf8')) as {
    modules: readonly CatalogModule[];
  };
  const instructionModules = catalog.modules
    .filter(
      (module) =>
        module.id.startsWith('minimed.medications.instructions.') && !NOT_INDEXED.has(module.id),
    )
    .toSorted((a, b) => a.id.localeCompare(b.id));
  const scratch = join(tmpdir(), `cmp1-modules-${process.pid}`);
  mkdirSync(scratch, { recursive: true });
  try {
    const { cards, edition: esklpEdition } = loadEsklpCards(esklpModules(catalog), scratch);
    const { register, edition: grlsEdition } = loadRegister();
    console.log(
      `ЕСКЛП cards: ${cards.length} (${esklpEdition}); ГРЛС valid registrations: ${register.size} (${grlsEdition})`,
    );

    const builder = createComparisonBuilder({
      cards,
      register,
      editions: { esklp: esklpEdition, grls: grlsEdition },
    });
    for (const module of instructionModules) {
      const artifact = module.artifacts[0];
      const fileName = `${module.id}.db.zst`;
      const source = MODULE_DIRECTORIES.map((directory) => join(directory, fileName)).find(
        existsSync,
      );
      if (!source || !artifact) throw new Error(`The published file of ${module.id} is missing`);
      const digest = sha256File(source);
      if (digest !== artifact.sha256) {
        throw new Error(`${fileName}: ${digest} does not match the catalog (${artifact.sha256})`);
      }
      let decoded = join(scratch, `${module.id}.db`);
      const preDecoded = DECODED_DIRECTORY ? join(DECODED_DIRECTORY, `${module.id}.db`) : null;
      if (preDecoded && existsSync(preDecoded)) decoded = preDecoded;
      else {
        const result = Bun.spawnSync(['zstd', '-d', '-q', '-f', source, '-o', decoded]);
        if (result.exitCode !== 0) throw new Error(`zstd failed on ${fileName}`);
      }
      const database = new Database(decoded, { readonly: true });
      builder.addModule(
        { id: module.id, version: module.version, sha256: artifact.sha256 },
        readModule(database),
      );
      console.log(`${module.id}: read`);
      database.close();
      if (decoded.startsWith(scratch)) rmSync(decoded, { force: true });
    }
    const { asset, report } = builder.finish();
    mkdirSync(join(OUTPUT, '..'), { recursive: true });
    writeFileSync(OUTPUT, `${JSON.stringify(asset)}\n`);
    mkdirSync(join(REPORT, '..'), { recursive: true });
    writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report.summary, null, 2));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

main();
