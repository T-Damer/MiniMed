import { mountBuiltApp, waitForSearchEditable } from '@localmed/app/e2e/mount-built-app';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

for (const prepared of [true, false]) {
  test(`cold typo lookup ${prepared ? 'with the packaged index' : 'without the optional index'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const asset = '**/content/core-name-index.json.gz';
    let requested = false;
    await page.route(asset, async (route) => {
      requested = true;
      if (prepared) await route.continue();
      else await route.abort();
    });
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const result = document.querySelector('[data-testid="search-results"]');
        if (
          result?.textContent?.toLowerCase().includes('рисперидон') &&
          document.querySelector('[data-testid="search-correction"]')
        ) {
          performance.mark('test:first-corrected-card');
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true, characterData: true });
    });
    await mountBuiltApp(page, { skipLargeCompanionPacks: true, splitNavigation: false });
    await waitForSearchEditable(page);
    await page.getByTestId('search-input').fill('рисперидн');
    const start = performance.now();
    await page.getByTestId('search-submit').click();
    await expect(
      page
        .getByTestId('search-results')
        .getByText(/рисперидон/iu)
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId('search-correction')).toBeVisible();
    console.log(
      `first corrected card (${prepared ? 'prepared' : 'fallback'}): ${Math.round(performance.now() - start)} ms`,
    );
    const marks = await page.evaluate(() =>
      performance
        .getEntriesByType('mark')
        .filter(
          ({ name }) =>
            name.startsWith('minimed:search:') || name === 'minimed:installed-search-ready',
        )
        .map(({ name, startTime }) => [name, Math.round(startTime)]),
    );
    console.log('lookup marks', JSON.stringify(marks));
    expect(requested).toBe(true);
    if (prepared) {
      const firstBeforeModules = await page.evaluate(() => {
        const first = performance.getEntriesByName('test:first-corrected-card')[0]?.startTime;
        const attached = performance.getEntriesByName('minimed:installed-search-ready')[0]
          ?.startTime;
        return first !== undefined && (attached === undefined || first < attached);
      });
      expect(firstBeforeModules).toBe(true);
    }
  });
}
