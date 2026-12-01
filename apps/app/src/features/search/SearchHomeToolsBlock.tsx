import { createMemo, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { homeToolTiles } from '@/features/search/home-tools';
import { openQuickTool, type QuickTool } from '@/features/search/quick-tools';

import './search-home-tools.css';

/**
 * Compact tool grid shown on the empty Home screen under the search bar and split note tile.
 * Hides automatically whenever the doctor starts searching or enters a knowledge-base section.
 */
export function SearchHomeToolsBlock(props: { readonly tools: readonly QuickTool[] }): JSX.Element {
  const tiles = createMemo(() => homeToolTiles(props.tools));

  return (
    <Show when={tiles().length > 0}>
      <section class="search-home-tools" aria-labelledby="search-home-tools-title">
        <h2 class="search-home-tools__title" id="search-home-tools-title">
          Инструменты
        </h2>
        <ul class="search-home-tools__grid">
          <For each={tiles()}>
            {(tool) => (
              <li class="search-home-tools__item">
                <button
                  type="button"
                  class="search-home-tools__card"
                  disabled={Boolean(tool.unavailableReason)}
                  title={tool.unavailableReason ?? tool.kindLabel}
                  onClick={() => openQuickTool(tool)}
                >
                  <span class="search-home-tools__icon-frame" aria-hidden="true">
                    <AppGlyph name={tool.icon} class="search-home-tools__icon" />
                  </span>
                  <span class="search-home-tools__copy">
                    <span class="search-home-tools__name">{tool.title}</span>
                    <span class="search-home-tools__hint">
                      {tool.unavailableReason ?? tool.kindLabel}
                    </span>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
