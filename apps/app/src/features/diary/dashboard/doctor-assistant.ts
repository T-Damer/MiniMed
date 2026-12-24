import type { DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import {
  matchesFilter,
  matchesQuery,
  normalizeSearch,
  patientCounters,
} from '@/features/diary/dashboard/patient-list';

export const prompts = [
  {
    icon: 'chart-line',
    label: 'Сводка',
    hint: 'Нажмите «Сводка», чтобы узнать, кто заполнил дневник и кому нужно внимание.',
  },
  {
    icon: 'bell',
    label: 'Срочные',
    hint: 'Нажмите «Срочные», затем имя пациента, чтобы открыть его дневник.',
  },
  {
    icon: 'plus',
    create: true,
    label: 'Добавить пациента',
    hint: 'Нажмите «Добавить пациента». Заполните карточку и покажите пациенту QR-код.',
  },
  {
    icon: 'book-open',
    label: 'Материалы',
    hint: 'Выберите памятку для пациента. Её можно отправить или добавить в дневник как задание.',
  },
] as const;

export function questionKind(query: string) {
  const text = normalizeSearch(query);
  if (/материал|памятк|психообразован|задани/u.test(text)) return 'materials';
  if (/опросник|анкет/u.test(text)) return 'scales';
  if (/добав|созда|подключ|qr|новый пациент/u.test(text)) return 'create';
  if (/сроч|тревог|внимани|сигнал/u.test(text)) return 'urgent';
  if (/молч|давно|пропуск|не писал|не заполня|без запис/u.test(text)) return 'silent';
  if (/сегодня|с утра/u.test(text)) return 'today';
  if (/сводк|отчет|статистик|сколько|динамик|обзор/u.test(text)) return 'summary';
  if (/помощ|как |что умеешь|подскаж/u.test(text)) return 'help';
  return 'name';
}

export function doctorAnswer(query: string, patients: readonly DoctorPatient[], now: Date) {
  const kind = questionKind(query);
  switch (kind) {
    case 'materials':
      return {
        text: 'Откройте памятку и нажмите «Поделиться». Чтобы она осталась в дневнике, в редакторе экрана пациента выберите «Задание».',
        link: { label: 'Выбрать материал', hash: '#/notes/worksheets?materials=1' },
      };
    case 'scales':
      return {
        text: 'Найдите шкалу по названию или создайте свой опросник кнопкой «+».',
        link: { label: 'Опросники', hash: '#/assessments/mine' },
      };
    case 'create':
      return {
        text: 'Заполните карточку, выберите разделы дневника и покажите QR-код пациенту.',
        link: { label: 'Добавить пациента', hash: '#/notes/diaries/new' },
      };
    case 'help':
      return {
        text: 'Спросите «Кто писал сегодня?», «Кто давно не писал?» или введите имя пациента. Могу помочь выбрать опросник или памятку.',
      };
    case 'summary': {
      const counts = patientCounters(patients, now);
      return patients.length
        ? { title: 'Сводка по дневникам', counts: { total: patients.length, ...counts } }
        : {
            text: 'Список пациентов пока пуст.',
            link: { label: 'Добавить пациента', hash: '#/notes/diaries/new' },
          };
    }
    default: {
      const found = patients.filter((patient) =>
        kind === 'name' ? matchesQuery(patient, query) : matchesFilter(patient, kind, now),
      );
      const title = {
        urgent: 'Срочные отметки',
        silent: 'Нет записей больше двух дней',
        today: 'Писали сегодня',
        name: 'Результаты поиска',
      }[kind];
      const empty = {
        urgent: 'Срочных отметок нет',
        silent: 'Нет дневников без записей',
        today: 'Сегодня ещё никто не писал',
        name: 'Не нашёл такого имени. Попробуйте часть фамилии или напишите «Помощь».',
      }[kind];
      return found.length ? { title, patients: found } : { text: empty };
    }
  }
}
