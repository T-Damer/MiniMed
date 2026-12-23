import type { JSX } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';

export type MonitoringTab = 'timeline' | 'calendar' | 'trends';

/**
 * Shared monitoring mode switcher across Timeline, Calendar/Summary, and Trends so navigating to
 * «Тренды» keeps the same tab navigator visible at the top of the screen.
 */
export function MonitoringModeBar(props: {
  readonly active: MonitoringTab;
  readonly onSelect: (tab: MonitoringTab) => void;
}): JSX.Element {
  return (
    <div class="monitoring-mode-bar" role="tablist" aria-label="Режим мониторинга">
      <div class="monitoring-mode-bar__tabs">
        <button
          type="button"
          role="tab"
          aria-selected={props.active === 'timeline'}
          class="monitoring-mode-bar__tab"
          classList={{ 'monitoring-mode-bar__tab--active': props.active === 'timeline' }}
          data-testid="monitoring-tab-timeline"
          onClick={() => props.onSelect('timeline')}
        >
          <AppGlyph name="clock" class="monitoring-mode-bar__glyph" />
          <span>Таймлайн</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={props.active === 'calendar'}
          class="monitoring-mode-bar__tab"
          classList={{ 'monitoring-mode-bar__tab--active': props.active === 'calendar' }}
          data-testid="monitoring-tab-calendar"
          onClick={() => props.onSelect('calendar')}
        >
          <AppGlyph name="calendar" class="monitoring-mode-bar__glyph" />
          <span>Календарь и сводка</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={props.active === 'trends'}
          class="monitoring-mode-bar__tab"
          classList={{ 'monitoring-mode-bar__tab--active': props.active === 'trends' }}
          data-testid="monitoring-tab-trends"
          onClick={() => props.onSelect('trends')}
        >
          <AppGlyph name="chart-line" class="monitoring-mode-bar__glyph" />
          <span>Тренды</span>
        </button>
      </div>
    </div>
  );
}
