import { describe, expect, it } from 'vitest';
import { clinical, topics } from '@/features/antimicrobial-spectrum/clinical';
import { diagnosticTests } from '@/features/antimicrobial-spectrum/diagnostics';
import { bacteria, directory, viruses } from '@/features/antimicrobial-spectrum/directory';
import { guidelineTitles } from '@/features/antimicrobial-spectrum/guidelines';
import { infections } from '@/features/antimicrobial-spectrum/infections';
import { infectionResults, lookup } from '@/features/antimicrobial-spectrum/lookup';
import { photographs } from '@/features/antimicrobial-spectrum/photographs';
import { vaccinationFor } from '@/features/antimicrobial-spectrum/prevention';
import { briefSources } from '@/features/antimicrobial-spectrum/references';
import {
  activity,
  entries,
  spectrumGroups,
  spectrumPath,
  spectrumState,
} from '@/features/antimicrobial-spectrum/spectrum';
import { microbialTraits } from '@/features/antimicrobial-spectrum/traits';
import { readNotesRoute } from '@/features/notes/notes-routing';
import { matchingCatalogTools } from '@/features/search/searchCatalog';

describe('infection directory', () => {
  it('covers every poster row and keeps viruses outside both axes of activity', () => {
    expect(Object.keys(bacteria).sort()).toEqual(
      entries
        .filter((e) => e.axis === 'organism')
        .map((e) => e.name)
        .sort(),
    );
    const virusRows = spectrumGroups(undefined, 'virus', '').flatMap((g) => g.items);
    expect(virusRows.map((row) => row.name)).toEqual(Object.keys(viruses));
    const agent = entries[0];
    if (!agent) throw Error('Missing agents');
    for (const virus of virusRows) {
      expect(activity(virus, agent)).toBeUndefined();
      expect(spectrumGroups(virus, 'agent', '')).toEqual([]);
      expect(spectrumState(spectrumPath(virus, 'virus', '').split('?')[1] ?? '').selected).toEqual(
        virus,
      );
    }
    expect(spectrumGroups(agent, 'virus', 'корь')).toEqual([]);
  });
  it('links each condition to its own topics, tests, sources and eligible groups', () => {
    const used = new Set<string>();
    const media = import.meta.glob('./micrographs/*.webp');
    expect(Object.keys(media).length).toBe(
      new Set(Object.values(directory).map((p) => p.photo)).size,
    );
    for (const [name, p] of Object.entries(directory)) {
      expect(microbialTraits(name, p)?.structure, name).toBeTruthy();
      const { vaccine, indications } = vaccinationFor(name);
      if (vaccine?.row) expect(indications?.categories.length, name).toBeGreaterThan(0);
      const image = photographs[p.photo];
      expect(['commons.wikimedia.org', 'wwwn.cdc.gov', 'pmc.ncbi.nlm.nih.gov']).toContain(
        new URL(image.url).hostname,
      );
      expect(briefSources(name, p)).toContainEqual(image);
      if ('license' in image)
        expect(briefSources(name, p).map((source) => source.url)).toContain(image.license);
      expect(media[`./micrographs/${p.photo}.webp`]).toBeDefined();
      expect(p.diseases.length).toBeGreaterThan(0);
      for (const source of briefSources(name, p)) expect(source.url).toMatch(/^https:\/\//u);
      for (const id of p.diseases) {
        used.add(id);
        expect(clinical[id].sections).toHaveLength(topics.length);
        expect(diagnosticTests[id].length).toBeGreaterThan(0);
        expect(infections[id].code).toMatch(/^[A-Z]\d\d(?:\.\d)?$/u);
        for (const edition of infections[id].editions)
          expect(guidelineTitles[edition]).toBeTruthy();
      }
    }
    expect([...used].sort()).toEqual(Object.keys(infections).sort());
  });
  it('does not assign the same protection or toxins to related organisms', () => {
    expect(vaccinationFor('Salmonella spp.').vaccine?.kind).toBe('other');
    expect(vaccinationFor('Salmonella typhi').vaccine?.kind).toBe('epidemic');
    expect(vaccinationFor('Streptococcus pneumoniae (ПР)').vaccine?.kind).toBe('national');
    expect(vaccinationFor('Вирус гепатита C').vaccine?.kind).toBe('other');
  });
  it('keeps overlapping complaints within one presentation and honours exclusions', () => {
    expect(lookup('рези при мочеиспускании').map((h) => h.disease)).toContain('cystitis');
    expect(lookup('рези диарея')).toEqual([]);
    expect(infectionResults('нет кашля и сыпи')).toEqual([]);
    expect(infectionResults('кашель')).toEqual([]);
    expect(infectionResults('энтерококк').map((r) => r.title)).toEqual([
      'Enterococcus faecalis',
      'Enterococcus faecium',
    ]);
    expect(infectionResults('вирусы')[0]?.href).toContain('by=virus');
    expect(infections.covid.indexCode).toBe('U07');
    expect(infections.covid.code).toBe('U07.1');
    expect(infectionResults('гепатит С')[0]?.href).toContain('disease=hcv');
    expect(infectionResults('гепатит В')[0]?.href).toContain('disease=hbv');
    expect(infectionResults('E. coli')[0]?.title).toBe('Escherichia coli');
    expect(infectionResults('MRSA')[0]?.title).toBe('Staphylococcus aureus (MRSA)');
  });
  it('opens the matched presentation even if it is not the first for that organism', () => {
    const hits = matchingCatalogTools([], 'all', undefined, 'сыпь кашель конъюнктивит');
    expect(hits.map((h) => h.title)).toEqual(['Корь без осложнений']);
    expect(hits[0]?.description).toContain('Совпадение по симптомам');
    expect(matchingCatalogTools([], 'medications', undefined, 'сыпь кашель конъюнктивит')).toEqual(
      [],
    );
    const hit = infectionResults('A04.3')[0];
    const route = readNotesRoute(hit?.href ?? '');
    if (route.kind !== 'antimicrobial-spectrum') throw Error(route.kind);
    expect(spectrumState(route.query).selected?.name).toBe('Escherichia coli');
    expect(new URLSearchParams(route.query).get('disease')).toBe('coli');
  });
});
