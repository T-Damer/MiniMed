import { expect, test } from '@playwright/test';
import jsQR from 'jsqr';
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

    // 2. Home merges «Пациенты и формы», drops hub chips, removes duplicate recorder,
    //    ranks «Опросники» first, and shows no orphaned specialty badge over the download prompt.
    await expect(page.getByTestId('section-picker-profile-badges')).toHaveCount(0);
    await expect(page.getByTestId('home-hub-patients')).toContainText('Signum');
    await expect(page.getByTestId('home-hub-forms')).toHaveCount(0);
    await expect(page.getByTestId('quick-note-dictate')).toHaveCount(0);
    await expect(page.locator('.search-home-hub__chip')).toHaveCount(0);

    const cardIds = await page
      .locator('.search-home-hub__list > [data-testid^="home-hub-"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('data-testid')));
    expect(cardIds[0]).toBe('home-hub-knowledge');
    expect(cardIds[1]).toBe('home-hub-assessments');
    expect(cardIds).toHaveLength(8);

    await page.waitForTimeout(350);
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

    // 4. Switching profile to «Кардиология» via Settings updates Home Hub and opens
    //    the Calculators modal with Cardiology ranked first.
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await page.getByText('Врач и организация').click();
    const settingsPicker = page.getByTestId('settings-specialty-picker');
    await expect(settingsPicker).toBeVisible();
    await settingsPicker.getByTestId('specialty-picker-reset').click();
    await settingsPicker
      .getByTestId('specialty-option-minimed.clinical.cardiology-vascular.ru')
      .click();
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Поиск' }).click();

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

test('home medication sheet opens table and study cards directly, and names the skin tool consistently', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, {
    skipLargeCompanionPacks: true,
    localStorage: {
      'minimed.app-preferences.v1': JSON.stringify({ experimentalModulesEnabled: true }),
    },
  });
  await waitForSearchReady(page);
  const medications = page.getByTestId('home-hub-medications');
  await expect(medications.getByTitle('7 инструментов')).toHaveText('7');
  for (const [item, label] of [
    ['table', 'Таблица'],
    ['flashcards', 'Карточки'],
  ] as const) {
    await medications.click();
    await page.getByTestId(`home-hub-sheet-item-${item}`).click();
    await expect(page).toHaveURL(new RegExp(`/medications/${item}$`));
    await expect(page.getByRole('radio', { name: label, exact: true })).toBeChecked();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(medications).toBeVisible();
  }
  await page.getByTestId('home-hub-analog').click();
  await expect(page.getByTestId('home-hub-sheet-item-skin-photo')).toContainText('Кожа по фото');
});

test.describe('Signum standalone plan', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
  });
  test('creates a family QR without a doctor account', async ({ page }) => {
    page.setDefaultTimeout(5000);
    await page.goto(`${ORIGIN}/#/search`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Пропустить обучение' }).click({ timeout: 12000 });
    await page.getByTestId('onboarding-skip-profile-confirm').click();
    await page.getByRole('button', { name: 'Установите как приложение' }).click({ timeout: 8000 });
    await page.getByRole('button', { name: 'Понятно', exact: true }).click();
    await page.getByRole('button', { name: 'Скрыть подсказку об установке' }).click();
    await page.getByRole('button', { name: 'Справка', exact: true }).click();
    await page.getByText('Настройки', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Установите как приложение' }).click({ timeout: 6000 });
    await page.getByRole('button', { name: 'Понятно', exact: true }).click();
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Поиск' }).click();
    await expect(page.getByTestId('ios-pwa-install-banner')).toBeHidden();
    await page.getByTestId('home-hub-patients').click();
    await page.getByText('Назначить без наблюдения').click({ timeout: 6000 });
    await page.getByRole('button', { name: 'Выбрать шаблон' }).click();
    const pediatrics = page.getByText('Педиатрия', { exact: true });
    if (!(await pediatrics.evaluate((label) => label.closest('details')?.open)))
      await pediatrics.click();
    await page.getByRole('button', { name: 'Самочувствие ребёнка' }).click({ timeout: 7000 });
    await page.getByRole('button', { name: 'Добавить препарат' }).click();
    const field = (name: string) => page.getByLabel(name, { exact: true });
    await field('Возраст, мес.').fill('18');
    await field('Вес, кг').fill('10');
    await field('Препарат').fill('Учебный препарат');
    const dose = field('Разовая доза и способ применения');
    await dose.fill('Прежняя доза');
    await field('Вес, кг').fill('11');
    await expect(dose).toHaveValue('');
    await dose.fill('Тестовая доза');
    await field('Время приёмов').fill('08:00, 20:00');
    await field('Курс, дней').fill('2');
    await field('Название плана').fill('Пробный план');
    await page.getByRole('button', { name: 'Сохранить шаблон без доз' }).click();
    await expect(page.getByText(/Шаблон сохранён без/)).toBeVisible();
    await page.getByRole('button', { name: 'Получить QR и ссылку' }).click();
    await expect(page.getByAltText('QR-код плана для семьи')).toBeVisible({ timeout: 5000 });
    const qr = await page
      .getByAltText('QR-код плана для семьи')
      .evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas missing');
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let bytes = '';
        for (let i = 0; i < pixels.length; i += 8192)
          bytes += String.fromCharCode(...pixels.subarray(i, i + 8192));
        return { bytes: btoa(bytes), width: canvas.width, height: canvas.height };
      });
    const decoded = jsQR(
      new Uint8ClampedArray(Buffer.from(qr.bytes, 'base64')),
      qr.width,
      qr.height,
    );
    expect(
      decoded?.data ===
        (await page.getByRole('link', { name: 'Как увидит пациент' }).getAttribute('href')),
    ).toBe(true);
    const popup = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'Как увидит пациент' }).click();
    const family = await popup;
    await expect(family.getByText(/Запишите изменения и вопросы/u).first()).toBeVisible({
      timeout: 10000,
    });
    await expect(family.getByText(/Учебный препарат.*Тестовая доза/u).first()).toBeVisible();
    await family
      .getByRole('button', { name: /Самочувствие Пора заполнить/ })
      .first()
      .click({ timeout: 3000 });
    const form = family.getByRole('dialog', { name: 'Самочувствие' });
    await form.getByRole('button', { name: '8', exact: true }).click();
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toBeHidden();
    await expect(family.getByRole('button', { name: /Самочувствие Пора заполнить/ })).toHaveCount(
      0,
    );
    await family.close();
    await page.getByRole('button', { name: 'Изменить план' }).click();
    await page.getByRole('button', { name: 'Выбрать шаблон' }).click();
    await page.getByText('Мои шаблоны', { exact: true }).click();
    await page.getByRole('button', { name: 'Пробный план', exact: true }).click();
    await expect(dose).toHaveValue('');
    await expect(field('Препарат')).toHaveValue('Учебный препарат');
    await expect(field('Вес, кг')).toHaveValue('');
    await expect(field('Курс, дней')).toHaveValue('2');
  });
});
