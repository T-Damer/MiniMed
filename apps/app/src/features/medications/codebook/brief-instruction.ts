import type { MedicalDocument } from '@localmed/contracts';

const topics: Readonly<Record<string, RegExp>> = {
  caution:
    /осторожност|особые указания|особые предупреждения|меры предосторожности|влияние на способность|беременн|грудн.+вскармлив/iu,
  adverse: /побочн|нежелательн.+реакц/iu,
  redFlags: /особые указания|особые предупреждения|побочн|нежелательн.+реакц/iu,
  monitoring: /особые указания|особые предупреждения|взаимодействи/iu,
  combinations: /взаимодействи/iu,
  receptors: /фармакодинамик|механизм действия|фармакологическ.+(?:действие|свойства)/iu,
  effects: /фармакодинамик|механизм действия|фармакологическ.+(?:действие|свойства)/iu,
  pk: /фармакокинетик/iu,
  indications: /показани/iu,
  schemas: /способ применения|дозировани/iu,
};

/** Navigate only within the selected instruction. The aggregate INN list has no per-term provenance. */
export function briefInstructionSections(
  document: MedicalDocument | undefined,
  topic: string | null,
) {
  if (!document || document.sourceType !== 'official_drug_instruction' || !topic) return [];
  const pattern = topics[topic];
  const available = document.sections.filter((section) => section.anchor && section.title.trim());
  const matches = pattern ? available.filter((section) => pattern.test(section.title)) : [];
  return matches.length ? matches : available.slice(0, 1);
}
