import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { type Connect, defineConfig, type Plugin } from 'vite';
import solid from 'vite-plugin-solid';

import { contentArchiveHeaders } from './src/dev-server/content-archive-headers';
import { colorSchemePlugin } from './src/dev-server/postcss-color-scheme';
import {
  downloadReleaseAsset,
  isReleaseCacheCurrent,
  type ReleaseCacheTarget,
  resolveReleaseCacheTarget,
} from './src/dev-server/release-cache';
import {
  type JobShell,
  type ShellChunk,
  shellAssets,
  writeServiceWorkerBuild,
} from './src/dev-server/service-worker-precache';
import {
  DIARY_CLINICIAN_SCALES,
  DIARY_QUESTIONNAIRES,
} from './src/features/diary/diary-questionnaire-list';

const require = createRequire(import.meta.url);

const releaseProxy = {
  target: 'https://github.com',
  changeOrigin: true,
  followRedirects: true,
  rewrite: (path: string) =>
    path.replace(/^\/content\/releases\//u, '/T-Damer/MiniMed/releases/download/'),
};

const LARGE_COMPANION_MIN_BYTES = 32 * 1024 * 1024;
const LARGE_COMPANION_PATHS = [
  'content/medications.db',
  'content/mkb.db',
  'content/ambulatory.db',
] as const;

const PDFJS_STATIC_DIRECTORIES = ['wasm', 'standard_fonts', 'cmaps', 'iccs'] as const;
const CORNERSTONE_CODEC_ASSETS = [
  ['@cornerstonejs/codec-charls/decodewasm', 'charlswasm_decode.wasm'],
  ['@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasm', 'libjpegturbowasm_decode.wasm'],
  ['@cornerstonejs/codec-openjpeg/decodewasm', 'openjpegwasm_decode.wasm'],
  ['@cornerstonejs/codec-openjph/wasm', 'openjphjs.wasm'],
] as const;

function copyDirectoryFiles(sourceDir: string, targetDir: string): void {
  mkdirSync(targetDir, { recursive: true });
  for (const name of readdirSync(sourceDir)) {
    const source = join(sourceDir, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(targetDir, name));
  }
}

function ensurePdfJsAssets(): Plugin {
  const pdfBuildFile = require.resolve('pdfjs-dist/build/pdf.mjs');
  const pdfRoot = join(dirname(pdfBuildFile), '..');
  const publicPdfRoot = fileURLToPath(new URL('./public/pdfjs', import.meta.url));
  return {
    name: 'ensure-pdfjs-assets',
    buildStart() {
      for (const directory of PDFJS_STATIC_DIRECTORIES) {
        const sourceDir = join(pdfRoot, directory);
        if (!existsSync(sourceDir)) continue;
        copyDirectoryFiles(sourceDir, join(publicPdfRoot, directory));
      }
    },
  };
}

function ensureCornerstoneCodecAssets(): Plugin {
  const publicCodecRoot = fileURLToPath(new URL('./public/cornerstone-codecs', import.meta.url));
  return {
    name: 'ensure-cornerstone-codec-assets',
    buildStart() {
      mkdirSync(publicCodecRoot, { recursive: true });
      for (const [moduleId, fileName] of CORNERSTONE_CODEC_ASSETS) {
        copyFileSync(require.resolve(moduleId), join(publicCodecRoot, fileName));
      }
    },
  };
}

/**
 * Dev/preview only: serve MiniMed release assets (for example the 19 MB ECG digitizer) from a
 * gitignored disk cache, fetching each from GitHub once. The app still verifies size and SHA-256.
 */
function localReleaseCache(): Plugin {
  const cacheRoot = fileURLToPath(new URL('./.cache/releases', import.meta.url));
  const pending = new Map<string, Promise<void>>();
  const serveCached = (
    target: ReleaseCacheTarget,
    request: IncomingMessage,
    response: ServerResponse,
  ): void => {
    response.statusCode = 200;
    response.setHeader('Content-Type', 'application/octet-stream');
    response.setHeader('Content-Length', String(statSync(target.path).size));
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'HEAD') response.end();
    else createReadStream(target.path).pipe(response);
  };
  const fail = (target: ReleaseCacheTarget, response: ServerResponse, cause: unknown): void => {
    console.error(`[local-release-cache] ${target.tag}/${target.fileName}:`, cause);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.statusCode = 502;
    response.end('Release asset download failed.');
  };
  /**
   * A cache miss forwards the bytes to the first caller while they are written to disk: the app
   * shows real download progress from the first byte instead of waiting for the whole file.
   * Concurrent callers wait for the finished copy.
   */
  const fetchAndServe = (
    target: ReleaseCacheTarget,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> =>
    downloadReleaseAsset(target, (upstream) => {
      if (request.method === 'HEAD' || response.destroyed) return;
      response.statusCode = 200;
      response.setHeader('Content-Type', 'application/octet-stream');
      const length = upstream.headers['content-length'];
      if (length) response.setHeader('Content-Length', length);
      response.setHeader('Cache-Control', 'no-store');
      upstream.pipe(response);
    }).then(
      () => {
        if (request.method === 'HEAD' && !response.writableEnded)
          serveCached(target, request, response);
      },
      (cause: unknown) => {
        fail(target, response, cause);
        throw cause;
      },
    );
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    const target =
      request.method === 'GET' || request.method === 'HEAD'
        ? resolveReleaseCacheTarget(cacheRoot, request.url ?? '')
        : undefined;
    if (!target) {
      next();
      return;
    }
    const waitForCopy = (running: Promise<void>): void => {
      running.then(
        () => serveCached(target, request, response),
        (cause: unknown) => fail(target, response, cause),
      );
    };
    const running = pending.get(target.path);
    if (running) {
      waitForCopy(running);
      return;
    }
    isReleaseCacheCurrent(target).then(
      (current) => {
        if (current) {
          serveCached(target, request, response);
          return;
        }
        const raced = pending.get(target.path);
        if (raced) {
          waitForCopy(raced);
          return;
        }
        // A replaced release keeps its file name; the catalog digest decided that this copy is stale.
        const download = fetchAndServe(target, request, response).finally(() =>
          pending.delete(target.path),
        );
        pending.set(target.path, download);
        download.catch(() => undefined);
      },
      (cause: unknown) => fail(target, response, cause),
    );
  };
  return {
    name: 'local-release-cache',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/**
 * Dev/preview only: `.gz` archives under `content/` travel as opaque `application/gzip` instead
 * of a gzip transfer encoding, matching the published Pages mirror (see content-archive-headers.ts).
 */
function contentArchiveServing(): Plugin {
  return {
    name: 'content-archive-headers',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(contentArchiveHeaders);
    },
    configurePreviewServer(server) {
      server.middlewares.use(contentArchiveHeaders);
    },
  };
}

const KATEX_STYLESHEET = /[\\/]katex[\\/]dist[\\/]katex\.css(?:\?|$)/u;
const KATEX_LEGACY_FONT_SOURCE = /,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/gu;

/**
 * KaTeX declares every face as woff2, woff and ttf and Vite would emit all three. The Android
 * WebView (Chrome 36+) and WKWebView (Safari 10+) read woff2, so the legacy sources are dropped
 * from the stylesheet before Vite resolves its `url()` references (the `?inline` print copy too).
 */
function katexWoff2Only(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!KATEX_STYLESHEET.test(id)) return undefined;
      const stripped = code.replace(KATEX_LEGACY_FONT_SOURCE, '');
      if (!stripped.includes('.woff2)') || /\.(?:woff|ttf)\)/u.test(stripped)) {
        this.error('katex.css no longer matches the woff2-only filter; update katexWoff2Only().');
      }
      return { code: stripped, map: null };
    },
  };
}

const EXCALIDRAW_CJK_FONT_URL_DIR = '/excalidraw/fonts/Xiaolai/';

/**
 * Excalidraw falls back to its Xiaolai CJK family for Chinese/Japanese/Korean text and requests
 * one `Xiaolai-Regular-<hash>.woff2` per unicode range; when the file is missing it silently
 * retries on esm.sh. The 12 MiB family is not shipped (Russian app), so every file name is served
 * as the same 312-byte font that maps no CJK code point: the request succeeds locally, no third-party host is
 * contacted, and the characters fall through to the system font.
 */
function excalidrawCjkFontStubs(): Plugin {
  const stub = readFileSync(new URL('./src/dev-server/empty-glyph-font.woff2', import.meta.url));
  const fontNames = (): string[] =>
    readdirSync(
      fileURLToPath(
        new URL(
          '../../node_modules/@excalidraw/excalidraw/dist/prod/fonts/Xiaolai',
          import.meta.url,
        ),
      ),
    ).filter((name) => name.endsWith('.woff2'));
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    const path = (request.url ?? '').split('?')[0] ?? '';
    if (!path.includes(EXCALIDRAW_CJK_FONT_URL_DIR) || !path.endsWith('.woff2')) {
      next();
      return;
    }
    response.statusCode = 200;
    response.setHeader('Content-Type', 'font/woff2');
    response.setHeader('Content-Length', String(stub.length));
    response.end(request.method === 'HEAD' ? undefined : stub);
  };
  return {
    name: 'excalidraw-cjk-font-stubs',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    generateBundle() {
      for (const name of fontNames()) {
        this.emitFile({
          type: 'asset',
          fileName: `excalidraw/fonts/Xiaolai/${name}`,
          source: stub,
        });
      }
    },
  };
}

/** Artifacts that belong to the download catalog and never ship inside the app. */
function remoteOnlyModuleFiles(): string[] {
  const catalog = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./src/features/modules/catalog.preview.json', import.meta.url)),
      'utf8',
    ),
  ) as { modules: { id: string; tags?: string[]; artifacts?: { url?: string }[] }[] };
  return catalog.modules
    .filter(
      (module) =>
        module.tags?.includes('remote-only') ||
        module.id === 'minimed.reference.herbal' ||
        module.id === 'minimed.reference.herbal.plates',
    )
    .flatMap((module) => module.artifacts ?? [])
    .map((artifact) => artifact.url?.split('/').at(-1) ?? '')
    .filter((file) => /\.(?:db(?:\.gz|\.zst)?|zip)$/u.test(file));
}

function excludeOptionalPublicAssets(): Plugin {
  let outDir = 'dist';

  return {
    name: 'exclude-optional-public-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      // The unreviewed local reference is installed explicitly in DEV, never bundled for release.
      rmSync(join(outDir, 'content/definition-reference'), { recursive: true, force: true });
      // OCR language data is a verified on-demand download (features/ocr), never bundled; this
      // also drops a `public/tessdata` left in a checkout by the former build-time download.
      rmSync(join(outDir, 'tessdata'), { recursive: true, force: true });
      // Illustrations are verified optional downloads; keep their small manifest in the app.
      rmSync(join(outDir, 'content/reference-images/assets'), { recursive: true, force: true });
      // Keep remote-only packs and the herbal book's text and plates available on demand.
      if (process.env['VITE_USE_LOCAL_MODULE_ARTIFACTS'] !== 'true') {
        for (const file of remoteOnlyModuleFiles()) {
          rmSync(join(outDir, 'content/modules', file), { force: true });
        }
      }
      const packageLarge = process.env['VITE_PACKAGE_LARGE_COMPANIONS'] === 'true';
      const inCi = process.env['CI'] === 'true' || process.env['GITHUB_ACTIONS'] === 'true';
      if (packageLarge || !inCi) return;
      for (const relativePath of LARGE_COMPANION_PATHS) {
        const absolutePath = join(outDir, relativePath);
        if (!existsSync(absolutePath)) continue;
        if (statSync(absolutePath).size < LARGE_COMPANION_MIN_BYTES) continue;
        rmSync(absolutePath, { recursive: true, force: true });
      }
    },
  };
}

/**
 * The screens a build for one job (`VITE_APP_PROFILE`) opens, as the modules (from the repository
 * root) its root views and lazy routes start at: the service worker precaches their chunks and what
 * they import, and keeps the rest of the app's lazy chunks after first use (about a third of the
 * download at install). The last group is what the page imports while it starts or a screen scores
 * answers, outside those chunks' static imports.
 */
const PROFILE_SHELL_MODULES: Readonly<Record<string, readonly string[]>> = {
  diaries: [
    // The page itself shows only the sign-in (app/mount-diaries.tsx); the app comes after it.
    'apps/app/src/app/App.tsx',
    'apps/app/src/features/notes/NotesView.tsx',
    'apps/app/src/features/assessments/AssessmentsView.tsx',
    'apps/app/src/features/settings/SettingsView.tsx',
    'apps/app/src/features/diary/dashboard/DiaryDashboard.tsx',
    'apps/app/src/features/downloads/restore-downloads.ts',
    'apps/app/src/state/note-library-sync.ts',
    'apps/app/src/state/web-theme-color.ts',
    'apps/app/src/state/fullscreen-inset.ts',
    'content/tool-modules/psychology.json',
    'content/tool-modules/obstetrics-gynecology.json',
  ],
};

/** A profile's own lazily imported parts, kept with its shell so nothing loads after sign-in. */
const PROFILE_LAZY_ROOTS: Readonly<Record<string, RegExp>> = {
  diaries: /[\\/]src[\\/](?:features[\\/]diary|diary)[\\/]/u,
};

/**
 * Profiles whose page opens on a sign-in (DIARY24, owner 2026-11-04: «the first open loads only the
 * sign-in; after it, the whole app»): the service worker stores the sign-in's files at install and
 * the rest once the page says the user is in. They also open no search core.
 */
const PROFILE_SIGN_IN: Readonly<Record<string, readonly string[]>> = {
  // What the page imports while it starts, beside the sign-in's own chunks (main.tsx).
  diaries: ['apps/app/src/state/web-theme-color.ts', 'apps/app/src/state/fullscreen-inset.ts'],
};

/** Workers a profile's start-up spawns (emitted as files of their own, not as chunks of the bundle). */
const PROFILE_SHELL_FILES: Readonly<Record<string, readonly RegExp[]>> = {
  diaries: [/^assets\/opfs-pack\.worker-/u],
};

/**
 * Production build only: lists the shell of this build (scripts, styles, fonts, small wasm) in
 * `sw.js`, so the service worker precaches exactly it, and writes `build-manifest.json` for the
 * Pages deploy. The Capacitor builds ship the same files; their shells never register the worker.
 * A build for one job lists only that job's chunks as the shell (`PROFILE_SHELL_MODULES`).
 */
function serviceWorkerPrecache(): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  let shell: JobShell | undefined;
  return {
    name: 'service-worker-precache',
    apply: 'build',
    configResolved(config) {
      // `resolve`: an absolute --outDir (the GitVerse copy builds into a temporary folder) stays as is.
      outDir = resolve(config.root, config.build.outDir);
      root = config.root;
    },
    generateBundle(_options, bundle) {
      const profile = process.env['VITE_APP_PROFILE'] ?? '';
      const modules = PROFILE_SHELL_MODULES[profile];
      if (!modules) return;
      const chunks: ShellChunk[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        const meta = (output as { viteMetadata?: ViteChunkMetadata }).viteMetadata;
        chunks.push({
          fileName: output.fileName,
          imports: output.imports,
          moduleIds: output.moduleIds,
          facadeModuleId: output.facadeModuleId,
          isEntry: output.isEntry,
          files: [...(meta?.importedCss ?? []), ...(meta?.importedAssets ?? [])],
        });
      }
      const repository = fileURLToPath(new URL('../../', import.meta.url));
      const files = PROFILE_SHELL_FILES[profile] ?? [];
      const page = join(root, 'index.html');
      const assets = new Set([
        ...shellAssets(
          chunks,
          page,
          modules.map((module) => join(repository, module)),
          PROFILE_LAZY_ROOTS[profile],
        ),
        ...Object.keys(bundle).filter((name) => files.some((pattern) => pattern.test(name))),
      ]);
      const signIn = PROFILE_SIGN_IN[profile];
      shell = signIn
        ? {
            assets,
            signIn: shellAssets(
              chunks,
              page,
              signIn.map((module) => join(repository, module)),
            ),
            noSearch: true,
          }
        : { assets };
    },
    closeBundle() {
      const release = JSON.parse(
        readFileSync(fileURLToPath(new URL('../../release.json', import.meta.url)), 'utf8'),
      ) as { version: string };
      writeServiceWorkerBuild(outDir, release.version, shell);
    },
  };
}

/**
 * The diaries copy starts on the sign-in alone (DIARY24): `main.tsx` mounts through
 * `@/app/mount-app`, which in this build is `app/mount-diaries.tsx` — the sign-in when nobody is
 * in, the app (loaded then) otherwise. Every other build mounts the app at once.
 */
const MOUNT_APP = /(?:^@|[\\/]src)[\\/]app[\\/]mount-app(?:\.tsx)?$/u;

function diariesEntry(): Plugin {
  const gate = fileURLToPath(new URL('./src/app/mount-diaries.tsx', import.meta.url));
  return {
    name: 'diaries-entry',
    enforce: 'pre',
    resolveId(source) {
      // The `@` alias has already turned the import into an absolute path.
      if (process.env['VITE_APP_PROFILE'] !== 'diaries' || !MOUNT_APP.test(source))
        return undefined;
      return gate;
    },
  };
}

/** What the diaries copy keeps of the tool packs: patients' questionnaires and visit scales. */
const DIARY_PACK_SCALES = [...DIARY_QUESTIONNAIRES, ...DIARY_CLINICIAN_SCALES];

const MODULE_CATALOG_FILE =
  /[\\/]features[\\/]modules[\\/]catalog\.(preview|terminology)\.json\?raw$/u;

/**
 * The diaries copy needs of the ~10 MB module catalog only the core and the tool modules holding
 * its questionnaires (`DIARY_QUESTIONNAIRES`, built in and registered as installed): the release
 * catalog shrinks to those entries and the bundled terminology to none (DIARY24: the catalog was
 * half of what the diaries downloaded). Every other build keeps the catalog whole.
 */
function diaryCatalogSubset(): Plugin {
  return {
    name: 'diary-catalog-subset',
    enforce: 'pre',
    load(id) {
      if (process.env['VITE_APP_PROFILE'] !== 'diaries') return undefined;
      const which = MODULE_CATALOG_FILE.exec(id)?.[1];
      if (!which) return undefined;
      if (which === 'terminology') return `export default ${JSON.stringify('[]')};`;
      const catalog = JSON.parse(readFileSync(id.replace(/\?raw$/u, ''), 'utf8')) as {
        modules: { id: string; kind: string }[];
      };
      const packs = new Set(DIARY_PACK_SCALES.map((scale) => `minimed.tools.${scale.pack}.ru`));
      const modules = catalog.modules.filter(
        (module) => module.kind === 'core' || packs.has(module.id),
      );
      const missing = [...packs].filter((pack) => !modules.some((module) => module.id === pack));
      if (missing.length > 0) this.error(`The module catalog lacks ${missing.join(', ')}.`);
      return `export default ${JSON.stringify(JSON.stringify({ ...catalog, modules }))};`;
    },
  };
}

const DIARY_PACK_FILE = /[\\/]content[\\/]tool-modules[\\/]([a-z-]+)\.json(?:\?|$)/u;

/**
 * The diaries copy carries only the built-in scales a diary can hold (`DIARY_QUESTIONNAIRES`),
 * not whole tool packs: the psychology and obstetrics packs shrink to the questionnaires the app
 * profile lists, which it registers as installed (no module download). Every other build keeps the
 * packs whole.
 */
function diaryPackSubset(): Plugin {
  return {
    name: 'diary-pack-subset',
    enforce: 'pre',
    transform(code, id) {
      if (process.env['VITE_APP_PROFILE'] !== 'diaries') return undefined;
      const pack = DIARY_PACK_FILE.exec(id)?.[1];
      if (!pack) return undefined;
      const slugs = DIARY_PACK_SCALES.filter((scale) => scale.pack === pack).map(
        (scale) => scale.slug,
      );
      if (slugs.length === 0) return undefined;
      const parsed = JSON.parse(code) as { tools: { slug: string }[] };
      const tools = parsed.tools.filter((tool) => slugs.includes(tool.slug));
      const missing = slugs.filter((slug) => !tools.some((tool) => tool.slug === slug));
      if (missing.length > 0)
        this.error(`The ${pack} tool pack lacks the diary scales: ${missing.join(', ')}.`);
      return { code: JSON.stringify({ ...parsed, tools }), map: null };
    },
  };
}

const TOOL_MODULES_DIR = fileURLToPath(new URL('../../content/tool-modules', import.meta.url));

interface ToolModuleFile {
  readonly tools: readonly { readonly id: string; readonly kind: string }[];
}

/** Every calculator of the tool packs, by id: one record each, as the pack's own JSON holds it. */
function calculatorRecords(): Map<string, string> {
  const records = new Map<string, string>();
  for (const name of readdirSync(TOOL_MODULES_DIR).toSorted()) {
    if (!name.endsWith('.json')) continue;
    const pack = JSON.parse(readFileSync(join(TOOL_MODULES_DIR, name), 'utf8')) as ToolModuleFile;
    for (const tool of pack.tools) {
      if (tool.kind !== 'calculator') continue;
      if (records.has(tool.id)) throw new Error(`Calculator ${tool.id} is in two tool packs.`);
      records.set(tool.id, JSON.stringify(tool));
    }
  }
  return records;
}

/** `tools/<digest of every record>`: a changed calculator lands in a new folder, never a stale cache. */
function calculatorFilesDirectory(records: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256');
  for (const [id, record] of records) hash.update(`${id}\0${record}\0`);
  return `tools/${hash.digest('hex').slice(0, 12)}`;
}

/**
 * One file per calculator, `tools/<digest>/<id>.json` (CALCLINK, owner 2026-11-08: a calculator
 * sent as a link opens at once, without its section's pack). A calculator that is not installed
 * reads only its own record (9–15 KB) instead of the section download; the service worker keeps
 * what was opened (`tools/` is an optional directory), and the packs stay the offline install.
 * The app learns the folder from `__CALCULATOR_FILES__`.
 */
function calculatorToolFiles(): Plugin {
  let records = calculatorRecords();
  const directory = calculatorFilesDirectory(records);
  return {
    name: 'calculator-tool-files',
    config() {
      return { define: { __CALCULATOR_FILES__: JSON.stringify(directory) } };
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0] ?? '';
        const prefix = `/${directory}/`;
        if (!path.startsWith(prefix) || !path.endsWith('.json')) {
          next();
          return;
        }
        records = calculatorRecords();
        const record = records.get(path.slice(prefix.length, -'.json'.length));
        if (!record) {
          next();
          return;
        }
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.end(record);
      });
    },
    generateBundle() {
      records = calculatorRecords();
      if (calculatorFilesDirectory(records) !== directory) {
        this.error('The tool packs changed during the build; build again.');
      }
      for (const [id, record] of records) {
        this.emitFile({ type: 'asset', fileName: `${directory}/${id}.json`, source: record });
      }
    },
  };
}

/** What Vite records on each output chunk: the styles and assets it pulls in. */
interface ViteChunkMetadata {
  readonly importedCss?: ReadonlySet<string>;
  readonly importedAssets?: ReadonlySet<string>;
}

export default defineConfig({
  base: './',
  plugins: [
    solid(),
    katexWoff2Only(),
    diariesEntry(),
    diaryCatalogSubset(),
    diaryPackSubset(),
    calculatorToolFiles(),
    excalidrawCjkFontStubs(),
    ensurePdfJsAssets(),
    ensureCornerstoneCodecAssets(),
    excludeOptionalPublicAssets(),
    serviceWorkerPrecache(),
    localReleaseCache(),
    contentArchiveServing(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'decode-named-character-reference': require.resolve('decode-named-character-reference'),
      '@minimed-rars-wasm': fileURLToPath(
        new URL('../../node_modules/@bitplane/rars/browser/wasm/rars_wasm.js', import.meta.url),
      ),
    },
  },
  // Every prefers-color-scheme block also follows the in-app theme (state/theme.ts).
  css: { postcss: { plugins: [colorSchemePlugin()] } },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
    include: [
      // Workers import these lazily; discovering them mid-session made Vite reload the page.
      '@huggingface/transformers',
      'onnxruntime-web',
      // Keep lazy viewers and thumbnails on one Cornerstone/NiiVue runtime/cache so opening
      // the first CT or MRI in dev never triggers a mid-session dep re-optimization reload.
      '@cornerstonejs/core',
      '@cornerstonejs/tools',
      '@cornerstonejs/metadata',
      '@cornerstonejs/dicom-image-loader',
      '@cornerstonejs/codec-charls/decodewasmjs',
      '@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs',
      '@cornerstonejs/codec-openjpeg/decodewasmjs',
      '@cornerstonejs/codec-openjph/wasmjs',
      'dcmjs',
      '@niivue/niivue',
      '@niivue/niivue/drawing',
    ],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      // The patient diary is a separate light page: no medical core, no app service worker.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        diary: fileURLToPath(new URL('./diary/index.html', import.meta.url)),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/content/releases': releaseProxy,
      // The connected diary's service (apps/diary-server) answers on the app's own origin in
      // production; in development it runs next to Vite.
      '/api': process.env['DIARY_SERVER_URL'] ?? 'http://127.0.0.1:8790',
    },
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  preview: {
    host: '127.0.0.1',
    proxy: {
      '/content/releases': releaseProxy,
      // The connected diary's service (apps/diary-server) answers on the app's own origin in
      // production; in development it runs next to Vite.
      '/api': process.env['DIARY_SERVER_URL'] ?? 'http://127.0.0.1:8790',
    },
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
});
