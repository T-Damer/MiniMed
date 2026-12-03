import type { PassiveIntradayDay } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { CARE_DOSE_FIELD } from '@/features/diary/diary-care';
import type { DiaryEntry, DiaryInvitation } from '@/features/diary/diary-model';
import { buildPkTimeline, MS_PER_HOUR } from '@/features/diary/pk/pk-engine';
import { evaluateTimelineInteractions } from '@/features/diary/pk/pk-timeline-interactions';
import {
  buildTimelineVitalsTrace,
  summarizeTimelinePhaseVitals,
} from '@/features/diary/pk/pk-vitals-correlation';
import {
  buildTimelineMarkdownReport,
  buildTimelinePrintHtml,
  buildTimelineSvgString,
} from './timeline-export';

describe('timeline-export SVG, Markdown & HTML print', () => {
  const baseDay = Date.parse('2026-11-30T00:00:00+03:00');
  const invitation: DiaryInvitation = {
    v: 2,
    id: 'test-exp',
    template: 'custom',
    title: 'Дневник',
    issuedAt: '2026-11-25T08:00:00+03:00',
    fields: [],
    plan: [{ id: 'm1', name: 'Кветиапин', dose: '50 мг', times: [{ time: '21:00' }] }],
  };
  const entries: DiaryEntry[] = [
    {
      id: 'e1',
      at: new Date(baseDay + 21 * MS_PER_HOUR).toISOString(),
      values: { [CARE_DOSE_FIELD]: { item: 'm1', slot: '21:00', done: true, dose: '50 мг' } },
      note: 'Спокойно уснула',
    },
  ];
  const intraday: PassiveIntradayDay = {
    kind: 'passive_intraday',
    dayStartMs: baseDay,
    tzOffsetMin: 180,
    source: 'apple_health',
    bucketMinutes: 15,
    restingHr: 62,
    hrBuckets: [
      {
        bucketStartMs: baseDay + 20 * MS_PER_HOUR,
        meanBpm: 72,
        minBpm: 69,
        maxBpm: 75,
        sampleCount: 3,
      },
      {
        bucketStartMs: baseDay + 22 * MS_PER_HOUR,
        meanBpm: 82,
        minBpm: 78,
        maxBpm: 86,
        sampleCount: 3,
      },
    ],
    capturedAtMs: baseDay + 23 * MS_PER_HOUR,
  };

  it('produces valid standalone SVG, Markdown report, and HTML print fragment', () => {
    const timeline = buildPkTimeline({
      invitation,
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
    });
    const vitals = buildTimelineVitalsTrace({
      intradayDays: [intraday],
      entries,
      windowStartMs: baseDay,
      windowEndMs: baseDay + 24 * MS_PER_HOUR,
    });
    const phaseSummaries = summarizeTimelinePhaseVitals(timeline, vitals);
    const interactions = evaluateTimelineInteractions(timeline);

    const svg = buildTimelineSvgString(timeline, vitals);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('<path');

    const md = buildTimelineMarkdownReport({
      patientLabel: 'Тест',
      invitation,
      entries,
      timeline,
      vitals,
      phaseSummaries,
      interactions,
    });
    expect(md).toContain('# Таймлайн наблюдений — Тест');
    expect(md).toContain('Кветиапин');
    expect(md).toContain('Спокойно уснула');

    const html = buildTimelinePrintHtml({
      invitation,
      entries,
      timeline,
      vitals,
      phaseSummaries,
      interactions,
    });
    expect(html).toContain('timeline-print');
    expect(html).toContain('<svg');
  });
});
