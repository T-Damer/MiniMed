import { describe, expect, it } from 'vitest';
import {
  activity,
  entries,
  spectrumGroups,
  spectrumPath,
  spectrumState,
} from '@/features/antimicrobial-spectrum/spectrum';
import { organismGroups } from '@/features/antimicrobial-spectrum/spectrum-data';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';
import { readNotesRoute } from '@/features/notes/notes-routing';
import { matchingCatalogTools, searchCatalogTools } from '@/features/search/searchCatalog';

function entry(name: string) {
  const found = entries.find((item) => item.name === name);
  if (!found) throw new Error(name);
  return found;
}

describe('departmental antimicrobial poster', () => {
  it('opens the same reference from the poster title or the tool name', () => {
    for (const query of ['антимикробные препараты', 'спектр антибиотиков']) {
      const matches = matchingCatalogTools(searchCatalogTools(), 'all', undefined, query);
      expect(matches.map((item) => item.href)).toContain(SPECTRUM_TOOL.href);
    }
  });
  it('preserves all 63 by 64 cells and reads them identically in either direction', () => {
    const agents = entries.filter((item) => item.axis === 'agent');
    const organisms = entries.filter((item) => item.axis === 'organism');
    expect(agents).toHaveLength(64);
    expect(organisms).toHaveLength(63);
    expect(new Set(entries.map((item) => item.name)).size).toBe(127);
    for (const group of organismGroups)
      for (const row of group.items) expect(row.levels).toMatch(/^[0-3.]{64}$/u);
    const counts = new Map<string, number>();
    for (const organism of organisms)
      for (const agent of agents) {
        const level = activity(agent, organism);
        expect(activity(organism, agent)).toBe(level);
        if (!level) throw new Error(organism.name);
        counts.set(level.symbol, (counts.get(level.symbol) ?? 0) + 1);
      }
    expect(Object.fromEntries(counts)).toEqual({
      '+++': 930,
      '++': 591,
      '+': 381,
      '0': 1615,
      '—': 515,
    });
  });
  it.each([
    ['Enterococcus faecalis', 'Бензилпенициллин', '+++'],
    ['Enterococcus faecalis', 'Цефтаролин', '—'],
    ['Enterococcus faecalis', 'Рифампицин', '0'],
    ['Escherichia coli', 'Амоксициллин', '++'],
    ['Bacteroides fragilis', 'Метронидазол и др.', '+++'],
    ['Chlamydophila pneumoniae', 'Ампициллин', '0'],
    ['Borrelia recurrentis', 'Бензилпенициллин', '++'],
    ['Treponema pallidum', 'Бензилпенициллин', '+++'],
    ['Treponema pallidum', 'Ампициллин', '+'],
    ['Treponema pallidum', 'Рифампицин', '—'],
  ])('reads %s × %s from the source grid', (organism, agent, symbol) => {
    expect(activity(entry(organism), entry(agent))?.symbol).toBe(symbol);
  });
  it('searches across both indexes and filters the opposite axis in a brief', () => {
    const results = (q: string) =>
      spectrumGroups(undefined, 'agent', q).flatMap((g) => g.items.map((i) => i.name));
    expect(results('e. coli')).toEqual(['Escherichia coli']);
    expect(results('mrsa')).toEqual(['Staphylococcus aureus (MRSA)']);
    expect(results('амокс клав')).toEqual(['Амоксициллин/клавуланат']);
    expect(spectrumGroups(entry('Амоксициллин'), 'agent', 'амокс')).toEqual([]);
    expect(
      spectrumGroups(entry('Escherichia coli'), 'organism', 'карбапенемы')[0]?.items,
    ).toHaveLength(4);
  });
  it('round trips a combination drug and its filter through the notes route', () => {
    expect(readNotesRoute(SPECTRUM_TOOL.href).kind).toBe('antimicrobial-spectrum');
    const selected = entry('Амоксициллин/клавуланат');
    const route = readNotesRoute(spectrumPath(selected, 'agent', 'S. aureus'));
    if (route.kind !== 'antimicrobial-spectrum') throw new Error(route.kind);
    expect(spectrumState(route.query)).toEqual({ selected, axis: 'agent', query: 'S. aureus' });
  });
});
