import type { AppGlyphName } from '@/components/AppGlyph';
import {
  diariesPath,
  notesConversationsPath,
  notesFormsPath,
  notesMyNotesPath,
  notesPatientsPath,
  notesTemplatesPath,
} from '@/features/notes/notes-routing';
import { pluralRu } from '@/i18n/labels';

interface NotesHubSection {
  readonly path: string;
  readonly icon: AppGlyphName;
  readonly title: string;
  readonly description: string;
  readonly class: string;
}

/** The hub navigates between sections; personal records are only listed inside their section. */
export function notesHubSections(recordingCount: number): readonly NotesHubSection[] {
  return [
    {
      path: notesPatientsPath(),
      icon: 'users',
      title: 'Пациенты',
      description: 'Карточки пациентов, визиты и показатели в динамике',
      class: 'patient-notes-protected-card',
    },
    {
      path: diariesPath(),
      icon: 'heartbeat',
      title: 'Дневники пациентов',
      description: 'Лечение и самочувствие пациентов между визитами, в реальном времени',
      class: 'patient-notes-diaries-card',
    },
    {
      path: notesConversationsPath(),
      icon: 'waveform',
      title: 'Записи бесед',
      description: `${recordingCount} ${pluralRu(recordingCount, 'запись', 'записи', 'записей')}`,
      class: 'patient-notes-protected-card',
    },
    {
      path: notesFormsPath(),
      icon: 'file-text',
      title: 'Формы',
      description: 'Официальные бланки Минздрава с подстановкой данных пациента',
      class: 'patient-notes-forms-card',
    },
    {
      path: notesTemplatesPath(),
      icon: 'notepad',
      title: 'Ваши шаблоны',
      description: 'Бланки осмотров, отчётов и других рабочих записей',
      class: 'patient-notes-template-card',
    },
    {
      path: notesMyNotesPath(),
      icon: 'notes',
      title: 'Ваши заметки',
      description: 'Личные записи и напоминания',
      class: 'patient-notes-protected-card',
    },
  ];
}
