import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { contrastFindings } from './contrast';
import { createDoctorCard } from './diary-fixtures';
import { E2E_ASSET_ORIGIN, mountBuiltApp } from './mount-built-app';
import { openPatientPanel } from './patient-list';

// Owner report 2026-11-13 (FORMDIARY-UI1): a note template («бланк», Files → «Ваши шаблоны»)
// showed on the bare desk, its edit mode was a small note box with a doubled, misaligned title,
// the full-screen toolbar hung below the header with a gap; «Выдать дневник» had almost no styles;
// the patient avatar was dark letters on the dark header band.
//
// FDUI_CAPTURE_DIR=<dir> FDUI_LABEL=before|after saves each step at the test's width in both
// colour schemes before its assertions, so the same spec photographs a build without the fixes.

const CAPTURE_DIR = process.env['FDUI_CAPTURE_DIR'];
const LABEL = process.env['FDUI_LABEL'] ?? 'after';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'wide', width: 1280, height: 800 },
] as const;

async function capture(page: Page, width: string, name: string): Promise<void> {
  if (!CAPTURE_DIR) return;
  const directory = resolve(CAPTURE_DIR);
  mkdirSync(directory, { recursive: true });
  await page.evaluate(() => {
    for (const toast of document.querySelectorAll('[data-sonner-toast]')) toast.remove();
  });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${directory}/${name}-${width}-${scheme}-${LABEL}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function box(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await locator.boundingBox();
  if (!found) throw new Error('element has no box');
  return found;
}

/** Files → «Ваши шаблоны» → the example «Осмотр на дому»: its editable copy opens in the reader. */
async function openExampleTemplate(page: Page): Promise<void> {
  await page.goto(`${E2E_ASSET_ORIGIN}/#/notes/templates`);
  await page.getByText('Осмотр на дому', { exact: true }).first().click();
  await expect(page.locator('.note-markdown-wysiwyg__surface')).toBeVisible({ timeout: 60_000 });
}

test('a plain-text note opens directly and flushes a pending change on browser back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountBuiltApp(page, { skipLargeCompanionPacks: true });
  await page.goto(`${E2E_ASSET_ORIGIN}/#/modules/documents/user`);
  const source = 'Первая строка. '.repeat(120);
  await page.locator('.user-library-page__file-input').setInputFiles({
    name: 'example-note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(source),
  });
  await page.locator('.user-library-card').filter({ hasText: 'example-note' }).click();
  const reader = page.locator('.user-document-reader');
  const title = reader.getByRole('textbox', { name: 'Название записи' });
  const body = reader.getByRole('textbox', { name: 'Текст черновика' });
  await expect(body).toHaveValue(source);
  await title.fill('Тестовая заметка');
  await body.fill(source + '\nНовый текст');
  await expect(reader.getByRole('button', { name: 'Сохранить черновик' })).toHaveCount(0);
  await page.goBack();
  await page.locator('.user-library-card').filter({ hasText: 'Тестовая заметка' }).click();
  await expect(title).toHaveValue('Тестовая заметка');
  await expect(body).toHaveValue(source + '\nНовый текст');
});

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.name} width`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('a note template is a sheet of paper and is edited as a full page', async ({ page }) => {
      test.setTimeout(180_000);
      await mountBuiltApp(page, { skipLargeCompanionPacks: true });
      await openExampleTemplate(page);
      const editor = page.locator('.note-markdown-editor--fullscreen');
      await expect(editor).toBeVisible();
      await capture(page, viewport.name, 'template-edit');

      // An editable template opens on paper immediately, without a separate read-only screen.
      const paper = editor.locator('.document-overlay-paper');
      const padding = await paper.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).paddingLeft),
      );
      expect(padding).toBeGreaterThan(8);
      const page_ = await box(editor);
      expect(page_.width).toBeGreaterThanOrEqual(viewport.width - 1);
      await expect(editor.getByRole('textbox', { name: 'Название записи' })).toHaveValue(
        'Осмотр на дому',
      );
      await expect(
        editor.getByRole('heading', { name: 'Осмотр на дому', exact: true }),
      ).toHaveCount(1);
      const firstHeading = await box(editor.locator('.note-markdown-wysiwyg__surface h1').first());
      const nextHeading = await box(editor.locator('.note-markdown-wysiwyg__surface h2').first());
      expect(Math.abs(firstHeading.x - nextHeading.x)).toBeLessThanOrEqual(1);

      // 3. The toolbar is pinned flush under the header, before and after the page scrolls.
      const header = editor.locator('.document-page__chrome');
      const tools = editor.locator('.note-markdown-editor__chrome-tools');
      const flush = async (): Promise<number> =>
        Math.abs((await box(tools)).y - ((await box(header)).y + (await box(header)).height));
      expect(await flush()).toBeLessThanOrEqual(1);
      await editor.evaluate((node) => node.scrollBy(0, 600));
      await page.waitForTimeout(300);
      expect(await flush()).toBeLessThanOrEqual(1);
      await capture(page, viewport.name, 'template-edit-scrolled');

      // Rename inline, then leave immediately after typing: the pending text is flushed, not discarded.
      const title = editor.getByRole('textbox', { name: 'Название записи' });
      await title.fill('Осмотр — проверка');
      const surface = editor.locator('.note-markdown-wysiwyg__surface');
      await surface.click();
      await page.keyboard.type(' проверка');
      await expect(editor.getByRole('button', { name: 'Сохранить черновик' })).toHaveCount(0);
      await header.getByRole('button', { name: 'Назад', exact: true }).click();
      await expect(editor).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: 'Несохранённый черновик' })).toHaveCount(0);
      await page.getByText('Осмотр — проверка', { exact: true }).click();
      await expect(title).toHaveValue('Осмотр — проверка');
      await expect(surface).toContainText('проверка');
    });

    test('«Выдать дневник» is laid out as the numbered steps of «Новый пациент»', async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await mountBuiltApp(page, { skipLargeCompanionPacks: true });
      await createDoctorCard(page, 'Анна Тестова', true);
      await openPatientPanel(page, 'diary');
      await page.getByRole('button', { name: 'Выдать дневник', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Выдать дневник' });
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(500);
      await capture(page, viewport.name, 'diary-issue-care');

      const numbers = (): Promise<string[]> => dialog.locator('.form-step__number').allInnerTexts();
      const chosen = dialog.locator('.ui-choice-group__option--checked');
      await expect(dialog.locator('.form-step').first()).toContainText('Какой дневник');
      await expect(chosen).toHaveCount(1);
      await expect(chosen).toContainText('Дневник лечения');
      expect(await numbers()).toEqual(['1', '2', '3', '4', '5']);

      await dialog.getByText('Дневник приёма препаратов', { exact: true }).click();
      await expect(chosen).toContainText('Дневник приёма препаратов');
      expect(await numbers()).toEqual(['1', '2', '3']);
      await dialog.locator('.form-step').nth(1).scrollIntoViewIfNeeded();
      await capture(page, viewport.name, 'diary-issue-medication');

      await dialog.getByText('Свой дневник', { exact: true }).click();
      expect(await numbers()).toEqual(['1', '2', '3']);
      await expect(dialog.locator('.patient-diary__field-row')).toHaveCount(1);
      await dialog.locator('.form-step').nth(1).scrollIntoViewIfNeeded();
      await capture(page, viewport.name, 'diary-issue-custom');

      // The actions are one row pinned to the bottom of the sheet, inside the window.
      const footer = dialog.locator('.patient-diary__footer');
      const print = footer.getByRole('button', { name: 'Распечатать бланк' });
      const submit = footer.getByRole('button', { name: 'Создать QR-код' });
      await expect(print).toBeVisible();
      await expect(submit).toBeVisible();
      expect(Math.abs((await box(print)).y - (await box(submit)).y)).toBeLessThanOrEqual(4);
      const bottom = (await box(footer)).y + (await box(footer)).height;
      expect(bottom).toBeLessThanOrEqual(viewport.height + 1);
      // Nothing of the form shows under it: it is the sheet's bottom edge.
      const sheet = await box(dialog);
      expect(Math.abs(sheet.y + sheet.height - bottom)).toBeLessThanOrEqual(2);
    });

    test('the patient avatar is readable on every surface, in both themes', async ({ page }) => {
      test.setTimeout(180_000);
      await mountBuiltApp(page, { skipLargeCompanionPacks: true });
      await createDoctorCard(page, 'Анна Тестова', true);
      const header = page.locator('.patient-avatar-picker__avatar').first();
      await expect(header).toContainText('АТ');
      await capture(page, viewport.name, 'avatar-patient-header');
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(300);
        expect(
          await contrastFindings(page, { scope: '.patient-avatar-picker__avatar', opacity: true }),
          `patient header avatar, ${scheme}`,
        ).toEqual([]);
      }

      // The same avatar in the patient row of a form.
      await page.emulateMedia({ colorScheme: 'light' });
      const patientId = /#\/notes\/patients\/([^/?]+)/u.exec(page.url())?.[1];
      expect(patientId).toBeTruthy();
      await page.evaluate((id) => {
        window.location.hash = `#/notes/forms/ru.minzdrav.274n.070u?patient=${id}`;
      }, patientId ?? '');
      const row = page.locator('.patient-picker-row__avatar').first();
      await expect(row).toContainText('АТ');
      await capture(page, viewport.name, 'avatar-form-row');
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(300);
        expect(
          await contrastFindings(page, { scope: '.patient-picker-row__avatar', opacity: true }),
          `form patient row avatar, ${scheme}`,
        ).toEqual([]);
      }
    });
  });
}
