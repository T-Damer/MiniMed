import { expect, test } from '@playwright/test';
import { E2E_ASSET_ORIGIN, mountBuiltApp, waitForSearchReady } from './mount-built-app';

const ORIGIN = process.env.MINIMED_LIVE_URL ?? E2E_ASSET_ORIGIN;

test.describe('Wave 2 UX personalization and hub consolidation', () => {
  test('skipping onboarding prompts for specialty profile, keeps mini icons during search, opens Calculators modal, and stars tools inside modals', async ({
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

    // 2. Home shows mini specialty icons right above the controls, keeps them while typing,
    //    merges «Пациенты и формы», drops hub chips, removes duplicate recorder, and ranks «Опросники» first.
    const profileBadges = page.getByTestId('section-picker-profile-badges');
    await expect(profileBadges).toBeVisible();
    await expect(profileBadges).toHaveAttribute('aria-label', /Психиатрия/u);
    await expect(page.getByTestId('home-hub-patients')).toContainText('Пациенты и формы');
    await expect(page.getByTestId('home-hub-forms')).toHaveCount(0);
    await expect(page.getByTestId('quick-note-dictate')).toHaveCount(0);
    await expect(page.locator('.search-home-hub__chip')).toHaveCount(0);

    // Specialty mini icons stay visible while typing a search query.
    await page.getByTestId('search-input').fill('депрессия');
    await expect(profileBadges).toBeVisible();
    await page.getByTestId('search-input').fill('');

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
    await page.waitForTimeout(260);
    await page.screenshot({ path: 'playwright/wave2-medications-modal-stars.png' });
    const interactionStar = sheetList
      .locator('.search-home-hub-sheet__item')
      .filter({ hasText: 'Взаимодействие' })
      .locator('.search-home-hub-sheet__star');
    await interactionStar.click();
    await expect(interactionStar).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('.search-quick-access__chips')).toContainText('Взаимодействие');

    // 4. Switching profile to «Кардиология» via the mini specialty icons updates Home Hub and opens
    //    the Calculators modal with Cardiology ranked first.
    await profileBadges.click();
    const homePicker = page.getByTestId('home-specialty-picker');
    await expect(homePicker).toBeVisible();
    await homePicker.getByTestId('specialty-picker-reset').click();
    await homePicker
      .getByTestId('specialty-option-minimed.clinical.cardiology-vascular.ru')
      .click();
    await page.keyboard.press('Escape');
    await expect(profileBadges).toHaveAttribute('aria-label', /Кардиология/u);

    const cardioCardIds = await page
      .locator('.search-home-hub__list > [data-testid^="home-hub-"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('data-testid')));
    expect(cardIds[1]).not.toBe(cardioCardIds[1]);
    expect(cardioCardIds[1]).toBe('home-hub-calculators');

    await page.getByTestId('home-hub-calculators').click();
    const calcSheetList = page.getByTestId('home-hub-group-sheet-list');
    await expect(calcSheetList).toBeVisible();
    const calcItems = await calcSheetList
      .locator('[data-testid^="home-hub-sheet-item-"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('data-testid')));
    expect(calcItems[0]).toBe('home-hub-sheet-item-all-calculators');
    expect(calcItems[1]).toBe('home-hub-sheet-item-calc-section-cardiology');
    await page.waitForTimeout(260);
    await page.screenshot({ path: 'playwright/wave2-calculators-modal-cardiology.png' });

    await page.getByTestId('home-hub-sheet-item-all-calculators').click();
    await expect(
      page.locator('.calculator-section[data-testid^="calculator-section-"]').first(),
    ).toHaveAttribute('data-testid', 'calculator-section-cardiology', { timeout: 15_000 });
    await page.screenshot({ path: 'playwright/wave2-calculators-cardiology.png' });
  });

  test('section picker hosts specialty selector, mini icons stay above section button during search, and section documents virtualize with styled count', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mountBuiltApp(page, { skipLargeCompanionPacks: true });
    await waitForSearchReady(page);

    // Open «Разделы поиска» and choose «Педиатрия» from inside the sections menu.
    await page.locator('[data-tour="section-picker"]').click();
    await page.getByTestId('section-menu-profile-button').click();
    const homePicker = page.getByTestId('home-specialty-picker');
    await expect(homePicker).toBeVisible();
    await homePicker.getByTestId('specialty-option-minimed.clinical.pediatrics-general.ru').click();
    await page.keyboard.press('Escape');

    // Mini icons sit right above the section-picker button and persist during search.
    const profileBadges = page.getByTestId('section-picker-profile-badges');
    await expect(profileBadges).toBeVisible();
    await expect(profileBadges).toHaveAttribute('aria-label', /Педиатрия/u);
    await page.screenshot({ path: 'playwright/wave2-home-pediatrics-icons.png' });

    await page.getByTestId('search-input').fill('пневмония');
    await page.getByTestId('search-submit').click();
    await expect(page.getByTestId('search-results')).toBeVisible();
    await expect(profileBadges).toBeVisible();
    await page.getByTestId('search-input').fill('');

    // Open «Клинические рекомендации» section: styled count pill + specialty pill + virtualized list (no arrow pagination).
    await page.locator('[data-tour="section-picker"]').click();
    await page
      .locator('.search-section-menu')
      .getByRole('button', { name: /Клинические рекомендации/u })
      .first()
      .click();
    await expect(page.getByTestId('document-library-header')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.document-library-grid__total')).toHaveText(/^\d+.*документ/u);
    await expect(page.getByTestId('document-library-profile-pill')).toContainText('Педиатрия');
    await expect(page.locator('.document-library-grid__pagination')).toHaveCount(0);
    await expect(
      page.locator('.document-library-grid__virtual-list .source-document-row').first(),
    ).toBeVisible();
    await page.screenshot({ path: 'playwright/wave2-section-virtualized-pediatrics.png' });

    // BottomNav stays centered horizontally within ±1.5px of the viewport center.
    const navCenterDelta = await page.locator('.app-bottom-nav').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return Math.abs(box.left + box.width / 2 - window.innerWidth / 2);
    });
    expect(navCenterDelta).toBeLessThanOrEqual(1.5);
  });
});
