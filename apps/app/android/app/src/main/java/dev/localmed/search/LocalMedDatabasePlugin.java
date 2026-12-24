package dev.localmed.search;

import android.database.Cursor;
import net.zetetic.database.sqlcipher.SQLiteDatabase;
import android.database.sqlite.SQLiteDatabaseCorruptException;
import android.database.sqlite.SQLiteException;
import android.util.Base64;
import android.util.Log;
import android.os.SystemClock;
import android.system.Os;
import android.system.StructStat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "LocalMedDatabase")
public final class LocalMedDatabasePlugin extends Plugin {
    private static final int BUFFER_SIZE = 64 * 1024;
    private static final Pattern SAFE_FILE_NAME = Pattern.compile("[A-Za-z0-9._-]{1,120}");
    private static final Pattern READ_QUERY = Pattern.compile("^(SELECT|WITH)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern ROUTED_CHECKSUM = Pattern.compile("sha256:[a-f0-9]{64}");

    private static final String DEFAULT_DATABASE_NAME = "core.db";
    private static final String BUNDLED_CORE = "minimed-search/core.db.gzip";
    private static final String BUNDLED_ROUTER = "minimed-search/module-search-routing.db";

    private final Object databaseLock = new Object();
    private final Map<String, SQLiteDatabase> databases = new ConcurrentHashMap<>();
    private final Map<String, Object> databaseLocks = new ConcurrentHashMap<>();
    private SQLiteDatabase database;
    // Owned by openExecutor, independently of the core's lifecycle during module refreshes.
    private SQLiteDatabase moduleSearchRouter;
    private boolean positionalRouter;
    private final java.util.concurrent.ExecutorService openExecutor = Executors.newSingleThreadExecutor();

    private String resolveDatabaseName(PluginCall call) {
        String name = call.getString("databaseName");
        if (name == null || name.isEmpty()) return DEFAULT_DATABASE_NAME;
        if (!SAFE_FILE_NAME.matcher(name).matches()) {
            throw new IllegalArgumentException("Invalid database file name.");
        }
        return name;
    }

    /** Releases idle SQLite native page caches under Android memory pressure without closing DBs. */
    public void trimMemory() {
        openExecutor.execute(() -> {
            shrinkDatabase(database, databaseLock);
            for (Map.Entry<String, SQLiteDatabase> entry : databases.entrySet()) {
                shrinkDatabase(entry.getValue(), lockFor(entry.getKey()));
            }
            // Router operations are serialized on openExecutor.
            if (moduleSearchRouter != null) shrinkDatabase(moduleSearchRouter, moduleSearchRouter);
        });
    }

    private static void shrinkDatabase(SQLiteDatabase db, Object lock) {
        if (db == null) return;
        synchronized (lock) {
            if (!db.isOpen()) return;
            try {
                db.execSQL("PRAGMA shrink_memory");
            } catch (RuntimeException ignored) {
                Log.w("LocalMedDatabase", "Unable to release an idle SQLite page cache.");
            }
        }
    }

    private Object lockFor(String name) {
        if (DEFAULT_DATABASE_NAME.equals(name)) return databaseLock;
        return databaseLocks.computeIfAbsent(name, unused -> new Object());
    }

    @PluginMethod
    public void hasCorePack(PluginCall call) {
        String checksum = normalizeChecksum(call.getString("expectedSha256"));
        File directory = new File(getContext().getFilesDir(), "localmed/content");
        JSObject result = new JSObject();
        result.put("databasePath", new File(directory, "core.db").getAbsolutePath());
        try {
            boolean installed = checksum != null &&
                new File(directory, "core.db").isFile() &&
                checksum.equals(readMarker(new File(directory, "core.db.sha256")));
            result.put("installed", installed);
            if (!installed) {
                try (InputStream asset = getContext().getAssets().open(BUNDLED_CORE)) {
                    result.put("bundled", true);
                } catch (FileNotFoundException absent) {
                    result.put("bundled", false);
                }
            }
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Unable to inspect core database: " + safeMessage(error));
        }
    }

    @PluginMethod
    public void openModuleSearchRouter(PluginCall call) {
        openExecutor.execute(() -> {
            try {
                if (moduleSearchRouter == null) {
                    String checksum;
                    try (DataInputStream source = new DataInputStream(
                        getContext().getAssets().open(BUNDLED_ROUTER + ".sha256"))) {
                        byte[] markerBytes = new byte[65];
                        source.readFully(markerBytes);
                        checksum = new String(markerBytes, StandardCharsets.US_ASCII).trim();
                    }
                    if (!checksum.matches("[a-f0-9]{64}")) throw new IOException("Invalid routing identity.");
                    File directory = new File(getContext().getFilesDir(), "localmed/content");
                    ensureDirectory(directory);
                    File target = new File(directory, "module-search-routing.db");
                    File marker = new File(directory, target.getName() + ".sha256");
                    boolean copied = installAssetIfNeeded(BUNDLED_ROUTER + ".gzip", target, marker, checksum);
                    if (!copied && !checksum.equals(sha256(target))) {
                        deleteIfExists(marker);
                        throw new IOException("Installed router checksum mismatch.");
                    }
                    moduleSearchRouter = NativePackDatabase.openReadOnly(target);
                    try (Cursor version = moduleSearchRouter.rawQuery("PRAGMA user_version", null)) {
                        if (!version.moveToFirst() || (version.getInt(0) != 1 && version.getInt(0) != 2)) {
                            throw new IOException("Unsupported module routing schema.");
                        }
                        positionalRouter = version.getInt(0) == 2;
                    }
                }
                JSObject result = new JSObject();
                result.put("covered", moduleSearchChecksums("SELECT sha256 FROM pack", null));
                call.resolve(result);
            } catch (Exception | LinkageError error) {
                closeModuleSearchRouter();
                call.reject("Packaged module search router unavailable.");
            }
        });
    }

    @PluginMethod
    public void routeModuleSearch(PluginCall call) {
        String match = call.getString("match");
        String fragmentMatch = call.getString("fragmentMatch");
        if (match == null || match.isEmpty() || match.length() > 8192 ||
                (fragmentMatch != null && fragmentMatch.length() > 8192)) {
            call.reject("Invalid module search expression.");
            return;
        }
        openExecutor.execute(() -> {
            try {
                if (moduleSearchRouter == null) throw new IOException("Router is closed.");
                JSObject result = new JSObject();
                // A v2 row preserves the original FTS position and column. Only return
                // module identities across the bridge, even for very frequent terms.
                if (positionalRouter) {
                    if (fragmentMatch == null || fragmentMatch.isEmpty()) {
                        throw new IOException("Missing fragment expression.");
                    }
                    result.put("matches", moduleSearchChecksums(
                        "SELECT sha256 FROM pack WHERE id IN " +
                        "(SELECT DISTINCT rowid >> 32 FROM fragments WHERE fragments MATCH ?)",
                        new String[] {fragmentMatch}));
                } else {
                    result.put("matches", moduleSearchChecksums(
                        "SELECT pack.sha256 FROM vocabulary JOIN pack ON pack.id = vocabulary.rowid " +
                            "WHERE vocabulary MATCH ?", new String[] {match}));
                }
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Packaged module search routing failed.");
            }
        });
    }

    private JSArray moduleSearchChecksums(String sql, String[] args) {
        JSArray result = new JSArray();
        try (Cursor cursor = moduleSearchRouter.rawQuery(sql, args)) {
            while (cursor.moveToNext()) {
                String checksum = cursor.getString(0);
                if (!ROUTED_CHECKSUM.matcher(checksum).matches()) {
                    throw new IllegalStateException("Invalid module routing checksum.");
                }
                result.put(checksum);
            }
        }
        return result;
    }

    private void closeModuleSearchRouter() {
        if (moduleSearchRouter == null) return;
        moduleSearchRouter.close();
        moduleSearchRouter = null;
    }

    /** Only app-owned opaque IDs are accepted; never accept a caller-controlled file path. */
    private File downloadStage(String id) throws IOException {
        if (id == null || !id.matches("[a-f0-9]{64}")) {
            throw new IOException("Invalid download identifier.");
        }
        File external = getContext().getExternalFilesDir(null);
        if (external == null) throw new IOException("Download storage is unavailable.");
        File directory = new File(external, "minimed-downloads");
        ensureDirectory(directory);
        File stage = new File(directory, id + ".part");
        if (!directory.getCanonicalFile().getParentFile().equals(external.getCanonicalFile())
            || !stage.getCanonicalFile().getParentFile().equals(directory.getCanonicalFile())) {
            throw new IOException("Download path escapes its staging directory.");
        }
        return stage;
    }

    @PluginMethod
    public void prepareNativeDownload(PluginCall call) {
        try {
            String id = call.getString("id");
            File stage = downloadStage(id);
            JSObject result = new JSObject();
            result.put("destination", "minimed-downloads/" + id + ".part");
            result.put("filePath", stage.getAbsolutePath());
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Не удалось подготовить файл загрузки.", "NATIVE_DOWNLOAD_STORAGE_FAILED");
        }
    }

    @PluginMethod
    public void inspectNativeDownload(PluginCall call) {
        try {
            File stage = downloadStage(call.getString("id"));
            if (!stage.isFile()) throw new IOException("Download file is absent.");
            JSObject result = new JSObject();
            result.put("filePath", stage.getAbsolutePath());
            result.put("sizeBytes", stage.length());
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Скачанный файл недоступен.", "NATIVE_DOWNLOAD_STORAGE_FAILED");
        }
    }

    @PluginMethod
    public void installDownloadedCore(PluginCall call) {
        String checksum = normalizeChecksum(call.getString("expectedSha256"));
        if (checksum == null || !checksum.matches("[a-f0-9]{64}")) {
            call.reject("A valid core checksum is required.");
            return;
        }
        openExecutor.execute(() -> {
            synchronized (databaseLock) {
                try {
                    if (database != null && database.isOpen()) {
                        throw new IOException("Close the active database before replacement.");
                    }
                    File stage = downloadStage(call.getString("id"));
                    File directory = new File(getContext().getFilesDir(), "localmed/content");
                    ensureDirectory(directory);
                    File target = new File(directory, "core.db");
                    File marker = new File(directory, "core.db.sha256");
                    if (new File(directory, "core.db.backup").exists()) {
                        deleteIfExists(validationMarker(target));
                    }
                    recoverInterruptedInstall(target, new File(directory, "core.db.backup"), marker, checksum);
                    try (InputStream input = VerifiedPackFiles.openTransfer(
                        new FileInputStream(stage), call.getString("compression"))) {
                        VerifiedPackFiles.install(input, target, marker, validationMarker(target), checksum, phase -> {
                            JSObject progress = new JSObject();
                            progress.put("loaded", stage.length());
                            progress.put("total", stage.length());
                            progress.put("phase", phase);
                            notifyListeners("coreDownloadProgress", progress);
                        });
                    }
                    call.resolve();
                } catch (Exception error) {
                    // Do not turn transport completion into installation success on validation failure.
                    call.reject("Не удалось проверить или установить ядро.", "NATIVE_CORE_INSTALL_FAILED");
                }
            }
        });
    }

    @PluginMethod
    public void openPack(PluginCall call) {
        String assetPath = call.getString("assetPath");
        String databaseName = call.getString("databaseName");
        String expectedSha256 = normalizeChecksum(call.getString("expectedSha256"));

        if (!isSafeAssetPath(assetPath)) {
            call.reject("Invalid packaged database asset path.");
            return;
        }
        if (databaseName == null || !SAFE_FILE_NAME.matcher(databaseName).matches()) {
            call.reject("Invalid packaged database file name.");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("[a-f0-9]{64}")) {
            call.reject("A SHA-256 checksum is required for the packaged database.");
            return;
        }

        // JS awaits actual completion and cleanup; it must not race an uncancellable timeout.
        openExecutor.execute(() -> {
            synchronized (databaseLock) {
                JSObject timings = new JSObject();
                long started = SystemClock.elapsedRealtime();
                long phaseStarted = started;
                String phase = "capabilities";
                File validationMarker = null;
                File checksumMarker = null;
                try {
                    closeDatabase();
                    // Probe the bundled runtime, not the 490 MiB pack, before touching its bytes.
                    String sqliteVersion = probeRuntimeFts5();
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    phase = "installedFile";
                    phaseStarted = SystemClock.elapsedRealtime();
                    File directory = new File(getContext().getFilesDir(), "localmed/content");
                    ensureDirectory(directory);
                    File target = new File(directory, databaseName);
                    checksumMarker = new File(directory, databaseName + ".sha256");
                    validationMarker = validationMarker(target);
                    boolean copied = installAssetIfNeeded(assetPath, target, checksumMarker, expectedSha256);
                    String identity = validationIdentity(target, expectedSha256, sqliteVersion);
                    boolean verified = identity.equals(readMarker(validationMarker));
                    if (!copied && !verified && !expectedSha256.equals(sha256(target))) {
                        throw new PackValidationException("Installed database checksum mismatch.");
                    }
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    phase = "sqliteOpen";
                    phaseStarted = SystemClock.elapsedRealtime();
                    database = NativePackDatabase.openReadOnly(target);
                    databases.put(databaseName, database);
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    phase = "integrity";
                    phaseStarted = SystemClock.elapsedRealtime();
                    if (!verified) {
                        String integrity = scalarString("PRAGMA quick_check");
                        if (!"ok".equalsIgnoreCase(integrity)) {
                            throw new PackValidationException("Packaged database integrity check failed.");
                        }
                    }
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    timings.put("integrityCached", verified);
                    phase = "metadata";
                    phaseStarted = SystemClock.elapsedRealtime();
                    if (!probeFts5()) {
                        throw new PackValidationException("The installed pack FTS5 index cannot be queried.");
                    }
                    JSObject result = new JSObject();
                    result.put("schemaVersion", scalarLong(
                        "SELECT CAST(value AS INTEGER) FROM app_metadata WHERE key = 'schema_version'"
                    ));
                    result.put("sqliteVersion", sqliteVersion);
                    result.put("fts5Available", true);
                    result.put("contentPackIds", contentPackIds());
                    result.put("documentCount", scalarLong("SELECT count(*) FROM documents"));
                    result.put("databasePath", target.getAbsolutePath());
                    result.put("copied", copied);
                    result.put("sizeBytes", target.length());
                    if (!identity.equals(validationIdentity(target, expectedSha256, sqliteVersion))) {
                        throw new PackValidationException("Installed database changed while opening.");
                    }
                    if (!verified) writeMarker(validationMarker, identity);
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    timings.put("totalMs", SystemClock.elapsedRealtime() - started);
                    result.put("openTimings", timings);
                    Log.i("LocalMedDatabase", "openPack success " + timings);
                    call.resolve(result);
                } catch (Exception | LinkageError error) {
                    closeDatabase();
                    if (validationMarker != null) deleteBestEffort(validationMarker);
                    boolean invalidPack = error instanceof PackValidationException
                        || error instanceof SQLiteDatabaseCorruptException;
                    if (invalidPack && checksumMarker != null) {
                        // Retain rejected bytes until a verified replacement is committed.
                        try {
                            deleteIfExists(checksumMarker);
                        } catch (IOException cleanupError) {
                            error.addSuppressed(cleanupError);
                            Log.w("LocalMedDatabase", "Unable to invalidate the installation marker.");
                        }
                    }
                    timings.put(phase + "Ms", SystemClock.elapsedRealtime() - phaseStarted);
                    timings.put("failedPhase", phase);
                    timings.put("totalMs", SystemClock.elapsedRealtime() - started);
                    Log.w("LocalMedDatabase", "openPack failed " + timings);
                    call.reject("Unable to open the packaged LocalMed database: " + safeMessage(error),
                        invalidPack ? "NATIVE_PACK_VALIDATION_FAILED"
                            : "capabilities".equals(phase) ? "NATIVE_SQLITE_UNSUPPORTED" : "NATIVE_PACK_OPEN_FAILED");
                }
            }
        });
    }

    private static final class PackValidationException extends IOException {
        PackValidationException(String message) { super(message); }
    }

    @Override
    protected void handleOnDestroy() {
        openExecutor.execute(() -> {
            synchronized (databaseLock) { closeDatabase(); }
            closeModuleSearchRouter();
        });
        openExecutor.shutdown();
    }

    private static String probeRuntimeFts5() {
        NativePackDatabase.ensureLoaded();
        try (SQLiteDatabase probe = SQLiteDatabase.create(null)) {
            probe.execSQL("CREATE VIRTUAL TABLE runtime_probe USING fts5(value)");
            try (Cursor cursor = probe.rawQuery(
                "SELECT count(*) FROM runtime_probe WHERE runtime_probe MATCH 'localmed'", null
            )) {
                if (!cursor.moveToFirst()) throw new SQLiteException("FTS5 probe returned no row.");
            }
            try (Cursor cursor = probe.rawQuery("SELECT sqlite_version()", null)) {
                if (!cursor.moveToFirst()) throw new SQLiteException("SQLite version is unavailable.");
                return cursor.getString(0);
            }
        }
    }

    private static File validationMarker(File target) {
        return new File(target.getParentFile(), target.getName() + ".validated");
    }

    private static String validationIdentity(File target, String checksum, String sqliteVersion)
        throws android.system.ErrnoException {
        StructStat stat = Os.stat(target.getAbsolutePath());
        return PackValidationIdentity.create(checksum, sqliteVersion, stat.st_dev, stat.st_ino,
            stat.st_ctime, target.lastModified(), target.length());
    }

    @PluginMethod
    public void hasModuleFile(PluginCall call) {
        String databaseName = call.getString("databaseName");
        String expectedSha256 = normalizeChecksum(call.getString("expectedSha256"));
        if (databaseName == null || !SAFE_FILE_NAME.matcher(databaseName).matches()) {
            call.reject("Invalid module database file name.");
            return;
        }
        File directory = new File(getContext().getFilesDir(), "localmed/modules");
        File target = new File(directory, databaseName);
        File marker = new File(directory, databaseName + ".sha256");
        JSObject result = new JSObject();
        try {
            result.put("installed", expectedSha256 != null && target.isFile() && expectedSha256.equals(readMarker(marker)));
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Unable to inspect module database: " + safeMessage(error));
        }
    }

    @PluginMethod
    public void deleteModuleFile(PluginCall call) {
        String databaseName = call.getString("databaseName");
        if (databaseName == null || !SAFE_FILE_NAME.matcher(databaseName).matches()) {
            call.reject("Invalid module database file name.");
            return;
        }
        synchronized (lockFor(databaseName)) {
            closeDatabase(databaseName);
            File directory = new File(getContext().getFilesDir(), "localmed/modules");
            File target = new File(directory, databaseName);
            deleteBestEffort(target);
            deleteBestEffort(new File(directory, databaseName + ".sha256"));
            deleteBestEffort(validationMarker(target));
            call.resolve();
        }
    }

    @PluginMethod
    public void openModuleFile(PluginCall call) {
        String databaseName = call.getString("databaseName");
        String expectedSha256 = normalizeChecksum(call.getString("expectedSha256"));
        if (databaseName == null || !SAFE_FILE_NAME.matcher(databaseName).matches()) {
            call.reject("Invalid module database file name.");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("[a-f0-9]{64}")) {
            call.reject("A SHA-256 checksum is required for the module database.");
            return;
        }
        openExecutor.execute(() -> {
            synchronized (lockFor(databaseName)) {
                try {
                    closeDatabase(databaseName);
                    String sqliteVersion = probeRuntimeFts5();
                    File directory = new File(getContext().getFilesDir(), "localmed/modules");
                    File target = new File(directory, databaseName);
                    if (!target.isFile()) {
                        throw new PackValidationException("Installed module database file is missing.");
                    }
                    File validationMarker = validationMarker(target);
                    String identity = validationIdentity(target, expectedSha256, sqliteVersion);
                    boolean verified = identity.equals(readMarker(validationMarker));
                    if (!verified && !expectedSha256.equals(sha256(target))) {
                        throw new PackValidationException("Installed module database checksum mismatch.");
                    }
                    SQLiteDatabase opened = NativePackDatabase.openReadOnly(target);
                    databases.put(databaseName, opened);
                    if (!verified) {
                        String integrity = scalarString(opened, "PRAGMA quick_check");
                        if (!"ok".equalsIgnoreCase(integrity)) {
                            throw new PackValidationException("Module database integrity check failed.");
                        }
                        writeMarker(validationMarker, identity);
                    }
                    JSObject result = new JSObject();
                    result.put("schemaVersion", scalarLong(opened,
                        "SELECT CAST(value AS INTEGER) FROM app_metadata WHERE key = 'schema_version'"
                    ));
                    result.put("sqliteVersion", sqliteVersion);
                    result.put("fts5Available", true);
                    result.put("contentPackIds", contentPackIds(opened));
                    result.put("documentCount", scalarLong(opened, "SELECT count(*) FROM documents"));
                    result.put("databasePath", target.getAbsolutePath());
                    result.put("copied", false);
                    result.put("sizeBytes", target.length());
                    call.resolve(result);
                } catch (Exception | LinkageError error) {
                    closeDatabase(databaseName);
                    call.reject("Unable to open module database: " + safeMessage(error));
                }
            }
        });
    }

    @PluginMethod
    public void query(PluginCall call) {
        String sql = call.getString("sql");
        if (!isReadOnlyQuery(sql)) {
            call.reject("Only a single read-only SELECT or WITH query is allowed.");
            return;
        }
        String argsJson = call.getString("argsJson");
        if (argsJson == null) argsJson = "[]";
        final String dbName;
        try {
            dbName = resolveDatabaseName(call);
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        synchronized (lockFor(dbName)) {
            try {
                SQLiteDatabase opened = requireDatabase(dbName);
                JSONArray arguments = new JSONArray(argsJson);
                String[] selectionArgs = new String[arguments.length()];
                for (int index = 0; index < arguments.length(); index++) {
                    Object value = arguments.get(index);
                    selectionArgs[index] = value == JSONObject.NULL ? null : String.valueOf(value);
                }
                JSArray rows = new JSArray();
                try (Cursor cursor = opened.rawQuery(sql, selectionArgs)) {
                    String[] columnNames = cursor.getColumnNames();
                    while (cursor.moveToNext()) {
                        JSObject row = new JSObject();
                        for (int column = 0; column < columnNames.length; column++) {
                            putCursorValue(row, columnNames[column], cursor, column);
                        }
                        rows.put(row);
                    }
                }
                JSObject result = new JSObject();
                result.put("rows", rows);
                call.resolve(result);
            } catch (JSONException error) {
                call.reject("Invalid native query arguments: " + safeMessage(error));
            } catch (Exception error) {
                call.reject("Native SQLite query failed: " + safeMessage(error));
            }
        }
    }

    @PluginMethod
    public void searchVectors(PluginCall call) {
        String profileId = call.getString("profileId");
        String vectorBase64 = call.getString("vectorBase64");
        Double queryNorm = call.getDouble("vectorNorm");
        Integer requestedLimit = call.getInt("limit");
        JSArray documentIds = call.getArray("documentIds");
        JSArray sectionTypes = call.getArray("sectionTypes");
        if (profileId == null || profileId.isEmpty()) {
            call.reject("An embedding profile id is required.");
            return;
        }
        if (vectorBase64 == null || vectorBase64.isEmpty()) {
            call.reject("A base64-encoded query vector is required.");
            return;
        }
        if (queryNorm == null || !Double.isFinite(queryNorm) || queryNorm <= 0) {
            call.reject("A positive finite query-vector norm is required.");
            return;
        }
        final byte[] queryVector;
        try {
            queryVector = Base64.decode(vectorBase64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("The query vector is not valid base64.");
            return;
        }
        if (queryVector.length < 8 || queryVector.length > 8192) {
            call.reject("The query-vector dimension is outside the supported range.");
            return;
        }
        int limit = Math.max(1, Math.min(requestedLimit == null ? 50 : requestedLimit, 500));
        final String dbName;
        try {
            dbName = resolveDatabaseName(call);
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        synchronized (lockFor(dbName)) {
            try {
                SQLiteDatabase opened = requireDatabase(dbName);
                List<String> clauses = new ArrayList<>();
                List<String> args = new ArrayList<>();
                clauses.add("ce.profile_id = ?");
                args.add(profileId);
                appendInFilter(clauses, args, "d.id", documentIds);
                appendInFilter(clauses, args, "s.section_type", sectionTypes);
                String sql =
                    "SELECT ce.chunk_id, ce.vector, ce.vector_norm " +
                    "FROM chunk_embeddings ce " +
                    "JOIN chunks c ON c.id = ce.chunk_id " +
                    "JOIN sections s ON s.id = c.section_id " +
                    "JOIN document_versions dv ON dv.id = c.document_version_id " +
                    "JOIN documents d ON d.id = dv.document_id " +
                    "WHERE " + String.join(" AND ", clauses);
                List<VectorHit> hits = new ArrayList<>();
                try (Cursor cursor = opened.rawQuery(sql, args.toArray(new String[0]))) {
                    while (cursor.moveToNext()) {
                        byte[] stored = cursor.getBlob(1);
                        if (stored == null || stored.length != queryVector.length) continue;
                        double storedNorm = cursor.getDouble(2);
                        if (!Double.isFinite(storedNorm) || storedNorm <= 0) continue;
                        long dot = 0;
                        for (int index = 0; index < stored.length; index++) {
                            dot += (long) queryVector[index] * stored[index];
                        }
                        double score = dot / (queryNorm * storedNorm);
                        if (!Double.isFinite(score)) continue;
                        hits.add(new VectorHit(cursor.getString(0), Math.max(-1.0, Math.min(1.0, score))));
                    }
                }
                Collections.sort(hits, (left, right) -> {
                    int scoreOrder = Double.compare(right.score, left.score);
                    return scoreOrder != 0 ? scoreOrder : left.chunkId.compareTo(right.chunkId);
                });
                JSArray output = new JSArray();
                for (int index = 0; index < Math.min(limit, hits.size()); index++) {
                    VectorHit hit = hits.get(index);
                    JSObject row = new JSObject();
                    row.put("chunkId", hit.chunkId);
                    row.put("score", hit.score);
                    output.put(row);
                }
                JSObject result = new JSObject();
                result.put("hits", output);
                call.resolve(result);
            } catch (JSONException error) {
                call.reject("Invalid native vector-search filters: " + safeMessage(error));
            } catch (Exception error) {
                call.reject("Native vector search failed: " + safeMessage(error));
            }
        }
    }

    @PluginMethod
    public void close(PluginCall call) {
        final String dbName;
        try {
            dbName = resolveDatabaseName(call);
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        synchronized (lockFor(dbName)) {
            closeDatabase(dbName);
            call.resolve();
        }
    }

    private boolean installAssetIfNeeded(String assetPath, File target, File checksumMarker,
        String expectedSha256) throws IOException, NoSuchAlgorithmException {
        File backup = new File(target.getParentFile(), target.getName() + ".backup");
        if (backup.exists()) deleteIfExists(validationMarker(target));
        recoverInterruptedInstall(target, backup, checksumMarker, expectedSha256);
        String installedChecksum = readMarker(checksumMarker);
        if (target.isFile() && expectedSha256.equals(installedChecksum)) return false;
        try (InputStream transfer = getContext().getAssets().open(assetPath);
             InputStream source = VerifiedPackFiles.openTransfer(transfer,
                 assetPath.endsWith(".gzip") ? "gzip" : "none")) {
            VerifiedPackFiles.install(source, target, checksumMarker, validationMarker(target), expectedSha256);
        }
        return true;
    }

    private static void recoverInterruptedInstall(File target, File backup, File checksumMarker,
        String expectedSha256) throws IOException {
        if (!target.exists() && backup.isFile()) {
            if (!backup.renameTo(target)) {
                throw new IOException("Unable to restore an interrupted packaged database update.");
            }
            return;
        }
        if (!target.exists() || !backup.exists()) return;
        String installedChecksum = readMarker(checksumMarker);
        if (expectedSha256.equals(installedChecksum)) {
            deleteIfExists(backup);
            return;
        }
        deleteIfExists(target);
        if (!backup.renameTo(target)) {
            throw new IOException("Unable to restore the previous packaged database after interruption.");
        }
    }

    private static void appendInFilter(List<String> clauses, List<String> arguments, String column,
        JSArray values) throws JSONException {
        if (values == null || values.length() == 0) return;
        StringBuilder placeholders = new StringBuilder();
        for (int index = 0; index < values.length(); index++) {
            String value = values.getString(index);
            if (value == null || value.isEmpty()) continue;
            if (placeholders.length() > 0) placeholders.append(", ");
            placeholders.append("?");
            arguments.add(value);
        }
        if (placeholders.length() > 0) clauses.add(column + " IN (" + placeholders + ")");
    }

    private static final class VectorHit {
        final String chunkId;
        final double score;
        VectorHit(String chunkId, double score) {
            this.chunkId = chunkId;
            this.score = score;
        }
    }

    private boolean probeFts5() {
        try (Cursor cursor = requireDatabase().rawQuery(
            "SELECT count(*) FROM chunks_fts WHERE chunks_fts MATCH ?", new String[] { "localmed" })) {
            return cursor.moveToFirst();
        } catch (SQLiteException error) {
            return false;
        }
    }

    private JSArray contentPackIds() {
        return contentPackIds(requireDatabase());
    }

    private JSArray contentPackIds(SQLiteDatabase target) {
        JSArray result = new JSArray();
        try (Cursor cursor = target.rawQuery("SELECT id FROM content_packs ORDER BY id", null)) {
            while (cursor.moveToNext()) result.put(cursor.getString(0));
        }
        return result;
    }

    private String scalarString(String sql) {
        return scalarString(requireDatabase(), sql);
    }

    private String scalarString(SQLiteDatabase target, String sql) {
        try (Cursor cursor = target.rawQuery(sql, null)) {
            if (!cursor.moveToFirst() || cursor.isNull(0)) {
                throw new SQLiteException("Expected a scalar result for: " + sql);
            }
            return cursor.getString(0);
        }
    }

    private long scalarLong(String sql) {
        return scalarLong(requireDatabase(), sql);
    }

    private long scalarLong(SQLiteDatabase target, String sql) {
        try (Cursor cursor = target.rawQuery(sql, null)) {
            if (!cursor.moveToFirst() || cursor.isNull(0)) {
                throw new SQLiteException("Expected a scalar result for: " + sql);
            }
            return cursor.getLong(0);
        }
    }

    private SQLiteDatabase requireDatabase() {
        return requireDatabase(DEFAULT_DATABASE_NAME);
    }

    private SQLiteDatabase requireDatabase(String name) {
        SQLiteDatabase opened = databases.get(name);
        if (opened == null && DEFAULT_DATABASE_NAME.equals(name)) {
            opened = database;
        }
        if (opened == null || !opened.isOpen()) {
            throw new IllegalStateException("The packaged LocalMed database is not open.");
        }
        return opened;
    }

    private void closeDatabase() {
        closeDatabase(DEFAULT_DATABASE_NAME);
    }

    private void closeDatabase(String name) {
        SQLiteDatabase opened = databases.remove(name);
        if (opened != null && opened.isOpen()) opened.close();
        if (DEFAULT_DATABASE_NAME.equals(name)) {
            if (database != null && database != opened && database.isOpen()) database.close();
            database = null;
        }
    }

    private static void putCursorValue(JSObject row, String name, Cursor cursor, int column)
        throws JSONException {
        switch (cursor.getType(column)) {
            case Cursor.FIELD_TYPE_NULL:
                row.put(name, JSONObject.NULL);
                break;
            case Cursor.FIELD_TYPE_INTEGER:
                row.put(name, cursor.getLong(column));
                break;
            case Cursor.FIELD_TYPE_FLOAT:
                row.put(name, cursor.getDouble(column));
                break;
            case Cursor.FIELD_TYPE_STRING:
                row.put(name, cursor.getString(column));
                break;
            case Cursor.FIELD_TYPE_BLOB:
                throw new SQLiteException("BLOB columns are not exposed by the LocalMed bridge.");
            default:
                throw new SQLiteException("Unsupported SQLite column type.");
        }
    }

    private static boolean isSafeAssetPath(String assetPath) {
        return BUNDLED_CORE.equals(assetPath) || (assetPath != null && assetPath.startsWith("public/content/")
            && !assetPath.contains("..") && !assetPath.contains("\\") && assetPath.length() <= 240);
    }

    private static boolean isReadOnlyQuery(String sql) {
        if (sql == null) return false;
        String trimmed = sql.trim();
        if (!READ_QUERY.matcher(trimmed).find()) return false;
        return !trimmed.contains(";") && !trimmed.contains("--") && !trimmed.contains("/*");
    }

    private static String normalizeChecksum(String value) {
        if (value == null) return null;
        String normalized = value.trim().toLowerCase(Locale.ROOT);
        return normalized.startsWith("sha256:") ? normalized.substring(7) : normalized;
    }

    private static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (BufferedInputStream input = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[BUFFER_SIZE];
            int read;
            while ((read = input.read(buffer)) >= 0) {
                if (read > 0) digest.update(buffer, 0, read);
            }
        }
        StringBuilder result = new StringBuilder(64);
        for (byte value : digest.digest()) result.append(String.format(Locale.ROOT, "%02x", value));
        return result.toString();
    }

    private static void ensureDirectory(File directory) throws IOException {
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IOException("Unable to create native content directory.");
        }
    }

    private static void deleteIfExists(File file) throws IOException {
        if (file.exists() && !file.delete()) {
            throw new IOException("Unable to remove stale native database file: " + file.getName());
        }
    }

    private static void deleteBestEffort(File file) {
        if (file.exists()) file.delete();
    }

    private static String readMarker(File marker) throws IOException {
        if (!marker.isFile()) return null;
        try (BufferedInputStream input = new BufferedInputStream(new FileInputStream(marker))) {
            byte[] bytes = new byte[(int) Math.min(marker.length(), 1024L)];
            int read = input.read(bytes);
            return read <= 0 ? null : new String(bytes, 0, read, StandardCharsets.US_ASCII).trim();
        }
    }

    private static void writeMarker(File marker, String checksum) throws IOException {
        File temporary = new File(marker.getParentFile(), marker.getName() + ".tmp");
        try (FileOutputStream output = new FileOutputStream(temporary, false)) {
            output.write((checksum + "\n").getBytes(StandardCharsets.US_ASCII));
            output.getFD().sync();
        }
        if (!temporary.renameTo(marker)) {
            deleteBestEffort(temporary);
            throw new IOException("Unable to commit database verification marker.");
        }
    }

    private static String safeMessage(Throwable error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? error.getClass().getSimpleName() : message;
    }
}
