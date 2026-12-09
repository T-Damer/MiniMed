import { mountBuiltApp } from '@localmed/app/e2e/mount-built-app';
import { selectSearchSection, waitForHomeSections } from '@localmed/app/e2e/select-search-section';
import { expect, test } from '@playwright/test';
import { openSettingsPage } from './settings-nav';

for (const width of [375, 1280]) {
  const viewportWidth = width === 375 ? 320 : width;
  test(`document pages and the search row stay usable at ${viewportWidth}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    await mountBuiltApp(page, {
      splitNavigation: false,
      skipLargeCompanionPacks: true,
      waitForCore: true,
    });
    await waitForHomeSections(page);
    const picker = page.getByRole('button', { name: 'Раздел поиска', exact: true });
    const input = page.getByTestId('search-input');
    await selectSearchSection(page, 'МКБ, симптомы и состояния');
    const cards = page.locator('.document-library-card');
    const pager = page.getByRole('navigation', { name: 'Страницы документов', exact: true });
    await expect(cards).toHaveCount(40);
    await expect(cards.first().locator('.catalog-card__index')).toHaveText('01');
    await expect(page.locator('.document-library-grid__total')).toHaveText(/^\d+.*документ/u);
    await pager.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(cards).toHaveCount(40);
    await expect(cards.first().locator('.catalog-card__index')).toHaveText('41');
    const pageNumber = pager.getByRole('textbox', { name: 'Страница' });
    await pageNumber.fill('26');
    await pageNumber.press('Enter');
    await expect(cards.first().locator('.catalog-card__index')).toHaveText('1001');
    await page.evaluate(() => window.scrollTo({ top: 1_400_000, behavior: 'instant' }));
    const nextPage = page
      .getByRole('navigation', { name: 'Страницы документов в конце списка' })
      .getByRole('button', { name: 'Следующая страница' });
    await expect(nextPage).toBeInViewport();
    await nextPage.click();
    await expect(cards.first().locator('.catalog-card__index')).toHaveText('1041');
    await page.screenshot({ path: test.info().outputPath('paged-catalog.png') });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(input).toBeInViewport();

    await input.fill('артериальная гипертензия');
    const submit = page.getByTestId('search-submit');
    await expect(submit).toBeVisible();
    await expect
      .poll(async () => {
        const trigger = await picker.boundingBox();
        const button = await submit.boundingBox();
        return (
          trigger &&
          button &&
          Math.abs(trigger.y + trigger.height / 2 - button.y - button.height / 2) < 4
        );
      })
      .toBe(true);
  });

  test(`unified selector, tool history and folders at ${width}px`, async ({ page }) => {
    const height = width === 375 ? 684 : 844;
    await page.setViewportSize({ width, height });
    await mountBuiltApp(page, { splitNavigation: false, skipLargeCompanionPacks: true });
    const picker = page.getByRole('button', { name: 'Раздел поиска', exact: true });
    const input = page.getByTestId('search-input');
    const nav = page.locator('.app-bottom-nav');
    await expect(page.getByRole('button', { name: 'Выбрать калькулятор' })).toHaveCount(0);
    await expect(page.locator('.unified-catalog__count')).toHaveCount(0);
    await waitForHomeSections(page);
    await picker.click();
    // «Клинический разбор» is a switch beside the picker, not one of the sources.
    await expect(
      page.locator('.search-section-menu__row .search-section-menu__option'),
    ).toHaveCount(8);
    const menuSurface =
      width === 375 ? page.locator('.overlay-dialog--sheet') : page.locator('.search-section-menu');
    await expect
      .poll(async () => {
        const box = await menuSurface.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= height + 1;
      })
      .toBe(true);
    await page.screenshot({ path: test.info().outputPath('section-menu.png') });
    const menuSearch = page.getByRole('searchbox', { name: 'Найти раздел или подраздел' });
    await menuSearch.fill('фармакология');
    const pharmacology = page.getByRole('button', { name: /^Фармакология \(/u }).first();
    await expect(pharmacology).toHaveAccessibleName(/Фармакология \([\d\s\u202f]+\)/u);
    await page.screenshot({ path: test.info().outputPath('searchable-selector.png') });
    await pharmacology.click();
    await expect(picker).toContainText('Фармакология');
    await input.fill('препарат');
    await page.getByTestId('search-submit').click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('localmed.search-history.v4') ?? '[]')[0]?.specialty,
        ),
      )
      .toBe('pharmacology');
    await selectSearchSection(page, 'Опросники');
    const create = page.getByRole('link', { name: /^Создать свой опросник/u });
    await expect(create).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('assessment-catalog.png') });
    await input.fill('создать свое');
    await expect(create).toBeVisible();
    await page.getByTestId('search-submit').click();
    await expect
      .poll(() =>
        page.evaluate(
          () => JSON.parse(localStorage.getItem('localmed.search-history.v4') ?? '[]')[0]?.scope,
        ),
      )
      .toBe('assessments');
    await create.click();
    await expect(page).toHaveURL(/#\/assessments\/mine\/new/u);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    // Back to the section the tool was opened from, which is now a page of its own.
    await expect(page).toHaveURL(/#\/search(\/section\/assessments)?$/u);
    await expect(input).toHaveValue('создать свое');
    await input.fill('Командные роли');
    await page
      .locator('.unified-catalog__tool')
      .filter({ hasText: 'Командные роли' })
      .first()
      .click();
    await expect(page).toHaveURL(/#\/assessments\//u);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(page).toHaveURL(/#\/search(\/section\/assessments)?$/u);

    await selectSearchSection(page, 'Все источники');
    await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).click();
    await expect(
      page.locator('.search-history-panel-replay').filter({ hasText: 'препарат' }),
    ).toContainText('Фармакология');
    // Plain readable meta (date, result count, source) and an icon button that clears the list.
    const meta = page.locator('.search-history-panel-replay__meta').first();
    await expect(meta).toContainText('Результаты:');
    await expect(meta).not.toContainText('FTS5');
    expect(await meta.evaluate((node) => getComputedStyle(node).fontFamily)).not.toMatch(/mono/iu);
    await expect(page.getByRole('button', { name: 'Очистить историю', exact: true })).toBeVisible();
    await expect(page.getByText('Очистить историю', { exact: true })).toHaveCount(0);
    await page.locator('.search-history-panel-replay').filter({ hasText: 'создать свое' }).click();
    await expect(picker).toContainText('Опросники');
    await expect(input).toHaveValue('создать свое');
    await expect(create).toBeVisible();
    await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).click();
    await page.locator('.search-history-panel-replay').filter({ hasText: 'препарат' }).click();
    await expect(picker).toContainText('Фармакология');
    await expect(input).toHaveValue('препарат');
    await selectSearchSection(page, 'Все источники');
    await input.fill('');
    await waitForHomeSections(page);
    await nav.getByRole('button', { name: 'Мои файлы', exact: true }).click();
    for (const name of [
      'Исследования',
      'Книги',
      'Пациенты',
      'Мои опросники',
      'Мои шаблоны',
      'Заметки',
    ]) {
      await expect(
        page.getByRole('button', { name: `Открыть папку «${name}»`, exact: true }),
      ).toBeVisible();
    }
    await page.screenshot({ path: test.info().outputPath('personal-folders.png') });
    await page.getByRole('button', { name: 'Открыть папку «Исследования»', exact: true }).click();
    await expect(page.locator('.user-library-example-card').first()).toBeVisible();
    await page.getByRole('button', { name: 'Ваши файлы', exact: true }).click();
    await page.getByRole('button', { name: 'Открыть папку «Книги»', exact: true }).click();
    // The EPUB example was retired; only studies keep a CT/MRI example.
    await expect(page.getByRole('navigation', { name: 'Папки библиотеки' })).toContainText('Книги');
    await expect(page.locator('.user-library-example-card')).toHaveCount(0);
    await page.getByRole('button', { name: 'Ваши файлы', exact: true }).click();
    await expect(page.locator('.user-library-folder-card__lock')).toHaveCount(0);
    await page.getByRole('button', { name: 'Открыть папку «Пациенты»', exact: true }).click();
    await expect(page).toHaveURL(/#\/notes\/patients/u);
    // A fresh profile creates the encrypted vault silently: no dialog over the patients page.
    await expect(page.locator('.patient-vault-dialog')).toHaveCount(0);
    await nav.getByRole('button', { name: 'Поиск', exact: true }).click();
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await openSettingsPage(page, 'Внешний вид');
    await expect(
      page
        .locator('.settings-row')
        .filter({ hasText: 'Отдельные вкладки разделов' })
        .locator('.settings-row__label-icon'),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('settings.png') });
  });
}

for (const splitNavigation of [false, true]) {
  test(`all sources includes specialty tools with split navigation ${splitNavigation}`, async ({
    page,
  }) => {
    // The tool list is virtualized: a tall window draws every specialty tool, so the count below
    // measures the catalog, not how much fits under the age filter row.
    await page.setViewportSize({ width: 1280, height: 2400 });
    await mountBuiltApp(page, { splitNavigation, skipLargeCompanionPacks: true });
    const input = page.getByTestId('search-input');
    await input.fill('Гинекология');
    const tools = page.locator('.unified-catalog__tool');
    await expect(page.locator('.unified-catalog__tool[href^="#/assessments/"]')).toHaveCount(4);
    await expect(
      page.locator('.unified-catalog__tool[href^="#/calculators/"]').first(),
    ).toBeVisible();
    await input.fill('');
    const picker = page.getByRole('button', { name: 'Раздел поиска', exact: true });
    await picker.click();
    await page.getByRole('searchbox', { name: 'Найти раздел или подраздел' }).fill('Гинекология');
    const allSection = page.locator('.search-section-menu__section').filter({
      has: page.getByRole('button', { name: /^Все источники/u }),
    });
    const specialty = allSection.locator('.search-section-menu__option--child');
    await expect(specialty).toHaveAccessibleName(/Акушерство и гинекология \([\d\s\u202f]+\)/u);
    // The counter shows “…” until documents load; wait for the number.
    await expect
      .poll(
        async () =>
          Number(
            (
              await allSection
                .locator('.search-section-menu__row--child .search-section-menu__count')
                .innerText()
            ).replace(/\D/gu, ''),
          ),
        // The core can still be loading when the machine is busy.
        { timeout: 60_000 },
      )
      .toBeGreaterThanOrEqual(21);
    await specialty.click();
    await expect(picker).toContainText('Акушерство и гинекология');
    await expect(page.locator('.unified-catalog__tool[href^="#/assessments/"]')).toHaveCount(4);
    await expect(
      page.locator('.unified-catalog__tool[href^="#/calculators/"]').first(),
    ).toBeVisible();
    await expect.poll(() => tools.count()).toBeGreaterThanOrEqual(16);
    await page.screenshot({ path: test.info().outputPath('all-specialty-tools.png') });
    await selectSearchSection(page, 'Нормативные документы');
    await expect(tools).toHaveCount(0);
  });
}
