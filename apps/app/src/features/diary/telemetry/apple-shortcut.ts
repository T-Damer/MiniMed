import type { PassiveDailySummary } from '@localmed/contracts';
import {
  aggregateRawHealthToDailySummaries,
  type RawHeartRateSample,
  type RawSleepSession,
  type RawStepInterval,
} from '@/features/diary/telemetry/health-plugin';
import {
  localDayStartMs,
  MS_PER_DAY,
  parsePassiveDailySummary,
} from '@/features/diary/telemetry/passive-daily';

const bad = 'Вставьте результат команды Signum Health.';
const dateMs = (s: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/u.test(s) ? Date.parse(s) : NaN;

export function shortcutSummary(
  text: string,
  previous: readonly PassiveDailySummary[],
  now = Date.now(),
): PassiveDailySummary {
  if (text.length > 512_000) throw new Error(bad);
  const [header, stamp, ...lines] = text.trim().split(/\r?\n/u);
  if (header !== 'SIGNUM_HEALTH_V1' || !stamp || lines.length > 4000) throw new Error(bad);
  const captured = dateMs(stamp);
  const tzOffsetMin = -new Date(now).getTimezoneOffset();
  const fromMs = localDayStartMs(now, tzOffsetMin);
  if (
    !Number.isFinite(captured) ||
    captured < Math.max(fromMs, now - 900_000) ||
    captured > now + 1000
  )
    throw new Error('Сводка устарела. Соберите данные ещё раз.');
  const steps: RawStepInterval[] = [];
  const heartRateSamples: RawHeartRateSample[] = [];
  const sleepSessions: RawSleepSession[] = [];
  for (const line of new Set(lines)) {
    if (!line.trim()) continue;
    const [kind, start, end, raw, extra] = line.split('|');
    if (!start || !end || !raw || extra !== undefined) throw new Error(bad);
    const startMs = dateMs(start),
      endMs = dateMs(end);
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs < startMs ||
      startMs < captured - MS_PER_DAY - 900_000 ||
      startMs > captured
    )
      throw new Error(bad);
    if (kind === 'sleep') {
      if (
        endMs <= captured &&
        /^(?:asleep(?: unspecified| core| rem| deep)?|core|rem|deep|сон|во сне|быстрый сон|базовый сон|глубокий сон|основной сон)$/iu.test(
          raw.trim(),
        )
      )
        sleepSessions.push({ startMs, endMs });
      continue;
    }
    if (kind !== 'steps' && kind !== 'rest') throw new Error(bad);
    if (startMs < fromMs) continue;
    const value = raw.replace(/[\s\u00a0]/gu, '').replace(',', '.');
    if (!/^\d+(?:\.\d+)?$/u.test(value)) throw new Error(bad);
    const n = Number(value);
    if (kind === 'rest' && n >= 25 && n <= 220)
      heartRateSamples.push({ atMs: startMs, bpm: n, resting: true });
    else if (kind === 'steps' && Number.isInteger(n) && n <= 200000 && endMs <= captured)
      steps.push({ startMs, endMs: Math.max(endMs, startMs + 1), steps: n });
    else throw new Error(bad);
  }
  // iPhone and Watch can report the same walk. Never add intersecting samples twice.
  const stepIntervals: RawStepInterval[] = [];
  let skipped = false;
  for (const interval of steps.sort((a, b) => a.startMs - b.startMs || b.steps - a.steps)) {
    if (interval.startMs < (stepIntervals.at(-1)?.endMs ?? 0)) {
      skipped = true;
      continue;
    }
    stepIntervals.push(interval);
  }
  const [today] = aggregateRawHealthToDailySummaries({
    fromMs,
    toMs: captured + 1,
    nowMs: captured,
    tzOffsetMin,
    raw: { source: 'apple_health', stepIntervals, heartRateSamples, sleepSessions },
  });
  if (!today) throw new Error('За сегодня данных нет. Проверьте доступ команды к «Здоровью».');
  const old = previous.find((d) => d.dayStartMs === fromMs);
  if (old && (old.source !== 'apple_health' || old.capturedAtMs >= captured))
    throw new Error('За сегодня уже есть сводка из другого источника или более свежие данные.');
  return parsePassiveDailySummary({
    ...old,
    ...today,
    wearableConnected: old?.wearableConnected ?? false,
    deviceLabel: skipped ? 'Apple Health · без пересечений' : 'Apple Health',
  });
}
