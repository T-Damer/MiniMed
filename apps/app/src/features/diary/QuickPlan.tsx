import type { MedicalCore } from '@localmed/contracts';
import QRCode from 'qrcode';
import { createSignal, For, Index, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { SkeletonLines } from '@/components/SkeletonLines';
import { TextField } from '@/components/TextField';
import { diaryInvitationLink } from '@/features/diary/diary-codec';
import { diaryPageUrl } from '@/features/diary/diary-links';
import { PlanCodeOffer } from '@/features/diary/PlanCodeOffer';
import { PlanPicker } from '@/features/diary/PlanPicker';
import {
  doseForPlan,
  issueQuickPlan,
  newDrug,
  type QuickPlan as Plan,
  type QuickDrug,
  readQuickTemplates,
  storeQuickTemplate,
} from '@/features/diary/quick-plan';
import { DoseCard } from '@/features/prescription/DoseCard';
import '@/features/diary/quick-plan.css';

export default function QuickPlan(props: {
  readonly core: MedicalCore | undefined;
  readonly pediatric: boolean;
}): JSX.Element {
  let panel!: HTMLDivElement;
  const [draft, setDraft] = createSignal<Plan>({ title: 'План лечения', note: '', drugs: [] });
  const [options, setOptions] = createSignal<readonly string[]>([]);
  const [age, setAge] = createSignal('');
  const [weight, setWeight] = createSignal('');
  const [templates, setTemplates] = createSignal<Plan[]>([]);
  const [result, setResult] = createSignal<{ link: string; qr: string }>();
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal('');
  const [calculation, setCalculation] = createSignal<number>();
  try {
    setTemplates(readQuickTemplates(localStorage));
  } catch {
    setStatus('Не удалось загрузить личные шаблоны.');
  }
  const change = (next: Plan) => {
    setDraft(next);
    setCalculation(undefined);
    setStatus('');
  };
  const patient = (update: () => void) => {
    update();
    change({ ...draft(), drugs: draft().drugs.map((drug) => ({ ...drug, dose: '' })) });
  };
  const patch = (i: number, update: Partial<QuickDrug>) =>
    change({
      ...draft(),
      drugs: draft().drugs.map((drug, index) => (index === i ? { ...drug, ...update } : drug)),
    });
  const issue = async () => {
    setStatus('');
    setBusy(true);
    try {
      const link = await diaryInvitationLink(issueQuickPlan(draft()), diaryPageUrl());
      let qr = '';
      try {
        qr = await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 4, scale: 6 });
      } catch {
        setStatus('План не помещается в QR-код. Передайте ссылку.');
      }
      setResult({ link, qr });
      // The form can be several screens long. Show the new plan from its title and QR margin.
      panel.scrollIntoView({ block: 'start', behavior: 'instant' });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Не удалось собрать план.');
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    try {
      setTemplates(storeQuickTemplate(localStorage, draft()));
      setStatus('Шаблон сохранён без возраста, веса и доз.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Не удалось сохранить шаблон.');
    }
  };
  const [manualCopy, setManualCopy] = createSignal(false);
  const share = async (url: string, copy: boolean) => {
    try {
      setManualCopy(false);
      if (!copy && navigator.share) await navigator.share({ url });
      else {
        await navigator.clipboard.writeText(url);
        setStatus('Ссылка скопирована.');
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setManualCopy(true);
    }
  };
  return (
    <div ref={panel} class="quick-plan">
      <Show
        when={result()}
        fallback={
          <fieldset class="quick-plan__form" disabled={busy()}>
            <p class="quick-plan__hint">
              Семья отмечает приёмы и самочувствие у себя. Записи врачу не отправляются.
            </p>
            <PlanPicker
              templates={templates()}
              pediatric={props.pediatric}
              onSelect={(plan, options) => {
                setOptions(options);
                setAge('');
                setWeight('');
                change(plan);
              }}
            />
            <TextField
              label="Название плана"
              maxLength={100}
              value={draft().title}
              onInput={(e) => change({ ...draft(), title: e.currentTarget.value })}
            />
            <div class="quick-plan__pair">
              <TextField
                label="Возраст, мес."
                inputMode="numeric"
                value={age()}
                onInput={(e) => patient(() => setAge(e.currentTarget.value))}
              />
              <TextField
                label="Вес, кг"
                inputMode="decimal"
                value={weight()}
                onInput={(e) => patient(() => setWeight(e.currentTarget.value))}
              />
            </div>
            <Show when={options().length && !draft().drugs.length}>
              <div class="quick-plan__templates">
                <For each={options()}>
                  {(name) => (
                    <Button onClick={() => change({ ...draft(), drugs: [{ ...newDrug(), name }] })}>
                      + {name}
                    </Button>
                  )}
                </For>
              </div>
            </Show>
            <Index each={draft().drugs}>
              {(drug, i) => (
                <div class="quick-plan__drug">
                  <div class="quick-plan__row">
                    <TextField
                      label="Препарат"
                      value={drug().name}
                      onInput={(e) => patch(i, { name: e.currentTarget.value, dose: '' })}
                    />
                    <Button
                      variant="icon"
                      aria-label="Убрать препарат"
                      icon={<AppGlyph name="trash" />}
                      onClick={() =>
                        change({ ...draft(), drugs: draft().drugs.filter((_, n) => n !== i) })
                      }
                    />
                  </div>
                  <Show when={props.core && doseForPlan(drug().name, age(), weight())} keyed>
                    {(query) => (
                      <Show
                        when={calculation() === i}
                        fallback={
                          <Button onClick={() => setCalculation(i)}>
                            Рассчитать по инструкции
                          </Button>
                        }
                      >
                        <div class="quick-plan__calculation">
                          <DoseCard
                            core={props.core}
                            query={query}
                            fallback={(loading) =>
                              loading ? (
                                <SkeletonLines label="Ищем инструкцию" lines={3} />
                              ) : (
                                <p class="quick-plan__hint" role="status">
                                  Для этого названия расчёт недоступен. Проверьте название и наличие
                                  инструкции.
                                </p>
                              )
                            }
                          />
                        </div>
                      </Show>
                    )}
                  </Show>
                  <TextField
                    label="Разовая доза и способ применения"
                    value={drug().dose}
                    maxLength={200}
                    onInput={(e) => patch(i, { dose: e.currentTarget.value })}
                  />
                  <div class="quick-plan__pair">
                    <TextField
                      label="Время приёмов"
                      placeholder="08:00, 20:00"
                      value={drug().times}
                      onInput={(e) => patch(i, { times: e.currentTarget.value })}
                    />
                    <TextField
                      label="Курс, дней"
                      inputMode="numeric"
                      value={drug().days}
                      onInput={(e) => patch(i, { days: e.currentTarget.value })}
                    />
                  </div>
                </div>
              )}
            </Index>
            <Button onClick={() => change({ ...draft(), drugs: [...draft().drugs, newDrug()] })}>
              Добавить препарат
            </Button>
            <label class="quick-plan__family">
              Пояснение семье
              <textarea
                class="quick-plan__note"
                rows={7}
                maxLength={200}
                value={draft().note}
                onInput={(e) => change({ ...draft(), note: e.currentTarget.value })}
              />
            </label>
            <p class="quick-plan__hint">
              Любой, у кого есть ссылка, увидит план. Не указывайте ФИО. Курс начинается сегодня.
            </p>
            <Button variant="primary" onClick={() => void issue()}>
              Получить QR и ссылку
            </Button>
            <Button onClick={save}>Сохранить шаблон без доз</Button>
          </fieldset>
        }
      >
        {(r) => (
          <>
            <div class="quick-plan__heading">
              <strong class="quick-plan__title">{draft().title}</strong>
              <Button
                variant="icon"
                aria-label="Изменить план"
                title="Изменить план"
                icon={<AppGlyph name="edit" />}
                onClick={() => {
                  setResult(undefined);
                  setManualCopy(false);
                  setStatus('');
                  panel.scrollIntoView({ block: 'start', behavior: 'instant' });
                }}
              />
            </div>
            <Show when={r().qr}>
              <p class="quick-plan__hint">
                Пациент или родитель может открыть план, наведя камеру телефона на QR-код.
              </p>
              <img class="quick-plan__qr" src={r().qr} alt="QR-код плана для семьи" />
            </Show>
            <a class="quick-plan__link" href={r().link} rel="noreferrer" target="_blank">
              <AppGlyph name="eye" class="quick-plan__glyph" /> Как увидит пациент
            </a>
            <div class="quick-plan__transfer">
              <Show when={typeof navigator.share === 'function'}>
                <Button
                  variant="primary"
                  icon={<AppGlyph name="share" />}
                  onClick={() => void share(r().link, false)}
                >
                  Поделиться
                </Button>
              </Show>
              <Button icon={<AppGlyph name="copy" />} onClick={() => void share(r().link, true)}>
                Копировать ссылку
              </Button>
            </div>
            <Show when={manualCopy()}>
              <input
                class="quick-plan__copy-field"
                aria-label="Ссылка на план для копирования"
                readonly
                value={r().link}
                onFocus={(event) => event.currentTarget.select()}
              />
            </Show>
            <PlanCodeOffer link={r().link} />
          </>
        )}
      </Show>
      <Show when={status()}>
        <p class="quick-plan__hint" role="status">
          {status()}
        </p>
      </Show>
    </div>
  );
}
