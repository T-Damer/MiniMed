import { mountBuiltApp } from '@localmed/app/e2e/mount-built-app';
import { expect, test } from '@playwright/test';

test('files and settings retain content during quick tab changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, { splitNavigation: false, skipLargeCompanionPacks: true });
  const nav = page.locator('.app-bottom-nav');
  const files = nav.getByRole('button', { name: 'Мои файлы', exact: true });
  const settings = page.getByRole('button', { name: 'Настройки', exact: true });
  await files.click();
  await expect(page.getByRole('region', { name: 'Ваши документы' })).toBeVisible();
  await page.getByLabel('Загрузить документы').setInputFiles({
    name: 'motion-test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Проверка файлов'),
  });
  await expect(page.getByTestId('user-library-kind-documents')).toContainText('1');
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await nav.getByRole('button', { name: 'Поиск', exact: true }).click();
    await settings.click();
    await expect(page.getByRole('link', { name: /^Основные/u })).toBeVisible();
    await files.click();
    await expect(page.getByTestId('user-library-kind-documents')).toContainText('1');
  }
  await page.getByTestId('user-library-kind-documents').getByRole('button').click();
  await expect(page.getByText('motion-test', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Назад к вашим файлам' }).click();
  await expect(page.getByTestId('user-library-kind-documents')).toContainText('1');
});
