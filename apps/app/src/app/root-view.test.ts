import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  COMPACT_ROOT_VIEWS,
  compactRootView,
  countPublishedCatalogModules,
  filesTabHash,
  floatingWindowView,
  herbalBookOrigin,
  mainBottomNavItems,
  mainBottomNavView,
  ROOT_VIEWS,
  rootViewRestoresRoute,
  viewFromLocation,
} from '@/app/root-view';
import { clearDocumentTrail } from '@/state/document-trail';

function installSessionStorage(): void {
  const sessionStore = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => sessionStore.get(key) ?? null,
    setItem: (key: string, value: string) => {
      sessionStore.set(key, value);
    },
    removeItem: (key: string) => {
      sessionStore.delete(key);
    },
  });
}

describe('viewFromLocation', () => {
  beforeEach(() => {
    installSessionStorage();
  });

  afterEach(() => {
    clearDocumentTrail();
    vi.unstubAllGlobals();
  });

  it('maps root and nested hashes onto the seven shell tabs', () => {
    expect(viewFromLocation('#/search')).toBe('search');
    expect(viewFromLocation('#/history')).toBe('search');
    expect(viewFromLocation('#/modules/documents')).toBe('modules');
    expect(viewFromLocation('#/documents')).toBe('modules');
    expect(viewFromLocation('#/assessments/psychology')).toBe('assessments');
    expect(viewFromLocation('#/calculators/dose')).toBe('calculators');
    expect(viewFromLocation('#/notes/abc')).toBe('notes');
    expect(viewFromLocation('#/news')).toBe('news');
    expect(viewFromLocation('#/news/item/i-1')).toBe('news');
    expect(viewFromLocation('#/news/sources')).toBe('news');
    expect(viewFromLocation('#/settings')).toBe('settings');
    expect(viewFromLocation('#/settings/downloads')).toBe('settings');
    expect(viewFromLocation('#/modules/model')).toBe('settings');
    expect(viewFromLocation('#/unknown')).toBe('search');
  });

  it('groups reference routes under search and keeps personal files separate', () => {
    expect(compactRootView('calculators', '#/calculators/units')).toBe('search');
    expect(compactRootView('modules', '#/modules/documents')).toBe('notes');
    expect(compactRootView('modules', '#/modules/documents/medications')).toBe('notes');
    expect(compactRootView('modules', '#/modules/documents/user')).toBe('notes');
    expect(compactRootView('modules', '#/modules/documents/user/doc-1')).toBe('notes');
    expect(compactRootView('notes', '#/notes')).toBe('notes');
    expect(compactRootView('settings', '#/settings/downloads')).toBe('settings');
    expect(compactRootView('news', '#/news/add')).toBe('news');
    // Tools opened from search keep «Поиск» lit even though their routes live under notes.
    expect(compactRootView('notes', '#/notes/drug-interactions?d=a')).toBe('search');
    expect(compactRootView('notes', '#/notes/vaccination')).toBe('search');
    expect(compactRootView('notes', '#/notes/skin-photo')).toBe('search');
    expect(compactRootView('notes', '#/notes/forms')).toBe('notes');
    // The herbal book keeps the tab it was opened from: a search section and a files folder.
    expect(compactRootView('modules', '#/modules/documents/herbal', 'search')).toBe('search');
    expect(compactRootView('modules', '#/modules/documents/herbal?action=calm', 'search')).toBe(
      'search',
    );
    expect(compactRootView('modules', '#/modules/documents/herbal', 'notes')).toBe('notes');
    expect(compactRootView('modules', '#/modules/documents/herbal')).toBe('notes');
    expect(herbalBookOrigin('#/search', '#/modules/documents/herbal', undefined)).toBe('search');
    expect(herbalBookOrigin('#/modules/documents', '#/modules/documents/herbal', undefined)).toBe(
      'notes',
    );
    expect(
      herbalBookOrigin(
        '#/modules/documents/herbal',
        '#/modules/documents/herbal?action=calm',
        'search',
      ),
    ).toBe('search');
    expect(herbalBookOrigin('#/modules/documents/herbal', '#/search', 'search')).toBeUndefined();
  });

  it('keeps official document reads on search when no trail is stored', () => {
    expect(viewFromLocation('#/modules/documents/d/token')).toBe('search');
  });

  it('keeps user document reads on the knowledge tab when no trail is stored', () => {
    expect(viewFromLocation('#/modules/documents/user/doc-1')).toBe('modules');
  });
});

describe('countPublishedCatalogModules', () => {
  it('counts published modules and skips individual recommendations', () => {
    expect(
      countPublishedCatalogModules([
        { releaseState: 'published', tags: [] },
        { releaseState: 'draft', tags: [] },
        { releaseState: 'published', tags: ['individual-recommendation'] },
      ]),
    ).toBe(1);
  });
});

describe('rootViewRestoresRoute', () => {
  it('lets only the calculators tab open at its list', () => {
    expect(
      ROOT_VIEWS.filter((item) => !rootViewRestoresRoute(item.id)).map((item) => item.id),
    ).toEqual(['calculators']);
  });
});

describe('filesTabHash', () => {
  it('opens the file list instead of the form, card or note the tab was left on', () => {
    expect(filesTabHash('#/notes/forms/ru.minzdrav.1094n.107-1u')).toBe('#/modules/documents/user');
    expect(filesTabHash('#/notes/patients/p1')).toBe('#/modules/documents/user');
    expect(filesTabHash('#/notes')).toBe('#/modules/documents/user');
  });

  it('keeps an open personal document and a library folder', () => {
    expect(filesTabHash('#/modules/documents/user/doc-1')).toBe('#/modules/documents/user/doc-1');
    expect(filesTabHash('#/modules/documents/user?folder=books')).toBe(
      '#/modules/documents/user?folder=books',
    );
  });
});

describe('main BottomNav', () => {
  it('replaces Settings with the windows action when enabled and shows Settings on the Settings screen', () => {
    for (const items of [ROOT_VIEWS, COMPACT_ROOT_VIEWS]) {
      expect(
        mainBottomNavItems(items, { view: 'search', showWindows: true }).map((item) => item.id),
      ).toEqual(items.map((item) => (item.id === 'settings' ? 'windows' : item.id)));
      expect(
        mainBottomNavItems(items, { view: 'settings', showWindows: true }).map((item) => item.id),
      ).toEqual(items.map((item) => item.id));
      expect(
        mainBottomNavItems(items, { view: 'search', showWindows: false }).map((item) => item.id),
      ).toEqual(items.filter((item) => item.id !== 'settings').map((item) => item.id));
      expect(
        mainBottomNavItems(items, { view: 'settings', showWindows: false }).map((item) => item.id),
      ).toEqual(items.map((item) => item.id));
      expect(items.at(-1)?.id).toBe('settings');
    }
  });

  it('highlights windows when reading if enabled, Settings on settings, and restores the originating tab afterward', () => {
    expect(mainBottomNavView('settings', false, true)).toBe('settings');
    expect(mainBottomNavView('settings', true, true)).toBe('settings');
    for (const view of ['search', 'modules', 'notes'] as const) {
      expect(mainBottomNavView(view, true, true)).toBe('windows');
      expect(mainBottomNavView(view, true, false)).toBe(view);
      expect(mainBottomNavView(view, false, true)).toBe(view);
      expect(floatingWindowView(view, true)).toBe('modules');
      expect(floatingWindowView(view, false)).toBe(view);
    }
  });
});
