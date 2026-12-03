import type { MappingResponse } from '@/features/icd11/icd10-icd11-map';
import { icd10ToIcd11, loadIcd10Icd11Data } from '@/features/icd11/icd10-icd11-map-data';

self.onmessage = async ({
  data: { id, codes },
}: MessageEvent<{ id: number; codes: readonly string[] }>) => {
  try {
    const data = await loadIcd10Icd11Data();
    self.postMessage({
      id,
      results: codes.flatMap((code) => icd10ToIcd11(data, code) ?? []),
    } satisfies MappingResponse);
  } catch (cause) {
    self.postMessage({
      id,
      error: cause instanceof Error ? cause.message : String(cause),
    } satisfies MappingResponse);
  }
};
