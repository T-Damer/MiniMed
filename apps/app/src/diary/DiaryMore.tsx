import { createSignal, type JSX, Show } from 'solid-js';
import { PAGE_HEROES } from '@/app/page-heroes';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { Switch } from '@/components/Switch';
import { DiarySheet } from '@/diary/DiarySheet';
import { ScreenHeader } from '@/diary/diary-ui';
import { InstallWarning } from '@/diary/InstallWarning';
import {
  PassiveTelemetrySheet,
  type PassiveTelemetrySheetProps,
} from '@/diary/PassiveTelemetrySheet';
import { PasteLinkCard } from '@/diary/PasteLinkCard';
import { RestoreCard } from '@/diary/RestoreCard';
import { studyRowStatus } from '@/diary/StudyConsent';
import { ConsentRecord } from '@/features/diary/consent/ConsentRecord';
import type { JoiningAcceptance } from '@/features/diary/consent/joining-documents';
import type { StudyConsentStatus } from '@/features/diary/consent/study-consent';
import {
  androidApkDownloadUrl,
  isAndroidWebBrowser,
  privacyPolicyUrl,
} from '@/features/diary/diary-links';
import type { PastMedAuthor, PastMedication } from '@/features/diary/diary-med-history';
import type { DiaryOperator } from '@/features/diary/diary-model';
import type { DiaryOpenResult, DiaryStore } from '@/features/diary/diary-storage';
import { MedHistoryPanel } from '@/features/diary/med-history/MedHistory';
import { needsBackgroundHealthPermission } from '@/features/diary/telemetry/health-plugin';
import type { SettingsTileTone } from '@/features/settings/settings-pages';
import {
  getSoundsEnabled,
  getVibrationEnabled,
  setSoundsEnabled,
  setVibrationEnabled,
} from '@/state/app-preferences';

type PushState = 'off' | 'on' | 'unsupported' | 'denied' | 'failed';

function Tile(props: { readonly icon: AppGlyphName; readonly tone: SettingsTileTone }) {
  return (
    <span class={`settings-tile settings-tile--${props.tone}`}>
      <AppGlyph name={props.icon} class="settings-tile__glyph" />
    </span>
  );
}

/** A row that opens something: the main Settings list's row with tile, title, state and chevron. */
export function ActionRow(props: {
  readonly icon: AppGlyphName;
  readonly tone: SettingsTileTone;
  readonly title: string;
  readonly status?: string | undefined;
  readonly divided?: boolean;
  readonly danger?: boolean;
  readonly onClick: () => void;
}): JSX.Element {
  return (
    <li class="settings-list__item">
      <button
        type="button"
        class="settings-list__row settings-list__row--action"
        classList={{
          'settings-list__row--divided': Boolean(props.divided),
          'diary-settings__row--danger': Boolean(props.danger),
        }}
        onClick={() => props.onClick()}
      >
        <Tile icon={props.icon} tone={props.tone} />
        <span class="settings-list__title">{props.title}</span>
        <Show when={props.status}>
          <span class="settings-list__status diary-settings__status">{props.status}</span>
        </Show>
        <AppGlyph name="caret-right" class="settings-list__chevron" aria-hidden="true" />
      </button>
    </li>
  );
}

/** A row with a switch on the right. */
function SwitchRow(props: {
  readonly icon: AppGlyphName;
  readonly tone: SettingsTileTone;
  readonly title: string;
  readonly checked: boolean;
  readonly divided?: boolean;
  readonly onChange: (checked: boolean) => void;
}): JSX.Element {
  return (
    <li class="settings-list__item">
      <div
        class="settings-list__row"
        classList={{ 'settings-list__row--divided': Boolean(props.divided) }}
      >
        <Tile icon={props.icon} tone={props.tone} />
        <span class="settings-list__title">{props.title}</span>
        <Switch
          class="diary-settings__switch"
          checked={props.checked}
          aria-label={props.title}
          onChange={props.onChange}
        />
      </div>
    </li>
  );
}

/** A row that only states something (notifications already on). */
export function StateRow(props: {
  readonly icon: AppGlyphName;
  readonly tone: SettingsTileTone;
  readonly title: string;
  readonly status: string;
  readonly divided?: boolean;
}): JSX.Element {
  return (
    <li class="settings-list__item">
      <div
        class="settings-list__row"
        classList={{ 'settings-list__row--divided': Boolean(props.divided) }}
      >
        <Tile icon={props.icon} tone={props.tone} />
        <span class="settings-list__title">{props.title}</span>
        <span class="settings-list__status diary-settings__status">{props.status}</span>
      </div>
    </li>
  );
}

/** How the diary works, behind the header «?»: connected diaries send by themselves. */
export function DiaryHelp(props: { readonly connected: boolean }): JSX.Element {
  return (
    <Show
      when={props.connected}
      fallback={
        <ol class="diary-settings__help-steps">
          <li class="diary-settings__help-step">
            «Назначения» → «Сегодня»: отмечайте приём лекарств и самочувствие. Время записи ставится
            само.
          </li>
          <li class="diary-settings__help-step">
            «Настройки» → «Записи»: всё, что вы отметили. Ошибку можно исправить или удалить.
          </li>
          <li class="diary-settings__help-step">
            «Настройки» → «Отправить врачу»: перед визитом отправьте записи. Дневник запомнит, что
            уже у врача.
          </li>
          <li class="diary-settings__help-step">
            Записи хранятся только в этом браузере: не очищайте данные сайта до визита.
          </li>
        </ol>
      }
    >
      <ol class="diary-settings__help-steps">
        <li class="diary-settings__help-step">
          «Назначения» → «Сегодня»: отмечайте приём лекарств и самочувствие. Время записи ставится
          само.
        </li>
        <li class="diary-settings__help-step">
          Отметки уходят врачу сами, зашифрованными, когда есть интернет. Без сети дневник работает
          и отправит всё позже.
        </li>
        <li class="diary-settings__help-step">
          «Настройки» → «Записи»: всё, что вы отметили. Ошибку можно исправить или удалить.
        </li>
      </ol>
    </Show>
  );
}

/**
 * The patient's «Настройки» (owner 2026-10-28: as in the main app): inset groups of rows with a
 * coloured tile — notifications and reminders, sounds, the diary's files and copies, consent.
 * Explanations are behind the header «?»; cards that need room open in a sheet.
 */
export function DiaryMore(props: {
  readonly store: DiaryStore;
  readonly entries: number;
  readonly onRecords?: (() => void) | undefined;
  readonly onSend?: (() => void) | undefined;
  /** Opened from the tab bar: no back arrow. */
  readonly onBack?: (() => void) | undefined;
  readonly onPrint: () => void;
  readonly onFhir: () => void;
  /** Medicines taken before (MEDHIST1): this phone's list and how a change is kept. */
  readonly medHistory: {
    readonly items: readonly PastMedication[];
    readonly author: PastMedAuthor;
    readonly onSave: (item: PastMedication) => void;
    readonly onDelete: (id: string) => void;
  };
  readonly onRestored: (diaryId: string) => void;
  readonly onOpened: (opened: DiaryOpenResult) => void;
  readonly onList: () => void;
  /** The phone keeps more than this diary: «Мои дневники» is worth a row. */
  readonly hasOtherDiaries?: boolean;
  /** Connected diary: stop the observation and delete the records on the server. */
  readonly onWithdraw?: (() => Promise<void>) | undefined;
  /** Connected diary: who has access (DIARY25), shown after the notifications. */
  readonly access?: JSX.Element;
  /** Connected diary: notifications when the doctor changes something. */
  readonly onEnablePush?: (() => Promise<'on' | 'unsupported' | 'denied'>) | undefined;
  /** Notifications were allowed on an earlier visit. */
  readonly pushOn?: boolean;
  /** Connected diary: dose and checkpoint reminders, and whether they name the medicines. */
  readonly reminders?: { readonly on: boolean; readonly names: boolean } | undefined;
  readonly onReminders?:
    | ((patch: { readonly on?: boolean; readonly names?: boolean }) => void)
    | undefined;
  /** The joining documents the patient accepted, to read again (DIARY26). */
  readonly consents?:
    | { readonly accepted: readonly JoiningAcceptance[]; readonly operator: DiaryOperator }
    | undefined;
  /** The study of the plan and the patient's answer: a row that opens its text. */
  readonly study?: { readonly status: StudyConsentStatus; readonly onOpen: () => void } | undefined;
  /** Patient-only passive telemetry consent & 7-day doctor preview (absent on carer phones). */
  readonly passiveTelemetry?: PassiveTelemetrySheetProps | undefined;
}): JSX.Element {
  const [push, setPush] = createSignal<PushState>(props.pushOn ? 'on' : 'off');
  const [sounds, setSounds] = createSignal(getSoundsEnabled());
  const [vibration, setVibration] = createSignal(getVibrationEnabled());
  const [confirming, setConfirming] = createSignal(false);
  const [withdrawError, setWithdrawError] = createSignal('');
  const [sheet, setSheet] = createSignal<
    'restore' | 'link' | 'documents' | 'history' | 'passive' | undefined
  >();
  const connected = (): boolean => Boolean(props.onWithdraw || props.access);

  return (
    <main class="diary-page diary-page--more diary-settings">
      <ScreenHeader
        title="Настройки"
        onBack={props.onBack}
        help={<DiaryHelp connected={connected()} />}
        helpTitle="Как пользоваться дневником"
        hero={PAGE_HEROES.diarySettings}
      />
      <InstallWarning store={props.store} entries={props.entries} />

      <Show when={props.onRecords || props.onSend}>
        <section class="diary-settings__section" aria-label="Записи">
          <ul class="settings-list__group">
            <Show when={props.onRecords}>
              {(open) => (
                <ActionRow
                  icon="list-checks"
                  tone="green"
                  title="Записи"
                  onClick={() => open()()}
                />
              )}
            </Show>
            <Show when={props.onSend}>
              {(open) => (
                <ActionRow
                  icon="share"
                  tone="blue"
                  title="Отправить врачу"
                  divided={Boolean(props.onRecords)}
                  onClick={() => open()()}
                />
              )}
            </Show>
          </ul>
        </section>
      </Show>
      <section class="diary-settings__section" aria-label="Лечение">
        <ul class="settings-list__group">
          <ActionRow
            icon="pill"
            tone="purple"
            title="Лекарства раньше"
            status={
              props.medHistory.items.length ? String(props.medHistory.items.length) : undefined
            }
            onClick={() => setSheet('history')}
          />
          <Show when={props.passiveTelemetry}>
            {(telemetry) => (
              <ActionRow
                icon="chart-line"
                tone="teal"
                title="Браслет и шагомер"
                status={
                  telemetry().enabled
                    ? needsBackgroundHealthPermission(telemetry().healthStatus)
                      ? 'нужен фон'
                      : 'включено'
                    : telemetry().healthStatus?.wearableDetected
                      ? 'найден девайс'
                      : 'выключено'
                }
                divided
                onClick={() => setSheet('passive')}
              />
            )}
          </Show>
        </ul>
      </section>

      <Show when={props.onEnablePush}>
        {(enable) => (
          <section class="diary-settings__section" aria-label="Уведомления">
            <ul class="settings-list__group">
              <Show
                when={push() !== 'on'}
                fallback={
                  <StateRow icon="bell" tone="orange" title="Уведомления" status="включены" />
                }
              >
                <ActionRow
                  icon="bell"
                  tone="orange"
                  title="Включить уведомления"
                  status={
                    push() === 'unsupported'
                      ? 'недоступны'
                      : push() === 'denied'
                        ? 'запрещены'
                        : push() === 'failed'
                          ? 'не получилось'
                          : undefined
                  }
                  onClick={() => {
                    void enable()().then(setPush, (error: unknown) => {
                      // A refused subscription (the iOS simulator, a blocked push service) or a
                      // failed upload: the row stays tappable for another try.
                      console.warn(
                        'diary: enabling notifications failed',
                        error instanceof Error ? error.name : 'unknown',
                      );
                      setPush('failed');
                    });
                  }}
                />
              </Show>
              <Show when={push() === 'on' && props.reminders}>
                {(reminders) => (
                  <>
                    <SwitchRow
                      icon="clock"
                      tone="green"
                      title="Напоминать о приёме"
                      checked={reminders().on}
                      divided
                      onChange={(on) => props.onReminders?.({ on })}
                    />
                    <Show when={reminders().on}>
                      <SwitchRow
                        icon="pill"
                        tone="teal"
                        title="Названия лекарств"
                        checked={reminders().names}
                        divided
                        onChange={(names) => props.onReminders?.({ names })}
                      />
                    </Show>
                  </>
                )}
              </Show>
            </ul>
            <Show when={push() !== 'on' && push() !== 'off'}>
              <p class="diary-settings__note">
                {push() === 'denied'
                  ? 'Уведомления запрещены в настройках телефона для этого сайта.'
                  : push() === 'failed'
                    ? 'Телефон не подписал дневник на уведомления. Попробуйте ещё раз позже.'
                    : 'На iPhone уведомления приходят, когда дневник добавлен на экран «Домой».'}
              </p>
            </Show>
          </section>
        )}
      </Show>

      {props.access}

      <section class="diary-settings__section" aria-label="Звуки и вибрация">
        <ul class="settings-list__group">
          <SwitchRow
            icon="speaker-high"
            tone="blue"
            title="Звуки"
            checked={sounds()}
            onChange={(checked) => {
              setSoundsEnabled(checked);
              setSounds(getSoundsEnabled());
            }}
          />
          <SwitchRow
            icon="vibrate"
            tone="purple"
            title="Вибрация"
            checked={vibration()}
            divided
            onChange={(checked) => {
              setVibrationEnabled(checked);
              setVibration(getVibrationEnabled());
            }}
          />
        </ul>
      </section>

      <section class="diary-settings__section" aria-label="Дневник">
        <ul class="settings-list__group">
          <ActionRow icon="printer" tone="gray" title="Распечатать" onClick={props.onPrint} />
          <Show when={props.entries > 0}>
            <ActionRow
              icon="file-arrow-down"
              tone="gray"
              title="Файл для другой программы"
              status="FHIR"
              divided
              onClick={props.onFhir}
            />
          </Show>
          <ActionRow
            icon="arrow-counter-clockwise"
            tone="blue"
            title="Вернуть записи из копии"
            divided
            onClick={() => setSheet('restore')}
          />
          <ActionRow
            icon="arrow-square-up-right"
            tone="teal"
            title="Ссылка от другого врача"
            divided
            onClick={() => setSheet('link')}
          />
          <Show when={isAndroidWebBrowser()}>
            <ActionRow
              icon="device-mobile"
              tone="teal"
              title="Приложение для Android"
              status="APK"
              divided
              onClick={() => {
                window.open(androidApkDownloadUrl(), '_blank', 'noopener,noreferrer');
              }}
            />
          </Show>
          <Show when={props.hasOtherDiaries}>
            <ActionRow
              icon="books"
              tone="green"
              title="Мои дневники"
              divided
              onClick={props.onList}
            />
          </Show>
        </ul>
      </section>

      <section class="diary-settings__section" aria-label="Документы">
        <ul class="settings-list__group">
          <Show when={props.consents}>
            <ActionRow
              icon="file-text"
              tone="blue"
              title="Принятые документы"
              onClick={() => setSheet('documents')}
            />
          </Show>
          <ActionRow
            icon="lock"
            tone="green"
            title="Политика конфиденциальности"
            divided={Boolean(props.consents)}
            onClick={() => {
              window.open(privacyPolicyUrl(), '_blank', 'noopener,noreferrer');
            }}
          />
        </ul>
      </section>

      <Show when={props.study}>
        {(study) => (
          <section class="diary-settings__section" aria-label="Исследование">
            <ul class="settings-list__group">
              <ActionRow
                icon="flask"
                tone="teal"
                title="Участие в исследовании"
                status={studyRowStatus(study().status)}
                onClick={study().onOpen}
              />
            </ul>
          </section>
        )}
      </Show>

      <Show when={props.onWithdraw}>
        {(withdraw) => (
          <section class="diary-settings__section" aria-label="Согласие на наблюдение">
            <ul class="settings-list__group">
              <ActionRow
                icon="trash"
                tone="pink"
                title="Отозвать согласие"
                danger
                onClick={() => {
                  setWithdrawError('');
                  setConfirming(true);
                }}
              />
            </ul>
            <Show when={withdrawError()}>
              <p class="diary-error" role="alert">
                {withdrawError()}
              </p>
            </Show>
            <ConfirmationDialog
              open={confirming()}
              title="Отозвать согласие?"
              description={
                <p>
                  Наблюдение прекратится, записи удалятся с сервера и с этого телефона. Врач увидит,
                  что вы отозвали согласие.
                </p>
              }
              confirmLabel="Отозвать и удалить"
              danger
              onConfirm={() => {
                setConfirming(false);
                withdraw()().catch((cause: unknown) =>
                  setWithdrawError(
                    cause instanceof Error ? cause.message : 'Не удалось отозвать согласие.',
                  ),
                );
              }}
              onOpenChange={setConfirming}
            />
          </section>
        )}
      </Show>

      <Show when={sheet() === 'documents' && props.consents}>
        {(consents) => (
          <DiarySheet title="Принятые документы" onClose={() => setSheet(undefined)}>
            <ConsentRecord
              consents={consents().accepted}
              operator={consents().operator}
              connected={connected()}
            />
          </DiarySheet>
        )}
      </Show>

      <Show when={sheet() === 'passive' && props.passiveTelemetry}>
        {(telemetry) => (
          <DiarySheet title="Браслет и шагомер" tall onClose={() => setSheet(undefined)}>
            <PassiveTelemetrySheet
              enabled={telemetry().enabled}
              enabledAtMs={telemetry().enabledAtMs}
              summaries={telemetry().summaries}
              platformStatus={telemetry().platformStatus}
              healthStatus={telemetry().healthStatus}
              syncing={telemetry().syncing}
              onToggle={telemetry().onToggle}
              onSyncNow={telemetry().onSyncNow}
              onRequestBackgroundPermission={telemetry().onRequestBackgroundPermission}
              onImportFile={telemetry().onImportFile}
            />
          </DiarySheet>
        )}
      </Show>
      <Show when={sheet() === 'history'}>
        <DiarySheet title="Лекарства раньше" tall onClose={() => setSheet(undefined)}>
          <MedHistoryPanel
            items={props.medHistory.items}
            author={props.medHistory.author}
            viewer="patient"
            onSave={props.medHistory.onSave}
            onDelete={props.medHistory.onDelete}
          />
        </DiarySheet>
      </Show>
      <Show when={sheet() === 'restore'}>
        <DiarySheet title="Вернуть записи из копии" onClose={() => setSheet(undefined)}>
          <RestoreCard
            store={props.store}
            open
            // The sheet stays: its card says what was added («Новых записей нет» too).
            onRestored={props.onRestored}
          />
        </DiarySheet>
      </Show>
      <Show when={sheet() === 'link'}>
        <DiarySheet title="Ссылка от другого врача" onClose={() => setSheet(undefined)}>
          <PasteLinkCard
            store={props.store}
            prominent={false}
            open
            onOpened={(opened) => {
              // Open the diary once the sheet's history step is gone: done earlier, that Back
              // would land on the new diary and bring «Настройки» back over it.
              window.addEventListener('popstate', () => props.onOpened(opened), { once: true });
              setSheet(undefined);
            }}
          />
        </DiarySheet>
      </Show>
    </main>
  );
}
