import { describe, expect, it } from 'vitest';
import {
  extractReferencedSectionNumber,
  findKrSchemeSection,
  type KrSchemeDocumentSection,
  resolveCarePathReferencedExcerpts,
  resolveKrSchemeSourceContent,
} from '@/features/clinical/kr-scheme-resolve';

const MOCK_SECTIONS: readonly KrSchemeDocumentSection[] = [
  {
    anchor: 'sec-1-6',
    title: '1.6 Клиническая картина заболевания или состояния (группы заболеваний или состояний)',
    chunks: [
      {
        originalText:
          'Общие диагностические критерии шизофрении (МКБ-10 F20):\n\n' +
          'G1. Как минимум один из признаков группы (1) или два признака группы (2) в течение 1 месяца.\n\n' +
          'G2. Исключены органические заболевания мозга и интоксикация.',
      },
    ],
  },
  {
    anchor: 'sec-2',
    title: '2. Диагностика заболевания или состояния (группы заболеваний или состояний)',
    chunks: [
      {
        originalText:
          'Критерии установления диагноза:\n\n' +
          'F20.0-F20.3 Общие критерии параноидной, гебефренической, кататонической и недифференцированной шизофрении.\n\n' +
          'G1. Наличие характерных психотических симптомов не менее 1 месяца.',
      },
    ],
  },
];

describe('kr-scheme-resolve', () => {
  it('matches shortened briefing section titles to full Minzdrav section headings', () => {
    expect(findKrSchemeSection(MOCK_SECTIONS, '2. Диагностика')?.anchor).toBe('sec-2');
    expect(findKrSchemeSection(MOCK_SECTIONS, '1.6')?.anchor).toBe('sec-1-6');
  });

  it('extracts cross-referenced section numbers from criteria pointers', () => {
    expect(
      extractReferencedSectionNumber(
        'Критерии установления диагноза/состояния: общие критерии изложены в разделе 1.6 настоящих клинических рекомендаций.',
      ),
    ).toBe('1.6');
  });

  it('expands diagnostic criteria cross-references inline from live document sections', () => {
    const resolved = resolveKrSchemeSourceContent(
      {
        sectionId: 'doc_diag_2',
        stage: 'diagnostics',
        sourceTitle: '2. Диагностика',
        points: [
          {
            text: 'Критерии установления диагноза: изложены в разделе 1.6 настоящих клинических рекомендаций.',
            quote:
              'Критерии установления диагноза: изложены в разделе 1.6 настоящих клинических рекомендаций.',
          },
        ],
        paragraphs: [
          'Критерии установления диагноза: изложены в разделе 1.6 настоящих клинических рекомендаций.',
        ],
      },
      MOCK_SECTIONS,
      new Set([
        'критерии установления диагноза изложены в разделе 1 6 настоящих клинических рекомендаций',
      ]),
    );

    expect(resolved.defaultExpanded).toBe(true);
    expect(resolved.anchor).toBe('sec-1-6');
    expect(resolved.excerpts.some((line) => line.includes('G1.'))).toBe(true);
    expect(resolved.excerpts.some((line) => line.includes('G2.'))).toBe(true);
  });

  it('expands heading-only diagnostic criteria stubs from the own section chunks', () => {
    const resolved = resolveKrSchemeSourceContent(
      {
        sectionId: 'doc_diag_2',
        stage: 'diagnostics',
        sourceTitle: '2. Диагностика',
        paragraphs: [
          'Критерии установления диагноза',
          'F20.0-F20.3 Общие критерии:',
          'G2. Критерии исключения:',
        ],
      },
      MOCK_SECTIONS,
      new Set(),
    );

    expect(resolved.defaultExpanded).toBe(true);
    expect(resolved.anchor).toBe('sec-2');
    expect(resolved.excerpts.some((line) => line.includes('не менее 1 месяца'))).toBe(true);
  });

  it('resolves referenced criteria paragraphs for KrCarePath statements', () => {
    const extra = resolveCarePathReferencedExcerpts(
      'Критерии установления диагноза: общие критерии изложены в разделе 1.6 настоящих КР.',
      MOCK_SECTIONS,
    );
    expect(extra?.targetTitle).toContain('1.6');
    expect(extra?.paragraphs.length).toBeGreaterThanOrEqual(2);
  });
});
