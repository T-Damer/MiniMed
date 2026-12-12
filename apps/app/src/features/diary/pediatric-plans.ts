import type { QuickPlan } from '@/features/diary/quick-plan';

// Adapted for families from kvazar-assistant/rules/treatment/orvi.yaml (rhinitis,
// fever) and rules/doc-templates.yaml (abdominal symptoms, primary varicella).
// PRN options are never converted into timed diary reminders automatically.
export const pediatricPlans: readonly (QuickPlan & {
  readonly group?: 'ОРВИ';
  readonly variant?: string;
  readonly options: readonly string[];
})[] = [
  {
    title: 'ОРВИ',
    group: 'ОРВИ',
    variant: 'Базовый шаблон',
    note: 'Чаще поите ребёнка. При лихорадке с дискомфортом дайте одно назначенное жаропонижающее. Не чередуйте их. При затруднённом дыхании или лихорадке у младенца до 3 месяцев срочно обратитесь за помощью.',
    options: ['Парацетамол', 'Ибупрофен'],
    drugs: [],
  },
  {
    title: 'ОРВИ · насморк',
    group: 'ОРВИ',
    variant: 'С насморком',
    note: 'Увлажняйте нос солевыми каплями. Перед кормлением бережно удаляйте слизь. Предлагайте питьё, продолжайте грудное вскармливание. Если ребёнку трудно дышать или пить, срочно обратитесь за помощью.',
    options: ['Аква Марис для детей'],
    drugs: [],
  },
  {
    title: 'ОРВИ · ОКИ',
    group: 'ОРВИ',
    variant: 'С ОКИ',
    note: 'При рвоте или диарее давайте раствор для регидратации часто, малыми порциями. Продолжайте кормление грудью. Если ребёнок мало мочится, не может пить или боль нарастает, срочно обратитесь за помощью.',
    options: ['Раствор для пероральной регидратации'],
    drugs: [],
  },
  {
    title: 'Ветрянка',
    note: 'Оставайтесь дома до образования корочек на всех пузырьках. Давайте пить, коротко подстригите ногти. Не давайте аспирин и ибупрофен. Если кожа краснеет и болит, срочно обратитесь к врачу.',
    options: ['Парацетамол'],
    drugs: [],
  },
];
