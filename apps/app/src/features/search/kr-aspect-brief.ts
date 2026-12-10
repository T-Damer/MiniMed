import type { CompiledKrBriefing, KrSchemeSection } from '@localmed/contracts';

import type { ClinicalAspectKind } from '@/features/search/clinical-aspect-query';

export interface KrAspectBriefSnippet {
  /** Compact pill label, e.g. «Шизофрения · Лечение». */
  readonly heading: string;
  /** Short section name, e.g. «Лечение». */
  readonly aspectShortLabel: string;
  /** Official КР identifier for opening the matching briefing scheme directly. */
  readonly officialId: string;
  /** Scheme stage identifier (`treatment`, `diagnostics`, `classification`, `etiology`, `rehabilitation`). */
  readonly stage: string;
  /** Official section title from the КР scheme, e.g. «3. Лечение». */
  readonly sectionTitle: string;
  /** Deep-link anchor handled by `OfficialDocumentReader` (`kr-section:<sourceTitle>`). */
  readonly sectionAnchor: string;
  /** Up to 2 concise verbatim points from the КР brief / scheme. */
  readonly points: readonly string[];
  /** Key drugs mentioned in the КР treatment lines (at most 5). */
  readonly drugs: readonly string[];
}

const KR_OFFICIAL_ID_RE = /^kr\.rf\.([0-9]+(?:_[0-9]+)*)$/u;
const ANTIBIOTIC_HINT_RE =
  /(?:антибиот|антибактер|пенициллин|амоксицилл|цефтриаксон|цефалоспорин|макролид|азитромицин|кларитромицин|фторхинолон|левофлоксацин|доксициклин|ванкомицин|карбапенем|клиндамицин)/iu;
const SYMPTOM_SECTION_RE = /(?:жалоб|клиническ\p{L}*\s+картин|анамнез|симптом)/iu;

/** Extracts the Минздрав КР officialId (`451_3`) from a documentId or catalog pointer metadata. */
export function krOfficialIdFromDocumentId(
  documentId: string,
  metadata?: Readonly<Record<string, unknown>>,
): string | null {
  const target = metadata?.['targetDocumentId'];
  const candidate =
    typeof target === 'string' && target.trim().length > 0 ? target.trim() : documentId.trim();
  const match = KR_OFFICIAL_ID_RE.exec(candidate);
  return match?.[1] ?? null;
}

function cleanSnippet(raw: string, maxChars = 220): string {
  const compact = raw
    .replace(/\[\d+(?:[\s,–-]+\d+)*\]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (compact.length <= maxChars) return compact;
  const slice = compact.slice(0, maxChars);
  const stop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '));
  if (stop >= Math.floor(maxChars * 0.55)) {
    return slice.slice(0, stop + 1).trim();
  }
  return `${slice.replace(/\s+\S*$/u, '').trim()}…`;
}

function schemeTexts(sections: readonly KrSchemeSection[]): readonly string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const section of sections) {
    for (const point of section.points ?? []) {
      const text = cleanSnippet(point.text || point.quote);
      if (text.length >= 20 && !seen.has(text)) {
        seen.add(text);
        out.push(text);
      }
    }
    for (const paragraph of section.paragraphs) {
      if (/^комментари[ий]\s*:/iu.test(paragraph.trim())) continue;
      const text = cleanSnippet(paragraph);
      if (text.length >= 20 && !seen.has(text)) {
        seen.add(text);
        out.push(text);
      }
    }
  }
  return out;
}

function pickPoints(
  primary: readonly string[],
  fallback: readonly string[],
  limit = 2,
): readonly string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const source of [primary, fallback]) {
    for (const raw of source) {
      const cleaned = cleanSnippet(raw);
      if (cleaned.length < 16 || seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Projects a compiled КР briefing onto the specific clinical aspect asked by the doctor
 * (e.g. «Лечение шизофрении» → block «Шизофрения · Лечение» with key КР points, drugs, and a
 * direct jump anchor into section «3. Лечение»).
 */
export function extractKrAspectBrief(
  briefing: CompiledKrBriefing,
  aspect: ClinicalAspectKind,
): KrAspectBriefSnippet | null {
  if (aspect === 'calculator') return null;

  const schemes = briefing.schemeSections ?? [];
  const baseTitle = briefing.title.trim();

  if (aspect === 'treatment' || aspect === 'antibiotics') {
    const treatmentSchemes = schemes.filter((section) => section.stage === 'treatment');
    const sectionTitle = treatmentSchemes[0]?.sourceTitle ?? '3. Лечение';
    const schemeCandidates = schemeTexts(treatmentSchemes);
    const orderedLines = briefing.treatmentLines.toSorted((left, right) => {
      const rank = (line: string): number =>
        line === '1st' ? 0 : line === 'rescue' ? 1 : line === '2nd' ? 2 : 3;
      return rank(left.line) - rank(right.line);
    });
    const lineSummaries = orderedLines
      .map((line) => line.summary)
      .filter((text) => text && !/^комментари[ий]\s*:/iu.test(text.trim()));
    const commentFallback = orderedLines.map((line) => line.summary).filter(Boolean);

    const allPoints = [...schemeCandidates, ...lineSummaries, ...briefing.nonDrugAndUrgent];
    const antibioticPoints =
      aspect === 'antibiotics' ? allPoints.filter((text) => ANTIBIOTIC_HINT_RE.test(text)) : [];

    const points = pickPoints(antibioticPoints.length > 0 ? antibioticPoints : schemeCandidates, [
      ...lineSummaries,
      ...briefing.nonDrugAndUrgent,
      ...commentFallback,
    ]);
    const drugs = [
      ...new Set(
        orderedLines.flatMap((line) => line.drugs).filter((drug) => drug.trim().length > 0),
      ),
    ].slice(0, 5);

    if (points.length === 0 && drugs.length === 0) return null;
    const aspectShortLabel = aspect === 'antibiotics' ? 'Антибактериальная терапия' : 'Лечение';
    return {
      heading: `${baseTitle} · ${aspectShortLabel}`,
      aspectShortLabel,
      officialId: briefing.officialId,
      stage: 'treatment',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs,
    };
  }

  if (aspect === 'symptoms') {
    const diagSchemes = schemes.filter((section) => section.stage === 'diagnostics');
    const symptomSchemes = diagSchemes.filter((section) =>
      SYMPTOM_SECTION_RE.test(section.sourceTitle),
    );
    const chosen = symptomSchemes.length > 0 ? symptomSchemes : diagSchemes;
    const sectionTitle = chosen[0]?.sourceTitle ?? '2.1 Жалобы и анамнез';
    const points = pickPoints(schemeTexts(chosen), briefing.diagnostics);
    if (points.length === 0) return null;
    return {
      heading: `${baseTitle} · Симптомы`,
      aspectShortLabel: 'Симптомы',
      officialId: briefing.officialId,
      stage: 'diagnostics',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs: [],
    };
  }

  if (aspect === 'criteria') {
    const diagSchemes = schemes.filter((section) => section.stage === 'diagnostics');
    const sectionTitle = diagSchemes[0]?.sourceTitle ?? '2. Диагностика';
    const points = pickPoints(briefing.diagnostics, schemeTexts(diagSchemes));
    if (points.length === 0) return null;
    return {
      heading: `${baseTitle} · Диагностика`,
      aspectShortLabel: 'Диагностика',
      officialId: briefing.officialId,
      stage: 'diagnostics',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs: [],
    };
  }

  if (aspect === 'classification') {
    const classSchemes = schemes.filter((section) => section.stage === 'classification');
    const sectionTitle = classSchemes[0]?.sourceTitle ?? '1.5 Классификация';
    const points = pickPoints(briefing.courseVariants, schemeTexts(classSchemes));
    if (points.length === 0) return null;
    return {
      heading: `${baseTitle} · Классификация`,
      aspectShortLabel: 'Классификация',
      officialId: briefing.officialId,
      stage: 'classification',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs: [],
    };
  }

  if (aspect === 'pathogenesis') {
    const etioSchemes = schemes.filter(
      (section) => section.stage === 'etiology' || section.stage === 'definition',
    );
    const sectionTitle = etioSchemes[0]?.sourceTitle ?? '1.2 Этиология и патогенез';
    const points = pickPoints(
      [...(briefing.etiology ?? []), ...schemeTexts(etioSchemes)],
      briefing.definition ? [briefing.definition] : [],
    );
    if (points.length === 0) return null;
    return {
      heading: `${baseTitle} · Патогенез`,
      aspectShortLabel: 'Патогенез',
      officialId: briefing.officialId,
      stage: 'etiology',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs: [],
    };
  }

  if (aspect === 'prevention') {
    const rehabSchemes = schemes.filter((section) => section.stage === 'rehabilitation');
    const sectionTitle = rehabSchemes[0]?.sourceTitle ?? '5. Профилактика';
    const points = pickPoints(briefing.rehabilitation, schemeTexts(rehabSchemes));
    if (points.length === 0) return null;
    return {
      heading: `${baseTitle} · Профилактика`,
      aspectShortLabel: 'Профилактика',
      officialId: briefing.officialId,
      stage: 'rehabilitation',
      sectionTitle,
      sectionAnchor: `kr-section:${sectionTitle}`,
      points,
      drugs: [],
    };
  }

  return null;
}
