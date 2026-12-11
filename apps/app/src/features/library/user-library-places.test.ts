import { describe, expect, it } from 'vitest';

import {
  parseUserLibraryPlace,
  USER_LIBRARY_KIND_GROUPS,
  userLibraryKindCounts,
  userLibraryKindGroup,
  userLibraryPlaceHash,
} from '@/features/library/user-library-places';
import { userLibraryFileKind } from '@/state/user-library';
import type { UserLibraryFileKind } from '@/state/user-library-capabilities';

const ALL_KINDS: readonly UserLibraryFileKind[] = [
  'questionnaire',
  'pdf',
  'dicom',
  'volume',
  'image',
  'video',
  'audio',
  'archive',
  'code',
  'presentation',
  'sheet',
  'doc',
  'ebook',
  'text',
  'binary',
];

describe('«Файлы» by kind', () => {
  it('puts every file kind into exactly one section', () => {
    for (const kind of ALL_KINDS) {
      const holding = USER_LIBRARY_KIND_GROUPS.filter((group) => group.kinds.includes(kind));
      expect(holding, kind).toHaveLength(1);
      expect(userLibraryKindGroup(kind)).toBe(holding[0]);
    }
  });

  it('counts files per section in the declared order and leaves empty sections out', () => {
    expect(
      userLibraryKindCounts(['image', 'pdf', 'dicom', 'text', 'audio']).map(({ group, count }) => [
        group.id,
        count,
      ]),
    ).toEqual([
      ['documents', 2],
      ['images', 2],
      ['audio', 1],
    ]);
    expect(userLibraryKindCounts([])).toEqual([]);
  });

  it('groups audio-only WebM and MP4 recordings by their MIME type, not the container extension', () => {
    const kinds = [
      userLibraryFileKind('audio/webm', 'voice.webm'),
      userLibraryFileKind('audio/webm;codecs=opus', 'voice.webm'),
      userLibraryFileKind('audio/mp4', 'voice.mp4'),
      userLibraryFileKind('video/webm', 'clip.webm'),
      userLibraryFileKind('application/octet-stream', 'clip.webm'),
    ];
    expect(userLibraryKindCounts(kinds).map(({ group, count }) => [group.id, count])).toEqual([
      ['video', 2],
      ['audio', 3],
    ]);
  });

  it('counts a section of another store from its own count, after «Аудио» (REC1)', () => {
    expect(
      userLibraryKindCounts(['audio'], { 'conversation-recordings': 3 }).map(({ group, count }) => [
        group.id,
        count,
      ]),
    ).toEqual([
      ['audio', 1],
      ['recordings', 3],
    ]);
    expect(userLibraryKindCounts([], { 'conversation-recordings': 0 })).toEqual([]);
  });
});

describe('«Файлы» places in the address', () => {
  it('round-trips a kind section and the computer', () => {
    for (const place of [
      { kind: 'folders' },
      { kind: 'kind', group: 'images' },
      { kind: 'computer' },
    ] as const) {
      const route = userLibraryPlaceHash(place).replace(/^#\//u, '');
      expect(parseUserLibraryPlace(route)).toEqual(place);
    }
  });

  it('reads an unknown section or a folder address as the folder tree', () => {
    expect(parseUserLibraryPlace('modules/documents/user?kind=nope')).toEqual({ kind: 'folders' });
    expect(parseUserLibraryPlace('modules/documents/user?folder=abc')).toEqual({
      kind: 'folders',
    });
    expect(parseUserLibraryPlace('modules/documents/user')).toEqual({ kind: 'folders' });
  });
});
