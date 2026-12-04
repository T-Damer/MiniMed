import {
  PREPARED_NAME_INDEX_FILE,
  type PreparedNameIndex,
  readPreparedNameIndex,
} from '@localmed/core/prepared-name-index';
import { readBoundedResponse } from '@/composition/bounded-response';

const MAX_INDEX_BYTES = 12 * 1024 * 1024;
const LOAD_TIMEOUT_MS = 2000;

/** Local, optional accelerator; an older app cache must never block normal offline search. */
export async function loadPreparedDiscoveryNames(
  contentBaseUrl: string,
  expectedChecksum: string,
): Promise<PreparedNameIndex | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
  try {
    const response = await fetch(new URL(`content/${PREPARED_NAME_INDEX_FILE}`, contentBaseUrl), {
      signal: controller.signal,
    });
    if (!response.ok || !response.body || typeof DecompressionStream !== 'function')
      return undefined;
    const decoded = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = await readBoundedResponse(new Response(decoded), MAX_INDEX_BYTES);
    if (!bytes) return undefined;
    const index = readPreparedNameIndex(
      JSON.parse(new TextDecoder().decode(bytes)),
      expectedChecksum,
    );
    if (!index) console.warn('Prepared name index did not match the discovery core.');
    return index;
  } catch (cause) {
    console.warn('Prepared name index could not be read; using the ordinary search.', cause);
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}
