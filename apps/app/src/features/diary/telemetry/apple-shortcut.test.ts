import { expect, it } from 'vitest';
import { shortcutSummary } from '@/features/diary/telemetry/apple-shortcut';

const now = new Date(2026, 10, 26, 12).getTime();
const stamp = (hours: number) => new Date(now - hours * 3600000).toISOString().replace('.000', '');
const header = `SIGNUM_HEALTH_V1\n${stamp(0)}`;
const steps = `steps|${stamp(2)}|${stamp(1)}|555`;
it('imports only current local day, ignores awake and repeated measurements', () => {
  const text = [
    header,
    steps,
    steps,
    `steps|${stamp(20)}|${stamp(19)}|123`,
    `sleep|${stamp(13)}|${stamp(6)}|Глубокий сон`,
    `sleep|${stamp(6)}|${stamp(5)}|Awake`,
    `rest|${stamp(2)}|${stamp(2)}|63,5`,
  ].join('\n');
  const summary = shortcutSummary(text, [], now);
  expect(summary).toMatchObject({
    source: 'apple_health',
    activity: { steps: 555 },
    cardio: { restingHr: 63.5 },
    sleep: { durationMin: 420 },
  });
  expect(() => shortcutSummary(text, [summary], now)).toThrow();
});
it('rejects empty, expired, malformed and unrelated clipboard contents', () => {
  for (const input of [
    'text',
    header,
    `${header}\nfoo`,
    `${header}\n${steps}abc`,
    `${header}\n${steps.replace('555', '-5')}`,
  ])
    expect(() => shortcutSummary(input, [], now)).toThrow();
  expect(() => shortcutSummary(`${header}\n${steps}`, [], now + 1000000)).toThrow();
});
