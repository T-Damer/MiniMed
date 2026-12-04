import { expect, type Page, test } from '@playwright/test';
import { installClinicalModule, routeClinicalModule } from './clinical-module-fixture';

import { E2E_ASSET_ORIGIN, mountBuiltApp, waitForSearchEditable } from './mount-built-app';

async function emulateNativeShell(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-area-inset-top', '24px');
    document.querySelector<HTMLElement>('.app-shell')?.classList.add('app-shell--native');
    const probeStyle = document.createElement('style');
    probeStyle.textContent = '.app-shell::before { pointer-events: auto !important; }';
    document.head.append(probeStyle);
  });
}

async function classAtPoint(page: Page, point: { readonly x: number; readonly y: number }) {
  return page.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y);
    if (!element) return '';
    return `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`;
  }, point);
}

function nativeBlurOpacity(page: Page): Promise<string> {
  return page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    if (!shell) return '';
    const blur = getComputedStyle(shell, '::before');
    // Removed outright where the bars replace it (an invisible fixed layer stops Safari's tint).
    return blur.display === 'none' ? '0' : blur.opacity;
  });
}

function nativeBlurGrain(page: Page): Promise<string> {
  return page.evaluate(() =>
    decodeURIComponent(
      getComputedStyle(document.documentElement).getPropertyValue('--masked-grain-image'),
    ),
  );
}

test('dark native search leaves a window through the sheet for the shared video', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await emulateNativeShell(page);
  const home = page.locator('.search-home');
  await expect(home).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(home).toHaveCSS('background-image', 'none');
  await expect(page.locator('.page-hero-video-layer')).toBeVisible();
  await waitForSearchEditable(page);
  await page.screenshot({ path: 'playwright/header-dark-native.png' });
});

// The search row turns into the band's bar once the field has become its pill (the bar replaced
// the status blur there: the blur smeared the field while it morphed).
test('the search row becomes an opaque bar under the native status bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page);
  await emulateNativeShell(page);
  await expect.poll(() => nativeBlurOpacity(page)).toBe('0');
  const bar = page.locator('.search-mode-tools__bar');
  await expect(bar).toHaveCSS('opacity', '0');
  await expect(page.locator('.app-shell__status-cap')).toHaveCSS('display', 'none');
  expect(
    await page.locator('.page-hero-video').evaluate((video) => video.getBoundingClientRect().top),
  ).toBeLessThanOrEqual(0);
  await page.evaluate(() => window.scrollTo(0, 160));
  await expect(page.locator('.search-mode-tools')).toHaveClass(/sticky-surface--stuck/u);
  await expect(bar).toHaveCSS('opacity', '1');
  await expect.poll(() => nativeBlurOpacity(page)).toBe('0');
  // The bar reaches the screen top, over the status bar.
  expect(await bar.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThanOrEqual(
    0,
  );
  // Pinned flush under the status bar (its gap is padding): Safari tints the strip only from a bar
  // touching the top edge.
  await expect
    .poll(() =>
      page.locator('.search-mode-tools').evaluate((element) => {
        const safeTop = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'),
        );
        return element.getBoundingClientRect().top - safeTop;
      }),
    )
    .toBeCloseTo(0, 0);
  await expect.poll(() => nativeBlurGrain(page)).toContain("feFlood flood-color='white'");
  await expect(page.locator('.search-home__backdrop-blur')).toHaveCSS('display', 'none');

  const historyButton = await page.locator('.search-history-fab').boundingBox();
  if (!historyButton) throw new Error('Search history button is not visible.');
  const historyButtonTarget = await classAtPoint(page, {
    x: historyButton.x + 4,
    y: historyButton.y + historyButton.height / 2,
  });
  expect(historyButtonTarget).toContain('search-history-fab');
});

test('refreshes search sticky state when its keep-alive view becomes visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page);
  const tools = page.locator('.search-mode-tools');
  await tools.waitFor();
  // html scrolls smoothly: jump instantly and wait for the real position, not the request.
  const scrollInstantly = async (top: number) => {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
  };
  await scrollInstantly(160);
  await expect(tools).toHaveClass(/sticky-surface--stuck/u);

  await page.evaluate(() => {
    const view = document.querySelector<HTMLElement>('.search-mode-tools')?.closest('.app-view');
    if (!view) throw new Error('Search view is not mounted.');
    const spacer = document.createElement('div');
    spacer.style.height = '1000px';
    document.body.append(spacer);
    view.hidden = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(tools).not.toHaveClass(/sticky-surface--stuck/u);
  await scrollInstantly(160);
  await expect(tools).not.toHaveClass(/sticky-surface--stuck/u);

  await page.evaluate(() => {
    const view = document.querySelector<HTMLElement>('.search-mode-tools')?.closest('.app-view');
    if (!view) throw new Error('Search view is not mounted.');
    view.hidden = false;
  });
  await expect(tools).toHaveClass(/sticky-surface--stuck/u);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`the sticky search row brings back a scrolled-away field at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mountBuiltApp(page);
    const row = page.locator('.search-home .search-mode-tools');
    const field = page.locator('.search-home .query-sheet');
    const pill = row.getByRole('button', { name: 'Вернуться к поиску' });
    await expect(pill).toHaveCount(0);
    await waitForSearchEditable(page);

    // A long page (results, many sections): the empty home alone may not scroll the field away.
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '1000px';
      document.querySelector('.search-home')?.append(spacer);
    });
    const fieldBottom = await field.evaluate((element) => element.getBoundingClientRect().bottom);
    const rowBottom = await row.evaluate((element) => element.getBoundingClientRect().bottom);
    await page.evaluate(
      (top) => window.scrollTo({ top, behavior: 'instant' }),
      Math.ceil(fieldBottom - rowBottom + 40),
    );
    await expect(pill).toBeVisible();
    await expect(pill).toContainText('Поиск');
    // The way back lives inside the existing sticky row: one sticky surface, one backdrop.
    const pillBox = await pill.boundingBox();
    const rowBox = await row.boundingBox();
    if (!pillBox || !rowBox) throw new Error('Sticky row geometry is unavailable.');
    expect(pillBox.y).toBeGreaterThanOrEqual(rowBox.y);
    expect(pillBox.y + pillBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);

    await pill.click();
    await expect(page.getByTestId('search-input')).toBeFocused();
    await expect(pill).toHaveCount(0);
  });
}

test('the files header shrinks into a bar under the native status bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page);
  await page.goto(`${E2E_ASSET_ORIGIN}/#/modules/documents/user`);
  await page.locator('.user-library-page__heading.page--hero').waitFor();
  await emulateNativeShell(page);

  // The search sits on the sheet under the header and is reachable.
  const searchInput = await page.locator('.user-library-page__search input').boundingBox();
  if (!searchInput) throw new Error('Files search input is not visible.');
  const target = await classAtPoint(page, {
    x: searchInput.x + searchInput.width / 2,
    y: searchInput.y + searchInput.height / 2,
  });
  expect(target).toContain('archive-search__input');

  // Scrolled: the header sticks and its row (back, title) rests right under the status bar.
  // Content long enough to scroll, inside the header's own container (sticky stays within it).
  await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.style.height = '1500px';
    document.querySelector('.user-library-page__heading')?.parentElement?.append(spacer);
    window.scrollTo(0, 300);
  });
  const header = page.locator('.user-library-page__heading');
  await expect(header).toHaveClass(/page--hero-sticky/u);
  const rowTop = () =>
    page.evaluate(() => {
      const row = document.querySelector('.user-library-page__heading .page__above-header');
      const safeTop = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'),
      );
      return (row?.getBoundingClientRect().top ?? 0) - safeTop;
    });
  await expect.poll(rowTop).toBeCloseTo(0, 0);

  // Still there after the viewport changes (a keyboard, a rotation).
  await page.setViewportSize({ width: 390, height: 480 });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await expect.poll(rowTop).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 390, height: 844 });
});

test('removes native status blur from routes without transparent sticky chrome', async ({
  page,
}) => {
  await mountBuiltApp(page);
  for (const route of ['#/assessments', '#/calculators', '#/notes', '#/settings']) {
    await page.goto(`${E2E_ASSET_ORIGIN}/${route}`);
    await page.locator('.app-shell').waitFor();
    await emulateNativeShell(page);
    await expect.poll(() => nativeBlurOpacity(page)).toBe('0');
  }
});

test('hides native status blur on document readers and medical viewers', async ({ page }) => {
  await mountBuiltApp(page);
  await emulateNativeShell(page);
  await page.locator('.app-bottom-nav').getByRole('button', { name: 'База знаний' }).click();
  await page.getByRole('heading', { name: 'Наборы документов' }).waitFor();
  await page.locator('article[aria-label="Открыть набор «Ядро»"]').click();
  await page.getByRole('searchbox', { name: 'Поиск по текущему разделу' }).fill('пневмония');
  await page
    .getByRole('button', { name: /Пневмония/u })
    .first()
    .click();
  await expect(page.locator('.document-page__chrome')).toBeVisible();
  // The page slides in: measure once the back button has settled below the safe area.
  await expect
    .poll(() =>
      page
        .locator('.document-page__back')
        .evaluate((element) => Math.round(element.getBoundingClientRect().top)),
    )
    .toBeGreaterThanOrEqual(24);
  const readerChrome = await page.locator('.document-page__chrome').evaluate((element) => {
    const styles = getComputedStyle(element);
    const backButton = element.querySelector<HTMLElement>('.document-page__back');
    const safeTop = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'),
    );
    return {
      top: element.getBoundingClientRect().top,
      controlTop: backButton?.getBoundingClientRect().top ?? Number.NaN,
      safeTop,
      background: styles.backgroundColor,
    };
  });
  expect(readerChrome.top).toBeCloseTo(0, 0);
  expect(readerChrome.controlTop).toBeGreaterThanOrEqual(readerChrome.safeTop);
  expect(readerChrome.background).not.toBe('rgba(0, 0, 0, 0)');
  await expect.poll(() => nativeBlurOpacity(page)).toBe('0');

  await page.evaluate(() =>
    document.querySelector('.app-shell')?.classList.add('app-shell--medical-image'),
  );
  await expect.poll(() => nativeBlurOpacity(page)).toBe('0');
});

for (const safeTop of [0, 24, 47]) {
  test(`moves the sticky section path with the hidden reader chrome (${safeTop}px)`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await routeClinicalModule(page);
    await mountBuiltApp(page);
    await installClinicalModule(page);

    // One sticky line names the section path; it has no height of its own (the text does not move).
    const heading = page.locator('.reader-section-path');
    await heading.waitFor({ state: 'attached', timeout: 30_000 });
    expect(await heading.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe(
      await page
        .locator('.document-page__chrome')
        .evaluate((element) => getComputedStyle(element).transitionDuration),
    );
    await emulateNativeShell(page);
    await page.evaluate((inset) => {
      document.documentElement.style.setProperty('--safe-area-inset-top', `${inset}px`);
    }, safeTop);
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.evaluate(() => window.scrollTo(0, 450));
    await expect
      .poll(() =>
        page.locator('html').evaluate((root) => root.classList.contains('app-chrome-hidden')),
      )
      .toBe(true);

    await expect
      .poll(() => heading.evaluate((element) => Number.parseFloat(getComputedStyle(element).top)))
      .toBeCloseTo(safeTop - 1, 0);

    const safeFill = await page.locator('.document-overlay-paper').evaluate((paper) => {
      const styles = getComputedStyle(paper, '::before');
      return {
        background: styles.backgroundColor,
        height: styles.height,
        opacity: styles.opacity,
        zIndex: styles.zIndex,
      };
    });
    expect(safeFill.height).toBe(`${safeTop}px`);
    expect(safeFill.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(safeFill.opacity).toBe('1');
    // The strip must be a real layer above the sticky section line and the text, not `z-index:
    // auto` (an undeclared token once dropped it under the paragraphs, so text showed through).
    expect(safeFill.zIndex).not.toBe('auto');
    expect(Number(safeFill.zIndex)).toBeGreaterThan(
      Number(await heading.evaluate((element) => getComputedStyle(element).zIndex)),
    );

    await page.evaluate(() => window.scrollTo(0, 300));
    await expect
      .poll(() =>
        page.locator('html').evaluate((root) => root.classList.contains('app-chrome-hidden')),
      )
      .toBe(false);
  });
}
