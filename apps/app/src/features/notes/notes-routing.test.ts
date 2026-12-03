import { describe, expect, it } from 'vitest';

import {
  diaryNewPatientPath,
  diaryServicePath,
  isNotesFullscreenRoute,
  notesCardEntryPath,
  notesConversationsPath,
  notesDrugComparisonPath,
  notesFormsPath,
  notesMyNotesPath,
  notesNewPatientPath,
  notesPath,
  notesPatientsPath,
  notesPsyStatusPath,
  notesSkinPhotoPath,
  notesTemplatesPath,
  notesVaccinationPath,
  notesWorksheetPath,
  notesWorksheetsPath,
  noteTemplatePath,
  readNotesRoute,
  withNotesFullscreen,
} from '@/features/notes/notes-routing';

describe('notes routing', () => {
  it('opens personal notes and conversations as their own hub sections', () => {
    expect(notesMyNotesPath()).toBe('#/notes/my');
    expect(readNotesRoute(notesMyNotesPath())).toEqual({ kind: 'my' });
    expect(notesConversationsPath()).toBe('#/notes/conversations');
    expect(readNotesRoute(notesConversationsPath())).toEqual({ kind: 'conversations' });
  });

  it('opens existing and new note links directly in the fullscreen editor', () => {
    const path = notesPath('card/1', 'note/1');
    expect(readNotesRoute(path)).toEqual({ kind: 'record', cardId: 'card/1', noteId: 'note/1' });
    expect(isNotesFullscreenRoute(path)).toBe(true);
    expect(isNotesFullscreenRoute(notesPath('card/1', 'new'))).toBe(true);
    expect(isNotesFullscreenRoute(notesMyNotesPath())).toBe(false);
    expect(isNotesFullscreenRoute(notesPath('card/1'))).toBe(false);
    expect(notesCardEntryPath('card/1', ['note/1'])).toBe(path);
    expect(notesCardEntryPath('card/1', ['note/1', 'note/2'])).toBe(notesPath('card/1'));
    expect(notesCardEntryPath('card/1', [])).toBe(notesPath('card/1'));
  });

  it('opens «Новый пациент» empty or at a draft to continue', () => {
    expect(diaryNewPatientPath()).toBe('#/notes/diaries/new');
    expect(readNotesRoute(diaryNewPatientPath())).toEqual({ kind: 'diaries', patientId: 'new' });
    const path = diaryNewPatientPath('k3v9q0a1b2c3d4e5f6g7');
    expect(readNotesRoute(path)).toEqual({
      kind: 'diaries',
      patientId: 'new',
      draft: 'k3v9q0a1b2c3d4e5f6g7',
    });
    // Not a draft id: the list, not an empty form under a name that is no draft.
    expect(readNotesRoute('#/notes/diaries/new/Не-id')).toEqual({ kind: 'diaries' });
  });

  it('opens «Обзор сервиса» at its own address', () => {
    expect(diaryServicePath()).toBe('#/notes/diaries/service');
    expect(readNotesRoute(diaryServicePath())).toEqual({ kind: 'diaries', patientId: 'service' });
    // Only the page itself: a sub-path is the list.
    expect(readNotesRoute('#/notes/diaries/service/screen')).toEqual({ kind: 'diaries' });
  });

  it('opens «Кожа по фото» at its own address', () => {
    expect(readNotesRoute(notesSkinPhotoPath())).toEqual({ kind: 'skin-photo' });
    expect(readNotesRoute('#/notes/skin-photo?x=1')).toEqual({ kind: 'skin-photo' });
    expect(readNotesRoute(notesPsyStatusPath())).toEqual({ kind: 'psy-status' });
    expect(readNotesRoute(notesPsyStatusPath('rec 1'))).toEqual({
      kind: 'psy-status',
      recordingId: 'rec 1',
    });
  });

  it('opens the drug comparison with typed names and exact drugs', () => {
    expect(readNotesRoute('#/notes/drug-comparison')).toEqual({
      kind: 'drug-comparison',
      names: [],
      drugs: [],
    });
    const path = notesDrugComparisonPath(['нурофен'], ['ибупрофен|Нурофен', 'парацетамол']);
    expect(readNotesRoute(path)).toEqual({
      kind: 'drug-comparison',
      names: ['нурофен'],
      drugs: ['ибупрофен|Нурофен', 'парацетамол'],
    });
    expect(notesDrugComparisonPath()).toBe('#/notes/drug-comparison');
  });

  it('parses the CBT worksheets catalog, a sheet and its editor', () => {
    expect(readNotesRoute(notesWorksheetsPath())).toEqual({ kind: 'worksheets' });
    expect(readNotesRoute(notesWorksheetPath('cbt-thought-record'))).toEqual({
      kind: 'worksheet',
      id: 'cbt-thought-record',
    });
    expect(readNotesRoute(notesWorksheetPath('file/1', true))).toEqual({
      kind: 'worksheet',
      id: 'file/1',
      edit: true,
    });
    expect(readNotesRoute('#/notes/worksheets/a/b')).toEqual({ kind: 'worksheets' });
  });

  it('parses index, templates, card, new-record, and record routes', () => {
    expect(readNotesRoute('#/notes')).toEqual({ kind: 'index' });
    expect(readNotesRoute('#/notes/templates')).toEqual({ kind: 'templates' });
    expect(readNotesRoute('#/notes/templates?create=1')).toEqual({
      kind: 'templates',
      create: true,
    });
    expect(readNotesRoute('#/notes/templates/template%2F1')).toEqual({
      kind: 'template',
      documentId: 'template/1',
    });
    expect(readNotesRoute('#/notes/card%2F1')).toEqual({
      kind: 'card',
      cardId: 'card/1',
    });
    expect(readNotesRoute('#/notes/card-1/records/new')).toEqual({
      kind: 'new-record',
      cardId: 'card-1',
    });
    expect(readNotesRoute('#/notes/card-1/records/note%2F1')).toEqual({
      kind: 'record',
      cardId: 'card-1',
      noteId: 'note/1',
    });
    expect(readNotesRoute('#/notes/card-1/records/note-1?fullscreen=1')).toEqual({
      kind: 'record',
      cardId: 'card-1',
      noteId: 'note-1',
    });
  });

  it('parses protected patient and dynamics routes without mixing ordinary notes', () => {
    expect(readNotesRoute('#/notes/patients')).toEqual({ kind: 'patients' });
    expect(readNotesRoute('#/notes/patients/new')).toEqual({ kind: 'new-patient' });
    expect(readNotesRoute('#/notes/patients/patient%2F1')).toEqual({
      kind: 'patient',
      patientId: 'patient/1',
    });
    expect(readNotesRoute('#/notes/patients/patient%2F1?episode=episode%2F1')).toEqual({
      kind: 'patient',
      patientId: 'patient/1',
      episodeId: 'episode/1',
    });
    expect(readNotesRoute('#/notes/patients/patient%2F1/dynamics')).toEqual({
      kind: 'patient-dynamics',
      patientId: 'patient/1',
    });
  });

  it('parses the vaccination calendar route with the part it was opened on', () => {
    expect(readNotesRoute('#/notes/vaccination')).toEqual({ kind: 'vaccination' });
    expect(readNotesRoute('#/notes/vaccination?part=epidemic')).toEqual({
      kind: 'vaccination',
      part: 'epidemic',
    });
    expect(notesVaccinationPath()).toBe('#/notes/vaccination');
    expect(notesVaccinationPath('plan')).toBe('#/notes/vaccination?part=plan');
    expect(readNotesRoute(notesVaccinationPath('procedure'))).toEqual({
      kind: 'vaccination',
      part: 'procedure',
    });
  });

  it('parses the official forms routes with the patient and episode they were opened from', () => {
    expect(readNotesRoute('#/notes/forms')).toEqual({ kind: 'forms' });
    expect(readNotesRoute('#/notes/forms/ru.minzdrav.274n.070u')).toEqual({
      kind: 'form',
      formId: 'ru.minzdrav.274n.070u',
    });
    expect(readNotesRoute('#/notes/forms/form%2F1?patient=p%2F1&episode=e1')).toEqual({
      kind: 'form',
      formId: 'form/1',
      patientId: 'p/1',
      episodeId: 'e1',
    });
    expect(readNotesRoute('#/notes/forms?patient=p1&episode=e1')).toEqual({
      kind: 'forms',
      patientId: 'p1',
      episodeId: 'e1',
    });
    expect(notesFormsPath(undefined, { patientId: 'p 1' })).toBe('#/notes/forms?patient=p+1');
    expect(readNotesRoute('#/notes/forms/%')).toEqual({ kind: 'forms' });
    expect(readNotesRoute('#/notes/forms/a/b')).toEqual({ kind: 'forms' });
    expect(notesFormsPath()).toBe('#/notes/forms');
    expect(notesFormsPath('f1', { patientId: 'p/1', episodeId: 'e1' })).toBe(
      '#/notes/forms/f1?patient=p%2F1&episode=e1',
    );
    expect(readNotesRoute(notesFormsPath('f 1', { patientId: 'p 1' }))).toEqual({
      kind: 'form',
      formId: 'f 1',
      patientId: 'p 1',
    });
  });

  it('falls back safely for malformed or incomplete routes', () => {
    expect(readNotesRoute('#/search')).toEqual({ kind: 'index' });
    expect(readNotesRoute('#/notes/card-1/other')).toEqual({
      kind: 'card',
      cardId: 'card-1',
    });
    expect(readNotesRoute('#/notes/templates/extra/path')).toEqual({ kind: 'templates' });
    expect(readNotesRoute('#/notes/%')).toEqual({ kind: 'index' });
  });

  it('builds encoded notes paths', () => {
    expect(notesPath()).toBe('#/notes');
    expect(notesPath('card/1')).toBe('#/notes/card%2F1');
    expect(notesPath('card/1', 'note/1')).toBe('#/notes/card%2F1/records/note%2F1');
    expect(notesPatientsPath()).toBe('#/notes/patients');
    expect(notesPatientsPath('patient/1')).toBe('#/notes/patients/patient%2F1');
    expect(notesPatientsPath('patient/1', false, 'episode/1')).toBe(
      '#/notes/patients/patient%2F1?episode=episode%2F1',
    );
    expect(notesPatientsPath('patient/1', true)).toBe('#/notes/patients/patient%2F1/dynamics');
    expect(notesNewPatientPath()).toBe('#/notes/patients/new');
    expect(notesTemplatesPath()).toBe('#/notes/templates');
    expect(notesTemplatesPath(true)).toBe('#/notes/templates?create=1');
    expect(noteTemplatePath('template/1')).toBe('#/notes/templates/template%2F1');
  });

  it('round-trips the fullscreen editor flag without changing the note route', () => {
    const path = notesPath('card-1', 'note-1');
    const fullscreenPath = withNotesFullscreen(path, true);
    expect(fullscreenPath).toBe(`${path}?fullscreen=1`);
    expect(isNotesFullscreenRoute(fullscreenPath)).toBe(true);
    expect(withNotesFullscreen(fullscreenPath, false)).toBe(path);
  });
});
