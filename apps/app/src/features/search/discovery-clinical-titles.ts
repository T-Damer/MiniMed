import type { ContentModuleCatalog, MedicalDocumentSummary } from '@localmed/contracts';
import { levenshteinDistance, searchSubjectText } from '@localmed/search-lexical';

import { readInstalledModuleDocument } from '@/composition/create-browser-core';
import { prioritizeInstalledModuleRead } from '@/features/modules/browser-module-runtime';
import { loadModuleCatalog } from '@/features/modules/module-catalog-state';
import type {
  ClinicalAspectAudience,
  ParsedClinicalAspectQuery,
} from '@/features/search/clinical-aspect-query';

const AUDIENCE_SUFFIX = / у (детей|взрослых)$/u;
const CLINICAL_TITLE_LIMIT = 4;

export function clinicalTitleCandidates(catalog: ContentModuleCatalog, query: string) {
  const fullTitle = searchSubjectText(query);
  const suffix = fullTitle.match(AUDIENCE_SUFFIX)?.[1];
  const subject = fullTitle.replace(AUDIENCE_SUFFIX, '');
  const audience = suffix === 'детей' ? 'дети' : 'взрослые';
  return catalog.modules
    .flatMap((module) => {
      if (module.kind !== 'clinical') return [];
      const title = searchSubjectText(module.title);
      if (title !== fullTitle && title !== subject) return [];
      if (
        title !== fullTitle &&
        module.populations.length > 0 &&
        !module.populations.some((population) => population.toLowerCase() === audience)
      ) {
        return [];
      }
      return module.documents
        .filter((document) => document.status === 'active')
        .map((document) => ({ module, id: document.documentId, exact: title === fullTitle }));
    })
    .toSorted((left, right) => Number(right.exact) - Number(left.exact))
    .slice(0, CLINICAL_TITLE_LIMIT);
}

/** Read only the verified headers of clinical recommendations whose titles name the query. */
export async function readDiscoveryClinicalTitles(
  query: string,
  isCurrent: () => boolean,
): Promise<readonly MedicalDocumentSummary[]> {
  const catalog = await loadModuleCatalog();
  if (!isCurrent()) return [];
  const candidates = clinicalTitleCandidates(
    catalog,
    clinicalTopicTarget(catalog, query)?.query ?? query,
  );
  if (candidates.length === 0) return [];
  return prioritizeInstalledModuleRead(async () => {
    const results = await Promise.all(
      candidates.map(async ({ module, id }) => {
        try {
          return await readInstalledModuleDocument(module, id, true);
        } catch (cause) {
          console.warn('An installed clinical title could not be opened early.', cause);
          return undefined;
        }
      }),
    );
    return [
      ...new Map(results.flatMap((result) => (result ? [[result.id, result]] : []))).values(),
    ];
  });
}

/** Only an unambiguous topic can replace a full-library aspect scan. */
export function clinicalSectionTarget(
  catalog: ContentModuleCatalog,
  aspect: ParsedClinicalAspectQuery,
) {
  const section = aspect.preferredSectionType;
  if (!section || aspect.aspect === 'antibiotics') return undefined;
  const topic = clinicalTopicTarget(catalog, aspect.searchQuery, aspect.audience);
  return topic ? { ...topic, section } : undefined;
}

export function clinicalTopicTarget(
  catalog: ContentModuleCatalog,
  words: string,
  population?: ClinicalAspectAudience,
) {
  const topic = searchSubjectText(words);
  const audience = population === 'children' ? 'дети' : 'взрослые';
  const matches = new Map<string, string[]>();
  for (const module of catalog.modules) {
    if (module.kind !== 'clinical') continue;
    if (
      population &&
      module.populations.length &&
      !module.populations.some((value) => value.toLowerCase() === audience)
    )
      continue;
    const title = searchSubjectText(module.title).replace(AUDIENCE_SUFFIX, '');
    if (topic !== title && (topic.length < 7 || levenshteinDistance(topic, title, 1) > 1)) continue;
    const ids = module.documents
      .filter((doc) => doc.status === 'active')
      .map((doc) => doc.documentId);
    if (ids.length) matches.set(title, [...(matches.get(title) ?? []), ...ids]);
  }
  const query = matches.has(topic)
    ? topic
    : matches.size === 1
      ? matches.keys().next().value
      : undefined;
  if (!query) return undefined;
  const documentIds = matches.get(query);
  return documentIds?.length ? { query, documentIds } : undefined;
}
