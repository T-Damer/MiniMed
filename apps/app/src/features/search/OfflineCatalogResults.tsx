import { normalizeTransientSurfaceText } from '@localmed/search-lexical';
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';
import { ListGroup, ListRow } from '@/components/ListRow';
import { getPackagedContentBaseUrl } from '@/composition/create-browser-core';
import type { CatalogReply, CatalogRequest } from '@/features/search/offline-catalog.worker';
import CatalogWorker from '@/features/search/offline-catalog.worker?worker';
import { SearchResultsSkeleton } from '@/features/search/SearchResultsSkeleton';
import { RESULT_TYPE_VISUALS } from '@/features/search/searchResultKindVisuals';

/** Independent of SQLite and the user's consent to download the full text. */
export function OfflineCatalogResults(props: {
  readonly query: string;
  readonly onChoose: (title: string) => void;
}): JSX.Element {
  const [reply, setReply] = createSignal<CatalogReply>();
  const [retry, setRetry] = createSignal(0);
  let worker: Worker | undefined;
  let generation = 0;
  const stop = () => {
    worker?.terminate();
    worker = undefined;
  };
  onCleanup(stop);
  createEffect(() => {
    retry();
    const query = props.query.trim();
    const id = ++generation;
    setReply(undefined);
    if (query.length < 2) return;
    const timer = setTimeout(() => {
      const fail = () => {
        stop();
        setReply({ id: generation, kind: 'unavailable' });
      };
      try {
        if (!worker) {
          worker = new CatalogWorker();
          worker.onerror = fail;
          worker.onmessage = ({ data }: MessageEvent<CatalogReply>) => {
            if (data.id === generation) setReply(data);
          };
        }
        worker.postMessage({
          id,
          query,
          base: getPackagedContentBaseUrl(),
        } satisfies CatalogRequest);
      } catch (cause) {
        console.warn(
          'Could not start catalog worker',
          cause instanceof Error ? cause.name : 'unexpected',
        );
        fail();
      }
    }, 90);
    onCleanup(() => clearTimeout(timer));
  });
  const hits = () => {
    const result = reply();
    return result?.kind === 'ready' ? result.hits : [];
  };
  return (
    <Show when={props.query.trim().length >= 2}>
      <Switch fallback={<SearchResultsSkeleton leaving={false} />}>
        <Match when={reply()?.kind === 'unavailable'}>
          <ListGroup>
            <ListRow
              class="offline-catalog__retry"
              icon="books"
              title="Каталог недоступен"
              subtitle="Повторить загрузку"
              onClick={() => {
                setRetry((n) => n + 1);
              }}
            />
          </ListGroup>
        </Match>
        <Match when={reply()?.kind === 'ready'}>
          <ListGroup class="offline-catalog" label="По названиям и ключевым словам">
            <For
              each={hits()}
              fallback={
                <ListRow
                  class="offline-catalog__empty"
                  title="В каталоге совпадений нет"
                  subtitle="Для поиска по тексту нужна основная база"
                />
              }
            >
              {(hit) => {
                const visual = RESULT_TYPE_VISUALS[hit.kind];
                const subtitle = normalizeTransientSurfaceText(hit.title).includes(hit.match)
                  ? visual.label
                  : visual.label +
                    ' · ' +
                    (hit.kind === 'icd10' || /^[a-z]\d{2}/u.test(hit.match)
                      ? hit.match.toUpperCase()
                      : hit.match);
                return (
                  <ListRow
                    class="offline-catalog__hit"
                    data-testid="offline-catalog-hit"
                    icon={visual.icon}
                    tone={
                      hit.kind === 'medication'
                        ? 'green'
                        : hit.kind === 'clinical-recommendation'
                          ? 'blue'
                          : 'teal'
                    }
                    title={hit.title}
                    subtitle={subtitle}
                    aria-label={'Подставить в поиск «' + hit.title + '»'}
                    onClick={() => props.onChoose(hit.title)}
                  />
                );
              }}
            </For>
          </ListGroup>
        </Match>
      </Switch>
    </Show>
  );
}
