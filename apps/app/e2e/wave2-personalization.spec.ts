import { expect, test } from '@playwright/test';
import { E2E_ASSET_ORIGIN } from './mount-built-app';

const ORIGIN = process.env.MINIMED_LIVE_URL ?? E2E_ASSET_ORIGIN;

test.describe('Wave 2 UX personalization and hub consolidation', () => {
  test('skipping onboarding prompts for specialty profile, ranks Home and Calculators, removes hub chips, and stars tools inside modals', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/core.db', (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return new Promise(() => {});
    });

    await page.goto(`${ORIGIN}/#/search`, { waitUntil: 'domcontentloaded' });

    // 1. Tapping «Пропустить обучение» right on the greeting prompts for specialty profile.
    const intro = page.getByRole('dialog', { name: 'Добро пожаловать в MiniMed' });
    await expect(page.getByText('Привет', { exact: true })).toBeVisible({ timeout: 30_000 });
    await intro.getByRole('button', { name: 'Пропустить обучение' }).click();

    const skipDialog = page.getByTestId('onboarding-skip-profile');
    await expect(skipDialog).toBeVisible();
    await skipDialog
      .getByTestId('specialty-option-minimed.clinical.psychiatry-addiction.ru')
      .click();
    await skipDialog.getByTestId('onboarding-skip-profile-confirm').click();

    await expect(page.locator('.onboarding')).toHaveCount(0);
    await expect(page.locator('.search-home')).toBeVisible();

    // 2. Home shows the active specialty profile bar, merged «Пациенты и формы», zero hub chips,
    //    no duplicate recorder button in quick notes, and ranks «Опросники» directly under «База знаний».
    await expect(page.getByTestId('home-profile-bar')).toContainText('Психиатрия');
    await expect(page.getByTestId('home-hub-patients')).toContainText('Пациенты и формы');
    await expect(page.getByTestId('home-hub-forms')).toHaveCount(0);
    await expect(page.getByTestId('quick-note-dictate')).toHaveCount(0);
    await expect(page.locator('.search-home-hub__chip')).toHaveCount(0);

    const cardIds = await page
      .locator('.search-home-hub__list > [data-testid^="home-hub-"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('data-testid')));
    expect(cardIds[0]).toBe('home-hub-knowledge');
    expect(cardIds[1]).toBe('home-hub-assessments');
    expect(cardIds).toHaveLength(8);

    await page.screenshot({ path: 'playwright/wave2-home-psychiatry.png' });

    // 3. Starring a tool inside a Home Hub modal immediately pins it to the Home quick-access strip.
    await page.getByTestId('home-hub-medications').click();
    const sheetList = page.getByTestId('home-hub-group-sheet-list');
    await expect(sheetList).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'playwright/wave2-medications-modal-stars.png' });
    const interactionStar = sheetList
      .locator('.search-home-hub-sheet__item')
      .filter({ hasText: 'Взаимодействие' })
      .locator('.search-home-hub-sheet__star');
    await interactionStar.click();
    await expect(interactionStar).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('.search-quick-access__chips')).toContainText('Взаимодействие');

    // 4. Switching profile to «Кардиология» from the Home profile bar reorders Home and Calculators.
    await page.getByTestId('home-profile-bar').click();
    const homePicker = page.getByTestId('home-specialty-picker');
    await expect(homePicker).toBeVisible();
    await homePicker.getByTestId('specialty-picker-reset').click();
    await homePicker
      .getByTestId('specialty-option-minimed.clinical.cardiology-vascular.ru')
      .click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-profile-bar')).toContainText('Кардиология');

    const cardioCardIds = await page
      .locator('.search-home-hub__list > [data-testid^="home-hub-"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('data-testid')));
    expect(cardIds[1]).not.toBe(cardioCardIds[1]);
    expect(cardioCardIds[1]).toBe('home-hub-calculators');

    await page.getByTestId('home-hub-calculators').click();
    await expect(
      page.locator('.calculator-section[data-testid^="calculator-section-"]').first(),
    ).toHaveAttribute('data-testid', 'calculator-section-cardiology', { timeout: 15_000 });
    await page.screenshot({ path: 'playwright/wave2-calculators-cardiology.png' });
  });
});
