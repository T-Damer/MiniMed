import type { CompiledKrBriefing, KrSchemeSection } from '@localmed/contracts';

// In Russian clinical guidelines a hash before a drug marks use outside the approved
// instructions. Only expand it for display, preserving the source and its anchors.
export function carePathDisplayText(text: string): string {
  return text.replace(/(^|[\s(,;])#\s*(?=\p{L})/gu, '$1(вне инструкции) ');
}

const phases = [
  { title: 'Оценка', stages: ['diagnostics', 'classification'], glyph: 'list-checks' },
  { title: 'Тактика', stages: ['treatment'], glyph: 'pill' },
  { title: 'Наблюдение', stages: ['timing', 'rehabilitation'], glyph: 'clock' },
] as const;

interface CareStatement {
  text: string;
  source: string;
  quote?: string | undefined;
}

interface PathNode {
  label: string;
  condition?: string | undefined;
  statements: CareStatement[];
}

function groupByCondition(nodes: PathNode[]) {
  const branches = new Map<string, PathNode[]>();
  const general = [];
  for (const node of nodes) {
    if (node.condition) {
      const branch = branches.get(node.condition) ?? [];
      branch.push(node);
      branches.set(node.condition, branch);
    } else {
      general.push({ condition: undefined, nodes: [node] });
    }
  }
  return [...Array.from(branches, ([condition, nodes]) => ({ condition, nodes })), ...general];
}

export function buildKrCarePath(
  brief: Pick<CompiledKrBriefing, 'schemeSections' | 'treatmentLines'>,
) {
  const sources = brief.schemeSections ?? [];
  const hasPreparedCaptions =
    sources.some((s) => s.points?.some((p) => p.mapCaption)) ||
    brief.treatmentLines.some((entry) => entry.mapCaption);
  return phases
    .map((phase) => {
      const topics = new Map<string, PathNode>();
      const add = (
        text: string,
        section: Pick<KrSchemeSection, 'sectionId' | 'sourceTitle'>,
        label?: string,
        condition?: string,
        quote?: string,
      ) => {
        if (!label) return;
        const key = JSON.stringify([condition ?? '', label]);
        const node = topics.get(key) ?? { label, condition, statements: [] };
        if (
          !node.statements.some(
            (entry) =>
              (entry.quote ?? entry.text) === (quote ?? text) &&
              entry.source === section.sourceTitle,
          )
        ) {
          node.statements.push({ text, source: section.sourceTitle, quote });
        }
        topics.set(key, node);
      };
      for (const stage of phase.stages) {
        for (const section of sources.filter((s) => s.stage === stage)) {
          for (const point of section.points ?? []) {
            if (
              stage === 'classification' &&
              /^Классификация (?:подробно приведена в исходном разделе КР|приведена в таблице исходного раздела)\.$/u.test(
                point.text,
              )
            )
              continue;
            add(
              point.text,
              section,
              point.mapCaption ?? (hasPreparedCaptions ? undefined : point.text),
              [point.mapCondition, point.mapAdditionalCondition].filter(Boolean).join(' · ') ||
                undefined,
              point.quote,
            );
          }
        }
      }
      if (phase.stages[0] === 'treatment') {
        for (const line of brief.treatmentLines) {
          const section = sources.find(
            (s) => s.stage === 'treatment' && s.sectionId === line.sectionId,
          );
          if (section && (line.mapQuote || !hasPreparedCaptions))
            add(
              line.summary,
              section,
              line.mapCaption ?? (hasPreparedCaptions ? undefined : line.summary),
              [line.mapCondition, line.mapAdditionalCondition].filter(Boolean).join(' · ') ||
                undefined,
              line.mapQuote,
            );
        }
      }
      return {
        ...phase,
        groups: groupByCondition(Array.from(topics.values())),
      };
    })
    .filter((phase) => phase.groups.length > 0);
}
