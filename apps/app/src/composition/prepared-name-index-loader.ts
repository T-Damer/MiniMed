import {
  PREPARED_NAME_INDEX_FILE,
  type PreparedNameIndex,
  readPreparedNameIndex,
} from '@localmed/core/prepared-name-index';
import { readBoundedResponse } from '@/composition/bounded-response';

const MAX_INDEX_BYTES = 12 * 1024 * 1024;
const LOAD_TIMEOUT_MS = 2000;

/** Local, optional accelerator; an older app cache must never block normal offline search.
 * Android aapt expands gzip assets and removes the suffix; browser builds keep the gzip file. */
export async function loadPreparedDiscoveryNames(
  contentBaseUrl: string,
  expectedChecksum: string,
  preferPlain = false,
): Promise<PreparedNameIndex | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
  const compressed = { name: PREPARED_NAME_INDEX_FILE, gzip: true };
  const plain = { name: PREPARED_NAME_INDEX_FILE.replace(/\.gz$/u, ''), gzip: false };
  let failure: unknown;
  try {
    for (const file of preferPlain ? [plain, compressed] : [compressed, plain]) {
      try {
        const response = await fetch(new URL(`content/${file.name}`, contentBaseUrl), {
          signal: controller.signal,
        });
        if (!response.ok || !response.body) continue;
        if (file.gzip && typeof DecompressionStream !== 'function') continue;
        const decoded = file.gzip
          ? response.body.pipeThrough(new DecompressionStream('gzip'))
          : response.body;
        const bytes = await readBoundedResponse(new Response(decoded), MAX_INDEX_BYTES);
        if (!bytes) continue;
        const index = readPreparedNameIndex(
          JSON.parse(new TextDecoder().decode(bytes)),
          expectedChecksum,
        );
        if (index) return index;
        failure = new Error('Prepared name index did not match the discovery core.');
      } catch (cause) {
        failure = cause;
        if (controller.signal.aborted) break;
      }
    }
    if (failure)
      console.warn('Prepared name index unavailable; using the ordinary search.', failure);
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}
