import { createSignal, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { OverlayDialog } from '@/components/OverlayDialog';
import type { Profile } from '@/features/antimicrobial-spectrum/directory';
import { photographs } from '@/features/antimicrobial-spectrum/photographs';

const media = import.meta.glob<string>('./micrographs/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
export function MicrobePortrait(props: {
  readonly name: string;
  readonly profile: Profile;
  readonly small?: boolean;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const label = () => photographs[props.profile.photo].title;
  const illustration = () => (
    <img
      class="microbe__image"
      loading={props.small ? 'lazy' : 'eager'}
      alt={props.small ? '' : label()}
      src={media[`./micrographs/${props.profile.photo}.webp`]}
    />
  );
  return (
    <Show
      when={!props.small}
      fallback={
        <span class="microbe__thumb" aria-hidden="true">
          {illustration()}
        </span>
      }
    >
      <button
        type="button"
        class="microbe__photo"
        aria-label={`Увеличить · ${props.name} · ${label()}`}
        onClick={() => setOpen(true)}
      >
        {illustration()}
        <span class="microbe__enlarge" aria-hidden="true">
          <AppGlyph class="microbe__lens" name="magnifying-glass-plus" />
        </span>
      </button>
      <OverlayDialog
        title={props.name}
        subtitle={label()}
        open={open()}
        onClose={() => setOpen(false)}
      >
        <div class="microbe__zoom">{illustration()}</div>
      </OverlayDialog>
    </Show>
  );
}
