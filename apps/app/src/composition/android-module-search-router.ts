import type { ModuleSearchRouter } from '@localmed/storage';
import { LocalMedDatabase } from '@localmed/storage-capacitor';

const ROUTING_TOKEN = /"[a-zа-яё0-9]+(?: [a-zа-яё0-9]+)*"\*?|\btitle\s*:|\b(?:AND|OR)\b|[()]/giu;

/** Relax positive FTS branches to what a pack-wide vocabulary can prove absent. */
export function moduleRoutingExpression(query: string): string | undefined {
  const parts: string[] = [];
  let offset = 0;
  let depth = 0;
  let needsOperand = true;
  let columnFilter = false;
  for (const match of query.matchAll(ROUTING_TOKEN)) {
    if (query.slice(offset, match.index).trim()) return undefined;
    const token = match[0];
    offset = match.index + token.length;
    if (token.endsWith(':') && needsOperand && !columnFilter && token.startsWith('title')) {
      columnFilter = true;
      continue;
    }
    if (token === '(' && needsOperand) depth += 1;
    else if (token === ')' && !needsOperand && depth) depth -= 1;
    else if ((token === 'AND' || token === 'OR') && !needsOperand) needsOperand = true;
    else if (token.startsWith('"') && needsOperand) needsOperand = false;
    else return undefined;
    columnFilter = false;
    if (token.startsWith('"')) {
      const prefix = token.endsWith('*');
      const terms = token.slice(1, prefix ? -2 : -1).split(' ');
      parts.push(
        `(${terms.map((term, index) => `"${term}"${prefix && index === terms.length - 1 ? '*' : ''}`).join(' AND ')})`,
      );
    } else {
      parts.push(token);
    }
  }
  return !needsOperand && depth === 0 && !query.slice(offset).trim() ? parts.join(' ') : undefined;
}

let coverage: Promise<readonly string[] | undefined> | undefined;

export const routeAndroidModuleSearch: ModuleSearchRouter = async (query) => {
  const match = moduleRoutingExpression(query);
  if (!match) return undefined;
  coverage ??= LocalMedDatabase.openModuleSearchRouter?.().then(
    ({ covered }) => covered,
    () => {
      console.warn('Packaged module search router unavailable.');
      return undefined;
    },
  );
  const covered = await coverage;
  if (!covered?.length) return undefined;
  try {
    const result = await LocalMedDatabase.routeModuleSearch?.({ match, fragmentMatch: query });
    if (!result) return undefined;
    const matches = new Set(result.matches);
    return new Set(covered.filter((checksum) => !matches.has(checksum)));
  } catch {
    console.warn('Packaged module search routing failed.');
    return undefined;
  }
};
