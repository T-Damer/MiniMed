import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  knowledgeBaseCountBadge,
  newsUnreadBadge,
  toolsCountBadge,
} from '@/features/search/home-hub';

describe('home hub badges', () => {
  it('formats Russian document count across all knowledge bases', () => {
    expect(knowledgeBaseCountBadge(0)).toBe('Разделы');
    expect(knowledgeBaseCountBadge(1)).toContain('1 документ');
    expect(knowledgeBaseCountBadge(22)).toContain('22 документа');
    expect(knowledgeBaseCountBadge(20005)).toContain('документов');
  });

  it('formats tools badge and unread news star badge', () => {
    expect(toolsCountBadge(0)).toBe('Все');
    expect(toolsCountBadge(74)).toBe('74+');
    expect(newsUnreadBadge(0)).toBeUndefined();
    expect(newsUnreadBadge(3)).toBe('★ 3');
    expect(newsUnreadBadge(140)).toBe('★ 99+');
  });
});

describe('home hub grouped modal cards', () => {
  it('opens a modal sheet for every grouped card without clickable sub-chips and allows starring inside modals', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/search/SearchHomeHub.tsx'),
      'utf8',
    );
    expect(source).toContain("openGroup('patients')");
    expect(source).toContain("openGroup('assessments')");
    expect(source).toContain("openGroup('calculators')");
    expect(source).toContain("openGroup('medications')");
    expect(source).toContain("openGroup('analog')");
    expect(source).toContain("openGroup('calendars')");
    expect(source).toContain('Пациенты и формы');
    expect(source).not.toContain('home-hub-forms');
    expect(source).not.toContain('search-home-hub__chip');
    expect(source).not.toContain('home-profile-bar');
    expect(source).toContain('ItemFavoriteButton');
    expect(source).toContain('rankHomeHubCardsByProfile');
    expect(source).toContain('rankCalculatorSectionsByProfile');
    expect(source).toContain('displayedSheet()');
    expect(source).toContain('data-testid="home-hub-imaging"');
    expect(source).toContain('Просмотр МРТ и КТ');
    expect(source).toContain('props.onOpenImaging()');

    const sectionPickerSource = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/search/SearchSectionPicker.tsx'),
      'utf8',
    );
    expect(sectionPickerSource).toContain('data-testid="section-picker-profile-badges"');
    expect(sectionPickerSource).toContain('data-testid="section-menu-profile-button"');
  });

  it('shows built-in CT/MRI examples, file picker, and clickable «Моих файлах» link in ImagingViewerEntry', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/library/ImagingViewerEntry.tsx'),
      'utf8',
    );
    expect(source).toContain('USER_LIBRARY_EXAMPLE_SLOTS');
    expect(source).toContain('downloadUserLibraryExample');
    expect(source).toContain('USER_LIBRARY_CATALOG_HASH');
    expect(source).toContain('imaging-example-');
    expect(source).toContain("myFilesLink('«Моих файлах»', 'imaging-my-files-link')");
    expect(source).toContain('onClick={() => props.onOpened()}');
  });
});

it('keeps the quick note actions labelled and leaves recorder in its single canonical hub entry', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'apps/app/src/features/search/SearchHome.tsx'),
    'utf8',
  );
  expect(source).toContain('aria-label="Новая заметка"');
  expect(source).toContain('<span>Новая заметка</span>');
  expect(source).not.toContain('data-testid="quick-note-dictate"');
  expect(source).toContain('href={notesMyNotesPath()}');
  expect(source).toContain('Ваши заметки');
});
