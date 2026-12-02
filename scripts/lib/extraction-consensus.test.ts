import { describe, expect, it } from 'bun:test';

import {
  type ConsensusCandidate,
  type ConsensusCandidateScore,
  canonicalJson,
  hasEarlyStopMajority,
  resolveConsensus,
  runWithConsensus,
} from './extraction-consensus';

interface MockVerification {
  readonly status: 'verified' | 'needs_review' | 'error';
  readonly issues: number;
}

const okScore: ConsensusCandidateScore = { verified: true, issueCount: 0, matchPct: 100 };
const badScore = (issues: number, matchPct = 50): ConsensusCandidateScore => ({
  verified: false,
  issueCount: issues,
  matchPct,
});

const verifyStub = (
  data: Record<string, unknown>,
): { verification: MockVerification; score: ConsensusCandidateScore } => {
  const unverified = data['bad'] === true;
  return {
    verification: { status: unverified ? 'needs_review' : 'verified', issues: unverified ? 1 : 0 },
    score: unverified ? badScore(1) : okScore,
  };
};

describe('extraction consensus', () => {
  it('canonicalizes key order and whitespace while ignoring doc_flaws', () => {
    const a = { b: '  hello   world ', a: 500, doc_flaws: [{ kind: 'ocr_garbled' }] };
    const b = { a: 500, b: 'hello world', doc_flaws: [] };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it('keeps single-pass fast path when greedy attempt is already clean', async () => {
    const calls: number[] = [];
    const { resolution } = await runWithConsensus<Record<string, unknown>, MockVerification>({
      config: { attempts: 3, temperature: 0.7, always: false },
      runAttempt: async (attempt, temperature) => {
        calls.push(temperature);
        return {
          data: { route: 'oral', dose: 500 },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature,
          attempt,
        };
      },
      getTriggerReasons: (first) => (first.score.verified ? [] : ['needs_review']),
      verifyMerged: verifyStub,
    });

    expect(calls).toEqual([0]);
    expect(resolution.audit.strategy).toBe('single_pass');
    expect(resolution.audit.attempts).toBe(1);
    expect(resolution.winner).toEqual({ route: 'oral', dose: 500 });
  });

  it('recovers via cluster majority when pass 1 has unverified numbers and passes 2-3 agree', async () => {
    const temps: number[] = [];
    const responses: readonly ConsensusCandidate<Record<string, unknown>, MockVerification>[] = [
      {
        data: { route: 'oral', dose: 9999 },
        verification: { status: 'needs_review', issues: 1 },
        score: badScore(1, 50),
        temperature: 0,
        attempt: 1,
      },
      {
        data: { dose: 500, route: 'oral' },
        verification: { status: 'verified', issues: 0 },
        score: okScore,
        temperature: 0.7,
        attempt: 2,
      },
      {
        data: { route: 'oral', dose: 500 },
        verification: { status: 'verified', issues: 0 },
        score: okScore,
        temperature: 0.7,
        attempt: 3,
      },
    ];

    const { resolution } = await runWithConsensus<Record<string, unknown>, MockVerification>({
      config: { attempts: 3, temperature: 0.7, always: false },
      runAttempt: async (attempt, temperature) => {
        temps.push(temperature);
        return responses[attempt - 1] as ConsensusCandidate<
          Record<string, unknown>,
          MockVerification
        >;
      },
      getTriggerReasons: (first) => (first.score.verified ? [] : ['unverified_numbers:1']),
      verifyMerged: verifyStub,
    });

    expect(temps).toEqual([0, 0.7, 0.7]);
    expect(resolution.winner).toEqual({ dose: 500, route: 'oral' });
    expect(resolution.audit.strategy).toBe('cluster_majority');
    expect(resolution.audit.cluster_votes).toBe(2);
    expect(resolution.audit.improved_verification).toBe(true);
    expect(resolution.audit.triggered_by).toEqual(['unverified_numbers:1']);
  });

  it('never lets unverified candidates outvote a source-verified candidate', () => {
    const resolution = resolveConsensus<Record<string, unknown>, MockVerification>({
      triggeredBy: ['needs_review'],
      temperature: 0.7,
      verifyMerged: verifyStub,
      candidates: [
        {
          data: { route: 'iv', dose: 999 },
          verification: { status: 'needs_review', issues: 2 },
          score: badScore(2),
          temperature: 0,
          attempt: 1,
        },
        {
          data: { route: 'iv', dose: 999 },
          verification: { status: 'needs_review', issues: 2 },
          score: badScore(2),
          temperature: 0.7,
          attempt: 2,
        },
        {
          data: { route: 'oral', dose: 500 },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 3,
        },
      ],
    });

    expect(resolution.winner).toEqual({ route: 'oral', dose: 500 });
    expect(resolution.audit.verified_attempts).toBe(1);
    expect(resolution.audit.improved_verification).toBe(true);
  });

  it('reconciles per-field majority when full JSON objects differ on separate fields', () => {
    const resolution = resolveConsensus<Record<string, unknown>, MockVerification>({
      triggeredBy: ['always'],
      temperature: 0.7,
      verifyMerged: verifyStub,
      candidates: [
        {
          data: { route: 'oral', dose: 500, summary: 'variant A' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0,
          attempt: 1,
        },
        {
          data: { route: 'oral', dose: 500, summary: 'variant B' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 2,
        },
        {
          data: { route: 'iv', dose: 500, summary: 'variant B' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 3,
        },
      ],
    });

    expect(resolution.audit.strategy).toBe('field_majority');
    expect(resolution.winner).toEqual({ route: 'oral', dose: 500, summary: 'variant B' });
    expect(resolution.audit.agreed_fields).toBe(3);
    expect(resolution.audit.disagreed_fields).toEqual([]);
  });

  it('stops early as soon as strict verified majority is reached in N=5 mode', async () => {
    let executed = 0;
    const { resolution } = await runWithConsensus<Record<string, unknown>, MockVerification>({
      config: { attempts: 5, temperature: 0.7, always: true },
      runAttempt: async (attempt, temperature) => {
        executed += 1;
        return {
          data: { route: 'oral', dose: 250 },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature,
          attempt,
        };
      },
      getTriggerReasons: () => [],
      verifyMerged: verifyStub,
    });

    expect(executed).toBe(3);
    expect(resolution.audit.early_stopped).toBe(true);
    expect(resolution.audit.cluster_votes).toBe(3);
    expect(resolution.audit.strategy).toBe('cluster_majority');
  });

  it('prefers the shorter canonical JSON on a cluster vote tie (RightNowAI tie-break)', () => {
    const resolution = resolveConsensus<Record<string, unknown>, MockVerification>({
      triggeredBy: ['always'],
      temperature: 0.7,
      verifyMerged: verifyStub,
      candidates: [
        {
          data: { summary: 'A much longer prose explanation of the exact same dose' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0,
          attempt: 1,
        },
        {
          data: { summary: 'A much longer prose explanation of the exact same dose' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 2,
        },
        {
          data: { summary: 'Short clean dose' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 3,
        },
        {
          data: { summary: 'Short clean dose' },
          verification: { status: 'verified', issues: 0 },
          score: okScore,
          temperature: 0.7,
          attempt: 4,
        },
      ],
    });

    expect(resolution.audit.strategy).toBe('cluster_majority');
    expect(resolution.winner).toEqual({ summary: 'Short clean dose' });
  });

  it('reports all_failed cleanly when every attempt fails JSON parsing', () => {
    const resolution = resolveConsensus<Record<string, unknown>, MockVerification>({
      triggeredBy: ['parse_error'],
      temperature: 0.7,
      verifyMerged: verifyStub,
      candidates: [
        {
          data: null,
          verification: { status: 'error', issues: 1 },
          score: badScore(1, 0),
          temperature: 0,
          attempt: 1,
          parseError: 'Unexpected EOF',
        },
        {
          data: null,
          verification: { status: 'error', issues: 1 },
          score: badScore(1, 0),
          temperature: 0.7,
          attempt: 2,
          parseError: 'Unexpected EOF',
        },
      ],
    });

    expect(resolution.winner).toBeNull();
    expect(resolution.audit.strategy).toBe('all_failed');
    expect(resolution.audit.valid_attempts).toBe(0);
    expect(hasEarlyStopMajority([], 3)).toBe(false);
  });
});
