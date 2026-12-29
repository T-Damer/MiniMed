import { createUISFX } from 'uisfx';

const player = createUISFX({ pack: 'zen', volume: 0.3, enabled: true });
const soundToggle = document.querySelector<HTMLButtonElement>('[data-sound-toggle]');
const soundIcon = document.querySelector<HTMLImageElement>('[data-sound-icon]');

soundToggle?.addEventListener('click', () => {
  const enabled = !player.isEnabled();
  player.setEnabled(enabled);
  soundToggle.setAttribute('aria-pressed', String(enabled));
  if (soundIcon)
    soundIcon.src = `${import.meta.env.BASE_URL.replace(/\/$/u, '')}/icons/speaker-${enabled ? 'high' : 'slash'}.svg`;
  if (enabled) player.play('toggle-on');
});

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const cue = event.target.closest<HTMLElement>('[data-sound]')?.dataset.sound;
  if (cue === 'press' || cue === 'open' || cue === 'select') player.play(cue);
});
const themeToggle = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
const updateThemeLabel = () => {
  const dark = document.documentElement.classList.contains('landing--dark');
  themeToggle?.setAttribute('aria-pressed', String(dark));
  if (themeToggle) themeToggle.title = dark ? 'Светлая тема' : 'Тёмная тема';
};
themeToggle?.addEventListener('click', () => {
  document.documentElement.classList.toggle('landing--dark');
  updateThemeLabel();
});
updateThemeLabel();
