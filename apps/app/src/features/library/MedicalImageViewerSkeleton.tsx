import { type JSX, onCleanup, onMount } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { markMedicalImageViewerActive } from '@/features/library/document-reading-mode';
import { MedicalImageTitle } from '@/features/library/MedicalImageTitle';
import { setMedicalImageStatusBar } from '@/state/native-system-ui';
import '@/styles/dicom-viewer.css';

export function MedicalImageViewerSkeleton(props: {
  readonly title?: string | undefined;
  readonly onBack?: () => void;
  readonly standalone?: boolean;
}): JSX.Element {
  onMount(() => {
    if (!props.standalone) return;
    markMedicalImageViewerActive(true);
    setMedicalImageStatusBar(true);
    onCleanup(() => {
      markMedicalImageViewerActive(false);
      setMedicalImageStatusBar(false);
    });
  });

  return (
    <section
      class="medical-image-viewer medical-image-viewer--fullscreen"
      classList={{ 'medical-image-viewer--fullscreen-skeleton': Boolean(props.standalone) }}
      aria-label={props.title ? `Загрузка исследования ${props.title}` : 'Загрузка исследования'}
    >
      <nav class="medical-image-viewer__toolbar" aria-label="Панель инструментов просмотра">
        <div class="medical-image-viewer__toolbar-top">
          <div class="medical-image-viewer__toolbar-top-leading">
            <Button
              class="medical-image-viewer__tool medical-image-viewer__tool--icon"
              variant="icon"
              aria-label="Вернуться к навигации"
              onClick={() => props.onBack?.()}
              icon={<AppGlyph name="arrow-left" class="medical-image-viewer__tool-icon" />}
            />
            <MedicalImageTitle title={props.title ?? 'Исследование'} />
          </div>
        </div>
        <div class="medical-image-viewer__toolbar-bottom" aria-hidden="true">
          <div class="medical-image-viewer__skeleton-tools">
            <span class="medical-image-viewer__skeleton-pill medical-image-viewer__skeleton-pill--wide" />
            <span class="medical-image-viewer__skeleton-pill" />
            <span class="medical-image-viewer__skeleton-pill" />
          </div>
        </div>
      </nav>
      <div class="medical-image-viewer__stage">
        <div class="medical-image-viewer__loading" role="status">
          <span class="medical-image-viewer__spinner" aria-hidden="true" />
          <span class="medical-image-viewer__loading-text">Открываем исследование…</span>
        </div>
      </div>
    </section>
  );
}
