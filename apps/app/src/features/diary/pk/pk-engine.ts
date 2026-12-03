/**
 * Clean-room pharmacokinetic timeline engine for Signum clinician/research views.
 *
 * Implements textbook compartmental equations (Rowland & Tozer; Gibaldi & Perrier):
 *   - One-compartment extravascular Bateman curve with L'Hôpital limit at ka ≈ ke
 *   - Newton-Raphson inversion of Tmax = ln(ka / ke) / (ka - ke) for ka
 *   - Three-stage linear flip-flop depot cascade for long-acting injectables (LAI)
 *   - Linear multi-dose superposition across a causal lookback window
 *   - Uncertainty envelope derived from published [t½_min, t½_max] ranges
 *   - Honest marker-only fallback whenever no verified PK parameters exist
 *
 * Pure module: zero DOM, zero Solid, zero storage, zero network.
 * Produces RELATIVE exposure profiles (normalized to 0..1 per drug) rather than absolute
 * serum concentrations, reflecting inter-individual PK variability honestly.
 */

import { parseDose } from '@/features/diary/dashboard/diary-intake';
import { doseValue } from '@/features/diary/diary-care';
import type {
  DiaryEntry,
  DiaryInvitation,
  DiaryMeal,
  DiaryPlanItem,
} from '@/features/diary/diary-model';
import type {
  DrugPkModel,
  DrugRouteOfAdministration,
} from '@/features/medications/pharmacology/drug-pharmacology-schema';
import { lookupDrugPharmacology } from '@/features/medications/pharmacology/psychotropic-pharmacology';

export const MS_PER_HOUR = 3_600_000;
export const MS_PER_MINUTE = 60_000;
const LN2 = Math.LN2;
const RATE_EPSILON = 1e-8;
/** Relative level threshold below which a dose is no longer treated as active on the timeline. */
export const ACTIVE_LEVEL_FLOOR = 0.03;
/** Upper cap on lookback history for superposition (30 days covers most chronic regimens + depots). */
const MAX_LOOKBACK_HOURS = 30 * 24;

export type PkPhaseKind = 'none' | 'onset' | 'rising' | 'peak' | 'declining' | 'tail';

export const PK_PHASE_LABEL: Readonly<Record<PkPhaseKind, string>> = {
  none: 'Неактивен',
  onset: 'Начало всасывания',
  rising: 'Подъём',
  peak: 'Окно пика (Tmax)',
  declining: 'Спад',
  tail: 'Хвост выведения',
};

export interface PkRateSet {
  readonly halfLifeHours: number;
  readonly tmaxHours: number;
  readonly ke: number;
  readonly ka: number;
  readonly isDepot: boolean;
  /** Relative amplitude multiplier (e.g. food-effect bioavailability factor). */
  readonly amplitudeFactor: number;
}

export interface ResolvedDosePk {
  readonly modeled: true;
  readonly inn: string;
  readonly roa: DrugRouteOfAdministration;
  readonly formLabel?: string | undefined;
  readonly isDepot: boolean;
  /** Primary median rate constants (uses active moiety when available). */
  readonly median: PkRateSet;
  /** Faster clearance / shorter t½ bound (lower curve tail). */
  readonly fast: PkRateSet;
  /** Slower clearance / longer t½ bound (upper curve tail). */
  readonly slow: PkRateSet;
  readonly activeFractionLabel?: string | undefined;
  readonly foodNote?: string | undefined;
  readonly kineticNote?: string | undefined;
  readonly sourceRef: string;
}

export interface UnmodeledDosePk {
  readonly modeled: false;
}

export type DosePkResolution = ResolvedDosePk | UnmodeledDosePk;

export interface TimelineDoseEvent {
  readonly id: string;
  readonly itemId: string;
  readonly drugName: string;
  readonly atMs: number;
  readonly plannedSlot?: string | undefined;
  readonly doseText?: string | undefined;
  readonly doseAmount: number;
  readonly doseUnit: string;
  readonly meal?: DiaryMeal | undefined;
  readonly state: 'taken' | 'skipped';
  readonly asNeeded: boolean;
  readonly note?: string | undefined;
  readonly pk: DosePkResolution;
  /** Expected peak timestamp (ms) for this individual intake, when modeled. */
  readonly estimatedPeakAtMs?: number | undefined;
}

export interface PkCurveSample {
  readonly atMs: number;
  /** Normalized median level (0..1 relative to the track's peak over the window). */
  readonly median: number;
  /** Lower uncertainty bound (0..1, normalized on the same scale). */
  readonly low: number;
  /** Upper uncertainty bound (0..1, normalized on the same scale, clamped to 1.25). */
  readonly high: number;
  /** Unnormalized relative unit concentration (dose-weighted) for phase comparisons. */
  readonly rawMedian: number;
}

export interface PkDrugTrack {
  readonly itemId: string;
  readonly drugName: string;
  readonly inn?: string | undefined;
  readonly atc?: readonly string[] | undefined;
  readonly colorToken: string;
  readonly modeled: boolean;
  readonly isDepot: boolean;
  readonly formLabel?: string | undefined;
  readonly halfLifeRangeHours?: readonly [number, number] | undefined;
  readonly tmaxRangeHours?: readonly [number, number] | undefined;
  readonly activeFractionLabel?: string | undefined;
  readonly foodNote?: string | undefined;
  readonly kineticNote?: string | undefined;
  readonly sourceRef?: string | undefined;
  /** Samples across `[windowStartMs, windowEndMs]` at fixed `stepMinutes`. Empty if unmodeled. */
  readonly samples: readonly PkCurveSample[];
  /** Dose events inside `[windowStartMs, windowEndMs]`. */
  readonly events: readonly TimelineDoseEvent[];
  /** Peak raw median value used to normalize `samples` into [0, 1]. */
  readonly peakRawValue: number;
  /** Active relative level (0..1) at `referenceNowMs`, or undefined if unmodeled. */
  readonly levelAtNow?: number | undefined;
  readonly phaseAtNow: PkPhaseKind;
  /** Estimated remaining body fraction (0..1) of the most recent dose at `referenceNowMs`. */
  readonly remainingFractionAtNow?: number | undefined;
  /** True when the drug has any non-trivial level (> ACTIVE_LEVEL_FLOOR) inside the window. */
  readonly activeInWindow: boolean;
  /** Earliest and latest timestamps inside the window where this drug is active (for overlap checks). */
  readonly activeStartMs?: number | undefined;
  readonly activeEndMs?: number | undefined;
}

export interface PkTimelineModel {
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly stepMinutes: number;
  readonly tracks: readonly PkDrugTrack[];
  readonly allEvents: readonly TimelineDoseEvent[];
}

/** Semantic CSS custom property palette for distinct drug tracks (readable in light & dark). */
export const PK_TRACK_COLOR_TOKENS = [
  '--pk-track-1',
  '--pk-track-2',
  '--pk-track-3',
  '--pk-track-4',
  '--pk-track-5',
  '--pk-track-6',
] as const;

/** Elimination rate constant ke (1/hour) from half-life (hours). */
export function keFromHalfLifeHours(halfLifeHours: number): number {
  if (!Number.isFinite(halfLifeHours) || halfLifeHours <= 0) return 0;
  return LN2 / halfLifeHours;
}

/** Default absorption rate when Tmax is unavailable: 4 × ke. */
export function defaultKa(ke: number): number {
  return ke > 0 ? 4 * ke : 0;
}

/**
 * Solves Tmax = ln(ka / ke) / (ka - ke) for absorption rate ka (1/h) via Newton-Raphson.
 * Handles flip-flop or degenerate inputs gracefully by clamping ka > ke and falling back to 4·ke.
 */
export function estimateKaFromTmax(tmaxHours: number, ke: number): number {
  if (!Number.isFinite(tmaxHours) || tmaxHours <= 0 || !Number.isFinite(ke) || ke <= 0) {
    return defaultKa(ke);
  }
  // If Tmax >= 1/ke, ka approaches ke (limit Tmax → 1/ke as ka → ke).
  if (tmaxHours >= 0.98 / ke) {
    return ke * 1.02;
  }
  // Good initial guess: faster absorption for shorter Tmax.
  let ka = Math.max(ke * 2.0, 2.0 / tmaxHours);
  for (let iter = 0; iter < 40; iter += 1) {
    const diff = ka - ke;
    if (diff <= RATE_EPSILON) return ke * 1.02;
    const ratio = ka / ke;
    const lnRatio = Math.log(ratio);
    const f = lnRatio / diff - tmaxHours;
    if (Math.abs(f) < 1e-7) return ka;
    const df = (diff / ka - lnRatio) / (diff * diff);
    if (!Number.isFinite(df) || Math.abs(df) < 1e-14) break;
    const next = ka - f / df;
    if (!Number.isFinite(next) || next <= ke * 1.005) {
      ka = ke * 1.005 + (ka - ke) * 0.5;
    } else {
      if (Math.abs(next - ka) < 1e-7) return next;
      ka = next;
    }
  }
  return Number.isFinite(ka) && ka > ke ? ka : defaultKa(ke);
}

/** Time to peak concentration (hours) of a 1-compartment Bateman curve. */
export function batemanTmax(ke: number, ka: number): number {
  if (ke <= 0 || ka <= 0) return 0;
  if (Math.abs(ka - ke) < RATE_EPSILON) return 1 / ke;
  return Math.log(ka / ke) / (ka - ke);
}

/**
 * Unnormalized 1-compartment extravascular Bateman function at elapsed time `tHours >= 0`.
 * Uses L'Hôpital limit `ke * t * exp(-ke * t)` when `|ka - ke| < 1e-8`.
 */
export function batemanValue(tHours: number, ke: number, ka: number): number {
  if (tHours < 0 || ke <= 0 || ka <= 0) return 0;
  if (Math.abs(ka - ke) < RATE_EPSILON) {
    return Math.max(0, ke * tHours * Math.exp(-ke * tHours));
  }
  const value = (ka / (ka - ke)) * (Math.exp(-ke * tHours) - Math.exp(-ka * tHours));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Peak unnormalized value of the Bateman curve. */
export function batemanPeak(ke: number, ka: number): number {
  return batemanValue(batemanTmax(ke, ka), ke, ka);
}

/** Normalized Bateman curve in [0, 1] where C(Tmax) = 1. */
export function batemanNormalized(tHours: number, ke: number, ka: number): number {
  const peak = batemanPeak(ke, ka);
  if (peak <= 0) return 0;
  return Math.min(1, batemanValue(tHours, ke, ka) / peak);
}

/**
 * Three-compartment linear depot cascade (injection depot → ester hydrolysis → systemic clearance).
 * Returns a non-negative relative concentration for `tHours >= 0`.
 */
export function depotCascadeValue(tHours: number, k1: number, k2: number, k3: number): number {
  if (tHours < 0 || k1 <= 0 || k2 <= 0 || k3 <= 0) return 0;
  // Separate nearly equal rates slightly to avoid division by zero.
  const r1 = k1;
  const r2 = Math.abs(k2 - r1) < RATE_EPSILON ? r1 * 1.01 : k2;
  let r3 = k3;
  if (Math.abs(r3 - r1) < RATE_EPSILON) r3 = r1 * 1.02;
  if (Math.abs(r3 - r2) < RATE_EPSILON) r3 = r2 * 1.01;
  const term1 = Math.exp(-r1 * tHours) / ((r1 - r2) * (r1 - r3));
  const term2 = Math.exp(-r2 * tHours) / ((r1 - r2) * (r2 - r3));
  const term3 = Math.exp(-r3 * tHours) / ((r1 - r3) * (r2 - r3));
  const value = r1 * r2 * (term1 - term2 + term3);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Total fraction of an administered dose remaining in the body (absorption site + central
 * compartment) at `tHours >= 0`. Monotonically decreases from 1 at t = 0 toward 0.
 */
export function fractionRemainingInBody(tHours: number, ke: number, ka: number): number {
  if (tHours <= 0) return 1;
  if (ke <= 0 || ka <= 0) return 0;
  if (Math.abs(ka - ke) < RATE_EPSILON) {
    return Math.min(1, Math.max(0, (1 + ke * tHours) * Math.exp(-ke * tHours)));
  }
  const value = (ka * Math.exp(-ke * tHours) - ke * Math.exp(-ka * tHours)) / (ka - ke);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function singleDoseContribution(tHours: number, rate: PkRateSet): number {
  if (tHours < 0) return 0;
  if (rate.isDepot) {
    // Flip-flop: k1 is slow depot release; k2/k3 represent faster hydrolysis & clearance.
    const k1 = rate.ke;
    const k2 = Math.max(rate.ka, k1 * 4);
    const k3 = k2 * 3;
    return depotCascadeValue(tHours, k1, k2, k3) * rate.amplitudeFactor;
  }
  return batemanValue(tHours, rate.ke, rate.ka) * rate.amplitudeFactor;
}

function buildRateSet(
  halfLifeHours: number,
  tmaxHours: number,
  isDepot: boolean,
  amplitudeFactor: number,
): PkRateSet {
  const safeHl = Math.max(0.25, halfLifeHours);
  const ke = keFromHalfLifeHours(safeHl);
  const safeTmax = Math.max(0.1, tmaxHours);
  const ka = isDepot ? ke * 5 : estimateKaFromTmax(safeTmax, ke);
  return {
    halfLifeHours: safeHl,
    tmaxHours: safeTmax,
    ke,
    ka,
    isDepot,
    amplitudeFactor,
  };
}

function matchFormOverride(model: DrugPkModel, searchText: string) {
  if (!model.formOverrides?.length) return undefined;
  const normalized = searchText.toLocaleLowerCase('ru-RU');
  return model.formOverrides.find((override) => {
    try {
      return new RegExp(override.pattern, 'iu').test(normalized);
    } catch {
      return false;
    }
  });
}

function midpoint(range: readonly [number, number]): number {
  return (range[0] + range[1]) / 2;
}

/**
 * Resolves PK parameters for a prescribed item + optional meal context.
 * Returns `{ modeled: false }` honestly when no curated PK model matches.
 */
export function resolveItemPk(
  item: Pick<DiaryPlanItem, 'name' | 'form' | 'signa' | 'drug'>,
  meal?: DiaryMeal,
): DosePkResolution {
  const profile = lookupDrugPharmacology(item.name) ?? lookupDrugPharmacology(item.drug);
  const model = profile?.pk.pkModel;
  if (!profile || !model) return { modeled: false };

  const formContext = [item.name, item.form ?? '', item.signa ?? ''].join(' ');
  const override = matchFormOverride(model, formContext);
  const isDepot = override?.isDepot === true;
  const roa: DrugRouteOfAdministration = override?.roa ?? model.roa ?? 'oral';

  // Prefer active moiety half-life for oral/IM profiles so active metabolites (e.g. norfluoxetine,
  // 9-OH-risperidone, DDCAR) reflect clinical exposure duration.
  const hlRange: readonly [number, number] = isDepot
    ? (override?.depotReleaseHalfLifeHours ?? model.halfLifeHours)
    : (override?.halfLifeHours ?? model.activeFractionHalfLifeHours ?? model.halfLifeHours);

  const baseTmaxRange: readonly [number, number] = isDepot
    ? [Math.max(24, hlRange[0] * 0.15), Math.max(48, hlRange[1] * 0.25)]
    : (override?.tmaxHours ?? model.tmaxHours);

  const fed = meal === 'with' || meal === 'after';
  const tmaxShift =
    roa === 'oral' && !isDepot && fed ? (model.foodEffect?.withFoodTmaxShiftHours ?? 0) : 0;
  const amplitudeFactor =
    roa === 'oral' && !isDepot && fed ? (model.foodEffect?.withFoodBioavailabilityFactor ?? 1) : 1;

  const tmaxMin = Math.max(0.15, baseTmaxRange[0] + tmaxShift);
  const tmaxMax = Math.max(tmaxMin, baseTmaxRange[1] + tmaxShift);
  const tmaxMid = (tmaxMin + tmaxMax) / 2;
  const hlMid = midpoint(hlRange);

  return {
    modeled: true,
    inn: profile.inns[0] ?? item.name,
    roa,
    formLabel: override?.label,
    isDepot,
    median: buildRateSet(hlMid, tmaxMid, isDepot, amplitudeFactor),
    fast: buildRateSet(hlRange[0], tmaxMin, isDepot, amplitudeFactor),
    slow: buildRateSet(hlRange[1], tmaxMax, isDepot, amplitudeFactor),
    activeFractionLabel: isDepot ? undefined : model.activeFractionLabel,
    foodNote: roa === 'oral' && model.foodEffect ? model.foodEffect.note : undefined,
    kineticNote: model.kineticNote,
    sourceRef: model.sourceRef,
  };
}

/** Classifies the PK phase at `atMs` relative to the most recent taken dose of a track. */
export function classifyPkPhase(
  levelNormalized: number,
  latestDoseAtMs: number | undefined,
  tmaxHours: number,
  atMs: number,
): PkPhaseKind {
  if (latestDoseAtMs === undefined || atMs < latestDoseAtMs) {
    return levelNormalized >= ACTIVE_LEVEL_FLOOR ? 'tail' : 'none';
  }
  if (levelNormalized < ACTIVE_LEVEL_FLOOR) return 'none';
  const elapsedHours = (atMs - latestDoseAtMs) / MS_PER_HOUR;
  if (elapsedHours <= tmaxHours * 0.25) return 'onset';
  if (elapsedHours < tmaxHours * 0.75) return 'rising';
  if (elapsedHours <= tmaxHours * 1.45) return 'peak';
  if (levelNormalized >= 0.25) return 'declining';
  return 'tail';
}

function collectDoseEvents(
  invitation: DiaryInvitation,
  entries: readonly DiaryEntry[],
  lookbackStartMs: number,
  windowEndMs: number,
): TimelineDoseEvent[] {
  const itemsById = new Map<string, DiaryPlanItem>();
  for (const item of invitation.plan ?? []) {
    itemsById.set(item.id, item);
  }
  const events: TimelineDoseEvent[] = [];
  for (const entry of entries) {
    const mark = doseValue(entry);
    if (!mark?.item) continue;
    const item = itemsById.get(mark.item);
    if (!item) continue;
    const atMs = Date.parse(entry.at);
    if (!Number.isFinite(atMs) || atMs < lookbackStartMs || atMs > windowEndMs) continue;

    const slot = mark.slot
      ? item.times?.find((candidate) => candidate.time === mark.slot)
      : undefined;
    const doseText = mark.dose ?? slot?.dose ?? item.dose;
    const parsed = parseDose(doseText);
    const meal = slot?.meal;
    const pk = resolveItemPk(item, meal);
    const estimatedPeakAtMs = pk.modeled
      ? Math.round(atMs + pk.median.tmaxHours * MS_PER_HOUR)
      : undefined;

    events.push({
      id: entry.id,
      itemId: item.id,
      drugName: item.name,
      atMs,
      plannedSlot: mark.slot,
      doseText,
      doseAmount: parsed.amount,
      doseUnit: parsed.unit,
      meal,
      state: mark.done === false ? 'skipped' : 'taken',
      asNeeded: item.asNeeded === true,
      note: entry.note?.trim() || undefined,
      pk,
      estimatedPeakAtMs,
    });
  }
  return events.toSorted((left, right) => left.atMs - right.atMs);
}

export interface BuildPkTimelineOptions {
  readonly invitation: DiaryInvitation;
  readonly entries: readonly DiaryEntry[];
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  /** Sampling resolution in minutes (default 15 to match intraday vitals buckets). */
  readonly stepMinutes?: number;
  /** Reference timestamp for `levelAtNow` / `phaseAtNow` (defaults to `windowEndMs`). */
  readonly referenceNowMs?: number;
}

/**
 * Builds the complete precomputed PK timeline model for `[windowStartMs, windowEndMs]`.
 * Looks back up to 30 days before `windowStartMs` so steady-state carryover from earlier
 * doses is included accurately.
 */
export function buildPkTimeline(options: BuildPkTimelineOptions): PkTimelineModel {
  const {
    invitation,
    entries,
    windowStartMs,
    windowEndMs,
    stepMinutes = 15,
    referenceNowMs = windowEndMs,
  } = options;
  const safeStep = Math.max(5, Math.min(60, Math.round(stepMinutes)));
  const stepMs = safeStep * MS_PER_MINUTE;
  const lookbackStartMs = windowStartMs - MAX_LOOKBACK_HOURS * MS_PER_HOUR;

  const historyEvents = collectDoseEvents(invitation, entries, lookbackStartMs, windowEndMs);
  const windowEvents = historyEvents.filter(
    (event) => event.atMs >= windowStartMs && event.atMs <= windowEndMs,
  );

  // Build tracks in plan order, plus any ended item that still has doses in the lookback window.
  const itemOrder: DiaryPlanItem[] = [];
  const seenItemIds = new Set<string>();
  for (const item of invitation.plan ?? []) {
    const hasHistory = historyEvents.some((event) => event.itemId === item.id);
    if (!item.ended || hasHistory) {
      itemOrder.push(item);
      seenItemIds.add(item.id);
    }
  }
  const sampleTimestamps: number[] = [];
  for (let ts = windowStartMs; ts <= windowEndMs; ts += stepMs) {
    sampleTimestamps.push(ts);
  }
  if (sampleTimestamps[sampleTimestamps.length - 1] !== windowEndMs) {
    sampleTimestamps.push(windowEndMs);
  }

  const tracks: PkDrugTrack[] = [];
  let colorIndex = 0;

  for (const item of itemOrder) {
    const itemHistory = historyEvents.filter((event) => event.itemId === item.id);
    const takenHistory = itemHistory.filter((event) => event.state === 'taken');
    const itemWindowEvents = windowEvents.filter((event) => event.itemId === item.id);

    // Skip drugs that have neither active plan schedule nor any logged doses in lookback.
    if (itemHistory.length === 0 && item.ended) continue;

    const baseResolution = resolveItemPk(item, item.times?.[0]?.meal);
    const colorToken =
      PK_TRACK_COLOR_TOKENS[colorIndex % PK_TRACK_COLOR_TOKENS.length] ?? '--pk-track-1';
    colorIndex += 1;

    if (!baseResolution.modeled) {
      tracks.push({
        itemId: item.id,
        drugName: item.name,
        atc: item.atc,
        colorToken,
        modeled: false,
        isDepot: false,
        samples: [],
        events: itemWindowEvents,
        peakRawValue: 0,
        phaseAtNow: 'none',
        activeInWindow: itemWindowEvents.some((event) => event.state === 'taken'),
        activeStartMs: itemWindowEvents[0]?.atMs,
        activeEndMs: itemWindowEvents[itemWindowEvents.length - 1]?.atMs,
      });
      continue;
    }

    // Group unit consistency: normalize dose weight by median dose amount for this drug.
    const refDoseAmount =
      takenHistory.length > 0
        ? Math.max(0.001, takenHistory[takenHistory.length - 1]?.doseAmount ?? 1)
        : Math.max(0.001, parseDose(item.dose).amount);

    const rawMedians: number[] = [];
    const rawLows: number[] = [];
    const rawHighs: number[] = [];
    let peakRaw = 0;

    for (const ts of sampleTimestamps) {
      let sumMed = 0;
      let sumFast = 0;
      let sumSlow = 0;
      for (const dose of takenHistory) {
        if (dose.atMs > ts || !dose.pk.modeled) continue;
        const elapsedHours = (ts - dose.atMs) / MS_PER_HOUR;
        // Skip negligible tails (> 10 × slowest t½) to keep evaluation fast.
        if (elapsedHours > dose.pk.slow.halfLifeHours * 10) continue;
        const weight = dose.doseAmount / refDoseAmount;
        sumMed += weight * singleDoseContribution(elapsedHours, dose.pk.median);
        sumFast += weight * singleDoseContribution(elapsedHours, dose.pk.fast);
        sumSlow += weight * singleDoseContribution(elapsedHours, dose.pk.slow);
      }
      const low = Math.min(sumFast, sumSlow, sumMed);
      const high = Math.max(sumFast, sumSlow, sumMed);
      rawMedians.push(sumMed);
      rawLows.push(low);
      rawHighs.push(high);
      if (sumMed > peakRaw) peakRaw = sumMed;
    }

    // Use at least a single reference dose's Bateman peak as normalization floor so tiny
    // residual tails don't get artificially stretched to 100%.
    const singleRefPeak = baseResolution.isDepot
      ? depotCascadeValue(
          baseResolution.median.tmaxHours,
          baseResolution.median.ke,
          Math.max(baseResolution.median.ka, baseResolution.median.ke * 4),
          Math.max(baseResolution.median.ka, baseResolution.median.ke * 4) * 3,
        )
      : batemanPeak(baseResolution.median.ke, baseResolution.median.ka);
    const normDenominator = Math.max(peakRaw, singleRefPeak, 1e-9);

    const samples: PkCurveSample[] = [];
    let activeStartMs: number | undefined;
    let activeEndMs: number | undefined;

    for (let i = 0; i < sampleTimestamps.length; i += 1) {
      const atMs = sampleTimestamps[i] ?? windowStartMs;
      const rawMed = rawMedians[i] ?? 0;
      const median = Math.min(1, rawMed / normDenominator);
      const low = Math.min(1, (rawLows[i] ?? 0) / normDenominator);
      const high = Math.min(1.25, (rawHighs[i] ?? 0) / normDenominator);
      samples.push({ atMs, median, low, high, rawMedian: rawMed });
      if (median >= ACTIVE_LEVEL_FLOOR) {
        if (activeStartMs === undefined) activeStartMs = atMs;
        activeEndMs = atMs;
      }
    }

    // Compute exact readout at referenceNowMs.
    let nowRaw = 0;
    let latestDoseBeforeNow: TimelineDoseEvent | undefined;
    for (const dose of takenHistory) {
      if (dose.atMs > referenceNowMs || !dose.pk.modeled) continue;
      const elapsedHours = (referenceNowMs - dose.atMs) / MS_PER_HOUR;
      if (elapsedHours <= dose.pk.slow.halfLifeHours * 10) {
        nowRaw +=
          (dose.doseAmount / refDoseAmount) * singleDoseContribution(elapsedHours, dose.pk.median);
      }
      latestDoseBeforeNow = dose;
    }
    const levelAtNow = Math.min(1, nowRaw / normDenominator);
    const phaseAtNow = classifyPkPhase(
      levelAtNow,
      latestDoseBeforeNow?.atMs,
      baseResolution.median.tmaxHours,
      referenceNowMs,
    );
    const remainingFractionAtNow =
      latestDoseBeforeNow && latestDoseBeforeNow.pk.modeled
        ? fractionRemainingInBody(
            (referenceNowMs - latestDoseBeforeNow.atMs) / MS_PER_HOUR,
            latestDoseBeforeNow.pk.median.ke,
            latestDoseBeforeNow.pk.median.ka,
          )
        : undefined;

    const hlRange: readonly [number, number] = [
      baseResolution.fast.halfLifeHours,
      baseResolution.slow.halfLifeHours,
    ];
    const tmaxRange: readonly [number, number] = [
      baseResolution.fast.tmaxHours,
      baseResolution.slow.tmaxHours,
    ];

    tracks.push({
      itemId: item.id,
      drugName: item.name,
      inn: baseResolution.inn,
      atc: item.atc,
      colorToken,
      modeled: true,
      isDepot: baseResolution.isDepot,
      formLabel: baseResolution.formLabel,
      halfLifeRangeHours: hlRange,
      tmaxRangeHours: tmaxRange,
      activeFractionLabel: baseResolution.activeFractionLabel,
      foodNote: baseResolution.foodNote,
      kineticNote: baseResolution.kineticNote,
      sourceRef: baseResolution.sourceRef,
      samples,
      events: itemWindowEvents,
      peakRawValue: normDenominator,
      levelAtNow,
      phaseAtNow,
      remainingFractionAtNow,
      activeInWindow: activeStartMs !== undefined,
      activeStartMs,
      activeEndMs,
    });
  }

  return {
    windowStartMs,
    windowEndMs,
    stepMinutes: safeStep,
    tracks,
    allEvents: windowEvents,
  };
}

/** O(1) interpolated curve sample lookup for interactive scrubbing along the timeline. */
export function interpolateTrackLevel(
  track: PkDrugTrack,
  atMs: number,
): { readonly median: number; readonly low: number; readonly high: number } | undefined {
  const { samples } = track;
  if (!track.modeled || samples.length === 0) return undefined;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last || atMs < first.atMs || atMs > last.atMs) return undefined;
  if (samples.length === 1) {
    return { median: first.median, low: first.low, high: first.high };
  }
  const stepMs = (samples[1]?.atMs ?? first.atMs + 1) - first.atMs;
  const idx = Math.max(0, Math.min(samples.length - 2, Math.floor((atMs - first.atMs) / stepMs)));
  const a = samples[idx];
  const b = samples[idx + 1];
  if (!a || !b) return undefined;
  const span = Math.max(1, b.atMs - a.atMs);
  const t = Math.min(1, Math.max(0, (atMs - a.atMs) / span));
  return {
    median: a.median + (b.median - a.median) * t,
    low: a.low + (b.low - a.low) * t,
    high: a.high + (b.high - a.high) * t,
  };
}
