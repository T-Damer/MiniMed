// MiniMed app service worker (browser build only). The Capacitor shells load their assets from the
// device and never register it (state/app-update.ts).
//
// What it does: precaches the app shell and every script, style, font and small wasm of ONE build
// (the list is injected at build time by dev-server/service-worker-precache.ts), so the whole UI
// opens offline after the first visit, offline reloads included. Content packs, modules and models
// are never cached here: they live in OPFS/IndexedDB and `content/` bypasses this worker.
//
// A build that opens on a sign-in (the doctors' diaries, DIARY24) lists only the sign-in's files
// in `precache`; the rest of its app (`app`) is stored when the page says the doctor is in
// (CACHE_APP). A cache that holds the whole app is marked, and the next build's install then
// stores its whole app at once: an update never brings the loading back.
//
// Update flow: a new build is a new, byte-different sw.js with its own cache. It installs in the
// background and waits; the page shows «Доступно обновление» and only then posts SKIP_WAITING. Old
// caches are deleted on activation.
//
// The placeholder below becomes a JSON object in dist/sw.js. In `vite dev` it stays null and the
// worker stays out of the way.
const BUILD = /*__MINIMED_BUILD__*/ null;

const SHELL_PREFIX = 'minimed-shell-';
const LEGACY_SHELL_PREFIXES = ['localmed-shell-'];
const RUNTIME_CACHE = 'minimed-runtime-v1';
const INSTALL_CONCURRENCY = 8;
// A lazily loaded asset above this size (models, ONNX) is used from the network and not kept.
const RUNTIME_MAX_BYTES = 40 * 1024 * 1024;

const scope = self.registration.scope;
const shellCacheName = BUILD ? `${SHELL_PREFIX}${BUILD.id}` : '';

function absolute(path) {
  return new URL(path, scope).href;
}

// Hashed files (`assets/*`) never change under one name, so a new build may reuse the old copy.
function isImmutable(path) {
  return path.startsWith('assets/');
}

const precacheUrls = new Map();
const appUrls = new Map();
const optionalUrls = new Set();
const optionalPrefixes = [];
if (BUILD) {
  for (const path of BUILD.precache) precacheUrls.set(absolute(path), path);
  for (const path of BUILD.app ?? []) appUrls.set(absolute(path), path);
  for (const path of BUILD.optional) optionalUrls.add(absolute(path));
  for (const prefix of BUILD.optionalPrefixes) optionalPrefixes.push(absolute(prefix));
}

function isOptional(url) {
  return optionalUrls.has(url) || optionalPrefixes.some((prefix) => url.startsWith(prefix));
}
const indexUrl = absolute('index.html');
// Stored in a shell cache once it holds the whole app (`app` included).
const wholeAppMarker = absolute('__minimed-whole-app__');

function isShellUrl(url) {
  return precacheUrls.has(url) || appUrls.has(url);
}

async function copyOrFetch(cache, url, path, previous) {
  if (await cache.match(url)) return;
  if (isImmutable(path)) {
    for (const old of previous) {
      const hit = await old.match(url);
      if (hit) {
        await cache.put(url, hit);
        return;
      }
    }
  }
  const response = await fetch(
    new Request(url, { cache: isImmutable(path) ? 'default' : 'reload' }),
  );
  if (!response.ok) throw new Error(`Precache failed (${response.status}): ${path}`);
  await cache.put(url, response);
}

async function previousShells() {
  const previous = [];
  for (const name of await caches.keys()) {
    if (name.startsWith(SHELL_PREFIX) && name !== shellCacheName)
      previous.push(await caches.open(name));
  }
  return previous;
}

async function storeAll(cache, urls, previous) {
  const queue = [...urls];
  const run = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      await copyOrFetch(cache, next[0], next[1], previous);
    }
  };
  await Promise.all(Array.from({ length: INSTALL_CONCURRENCY }, run));
}

async function precacheBuild() {
  const cache = await caches.open(shellCacheName);
  const previous = await previousShells();
  // One failed file fails the install: the browser retries it, and a half-cached build would
  // break offline in ways nobody can see. Files cached by an earlier attempt are kept.
  await storeAll(cache, precacheUrls, previous);
  // The doctor was in on the build before: this one comes whole, so nothing loads after it.
  let whole = false;
  for (const old of previous) whole ||= Boolean(await old.match(wholeAppMarker));
  if (whole) await storeWholeApp(cache, previous);
}

async function storeWholeApp(cache, previous) {
  if (appUrls.size === 0 || (await cache.match(wholeAppMarker))) return;
  await storeAll(cache, appUrls, previous);
  await cache.put(wholeAppMarker, new Response('1'));
}

async function removeStaleCaches() {
  let upgraded = false;
  for (const name of await caches.keys()) {
    const legacy = LEGACY_SHELL_PREFIXES.some((prefix) => name.startsWith(prefix));
    if (legacy || (name.startsWith(SHELL_PREFIX) && name !== shellCacheName)) {
      upgraded ||= Boolean(await (await caches.open(name)).match(indexUrl));
      await caches.delete(name);
    }
  }
  const runtime = await caches.open(RUNTIME_CACHE);
  for (const request of await runtime.keys()) {
    const url = request.url;
    if (!isShellUrl(url) && !isOptional(url)) await runtime.delete(request);
  }
  // The next visible page consumes this once, even if activation happened with no tabs open.
  if (upgraded) await runtime.put(absolute('__minimed-updated__'), new Response(BUILD.id));
}

self.addEventListener('install', (event) => {
  if (BUILD) event.waitUntil(precacheBuild());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (BUILD) await removeStaleCaches();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  // The doctor is in: the rest of the app now, while they look at the list.
  if (event.data && event.data.type === 'CACHE_APP' && BUILD) {
    event.waitUntil(
      (async () => storeWholeApp(await caches.open(shellCacheName), await previousShells()))(),
    );
  }
});

function isShellNavigation(url) {
  // `diary/` is its own page with its own worker; every other path is the hash-routed app.
  // A fragment is ignored: iOS standalone may send `mode: navigate` for a hash-only change of
  // the scope URL. Answering with the cached shell is correct for a real load, and is why the
  // app must not assign `location.hash` for in-app routing (that remounts workers).
  const scopeNoSlash = scope.endsWith('/') ? scope.slice(0, -1) : scope;
  const pathUrl = url.origin + url.pathname;
  return pathUrl === scope || pathUrl === scopeNoSlash || url.href.split(/[?#]/u)[0] === indexUrl;
}

async function serveShell(request) {
  const cache = await caches.open(shellCacheName);
  const cached = await cache.match(indexUrl);
  return cached ?? fetch(request);
}

async function serveFromShell(url, request) {
  const cache = await caches.open(shellCacheName);
  const cached = await cache.match(url);
  if (!cached) return fetch(request);
  if (request.url === cached.url) return cached;
  // A file is stored under its path, but scripts may be asked for with a query (the SQLite OPFS
  // worker reads `?vfs=` from its own address). A response without an address of its own takes
  // the address of the request, which keeps `location` and `import.meta.url` as asked.
  return new Response(cached.body, {
    status: cached.status,
    statusText: cached.statusText,
    headers: cached.headers,
  });
}

async function serveRuntime(event, url, request) {
  // Briefs and the codebook change at stable URLs. Keep them with the build that
  // read them. Algorithm filenames are content hashes and survive a shell update.
  const clinical = url.startsWith(absolute('content/'));
  const cache = await caches.open(
    clinical && !url.endsWith('.webp') ? shellCacheName : RUNTIME_CACHE,
  );
  const cached = await cache.match(url);
  if (cached) return cached;
  const response = await fetch(request);
  const length = Number(response.headers.get('content-length') ?? 0);
  const htmlFallback = clinical && response.headers.get('content-type')?.includes('text/html');
  if (!htmlFallback && response.status === 200 && length <= RUNTIME_MAX_BYTES) {
    event.waitUntil(cache.put(url, response.clone()));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  if (!BUILD) return;
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (isShellNavigation(url)) event.respondWith(serveShell(request));
    return;
  }
  const key = url.origin + url.pathname;
  if (isShellUrl(key)) event.respondWith(serveFromShell(key, request));
  else if (isOptional(key)) event.respondWith(serveRuntime(event, key, request));
});

// Connected diary (ADR-0026): a push says only what happened (`{ kind }`, encrypted for this
// browser; an old subscription sends an empty push), and the text is fixed here, so nothing about
// a patient passes through the push service. A tap opens the doctor's diaries.
const DIARY_PUSH_TEXT = {
  alert: 'Срочная отметка пациента. Откройте, чтобы посмотреть.',
  withdrawn: 'Пациент отозвал согласие на наблюдение.',
  invite: 'Вас пригласили вести пациента.',
};

self.addEventListener('push', (event) => {
  let kind;
  try {
    kind = event.data?.json()?.kind;
  } catch {
    kind = undefined;
  }
  event.waitUntil(
    self.registration.showNotification('Сигнум', {
      body:
        DIARY_PUSH_TEXT[kind] ??
        'Срочная отметка или новое приглашение. Откройте, чтобы посмотреть.',
      tag: 'minimed-diary',
      renotify: true,
      icon: 'diaries/apple-touch-icon.png',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL('./index.html?profile=diaries#/notes/diaries', self.registration.scope)
    .href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find(
        (client) =>
          client.url.startsWith(self.registration.scope) &&
          new URL(client.url).searchParams.get('profile') === 'diaries',
      );
      if (open) {
        open.navigate(target);
        return open.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
