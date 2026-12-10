import { expect, test } from '@playwright/test';
import { mountBuiltApp, waitForSearchReady } from './mount-built-app';

test.describe('Apple Clean theme and redesigned multitasking / floating-window dock', () => {
  test('switches to Clean theme in light & dark modes and keeps BottomNav centered with unified satellite pill', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mountBuiltApp(page, {
      skipLargeCompanionPacks: true,
      localStorage: {
        'minimed.app-preferences.v1': JSON.stringify({
          clinicalTabsEnabled: true,
          floatingWindowsEnabled: true,
          specialtyProfiles: ['minimed.clinical.cardiology-vascular.ru'],
          specialtyPromptSeen: true,
        }),
      },
    });
    await waitForSearchReady(page);

    // 1. Open Settings via «?» -> Настройки -> Внешний вид and switch Стиль интерфейса to «Чистый (Apple)».
    await page.getByRole('button', { name: 'Справка', exact: true }).click();
    await page.getByRole('button', { name: /Настройки/u }).click();
    await expect(
      page.locator('.app-bottom-nav').getByRole('button', { name: 'Настройки' }),
    ).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: /^Внешний вид/u }).click();
    const styleControl = page.getByTestId('settings-theme-style');
    await expect(styleControl).toBeVisible();
    await styleControl.getByText('Чистый (Apple)').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme-style', 'clean');
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'playwright/clean-light-settings.png' });

    // 2. Return to Search. The multitasking control is in the bottom nav.
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Поиск' }).click();
    await expect(page.locator('.search-home')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'playwright/clean-light-home.png' });

    // Open a calculator so Clinical Tabs (2+ tabs) appears in the satellite capsule.
    await page.locator('.search-quick-access__chip').nth(1).click();
    await expect(
      page.locator('.app-bottom-nav').getByRole('button', { name: 'Многозадачность' }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('clinical-tabs-button')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'playwright/clean-light-tray-both.png' });

    const navCenterDelta = await page.locator('.app-bottom-nav').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return Math.abs(box.left + box.width / 2 - window.innerWidth / 2);
    });
    expect(navCenterDelta).toBeLessThanOrEqual(1.5);
    const wingLeft = await page
      .getByTestId('app-bottom-wing-left')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(wingLeft).toBeGreaterThanOrEqual(4);

    // Open redesigned Clinical Tabs switcher modal.
    await page.getByTestId('clinical-tabs-button').click();
    await expect(page.locator('.clinical-tabs-grid')).toBeVisible();
    await page.waitForTimeout(260);
    await page.screenshot({ path: 'playwright/clean-light-tabs-modal.png' });
    await page.keyboard.press('Escape');

    // 3. Switch to Dark mode in Clean theme and verify OLED dark Home.
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Поиск' }).click();
    await page.getByRole('button', { name: 'Справка', exact: true }).click();
    await page.getByRole('button', { name: /Настройки/u }).click();
    await page.getByRole('link', { name: /^Внешний вид/u }).click();
    await page.getByText('Тёмная', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme-style', 'clean');

    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Поиск' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'playwright/clean-dark-home.png' });
  });
});
