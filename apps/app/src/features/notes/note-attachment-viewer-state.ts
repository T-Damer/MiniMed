import type { NoteFile } from '@/state/note-files';
import { noteFileSrc } from '@/state/note-files';
import { attachmentViewerKind } from '@/state/thumbnails';

export type ViewerState =
  | { readonly kind: 'image'; readonly name: string; readonly src: string }
  | {
      readonly kind: 'video';
      readonly name: string;
      readonly src: string;
      readonly poster?: string;
    }
  | {
      readonly kind: 'audio';
      readonly name: string;
      readonly src: string;
      /** Absent for a recording that is not saved yet; transcription needs a stored file. */
      readonly record?: NoteFile;
    }
  | {
      readonly kind: 'text';
      readonly name: string;
      readonly mimeType?: string;
      readonly blob: Blob;
    }
  | {
      readonly kind: 'pdf';
      readonly name: string;
      readonly blob: Blob;
      /** Where the reader stopped is remembered under this id; absent for a file not saved yet. */
      readonly resumeKey?: string;
    }
  | { readonly kind: 'download'; readonly name: string; readonly record: NoteFile };

/** The recorder generates this name. Older Android imports sometimes inferred video from .webm. */
export function noteFileKind(record: NoteFile) {
  if (
    record.blob.type.startsWith('audio/') ||
    (/^Голос \d{2}-\d{2}-\d{2}\.webm$/iu.test(record.name) &&
      (!record.mimeType ||
        record.mimeType === 'video/webm' ||
        record.mimeType === 'application/octet-stream'))
  )
    return 'audio';
  return attachmentViewerKind(record.mimeType);
}

export function recordToViewerState(record: NoteFile): ViewerState {
  const kind = noteFileKind(record);
  if (kind === 'image') {
    return {
      kind: 'image',
      name: record.name,
      src: record.thumbnailDataUrl ?? noteFileSrc(record),
    };
  }
  if (kind === 'video') {
    return {
      kind,
      name: record.name,
      src: noteFileSrc(record),
      ...(record.thumbnailDataUrl ? { poster: record.thumbnailDataUrl } : {}),
    };
  }
  if (kind === 'audio') {
    return {
      kind,
      name: record.name,
      src: noteFileSrc(record),
      record,
    };
  }
  if (kind === 'text') {
    return { kind: 'text', name: record.name, mimeType: record.mimeType, blob: record.blob };
  }
  if (kind === 'pdf') {
    return { kind: 'pdf', name: record.name, blob: record.blob, resumeKey: `note:${record.id}` };
  }
  return { kind: 'download', name: record.name, record };
}
