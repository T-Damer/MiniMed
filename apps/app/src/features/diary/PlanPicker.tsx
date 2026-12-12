import { createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { SheetPopover } from '@/components/SheetPopover';
import { pediatricPlans } from '@/features/diary/pediatric-plans';
import { planPresets, type QuickPlan } from '@/features/diary/quick-plan';

export function PlanPicker(props: {
  templates: readonly QuickPlan[];
  pediatric: boolean;
  onSelect: (plan: QuickPlan, options: readonly string[]) => void;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const item = (plan: QuickPlan, label = plan.title) => (
    <Button
      type="button"
      class="plan-picker__item"
      variant="quiet"
      onClick={() => {
        props.onSelect(plan, pediatricPlans.find((p) => p === plan)?.options ?? []);
        setOpen(false);
      }}
    >
      {label}
    </Button>
  );
  return (
    <SheetPopover
      open={open()}
      onOpenChange={setOpen}
      title="Шаблоны назначений"
      triggerLabel="Выбрать шаблон"
      triggerClass="plan-picker__trigger"
      contentClass="plan-picker"
      placement="bottom-start"
      alwaysPopover
      trigger={
        <>
          Выбрать шаблон
          <AppGlyph name="caret-down" class="plan-picker__icon" />
        </>
      }
    >
      <Show when={props.templates.length}>
        <details class="plan-picker__group">
          <summary class="plan-picker__summary">Мои шаблоны</summary>
          <For each={props.templates}>{(plan) => item(plan)}</For>
        </details>
      </Show>
      <details class="plan-picker__group" open={props.pediatric}>
        <summary class="plan-picker__summary">Педиатрия</summary>
        <details class="plan-picker__group">
          <summary class="plan-picker__summary">ОРВИ</summary>
          <For each={pediatricPlans.filter((p) => p.group === 'ОРВИ')}>
            {(plan) => item(plan, plan.variant)}
          </For>
        </details>
        <For each={pediatricPlans.filter((p) => p.group !== 'ОРВИ')}>{(plan) => item(plan)}</For>
        {item(planPresets[0])}
      </details>
      {item(planPresets[1])}
    </SheetPopover>
  );
}
