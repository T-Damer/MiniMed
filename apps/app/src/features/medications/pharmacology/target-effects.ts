import type { CodedTargetEntry, DrugCodebookDictionary } from '@localmed/contracts';
import type { DecodedEffect } from '@/features/medications/codebook/drug-codebook-load';
import {
  actionDirection,
  targetDirections,
  targetReference,
} from '@/features/medications/pharmacology/receptor-encyclopedia';

// Reviewed pharmacodynamics replace corrupted OCR target strings for this exact INN only.
// Keep the effect specific to the drug. It must not be extrapolated to other opioid ligands.
const entericOpioids = {
  id: 'R_ENTERIC_OPIOID',
  name: 'Периферические δ-, μ- и κ-опиоидные рецепторы кишечника',
};
export const reviewedPharmacology: Readonly<
  Record<
    string,
    {
      readonly targets: readonly CodedTargetEntry[];
      readonly effects: readonly DecodedEffect[];
      readonly source: { readonly label: string; readonly url: string };
    }
  >
> = {
  тримебутин: {
    targets: [{ r: entericOpioids.id, action: 'modulator', confirmed: true }],
    effects: [
      {
        id: 'enteric-motility',
        label: 'Регуляция перистальтики ЖКТ через энкефалинергическую систему кишечника',
        receptors: [entericOpioids],
        confirmed: true,
      },
      {
        id: 'visceral-sensitivity',
        label: 'Нормализация висцеральной чувствительности и уменьшение абдоминальной боли',
        receptors: [],
        confirmed: true,
      },
    ],
    source: {
      label: 'Тримедат · фармакодинамика',
      url: 'https://trimedat.ru/instructions/trimedat-100/',
    },
  },
};

/** Only use associations explicitly recorded for this drug and target. */
export function effectsForTarget(
  effects: readonly DecodedEffect[],
  targetId: string,
): readonly DecodedEffect[] {
  return effects.filter((effect) => effect.receptors.some((receptor) => receptor.id === targetId));
}

export function targetEffectRows(
  targets: readonly CodedTargetEntry[],
  receptors: DrugCodebookDictionary['rec'],
  effects: readonly DecodedEffect[],
) {
  const all = [...targets];
  const known = new Set(targets.map((target) => target.r));
  // Some instructions state the effect and receptor together without naming the action.
  for (const effect of effects)
    for (const receptor of effect.receptors) {
      if (known.has(receptor.id)) continue;
      all.push({ r: receptor.id, action: 'unknown', confirmed: effect.confirmed });
      known.add(receptor.id);
    }
  const rows = all.map((target) => {
    const linked = effectsForTarget(effects, target.r);
    const name =
      receptors[target.r]?.name ?? linked[0]?.receptors.find((item) => item.id === target.r)?.name;
    const info = targetReference(target.r, name ?? '');
    const direction = actionDirection(target.action);
    const directions = info ? targetDirections(info, target.action) : [];
    return {
      name,
      target,
      source: info?.source,
      reference: directions.find((item) => item.kind === direction)?.text,
      alternatives: direction || linked.length ? [] : directions,
      effects: linked,
    };
  });
  const hasEffect = (row: (typeof rows)[number]) =>
    Boolean(row.reference || row.alternatives.length || row.effects.length);
  return rows.toSorted((a, b) => Number(hasEffect(b)) - Number(hasEffect(a)));
}
