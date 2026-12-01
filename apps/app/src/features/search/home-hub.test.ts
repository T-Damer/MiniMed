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
