import type { CodedTargetEntry, DrugCodebookDictionary } from '@localmed/contracts';
import type { DecodedEffect } from '@/features/medications/codebook/drug-codebook-load';
import {
  actionDirection,
  targetDirections,
  targetReference,
} from '@/features/medications/pharmacology/receptor-encyclopedia';

/** Only use associations explicitly recorded for this drug and target. */
export function effectsForTarget(
  effects: readonly DecodedEffect[],
  targetId: string,
): readonly DecodedEffect[] {
  return effects.filter((effect) => effect.receptors.some((receptor) => receptor.id === targetId));
}

export function groupTargetEffects(
  targets: readonly CodedTargetEntry[],
  receptors: DrugCodebookDictionary['rec'],
  effects: readonly DecodedEffect[],
) {
  const rows = targets.map((target) => {
    const name = receptors[target.r]?.name;
    const info = targetReference(target.r, name ?? '');
    const direction = actionDirection(target.action);
    const directions = info ? targetDirections(info, target.action) : [];
    return {
      name,
      target,
      reference: directions.find((item) => item.kind === direction)?.text,
      alternatives: direction ? [] : directions,
      effects: effectsForTarget(effects, target.r),
    };
  });
  const hasEffect = (row: (typeof rows)[number]) =>
    Boolean(row.reference || row.alternatives.length || row.effects.length);
  return [
    { title: 'Мишени и эффекты', rows: rows.filter(hasEffect) },
    { title: 'Мишени без указанного эффекта', rows: rows.filter((row) => !hasEffect(row)) },
  ].filter((group) => group.rows.length);
}
