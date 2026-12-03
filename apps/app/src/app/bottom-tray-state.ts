import type { DownloadProgressMarkState } from '@/components/DownloadProgressMark';
import {
  aggregateDownloadFraction,
  type DownloadPhase,
  type DownloadTask,
} from '@/features/downloads/download-queue';
import { type SearchCoreStatus, searchCoreProgress } from '@/features/search/search-core-status';

export interface InstalledPackProgress {
  readonly processed: number;
  readonly total: number;
}

export interface BottomTrayDownloadSnapshot {
  readonly running: number;
  readonly queued: number;
  readonly paused: number;
  readonly attention: number;
  readonly fraction: number | null;
  readonly online: boolean;
}

export type BottomTrayStatusAction =
  | 'downloads'
  | 'modules'
  | 'retry-core'
  | 'download-core'
  | 'none';

export interface BottomTrayStatusPill {
  readonly markState: DownloadProgressMarkState | 'paused' | 'download';
  readonly progress: number | null;
  readonly label: string;
  readonly badgeCount?: number;
  readonly ariaLabel: string;
  readonly tone: 'neutral' | 'attention';
  readonly action: BottomTrayStatusAction;
}

const RUNNING_PHASES = new Set<DownloadPhase>([
  'downloading',
  'verifying',
  'installing',
  'cancelling',
]);
const WAITING_PHASES = new Set<DownloadPhase>(['queued', 'retrying']);
const PAUSED_PHASES = new Set<DownloadPhase>(['paused']);
const ATTENTION_PHASES = new Set<DownloadPhase>(['failed', 'interrupted']);

export function summarizeDownloadQueueTasks(
  tasks: readonly DownloadTask[],
  online: boolean,
): BottomTrayDownloadSnapshot {
  const running = tasks.filter((task) => RUNNING_PHASES.has(task.state));
  const queued = tasks.filter((task) => WAITING_PHASES.has(task.state));
  const paused = tasks.filter((task) => PAUSED_PHASES.has(task.state));
  const attention = tasks.filter((task) => ATTENTION_PHASES.has(task.state));
  const inFlight = [...running, ...paused, ...queued];
  return {
    running: running.length,
    queued: queued.length,
    paused: paused.length,
    attention: attention.length,
    fraction: inFlight.length > 0 ? aggregateDownloadFraction(inFlight) : null,
    online,
  };
}

function formatPercent(fraction: number | null): string | null {
  if (fraction === null || !Number.isFinite(fraction)) return null;
  return `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
}

/**
 * Picks at most one compact status indicator for Bottom Bar 2 so active downloads, pack indexing,
 * and core loading never scatter competing bars under the primary navigation pill.
 */
export function resolveBottomTrayStatus(options: {
  readonly coreStatus?: SearchCoreStatus | undefined;
  readonly installedProgress?: InstalledPackProgress | undefined;
  readonly downloads?: BottomTrayDownloadSnapshot | undefined;
}): BottomTrayStatusPill | null {
  const dl = options.downloads;
  if (dl && (dl.running > 0 || dl.queued > 0 || dl.paused > 0 || dl.attention > 0)) {
    const pct = formatPercent(dl.fraction);
    if (dl.running > 0) {
      const total = dl.running + dl.queued;
      const suffix = total > 1 ? ` · ${total}` : '';
      const label = pct ?? 'Загрузка';
      const detail = pct ? `Загрузка ${pct}${suffix}` : `Загрузка${suffix}`;
      return {
        markState: 'running',
        progress: dl.fraction,
        label,
        ariaLabel: `${detail}. Открыть очередь загрузок`,
        tone: 'neutral',
        action: 'downloads',
      };
    }
    if (dl.attention > 0) {
      const detail = dl.attention > 1 ? `Ошибки загрузки · ${dl.attention}` : 'Ошибка загрузки';
      return {
        markState: 'failed',
        progress: 1,
        label: '',
        ...(dl.attention > 1 ? { badgeCount: dl.attention } : {}),
        ariaLabel: `${detail}. Открыть очередь загрузок`,
        tone: 'attention',
        action: 'downloads',
      };
    }
    if (dl.paused > 0) {
      const label = dl.paused > 1 ? `Пауза · ${dl.paused}` : 'Пауза';
      return {
        markState: 'paused',
        progress: dl.fraction,
        label,
        ariaLabel: `${label}. Открыть очередь загрузок`,
        tone: 'neutral',
        action: 'downloads',
      };
    }
    const label = dl.online
      ? dl.queued > 1
        ? `В очереди · ${dl.queued}`
        : 'В очереди'
      : 'Ждём сеть';
    return {
      markState: 'queued',
      progress: dl.fraction,
      label,
      ariaLabel: `${label}. Открыть очередь загрузок`,
      tone: 'neutral',
      action: 'downloads',
    };
  }

  const inst = options.installedProgress;
  if (inst && inst.total > 0) {
    const ratio = Math.max(0, Math.min(1, inst.processed / inst.total));
    const label =
      inst.processed >= inst.total ? 'Индекс наборов…' : `Наборы ${inst.processed}/${inst.total}`;
    return {
      markState: 'running',
      progress: ratio,
      label,
      ariaLabel: `${label}. Открыть базу знаний`,
      tone: 'neutral',
      action: 'modules',
    };
  }

  const core = options.coreStatus;
  if (!core) return null;

  switch (core.kind) {
    case 'downloading': {
      const progress = searchCoreProgress(core);
      const pct = formatPercent(progress);
      const label = pct ?? 'База';
      return {
        markState: 'running',
        progress,
        label,
        ariaLabel: pct ? `Скачиваем основную базу: ${pct}` : 'Скачиваем основную базу',
        tone: 'neutral',
        action: 'none',
      };
    }
    case 'verifying':
    case 'installing':
      return {
        markState: 'running',
        progress: 1,
        label: 'Готовим базу',
        ariaLabel: 'Готовим основную базу',
        tone: 'neutral',
        action: 'none',
      };
    case 'opening':
      if (!core.slow) return null;
      return {
        markState: 'queued',
        progress: null,
        label: 'Открываем базу',
        ariaLabel: 'Открываем основную базу',
        tone: 'neutral',
        action: 'none',
      };
    case 'waiting':
    case 'offline':
      return {
        markState: 'queued',
        progress: null,
        label: 'Ждём сеть',
        ariaLabel: 'Загрузка основной базы ждёт сеть',
        tone: 'neutral',
        action: 'none',
      };
    case 'download-required':
      // Never place a static «Скачать базу» button in the right wing of the bottom dock:
      // it duplicates the dedicated core download prompts and shifts the centered nav bar.
      return null;
    case 'error':
      return {
        markState: 'failed',
        progress: 1,
        label: '',
        ariaLabel: 'Основная база не открылась. Нажмите, чтобы повторить',
        tone: 'attention',
        action: 'retry-core',
      };
    case 'other-tab':
      return null;
  }
}
