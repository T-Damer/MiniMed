import { APP_TOOL_IDS, type QuickTool } from '@/features/search/quick-tools';

const EXCLUDED_FROM_HOME_TOOLS: ReadonlySet<string> = new Set([
  APP_TOOL_IDS.conversation,
  APP_TOOL_IDS.notes,
  APP_TOOL_IDS.patients,
]);

/** Selects the visible tool tiles for the idle Home grid (notes/dictation live in the split tile above). */
export function homeToolTiles(tools: readonly QuickTool[]): readonly QuickTool[] {
  return tools.filter((tool) => tool.group !== undefined && !EXCLUDED_FROM_HOME_TOOLS.has(tool.id));
}
