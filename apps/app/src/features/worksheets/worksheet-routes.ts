import { USER_LIBRARY_CATALOG_HASH } from '@/features/library/user-library-routing';
import { activeProfile } from '@/state/app-profile';

/**
 * Where «Дневники и задания» lies (CBT1): the shared library in the main app; in a profile build
 * (the doctors' diaries) its «Инструменты» tab.
 */
export function worksheetsParentHash(): string {
  return activeProfile() ? '#/notes/diaries/tools' : USER_LIBRARY_CATALOG_HASH;
}
