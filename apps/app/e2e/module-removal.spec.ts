import {
  CLINICAL_DOCUMENT_ROUTE,
  CLINICAL_POINTER_ID,
  installClinicalModule,
  routeClinicalModule,
} from '@localmed/app/e2e/clinical-module-fixture';
import { E2E_ASSET_ORIGIN, mountBuiltApp } from '@localmed/app/e2e/mount-built-app';
import { expect, test } from '@playwright/test';

// DL1: select an installed specialty in Settings → Загрузки, then use floating removal,
// a confirmation that says what is freed, and the section is back to «not downloaded». The module
// bytes are a local release copy (docs/data-ledger.json); skipped when it is absent.
test('an installed section is removed from Settings → Загрузки after a confirmation', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await routeClinicalModule(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await mountBuiltApp(page, {
    skipLargeCompanionPacks: true,
    waitForCore: true,
    splitNavigation: false,
  });
  await installClinicalModule(page);

  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByRole('link', { name: /Загрузки и разделы/u }).click();
  const items = page.locator('.section-downloads__item');
  await expect(items.first()).toBeVisible({ timeout: 60_000 });
  const removeButtons = page.getByRole('button', {
    name: 'Удалить выбранные разделы с устройства',
  });
  await expect(removeButtons).toHaveCount(0);
  const section = items.filter({ hasText: 'Кардиология' });
  const check = section.locator('.section-downloads__select .section-downloads__check');
  await check.check();
  await expect(removeButtons).toBeVisible();
  await check.uncheck();
  await expect(removeButtons).toHaveCount(0);
  await check.check();
  await page.screenshot({ path: 'playwright/160-selected-row-320.png' });

  await page.mouse.wheel(0, 1700);
  const scrollTop = page.getByRole('button', { name: 'Наверх', exact: true });
  await expect(scrollTop).toBeVisible();
  await expect(scrollTop).toHaveClass(/scroll-top-button--shown/u);
  const scrollBox = await scrollTop.boundingBox();
  expect(scrollBox?.x).toBeGreaterThan(250);
  await expect(
    page.locator('.section-downloads__row .section-downloads__remove-selection'),
  ).toHaveCount(0);
  await page.screenshot({ path: 'playwright/160-selected-320.png' });

  await scrollTop.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(2);
  await expect(check).toBeChecked();

  // Cancel keeps everything.
  await removeButtons.click();
  const dialog = page.getByRole('alertdialog', { name: 'Удалить выбранное с устройства?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Освободится около \d/u);
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(check).toBeChecked();
  await expect(removeButtons).toHaveCount(1);

  // Confirm: the recommendation is gone from the device and the section can be downloaded again.
  await removeButtons.click();
  await dialog.getByRole('button', { name: 'Удалить' }).click();
  await expect(removeButtons).toHaveCount(0, { timeout: 60_000 });

  const pointer = `${E2E_ASSET_ORIGIN}/#/modules/documents/d/${Buffer.from(CLINICAL_POINTER_ID).toString('base64url')}`;
  // The search core reconnects in the background; a reload proves what is stored on the device.
  await page.reload();
  await page.goto(pointer);
  await expect(page.locator('.document-module-pointer__action')).toBeVisible({ timeout: 60_000 });
  await page.goto(CLINICAL_DOCUMENT_ROUTE);
  await expect(page.locator('.document-module-pointer__action')).toBeVisible({ timeout: 60_000 });
});
