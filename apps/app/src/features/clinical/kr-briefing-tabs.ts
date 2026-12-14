import type {
  CompiledKrBriefing,
  KrBriefCrossLink,
  MedicalDocumentSummary,
} from '@localmed/contracts';
import type { AppGlyphName } from '@/components/AppGlyph';
import { findAssessmentBySlug } from '@/features/assessments/assessment-catalog';
import { normalizeIcd10Code } from '@/features/icd11/icd10-icd11-map';
import { displayDocumentTitle } from '@/features/library/document-display';
import {
  type SickLeaveData,
  type SickLeaveResult,
  sickLeaveForCode,
} from '@/features/sick-leave/sick-leave-data';
import { uniqueSickLeaveEntries } from '@/features/sick-leave/sick-leave-view';

// Editorial links only. The PTSD appendices Г8 and Г9 describe other instruments.
const relatedInterviews: Readonly<Record<string, readonly string[]>> = {
  'kr.rf.753_1': ['scid-d'],
};

export function krRelatedInterviews(krId: string) {
  return (relatedInterviews[krId] ?? []).flatMap((slug) => findAssessmentBySlug(slug) ?? []);
}

export type KrBriefingTabId =
  | 'icd'
  | 'sick-leave'
  | 'treatment'
  | 'diagnostics'
  | 'course'
  | 'urgent'
  | 'epidemiology'
  | 'rehabilitation'
  | 'drugs';

export interface KrBriefingTab {
  readonly id: KrBriefingTabId;
  readonly label: string;
  readonly title?: string;
  readonly count: number;
  readonly icon: AppGlyphName;
  readonly tone: 'accent' | 'ok' | 'warn' | 'danger' | 'neutral';
}

/** Normalize equivalent spellings, but keep codes without a supported mapping visible. */
export function krIcd10Codes(briefing: Pick<CompiledKrBriefing, 'icd10'>): readonly string[] {
  return [
    ...new Set(
      briefing.icd10.map((code) => normalizeIcd10Code(code) ?? code.trim()).filter(Boolean),
    ),
  ];
}

export function krIcd10Titles(
  codes: readonly string[],
  documents: readonly MedicalDocumentSummary[],
): ReadonlyMap<string, string> {
  const wanted = new Set(codes);
  const titles = new Map<string, string>();
  for (const document of documents) {
    const rawCode = document.metadata?.['mkbCode'];
    if (typeof rawCode !== 'string') continue;
    const code = normalizeIcd10Code(rawCode);
    if (code && wanted.has(code)) {
      const title = displayDocumentTitle(document);
      const prefix = /^([^\s·—–]+)[\s·—–]+/u.exec(title);
      titles.set(
        code,
        prefix && normalizeIcd10Code(prefix[1] ?? '') === code
          ? title.slice(prefix[0].length)
          : title,
      );
    }
  }
  return titles;
}

export function krSickLeaveResults(
  briefing: Pick<CompiledKrBriefing, 'icd10'>,
  letter: SickLeaveData | null,
): readonly SickLeaveResult[] {
  return letter
    ? krIcd10Codes(briefing).flatMap((code) => sickLeaveForCode(letter, code) ?? [])
    : [];
}

/** Only drug links belong in the drug modal, not links to terms, diagnoses or scales. */
export function krDrugLinks(briefing: CompiledKrBriefing): readonly KrBriefCrossLink[] {
  const links = new Map<string, KrBriefCrossLink>();
  const key = (name: string) => name.trim().toLocaleLowerCase('ru-RU');
  for (const link of briefing.crossLinks) {
    if (link.kind === 'drug') links.set(key(link.canonical), link);
  }
  for (const line of briefing.treatmentLines) {
    for (const drug of line.drugs) {
      if (!links.has(key(drug)))
        links.set(key(drug), { kind: 'drug', canonical: drug, surface: drug });
    }
  }
  return [...links.values()];
}

/** Preserve the available source sections; do not invent empty or separately classified evidence. */
export function krBriefingTabs(
  briefing: CompiledKrBriefing,
  sickLeave: readonly SickLeaveResult[] = [],
): readonly KrBriefingTab[] {
  const tabs: readonly KrBriefingTab[] = [
    {
      id: 'icd',
      label: 'Диагнозы МКБ',
      count: krIcd10Codes(briefing).length || new Set(briefing.icd11).size,
      icon: 'list-checks',
      tone: 'accent',
    },
    {
      id: 'sick-leave',
      label: 'Больничный',
      count: uniqueSickLeaveEntries(sickLeave).length,
      icon: 'calendar-check',
      tone: 'warn',
    },
    {
      id: 'treatment',
      label: 'Лечение',
      count: briefing.treatmentLines.length,
      icon: 'prescription',
      tone: 'ok',
    },
    {
      id: 'drugs',
      label: 'Препараты',
      count: krDrugLinks(briefing).length,
      icon: 'pill',
      tone: 'accent',
    },
    {
      id: 'diagnostics',
      label: 'Диагностика',
      count: briefing.diagnostics.length,
      icon: 'microscope',
      tone: 'accent',
    },
    {
      id: 'urgent',
      label: 'Неотложное',
      title: 'Неотложное и немедикаментозное',
      count: briefing.nonDrugAndUrgent.length,
      icon: 'lifebuoy',
      tone: 'danger',
    },
    {
      id: 'rehabilitation',
      label: 'Реабилитация',
      title: 'Реабилитация, контроль и профилактика',
      count: briefing.rehabilitation.length,
      icon: 'heartbeat',
      tone: 'ok',
    },
    {
      id: 'course',
      label: 'Классификация',
      count: briefing.courseVariants.length,
      icon: 'squares-four',
      tone: 'neutral',
    },
    {
      id: 'epidemiology',
      label: 'Эпидемиология',
      count: briefing.epidemiology.length,
      icon: 'users',
      tone: 'neutral',
    },
  ];
  return tabs.filter((tab) => tab.count > 0);
}
