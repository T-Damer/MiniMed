import { createSignal, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { SheetPopover } from '@/components/SheetPopover';
import { NewsAvatar } from '@/features/news/NewsAvatar';
import { avatarLookOf } from '@/features/news/news-avatar';
import { subscriptionErrorState } from '@/features/news/news-failure';
import { relativeTimeLabel } from '@/features/news/news-format';
import { NEWS_SOURCES_HASH, newsItemHash } from '@/features/news/news-routing';
import type { NewsItem, Subscription, SubscriptionError } from '@/features/news/news-types';
import { hostLabel } from '@/features/news/source-url';

/**
 * One entry of the feed, as compact as a post: a small account line (avatar, name, site, age) and
 * the title, at most six lines. Reading is tracked by scrolling past it, so there is no unread
 * column; an unread entry has a dot after its age and full-strength text. When the entry's source
 * failed its last refresh, a compact warning icon sits on the row instead of a banner above the
 * feed (owner 2026-12-03).
 */
export function NewsItemRow(props: {
  readonly item: NewsItem;
  readonly subscription: Subscription | undefined;
  readonly icons: Readonly<Record<string, string>>;
  readonly now: number;
  /** Present when the entry's source failed to connect while online. */
  readonly sourceError?: SubscriptionError | undefined;
  /** Retries refreshing the feed from the source-error popover. */
  readonly onRetry?: (() => void) | undefined;
  /** Called with the row's element while the entry is unread, to watch it scroll past. */
  readonly onUnreadRow?: ((element: HTMLElement, itemId: string) => void) | undefined;
}): JSX.Element {
  const [errorOpen, setErrorOpen] = createSignal(false);
  const look = () => {
    const subscription = props.subscription;
    return subscription ? avatarLookOf(subscription, props.icons) : undefined;
  };
  const domain = () => {
    const subscription = props.subscription;
    return hostLabel(props.item.url ?? subscription?.siteUrl ?? subscription?.url ?? '');
  };
  const errorState = () => (props.sourceError ? subscriptionErrorState(props.sourceError) : null);
  const sourceTitle = () => props.subscription?.title ?? 'Источник удалён';
  return (
    <li
      class="news-item"
      ref={(element) => {
        if (!props.item.read) props.onUnreadRow?.(element, props.item.id);
      }}
    >
      <a
        class="news-item__link"
        href={newsItemHash(props.item.id)}
        data-news-item={props.item.id}
        data-read={props.item.read ? 'true' : 'false'}
      >
        <span
          class="news-item__account"
          classList={{ 'news-item__account--with-warning': Boolean(props.sourceError) }}
        >
          <NewsAvatar
            size="xs"
            look={look()}
            glyph={props.subscription?.kind === 'pubmed' ? 'search' : undefined}
          />
          <span class="news-item__source">{sourceTitle()}</span>
          <Show when={domain() !== ''}>
            <span class="news-item__sep" aria-hidden="true">
              ·
            </span>
            <span class="news-item__domain">{domain()}</span>
          </Show>
          <span class="news-item__sep" aria-hidden="true">
            ·
          </span>
          <time class="news-item__time" dateTime={new Date(props.item.publishedAt).toISOString()}>
            {relativeTimeLabel(props.item.publishedAt, props.now)}
          </time>
          <Show when={!props.item.read}>
            <span class="news-item__dot" role="img" aria-label="не прочитано" />
          </Show>
        </span>
        <span class="news-item__title" classList={{ 'news-item__title--read': props.item.read }}>
          {props.item.title}
        </span>
      </a>
      <Show when={errorState()}>
        {(state) => (
          <div class="news-item__error-anchor" data-testid="news-source-error">
            <SheetPopover
              open={errorOpen()}
              onOpenChange={setErrorOpen}
              title={sourceTitle()}
              placement="bottom-end"
              triggerClass="news-item__error-button"
              triggerLabel={`${sourceTitle()}: ${state().title}`}
              triggerTitle={state().title}
              trigger={<AppGlyph name="warning" class="news-item__error-icon" />}
              contentClass="news-error-popover"
            >
              <div class="news-error-popover__body" data-testid="news-error-popover">
                <p class="news-error-popover__source">{sourceTitle()}</p>
                <p class="news-error-popover__title">{state().title}</p>
                <Show when={state().text}>
                  {(text) => <p class="news-error-popover__text">{text()}</p>}
                </Show>
                <div class="news-error-popover__actions">
                  <Show when={props.onRetry}>
                    {(retry) => (
                      <button
                        type="button"
                        class="news-pill news-pill--primary"
                        onClick={() => {
                          setErrorOpen(false);
                          retry()();
                        }}
                      >
                        <AppGlyph name="refresh" class="news-pill__icon" />
                        Повторить
                      </button>
                    )}
                  </Show>
                  <a class="news-pill" href={NEWS_SOURCES_HASH} onClick={() => setErrorOpen(false)}>
                    Источники
                  </a>
                </div>
              </div>
            </SheetPopover>
          </div>
        )}
      </Show>
    </li>
  );
}
