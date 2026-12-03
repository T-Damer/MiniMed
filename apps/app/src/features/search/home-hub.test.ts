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
  it('opens a modal sheet for every grouped card on Home and preserves chip stopPropagation', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'apps/app/src/features/search/SearchHomeHub.tsx'),
      'utf8',
    );
    expect(source).toContain("openGroup('patients')");
    expect(source).toContain("openGroup('medications')");
    expect(source).toContain("openGroup('analog')");
    expect(source).toContain("openGroup('calendars')");
    expect(source).toContain('data-testid="home-hub-medications-trigger"');
    expect(source).toContain('data-testid="home-hub-analog-trigger"');
    expect(source).toContain('data-testid="home-hub-calendars-trigger"');
    expect(source).toContain('event.stopPropagation()');
    expect(source).toContain('displayedSheet()');
  });
});
