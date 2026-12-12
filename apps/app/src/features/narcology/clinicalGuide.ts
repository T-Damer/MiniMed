import type { HelpSource } from '@/components/help-sources';
import { profileFor } from '@/features/narcology/kinetics';
import { references } from '@/features/narcology/sources';
import { classes, substances } from '@/features/narcology/substances';
import { syndromes } from '@/features/narcology/syndromes';

export type Substance = (typeof substances)[number];
const normalize = (text: string) => text.toLowerCase().replaceAll('ё', 'е').trim();
export function sectionsFor(query: string) {
  const needle = normalize(query);
  return Object.entries(classes)
    .map(([id, label]) => {
      const rows = substances.filter(
        (item) =>
          item.group === id &&
          normalize([label, item.name, item.aliases, item.representative].join(' ')).includes(
            needle,
          ),
      );
      return { id, label, rows };
    })
    .filter((group) => group.rows.length);
}
const additional: Partial<Record<number, keyof typeof references>> = {
  5: 'forms',
  6: 'ld',
  7: 'fh',
  8: 'opio',
  9: 'ser',
  37: 'toluol',
  39: 'aco',
  40: 'dc',
  44: 'butane',
};
export function articleSources(item: Substance): HelpSource[] {
  const extra = additional[item.row];
  const keys = new Set<keyof typeof references>([
    'tox',
    'lsd',
    ...syndromes[item.syndrome].sources,
  ]);
  if (extra) keys.add(extra);
  const profile = profileFor(item.kinetics);
  if (profile?.kind === 'decay') keys.add('t1');
  const list: HelpSource[] = Array.from(keys, (key) => references[key]);
  if (profile) list.push(...profile.sources);
  if (item.cid)
    list.push({
      title: 'Структура и молекулярная формула',
      publisher: 'PubChem',
      url: `https://pubchem.ncbi.nlm.nih.gov/compound/${item.cid}`,
    });
  return list;
}

export const stages = ['Признаки', 'Угроза', 'Помощь', 'Далее'] as const;
export function stageDetails(item: Substance) {
  const profile = syndromes[item.syndrome];
  return [
    ['Как распознать', profile.signs, profile.assess],
    [
      'При росте дозы · тяжёлая интоксикация',
      profile.danger,
      'При нарушении сознания, дыхания или судорогах немедленно вызвать 112. В стационаре начать с оценки дыхательных путей, вентиляции и кровообращения.',
    ],
    ['В стационаре', profile.care, profile.mixes],
    [
      'Наблюдение и отмена',
      profile.followUp,
      'Уточнить тягу, утрату контроля и продолжение употребления вопреки вреду. При повторных эпизодах обсудить помощь нарколога.',
    ],
  ] as const;
}

// Unit exposure after distribution, first-order elimination. Second identical
// exposure after one half-life solely illustrates superposition, never a dose schedule.
export function residual(t: number, repeat: boolean): number {
  return 2 ** -t + (repeat && t >= 1 ? 2 ** (1 - t) : 0);
}
