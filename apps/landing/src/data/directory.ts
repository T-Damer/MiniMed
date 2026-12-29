import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import core from '@application/public/content/core-report.json';
import editions from '@catalog/catalog.clinical-editions.json';
import catalog from '@catalog/catalog.preview.json';
import shell from '@catalog/catalog.shell.json';
import { currentRecommendations, pluralRu } from '@landing/data/catalog-facts';

// Pages fetches the verified companion before building. A source-only checkout has no briefs.
function briefingCount() {
  const file = resolve('../app/public/content/kr-briefings.json.gz');
  if (!existsSync(file)) return null;
  const pack: unknown = JSON.parse(gunzipSync(readFileSync(file)).toString());
  if (!pack || typeof pack !== 'object' || !('briefings' in pack) || !Array.isArray(pack.briefings))
    throw new Error('Invalid clinical briefing pack');
  return pack.briefings.length;
}

const current = currentRecommendations(catalog.modules, editions);
export const specialties = catalog.categories
  .filter((c) => c.id !== 'minimed.clinical.other.ru')
  .map((c) => {
    const items = current.filter((m) => m.tags.includes(c.id));
    return {
      id: c.id,
      title: c.title,
      count: items.length,
      examples: items
        .toSorted((a, b) => a.title.length - b.title.length)
        .slice(0, 3)
        .map((m) => m.title),
    };
  })
  .sort((a, b) => a.title.localeCompare(b.title, 'ru'));

const briefs = briefingCount();
const calculators = shell.tools.filter((entry) => entry.tool.kind === 'calculator').length;
function fact(count: number, one: string, few: string, many: string) {
  return { value: count.toLocaleString('ru-RU'), label: pluralRu(count, one, few, many) };
}
export const figures = [
  fact(
    core.documents,
    'документ в основной базе',
    'документа в основной базе',
    'документов в основной базе',
  ),
  briefs === null
    ? fact(current.length, 'модуль КР', 'модуля КР', 'модулей КР')
    : fact(briefs, 'бриф по КР', 'брифа по КР', 'брифов по КР'),
  fact(specialties.length, 'специальность', 'специальности', 'специальностей'),
  fact(
    shell.tools.length,
    'инструмент в модулях',
    'инструмента в модулях',
    'инструментов в модулях',
  ),
  fact(calculators, 'калькулятор', 'калькулятора', 'калькуляторов'),
];
