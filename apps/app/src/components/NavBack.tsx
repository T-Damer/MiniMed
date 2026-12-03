import { type JSX, splitProps } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';

import '@/components/NavBack.css';

export interface NavBackProps
  extends Pick<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-expanded' | 'title'> {
  readonly onClick: () => void;
  readonly 'aria-label': string;
  readonly class?: string;
  readonly icon?: JSX.Element;
}

export function NavBack(props: NavBackProps): JSX.Element {
  const [local, buttonProps] = splitProps(props, ['onClick', 'class', 'icon', 'aria-label']);
  const classes = (): string => `ui-nav-back ${local.class ?? 'knowledge-back-button'}`;

  return (
    <Button
      {...buttonProps}
      type="button"
      variant="icon"
      class={classes()}
      aria-label={local['aria-label']}
      onClick={local.onClick}
      icon={local.icon ?? <AppGlyph name="arrow-left" class="ui-nav-back__icon" />}
    />
  );
}
