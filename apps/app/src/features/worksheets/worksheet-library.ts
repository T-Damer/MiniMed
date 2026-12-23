import { createResource, onCleanup, onMount } from 'solid-js';
import { loadBuiltInWorksheets } from '@/features/worksheets/built-in-worksheets';
import { USER_LIBRARY_EVENT } from '@/state/user-library';
import { listUserWorksheets } from '@/state/user-worksheets';

// WebKit can leave reads pending after a failed file write in private browsing.
// Keep the built-in collection usable and let the doctor retry the local read.
async function readPersonalWorksheets() {
  let timer: number | undefined;
  try {
    return await Promise.race([
      listUserWorksheets(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Библиотека не отвечает.')), 5000);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function createWorksheetLibrary() {
  const [builtIns, builtInActions] = createResource(loadBuiltInWorksheets);
  const [personal, personalActions] = createResource(readPersonalWorksheets);
  const refresh = () => {
    void personalActions.refetch();
  };
  onMount(() => window.addEventListener(USER_LIBRARY_EVENT, refresh));
  onCleanup(() => window.removeEventListener(USER_LIBRARY_EVENT, refresh));
  return {
    builtIns: () => (builtIns.error ? [] : (builtIns() ?? [])),
    personal: () => (personal.error ? [] : (personal() ?? [])),
    pending: () => (builtIns.loading && !builtIns.latest) || (personal.loading && !personal.latest),
    failed: () => builtIns.state === 'errored' || personal.state === 'errored',
    retry() {
      if (builtIns.error) void builtInActions.refetch();
      if (personal.error) refresh();
    },
  };
}
