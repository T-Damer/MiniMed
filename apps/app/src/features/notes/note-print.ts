import katexCss from 'katex/dist/katex.css?inline';

import { escapePrintHtml } from '@/features/library/user-document-reader-helpers';

export function buildNotePrintHtml(
  title: string,
  date: string | undefined,
  contentHtml: string,
  templatePrint = false,
): string {
  const normalizedTitle = title.trim();
  const normalizedDate = date?.trim() ?? '';
  const heading = normalizedTitle
    ? `<h1 class="note-print__title">${escapePrintHtml(normalizedTitle)}</h1>`
    : '';
  const dateMarkup = normalizedDate
    ? `<p class="note-print__date">${escapePrintHtml(normalizedDate)}</p>`
    : '';

  const brand = templatePrint ? '' : '<div class="note-print__brand">MiniMed</div>';
  const header =
    brand || heading || dateMarkup
      ? `<header class="note-print__header${templatePrint ? ' note-print__header--template' : ''}">${brand}${heading}${dateMarkup}</header>`
      : '';

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(normalizedTitle || 'Заметка')}</title>
  <style>
    :root {
      --note-print-title-font: Georgia, "Times New Roman", Times, serif;
      --note-print-body-font: Arial, Helvetica, sans-serif;
    }
    @page { size: A4; margin: ${templatePrint ? '10mm' : '18mm'}; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #1f2422;
      background: #fff;
      font-family: var(--note-print-body-font);
      font-size: 14px;
      line-height: 1.55;
    }
    .note-print__article { margin: 0 auto; }
    .note-print__header {
      margin: 0 0 16px;
      padding-bottom: 9px;
      border-bottom: 1px solid #d4dbd7;
      break-after: avoid;
    }
    .note-print__header--template { padding: 0; border: 0; margin-bottom: 10px; }
    .note-print__brand {
      margin-bottom: 7px;
      color: #526b61;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .note-print__title {
      margin: 0 0 0.25rem;
      font-family: var(--note-print-title-font);
      font-size: 21px;
      font-weight: 700;
      line-height: 1.2;
    }
    .note-print__date { margin: 0; color: #666; font-size: 12px; }
    .note-print__content :is(h1, h2, h3, h4, h5, h6), .note-print__heading {
      margin: 1.1em 0 0.4em;
      font-family: var(--note-print-title-font);
      line-height: 1.3;
      break-after: avoid;
    }
    .note-print__content h1 { font-size: 17px; }
    .note-print__content h2 { font-size: 15px; }
    .note-print__content h3 { font-size: 13.5px; }
    .note-print__content :is(h4, h5, h6) { font-size: 13px; }
    .note-print__content p { margin: 0 0 0.65em; orphans: 3; widows: 3; }
    .note-print__content :is(ul, ol) { margin: 0.5em 0 0.8em; padding-left: 1.6em; }
    .note-print__content li { margin: 0.15em 0; }
    .note-print__content blockquote, .note-print__blockquote {
      margin: 0.75em 0;
      padding: 0.25em 0.8em;
      border-left: 2px solid #a6b8ae;
      color: #44544d;
      break-inside: avoid;
    }
    .note-print__content pre, .note-print__pre {
      padding: 0.65em 0.8em;
      border: 1px solid #d4dbd7;
      background: #f6f7f6;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      break-inside: avoid;
    }
    .note-print__content code, .note-print__code {
      font-family: "SFMono-Regular", Consolas, monospace;
      font-size: 0.88em;
      overflow-wrap: anywhere;
    }
    .note-print__content table, .note-print__table {
      width: 100%;
      margin: 0.75em 0;
      border-collapse: collapse;
      break-inside: avoid;
    }
    .note-print__content :is(th, td), .note-print__table-cell {
      padding: 0.4em 0.55em;
      border: 1px solid #cbd4ce;
      text-align: left;
      vertical-align: top;
    }
    .note-print__content th { background: #f2f5f3; font-weight: 600; }
    .note-print__content img, .note-print__image { max-width: 100%; height: auto; }
    .note-print__content hr, .note-print__rule { border: 0; border-top: 1px solid #cbd4ce; }
    .note-print__plain { white-space: pre-wrap; overflow-wrap: anywhere; }
    ${katexCss}
    .katex { font-size: 1em; }
    .katex-display { margin: 0.8em 0; break-inside: avoid; }
  </style>
</head>
<body>
  <article class="note-print__article">
    ${header}
    <div class="note-print__content">${contentHtml}</div>
  </article>
</body>
</html>`;
}
