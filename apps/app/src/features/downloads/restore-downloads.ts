import { clearResumableDownloadsByPrefix } from '@/features/network/resumable-download';

import { RELEASE_VERSION } from '../../../../../release';
import { getDownloadQueue } from './download-service';

/** Revalidate durable logical intentions against compiled catalogs; never replay stored URLs. */
export async function restoreDownloadIntents(): Promise<void> {
  try {
    await clearResumableDownloadsByPrefix('speech:transformers-whisper-q8-v1:');
  } catch (cause) {
    console.warn(
      cause instanceof Error
        ? `Не удалось очистить старые частичные файлы речевой модели: ${cause.message}`
        : 'Не удалось очистить старые частичные файлы речевой модели.',
    );
  }

  const queue = getDownloadQueue();
  queue.pruneStaleFailures(RELEASE_VERSION);
  const tasks = queue
    .list()
    .filter((task) => task.resume && ['interrupted', 'failed', 'cancelled'].includes(task.state));
  let resumingSpeech = false;
  for (const task of tasks) {
    const recipe = task.resume;
    if (!recipe) continue;
    let restore: (() => Promise<unknown>) | undefined;
    if (recipe.kind === 'reference-images') {
      const images = await import('@/features/library/reference-image-assets');
      if (
        task.id === images.REFERENCE_IMAGES_DOWNLOAD_ID &&
        recipe.id === task.id &&
        recipe.version === images.REFERENCE_IMAGE_MANIFEST_SHA256
      ) {
        restore = () =>
          images
            .getReferenceImageResolver()
            .downloadAll(new AbortController().signal, () => undefined);
      }
    } else if (recipe.kind === 'ecg-package') {
      const ecg = await import('@/features/calculators/ecg-package');
      if (
        task.id === ecg.ECG_DOWNLOAD_ID &&
        recipe.id === task.id &&
        recipe.version === ecg.ECG_DOWNLOAD_VERSION
      ) {
        restore = () => ecg.installEcgPackage(new AbortController().signal, () => undefined);
      }
    } else if (recipe.kind === 'skin-pack') {
      const skin = await import('@/features/skin/skin-pack-download');
      if (
        task.id === skin.SKIN_DOWNLOAD_ID &&
        recipe.id === task.id &&
        recipe.version === skin.skinPackDownloadVersion()
      ) {
        restore = () => skin.installSkinPack();
      }
    } else if (recipe.kind === 'ocr-language-pack') {
      const ocr = await import('@/features/ocr/ocr-language-pack');
      const catalog = await import('@/features/ocr/ocr-language-pack-catalog');
      if (
        task.id === ocr.OCR_DOWNLOAD_ID &&
        recipe.id === task.id &&
        recipe.version === catalog.OCR_LANGUAGE_PACK_VERSION
      ) {
        restore = () => ocr.installOcrLanguagePack();
      }
    } else if (recipe.kind === 'speech') {
      const [asr, protocol] = await Promise.all([
        import('@/features/asr/asr-models'),
        import('@/features/asr/asr-download-protocol'),
      ]);
      if (
        task.id === protocol.asrDownloadId(recipe.id) &&
        recipe.version === protocol.ASR_DOWNLOAD_VERSION &&
        asr.ASR_MODELS.some((model) => model.id === recipe.id && model.runtimeReady)
      ) {
        restore = () => asr.activateAsrModel(recipe.id);
      }
    } else if (recipe.kind === 'semantic-model') {
      const [model, store, source] = await Promise.all([
        import('@/features/semantic/e5-model'),
        import('@/features/semantic/e5-model-store'),
        import('@/features/semantic/e5-model-source'),
      ]);
      // A build that bundles the model never downloads it: a task left by an earlier version is dropped.
      if (
        (await source.resolveE5ModelSource()).kind === 'download' &&
        task.id === model.E5_DOWNLOAD_ID &&
        recipe.id === task.id &&
        recipe.version === model.E5_MODEL_REVISION
      ) {
        restore = () => store.installE5Model();
      }
    }
    if (!restore) {
      if (task.state === 'failed') queue.dismiss(task.id);
      else queue.rejectRestoration(task.id);
      continue;
    }
    queue.setRestorer(task.id, restore);
    if (task.state === 'interrupted' && queue.get(task.id)?.state === 'interrupted') {
      if (recipe.kind === 'speech') resumingSpeech = true;
      // Each job records its own error. One failed item must not prevent other owners restoring.
      void queue.retry(task.id).catch(() => {
        if (queue.get(task.id)?.state === 'interrupted') queue.rejectRestoration(task.id);
      });
    }
  }

  if (!resumingSpeech) {
    const asr = await import('@/features/asr/asr-models');
    await asr.activateSelectedAsrModel();
  }
}
