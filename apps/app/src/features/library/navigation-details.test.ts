import { type MedicalDocumentSummary, ok } from '@localmed/contracts';
import { expect, it, vi } from 'vitest';
import {
  buildDocumentLinkPhrases,
  createDocumentLinkMatcher,
  documentLinkMatcherFor,
  prepareDocumentLinkMatcher,
} from '@/features/library/document-medication-links';
import {
  loadClinicalMedicationLinks,
  readLinkDefinition,
} from '@/features/library/navigation-details';

function row(
  id: string,
  title: string,
  metadata: Record<string, unknown> = {},
): MedicalDocumentSummary {
  return {
    id,
    title,
    shortTitle: null,
    versionId: id + '@1',
    versionLabel: '1',
    effectiveFrom: null,
    status: 'active',
    sourceType: 'core_catalog_pointer',
    specialties: [],
    metadata,
  };
}

it('resolves only displayed definitions and preserves the original anchor after prefix cache eviction', async () => {
  const source = row('source', 'Источник');
  const reference = {
    sourceDocumentId: source.id,
    sourceAnchor: 'section#7',
    sourceSectionTitle: 'Термины',
  };
  const pointer = row('pointer', 'Первый термин', {
    definitionLink: reference,
    navigationAliases: ['Особое название', 'Термин'],
  });
  const docs = [
    pointer,
    source,
    ...Array.from({ length: 300 }, (_, i) => row(String(i), String(i + 100) + ' название')),
  ];
  const getDocumentSummary = vi.fn(async () =>
    ok({ ...pointer, metadata: { canonicalDefinition: { ...reference, text: 'Точная цитата.' } } }),
  );
  const core = {
    getDocumentSummary,
    getDocument: async (): Promise<never> => {
      throw new Error('Unexpected full read');
    },
  };
  await prepareDocumentLinkMatcher(docs);
  const matcher = documentLinkMatcherFor(docs);
  const before = matcher.segment('Особое название');
  for (const doc of docs) matcher.segment(doc.title);
  expect(matcher.segment('Особое название')).toEqual(before);
  expect(getDocumentSummary).not.toHaveBeenCalled();
  const link = before[0];
  if (link?.kind !== 'link' || !link.preview) throw new Error('Expected a deferred preview');
  expect(link.preview.source).toMatchObject({ documentId: source.id, anchor: 'section#7' });
  expect(await readLinkDefinition(core, link.preview.definition)).toBe('Точная цитата.');
  expect(getDocumentSummary).toHaveBeenCalledWith(pointer.id);
  expect(
    await readLinkDefinition(
      {
        ...core,
        getDocumentSummary: async () =>
          ok({
            ...pointer,
            versionId: '2',
            metadata: { canonicalDefinition: { text: 'Другая редакция' } },
          }),
      },
      link.preview.definition,
    ),
  ).toBeUndefined();
});

it('keeps longest matches, case rules, pointer targets and alternative meanings across buckets', () => {
  const docs = [
    row('a', 'Первое значение', {
      targetDocumentId: 'target',
      navigationAliases: ['ВАШ', 'Общее имя', 'Первое  слово'],
    }),
    row('target', 'Полный текст'),
    row('b', 'Второе значение', { navigationAliases: ['Общее имя', 'Общее имя и ещё'] }),
    row('c', 'Третье значение', { navigationAliases: ['ВАШ'] }),
  ];
  const reference = createDocumentLinkMatcher(buildDocumentLinkPhrases(docs));
  for (const text of [
    'Ваш ВАШ',
    'Общее имя и ещё',
    'Общее имя',
    'Первое слово',
    'Первое значение Полный текст',
  ]) {
    expect(documentLinkMatcherFor(docs).segment(text)).toEqual(reference.segment(text));
  }
});

it('fetches quotations only for the requested medication and shares the parser with full packs', async () => {
  const relation = {
    relationId: 'rel',
    predicate: 'recommended-for',
    relationStatus: 'guideline',
    reviewStatus: 'proposed',
    inn: 'Пример',
    mnnDocumentId: 'mnn',
    targetDocumentId: 'target',
    evidenceQuote: 'Цитата',
    sourceAnchor: 'chunk-7',
  };
  const pointer = row('clinical', 'Заголовок', {
    contentMode: 'module-pointer',
    catalogFamily: 'clinical',
    targetDocumentId: 'target',
    clinicalMedicationLinks: [relation],
  });
  const lookup = row(pointer.id, pointer.title, {
    catalogFamily: 'clinical',
    linkedMedicationIds: ['mnn'],
  });
  const core = {
    getDocumentSummary: vi.fn(async () => ok(pointer)),
    getDocument: async (): Promise<never> => {
      throw new Error('Unexpected full read');
    },
  };
  const expected = await loadClinicalMedicationLinks(core, [pointer], 'mnn');
  expect(expected[0]).toMatchObject({ sourceAnchor: 'chunk-7', evidenceQuote: 'Цитата' });
  expect(
    await loadClinicalMedicationLinks(
      core,
      [
        lookup,
        row('unrelated', 'Другая', { catalogFamily: 'clinical', linkedMedicationIds: ['other'] }),
      ],
      'mnn',
    ),
  ).toEqual(expected);
  expect(core.getDocumentSummary).toHaveBeenCalledTimes(1);
  expect(core.getDocumentSummary).toHaveBeenCalledWith(pointer.id);
});
