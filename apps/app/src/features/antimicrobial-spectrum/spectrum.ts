import { agentGroups, organismGroups } from '@/features/antimicrobial-spectrum/spectrum-data';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';

export const activityLevels = [
  { code: '3', symbol: '+++', label: 'Высокая активность' },
  { code: '2', symbol: '++', label: 'Хорошая активность' },
  { code: '1', symbol: '+', label: 'Низкая активность' },
  { code: '0', symbol: '0', label: 'Нет клинически значимой активности' },
  { code: '.', symbol: '—', label: 'Недостаточно данных (пустая ячейка)' },
] as const;

type Axis = 'agent' | 'organism';
interface Entry {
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

export function activity(a: Entry, b: Entry) {
  if (a.axis === b.axis) return undefined;
  const [agent, organism] = a.axis === 'agent' ? [a, b] : [b, a];
  const code = organisms[organism.index]?.levels[agent.index];
  return activityLevels.find((level) => level.code === code);
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^a-zа-я0-9]+/gu, ' ')
    .trim();
}

export function spectrumGroups(selected: Entry | undefined, axis: Axis, query: string) {
  const words = normalize(query).split(' ').filter(Boolean);
  const genus = words.length > 1 && /^[a-z]$/u.test(words[0] ?? '') ? words[0] : undefined;
  const results = new Map<string, Entry[]>();
  for (const item of entries) {
    if (selected ? item.axis === selected.axis : !words.length && item.axis !== axis) continue;
    if (genus && !item.name.toLowerCase().startsWith(genus)) continue;
    const text = normalize(`${item.name} ${item.group}`);
    if (!words.every((word) => text.includes(word))) continue;
    const group = results.get(item.group) ?? [];
    group.push(item);
    results.set(item.group, group);
  }
  return Array.from(results, ([title, items]) => ({ title, items }));
}

export function spectrumPath(selected: Entry | undefined, axis: Axis, query: string): string {
  const params = new URLSearchParams();
  if (selected) params.set('item', selected.name);
  else if (axis === 'organism') params.set('by', axis);
  if (query) params.set('q', query);
  return SPECTRUM_TOOL.href + (params.size ? `?${params.toString()}` : '');
}

export function spectrumState(query: string) {
  const params = new URLSearchParams(query);
  const axis: Axis = params.get('by') === 'organism' ? 'organism' : 'agent';
  return {
    selected: entries.find((item) => item.name === params.get('item')),
    axis,
    query: params.get('q') ?? '',
  };
}
