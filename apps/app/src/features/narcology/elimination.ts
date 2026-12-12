import { residual } from '@/features/narcology/clinicalGuide';
import type { Decay, Profile } from '@/features/narcology/kinetics';

const format = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const numberLabel = (v: number) => format.format(v);
export interface Plot {
  title: string;
  unit: string;
  end: number;
  ceiling: number;
  suffix: string;
  line?: string;
  band?: string | undefined;
  repeat?: string | undefined;
  samples?: readonly { minutes: number; x: number; y: number; label: string; below: boolean }[];
}
export const xCoord = (ratio: number) => 38 + 246 * ratio;
export const yCoord = (ratio: number) => 112 - 96 * ratio;

function trace(fn: (ratio: number) => number, ceiling: number, reverse = false, start = 0): string {
  const steps = 100;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = reverse ? (steps - i) / steps : i / steps;
    return `${xCoord(start + t * (1 - start)).toFixed(2)} ${yCoord(fn(t) / ceiling).toFixed(2)}`;
  }).join(' L');
}
function decayPlot(curve: Decay): Plot {
  const { label, min, max, unit, repeat } = curve;
  const range = min === max ? numberLabel(max) : `${numberLabel(min)}–${numberLabel(max)}`;
  const ceiling = repeat ? 150 : 100;
  const end = max * 4;
  const slow = (t: number) => 100 * residual(t * 4, false);
  const line = `M${trace(slow, ceiling)}`;
  // Start the dashed segment at the exact discontinuity, without interpolating the jump.
  const second = repeat
    ? 'M' +
      xCoord(0.25) +
      ' ' +
      yCoord(50 / ceiling) +
      ' L' +
      trace((t) => 100 * residual(1 + 3 * t, true), ceiling, false, 0.25)
    : undefined;
  return {
    title: [label, `T½ ${range} ${unit}`].filter(Boolean).join(' · '),
    unit,
    end,
    ceiling,
    suffix: '%',
    line,
    band:
      min === max
        ? undefined
        : `${line} L${trace((t) => 100 * residual((t * end) / min, false), ceiling, true)} Z`,
    repeat: second,
  };
}
export function plotsFor(profile: Profile): Plot[] {
  switch (profile.kind) {
    case 'decay':
      return profile.curves.map(decayPlot);
    case 'linear': {
      const [low, high] = profile.rates;
      const ceiling = high * profile.hours;
      const line = `M${trace((t) => t * ceiling, ceiling)}`;
      return [
        {
          title: `Снижение, мг/дл · скорость ${low}–${high} мг/дл в час`,
          unit: 'ч',
          end: profile.hours,
          ceiling,
          suffix: '',
          line,
          band: `${line} L${trace((t) => t * profile.hours * low, ceiling, true)} Z`,
        },
      ];
    }
    case 'samples': {
      const end = Math.max(...profile.points.map((p) => p.minutes));
      const ceiling = Math.ceil(Math.max(...profile.points.map((p) => p.value)));
      const samples = profile.points.map((p) => ({
        minutes: p.minutes,
        x: xCoord(p.minutes / end),
        y: yCoord(p.value / ceiling),
        below: !!p.below,
        label: (p.below ? '<' : '') + numberLabel(p.value),
      }));
      return [{ title: 'Концентрация, нг/мл', unit: 'мин', end, ceiling, suffix: '', samples }];
    }
  }
}
