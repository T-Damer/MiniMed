import { isReaderLinkCaseAllowed } from '@/features/library/reader-link-case';
import {
  type DocumentToolTextSegment,
  segmentTextWithToolLinks,
} from '@/features/tool-links/document-tool-links';

export function segmentReaderToolLinks(text: string): readonly DocumentToolTextSegment[] {
  return segmentTextWithToolLinks(text).map((segment) =>
    segment.kind !== 'text' && !isReaderLinkCaseAllowed(segment.value)
      ? { kind: 'text', value: segment.value }
      : segment,
  );
}
