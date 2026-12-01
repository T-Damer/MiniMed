import { formatCount } from '@/i18n/format-count';
import { pluralRu } from '@/i18n/labels';

/** Formats the total knowledge-base document count across all sections (not only КР). */
export function knowledgeBaseCountBadge(totalDocuments: number): string {
  if (!Number.isFinite(totalDocuments) || totalDocuments <= 0) return 'Разделы';
  return `${formatCount(totalDocuments)} ${pluralRu(totalDocuments, 'документ', 'документа', 'документов')}`;
}

/** Formats the total tools count badge for the «Инструментарий» hub card. */
export function toolsCountBadge(toolCount: number): string {
  if (!Number.isFinite(toolCount) || toolCount <= 0) return 'Все';
  return `${formatCount(toolCount)}+`;
}

/** Formats an unread news badge with a star indicator when new items exist. */
export function newsUnreadBadge(unreadCount: number): string | undefined {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) return undefined;
  return unreadCount > 99 ? '★ 99+' : `★ ${unreadCount}`;
}
