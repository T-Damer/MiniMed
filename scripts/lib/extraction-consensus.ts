/**
 * Adaptive majority-vote consensus for structured medical JSON extraction
 * (`scripts/encode-all-drugs.ts` and `scripts/encode-all-kr.ts`).
 *
 * Inspired by RightNowAI's `deep/select.py` finding on Inkling-2-Mini:
 * running N independent attempts at non-zero temperature (≈ 0.6–0.8) and selecting by
 * agreement beats single-pass greedy decoding AND beats LLM-as-judge — with two clinical
 * safeguards tailored to medical fact extraction:
 *   1. Verified-first gating: source-verified candidates (0 unverified numbers, 0 sanity
 *      warnings) are never outvoted by unverified/hallucinated candidates.
 *   2. Per-field majority reconciliation: when full JSON objects differ only in minor
 *      free-text phrasing so no identical cluster gets >= 2 votes, reconcile each top-level
 *      field by majority vote, re-verify against the source text, and record any remaining
 *      `disagreed_fields` explicitly for audit rather than silently hiding disagreement.
 */

export interface ConsensusConfig {
  /** Total attempts including the initial greedy pass (1 disables consensus; typical 3–5). */
  readonly attempts: number;
  /** Sampling temperature for consensus retry attempts (typical 0.6–0.8). */
  readonly temperature: number;
  /** Run consensus on every record even when the greedy pass is already clean. */
  readonly always: boolean;
}

export const DEFAULT_CONSENSUS_CONFIG: ConsensusConfig = {
  attempts: 3,
  temperature: 0.7,
  always: false,
};

export interface ConsensusCandidateScore {
  /** True when the candidate passed deterministic source/schema verification cleanly. */
  readonly verified: boolean;
  /** Lower is better (0 = no unverified numbers / sanity errors / schema violations). */
  readonly issueCount: number;
  /** Optional tie-breaker quality percentage (0–100, higher is better). */
  readonly matchPct?: number;
}

export interface ConsensusCandidate<T extends Record<string, unknown>, V> {
  readonly data: T | null;
  readonly verification: V;
  readonly score: ConsensusCandidateScore;
  readonly temperature: number;
  readonly attempt: number;
  readonly parseError?: string | null;
  readonly finishReason?: string;
}

export type ConsensusStrategy =
  | 'single_pass'
  | 'cluster_majority'
  | 'field_majority'
  | 'best_verified'
  | 'all_failed';

export interface ConsensusAudit {
  readonly triggered_by: readonly string[];
  readonly attempts: number;
  readonly valid_attempts: number;
  readonly verified_attempts: number;
  readonly temperature: number;
  readonly strategy: ConsensusStrategy;
  readonly early_stopped: boolean;
  readonly agreement_ratio: number;
  readonly cluster_votes: number;
  readonly agreed_fields: number;
  readonly total_fields: number;
  readonly disagreed_fields: readonly string[];
  readonly improved_verification: boolean;
}

export interface ConsensusResolution<T extends Record<string, unknown>, V> {
  readonly winner: T | null;
  readonly verification: V;
  readonly audit: ConsensusAudit;
  readonly winnerIndex: number | null;
}

const DEFAULT_IGNORED_KEYS = new Set(['doc_flaws']);

/**
 * Normalize a JSON value into a deterministic canonical representation for structural comparison:
 * - Object keys sorted recursively
 * - Strings trimmed and internal whitespace collapsed
 * - Numbers preserved with finite precision (NaN/Infinity -> null)
 */
export function canonicalizeValue(
  value: unknown,
  ignoredKeys: ReadonlySet<string> = DEFAULT_IGNORED_KEYS,
): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return value.trim().replace(/\s+/gu, ' ');
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item, ignoredKeys));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).toSorted()) {
      if (ignoredKeys.has(key)) continue;
      out[key] = canonicalizeValue((value as Record<string, unknown>)[key], ignoredKeys);
    }
    return out;
  }
  return String(value);
}

export function canonicalJson(
  value: unknown,
  ignoredKeys: ReadonlySet<string> = DEFAULT_IGNORED_KEYS,
): string {
  return JSON.stringify(canonicalizeValue(value, ignoredKeys));
}

function compareScoresDesc(a: ConsensusCandidateScore, b: ConsensusCandidateScore): number {
  if (a.verified !== b.verified) return a.verified ? -1 : 1;
  if (a.issueCount !== b.issueCount) return a.issueCount - b.issueCount;
  const pctDiff = (b.matchPct ?? 0) - (a.matchPct ?? 0);
  if (pctDiff !== 0) return pctDiff;
  return 0;
}

function isStrictlyBetterScore(
  candidate: ConsensusCandidateScore,
  baseline: ConsensusCandidateScore,
): boolean {
  return compareScoresDesc(candidate, baseline) < 0;
}

function isAtLeastAsGoodScore(
  candidate: ConsensusCandidateScore,
  baseline: ConsensusCandidateScore,
): boolean {
  return compareScoresDesc(candidate, baseline) <= 0;
}

interface ValidIndexedCandidate<T extends Record<string, unknown>, V> {
  readonly index: number;
  readonly data: T;
  readonly verification: V;
  readonly score: ConsensusCandidateScore;
  readonly fingerprint: string;
}

/**
 * Determine whether the candidates gathered so far already reached a clean strict majority
 * (> totalAttempts / 2 identical verified records), allowing early stop without extra LLM calls.
 */
export function hasEarlyStopMajority<T extends Record<string, unknown>, V>(
  candidates: readonly ConsensusCandidate<T, V>[],
  totalPlannedAttempts: number,
  ignoredKeys: ReadonlySet<string> = DEFAULT_IGNORED_KEYS,
): boolean {
  const needed = Math.floor(totalPlannedAttempts / 2) + 1;
  if (candidates.length < needed) return false;
  const counts = new Map<string, number>();
  for (const c of candidates) {
    if (!c.data || !c.score.verified) continue;
    const fp = canonicalJson(c.data, ignoredKeys);
    const next = (counts.get(fp) ?? 0) + 1;
    if (next >= needed) return true;
    counts.set(fp, next);
  }
  return false;
}

/**
 * Resolve the winning structured extraction from 1..N candidate runs.
 */
export function resolveConsensus<T extends Record<string, unknown>, V>(options: {
  readonly candidates: readonly ConsensusCandidate<T, V>[];
  readonly triggeredBy: readonly string[];
  readonly temperature: number;
  readonly earlyStopped?: boolean;
  readonly verifyMerged: (merged: T) => {
    readonly verification: V;
    readonly score: ConsensusCandidateScore;
  };
  readonly ignoredKeys?: ReadonlySet<string>;
}): ConsensusResolution<T, V> {
  const { candidates, triggeredBy, temperature, verifyMerged } = options;
  const ignoredKeys = options.ignoredKeys ?? DEFAULT_IGNORED_KEYS;
  const earlyStopped = options.earlyStopped ?? false;

  if (candidates.length === 0) {
    throw new Error('resolveConsensus requires at least one candidate');
  }

  const first = candidates[0] as ConsensusCandidate<T, V>;
  const valid: ValidIndexedCandidate<T, V>[] = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c?.data) continue;
    valid.push({
      index: i,
      data: c.data,
      verification: c.verification,
      score: c.score,
      fingerprint: canonicalJson(c.data, ignoredKeys),
    });
  }

  if (valid.length === 0) {
    return {
      winner: null,
      verification: first.verification,
      winnerIndex: null,
      audit: {
        triggered_by: triggeredBy,
        attempts: candidates.length,
        valid_attempts: 0,
        verified_attempts: 0,
        temperature,
        strategy: 'all_failed',
        early_stopped: earlyStopped,
        agreement_ratio: 0,
        cluster_votes: 0,
        agreed_fields: 0,
        total_fields: 0,
        disagreed_fields: [],
        improved_verification: false,
      },
    };
  }

  const verifiedPool = valid.filter((c) => c.score.verified);
  const votingPool = verifiedPool.length > 0 ? verifiedPool : valid;

  // Single attempt or only one valid candidate: return directly.
  if (candidates.length === 1 || valid.length === 1) {
    const solo = votingPool[0] as ValidIndexedCandidate<T, V>;
    const fieldCount = Object.keys(solo.data).filter((k) => !ignoredKeys.has(k)).length;
    return {
      winner: solo.data,
      verification: solo.verification,
      winnerIndex: solo.index,
      audit: {
        triggered_by: triggeredBy,
        attempts: candidates.length,
        valid_attempts: valid.length,
        verified_attempts: verifiedPool.length,
        temperature,
        strategy: candidates.length === 1 ? 'single_pass' : 'best_verified',
        early_stopped: earlyStopped,
        agreement_ratio: Number((1 / candidates.length).toFixed(2)),
        cluster_votes: 1,
        agreed_fields: fieldCount,
        total_fields: fieldCount,
        disagreed_fields: [],
        improved_verification:
          first.data === null || isStrictlyBetterScore(solo.score, first.score),
      },
    };
  }

  // Group voting pool by canonical structural fingerprint.
  const clusters = new Map<string, ValidIndexedCandidate<T, V>[]>();
  for (const item of votingPool) {
    const list = clusters.get(item.fingerprint);
    if (list) list.push(item);
    else clusters.set(item.fingerprint, [item]);
  }

  // Sort clusters by: vote count desc -> best verification score -> shorter canonical JSON (RightNowAI tie-break).
  const rankedClusters = [...clusters.values()].toSorted((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const bestA = a[0] as ValidIndexedCandidate<T, V>;
    const bestB = b[0] as ValidIndexedCandidate<T, V>;
    const scoreCmp = compareScoresDesc(bestA.score, bestB.score);
    if (scoreCmp !== 0) return scoreCmp;
    return bestA.fingerprint.length - bestB.fingerprint.length;
  });

  const topCluster = rankedClusters[0] as ValidIndexedCandidate<T, V>[];
  const topRepresentative = topCluster[0] as ValidIndexedCandidate<T, V>;

  // Compute field-level agreement statistics across the voting pool.
  const allKeys = [
    ...new Set(votingPool.flatMap((c) => Object.keys(c.data).filter((k) => !ignoredKeys.has(k)))),
  ].toSorted();

  const mergedFields: Record<string, unknown> = {};
  const disagreedFields: string[] = [];
  let agreedFields = 0;

  for (const key of allKeys) {
    const fieldVotes = new Map<
      string,
      {
        readonly value: unknown;
        readonly count: number;
        readonly bestScore: ConsensusCandidateScore;
        readonly canonicalLen: number;
      }
    >();
    for (const item of votingPool) {
      const val = item.data[key];
      const fp = canonicalJson(val, ignoredKeys);
      const prev = fieldVotes.get(fp);
      if (prev) {
        const bestScore =
          compareScoresDesc(item.score, prev.bestScore) < 0 ? item.score : prev.bestScore;
        fieldVotes.set(fp, {
          value: prev.value,
          count: prev.count + 1,
          bestScore,
          canonicalLen: prev.canonicalLen,
        });
      } else {
        fieldVotes.set(fp, {
          value: val,
          count: 1,
          bestScore: item.score,
          canonicalLen: fp.length,
        });
      }
    }
    const rankedValues = [...fieldVotes.values()].toSorted((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const scoreCmp = compareScoresDesc(a.bestScore, b.bestScore);
      if (scoreCmp !== 0) return scoreCmp;
      return a.canonicalLen - b.canonicalLen;
    });
    const bestVal = rankedValues[0];
    if (bestVal) {
      mergedFields[key] = bestVal.value;
      if (bestVal.count >= 2 && bestVal.count >= Math.ceil(votingPool.length / 2)) {
        agreedFields += 1;
      } else if (fieldVotes.size > 1) {
        disagreedFields.push(key);
      } else {
        agreedFields += 1;
      }
    }
  }

  // Case A: Full-object cluster majority (>= 2 identical candidates in the voting pool).
  if (topCluster.length >= 2) {
    const improved =
      first.data === null || isStrictlyBetterScore(topRepresentative.score, first.score);
    return {
      winner: topRepresentative.data,
      verification: topRepresentative.verification,
      winnerIndex: topRepresentative.index,
      audit: {
        triggered_by: triggeredBy,
        attempts: candidates.length,
        valid_attempts: valid.length,
        verified_attempts: verifiedPool.length,
        temperature,
        strategy: 'cluster_majority',
        early_stopped: earlyStopped,
        agreement_ratio: Number((topCluster.length / votingPool.length).toFixed(2)),
        cluster_votes: topCluster.length,
        agreed_fields: agreedFields,
        total_fields: allKeys.length,
        disagreed_fields: disagreedFields,
        improved_verification: improved,
      },
    };
  }

  // Case B: No identical full-object cluster, try per-field majority reconciliation.
  const bestSingle = [...votingPool].toSorted((a, b) => {
    const scoreCmp = compareScoresDesc(a.score, b.score);
    if (scoreCmp !== 0) return scoreCmp;
    // Secondary tie-break: how many fields match the field-level majority.
    let matchA = 0;
    let matchB = 0;
    for (const key of allKeys) {
      const majFp = canonicalJson(mergedFields[key], ignoredKeys);
      if (canonicalJson(a.data[key], ignoredKeys) === majFp) matchA += 1;
      if (canonicalJson(b.data[key], ignoredKeys) === majFp) matchB += 1;
    }
    if (matchB !== matchA) return matchB - matchA;
    return a.fingerprint.length - b.fingerprint.length;
  })[0] as ValidIndexedCandidate<T, V>;

  if (agreedFields > 0 && votingPool.length >= 2) {
    const reconciled = { ...bestSingle.data, ...mergedFields } as T;
    const mergedCheck = verifyMerged(reconciled);
    if (isAtLeastAsGoodScore(mergedCheck.score, bestSingle.score)) {
      const improved = first.data === null || isStrictlyBetterScore(mergedCheck.score, first.score);
      return {
        winner: reconciled,
        verification: mergedCheck.verification,
        winnerIndex: null,
        audit: {
          triggered_by: triggeredBy,
          attempts: candidates.length,
          valid_attempts: valid.length,
          verified_attempts: verifiedPool.length,
          temperature,
          strategy: 'field_majority',
          early_stopped: earlyStopped,
          agreement_ratio: Number((agreedFields / Math.max(1, allKeys.length)).toFixed(2)),
          cluster_votes: 1,
          agreed_fields: agreedFields,
          total_fields: allKeys.length,
          disagreed_fields: disagreedFields,
          improved_verification: improved,
        },
      };
    }
  }

  // Case C: Fall back to the highest-verified individual candidate.
  const improved = first.data === null || isStrictlyBetterScore(bestSingle.score, first.score);
  return {
    winner: bestSingle.data,
    verification: bestSingle.verification,
    winnerIndex: bestSingle.index,
    audit: {
      triggered_by: triggeredBy,
      attempts: candidates.length,
      valid_attempts: valid.length,
      verified_attempts: verifiedPool.length,
      temperature,
      strategy: 'best_verified',
      early_stopped: earlyStopped,
      agreement_ratio: Number((agreedFields / Math.max(1, allKeys.length)).toFixed(2)),
      cluster_votes: 1,
      agreed_fields: agreedFields,
      total_fields: allKeys.length,
      disagreed_fields: disagreedFields,
      improved_verification: improved,
    },
  };
}

/**
 * Adaptive runner: executes attempt 1 at temperature 0, checks `shouldEscalate`,
 * and only runs attempts 2..N at `config.temperature` when flagged (or `config.always`).
 */
export async function runWithConsensus<T extends Record<string, unknown>, V>(options: {
  readonly config: ConsensusConfig;
  readonly runAttempt: (attempt: number, temperature: number) => Promise<ConsensusCandidate<T, V>>;
  readonly getTriggerReasons: (first: ConsensusCandidate<T, V>) => readonly string[];
  readonly verifyMerged: (merged: T) => {
    readonly verification: V;
    readonly score: ConsensusCandidateScore;
  };
  readonly ignoredKeys?: ReadonlySet<string>;
}): Promise<{
  readonly resolution: ConsensusResolution<T, V>;
  readonly candidates: readonly ConsensusCandidate<T, V>[];
}> {
  const { config, runAttempt, getTriggerReasons, verifyMerged, ignoredKeys } = options;
  const maxAttempts = Math.max(1, Math.min(9, Math.round(config.attempts)));

  const first = await runAttempt(1, 0);
  const candidates: ConsensusCandidate<T, V>[] = [first];

  const triggerReasons = getTriggerReasons(first);
  const shouldEscalate = maxAttempts > 1 && (config.always || triggerReasons.length > 0);

  if (!shouldEscalate) {
    return {
      resolution: resolveConsensus({
        candidates,
        triggeredBy: [],
        temperature: 0,
        earlyStopped: false,
        verifyMerged,
        ignoredKeys,
      }),
      candidates,
    };
  }

  const reasons = triggerReasons.length > 0 ? triggerReasons : ['always'];
  let earlyStopped = false;

  for (let attempt = 2; attempt <= maxAttempts; attempt += 1) {
    const next = await runAttempt(attempt, config.temperature);
    candidates.push(next);
    if (attempt < maxAttempts && hasEarlyStopMajority(candidates, maxAttempts, ignoredKeys)) {
      earlyStopped = true;
      break;
    }
  }

  return {
    resolution: resolveConsensus({
      candidates,
      triggeredBy: reasons,
      temperature: config.temperature,
      earlyStopped,
      verifyMerged,
      ignoredKeys,
    }),
    candidates,
  };
}
