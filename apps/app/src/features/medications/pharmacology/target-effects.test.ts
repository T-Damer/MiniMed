import { describe, expect, it } from 'vitest';
import {
  lookupReceptorInfo,
  referenceTargetEffect,
} from '@/features/medications/pharmacology/receptor-encyclopedia';
import {
  effectsForTarget,
  groupTargetEffects,
} from '@/features/medications/pharmacology/target-effects';

describe('referenceTargetEffect', () => {
  it('matches the exact subtype and direction separately from drug-specific claims', () => {
    expect(referenceTargetEffect('β₂-адренорецепторы', 'agonist')).toMatch(/бронхо/iu);
    expect(referenceTargetEffect('β2-адренорецепторы', 'antagonist')).not.toEqual(
      referenceTargetEffect('β2-адренорецепторы', 'agonist'),
    );
    expect(referenceTargetEffect('ЦОГ-2 (циклооксигеназа-2)', 'inhibitor')).toBeTruthy();
    expect(referenceTargetEffect('М-холинорецепторы', 'antagonist')).toBeTruthy();
    expect(referenceTargetEffect('', 'Антагонист', 'R_D2')).toBe(
      referenceTargetEffect('D2', 'blocker'),
    );
    expect(referenceTargetEffect('', 'inhibitor', 'R_COX2')).toBe(
      referenceTargetEffect('ЦОГ-2', 'inhibitor'),
    );
    for (const label of ['Дофамин', 'Серотонин', 'α2δ', 'Антитромбин', 'ГАМК'])
      expect(lookupReceptorInfo(label)).toBeNull();
    expect(referenceTargetEffect('D2 / D3', 'blocker')).toBeUndefined();
    expect(referenceTargetEffect('D2', 'partial_agonist')).toBeUndefined();
    expect(referenceTargetEffect('D2', 'inferred')).toBeUndefined();
  });
});

describe('effectsForTarget', () => {
  it('keeps only this drug’s explicit target links and preserves their confirmation status', () => {
    const effects = [
      { id: 'a', label: 'Эффект A', receptors: [{ id: 'R1', name: 'Мишень' }], confirmed: true },
      { id: 'b', label: 'Эффект B', receptors: [{ id: 'R2', name: 'Мишень' }], confirmed: false },
      { id: 'c', label: 'Эффект C', receptors: [{ id: 'R1', name: 'Мишень' }], confirmed: false },
      { id: 'd', label: 'Эффект D', receptors: [], confirmed: true },
    ];
    expect(effectsForTarget(effects, 'R1').map(({ id, confirmed }) => [id, confirmed])).toEqual([
      ['a', true],
      ['c', false],
    ]);
    expect(effectsForTarget(effects, 'R3')).toEqual([]);
  });
});

it('separates unknown targets without assuming a subtype or an action', () => {
  const groups = groupTargetEffects(
    [
      { r: 'unknown', action: 'other', confirmed: true },
      { r: 'family', action: 'other', confirmed: true },
      { r: 'R_BETA2', action: 'agonist', confirmed: true },
    ],
    { family: { name: 'Бета-адренорецепторы' } },
    [],
  );
  expect(groups.map((group) => group.rows.map((row) => row.target.r))).toEqual([
    ['family', 'R_BETA2'],
    ['unknown'],
  ]);
  expect(groups[0]?.rows[0]?.alternatives).toHaveLength(2);
  expect(groups[0]?.rows[0]?.reference).toBeUndefined();
  expect(groups[0]?.rows[1]?.reference).toMatch(/бронх/iu);
});

it('keeps a family-level effect separate from subtype and compound claims', () => {
  expect(referenceTargetEffect('Кальциевые каналы', 'blocker')).toContain('Ca²⁺');
  expect(referenceTargetEffect('Кальциевые каналы', 'agonist')).toBeUndefined();
  expect(lookupReceptorInfo('Кальциевые каналы')?.canonical).toBe('Ca channels');
  expect(lookupReceptorInfo('Фосфодиэстераза')?.canonical).toBe('PDE');
  expect(referenceTargetEffect('Фосфодиэстераза', 'inhibitor')).toContain('цГМФ');
  expect(referenceTargetEffect('Синтез простагландинов', 'inhibitor')).toContain('простагландинов');
  expect(referenceTargetEffect('Опиатные рецепторы', 'antagonist')).toContain('агонистов');
  expect(referenceTargetEffect('Ксантиноксидаза', 'inhibitor')).toContain('мочевой кислоты');
  expect(referenceTargetEffect('ДНК-гираза', 'inhibitor')).toContain('бактериальной ДНК');
  expect(lookupReceptorInfo('Топоизомераза II')).toBeNull();
  expect(referenceTargetEffect('50S-субъединица рибосом', 'inhibitor')).toContain('белков');
});
