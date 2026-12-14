import { expect, it } from 'vitest';
import {
  drugInteractionBriefs,
  interactionBriefs,
  interactionRules,
} from '@/features/drug-interactions/interaction-briefs';
import { loadInteractionIndex } from '@/features/drug-interactions/interaction-load';
import { lookupAntiseizureProfile } from '@/features/medications/pharmacology/antiseizure-targets';
import { lookupDrugPharmacology } from '@/features/medications/pharmacology/psychotropic-pharmacology';

it('covers indexed single agents with one flower, without assigning affinities to clinical observations', async () => {
  const { asset } = await loadInteractionIndex();
  const agents = asset.cards.filter(
    ([slug, codes]) =>
      codes.some((code) => /^N03A|^N02BF/u.test(code)) &&
      slug !== 'бромизовал-кальция-глюконат-кофеин-папаверин-фенобарбитал',
  );
  expect(agents).toHaveLength(22);
  for (const [slug] of agents) {
    const name = slug.replace(/-кислота$/u, ' кислота');
    const profile = lookupAntiseizureProfile(name);
    const psych = lookupDrugPharmacology(name);
    expect([profile, psych].filter(Boolean), name).toHaveLength(1);
    if (profile) {
      expect(profile.sources.every((source) => source.url?.startsWith('https://'))).toBe(true);
      expect(profile.targets.length).toBeGreaterThan(0);
      for (const point of [...profile.targets, profile.effect, profile.caution]) {
        expect(point.text.endsWith('.')).toBe(true);
        expect(point).not.toHaveProperty('affinity');
      }
      for (const alias of profile.aliases) expect(lookupAntiseizureProfile(alias)).toBe(profile);
    }
    const combinations = drugInteractionBriefs(name).filter((rule) => rule.antiseizureCombination);
    if (slug === 'гамма-аминомасляная-кислота') expect(combinations).toEqual([]);
    else expect(combinations.length, name).toBeGreaterThan(0);
  }
});

it('keeps pair evidence specific to the medicine, formulation and risk, in either order', () => {
  const combinations = interactionRules.filter((rule) => rule.antiseizureCombination);
  expect(combinations).toHaveLength(40);
  expect(new Set(combinations.map((rule) => rule.id)).size).toBe(combinations.length);
  for (const rule of combinations) {
    expect(rule.drugs).toHaveLength(1);
    expect(rule.partners).toHaveLength(1);
    expect(rule.title).toContain('+');
  }
  expect(interactionBriefs('карбамазепин', 'луразидон')[0]?.tags).toContain('Противопоказано');
  expect(interactionBriefs('кветиапин', 'ламотриджин')[0]?.mechanism).toContain('пролонгированной');
  expect(interactionBriefs('вальпроевая-кислота', 'палиперидон')[0]?.detail).toContain(
    'инъекционные',
  );
  const lev = interactionBriefs('леветирацетам', 'кветиапин')[0];
  expect(lev?.title).toBe('Кветиапин + леветирацетам');
  expect(lev?.mechanism).not.toContain('бриварацетам');
  expect(lev?.sources.map((source) => source.title)).toContain('Леветирацетам');
  expect(
    interactionBriefs('кветиапин', 'топирамат')[0]?.sources.map((source) => source.title),
  ).not.toContain('Сультиам');
  expect(interactionBriefs('леветирацетам', 'луразидон')).toEqual([]);
  expect(lookupAntiseizureProfile('Кеппра®')).toBe(lookupAntiseizureProfile('Леветирацетам'));
  expect(lookupAntiseizureProfile('Габапентин + другое вещество')).toBeUndefined();
  expect(lookupAntiseizureProfile('фенобарбитал-комби')).toBeUndefined();
});

it('links Topamax to the four targets and distinguishes parent drug and metabolite findings', () => {
  const profile = lookupAntiseizureProfile('Топамакс');
  expect(profile?.targets.map((target) => target.label)).toEqual(['Naᵥ', 'ГАМК-А', 'AMPA', 'КА']);
  expect(profile?.effect.text).toContain('профилактики мигрени');
  const pairs = drugInteractionBriefs('Топирамат');
  expect(pairs.map((pair) => pair.drugs[0]).sort()).toEqual([
    'галоперидол',
    'кветиапин',
    'клозапин',
    'оланзапин',
    'рисперидон',
  ]);
  expect(interactionBriefs('рисперидон', 'топирамат')[0]?.mechanism).toContain(
    'Суммарная экспозиция',
  );
  expect(interactionBriefs('топирамат', 'галоперидол')[0]?.mechanism).toContain('метаболита');
});
