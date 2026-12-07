import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { ClinicalGlyph } from '@/components/ClinicalGlyph';
import { SPECIALTY_PROFILES, specialtySelectionCountLabel } from '@/state/specialty-profiles';

import './specialty-profile-picker.css';

export interface SpecialtyProfilePickerProps {
  readonly selected: readonly string[];
  readonly onChange: (next: readonly string[]) => void;
  /** Compact variant fits inside the onboarding intro/skip dialog with bounded list scroll. */
  readonly compact?: boolean;
  /** Show an inline filter input above the list (useful when scanning all 20 specialties). */
  readonly searchable?: boolean;
  readonly testId?: string;
}

/**
 * Multi-select clinical specialty picker shared by Onboarding (normal + skip prompt),
 * Settings («Врач и организация»), and the Home quick-profile sheet.
 */
export function SpecialtyProfilePicker(props: SpecialtyProfilePickerProps): JSX.Element {
  const [filter, setFilter] = createSignal('');
  const selectedSet = createMemo(() => new Set(props.selected));

  const visibleProfiles = createMemo(() => {
    const query = filter().trim().toLocaleLowerCase('ru');
    if (!query) return SPECIALTY_PROFILES;
    return SPECIALTY_PROFILES.filter(
      (profile) =>
        profile.title.toLocaleLowerCase('ru').includes(query) ||
        profile.shortTitle.toLocaleLowerCase('ru').includes(query),
    );
  });

  const toggle = (profileId: string): void => {
    const current = props.selected;
    if (current.includes(profileId)) {
      props.onChange(current.filter((id) => id !== profileId));
      return;
    }
    props.onChange([...current, profileId]);
  };

  return (
    <div
      class="specialty-picker"
      classList={{ 'specialty-picker--compact': props.compact ?? false }}
      data-testid={props.testId ?? 'specialty-profile-picker'}
    >
      <Show when={props.searchable ?? true}>
        <div class="specialty-picker__search">
          <AppGlyph name="search" class="specialty-picker__search-icon" />
          <input
            type="search"
            class="specialty-picker__search-input"
            value={filter()}
            placeholder="Найти специальность…"
            aria-label="Найти специальность"
            onInput={(event) => setFilter(event.currentTarget.value)}
          />
          <Show when={filter().length > 0}>
            <button
              type="button"
              class="specialty-picker__search-clear"
              aria-label="Очистить поиск специальностей"
              onClick={() => setFilter('')}
            >
              <AppGlyph name="close" class="specialty-picker__search-clear-icon" />
            </button>
          </Show>
        </div>
      </Show>

      <div class="specialty-picker__summary-row">
        <span class="specialty-picker__summary" role="status">
          {props.selected.length > 0
            ? `Выбрано: ${specialtySelectionCountLabel(props.selected.length)}`
            : 'Показаны все направления медицины'}
        </span>
        <Show when={props.selected.length > 0}>
          <button
            type="button"
            class="specialty-picker__reset"
            data-testid="specialty-picker-reset"
            onClick={() => props.onChange([])}
          >
            Сбросить
          </button>
        </Show>
      </div>

      <ul class="specialty-picker__list" aria-label="Специальности врача">
        <For each={visibleProfiles()}>
          {(profile) => {
            const active = () => selectedSet().has(profile.id);
            return (
              <li class="specialty-picker__item">
                <button
                  type="button"
                  class="specialty-picker__option"
                  classList={{ 'specialty-picker__option--selected': active() }}
                  aria-pressed={active()}
                  data-testid={`specialty-option-${profile.id}`}
                  onClick={() => toggle(profile.id)}
                >
                  <span
                    class={`specialty-picker__icon-frame specialty-picker__icon-frame--${profile.tone}`}
                    aria-hidden="true"
                  >
                    <ClinicalGlyph name={profile.glyph} class="specialty-picker__glyph" />
                  </span>
                  <span class="specialty-picker__label">{profile.shortTitle}</span>
                  <span class="specialty-picker__check" aria-hidden="true">
                    <Show when={active()}>
                      <AppGlyph name="check" class="specialty-picker__check-icon" />
                    </Show>
                  </span>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={visibleProfiles().length === 0}>
        <p class="specialty-picker__empty">Подходящая специальность не найдена.</p>
      </Show>
    </div>
  );
}
