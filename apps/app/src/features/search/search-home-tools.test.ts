import { describe, expect, it } from 'vitest';

import { homeToolTiles } from '@/features/search/home-tools';
import {
  APP_FEATURE_AGE_SCOPE,
  APP_TOOL_IDS,
  type QuickTool,
  type QuickToolGroupId,
} from '@/features/search/quick-tools';

function tool(id: string, group?: QuickToolGroupId): QuickTool {
  return {
    id,
    title: id,
    kindLabel: 'Инструмент',
    icon: 'calculator',
    ageScope: APP_FEATURE_AGE_SCOPE,
    href: '#/calculators',
    ...(group ? { group } : {}),
  };
}

describe('homeToolTiles', () => {
  it('excludes notes, conversation, and ungrouped tools while preserving clinical tools', () => {
    const tools: readonly QuickTool[] = [
      tool(APP_TOOL_IDS.conversation, 'reception'),
      tool(APP_TOOL_IDS.notes, 'files'),
      tool(APP_TOOL_IDS.patients),
      tool(APP_TOOL_IDS.calculators, 'calculations'),
      tool(APP_TOOL_IDS.assessments, 'calculations'),
      tool(APP_TOOL_IDS.imaging, 'files'),
    ];

    expect(homeToolTiles(tools).map((entry) => entry.id)).toEqual([
      APP_TOOL_IDS.calculators,
      APP_TOOL_IDS.assessments,
      APP_TOOL_IDS.imaging,
    ]);
  });
});
