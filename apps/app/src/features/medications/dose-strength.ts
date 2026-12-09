import { dropPlaceholderQuantity, isUnstatedValue } from '@/features/search/registry-values';

interface DoseComponent {
  readonly dimension: string;
  readonly numerator: bigint;
  readonly denominator: bigint;
  readonly label: string;
}

const units: Readonly<Record<string, readonly [dimension: string, scale: bigint, label: string]>> =
  {
    мкг: ['mass', 1n, 'мкг'],
    mcg: ['mass', 1n, 'мкг'],
    μg: ['mass', 1n, 'мкг'],
    ug: ['mass', 1n, 'мкг'],
    мг: ['mass', 1000n, 'мг'],
    mg: ['mass', 1000n, 'мг'],
    г: ['mass', 1000000n, 'г'],
    g: ['mass', 1000000n, 'г'],
    мл: ['volume', 1n, 'мл'],
    ml: ['volume', 1n, 'мл'],
    л: ['volume', 1000n, 'л'],
    l: ['volume', 1000n, 'л'],
    ме: ['international-units', 1n, 'МЕ'],
    iu: ['international-units', 1n, 'МЕ'],
    ед: ['units', 1n, 'ЕД'],
    u: ['units', 1n, 'ЕД'],
    '%': ['percent', 1n, '%'],
  };

function decimal(value: string): readonly [bigint, bigint] {
  const [whole = '', fraction = ''] = value.replace(',', '.').split('.');
  return [BigInt(whole + fraction), 10n ** BigInt(fraction.length)];
}

// These display denominators are powers of ten; do not round the source decimal.
function formatDecimal(numerator: bigint, denominator: bigint): string {
  const whole = numerator / denominator;
  const fraction = (numerator % denominator)
    .toString()
    .padStart(denominator.toString().length - 1, '0')
    .replace(/0+$/u, '');
  return fraction ? `${whole},${fraction}` : whole.toString();
}

function gcd(left: bigint, right: bigint): bigint {
  while (right) [left, right] = [right, left % right];
  return left;
}

function component(value: string): DoseComponent | null {
  // An unspecified percent could be mass/mass, volume/volume or mass/volume.
  // Only an explicitly mass/volume percentage can be equated to mg/mL.
  const volumePercent = /^(\d+(?:[.,]\d+)?)\s*%\s*\(?\s*[wm]\/v\s*\)?$/iu.exec(value);
  if (volumePercent) {
    const [n, d] = decimal(volumePercent[1] ?? '');
    return {
      dimension: 'mass/volume',
      numerator: n * 10000n,
      denominator: d,
      label: `${formatDecimal(n * 10n, d)} мг/мл`,
    };
  }

  const match =
    /^(\d+(?:[.,]\d+)?)\s*([\p{L}%]+)(?:\s*\/\s*(?:(\d+(?:[.,]\d+)?)\s*)?([\p{L}]+))?$/u.exec(
      value,
    );
  if (!match) return null;
  const [, amount = '', unit = '', denominatorAmount, denominatorUnit] = match;
  const base = units[unit.toLowerCase().replace('µ', 'μ')];
  if (!base) return null;
  const [rawNumerator, rawDenominator] = decimal(amount);
  let numerator = rawNumerator * base[1];
  let denominator = rawDenominator;
  let dimension = base[0];
  let label = `${formatDecimal(rawNumerator, rawDenominator)}${unit === '%' ? '' : ' '}${base[2]}`;

  if (denominatorUnit) {
    const divisor = units[denominatorUnit.toLowerCase().replace('µ', 'μ')];
    if (!divisor || !['mass', 'volume'].includes(divisor[0])) return null;
    const [n, d] = decimal(denominatorAmount ?? '1');
    if (n === 0n) return null;
    numerator *= d;
    denominator *= n * divisor[1];
    dimension += `/${divisor[0]}`;
    // Preserve the stated denominator (including e.g. 5 ml) on the label.
    label += `/${denominatorAmount ? `${denominatorAmount.replace('.', ',')} ` : ''}${divisor[2]}`;
  } else if (dimension === 'mass') {
    const [scale, displayUnit] =
      numerator >= 1000000n * denominator
        ? ([1000000n, 'г'] as const)
        : numerator >= 1000n * denominator
          ? ([1000n, 'мг'] as const)
          : ([1n, 'мкг'] as const);
    label = `${formatDecimal(numerator, denominator * scale)} ${displayUnit}`;
  }
  return { dimension, numerator, denominator, label };
}

function components(value: string): readonly DoseComponent[] | null {
  const parse = (text: string): readonly DoseComponent[] | null => {
    const parsed = text.split('+').map((part) => component(part.trim()));
    return parsed.every((part) => part !== null) ? parsed : null;
  };
  return parse(value) ?? parse(dropPlaceholderQuantity(value));
}

/** Exact physical-unit identity; unknown or ambiguous strengths retain their source meaning. */
export function normalizeDoseUnitKey(value: string | null): string {
  if (isUnstatedValue(value)) return '';
  const parsed = components(value ?? '');
  if (parsed)
    return parsed
      .map(({ dimension, numerator, denominator }) => {
        const divisor = gcd(numerator, denominator);
        return `${dimension}:${numerator / divisor}/${denominator / divisor}`;
      })
      .join('+');
  return `literal:${dropPlaceholderQuantity(value ?? '')
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/,/gu, '.')
    .replace(/(\d+)\.0+(?!\d)/gu, '$1')}`;
}

const collator = new Intl.Collator('ru', { numeric: true });

/** Compare like dimensions in base units, preserving the order of ingredients in combinations. */
export function compareDoseStrengths(left: string | null, right: string | null): number {
  const a = components(left ?? '');
  const b = components(right ?? '');
  if (a && b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const x = a[i];
      const y = b[i];
      if (!x || !y) break;
      if (x.dimension !== y.dimension) return collator.compare(x.dimension, y.dimension);
      const difference = x.numerator * y.denominator - y.numerator * x.denominator;
      if (difference !== 0n) return difference < 0n ? -1 : 1;
    }
    return a.length - b.length;
  }
  if (a || b) return a ? -1 : 1;
  return collator.compare(left ?? '', right ?? '');
}

/** A display-only strength list, with canonical Russian mass labels; source records stay intact. */
export function uniqueDoseStrengths(strengths: readonly string[]): readonly string[] {
  const labels = new Map<string, string>();
  for (const value of strengths) {
    const key = normalizeDoseUnitKey(value);
    if (!key || labels.has(key)) continue;
    const parsed = components(value);
    labels.set(
      key,
      parsed?.map((part) => part.label).join(' + ') ??
        dropPlaceholderQuantity(value)
          .trim()
          .replace(/(\d+)\.0+(?!\d)/gu, '$1')
          .replace(/(\d)\.(\d)/gu, '$1,$2')
          .replace(/(\d)(?=\p{L})/gu, '$1 '),
    );
  }
  return [...labels.values()].sort(compareDoseStrengths);
}
