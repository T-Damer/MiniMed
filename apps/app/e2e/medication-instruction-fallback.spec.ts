import { expect, type Page, test } from '@playwright/test';
import {
  installMedicationGroup,
  installMedicationModule,
  routeInstructionModule,
  routeMedicationModule,
} from './medication-module-fixture';
import { E2E_ASSET_ORIGIN, mountBuiltApp } from './mount-built-app';

// ADR-0023: a product without a text of its own shows another registration's text of the same МНН
// under an unmissable label. Installs the smallest ЕСКЛП group and its ГРЛС instruction module from
// their published bytes (local release copies, see docs/data-ledger.json); skipped when absent.
const SHOTS = process.env['MED3_SHOTS'];

/** Light and dark screenshots of the label block and of the screen around it (opt-in: MED3_SHOTS). */
async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  const block = page.locator('.document-instruction-fallback');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await block.scrollIntoViewIfNeeded();
    await page.evaluate(() =>
      document
        .querySelector('.document-instruction-fallback')
        ?.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await page.screenshot({ path: `${SHOTS}/${name}-${colorScheme}.png` });
    await block.screenshot({ path: `${SHOTS}/${name}-${colorScheme}-block.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function openCatalogProduct(page: Page, name: string): Promise<void> {
  await page.goto(`${E2E_ASSET_ORIGIN}/#/modules/documents/medications`);
  await page.getByRole('searchbox', { name: 'Поиск по препаратам' }).fill(name);
  await page.locator('.medication-product-card').first().click({ timeout: 60_000 });
  await expect(page.locator('.drug-header__title')).toBeVisible({ timeout: 30_000 });
}

test('a product without its own text shows another registration’s text with a label', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await routeMedicationModule(page);
  await routeInstructionModule(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, {
    skipLargeCompanionPacks: true,
    localStorage: {
      'minimed.app-preferences.v1': JSON.stringify({ experimentalModulesEnabled: true }),
    },
  });
  await installMedicationModule(page);

  // Level 1: Албендазол-Эдвансд has no text of its own; same МНН, form and strength exist.
  await openCatalogProduct(page, 'Албендазол-Эдвансд');
  // The drug module brought the group's instructions in the same step (owner 2026-10-20); the
  // offer appears only while they are still missing.
  const offer = page.locator('.document-medication-product__offer-button');
  if (await offer.isVisible({ timeout: 20_000 }).catch(() => false)) {
    await offer.click({ force: true });
  }

  const fallback = page.locator('.document-instruction-fallback');
  await expect(fallback).toBeVisible({ timeout: 180_000 });
  await expect(fallback.locator('.document-instruction-fallback__label')).toHaveText(
    'Инструкция другого производителя: то же вещество, форма и дозировка',
  );
  await expect(fallback.locator('.document-instruction-fallback__warnings')).toHaveCount(0);
  await expect(fallback).toContainText('Препарат-источник');
  await expect(fallback).toContainText('Регистрация');
  await expect(fallback).toContainText('Это не инструкция выбранного препарата');
  // The donor's own provenance is under «⋯» → «Информация» (owner 2026-10-20).
  // The product's own source line («⋯» → «Информация») never claims a ГРЛС text for it.
  await page.getByRole('button', { name: 'Меню действий' }).click();
  await page.getByTestId('document-info').click();
  await expect(page.getByTestId('drug-reference-sources')).not.toContainText('ГРЛС');
  await page.keyboard.press('Escape');
  await shoot(page, 'level1');

  // The «Кратко» side stays the product's own card; the tab note names the fallback.
  await expect(page.locator('.document-medication-product__reading-note')).toContainText(
    'инструкция другого производителя',
  );

  // Level 2: a different strength (or form wording) says so in the label and warns about it.
  await openCatalogProduct(page, 'Гельминтокс');
  await page.getByRole('radio', { name: 'Инструкция' }).check({ force: true });
  const warned = page.locator('.document-instruction-fallback');
  await expect(warned).toBeVisible({ timeout: 60_000 });
  await expect(warned.locator('.document-instruction-fallback__label')).toHaveText(
    'Инструкция другого производителя: то же вещество, есть отличия',
  );
  await expect(warned.locator('.document-instruction-fallback__warnings')).toContainText(
    'проверьте дозы',
  );
  await shoot(page, 'level2');

  // A product with an own text shows no fallback.
  await openCatalogProduct(page, 'Вермокс');
  await page.getByRole('radio', { name: 'Инструкция' }).check({ force: true });
  // The instruction's source rows are under «⋯» → «Информация» (owner 2026-10-20): wait for its text.
  await expect(page.locator('.document-overlay-section__paragraph').first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('.document-instruction-fallback')).toHaveCount(0);
});

// While an installed leaflet is still being read, the already-rendered card must not look complete.
test('a trade-name reader indicates the pending instruction even with an early drug card', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await routeMedicationModule(page);
  await routeInstructionModule(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message: unknown,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      type Call = { method?: string; args?: readonly unknown[] };
      const request = message as Call & { calls?: readonly Call[] };
      const calls = request.calls ?? [request];
      const root = document.documentElement.dataset;
      const delayCatalog =
        root.delayCatalog === 'true' &&
        calls.some(
          (call) => call.method === 'getDocument' && call.args?.[1] === 'medication-catalog',
        );
      const delayInstruction =
        root.delayInstruction === 'true' &&
        calls.some(
          (call) =>
            (call.method === 'getDocument' || call.method === 'getSectionsByDocument') &&
            typeof call.args?.[0] === 'string' &&
            /^drug\.(rf|eaeu)\./.test(call.args[0]),
        );
      if (delayCatalog || delayInstruction) {
        if (delayCatalog) root.catalogRequested = 'true';
        if (delayInstruction) root.instructionRequested = 'true';
        const event = delayCatalog ? 'resume-test-catalog' : 'resume-test-instruction';
        document.addEventListener(event, () => Reflect.apply(post, this, [message, options]), {
          once: true,
        });
        return;
      }
      Reflect.apply(post, this, [message, options]);
    };
  });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await installMedicationGroup(
    page,
    'core.catalog.pointer.medication.esklp.mnn.албендазол-062d3e89c1c0b8dd',
    'esklp.mnn.албендазол',
  );
  await page.evaluate(() => {
    document.documentElement.dataset.delayCatalog = 'true';
  });
  await page.goto(`${E2E_ASSET_ORIGIN}/#/modules/documents/medications`);
  await expect(page.locator('html')).toHaveAttribute('data-catalog-requested', 'true');
  await expect(
    page.getByRole('progressbar', { name: 'Загрузка каталога препаратов' }),
  ).toBeInViewport();
  await page.evaluate(() => {
    delete document.documentElement.dataset.delayCatalog;
    document.dispatchEvent(new Event('resume-test-catalog'));
  });
  await page.getByRole('searchbox', { name: 'Поиск по препаратам' }).fill('Вермокс');
  await page.evaluate(() => {
    document.documentElement.dataset.delayInstruction = 'true';
  });
  await page
    .locator('.medication-product-card')
    .filter({ hasText: 'Вермокс' })
    .first()
    .click({ timeout: 60_000 });
  await expect(page.locator('.drug-header__title')).toBeVisible();
  const instructionTab = page.getByRole('radio', { name: 'Инструкция' });
  if (!(await instructionTab.isChecked())) await instructionTab.check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-instruction-requested', 'true');
  const sourceProgress = page.getByRole('progressbar', { name: 'Загрузка текста документа' });
  await expect(sourceProgress).toBeInViewport({ timeout: 2_000 });
  await expect(sourceProgress).not.toHaveAttribute('value', /.+/);
  await expect(page.locator('.document-overlay-paper__pending')).toBeAttached();
  await page.evaluate(() => {
    delete document.documentElement.dataset.delayInstruction;
    document.dispatchEvent(new Event('resume-test-instruction'));
  });
  await expect(page.locator('.document-overlay-section__paragraph').first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('.document-overlay-paper__pending')).toHaveCount(0);
});
