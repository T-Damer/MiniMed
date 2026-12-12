import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { AppGlyph, type AppGlyphName } from '@/components/AppGlyph';
import type { DoctorSession } from '@/features/diary/connected/doctor-account';
import type { DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import { doctorAnswer, prompts } from '@/features/diary/dashboard/doctor-assistant';
import { patientLabel, relative } from '@/features/diary/dashboard/patient-list';
import { lastPatientEntry } from '@/features/diary/dashboard/patient-order';
import { visitRoute } from '@/state/app-back';
import { foldNavigation, useComposerNavigation } from '@/state/composer-navigation';
import { motionRate } from '@/state/motion';
import '@/features/diary/dashboard/doctor-assistant.css';

const tools: readonly { label: string; icon: AppGlyphName; description: string; hash: string }[] = [
  {
    label: 'Опросники',
    icon: 'list-checks',
    description: 'Готовые шкалы и свои вопросы',
    hash: '#/assessments/mine',
  },
  {
    label: 'Материалы для пациентов',
    icon: 'book-open',
    description: 'Памятки и свои тексты',
    hash: '#/notes/worksheets?materials=1',
  },
  {
    label: 'Дневники и задания',
    icon: 'note-pencil',
    description: 'Практики и самонаблюдение',
    hash: '#/notes/worksheets',
  },
  {
    label: 'Калькуляторы',
    icon: 'calculator',
    description: 'Поиск по названию и специальности',
    hash: '#/calculators',
  },
  {
    label: 'Оформление',
    icon: 'system',
    description: 'Тема и размер текста',
    hash: '#/settings/appearance',
  },
];

export function DoctorTools(props: { admin: boolean; onOverview: () => void }) {
  return (
    <div class="doctor-tools">
      <For each={tools}>
        {(item) => (
          <button type="button" class="doctor-tools__row" onClick={() => visitRoute(item.hash)}>
            <AppGlyph name={item.icon} class="doctor-tools__icon" />
            <span class="doctor-tools__text">
              {item.label}
              <span class="doctor-tools__hint">{item.description}</span>
            </span>
            <AppGlyph name="caret-right" class="doctor-tools__next" />
          </button>
        )}
      </For>
      <Show when={props.admin}>
        <button type="button" class="doctor-tools__row" onClick={props.onOverview}>
          <AppGlyph name="chart-line" class="doctor-tools__icon" />
          <span class="doctor-tools__text">
            Обзор сервиса
            <span class="doctor-tools__hint">Регистрации, подключения и активность</span>
          </span>
          <AppGlyph name="caret-right" class="doctor-tools__next" />
        </button>
      </Show>
    </div>
  );
}

const metrics = [
  { id: 'total', label: 'Все пациенты', icon: 'users', query: '' },
  { id: 'today', label: 'Писали сегодня', icon: 'calendar-check', query: 'Кто писал сегодня?' },
  { id: 'urgent', label: 'Срочные отметки', icon: 'bell', query: 'Срочные' },
  { id: 'silent', label: 'Давно не писали', icon: 'clock', query: 'Кто давно не писал?' },
] as const;

function DoctorReply(props: {
  question: string;
  patients: readonly DoctorPatient[];
  onOpen: (id: string) => void;
  ask: (text: string) => void;
}) {
  const answer = createMemo(() => doctorAnswer(props.question, props.patients, new Date()));
  return (
    <div class="doctor-chat__turn">
      <p class="doctor-chat__question">{props.question}</p>
      <div
        class="doctor-chat__answer"
        classList={{ 'doctor-chat__answer--report': !!answer().title }}
      >
        <Show when={answer().title}>
          {(title) => (
            <div class="doctor-chat__heading">
              <AppGlyph name="heartbeat" class="doctor-chat__pulse" />
              {title()}
              <Show when={answer().patients}>
                {(found) => <span class="doctor-chat__count">{found().length}</span>}
              </Show>
            </div>
          )}
        </Show>
        {answer().text}
        <Show when={answer().counts}>
          {(counts) => (
            <div class="doctor-chat__metrics">
              <For each={metrics}>
                {(item) => (
                  <button
                    type="button"
                    class="doctor-chat__metric"
                    classList={{
                      'doctor-chat__metric--alert': item.id === 'urgent' && counts().urgent > 0,
                    }}
                    onClick={() =>
                      item.query ? props.ask(item.query) : visitRoute('#/notes/diaries')
                    }
                  >
                    <span class="doctor-chat__number">{counts()[item.id]}</span>
                    <AppGlyph name={item.icon} class="doctor-chat__glyph" />
                    <span class="doctor-chat__label">{item.label}</span>
                  </button>
                )}
              </For>
            </div>
          )}
        </Show>
        <Show when={answer().link}>
          {(link) => (
            <button type="button" class="doctor-chat__link" onClick={() => visitRoute(link().hash)}>
              {link().label}
              <AppGlyph name="arrow-right" class="doctor-chat__glyph" />
            </button>
          )}
        </Show>
        <For each={answer().patients}>
          {(patient) => (
            <button
              type="button"
              class="doctor-chat__patient"
              onClick={() => props.onOpen(patient.summary.id)}
            >
              <span class="doctor-chat__avatar" aria-hidden="true">
                {patient.replica.profile?.emoji || patientLabel(patient).slice(0, 1) || '•'}
              </span>
              <span class="doctor-chat__person">
                {patientLabel(patient) || 'Без имени'}
                <span class="doctor-chat__when">{relative(lastPatientEntry(patient))}</span>
              </span>
              <Show when={patient.summary.openAlerts > 0}>
                <span class="doctor-chat__alert" role="img" aria-label="Срочная отметка">
                  <AppGlyph name="bell-fill" class="doctor-chat__glyph" />
                </span>
              </Show>
              <AppGlyph name="caret-right" class="doctor-chat__chevron" />
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

// Some mobile browsers shrink only the visual viewport when the keyboard opens.
function followKeyboard(element: HTMLDivElement) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  let frame = 0;
  const update = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const lift = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      element.style.setProperty('--chat-lift', `${lift}px`);
    });
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
  onCleanup(() => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
  });
}

// Only the authenticated session owns the draft and questions. Recompute answers from live diaries.
const historyBySession = new WeakMap<
  DoctorSession,
  { draft: string; questions: readonly string[] }
>();
function tourSeen(key: string) {
  try {
    return localStorage.getItem(key) === 'done';
  } catch {
    return false;
  }
}
export function DoctorAssistant(props: {
  session: DoctorSession;
  patients: readonly DoctorPatient[];
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  const navigation = useComposerNavigation();
  const memory = historyBySession.get(props.session) ?? { draft: '', questions: [] };
  historyBySession.set(props.session, memory);
  const key = `signum.tour.v1.${props.session.doctor.id}`;
  const [step, setStep] = createSignal(tourSeen(key) ? -1 : 0);
  const [draft, setDraft] = createSignal(memory.draft);
  const [questions, setQuestions] = createSignal(memory.questions);
  let messages: HTMLDivElement | undefined;
  const finish = () => {
    setStep(-1);
    try {
      localStorage.setItem(key, 'done');
    } catch {
      console.warn('Не удалось запомнить прохождение обучения');
    }
  };
  const ask = (text: string) => {
    if (!text.trim()) return;
    memory.questions = [...questions().slice(-7), text.trim()];
    setQuestions(memory.questions);
    requestAnimationFrame(() => {
      const latest = messages?.lastElementChild;
      if (!latest) return;
      latest.scrollIntoView({
        block: latest.clientHeight > window.innerHeight - 260 ? 'start' : 'nearest',
        behavior: motionRate() === 0 ? 'instant' : 'smooth',
      });
    });
  };
  return (
    <div class="doctor-chat">
      <div class="doctor-chat__intro">
        <div class="doctor-chat__identity">
          <span class="doctor-chat__symbol">
            <AppGlyph class="doctor-chat__pulse" name="heartbeat" />
          </span>
          <strong class="doctor-chat__title">Чем помочь?</strong>
        </div>
        <button
          type="button"
          class="doctor-chat__link"
          onClick={() => (step() < 0 ? setStep(0) : finish())}
        >
          {step() < 0 ? 'Как начать' : 'Пропустить'}
        </button>
      </div>
      <Show
        when={prompts[step()]}
        fallback={<p class="doctor-chat__hint">Спросите о дневниках или введите имя пациента.</p>}
      >
        {(prompt) => (
          <div class="doctor-chat__guide" aria-live="polite">
            <span class="doctor-chat__step">
              {step() + 1} из {prompts.length}
            </span>
            <p class="doctor-chat__hint">{prompt().hint}</p>
            <button
              type="button"
              class="doctor-chat__link"
              onClick={() => (step() + 1 === prompts.length ? finish() : setStep(step() + 1))}
            >
              {step() + 1 === prompts.length ? 'Готово' : 'Далее'}
            </button>
          </div>
        )}
      </Show>
      <div class="doctor-chat__prompts">
        <For each={prompts}>
          {(prompt, index) => (
            <button
              type="button"
              class="doctor-chat__chip"
              classList={{ 'doctor-chat__chip--focus': step() === index() }}
              onClick={() => ('create' in prompt ? props.onCreate() : ask(prompt.label))}
            >
              <AppGlyph name={prompt.icon} class="doctor-chat__glyph" />
              {prompt.label}
            </button>
          )}
        </For>
        <button type="button" class="doctor-chat__chip" onClick={() => ask('Кто писал сегодня?')}>
          <AppGlyph name="calendar-check" class="doctor-chat__glyph" />
          Сегодня
        </button>
        <button type="button" class="doctor-chat__chip" onClick={() => ask('Кто давно не писал?')}>
          <AppGlyph name="clock" class="doctor-chat__glyph" />
          Давно нет записей
        </button>
      </div>
      <div class="doctor-chat__messages" role="log" aria-label="Чат с помощником" ref={messages}>
        <For each={questions()}>
          {(question) => (
            <DoctorReply
              question={question}
              patients={props.patients}
              onOpen={props.onOpen}
              ask={ask}
            />
          )}
        </For>
      </div>
      <Portal>
        <Show when={navigation.expanded()}>
          <button
            type="button"
            class="doctor-chat__dismiss"
            aria-label="Закрыть меню разделов"
            tabindex="-1"
            onClick={foldNavigation}
          />
        </Show>
        <div class="doctor-chat__composer" ref={followKeyboard}>
          <button
            type="button"
            class="doctor-chat__quick"
            classList={{ 'menu-owner--open': navigation.expanded() }}
            aria-label="Разделы приложения"
            aria-expanded={navigation.expanded()}
            aria-controls="app-bottom-dock"
            onClick={navigation.toggle}
          >
            <AppGlyph
              name={navigation.expanded() ? 'caret-down' : 'caret-up'}
              class="doctor-chat__caret"
            />
            <AppGlyph name="squares-four" class="doctor-chat__grid" />
          </button>
          <form
            class="doctor-chat__form"
            onSubmit={(e) => {
              e.preventDefault();
              foldNavigation();
              ask(draft());
              memory.draft = '';
              setDraft('');
            }}
          >
            <input
              class="doctor-chat__input"
              aria-label="Вопрос помощнику"
              onFocus={foldNavigation}
              autocomplete="off"
              maxlength={240}
              placeholder="Вопрос или имя"
              enterkeyhint="send"
              value={draft()}
              onInput={(e) => {
                memory.draft = e.currentTarget.value;
                setDraft(memory.draft);
              }}
            />
            <button
              class="doctor-chat__send"
              type="submit"
              disabled={!draft().trim()}
              aria-label="Отправить"
            >
              <AppGlyph class="doctor-tools__next" name="arrow-up" />
            </button>
          </form>
        </div>
      </Portal>
    </div>
  );
}
