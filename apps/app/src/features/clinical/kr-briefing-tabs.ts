import type { CompiledKrBriefing } from '@localmed/contracts';

export type KrBriefingTabId =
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
  readonly count: number;
}

/**
 * Build the compact button list for a КР briefing panel in clinical priority order
 * (treatment -> diagnostics -> course -> urgent/non-drug -> epidemiology -> rehab -> drugs).
 * Empty sections are omitted so the reader stays uncluttered and the full text sits right below.
 */
export function krBriefingTabs(briefing: CompiledKrBriefing): readonly KrBriefingTab[] {
  const tabs: KrBriefingTab[] = [];
  if (briefing.treatmentLines.length > 0) {
    tabs.push({ id: 'treatment', label: 'Лечение', count: briefing.treatmentLines.length });
  }
  if (briefing.diagnostics.length > 0) {
    tabs.push({ id: 'diagnostics', label: 'Диагностика', count: briefing.diagnostics.length });
  }
  if (briefing.courseVariants.length > 0) {
    tabs.push({ id: 'course', label: 'Классификация', count: briefing.courseVariants.length });
  }
  if (briefing.nonDrugAndUrgent.length > 0) {
    tabs.push({ id: 'urgent', label: 'Неотложное', count: briefing.nonDrugAndUrgent.length });
  }
  if (briefing.epidemiology.length > 0) {
    tabs.push({ id: 'epidemiology', label: 'Эпидемиология', count: briefing.epidemiology.length });
  }
  if (briefing.rehabilitation.length > 0) {
    tabs.push({
      id: 'rehabilitation',
      label: 'Реабилитация',
      count: briefing.rehabilitation.length,
    });
  }
  if (briefing.crossLinks.length > 0) {
    tabs.push({
      id: 'drugs',
      label: 'Препараты',
      count: Math.min(briefing.crossLinks.length, 12),
    });
  }
  return tabs;
}
