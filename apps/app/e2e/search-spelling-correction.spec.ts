import { mountBuiltApp, waitForSearchEditable } from '@localmed/app/e2e/mount-built-app';
import { expect, test } from '@playwright/test';

// A word misspelt in its first letters finds the name it meant; the box shows the wrong letter
// struck out and the right one added, and a tap puts the corrected word in the box.
test('a misspelt first letter is corrected in the search box', async ({ page }) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  const input = page.getByTestId('search-input');
  await waitForSearchEditable(page);

  await input.fill('оменция');
  await page.getByTestId('search-submit').click();
  const correction = page.getByTestId('search-correction');
  await expect(correction).toBeVisible({ timeout: 30_000 });
  await expect(correction.locator('.search-correction__piece--removed')).toHaveText('о');
  await expect(correction.locator('.search-correction__piece--added')).toHaveText('а');
  await expect(
    page
      .getByTestId('search-results')
      .getByText(/аменция/iu)
      .first(),
  ).toBeVisible();

  // A tap on the plain text reaches the field and hides the correction for editing.
  const plainText = await correction
    .locator('.search-correction__piece[aria-hidden]')
    .boundingBox();
  expect(plainText).not.toBeNull();
  if (!plainText) throw new Error('Unchanged correction text is not visible');
  await page.mouse.click(plainText.x + plainText.width / 2, plainText.y + plainText.height / 2);
  await expect(correction).toHaveCount(0);
  await expect(input).toHaveValue('оменция');

  await page.getByTestId('search-submit').click();
  await expect(correction).toBeVisible({ timeout: 30_000 });
  await correction.getByRole('button', { name: 'Исправить на «аменция»' }).click();
  await expect(input).toHaveValue('аменция');
  await expect(correction).toHaveCount(0);

  await input.fill('аменция');
  await page.getByTestId('search-submit').click();
  await expect(
    page
      .getByTestId('search-results')
      .getByText(/аменция/iu)
      .first(),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('search-correction')).toHaveCount(0);
});

test('two misspellings find risperidone without a misleading down arrow for one result', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true, splitNavigation: false });
  await waitForSearchEditable(page);
  const input = page.getByTestId('search-input');
  for (const query of ['исперидон', 'респередон']) {
    await input.fill(query);
    await page.getByTestId('search-submit').click();
    const correction = page.getByTestId('search-correction');
    await expect(
      correction.getByRole('button', { name: /Исправить на «рисперидон»/iu }).first(),
    ).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      page
        .getByTestId('search-results')
        .getByText(/рисперидон/iu)
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId('search-more-below')).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() =>
          Math.max(0, (document.scrollingElement?.scrollHeight ?? 0) - window.innerHeight),
        ),
      )
      .toBeLessThanOrEqual(2);
  }
});

// A corrected class must run the complete catalogue lookup, not just the quick name pass.
test('spelling correction preserves the drug class and its result documents', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await waitForSearchEditable(page);
  const input = page.getByTestId('search-input');
  const card = page.getByTestId('drug-class-card');
  const drugIds = () =>
    page
      .getByTestId('search-result')
      .filter({ has: page.getByTestId('atc-match') })
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-document-id')).sort());
  await input.fill('макролиды');
  await page.getByTestId('search-submit').click();
  await expect(card).toContainText('Макролиды', { timeout: 60_000 });
  await expect(page.getByTestId('atc-match').first()).toBeVisible();
  const expected = await drugIds();
  expect(expected.length).toBeGreaterThan(1);
  await input.fill('макролды');
  await page.getByTestId('search-submit').click();
  await expect(page.getByTestId('search-correction')).toBeVisible({ timeout: 60_000 });
  await expect(card).toContainText('Макролиды', { timeout: 60_000 });
  await expect.poll(drugIds, { timeout: 60_000 }).toEqual(expected);
  await expect(input).toHaveValue('макролды');
});
