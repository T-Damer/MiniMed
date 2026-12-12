import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js';
import { Dynamic, Portal } from 'solid-js/web';
import { Toaster, toast } from 'solid-sonner';
import { AppBottomNav } from '@/app/AppBottomNav';
import { AppBottomTray } from '@/app/AppBottomTray';
import { afterBootReveal, firstScreenPainted, revealFromBootSurface } from '@/app/boot-surface';
import { isFullScreen } from '@/app/full-screen-routes';
import { LazyBoundary } from '@/app/LazyBoundary';
import { showPageRestoredNotice } from '@/app/page-restored-notice';
import { RootPageSkeleton } from '@/app/RootPageSkeleton';
import {
  type BottomNavView,
  COMPACT_ROOT_VIEWS,
  compactRootView,
  filesTabHash,
  floatingWindowView,
  herbalBookOrigin,
  mainBottomNavItems,
  ROOT_VIEWS,
  type RootView,
  type RootViewItem,
} from '@/app/root-view';
import { useAppSession } from '@/app/use-app-session';
import { useBottomNav } from '@/app/use-bottom-nav';
import { useFindShortcut } from '@/app/use-find-shortcut';
import { useNativeBack } from '@/app/use-native-back';
import { useRestoredCameraPhoto } from '@/app/use-restored-camera-photo';
import { useRootNavigation } from '@/app/use-root-navigation';
import { useRootTabSwipe } from '@/app/use-root-tab-swipe';
import { AppGlyph } from '@/components/AppGlyph';
import { PageSkeleton } from '@/components/PageSkeleton';
import { ScrollIndicator } from '@/components/ScrollIndicator';
import { ScrollTop } from '@/components/ScrollTop';
import { DocumentCoreWait } from '@/features/library/DocumentCoreWait';
import { medicalImageViewerActive } from '@/features/library/document-reading-mode';
import {
  isUserLibraryCatalogRoute,
  USER_LIBRARY_CATALOG_HASH,
} from '@/features/library/user-library-routing';
import { useNewsUnreadCount } from '@/features/news/news-store';
import {
  handOffToOnboarding,
  onboardingOnScreen,
  onboardingRestartRequests,
} from '@/features/onboarding/onboarding-state';
import { searchCoreStatus } from '@/features/search/search-core-status';
import { holdCoreStart, isSetupDismissed, releaseCoreStart } from '@/features/setup/setup-state';
import { replaceRoute, visitRoute } from '@/state/app-back';
import {
  getClinicalTabsEnabled,
  getFloatingWindowsEnabled,
  getSpecialtyProfiles,
  getSplitNavigation,
  subscribeAppPreferences,
} from '@/state/app-preferences';
import {
  activeProfile,
  profileAllows,
  profileHidesNavigation,
  profileTabFor,
} from '@/state/app-profile';
import { composerNavigation, foldNavigation } from '@/state/composer-navigation';
import { parseDocumentReadRoute } from '@/state/document-route';
import {
  createFloatingWindows,
  OPEN_FLOATING_WINDOW_EVENT,
  type OpenFloatingWindowDetail,
} from '@/state/floating-windows';
import { afterLayersClosed } from '@/state/history-layer';
import { showIosInstallHint } from '@/state/ios-install-hint';
import { restoreLastPage, trackLastPage } from '@/state/last-page';
import { getMemoryPolicy } from '@/state/memory-budget';
import { motionRate } from '@/state/motion';
import { installExternalLinkInterceptor } from '@/state/native-system-ui';
import {
  ROUTE_WINDOW_REQUEST_EVENT,
  type RouteWindowRequestDetail,
} from '@/state/route-window-request';
import { cancelScrollRestoration } from '@/state/scroll-restore';
import { holdLightStatusBarWhileShown } from '@/state/system-bars';

const loadAssessmentsView = () =>
  import('@/features/assessments/AssessmentsView').then(({ AssessmentsView: component }) => ({
    default: component,
  }));
const loadCalculatorsView = () =>
  import('@/features/calculators/CalculatorsView').then(({ CalculatorsView: component }) => ({
    default: component,
  }));
const loadKnowledgeBaseView = () =>
  import('@/features/knowledge/KnowledgeBaseView').then(({ KnowledgeBaseView: component }) => ({
    default: component,
  }));
const loadDocumentPageHost = () =>
  import('@/features/library/DocumentPageHost').then(({ DocumentPageHost: component }) => ({
    default: component,
  }));
const DocumentPageHost = lazy(loadDocumentPageHost);
const ClinicalTabsBar = lazy(() =>
  import('@/features/tabs/ClinicalTabsBar').then(({ ClinicalTabsBar: component }) => ({
    default: component,
  })),
);
const AskAiSheetHost = lazy(() =>
  import('@/features/ask-ai/AskAiSheet').then(({ AskAiSheetHost: component }) => ({
    default: component,
  })),
);
const FloatingWindowLayer = lazy(() =>
  import('@/components/FloatingWindowLayer').then(({ FloatingWindowLayer: component }) => ({
    default: component,
  })),
);
const PatientVaultRecoveryHost = lazy(() =>
  import('@/components/PatientVaultRecovery').then(({ PatientVaultRecoveryHost: component }) => ({
    default: component,
  })),
);
const ConversationRecorderHost = lazy(() =>
  import('@/features/conversations/ConversationRecorder').then(
    ({ ConversationRecorderHost: component }) => ({
      default: component,
    }),
  ),
);
const ReaderDictionaryHost = lazy(() =>
  import('@/features/reader-dictionary/ReaderDictionaryHost').then(
    ({ ReaderDictionaryHost: component }) => ({
      default: component,
    }),
  ),
);
// First run (and «Пройти обучение заново»): the tour carries its own styles, a particle worker and
// the optional downloads, which must stay out of the start-up bundle of every later launch.
const loadOnboarding = () =>
  import('@/features/onboarding/Onboarding').then(({ Onboarding: component }) => ({
    default: component,
  }));
const Onboarding = lazy(loadOnboarding);
const loadNotesView = () =>
  import('@/features/notes/NotesView').then(({ NotesView: component }) => ({
    default: component,
  }));
const loadNewsView = () =>
  import('@/features/news/NewsView').then(({ NewsView: component }) => ({
    default: component,
  }));
const loadSearchHome = () =>
  import('@/features/search/SearchHome').then(({ SearchHome: component }) => ({
    default: component,
  }));
const loadSettingsView = () =>
  import('@/features/settings/SettingsView').then(({ SettingsView: component }) => ({
    default: component,
  }));

const AssessmentsView = lazy(loadAssessmentsView);
const CalculatorsView = lazy(loadCalculatorsView);
const KnowledgeBaseView = lazy(loadKnowledgeBaseView);
const NewsView = lazy(loadNewsView);
const NotesView = lazy(loadNotesView);
const SearchHome = lazy(loadSearchHome);
const SignumDialog = lazy(() =>
  import('@/features/search/SearchHomeHub').then((m) => ({ default: m.SignumDialog })),
);
const SettingsView = lazy(loadSettingsView);

const rootViewLoaders: Readonly<Record<RootView, () => Promise<unknown>>> = {
  search: loadSearchHome,
  modules: loadKnowledgeBaseView,
  assessments: loadAssessmentsView,
  calculators: loadCalculatorsView,
  notes: loadNotesView,
  news: loadNewsView,
  settings: loadSettingsView,
};

/** The reader that fills the screen scrolls inside itself, so «Наверх» follows it, not the page. */
const fullscreenReader = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('.user-document-reader--fullscreen');
/**
 * Loads a root view's code ahead of its first visit. Through the lazy component's own `preload`,
 * so that its first mount finds the code in and does not suspend for a tick (a skeleton frame).
 */
const rootViewComponents: Readonly<Record<RootView, { readonly preload: () => Promise<unknown> }>> =
  {
    search: SearchHome,
    modules: KnowledgeBaseView,
    assessments: AssessmentsView,
    calculators: CalculatorsView,
    notes: NotesView,
    news: NewsView,
    settings: SettingsView,
  };

function preloadRootView(view: RootView): void {
  void rootViewComponents[view].preload().catch(() => undefined);
}

export function App(): JSX.Element {
  const floatingWindowParams = new URLSearchParams(window.location.search);
  const embeddedFloatingWindow = floatingWindowParams.has('minimed-floating');
  const scaledFloatingWindow =
    embeddedFloatingWindow && floatingWindowParams.get('minimed-floating-scale') !== '0';
  const [updatePanelOpen, setUpdatePanelOpen] = createSignal(false);
  const session = useAppSession(updatePanelOpen);
  const showUpdateBadge = () =>
    !updatePanelOpen() &&
    Boolean(session.appUpdateWorker() || session.availableApkUrl() || showIosInstallHint());
  const [onboardingOpen, setOnboardingOpen] = createSignal(
    !isSetupDismissed() && !activeProfile()?.skipOnboarding,
  );
  const [onboardingFinished, setOnboardingFinished] = createSignal(false);
  // The first launch's onboarding introduces the app before the core download begins; the
  // onboarding lets it go, and so does any path on which the onboarding is not going to show.
  if (onboardingOpen() && !embeddedFloatingWindow) holdCoreStart();
  const tracksLastPage = session.isNativeShell && !embeddedFloatingWindow;
  const restoredPage =
    tracksLastPage && !onboardingOpen() ? restoreLastPage(activeProfile()) : undefined;
  const navigation = useRootNavigation();
  if (tracksLastPage) onCleanup(trackLastPage(activeProfile()));
  if (restoredPage)
    onMount(() => {
      void afterBootReveal().then(() => {
        if (window.location.hash === restoredPage) showPageRestoredNotice();
      });
    });
  const [shellReady, setShellReady] = createSignal(document.readyState === 'complete');
  const [splitNavigation, setSplitNavigation] = createSignal(getSplitNavigation());
  const [floatingWindowsEnabled, setFloatingWindowsEnabled] = createSignal(
    getFloatingWindowsEnabled(),
  );
  const [clinicalTabsEnabled, setClinicalTabsEnabled] = createSignal(getClinicalTabsEnabled());
  const [currentHash, setCurrentHash] = createSignal(window.location.hash);
  let lastPersonalHash = USER_LIBRARY_CATALOG_HASH;
  const expandedNavigation = () => splitNavigation() && Boolean(session.ready());
  const rootNavItems = (): readonly RootViewItem[] =>
    activeProfile()?.navigation ?? (expandedNavigation() ? ROOT_VIEWS : COMPACT_ROOT_VIEWS);
  // The tab the herbal book was opened from (it is a search section and a files folder).
  const [herbalOrigin, setHerbalOrigin] = createSignal<RootView | undefined>();
  // A profile's bar lists its own tabs, so the view itself is the active tab (no folding).
  const navView = () =>
    activeProfile()
      ? (profileTabFor(currentHash(), activeProfile()) ?? navigation.view())
      : expandedNavigation()
        ? navigation.view()
        : compactRootView(navigation.view(), currentHash(), herbalOrigin());
  const [signumOpen, setSignumOpen] = createSignal<boolean>();
  const navItems = createMemo(() =>
    activeProfile() ? rootNavItems() : mainBottomNavItems(rootNavItems()),
  );
  const dockView = (): BottomNavView => (signumOpen() ? 'signum' : navView());
  const swipeItems = createMemo(() =>
    activeProfile() ? rootNavItems() : rootNavItems().filter((item) => item.id !== 'settings'),
  );
  let tabSwipeDirClearTimer: number | undefined;
  const clearTabSwipeDir = (): void => {
    if (tabSwipeDirClearTimer !== undefined) {
      window.clearTimeout(tabSwipeDirClearTimer);
      tabSwipeDirClearTimer = undefined;
    }
    delete document.documentElement.dataset['tabSwipeDir'];
  };
  onCleanup(clearTabSwipeDir);
  const navigateTab = (next: RootView, options?: { readonly fromSwipe?: boolean }): void => {
    if (options?.fromSwipe) {
      if (tabSwipeDirClearTimer !== undefined) window.clearTimeout(tabSwipeDirClearTimer);
      tabSwipeDirClearTimer = window.setTimeout(clearTabSwipeDir, 280);
    } else {
      clearTabSwipeDir();
    }
    // A narrowed app's tab opens the address the profile declares for it.
    const profileTab = activeProfile()?.navigation.find((item) => item.id === next);
    if (!options?.fromSwipe && dockView() === next) {
      const home =
        profileTab?.hash ??
        (!expandedNavigation() && next === 'notes' ? USER_LIBRARY_CATALOG_HASH : `#/${next}`);
      if (currentHash().split('?')[0] === home || (!currentHash() && home === '#/search')) {
        const scrollToTop = () => {
          if (dockView() !== next) return;
          cancelScrollRestoration();
          window.scrollTo({ top: 0, behavior: motionRate() === 0 ? 'instant' : 'smooth' });
        };
        if (composerNavigation() === 'expanded') {
          foldNavigation();
          afterLayersClosed(scrollToTop);
        } else scrollToTop();
      } else {
        visitRoute(home, '', 'replace');
      }
      return;
    }
    if (profileTab) {
      visitRoute(profileTab.hash);
      return;
    }
    if (!expandedNavigation() && next === 'notes') {
      // Swiping to «Мои файлы» from Search/other tabs opens the Files catalog directly instead of
      // reopening a DICOM/document previously launched from Search Home.
      visitRoute(
        options?.fromSwipe || navView() === 'notes'
          ? USER_LIBRARY_CATALOG_HASH
          : filesTabHash(lastPersonalHash),
      );
      return;
    }
    navigation.navigate(next);
  };
  const personalDocumentActive = () => parseDocumentReadRoute(currentHash())?.kind === 'user';

  const coreStatus = createMemo(() =>
    searchCoreStatus({
      ready: Boolean(session.ready()),
      error: session.error(),
      waitingForOtherTab: session.coreWaitingForOtherTab(),
      waitingToStart: session.coreWaitingToStart(),
      downloadRequired: session.coreDownloadRequired(),
      downloading: session.coreDownloading(),
      waitingForNetwork: session.coreWaitingForNetwork(),
      progress: session.coreProgress(),
      slow: session.bootSlow(),
    }),
  );
  // The search field owns download consent. A missing core never hides the home tools.
  const onboardingVisible = () => shellReady() && !embeddedFloatingWindow && onboardingOpen();
  createEffect(() => {
    if (!onboardingVisible() && (shellReady() || !onboardingOpen())) releaseCoreStart();
  });
  const showingBootScreen = () => !shellReady();
  useRootTabSwipe({
    items: swipeItems,
    activeView: navView,
    enabled: () =>
      !showingBootScreen() &&
      !onboardingVisible() &&
      !embeddedFloatingWindow &&
      !navigation.documentReadActive() &&
      !profileHidesNavigation(activeProfile()) &&
      !isFullScreen(currentHash()),
    onNavigate: (next) => navigateTab(next, { fromSwipe: true }),
    onPrefetch: preloadRootView,
  });
  // The first screen renders under the boot surface (index.html) and is revealed once its code
  // and fonts are in and it has painted: no spinner or empty frame between splash and screen.
  // The surface is an overlay, so the view itself never fades (that would make it a stacking
  // context and drop its sticky header under the native status blur).
  let bootRevealStarted = false;
  createEffect(() => {
    if (!shellReady() || bootRevealStarted) return;
    bootRevealStarted = true;
    // When onboarding is required, reveal it immediately while the initial screen loads underneath
    // instead of blocking the intro behind the underlying view chunk or flashing a skeleton.
    const firstScreen: Promise<unknown>[] = onboardingVisible()
      ? [loadOnboarding()]
      : [rootViewLoaders[navigation.view()]()];
    if (!onboardingVisible() && navigation.documentReadActive()) {
      firstScreen.push(loadDocumentPageHost());
    }
    if (document.fonts) firstScreen.push(document.fonts.ready);
    // With the onboarding to show, the splash hands over to its intro instead of revealing search.
    const handOff = onboardingVisible() ? { handOff: handOffToOnboarding } : {};
    void firstScreenPainted(firstScreen).then(() => revealFromBootSurface(handOff));
  });
  let statusCap: HTMLDivElement | undefined;
  // Mount non-critical background hosts (recorder, vault recovery, dictionary, ask-AI) after the
  // first screen is visible so their chunks never compete with startup painting.
  const [deferredHostsReady, setDeferredHostsReady] = createSignal(false);
  onMount(() => {
    void afterBootReveal().then(() => {
      setDeferredHostsReady(true);
      // Warm the compact offline drug codebook in the background so opening the first drug card
      // doesn't pay a 250ms JSON parse stall on the main thread. Skip eager boot pre-loading inside
      // an iOS Home-Screen PWA (`navigator.standalone`), where WebApp Jetsam limits are tighter.
      const isIosStandalone =
        (navigator as Navigator & { readonly standalone?: boolean }).standalone === true;
      if (isIosStandalone || !getMemoryPolicy().eagerWarmModules) return;
      const warm = (): void => {
        void import('@/features/medications/codebook/drug-codebook-load').then((m) =>
          m.loadDrugCodebook(),
        );
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(warm, { timeout: 3000 });
      } else {
        window.setTimeout(warm, 1500);
      }
    });
  });
  onMount(() => {
    if (statusCap) onCleanup(holdLightStatusBarWhileShown(statusCap));
    onCleanup(installExternalLinkInterceptor());
  });
  onMount(() => {
    const refresh = () => {
      const hash = window.location.hash;
      // A narrowed app (`?profile=`) keeps to its routes: anything else returns to its home.
      const profile = activeProfile();
      if (profile && !profileAllows(hash, profile)) {
        replaceRoute(profile.home);
        return;
      }
      const previousHash = currentHash();
      setHerbalOrigin((origin) => herbalBookOrigin(previousHash, hash, origin));
      setCurrentHash(hash);
      // Remember personal document routes only when navigated from the Files/Notes tab — opening
      // an example DICOM/MRI scan from Search Home must not hijack the «Мои файлы» tab later.
      if (hash.startsWith('#/notes') || isUserLibraryCatalogRoute(hash.replace(/^#\/?/u, ''))) {
        lastPersonalHash = hash;
      } else if (
        parseDocumentReadRoute(hash)?.kind === 'user' &&
        (previousHash.startsWith('#/notes') ||
          isUserLibraryCatalogRoute(previousHash.replace(/^#\/?/u, '')))
      ) {
        lastPersonalHash = hash;
      }
    };
    window.addEventListener('hashchange', refresh);
    refresh();
    onCleanup(() => window.removeEventListener('hashchange', refresh));
  });
  const floatingWindows = createFloatingWindows();
  onMount(() => {
    // Local diagnostic marks: shell interactivity and searchable content are independent gates.
    let navigationFrame: number | undefined;
    const showShell = () => {
      navigationFrame = requestAnimationFrame(() => {
        setShellReady(true);
        performance.mark('minimed:navigation-ready');
      });
    };
    if (document.readyState === 'complete') showShell();
    else window.addEventListener('load', showShell, { once: true });
    onCleanup(() => {
      window.removeEventListener('load', showShell);
      if (navigationFrame !== undefined) cancelAnimationFrame(navigationFrame);
    });
    const unsubscribePreferences = subscribeAppPreferences((preferences) => {
      setFloatingWindowsEnabled(preferences.floatingWindowsEnabled);
      setClinicalTabsEnabled(preferences.clinicalTabsEnabled);
      setSplitNavigation(preferences.splitNavigation);
    });
    const syncFloatingViewport = (): void => {
      if (!embeddedFloatingWindow) return;
      document.documentElement.style.setProperty(
        '--floating-viewport-width',
        `${window.innerWidth}px`,
      );
      document.documentElement.style.setProperty(
        '--floating-viewport-height',
        `${window.innerHeight}px`,
      );
    };
    const currentOwnerRoute = (): string => window.location.hash || `#/${navigation.view()}`;
    const handleRouteWindowRequest = (event: Event): void => {
      if (embeddedFloatingWindow || !navigation.documentReadActive()) return;
      const request = event as CustomEvent<RouteWindowRequestDetail>;
      if (
        request.detail &&
        floatingWindows.openTransient(
          request.detail.view,
          request.detail.route,
          currentOwnerRoute(),
        )
      ) {
        event.preventDefault();
      }
    };
    const handleOpenFloatingWindow = (event: Event): void => {
      if (embeddedFloatingWindow) return;
      const detail = (event as CustomEvent<OpenFloatingWindowDetail>).detail;
      if (!detail?.route) return;
      const targetView = detail.view ?? navigation.view();
      const opened = floatingWindowsEnabled()
        ? floatingWindows.open(targetView, detail.route)
        : floatingWindows.openTransient(targetView, detail.route, currentOwnerRoute());
      if (!opened) {
        toast('Открыто максимум маленьких окон — закройте одно, чтобы добавить новое.');
      }
    };
    const closeTransientWindows = (): void => {
      floatingWindows.closeTransientOutside(currentOwnerRoute());
    };
    window.addEventListener(ROUTE_WINDOW_REQUEST_EVENT, handleRouteWindowRequest);
    window.addEventListener(OPEN_FLOATING_WINDOW_EVENT, handleOpenFloatingWindow);
    window.addEventListener('hashchange', closeTransientWindows);
    if (embeddedFloatingWindow) {
      syncFloatingViewport();
      window.addEventListener('resize', syncFloatingViewport);
    }
    onCleanup(unsubscribePreferences);
    onCleanup(() => {
      window.removeEventListener(ROUTE_WINDOW_REQUEST_EVENT, handleRouteWindowRequest);
      window.removeEventListener(OPEN_FLOATING_WINDOW_EVENT, handleOpenFloatingWindow);
      window.removeEventListener('hashchange', closeTransientWindows);
      window.removeEventListener('resize', syncFloatingViewport);
      document.documentElement.style.removeProperty('--floating-viewport-width');
      document.documentElement.style.removeProperty('--floating-viewport-height');
    });
  });
  createEffect(() => {
    if (floatingWindowsEnabled()) return;
    for (const windowState of floatingWindows.windows()) {
      if (!windowState.ownerRoute) floatingWindows.close(windowState.id);
    }
  });
  // Phones have no hover, so pointer-down prefetch fired only a moment before the tap and the tab
  // still opened on a spinner. Warm the bottom-nav views one at a time once search is usable.
  let navViewsPrefetched = false;
  createEffect(() => {
    // While the tour is on, its steps open «Мои файлы» and the other tabs before the core has
    // arrived: their code is fetched then, so a step never shows a bare spinner.
    // A profile without a search core has nothing to wait for: its tabs warm up at once.
    const searchless = Boolean(activeProfile()?.skipSearchCore);
    if (
      navViewsPrefetched ||
      !(session.ready() || onboardingVisible() || searchless) ||
      embeddedFloatingWindow
    )
      return;
    navViewsPrefetched = true;
    // The compact «Мои файлы» tab is the file list of the knowledge-base view.
    const pending = [
      ...new Set<RootView>([
        ...rootNavItems().map((item) => item.id),
        ...(searchless ? [] : (['modules'] as const)),
      ]),
    ].filter((view) => view !== navigation.view());
    const idle = (run: () => void): void => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run);
      } else setTimeout(run, 1500);
    };
    const next = (): void => {
      const view = pending.shift();
      if (view)
        void rootViewLoaders[view]().then(
          () => idle(next),
          () => idle(next),
        );
    };
    idle(next);
  });
  // «Пройти обучение заново» (Settings) asks for the tour again; a tour already open ignores it.
  createEffect(
    on(
      onboardingRestartRequests,
      () => {
        if (embeddedFloatingWindow) return;
        // The intro is told over the search screen, wherever the request came from.
        navigation.navigate('search');
        setOnboardingOpen(true);
      },
      { defer: true },
    ),
  );
  const newsUnreadCount = useNewsUnreadCount();
  const bottomNav = useBottomNav({
    view: dockView,
    items: navItems,
    navigate: (next: BottomNavView) => {
      if (next === 'signum') setSignumOpen(true);
      else navigateTab(next);
    },
    enabled: () => true,
  });
  useFindShortcut();
  useNativeBack({ view: navigation.view, navigate: navigation.navigate });
  useRestoredCameraPhoto();

  const collapseFloatingWindow = (id: string): void => {
    const windowState = floatingWindows.windowFor(id);
    floatingWindows.close(id);
    if (windowState && windowState.route !== window.location.hash) {
      window.location.hash = windowState.route;
    }
  };

  const closeFloatingWindow = (id: string): void => {
    floatingWindows.close(id);
  };

  const currentRoute = (): string => currentHash() || `#/${navigation.view()}`;
  const currentWindowView = () =>
    floatingWindowView(navigation.view(), navigation.documentReadActive());
  const currentFloatingWindow = () =>
    floatingWindows.windowForRoute(currentWindowView(), currentRoute());

  const toggleFloatingWindow = (): void => {
    const windowState = currentFloatingWindow();
    if (windowState) {
      collapseFloatingWindow(windowState.id);
      return;
    }
    if (!session.ready() || currentWindowView() === 'settings') {
      toast('Маленькое окно пока недоступно.');
      return;
    }
    const route = currentRoute();
    const opened = floatingWindowsEnabled()
      ? floatingWindows.open(currentWindowView(), route)
      : floatingWindows.openTransient(currentWindowView(), route, route);
    if (!opened) toast('Открыто максимум маленьких окон — закройте одно, чтобы добавить новое.');
  };

  const rootPane = (id: RootView, content: () => JSX.Element): JSX.Element => {
    const isReaderUnderlay = (): boolean =>
      navigation.documentReadActive() && navigation.isViewVisible(id);
    return (
      <section
        data-reader-underlay-scroll={
          isReaderUnderlay() ? String(navigation.readerUnderlayScroll()) : undefined
        }
        data-page-enter-style={id !== 'search' ? 'gentle' : undefined}
        class="app-view"
        classList={{
          ...navigation.rootViewClasses(id),
          'app-view--reader-underlay': isReaderUnderlay(),
          'app-view--floating-child': embeddedFloatingWindow,
          'app-view--floating-child-scaled': scaledFloatingWindow,
        }}
        hidden={showingBootScreen() || !navigation.isViewVisible(id)}
        // `inert`, not `aria-hidden`: a pane that is left may hold the focus (the link just tapped),
        // and hiding a focused subtree from assistive tech is blocked; inert also moves the focus out.
        // A document keeps the page it came from painted underneath so an iOS back-swipe can show it.
        inert={showingBootScreen() || navigation.view() !== id || navigation.documentReadActive()}
      >
        {/* Keep-alive: construct on first visit, then stay mounted so tab switches
            preserve composer drafts, scroll position, and per-view state. */}
        <Show when={navigation.hasMountedView(id)}>
          <LazyBoundary>
            <Suspense
              fallback={
                onboardingVisible() && (onboardingOnScreen() || !deferredHostsReady()) ? null : (
                  <RootPageSkeleton view={id} />
                )
              }
            >
              <Dynamic component={content} />
            </Suspense>
          </LazyBoundary>
        </Show>
      </section>
    );
  };

  return (
    <div
      class="app-shell archive-app"
      classList={{
        'app-shell--booting': showingBootScreen(),
        'app-shell--intro-pending':
          onboardingOpen() &&
          !embeddedFloatingWindow &&
          !onboardingOnScreen() &&
          !onboardingFinished(),
        'app-shell--native': session.isNativeShell,
        'app-shell--medical-image': medicalImageViewerActive(),
        'app-shell--chrome-hidden': navigation.chromeHidden(),
        'app-shell--floating-child': embeddedFloatingWindow,
        'app-shell--floating-child-scaled': scaledFloatingWindow,
        'app-shell--floating-fullscreen': Boolean(floatingWindows.fullscreenWindowId()),
        // A narrowed app without any bottom bar: pages need no room to slide under it.
        'app-shell--no-nav': profileHidesNavigation(activeProfile()) || isFullScreen(currentHash()),
      }}
    >
      {/* iOS Safari takes the status-bar strip's colour from it (styles/compact-release.css). */}
      <div
        ref={(element) => {
          statusCap = element;
        }}
        class="app-shell__status-cap"
        classList={{
          'app-shell__status-cap--suppressed':
            navigation.documentReadActive() || showingBootScreen(),
        }}
        aria-hidden="true"
      />
      <Portal>
        <Toaster
          class="app-notification-host"
          position="top-center"
          swipeDirections={['top', 'left', 'right']}
          closeButton
          duration={4200}
          containerAriaLabel="Уведомления"
          toastOptions={{
            className: 'app-notification',
            classNames: { actionButton: 'app-notification__action' },
            closeButtonAriaLabel: 'Закрыть уведомление',
          }}
        />
      </Portal>
      <Show when={!embeddedFloatingWindow}>
        <Show when={deferredHostsReady()}>
          <Suspense>
            <ConversationRecorderHost />
            <PatientVaultRecoveryHost />
          </Suspense>
        </Show>
        <Portal>
          <ScrollIndicator />
        </Portal>
      </Show>
      <Show when={onboardingVisible()}>
        <Suspense>
          <Onboarding
            native={session.isNativeShell}
            coreReady={Boolean(session.ready())}
            coreDownloading={session.coreDownloading()}
            coreDeferred={session.coreDownloadDeferred()}
            coreProgress={session.coreProgress()}
            coreError={session.error()}
            onDownloadCore={session.downloadCore}
            onContentChanged={session.connectInstalledModules}
            onNavigate={(view) => navigateTab(view === 'files' ? 'notes' : 'search')}
            onClose={() => {
              setOnboardingFinished(true);
              setOnboardingOpen(false);
            }}
          />
        </Suspense>
      </Show>
      <main
        class="app-main"
        classList={{
          'app-main--floating-child': embeddedFloatingWindow,
          'app-main--floating-child-scaled': scaledFloatingWindow,
          'app-main--medical-image': medicalImageViewerActive(),
          'app-main--document-read': navigation.documentReadActive(),
        }}
      >
        {rootPane('settings', () => (
          <SettingsView
            active={navigation.view() === 'settings' && !navigation.documentReadActive()}
            onUpdatePanelChange={setUpdatePanelOpen}
            status={session.ready()?.status}
            appUpdateReady={Boolean(session.appUpdateWorker() || session.availableApkUrl())}
            appUpdating={session.appUpdating()}
            appUpdateChecking={session.appUpdateChecking()}
            appUpdateUpToDate={session.appUpdateUpToDate()}
            appUpdateProgress={session.appUpdateProgress()}
            appUpdateError={session.appUpdateError()}
            appUpdateCancellable={session.appUpdateCancellable()}
            onCheckAppUpdate={session.checkAvailableUpdate}
            onActivateAppUpdate={session.activateAvailableUpdate}
            onCancelAppUpdate={session.cancelAvailableUpdate}
            onContentChanged={session.connectInstalledModules}
          />
        ))}
        {rootPane('modules', () => (
          <KnowledgeBaseView
            core={session.ready()?.core}
            status={session.ready()?.status}
            coreStatus={coreStatus()}
            onRetryCore={() => window.location.reload()}
            onDownloadCore={session.downloadCore}
            active={navigation.view() === 'modules' && !navigation.documentReadActive()}
            onContentChanged={session.connectInstalledModules}
            onOpenInstalledCatalog={session.ensureInstalledModules}
            onAvailableUpdates={session.setAvailableModuleCount}
            knowledgeBaseEntry={!expandedNavigation()}
          />
        ))}
        {rootPane('assessments', () => (
          <AssessmentsView
            active={navigation.view() === 'assessments' && !navigation.documentReadActive()}
          />
        ))}
        {rootPane('calculators', () => (
          <CalculatorsView />
        ))}
        {rootPane('notes', () => (
          <NotesView
            core={session.searchCore() ?? session.ready()?.core}
            active={navigation.view() === 'notes' && !navigation.documentReadActive()}
            backToFiles={!expandedNavigation()}
            onContentChanged={session.connectInstalledModules}
          />
        ))}
        {rootPane('news', () => (
          <NewsView active={navigation.view() === 'news' && !navigation.documentReadActive()} />
        ))}
        {/* Mounted before the core is ready and kept when it arrives: no remount, no lost state. */}
        {rootPane('search', () => (
          <SearchHome
            navigationCore={session.ready()?.core}
            baseCore={session.ready() ? (session.searchCore() ?? session.ready()?.core) : undefined}
            coreStatus={coreStatus()}
            installedProgress={session.installedProgress()}
            onRetryCore={() => window.location.reload()}
            onDownloadCore={session.downloadCore}
            onContentChanged={session.connectInstalledModules}
            onOpenInstalledCatalog={session.ensureInstalledModules}
            splitNavigation={splitNavigation()}
            active={navigation.view() === 'search' && !navigation.documentReadActive()}
            onOpenKnowledgeBase={() => navigation.navigate('modules')}
            onOpenSettings={() => visitRoute('#/settings')}
            appUpdateReady={showUpdateBadge()}
          />
        ))}
        <Show
          when={navigation.documentReadActive() && (session.ready() || personalDocumentActive())}
        >
          <section class="app-view app-view--document-read active" aria-hidden={false}>
            <LazyBoundary>
              <Suspense fallback={<PageSkeleton variant="reader" fallbackHash="#/search" />}>
                <DocumentPageHost
                  getCore={() => session.ready()?.core}
                  reconnectContent={session.connectInstalledModules}
                  ensureInstalledModules={session.ensureInstalledModules}
                  stagedModuleReader={session.stagedModuleReader}
                />
              </Suspense>
            </LazyBoundary>
          </section>
        </Show>
        {/* A document link opened before the core is ready says why it waits, never a blank page. */}
        <Show
          when={
            navigation.documentReadActive() &&
            !session.ready() &&
            !personalDocumentActive() &&
            !showingBootScreen()
          }
        >
          <section class="app-view app-view--document-read active" aria-hidden={false}>
            <DocumentCoreWait
              status={coreStatus()}
              onRetry={() => window.location.reload()}
              onDownload={session.downloadCore}
            />
          </section>
        </Show>
      </main>

      <Show when={deferredHostsReady()}>
        <Suspense>
          <ReaderDictionaryHost
            core={session.searchCore() ?? session.ready()?.core}
            onContentChanged={session.connectInstalledModules}
          />
          <AskAiSheetHost />
        </Suspense>
      </Show>

      <Show
        when={
          session.ready() &&
          !embeddedFloatingWindow &&
          (floatingWindowsEnabled() || floatingWindows.hasTransientWindows())
        }
      >
        <Suspense>
          <FloatingWindowLayer manager={floatingWindows} onClose={closeFloatingWindow} />
        </Suspense>
      </Show>

      <Show
        when={
          shellReady() &&
          clinicalTabsEnabled() &&
          !embeddedFloatingWindow &&
          !medicalImageViewerActive() &&
          !floatingWindows.fullscreenWindowId() &&
          !profileHidesNavigation(activeProfile()) &&
          !isFullScreen(currentHash())
        }
      >
        <Suspense>
          <ClinicalTabsBar currentHash={currentHash()} />
        </Suspense>
      </Show>

      <Show when={signumOpen() !== undefined}>
        <Suspense>
          <SignumDialog
            open={!!signumOpen()}
            onClose={() => setSignumOpen(false)}
            core={session.ready()?.core}
            specialtyProfiles={signumOpen() ? getSpecialtyProfiles() : []}
          />
        </Suspense>
      </Show>
      <Show
        when={
          shellReady() &&
          !embeddedFloatingWindow &&
          !medicalImageViewerActive() &&
          !floatingWindows.fullscreenWindowId() &&
          !profileHidesNavigation(activeProfile()) &&
          !isFullScreen(currentHash())
        }
      >
        <Portal>
          <div
            ref={(element) => {
              const root = document.documentElement;
              const syncClearance = (): void => {
                const { height, width } = element.getBoundingClientRect();
                if (height > 0) {
                  root.style.setProperty('--bottom-dock-width', `${width}px`);
                  root.style.setProperty(
                    '--bottom-nav-clearance',
                    `calc(${Math.max(76, height + 16)}px + var(--nav-safe-bottom, 0px))`,
                  );
                }
              };
              const observer = new ResizeObserver(syncClearance);
              observer.observe(element);
              syncClearance();
              onCleanup(() => {
                observer.disconnect();
                root.style.removeProperty('--bottom-nav-clearance');
                root.style.removeProperty('--bottom-dock-width');
              });
            }}
            id="app-bottom-dock"
            class="app-bottom-dock"
            classList={{
              'app-bottom-dock--composer': !!composerNavigation(),
              'app-bottom-dock--folded': composerNavigation() === 'folded',
            }}
          >
            <AppBottomTray recorderEnabled={() => !activeProfile()}>
              <AppBottomNav
                class="app-bottom-dock__nav"
                view={dockView}
                items={navItems}
                dragIndex={bottomNav.dragIndex}
                dragging={bottomNav.dragging}
                pressed={bottomNav.pressed}
                availableModuleCount={session.availableModuleCount}
                downloadedModuleCount={session.downloadedModuleCount}
                dueReminderCount={session.dueReminderCount}
                newsUnreadCount={newsUnreadCount}
                appUpdateReady={showUpdateBadge}
                iosInstallHint={() => showIosInstallHint()}
                bubbleStyle={bottomNav.bubbleStyle}
                bindNav={bottomNav.bindNav}
                onPrefetch={(next) => {
                  if (next !== 'signum') preloadRootView(next);
                }}
                onPointerDown={bottomNav.handlePointerDown}
                onPointerMove={bottomNav.handlePointerMove}
                onPointerUp={bottomNav.handlePointerUp}
                onPointerCancel={bottomNav.handlePointerCancel}
                onItemClick={bottomNav.handleClick}
              />
            </AppBottomTray>
          </div>
        </Portal>
      </Show>

      <div
        id="app-bottom-left-controls"
        class="bottom-left-controls"
        classList={{
          'bottom-left-controls--no-nav':
            profileHidesNavigation(activeProfile()) || isFullScreen(currentHash()),
        }}
      />

      <div
        id="app-floating-controls"
        class="floating-window-controls"
        classList={{
          'floating-window-controls--no-nav':
            profileHidesNavigation(activeProfile()) || isFullScreen(currentHash()),
        }}
      >
        <Show
          when={
            session.ready() &&
            !embeddedFloatingWindow &&
            floatingWindowsEnabled() &&
            navigation.view() !== 'settings' &&
            !floatingWindows.fullscreenWindowId() &&
            (profileHidesNavigation(activeProfile()) || isFullScreen(currentHash()))
          }
        >
          <button
            class="floating-window-toggle floating-window-controls__item"
            type="button"
            aria-label={
              currentFloatingWindow()
                ? 'Вернуть страницу в обычный режим'
                : 'Открыть страницу в маленьком окне'
            }
            title={currentFloatingWindow() ? 'Вернуть в обычный режим' : 'Маленькое окно'}
            onClick={toggleFloatingWindow}
          >
            <AppGlyph
              name={currentFloatingWindow() ? 'browsers' : 'frame-corners'}
              class="floating-window-toggle__icon"
            />
          </button>
        </Show>
        {/* Retapping the chat tab returns to the quick questions. */}
        <Show
          when={
            !embeddedFloatingWindow &&
            !floatingWindows.fullscreenWindowId() &&
            currentHash().split('?')[0] !== '#/notes/diaries/chat'
          }
        >
          <ScrollTop
            scroller={() => (navigation.documentReadActive() ? fullscreenReader() : null)}
            showAfterScreens={navigation.view() === 'news' ? 0.35 : undefined}
          />
        </Show>
      </div>
    </div>
  );
}
