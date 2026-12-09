import { expect, test } from '@playwright/test';

import { mountBuiltApp } from './mount-built-app';

const HEADER_VIEWPORTS = [
  { name: 'iPhone SE / mini (375×812)', width: 375, height: 812, safeTop: 0, safeBottom: 0 },
  {
    name: 'iOS PWA standalone (393×852, safe-top 59px, safe-bottom 34px)',
    width: 393,
    height: 852,
    safeTop: 59,
    safeBottom: 34,
  },
  { name: 'iPad mini portrait (744×1133)', width: 744, height: 1133, safeTop: 24, safeBottom: 20 },
  { name: 'Desktop (1280×800)', width: 1280, height: 800, safeTop: 0, safeBottom: 0 },
] as const;

for (const vp of HEADER_VIEWPORTS) {
  test(`КР catalog uses standard Page header without overlapping first card or bottom bar (${vp.name})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await mountBuiltApp(page, { splitNavigation: false, skipLargeCompanionPacks: true });

    if (vp.safeTop > 0 || vp.safeBottom > 0) {
      await page.evaluate(
        ({ safeTop, safeBottom }) => {
          document.documentElement.style.setProperty('--safe-area-inset-top', `${safeTop}px`);
          document.documentElement.style.setProperty('--safe-area-inset-bottom', `${safeBottom}px`);
          document.documentElement.style.setProperty('--safe-top', `${safeTop}px`);
          document.documentElement.style.setProperty('--safe-bottom', `${safeBottom}px`);
          document.documentElement.style.setProperty('--nav-safe-bottom', `${safeBottom}px`);
          document.querySelector('.app-shell')?.classList.add('app-shell--native');
        },
        { safeTop: vp.safeTop, safeBottom: vp.safeBottom },
      );
    }

    await page.evaluate(() => {
      window.location.hash = '#/modules/documents/recommendations';
    });

    const header = page.locator('header.page.module-page-header.page--hero');
    await expect(header).toBeVisible();
    await expect(header).toHaveClass(/page--header-search/u);
    await expect(page.getByTestId('module-catalog-header-search')).toBeVisible();

    const firstCard = page.locator('.recommendation-section-card').first();
    await expect(firstCard).toBeVisible();

    // Let PageHero ResizeObserver / rAF layout measurements settle.
    await page.waitForTimeout(250);

    const layout = await page.evaluate(() => {
      const hdr = document.querySelector<HTMLElement>('header.page.module-page-header');
      const row = hdr?.querySelector<HTMLElement>('.page__above-header');
      const backBtn = hdr?.querySelector<HTMLElement>('.page__left-actions button');
      const searchBox = hdr?.querySelector<HTMLElement>('.page-header-search');
      const card = document.querySelector<HTMLElement>('.recommendation-section-card');
      if (!hdr || !row || !backBtn || !searchBox || !card) return null;
      const hdrRect = hdr.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const backRect = backBtn.getBoundingClientRect();
      const searchRect = searchBox.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      return {
        hdrZ: Number.parseInt(getComputedStyle(hdr).zIndex || '0', 10),
        hdrTop: hdrRect.top,
        hdrBottom: hdrRect.bottom,
        rowTop: rowRect.top,
        rowBottom: rowRect.bottom,
        backLeft: backRect.left,
        backRight: backRect.right,
        searchLeft: searchRect.left,
        searchRight: searchRect.right,
        cardTop: cardRect.top,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });

    expect(layout).not.toBeNull();
    expect(layout?.overflowX ?? 999).toBeLessThanOrEqual(1);
    expect(layout?.hdrZ ?? 0).toBeGreaterThanOrEqual(20);
    // Header row sits below safe-area inset and never collides with back button / search input.
    expect(layout?.rowTop ?? -1).toBeGreaterThanOrEqual(vp.safeTop - 1);
    expect(layout?.backRight ?? 999).toBeLessThanOrEqual((layout?.searchLeft ?? 0) + 1);
    // First card starts strictly below the header — zero overlap on «Инфекционные болезни и эпидемиология».
    expect(layout?.cardTop ?? -1).toBeGreaterThanOrEqual((layout?.hdrBottom ?? 999) - 2);

    // Scroll down: sticky header stays on top of scrolled cards (correct z-index & layer).
    await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' }));
    await page.waitForTimeout(150);
    const hitHeaderOnScroll = await page.evaluate(() => {
      const search = document.querySelector<HTMLElement>(
        'header.module-page-header .page-header-search',
      );
      if (!search) return false;
      const rect = search.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) return false;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit?.closest('header.module-page-header'));
    });
    expect(hitHeaderOnScroll).toBe(true);

    // Scroll to the very bottom: last card clears the floating bottom bar completely.
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    );
    await page.waitForTimeout(150);
    const bottomClearance = await page.evaluate(() => {
      const cards = document.querySelectorAll<HTMLElement>('.recommendation-section-card');
      const lastCard = cards.item(cards.length - 1);
      const nav = document.querySelector<HTMLElement>('.app-bottom-nav');
      if (!lastCard || !nav) return null;
      return {
        lastBottom: lastCard.getBoundingClientRect().bottom,
        navTop: nav.getBoundingClientRect().top,
      };
    });
    expect(bottomClearance).not.toBeNull();
    expect(bottomClearance?.lastBottom ?? 9999).toBeLessThanOrEqual(
      (bottomClearance?.navTop ?? 0) + 2,
    );
  });
}

test('indications & contraindications modal shows full expandable text and KR cards without clipping across widths', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 393, height: 852 });
  await mountBuiltApp(page, {
    splitNavigation: false,
    skipLargeCompanionPacks: true,
    waitForCore: true,
  });

  // Search for Lipopolysaccharide (Пирогенал / Липополисахарид) and open its drug screen.
  await page.getByTestId('search-input').fill('Пирогенал');
  await page.getByTestId('search-submit').click();

  const drugHit = page
    .locator('[data-testid="search-results"] a, [data-testid="search-results"] button')
    .filter({ hasText: /Липополисахарид|Пирогенал/iu })
    .first();
  await expect(drugHit).toBeVisible({ timeout: 30_000 });
  await drugHit.click();

  const indicationsTile = page.getByTestId('drug-tile-indications');
  await expect(indicationsTile).toBeVisible({ timeout: 30_000 });
  await indicationsTile.click();

  const modal = page.getByTestId('drug-uni-modal-indications');
  await expect(modal).toBeVisible();

  for (const width of [320, 375, 393, 768]) {
    await page.setViewportSize({ width, height: 812 });
    await page.waitForTimeout(120);

    const metrics = await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>('[data-testid="drug-uni-modal-indications"]');
      const tabs = m?.querySelector<HTMLElement>('.drug-uni-tabs');
      const items = [...(m?.querySelectorAll<HTMLElement>('.drug-uni-clinical-item') ?? [])];
      const krButtons = [...(m?.querySelectorAll<HTMLElement>('.drug-uni-kr-btn') ?? [])];
      const krTitles = [...(m?.querySelectorAll<HTMLElement>('.drug-uni-kr-btn__title') ?? [])];
      if (!m || !tabs) return null;
      return {
        modalOverflowX: m.scrollWidth - m.clientWidth,
        tabsHeight: tabs.getBoundingClientRect().height,
        itemCount: items.length,
        maxItemOverflowX: Math.max(0, ...items.map((el) => el.scrollWidth - el.clientWidth)),
        maxKrOverflowX: Math.max(0, ...krButtons.map((el) => el.scrollWidth - el.clientWidth)),
        maxKrTitleClipY: Math.max(0, ...krTitles.map((el) => el.scrollHeight - el.clientHeight)),
      };
    });

    expect(metrics, `width ${width}`).not.toBeNull();
    expect(metrics?.itemCount ?? 0, `width ${width}`).toBeGreaterThan(0);
    expect(metrics?.modalOverflowX ?? 999, `width ${width}`).toBeLessThanOrEqual(1);
    expect(metrics?.tabsHeight ?? 999, `width ${width}`).toBeLessThanOrEqual(64);
    expect(metrics?.maxItemOverflowX ?? 999, `width ${width}`).toBeLessThanOrEqual(1);
    expect(metrics?.maxKrOverflowX ?? 999, `width ${width}`).toBeLessThanOrEqual(1);
    expect(metrics?.maxKrTitleClipY ?? 999, `width ${width}`).toBeLessThanOrEqual(2);
  }

  // Long indication expands on tap («Показать ещё») and reveals full auto-height text with zero clipping.
  await page.setViewportSize({ width: 375, height: 812 });
  const toggle = modal.locator('.drug-uni-clinical-item__toggle').first();
  if ((await toggle.count()) > 0) {
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText('Показать ещё');
    const collapsedHeight = (await toggle.boundingBox())?.height ?? 0;
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toContainText('Свернуть');
    await expect(toggle).toContainText('пиротерапии');
    const expandedHeight = (await toggle.boundingBox())?.height ?? 0;
    expect(expandedHeight).toBeGreaterThan(collapsedHeight + 60);
  }

  // Switch to «Противопоказания» tab and verify zero clipping/overflow there too.
  await modal.getByRole('tab', { name: /Противопоказания/u }).click();
  const contraMetrics = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(
      '[data-testid="drug-uni-modal-indications"] .drug-uni-modal__panel:not(.drug-uni-modal__panel--hidden)',
    );
    const items = [...(panel?.querySelectorAll<HTMLElement>('.drug-uni-clinical-item') ?? [])];
    return {
      count: items.length,
      maxOverflowX: Math.max(0, ...items.map((el) => el.scrollWidth - el.clientWidth)),
      maxClipY: Math.max(
        0,
        ...items.map((el) => {
          const text = el.querySelector<HTMLElement>('.drug-uni-clinical-item__text');
          return text ? text.scrollHeight - text.clientHeight : 0;
        }),
      ),
    };
  });
  expect(contraMetrics.count).toBeGreaterThan(0);
  expect(contraMetrics.maxOverflowX).toBeLessThanOrEqual(1);
  expect(contraMetrics.maxClipY).toBeLessThanOrEqual(2);
});
