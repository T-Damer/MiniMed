import { addDays, dayKey } from '@/features/diary/diary-care';
import { careInvitation, emptyCareDraft, newCareSection } from '@/features/diary/diary-care-draft';
import {
  createDiaryId,
  type DiaryInvitation,
  parseDiaryInvitation,
} from '@/features/diary/diary-model';
import { parseDoseQuery } from '@/features/prescription/dose-query';

export interface QuickDrug {
  readonly name: string;
  readonly dose: string;
  readonly times: string;
  readonly days: string;
}
export interface QuickPlan {
  readonly title: string;
  readonly note: string;
  readonly drugs: readonly QuickDrug[];
}
export const newDrug = (): QuickDrug => ({ name: '', dose: '', times: '', days: '' });
export const planPresets = [
  {
    title: 'Самочувствие ребёнка',
    note: 'Отмечайте самочувствие ребёнка. Запишите изменения и вопросы к следующему приёму.',
    drugs: [],
  },
  {
    title: 'Контроль приёма',
    note: 'Отмечайте каждый приём и изменения самочувствия.',
    drugs: [newDrug()],
  },
] as const satisfies readonly QuickPlan[];
export function doseForPlan(name: string, months: string, kg: string) {
  if (!name.trim() || !/^\d{1,4}$/u.test(months) || !/^\d{1,3}(?:[.,]\d{1,2})?$/u.test(kg))
    return null;
  const query = parseDoseQuery(`${name.trim()} ${months} мес ${kg} кг`);
  if (
    !query ||
    query.ageDays === null ||
    query.weightKg !== Number(kg.replace(',', '.')) ||
    query.name !== name.trim().toLowerCase().replaceAll('ё', 'е')
  )
    return null;
  return query;
}

export function issueQuickPlan(plan: QuickPlan): DiaryInvitation {
  if (!plan.title.trim()) throw new Error('Укажите название плана.');
  const today = dayKey(new Date());
  const sections = plan.drugs.map((drug) => {
    const slots = drug.times.trim().split(/[ ,;]+/u);
    if (!drug.name.trim() || !drug.dose.trim())
      throw new Error('Заполните название и дозу для каждого препарата.');
    if (
      slots.length > 8 ||
      new Set(slots).size !== slots.length ||
      slots.some((s) => !/^([01]\d|2[0-3]):[0-5]\d$/u.test(s))
    )
      throw new Error('Укажите время каждого приёма в формате ЧЧ:ММ без повторов.');
    if (!/^[1-9]\d{0,2}$/u.test(drug.days) || Number(drug.days) > 365)
      throw new Error('Укажите длительность курса от 1 до 365 дней.');
    return {
      ...newCareSection('drug'),
      title: drug.name,
      dose: drug.dose,
      times: slots.map((time) => ({ time, meal: undefined })),
      course: [{ from: today, to: addDays(today, Number(drug.days) - 1) }],
    };
  });
  const diary = careInvitation({
    id: createDiaryId(),
    draft: {
      ...emptyCareDraft(),
      sections: [...sections, { ...newCareSection('score'), times: [] }],
    },
    doctor: '',
    note: plan.note,
  });
  return parseDiaryInvitation({ ...diary, title: plan.title, consent: false });
}

const KEY = 'signum.quick-plans.v1';
export function readQuickTemplates(storage: Storage): QuickPlan[] {
  const values: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
  if (!Array.isArray(values) || values.length > 40)
    throw new Error('Не удалось прочитать шаблоны.');
  return values.map((entry: unknown) => {
    const diary = parseDiaryInvitation(entry);
    return {
      title: diary.title,
      note: diary.note ?? '',
      drugs: (diary.plan ?? []).map((item) => {
        const range = item.course?.[0];
        return {
          name: item.name,
          dose: '',
          times: item.times?.map((t) => t.time).join(', ') ?? '',
          days: range ? String(1 + (Date.parse(range.to) - Date.parse(range.from)) / 86400000) : '',
        };
      }),
    };
  });
}

export function storeQuickTemplate(storage: Storage, plan: QuickPlan): QuickPlan[] {
  const saved = readQuickTemplates(storage);
  if (saved.some((t) => t.title === plan.title.trim()))
    throw new Error('Шаблон с таким названием уже есть.');
  if (saved.length >= 40) throw new Error('Сохранено 40 шаблонов.');
  const diary = issueQuickPlan(plan);
  const existing: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
  if (!Array.isArray(existing)) throw new Error('Не удалось прочитать шаблоны.');
  storage.setItem(
    KEY,
    JSON.stringify([{ ...diary, plan: diary.plan?.map(({ dose, ...item }) => item) }, ...existing]),
  );
  return readQuickTemplates(storage);
}
