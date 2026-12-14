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
  const layer = page.locator('.page-hero-video-layer');
  const artwork = page.locator('.page-hero-video');
  await expect(artwork).toHaveCount(1);
  // On capable devices at normal power, Search Home plays a brief (~3 s) WebGL ink entrance burst
  // and settles back onto the static image; opening the History drawer animates continuously.
  await expect(layer).toHaveAttribute('data-playing', 'true');
  await expect
    .poll(() => layer.evaluate((el) => Number(el.getAttribute('data-shader-frames') ?? '0')), {
      timeout: 6000,
    })
    .toBeGreaterThan(2);
  await expect(layer).toHaveAttribute('data-playing', 'false', { timeout: 6000 });
  await expect(page.locator('.page-hero-video__shader')).toHaveCount(0, { timeout: 2000 });
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  await expect(panel).toBeVisible();
  await expect(layer).toHaveAttribute('data-playing', 'true');
  await expect
    .poll(() => layer.evaluate((el) => Number(el.getAttribute('data-shader-frames') ?? '0')), {
      timeout: 8000,
    })
    .toBeGreaterThan(2);
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().left))
    .toBeGreaterThan(250);
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(390);
  await expect(shell).toHaveAttribute('inert', '');
  await expect(layer).toHaveAttribute('data-playing', 'true');
  await expect(artwork).toHaveCount(1);
  const openingFrames = await layer.evaluate((el) =>
    Number(el.getAttribute('data-shader-frames') ?? '0'),
  );
  await expect
    .poll(() => layer.evaluate((el) => Number(el.getAttribute('data-shader-frames') ?? '0')))
    .toBeGreaterThan(openingFrames);
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.mouse.move(385, 550);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
  await expect
    .poll(() => shell.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    .toBe('20px');
  await expect(panel.locator('.search-history-panel__wordmark')).toHaveCount(0);
  await expect(panel.getByText('История поиска', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Закрыть историю' })).toHaveCount(0);
  await expect(page.locator('.page-hero-video-layer')).toBeVisible();
  await expect
    .poll(() => panel.evaluate((el) => getComputedStyle(el, '::before').boxShadow))
    .not.toBe('none');
  await expect(panel).toHaveCSS('overflow', 'hidden');
  await expect(
    page
      .locator('.search-history-drawer-backdrop--reveal')
      .evaluate((el) => getComputedStyle(el, '::before').boxShadow),
  ).resolves.toBe('none');
  await page.screenshot({ path: 'playwright/search-history-reveal.png' });
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => shell.evaluate((el) => el.getBoundingClientRect().left)).toBeLessThan(1);
  await expect(shell).not.toHaveAttribute('inert', '');
  await expect
    .poll(() => shell.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    .toBe('0px');
  await expect(page).toHaveURL(/#\/search$/u);
  await expect(layer).toHaveAttribute('data-playing', 'false');
  await expect(page.locator('.page-hero-video__shader')).toHaveCount(0);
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

test('touch drag follows the finger and closes without moving the page', async ({ page }) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await expect(page.getByRole('textbox', { name: 'Поисковый запрос' })).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  const shell = page.locator('.app-shell');
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  // The horizontal tool strip owns its swipes. Start over a regular home card below it.
  const card = await page.locator('.search-home-hub__card').first().boundingBox();
  if (!card) throw new Error('The search home shows no cards');
  const startY = card.y + card.height / 2;
  await touch('touchStart', 32, startY);
  await touch('touchMove', 100, startY);
  await expect(panel).toBeVisible();
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().left), { timeout: 5000 })
    .toBeGreaterThan(30);
  expect(await shell.evaluate((el) => el.getBoundingClientRect().left)).toBeLessThan(200);
  await touch('touchMove', 220, startY);
  await touch('touchEnd', 220, startY);
  await expect
    .poll(() => shell.evaluate((el) => el.getBoundingClientRect().left))
    .toBeGreaterThan(250);
  const before = await page.evaluate(() => window.scrollY);
  // The visible sliver of the page is not a scroll surface, even on touch.
  await touch('touchStart', 365, 500);
  await touch('touchMove', 365, 300);
  await touch('touchEnd', 365, 300);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await touch('touchStart', 270, 300);
  await touch('touchMove', 110, 300);
  await touch('touchEnd', 110, 300);
  await expect(panel).toHaveCount(0);
  await expect(shell).not.toHaveAttribute('inert', '');
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  // Use a shorter phone height so the compact Home screen scrolls and we can verify scroll preservation.
  await page.setViewportSize({ width: 390, height: 600 });
  await page.mouse.move(180, 480);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  await expect(panel).toBeVisible();
  await page.mouse.move(365, 450);
  await page.mouse.wheel(0, 300);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await page.goBack();
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test('rapid close keeps the left drawer edge aligned with the live page', async ({ page }) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  await panel.waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  const gap = await page.evaluate(async () => {
    const shell = document.querySelector('.app-shell');
    const drawer = document.querySelector('.search-history-panel--reveal');
    if (!shell || !drawer) return 0;
    let maxGap = 0;
    for (let n = 0; n < 12; n += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (!drawer.isConnected) break;
      maxGap = Math.max(
        maxGap,
        Math.abs(drawer.getBoundingClientRect().right - shell.getBoundingClientRect().left),
      );
    }
    return maxGap;
  });
  expect(gap).toBeLessThan(12);
  await expect(panel).toHaveCount(0);
});

test('the home video respects battery changes without leaving the route', async ({ page }) => {
  await page.addInitScript(() => {
    const battery = Object.assign(new EventTarget(), { level: 0.15 });
    Object.defineProperty(navigator, 'getBattery', { value: () => Promise.resolve(battery) });
  });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  const layer = page.locator('.page-hero-video-layer');
  const artwork = page.locator('.page-hero-video');
  await expect(artwork).toBeVisible();
  await expect(layer).toHaveAttribute('data-playing', 'false');
  const setLevel = (level: number) =>
    page.evaluate(async (value) => {
      const battery = await (
        navigator as Navigator & { getBattery: () => Promise<EventTarget & { level: number }> }
      ).getBattery();
      battery.level = value;
      battery.dispatchEvent(new Event('levelchange'));
    }, level);
  await setLevel(0.8);
  // Restoring normal battery starts the brief home entrance burst, then settles back to static;
  // opening the history drawer still animates and immediately pauses when battery drops to ≤20%.
  await expect(layer).toHaveAttribute('data-playing', 'true');
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  await expect(layer).toHaveAttribute('data-playing', 'true');
  await expect
    .poll(() => layer.evaluate((el) => Number(el.getAttribute('data-shader-frames') ?? '0')))
    .toBeGreaterThan(2);
  await setLevel(0.2);
  await expect(layer).toHaveAttribute('data-playing', 'false');
  await setLevel(0.8);
  await expect(layer).toHaveAttribute('data-playing', 'true');
});

test('slow closing drag keeps one stable clip and only moves the reveal layers', async ({
  page,
}) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await page.getByRole('button', { name: 'Показать историю поиска', exact: true }).tap();
  const panel = page.getByRole('complementary', { name: 'Недавние поисковые запросы' });
  const shell = page.locator('.app-shell');
  await expect
    .poll(() => shell.evaluate((element) => element.getBoundingClientRect().left))
    .toBeGreaterThan(300);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 365, y: 300 }],
  });
  const samples: { left: number; clip: string; rootFraction: string }[] = [];
  for (const x of [330, 290, 250, 210, 170, 130, 90]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 300 }] });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    samples.push(
      await shell.evaluate((element) => ({
        left: element.getBoundingClientRect().left,
        clip: getComputedStyle(element).clipPath,
        rootFraction: document.documentElement.style.getPropertyValue('--history-reveal-fraction'),
      })),
    );
    await page.waitForTimeout(100);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(panel).toHaveCount(0);
  expect(samples.every(({ rootFraction }) => rootFraction === '')).toBe(true);
  expect(new Set(samples.map(({ clip }) => clip)).size).toBe(1);
  expect(samples.at(-1)?.left).toBeLessThan(samples[0]?.left ?? 0);
  await expect(shell).not.toHaveAttribute('inert', '');
});
