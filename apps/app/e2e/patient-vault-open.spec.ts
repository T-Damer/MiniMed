import { expect, type Page, test } from '@playwright/test';
import { E2E_ASSET_ORIGIN, mountBuiltApp } from './mount-built-app';

/** Records whether the vault choice dialog was ever attached, even for a single frame. */
async function watchVaultDialog(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = window as unknown as { __vaultDialogSeen?: boolean };
    state.__vaultDialogSeen = false;
    new MutationObserver(() => {
      if (document.querySelector('.patient-vault-dialog')) state.__vaultDialogSeen = true;
    }).observe(document, { childList: true, subtree: true });
  });
}

const vaultDialogSeen = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { __vaultDialogSeen?: boolean }).__vaultDialogSeen);

for (const width of [375, 1280]) {
  test(`a device-key vault opens without flashing a dialog at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await watchVaultDialog(page);
    // Android bridge with a Keystore that wraps the data key; the rest of the native surface
    // answers "nothing installed" so the patients route can open.
    await page.addInitScript(() => {
      Object.assign(window, {
        CapacitorCustomPlatform: { name: 'android' },
        Capacitor: {
          PluginHeaders: [
            {
              name: 'LocalMedPatientVault',
              methods: ['isAvailable', 'wrapKey', 'unwrapKey', 'deleteKey'].map((name) => ({
                name,
                rtype: 'promise',
              })),
            },
          ],
          nativePromise: async (
            plugin: string,
            method: string,
            options: Record<string, string> = {},
          ) => {
            if (plugin !== 'LocalMedPatientVault') throw new Error(`Not mocked: ${plugin}`);
            if (method === 'isAvailable') return { available: true };
            // A 12-byte IV and key + 16-byte tag, the shape a real Keystore wrap has.
            if (method === 'wrapKey')
              return {
                ivBase64: btoa('\0'.repeat(12)),
                ciphertextBase64: btoa(atob(options.keyBase64 ?? '') + '\0'.repeat(16)),
              };
            if (method === 'unwrapKey')
              return { keyBase64: btoa(atob(options.ciphertextBase64 ?? '').slice(0, 32)) };
            return {};
          },
        },
      });
    });
    await mountBuiltApp(page, { skipLargeCompanionPacks: true });
    await page.goto(`${E2E_ASSET_ORIGIN}/#/notes/patients`);

    await expect(page.getByRole('button', { name: 'Новый пациент', exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('.patient-workspace__empty')).toContainText('Карточек пока нет');
    expect(await vaultDialogSeen(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath(`patients-native-${width}.png`) });
  });

  test(`the browser creates its encrypted vault silently at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await watchVaultDialog(page);
    await mountBuiltApp(page, { skipLargeCompanionPacks: true });
    await page.goto(`${E2E_ASSET_ORIGIN}/#/notes/patients`);

    // No blocking sheet and no consent button: the list is there at once, the explanation sits
    // behind the «?» of the header.
    await expect(page.getByRole('button', { name: 'Новый пациент', exact: true })).toBeVisible({
      timeout: 30_000,
    });
    expect(await vaultDialogSeen(page)).toBe(false);
    await expect(page.getByRole('button', { name: 'Понятно, продолжить' })).toHaveCount(0);
    const add = page.getByRole('button', { name: 'Новый пациент', exact: true });
    await expect(add).toBeVisible();
    await expect(page.getByRole('button', { name: 'Добавить пациента' })).toHaveCount(0);
    await expect
      .poll(() =>
        add.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const right = window.innerWidth - rect.right;
          const bottom = window.innerHeight - rect.bottom;
          return right >= 0 && right <= 16 && bottom >= 0 && bottom <= 120;
        }),
      )
      .toBe(true);

    // The floating action stays reachable even when the search row has scrolled away.
    await expect(page.getByTestId('patient-workspace-search')).toBeVisible();
    await page.evaluate(() => {
      const workspace = document.querySelector<HTMLElement>('.patient-workspace');
      if (workspace) workspace.style.minHeight = '120rem';
      window.scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(add).toBeInViewport();
    // The patient action must remain above any backdrop and receive the tap after scrolling.
    await expect
      .poll(() =>
        add.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const hit = document.elementFromPoint(
            bounds.x + bounds.width / 2,
            bounds.y + bounds.height / 2,
          );
          return element.contains(hit);
        }),
      )
      .toBe(true);
    await add.click();
    await expect(page.getByText('Новая карточка пациента', { exact: true }).first()).toBeVisible();
    await page.goBack();
    await expect(add).toBeVisible();
  });
}

test('the explanation of the patient storage sits behind the «?» of the list', async ({ page }) => {
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await page.goto(`${E2E_ASSET_ORIGIN}/#/notes/patients`);
  await expect(page.getByRole('button', { name: 'Новый пациент', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/шифруются/u)).toHaveCount(0);
  await page.getByRole('button', { name: 'Где хранятся карточки' }).click();
  await expect(page.getByText(/шифруются/u).first()).toBeVisible();
});
