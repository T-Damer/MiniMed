import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { resolveBottomTrayStatus, summarizeDownloadQueueTasks } from '@/app/bottom-tray-state';
import type { DownloadTask } from '@/features/downloads/download-queue';

function makeTask(partial: Partial<DownloadTask>): DownloadTask {
  return {
    id: partial.id ?? 'task-1',
    kind: partial.kind ?? 'module',
    title: partial.title ?? 'Модуль',
    state: partial.state ?? 'downloading',
    downloadedBytes: partial.downloadedBytes ?? 50,
    totalBytes: partial.totalBytes ?? 100,
    speedBytesPerSecond: null,
    canCancel: true,
    canRetry: false,
    canPause: true,
    error: null,
    updatedAt: 0,
    ...partial,
  } as DownloadTask;
}

describe('bottom-tray-state', () => {
  it('returns null when idle with no active downloads or core loading', () => {
    expect(resolveBottomTrayStatus({})).toBeNull();
    expect(
      resolveBottomTrayStatus({
        coreStatus: { kind: 'opening', slow: false },
      }),
    ).toBeNull();
    expect(
      resolveBottomTrayStatus({
        coreStatus: { kind: 'download-required' },
      }),
    ).toBeNull();
  });

  it('prioritizes active downloads with compact percentage label and full ariaLabel', () => {
    const downloads = summarizeDownloadQueueTasks(
      [
        makeTask({ id: 'a', state: 'downloading', downloadedBytes: 40, totalBytes: 100 }),
        makeTask({ id: 'b', state: 'queued', downloadedBytes: 0, totalBytes: 100 }),
      ],
      true,
    );
    const pill = resolveBottomTrayStatus({
      downloads,
      installedProgress: { processed: 1, total: 3 },
    });
    expect(pill).toEqual({
      markState: 'running',
      progress: 0.2,
      label: '20%',
      ariaLabel: 'Загрузка 20% · 2. Открыть очередь загрузок',
      tone: 'neutral',
      action: 'downloads',
    });
  });

  it('surfaces failed downloads as an icon-only attention button with full ariaLabel', () => {
    const single = summarizeDownloadQueueTasks(
      [makeTask({ id: 'a', state: 'failed', downloadedBytes: 0, totalBytes: 100 })],
      true,
    );
    const pill = resolveBottomTrayStatus({ downloads: single });
    expect(pill).toEqual({
      markState: 'failed',
      progress: 1,
      label: '',
      ariaLabel: 'Ошибка загрузки. Открыть очередь загрузок',
      tone: 'attention',
      action: 'downloads',
    });

    const multiple = summarizeDownloadQueueTasks(
      [
        makeTask({ id: 'a', state: 'failed', downloadedBytes: 0, totalBytes: 100 }),
        makeTask({ id: 'b', state: 'interrupted', downloadedBytes: 0, totalBytes: 100 }),
      ],
      true,
    );
    const multiPill = resolveBottomTrayStatus({ downloads: multiple });
    expect(multiPill).toEqual({
      markState: 'failed',
      progress: 1,
      label: '',
      badgeCount: 2,
      ariaLabel: 'Ошибки загрузки · 2. Открыть очередь загрузок',
      tone: 'attention',
      action: 'downloads',
    });
  });

  it('shows local pack connection progress when no downloads are active', () => {
    const pill = resolveBottomTrayStatus({
      installedProgress: { processed: 2, total: 5 },
    });
    expect(pill).toEqual({
      markState: 'running',
      progress: 0.4,
      label: 'Наборы 2/5',
      ariaLabel: 'Наборы 2/5. Открыть базу знаний',
      tone: 'neutral',
      action: 'modules',
    });
  });

  it('shows core download progress and error retry actions', () => {
    const downloading = resolveBottomTrayStatus({
      coreStatus: { kind: 'downloading', loaded: 60, total: 100 },
    });
    expect(downloading?.label).toBe('60%');
    expect(downloading?.ariaLabel).toBe('Скачиваем основную базу: 60%');
    expect(downloading?.markState).toBe('running');

    const failed = resolveBottomTrayStatus({
      coreStatus: { kind: 'error', message: 'fail' },
    });
    expect(failed).toEqual({
      markState: 'failed',
      progress: 1,
      label: '',
      ariaLabel: 'Основная база не открылась. Нажмите, чтобы повторить',
      tone: 'attention',
      action: 'retry-core',
    });
  });

  it('loads bottom-tray.css after bottom-nav.css and compact-release.css with higher specificity', () => {
    const mainTsx = readFileSync(resolve(__dirname, '../main.tsx'), 'utf8');
    const bottomNavIdx = mainTsx.indexOf("import '@/styles/bottom-nav.css';");
    const compactIdx = mainTsx.indexOf("import '@/styles/compact-release.css';");
    const bottomTrayIdx = mainTsx.indexOf("import '@/styles/bottom-tray.css';");
    expect(bottomNavIdx).toBeGreaterThan(-1);
    expect(compactIdx).toBeGreaterThan(bottomNavIdx);
    expect(bottomTrayIdx).toBeGreaterThan(compactIdx);

    const trayCss = readFileSync(resolve(__dirname, '../styles/bottom-tray.css'), 'utf8');
    expect(trayCss).toContain('.app-bottom-nav.app-bottom-dock__nav');
    expect(trayCss).toContain('html.app-chrome-hidden .app-bottom-nav.app-bottom-dock__nav');
    expect(trayCss).toMatch(/\.app-bottom-dock\s*\{[^}]*display: flex;[^}]*width: max-content;/u);
    expect(trayCss).toContain('flex-direction: column-reverse;');
    expect(trayCss).not.toContain('margin-right: -1.15rem');
    expect(trayCss).not.toContain('margin-left: -1.15rem');
  });

  it('keeps the status indicator icon-only and preserves the circular mark dimensions', () => {
    const tray = readFileSync(resolve(__dirname, 'AppBottomTray.tsx'), 'utf8');
    expect(tray).toContain(
      'class="app-bottom-tray__btn app-bottom-tray__btn--status app-bottom-tray__btn--icon"',
    );
    expect(tray).toContain('class="app-bottom-tray__progress"');
    expect(tray).not.toContain('app-bottom-tray__label');
    expect(tray).toContain('aria-label={pill().ariaLabel}');
    const css = readFileSync(resolve(__dirname, '../styles/bottom-tray.css'), 'utf8');
    expect(css).toMatch(
      /\.app-bottom-tray__btn--icon\s*\{[^}]*width: 2\.2rem;[^}]*height: 2\.2rem;/u,
    );
    expect(css).toMatch(
      /\.app-bottom-tray__progress\s*\{[^}]*--download-progress-mark-size: 1\.25rem;/u,
    );
    expect(css).toMatch(
      /\.app-bottom-wing--right\s*\{[^}]*display: flex;[^}]*border-inline-start:/u,
    );
  });
});
