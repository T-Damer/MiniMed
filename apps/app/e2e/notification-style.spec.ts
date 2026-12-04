import { expect, test } from '@playwright/test';
import { mountBuiltApp } from './mount-built-app';

test('a notice sits at the top edge as a rounded, shadowed paper card', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mountBuiltApp(page, { splitNavigation: false, skipLargeCompanionPacks: true });
  await page.getByRole('button', { name: 'Мои файлы', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Ваши документы' })).toBeVisible();
  await page.getByLabel('Загрузить документы').setInputFiles({
    name: 'выписка.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Выписка для проверки вида уведомления.'),
  });

  const notice = page.locator('.app-notification').filter({ hasText: 'Добавлен документ' });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute('data-mounted', 'true');
  await expect
    .poll(() => notice.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('1');
  const look = await notice.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      top: element.getBoundingClientRect().top,
      radius: Number.parseFloat(style.borderTopLeftRadius),
      shadow: style.boxShadow,
      background: style.backgroundImage,
      duration: style.transitionDuration,
    };
  });
  // Far higher than the old 4.5 rem under the safe area: level with the route controls.
  expect(look.top).toBeLessThan(40);
  expect(look.radius).toBeGreaterThanOrEqual(16);
  expect(look.shadow).not.toBe('none');
  // The paper texture of `.paper-card`.
  expect(look.background).toContain('repeating-linear-gradient');
  // Motion tokens: nothing longer than 300 ms.
  for (const duration of look.duration.split(',')) {
    expect(Number.parseFloat(duration)).toBeLessThanOrEqual(0.3);
  }
  await page.screenshot({ path: testInfo.outputPath('notice-paper-375.png') });
});

test('swiping a real toast dismisses it without activating the action underneath', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, { splitNavigation: false, skipLargeCompanionPacks: true });
  await page.getByRole('button', { name: 'Скрыть полезные функции' }).click();
  const notice = page
    .locator('.app-notification')
    .filter({ hasText: 'Вернуть можно в настройках' });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCSS('pointer-events', 'auto');
  await expect(notice).toHaveAttribute('data-mounted', 'true');
  await expect(notice).toHaveCSS('opacity', '1');
  const box = await notice.boundingBox();
  if (!box) throw new Error('No toast box');
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + 64;
  const y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: x + 130, y }],
  });
  await expect(notice).toHaveAttribute('data-swiped', 'true', { timeout: 1000 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(notice).toHaveCount(0, { timeout: 1000 });
  await expect(page).toHaveURL(/#\/search$/u);
});
