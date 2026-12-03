/**
 * Session / time-window report exporters for Signum's vertical PK–vitals timeline:
 *   - Standalone vector SVG (for A4 print / PDF embedding in `diary-print.ts`)
 *   - Plain-text Markdown report (for clinical notes / research archives)
 *   - Printable HTML section combining the SVG timeline, phase–vitals table, overlaps, and notes
 *
 * Pure module: zero DOM, zero Solid, zero network.
 */

import {
  DIARY_MEAL_LABEL,
  type DiaryEntry,
  type DiaryInvitation,
  describeDiaryEntry,
} from '@/features/diary/diary-model';
import { PK_PHASE_LABEL, type PkTimelineModel } from '@/features/diary/pk/pk-engine';
import type { TimelineInteractionReport } from '@/features/diary/pk/pk-timeline-interactions';
import {
  buildDrugCorrelationOverviews,
  type DosePhaseVitalsSummary,
  type TimelineVitalsTrace,
} from '@/features/diary/pk/pk-vitals-correlation';

const PRINT_COLORS = ['#2e6f95', '#8c5a2b', '#4d7c4f', '#7a4b8c', '#b5563b', '#3a7d7c'] as const;

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function fmtClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function fmtDelta(delta: number | undefined): string {
  if (delta === undefined) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)} уд/мин`;
}

export interface TimelineExportInput {
  readonly patientLabel?: string | undefined;
  readonly invitation: DiaryInvitation;
  readonly entries: readonly DiaryEntry[];
  readonly timeline: PkTimelineModel;
  readonly vitals: TimelineVitalsTrace;
  readonly phaseSummaries: readonly DosePhaseVitalsSummary[];
  readonly interactions: TimelineInteractionReport;
}

/**
 * Generates a self-contained horizontal SVG chart of the selected timeline window suitable for
 * A4 print / PDF embedding (no external stylesheets or CSS custom properties required).
 */
export function buildTimelineSvgString(
  timeline: PkTimelineModel,
  vitals: TimelineVitalsTrace,
): string {
  const width = 760;
  const height = 220;
  const padLeft = 46;
  const padRight = 46;
  const padTop = 20;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const spanMs = Math.max(1, timeline.windowEndMs - timeline.windowStartMs);

  const xOf = (ms: number): number => padLeft + ((ms - timeline.windowStartMs) / spanMs) * plotW;
  const yPkOf = (val: number): number => padTop + (1 - Math.min(1.15, Math.max(0, val))) * plotH;
  const [hrLow, hrHigh] = vitals.hrAxis;
  const yHrOf = (bpm: number): number =>
    padTop + (1 - Math.min(1, Math.max(0, (bpm - hrLow) / Math.max(1, hrHigh - hrLow)))) * plotH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Таймлайн оценочных кривых и пульса">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#faf8f3" rx="6" />`,
  ];

  // Hour gridlines (every 4 hours for 24h, every 8 hours for 48h).
  const stepHours = spanMs > 30 * 3_600_000 ? 8 : 4;
  for (let ts = timeline.windowStartMs; ts <= timeline.windowEndMs; ts += stepHours * 3_600_000) {
    const x = xOf(ts).toFixed(1);
    parts.push(
      `<line x1="${x}" y1="${padTop}" x2="${x}" y2="${height - padBottom}" stroke="#e2dcd0" stroke-width="1" />`,
    );
    parts.push(
      `<text x="${x}" y="${height - 9}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" fill="#6b6458">${escapeXml(fmtClock(ts))}</text>`,
    );
  }

  // Resting HR reference line.
  if (vitals.restingHr !== undefined) {
    const y = yHrOf(vitals.restingHr).toFixed(1);
    parts.push(
      `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#c2494e" stroke-opacity="0.45" stroke-dasharray="4 4" stroke-width="1" />`,
    );
  }

  // Modeled PK curves.
  timeline.tracks.forEach((track, idx) => {
    const color = PRINT_COLORS[idx % PRINT_COLORS.length] ?? '#2e6f95';
    if (track.modeled && track.samples.length > 1) {
      const upper = track.samples.map(
        (s) => `${xOf(s.atMs).toFixed(1)},${yPkOf(s.high).toFixed(1)}`,
      );
      const lower = [...track.samples]
        .reverse()
        .map((s) => `${xOf(s.atMs).toFixed(1)},${yPkOf(s.low).toFixed(1)}`);
      parts.push(
        `<polygon points="${[...upper, ...lower].join(' ')}" fill="${color}" fill-opacity="0.12" />`,
      );
      const line = track.samples
        .map(
          (s, i) => `${i === 0 ? 'M' : 'L'}${xOf(s.atMs).toFixed(1)},${yPkOf(s.median).toFixed(1)}`,
        )
        .join(' ');
      parts.push(
        `<path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" />`,
      );
    }
    for (const ev of track.events) {
      const cx = xOf(ev.atMs).toFixed(1);
      const cy = (height - padBottom - 4).toFixed(1);
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="3.5" fill="${ev.state === 'skipped' ? '#b83c3c' : color}" />`,
      );
    }
  });

  // Intraday HR runs.
  for (const run of vitals.runs) {
    if (run.length === 1) {
      const pt = run[0];
      if (pt) {
        parts.push(
          `<circle cx="${xOf(pt.atMs).toFixed(1)}" cy="${yHrOf(pt.meanBpm).toFixed(1)}" r="2.5" fill="#c2494e" opacity="${pt.inWorkout ? '0.35' : '0.9'}" />`,
        );
      }
      continue;
    }
    for (let i = 1; i < run.length; i += 1) {
      const prev = run[i - 1];
      const curr = run[i];
      if (!prev || !curr) continue;
      const workout = prev.inWorkout || curr.inWorkout;
      parts.push(
        `<line x1="${xOf(prev.atMs).toFixed(1)}" y1="${yHrOf(prev.meanBpm).toFixed(1)}" x2="${xOf(curr.atMs).toFixed(1)}" y2="${yHrOf(curr.meanBpm).toFixed(1)}" stroke="#c2494e" stroke-width="${workout ? '1.3' : '1.8'}" stroke-opacity="${workout ? '0.35' : '0.88'}" ${workout ? 'stroke-dasharray="3 3"' : ''} />`,
      );
    }
  }

  // Axis labels (left: PK %, right: HR bpm).
  parts.push(
    `<text x="${padLeft - 6}" y="${padTop + 8}" text-anchor="end" font-family="system-ui, sans-serif" font-size="9" fill="#6b6458">100%</text>`,
    `<text x="${padLeft - 6}" y="${height - padBottom}" text-anchor="end" font-family="system-ui, sans-serif" font-size="9" fill="#6b6458">0%</text>`,
    `<text x="${width - padRight + 6}" y="${padTop + 8}" text-anchor="start" font-family="system-ui, sans-serif" font-size="9" fill="#c2494e">${hrHigh}</text>`,
    `<text x="${width - padRight + 6}" y="${height - padBottom}" text-anchor="start" font-family="system-ui, sans-serif" font-size="9" fill="#c2494e">${hrLow}</text>`,
  );

  parts.push('</svg>');
  return parts.join('');
}

/**
 * Generates a structured Markdown session report of the timeline window (for clinical notes,
 * copy/paste, or offline archival). Strictly descriptive, zero diagnostic claims.
 */
export function buildTimelineMarkdownReport(input: TimelineExportInput): string {
  const { patientLabel, invitation, entries, timeline, vitals, phaseSummaries, interactions } =
    input;
  const lines: string[] = [];
  const startLabel = `${fmtDate(timeline.windowStartMs)} ${fmtClock(timeline.windowStartMs)}`;
  const endLabel = `${fmtDate(timeline.windowEndMs)} ${fmtClock(timeline.windowEndMs)}`;

  lines.push(`# Таймлайн наблюдений${patientLabel ? ` — ${patientLabel}` : ''}`);
  lines.push(`Окно: ${startLabel} — ${endLabel}`);
  lines.push('');

  lines.push('## Препараты и оценочные кривые (относительная шкала)');
  if (timeline.tracks.length === 0) {
    lines.push('Нет отметок приёма в выбранном окне.');
  } else {
    for (const track of timeline.tracks) {
      const formSuffix = track.formLabel ? ` (${track.formLabel})` : '';
      if (track.modeled && track.halfLifeRangeHours && track.tmaxRangeHours) {
        const levelPct =
          track.levelAtNow !== undefined ? `${Math.round(track.levelAtNow * 100)}%` : '—';
        lines.push(
          `- **${track.drugName}${formSuffix}** · t½ ${track.halfLifeRangeHours[0]}–${track.halfLifeRangeHours[1]} ч, Tmax ${track.tmaxRangeHours[0]}–${track.tmaxRangeHours[1]} ч · к концу окна: ${levelPct} (${PK_PHASE_LABEL[track.phaseAtNow]})`,
        );
      } else {
        lines.push(
          `- **${track.drugName}${formSuffix}** · маркер приёма (без расчётной PK-кривой)`,
        );
      }
      for (const ev of track.events) {
        const meal = ev.meal ? `, ${DIARY_MEAL_LABEL[ev.meal]}` : '';
        const status = ev.state === 'skipped' ? 'пропущено' : 'принято';
        lines.push(
          `  - ${fmtClock(ev.atMs)} · ${ev.doseText ?? `${ev.doseAmount} ${ev.doseUnit}`}${meal} (${status})${ev.note ? ` — ${ev.note}` : ''}`,
        );
      }
    }
  }
  lines.push('');

  if (phaseSummaries.length > 0 || vitals.restingHr !== undefined || vitals.bpPoints.length > 0) {
    lines.push('## Витальные показатели по окнам приёма (без тренировок)');
    if (vitals.restingHr !== undefined) {
      lines.push(`- Личный пульс покоя: ${Math.round(vitals.restingHr)} уд/мин`);
    }
    const overviews = buildDrugCorrelationOverviews(phaseSummaries);
    for (const ov of overviews) {
      lines.push(`- **${ov.drugName}**: ${ov.summaryText}`);
    }
    for (const s of phaseSummaries) {
      lines.push(
        `  - ${fmtClock(s.doseAtMs)} ${s.drugName}: до приёма ${s.preDoseMeanBpm ?? '—'} → окно пика ${s.peakWindowMeanBpm ?? '—'} (${fmtDelta(s.deltaPeakVsPre)}) → спад ${s.declineWindowMeanBpm ?? '—'}`,
      );
    }
    if (vitals.bpPoints.length > 0) {
      lines.push(
        `- Замеры АД: ${vitals.bpPoints.map((bp) => `${fmtClock(bp.atMs)} ${bp.systolic}/${bp.diastolic}`).join(', ')} мм рт. ст.`,
      );
    }
    lines.push('');
  }

  if (interactions.pharmacodynamic.length > 0 || interactions.metabolicReadouts.length > 0) {
    lines.push('## Справочные заметки о перекрытии в окне');
    for (const item of interactions.pharmacodynamic) {
      lines.push(`- **${item.drugA} + ${item.drugB}**: ${item.title} (${item.mechanism})`);
    }
    for (const cyp of interactions.metabolicReadouts) {
      lines.push(
        `- **${cyp.drugA} + ${cyp.drugB} (CYP, справочно)**: ${cyp.title} — ${cyp.mechanism}`,
      );
    }
    lines.push('');
  }

  const windowNotes = entries.filter((entry) => {
    const ms = Date.parse(entry.at);
    return (
      Number.isFinite(ms) &&
      ms >= timeline.windowStartMs &&
      ms <= timeline.windowEndMs &&
      (Boolean(entry.note?.trim()) || Object.keys(entry.values).some((k) => k !== 'medication'))
    );
  });
  if (windowNotes.length > 0) {
    lines.push('## Хронология отметок и заметок');
    for (const entry of windowNotes) {
      const desc = describeDiaryEntry(invitation, entry);
      const noteText = entry.note?.trim() ? ` · «${entry.note.trim()}»` : '';
      lines.push(`- ${fmtClock(Date.parse(entry.at))} — ${desc}${noteText}`);
    }
    lines.push('');
  }

  lines.push(
    '_Оценочные кривые построены по популяционным параметрам t½/Tmax из инструкций и справочников; индивидуальный клиренс различается._',
  );
  return lines.join('\n');
}

/** Printable HTML fragment embedded inside `diaryPrintHtml` (A4 landscape/portrait). */
export function buildTimelinePrintHtml(input: TimelineExportInput): string {
  const svg = buildTimelineSvgString(input.timeline, input.vitals);
  const rows = input.phaseSummaries
    .map(
      (s) =>
        `<tr><td>${escapeXml(fmtClock(s.doseAtMs))}</td><td><strong>${escapeXml(s.drugName)}</strong></td><td>${s.preDoseMeanBpm ?? '—'}</td><td>${s.peakWindowMeanBpm ?? '—'}</td><td>${escapeXml(fmtDelta(s.deltaPeakVsPre))}</td><td>${s.declineWindowMeanBpm ?? '—'}</td><td>${s.workoutExcludedCount > 0 ? `исключено ${s.workoutExcludedCount}` : '—'}</td></tr>`,
    )
    .join('');
  const tableHtml = rows
    ? `<table class="history-table"><thead><tr><th>Время</th><th>Препарат</th><th>До приёма (уд/мин)</th><th>Окно Tmax</th><th>Δ к предприёму</th><th>Спад</th><th>Тренировки</th></tr></thead><tbody>${rows}</tbody></table>`
    : '';
  const overlapItems = [
    ...input.interactions.pharmacodynamic.map(
      (i) =>
        `<li><strong>${escapeXml(i.drugA)} + ${escapeXml(i.drugB)}:</strong> ${escapeXml(i.title)} (${escapeXml(i.mechanism)})</li>`,
    ),
    ...input.interactions.metabolicReadouts.map(
      (c) =>
        `<li><strong>${escapeXml(c.drugA)} + ${escapeXml(c.drugB)} (CYP):</strong> ${escapeXml(c.title)}</li>`,
    ),
  ].join('');
  const overlapHtml = overlapItems ? `<ul>${overlapItems}</ul>` : '';

  return `<section class="timeline-print">
    <h2>Таймлайн приёма и витальных (${escapeXml(fmtDate(input.timeline.windowStartMs))})</h2>
    <div class="timeline-print__chart">${svg}</div>
    ${tableHtml}
    ${overlapHtml}
    <p class="timeline-print__note">Оценочные кривые отражают относительный популяционный профиль (t½, Tmax) без расчёта абсолютной концентрации в крови.</p>
  </section>`;
}
