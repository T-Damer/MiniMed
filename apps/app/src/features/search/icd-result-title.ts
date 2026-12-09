import type { SearchDocumentDescriptor } from '@localmed/contracts';
import { lightStemRussian } from '@localmed/search-lexical';
import { displayDocumentTitle } from '@/features/library/document-display';

export function icdRubricCode(
  document: Pick<SearchDocumentDescriptor, 'sourceType' | 'metadata'> | undefined,
): string | undefined {
  const metadata = document?.metadata;
  const code = metadata?.['mkbCode'];
  return (document?.sourceType === 'rls_mkb_reference' ||
    metadata?.['sourceType'] === 'rls_mkb_reference') &&
    typeof code === 'string'
    ? code
    : undefined;
}

export function icdParentCode(
  document: Pick<SearchDocumentDescriptor, 'sourceType' | 'metadata'> | undefined,
): string | undefined {
  const code = icdRubricCode(document);
  return code?.match(/^([A-Z]\d{2})\.[A-Z0-9]+$/iu)?.[1];
}

/** Display the source's leaf in its immediate rubric context, without changing its source title. */
export function icdResultTitle(
  title: string,
  document: Pick<SearchDocumentDescriptor, 'sourceType' | 'metadata'> | undefined,
  rubricTitle?: string,
): string {
  const metadata = document?.metadata;
  const code = icdRubricCode(document);
  const parentCode = icdParentCode(document);
  if (!code || !parentCode) return title;
  const path = metadata?.['classificationPath'];
  const parent = Array.isArray(path)
    ? path.find(
        (node: unknown) =>
          node && typeof node === 'object' && 'code' in node && node.code === parentCode,
      )
    : undefined;
  const parentTitle =
    parent && typeof parent === 'object' && 'title' in parent
      ? parent.title
      : metadata?.['classificationParentTitle'];
  const heading = (
    typeof parentTitle === 'string' && parentTitle.trim() ? parentTitle : rubricTitle
  )
    ?.replace(new RegExp(`^${parentCode}\\s+`, 'iu'), '')
    .trim()
    .replace(/,\s*МКБ-10$/iu, '');
  if (!heading) return title;
  const leaf = (title.startsWith(code) ? title.slice(code.length) : title)
    .trim()
    .replace(/,\s*МКБ-10$/iu, '');
  if (!leaf) return title;
  const stem = (word: string) => lightStemRussian(word.toLocaleLowerCase('ru'));
  const head = heading.match(/^\p{L}+/u)?.[0];
  const leafHead = leaf.match(/^\p{L}+/u)?.[0];
  if (head && leafHead && stem(head) === stem(leafHead)) return title;
  // Poisoning subcategories name the substance in the instrumental case. The rubric's head
  // explicitly supplies the missing event, without repeating its long list of drug classes.
  if (head === 'Отравление' && /^T(?:3[6-9]|4\d|50)\./iu.test(code)) {
    return `${code} ${head}: ${leaf.charAt(0).toLocaleLowerCase('ru')}${leaf.slice(1)}`;
  }
  return `${code} ${heading} — ${leaf}`;
}

export function searchTitleForDocument(document: SearchDocumentDescriptor): string {
  if (
    document.sourceType === 'rls_mkb_reference' ||
    document.metadata?.['sourceType'] === 'rls_mkb_reference'
  ) {
    return icdResultTitle(document.shortTitle ?? document.title, document);
  }
  return displayDocumentTitle(document);
}
