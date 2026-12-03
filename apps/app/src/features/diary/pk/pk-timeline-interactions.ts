/**
 * Overlap-aware drug interaction & readout-only CYP modulation evaluator for Signum timelines.
 *
 * Architectural principles (aligned with AGENTS.md & clean-room clinical safety):
 *   1. Separates pharmacodynamic overlaps (SERT, QTc, sedation, orthostasis, M1, D2) from
 *      metabolic CYP modulation readouts — CYP readouts NEVER distort plotted PK curves and
 *      NEVER fabricate an arbitrary severity level.
 *   2. Evaluates pairs that are actually overlapping in time on the timeline (including PRN
 *      intakes and long-t½ washout tails such as fluoxetine/aripiprazole/cariprazine).
 *   3. Calm, factual research wording — zero directives, zero clinical prescriptions, and zero
 *      boilerplate disclaimers. Links directly to MiniMed's interaction & instruction reader.
 */

import type { PkDrugTrack, PkTimelineModel } from '@/features/diary/pk/pk-engine';
import {
  evaluatePharmacologyPair,
  lookupPharmacologyForCandidates,
  type PharmacologyInteractionFinding,
} from '@/features/medications/pharmacology/pharmacology-interactions';

export interface TimelinePdOverlap {
  readonly id: string;
  readonly drugA: string;
  readonly drugB: string;
  readonly level: 'attention' | 'info';
  readonly title: string;
  readonly mechanism: string;
  readonly detail: string;
  readonly tags: readonly string[];
  readonly overlapStartMs?: number | undefined;
  readonly overlapEndMs?: number | undefined;
  /** Route hash opening MiniMed's full instruction-backed interaction checker for this pair. */
  readonly checkerHash: string;
}

/**
 * Readout-only metabolic (CYP) modulation note.
 * Deliberately carries NO severity badge and NEVER alters the mathematical PK curve.
 */
export interface TimelineCypModulation {
  readonly id: string;
  readonly drugA: string;
  readonly drugB: string;
  readonly title: string;
  readonly mechanism: string;
  readonly detail: string;
  readonly enzymes: readonly string[];
  readonly checkerHash: string;
}

export interface TimelineInteractionReport {
  readonly pharmacodynamic: readonly TimelinePdOverlap[];
  readonly metabolicReadouts: readonly TimelineCypModulation[];
}

function checkerHashFor(nameA: string, nameB: string): string {
  const params = new URLSearchParams();
  params.append('d', nameA);
  params.append('d', nameB);
  return `#/notes/drug-interactions?${params.toString()}`;
}

function tracksOverlapWindow(
  a: PkDrugTrack,
  b: PkDrugTrack,
): { readonly startMs: number; readonly endMs: number } | undefined {
  if (!a.activeInWindow || !b.activeInWindow) return undefined;
  if (
    a.activeStartMs === undefined ||
    a.activeEndMs === undefined ||
    b.activeStartMs === undefined ||
    b.activeEndMs === undefined
  ) {
    return undefined;
  }
  const startMs = Math.max(a.activeStartMs, b.activeStartMs);
  const endMs = Math.min(a.activeEndMs, b.activeEndMs);
  // For unmodeled marker-only drugs whose activeStart == activeEnd, allow same-window overlap.
  if (endMs < startMs) return undefined;
  return { startMs, endMs };
}

function isMetabolicFinding(finding: PharmacologyInteractionFinding): boolean {
  return (
    finding.id.startsWith('pk-inh-') ||
    finding.id.startsWith('pk-ind-') ||
    finding.id.startsWith('pk-shared-')
  );
}

function evaluateCandidatePair(
  nameA: string,
  nameB: string,
  candidatesA: readonly (string | null | undefined)[],
  candidatesB: readonly (string | null | undefined)[],
  overlap?: { readonly startMs: number; readonly endMs: number },
): {
  readonly pd: TimelinePdOverlap[];
  readonly cyp: TimelineCypModulation[];
} {
  const profileA = lookupPharmacologyForCandidates(candidatesA);
  const profileB = lookupPharmacologyForCandidates(candidatesB);
  if (!profileA || !profileB || profileA === profileB) {
    return { pd: [], cyp: [] };
  }
  const findings = evaluatePharmacologyPair(profileA, profileB, nameA, nameB);
  const hash = checkerHashFor(nameA, nameB);
  const pd: TimelinePdOverlap[] = [];
  const cyp: TimelineCypModulation[] = [];

  for (const finding of findings) {
    const pairKey = `${profileA.inns[0] ?? nameA}:${profileB.inns[0] ?? nameB}:${finding.id}`;
    if (isMetabolicFinding(finding)) {
      cyp.push({
        id: pairKey,
        drugA: nameA,
        drugB: nameB,
        title: finding.title,
        mechanism: finding.mechanism,
        detail: finding.detail,
        enzymes: finding.tags.filter((tag) => /^CYP|^UGT/iu.test(tag)),
        checkerHash: hash,
      });
    } else {
      pd.push({
        id: pairKey,
        drugA: nameA,
        drugB: nameB,
        level: finding.severity === 'high' ? 'attention' : 'info',
        title: finding.title,
        mechanism: finding.mechanism,
        detail: finding.detail,
        tags: finding.tags,
        overlapStartMs: overlap?.startMs,
        overlapEndMs: overlap?.endMs,
        checkerHash: hash,
      });
    }
  }
  return { pd, cyp };
}

/**
 * Evaluates pharmacodynamic overlaps and readout-only CYP modulation notes across all
 * concurrently active drugs on a `PkTimelineModel`.
 */
export function evaluateTimelineInteractions(timeline: PkTimelineModel): TimelineInteractionReport {
  const activeTracks = timeline.tracks.filter((track) => track.activeInWindow);
  const pd: TimelinePdOverlap[] = [];
  const cyp: TimelineCypModulation[] = [];

  for (let i = 0; i < activeTracks.length; i += 1) {
    const a = activeTracks[i];
    if (!a) continue;
    for (let j = i + 1; j < activeTracks.length; j += 1) {
      const b = activeTracks[j];
      if (!b) continue;
      const overlap = tracksOverlapWindow(a, b);
      if (!overlap) continue;
      const pair = evaluateCandidatePair(
        a.drugName,
        b.drugName,
        [a.inn, a.drugName],
        [b.inn, b.drugName],
        overlap,
      );
      pd.push(...pair.pd);
      cyp.push(...pair.cyp);
    }
  }

  return {
    pharmacodynamic: pd.toSorted((left, right) => {
      if (left.level === right.level) return left.title.localeCompare(right.title, 'ru');
      return left.level === 'attention' ? -1 : 1;
    }),
    metabolicReadouts: cyp,
  };
}

/**
 * Static pair check for a list of medication names (used in plan composer / dictated draft review).
 */
export function evaluatePlanDrugNames(names: readonly string[]): TimelineInteractionReport {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const pd: TimelinePdOverlap[] = [];
  const cyp: TimelineCypModulation[] = [];

  for (let i = 0; i < unique.length; i += 1) {
    const nameA = unique[i];
    if (!nameA) continue;
    for (let j = i + 1; j < unique.length; j += 1) {
      const nameB = unique[j];
      if (!nameB) continue;
      const pair = evaluateCandidatePair(nameA, nameB, [nameA], [nameB]);
      pd.push(...pair.pd);
      cyp.push(...pair.cyp);
    }
  }
  return {
    pharmacodynamic: pd.toSorted((left, right) => (left.level === 'attention' ? -1 : 1)),
    metabolicReadouts: cyp,
  };
}
