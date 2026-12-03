import { mountBuiltApp, waitForSearchReady } from '@localmed/app/e2e/mount-built-app';
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('a tap on the history backdrop closes the drawer and reaches nothing beneath', async ({
  page,
}) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  const section = page.getByRole('textbox', { name: 'Поисковый запрос' });
  await expect(section).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  const box = await section.boundingBox();
  if (!box) throw new Error('The search home shows no search input');

  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  await expect(panel).toBeVisible();
  const panelBox = await panel.boundingBox();
  if (!panelBox) throw new Error('The history drawer has no box');
  // Right of the drawer, over the live search screen the backdrop covers.
  const x = Math.max(panelBox.x + panelBox.width + 16, box.x + box.width - 24);
  await page.touchscreen.tap(x, box.y + box.height / 2);

  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/search$/u);
});

test('history reveals the live page, closes with Back and preserves the search state', async ({
  page,
}) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await expect(page.getByRole('textbox', { name: 'Поисковый запрос' })).toBeVisible();
  const shell = page.locator('.app-shell');
  const video = page.locator('.page-hero-video');
  await expect(video).toHaveCount(1);
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime), { timeout: 8000 })
    .toBeGreaterThan(0.1);
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  await expect(panel).toBeVisible();
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().left))
    .toBeGreaterThan(250);
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(390);
  await expect(shell).toHaveAttribute('inert', '');
  await expect
    .poll(() => shell.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    .toBe('20px');
  await expect(panel.locator('.search-history-panel__wordmark')).toHaveCount(0);
  await expect(panel.getByText('История поиска', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Закрыть историю' })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundImage))
    .toContain('search-ink');
  await expect
    .poll(() =>
      page
        .locator('.search-history-drawer-backdrop--reveal')
        .evaluate((el) => getComputedStyle(el, '::before').boxShadow),
    )
    .not.toBe('none');
  await page.screenshot({ path: 'playwright/search-history-reveal.png' });
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => shell.evaluate((el) => el.getBoundingClientRect().left)).toBeLessThan(1);
  await expect(shell).not.toHaveAttribute('inert', '');
  await expect
    .poll(() => shell.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    .toBe('0px');
  await expect(page).toHaveURL(/#\/search$/u);
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).paused), { timeout: 8000 })
    .toBe(true);
  await waitForSearchReady(page);
  await page.screenshot({ path: 'playwright/search-ink-home.png' });
});

test('compact dark drawer replays a real query without hiding the live preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await waitForSearchReady(page);
  const input = page.getByTestId('search-input');
  await input.fill('пневмония');
  await page.getByTestId('search-submit').click();
  await expect(page.getByTestId('search-results')).toBeVisible();
  await expect(page.getByTestId('search-skeleton')).toHaveCount(0);
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  const replay = panel.getByRole('button', { name: /пневмония/u }).first();
  await expect(replay).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Удалить запрос/u })).toHaveCount(0);
  await expect(panel.locator('.search-history-panel-footer')).toHaveText(/v\d+\.\d+\.\d+/u);
  await expect(panel.locator('.search-history-panel-footer').getByRole('link')).toHaveCount(0);
  await expect
    .poll(() =>
      page.locator('.app-shell').evaluate((el) => getComputedStyle(el).borderTopLeftRadius),
    )
    .toBe('20px');
  await page.screenshot({ path: 'playwright/search-history-reveal-se-dark.png' });
  await replay.tap();
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue('пневмония');
});

test('a long history shows a scrollbar and a fade only while more queries remain below', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 430 });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await waitForSearchReady(page);
  const input = page.getByTestId('search-input');
  for (const query of [
    'депрессия',
    'пневмония',
    'астма',
    'ибупрофен',
    'инсульт',
    'диабет',
    'мигрень',
    'гипертония',
  ]) {
    await input.fill(query);
    await page.getByTestId('search-submit').click();
    await expect
      .poll(
        () =>
          page.evaluate((value) => {
            const raw = localStorage.getItem('localmed.search-history.v4');
            return raw
              ? JSON.parse(raw).some((entry: { query: string }) => entry.query === value)
              : false;
          }, query),
        { timeout: 30_000 },
      )
      .toBe(true);
  }
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  await expect(panel.locator('.search-history-panel__entry')).toHaveCount(8);
  const scroll = panel.locator('.search-history-panel__scroll');
  await expect(scroll.locator('.scroll-indicator--shown')).toBeVisible();
  await expect
    .poll(() => scroll.evaluate((el) => getComputedStyle(el, '::after').opacity))
    .toBe('1');
  await page.screenshot({ path: 'playwright/search-history-scroll-fade.png' });
  await panel.locator('.search-history-panel-body').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(() => scroll.evaluate((el) => getComputedStyle(el, '::after').opacity))
    .toBe('0');
});
