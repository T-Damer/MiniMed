import { viruses } from '@/features/antimicrobial-spectrum/directory';
import type { Infection } from '@/features/antimicrobial-spectrum/infections';
import { lookup, normalize } from '@/features/antimicrobial-spectrum/lookup';
import { agentGroups, organismGroups } from '@/features/antimicrobial-spectrum/spectrum-data';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';

export const activityLevels = [
  { code: '3', symbol: '+++', label: 'Высокая активность' },
  { code: '2', symbol: '++', label: 'Хорошая активность' },
  { code: '1', symbol: '+', label: 'Низкая активность' },
  { code: '0', symbol: '0', label: 'Нет клинически значимой активности' },
  { code: '.', symbol: '—', label: 'Недостаточно данных (пустая ячейка)' },
] as const;

export type Axis = 'agent' | 'organism' | 'virus';
export interface Entry {
  readonly disease?: Infection;
  readonly bySymptoms?: boolean;
  readonly name: string;
  readonly group: string;
  readonly axis: Axis;
  readonly index: number;
}

const organisms = organismGroups.flatMap((group) =>
  group.items.map((item) => ({ ...item, group: group.title })),
);
const agents = agentGroups.flatMap((group) =>
  group.items.map((name) => ({ name, group: group.title })),
);

export const entries: readonly Entry[] = [
  ...agents.map(({ name, group }, index) => ({ name, group, index, axis: 'agent' as const })),
  ...organisms.map(({ name, group }, index) => ({ name, group, index, axis: 'organism' as const })),
];

const allEntries: readonly Entry[] = [
  ...entries,
  ...Object.keys(viruses).map((name, index) => ({
    name,
    index,
    group: 'Вирусы',
    axis: 'virus' as const,
  })),
];
export function activity(a: Entry, b: Entry) {
  if (a.axis === b.axis || a.axis === 'virus' || b.axis === 'virus') return undefined;
  const [agent, organism] = a.axis === 'agent' ? [a, b] : [b, a];
  const code = organisms[organism.index]?.levels[agent.index];
  return activityLevels.find((level) => level.code === code);
}

export function spectrumGroups(selected: Entry | undefined, axis: Axis, query: string) {
  const words = normalize(query).split(' ').filter(Boolean);
  const genus = words.length > 1 && /^[a-z]$/u.test(words[0] ?? '') ? words[0] : undefined;
  const results = new Map<string, Entry[]>();
  const matches = new Map(
    (selected?.axis === 'organism' ? [] : lookup(query)).map((hit) => [hit.name, hit]),
  );
  for (const item of allEntries) {
    if (selected && (selected.axis === 'virus' || item.axis === 'virus')) continue;
    const hit = matches.get(item.name);
    if (selected ? item.axis === selected.axis : !words.length && item.axis !== axis) continue;
    if (!hit && genus && !item.name.toLowerCase().startsWith(genus)) continue;
    const text = normalize(`${item.name} ${item.group}`);
    if (!hit && !words.every((word) => text.includes(word))) continue;
    const group = results.get(item.group) ?? [];
    group.push(hit ? { ...item, disease: hit.disease, bySymptoms: hit.bySymptoms } : item);
    results.set(item.group, group);
  }
  return Array.from(results, ([title, items]) => ({ title, items }));
}

export function spectrumPath(
  selected: Entry | undefined,
  axis: Axis,
  query: string,
  compare = false,
): string {
  const params = new URLSearchParams();
  if (selected) params.set('item', selected.name);
  else if (axis !== 'agent') params.set('by', axis);
  if (selected?.disease) params.set('disease', selected.disease);
  if (compare && selected?.axis === 'organism') params.set('view', 'activity');
  if (query) params.set('q', query);
  return SPECTRUM_TOOL.href + (params.size ? `?${params.toString()}` : '');
}

export function spectrumState(query: string) {
  const params = new URLSearchParams(query);
  const by = params.get('by');
  const axis: Axis = by === 'virus' || by === 'organism' ? by : 'agent';
  return {
    selected: allEntries.find((item) => item.name === params.get('item')),
    axis,
    query: params.get('q') ?? '',
  };
}
