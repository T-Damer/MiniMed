import type { CompiledKrBriefing, KrSchemeSection } from '@localmed/contracts';
import captions from '@/features/clinical/kr-map-captions.json';

const editionLabels: Readonly<Record<string, readonly { cue: string; label: string }[]>> = captions;

const phases = [
  { title: 'Оценка', stages: ['diagnostics', 'classification'], glyph: 'list-checks' },
  { title: 'Тактика', stages: ['treatment'], glyph: 'pill' },
  { title: 'Наблюдение', stages: ['timing', 'rehabilitation'], glyph: 'clock' },
] as const;

interface CareStatement {
  text: string;
  source: string;
  quote?: string;
}

function topic(text: string, names: readonly string[]) {
  if (text.length <= 100) return text;
  const term = names.find(
    (name) =>
      name.length >= 4 && text.toLocaleLowerCase('ru').includes(name.toLocaleLowerCase('ru')),
  );
  // A heading names the topic; the expanded node preserves the full recommendation and conditions.
  const clause = text.match(/^(?:При |В случае |Если )[^,:;]{5,75}(?=[,:;])/u)?.[0];
  if (clause) return clause;
  const phrase = text
    .match(
      /(?:рекоменд(?:уется|овано|ована|ован|ованы)\s+(?:проводить |выполнять |проведение |проводится )?)([^,.();:]{5,80}?)(?=[,.();:])/iu,
    )?.[1]
    ?.trim();
  if (
    phrase &&
    !/\d|пациент|больн|детям|взрослым|всем|^не |^с |^при /iu.test(phrase) &&
    !/не рекоменд/iu.test(text)
  )
    return phrase[0]?.toLocaleUpperCase('ru') + phrase.slice(1);
  if (term)
    return /противопоказ|не рекоменду|следует избегать/iu.test(text)
      ? `Ограничения · ${term}`
      : term;
  const excerpt = text.trim().split(/\s+/u).slice(0, 10).join(' ');
  return excerpt.length < text.trim().length ? `«${excerpt}…»` : excerpt;
}

export function buildKrCarePath(brief: CompiledKrBriefing) {
  const labels = editionLabels[brief.sourceSha256 ?? ''] ?? [];
  const sources = brief.schemeSections ?? [];
  return phases
    .map((phase) => {
      const topics = new Map<string, CareStatement[]>();
      const seen = new Set<string>();
      const add = (
        text: string,
        section: Pick<KrSchemeSection, 'sectionId' | 'sourceTitle'>,
        quote?: string,
        drugs: readonly string[] = [],
      ) => {
        const key = text
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .toLowerCase()
          .trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        const names = [
          ...drugs,
          ...brief.crossLinks
            .filter((link) => link.sectionId === section.sectionId)
            .map((link) => link.canonical),
        ];
        const label = labels.find((entry) => text.includes(entry.cue))?.label ?? topic(text, names);
        const statements = topics.get(label) ?? [];
        statements.push({ text, source: section.sourceTitle, ...(quote ? { quote } : {}) });
        topics.set(label, statements);
      };
      for (const stage of phase.stages) {
        for (const section of sources.filter((s) => s.stage === stage)) {
          for (const point of section.points ?? []) add(point.text, section, point.quote);
        }
      }
      if (phase.stages[0] === 'treatment') {
        for (const line of brief.treatmentLines) {
          const section = sources.find(
            (s) => s.stage === 'treatment' && s.sectionId === line.sectionId,
          );
          if (section) add(line.summary, section, undefined, line.drugs);
        }
      }
      return {
        ...phase,
        nodes: Array.from(topics, ([label, statements]) => ({ label, statements })),
      };
    })
    .filter((phase) => phase.nodes.length > 0);
}
