import { type JSX, Show, splitProps } from 'solid-js';

import '@/components/Button.css';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'icon';

export interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Replace the face with progress without changing its size or accessible name. */
  readonly pending?: boolean;
  readonly variant?: ButtonVariant;
  readonly icon?: JSX.Element;
}

export function Button(props: ButtonProps): JSX.Element {
  const [local, button] = splitProps(props, [
    'disabled',
    'aria-busy',
    'pending',
    'variant',
    'icon',
    'class',
    'children',
  ]);
  const variant = (): ButtonVariant => local.variant ?? 'secondary';

  return (
    <button
      {...button}
      disabled={local.pending || local.disabled}
      aria-busy={local.pending || local['aria-busy']}
      class={`ui-button ui-button--${variant()}${local.pending ? ' ui-button--pending' : ''} ${local.class ?? ''}`.trim()}
    >
      <Show when={local.pending}>
        <span class="ui-button__spinner" aria-hidden="true" />
      </Show>
      <Show when={local.icon}>
        {(icon) => (
          <span
            class="ui-button__icon"
            classList={{ 'ui-button__content--pending': local.pending }}
          >
            {icon()}
          </span>
        )}
      </Show>
      <Show when={variant() !== 'icon' && local.children != null}>
        <span class="ui-button__label" classList={{ 'ui-button__content--pending': local.pending }}>
          {local.children}
        </span>
      </Show>
    </button>
  );
}
