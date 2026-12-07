import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const files = {
  androidPlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LocalMedDatabasePlugin.java',
  androidEngine: 'apps/app/android/app/src/main/java/dev/localmed/search/NativePackDatabase.java',
  androidActivity: 'apps/app/android/app/src/main/java/dev/localmed/search/MainActivity.java',
  androidStyles: 'apps/app/android/app/src/main/res/values/styles.xml',
  androidManifest: 'apps/app/android/app/src/main/AndroidManifest.xml',
  androidGradle: 'apps/app/android/app/build.gradle',
  androidBackupRules: 'apps/app/android/app/src/main/res/xml/backup_rules.xml',
  androidExtractionRules: 'apps/app/android/app/src/main/res/xml/data_extraction_rules.xml',
  iosPlugin: 'apps/app/ios/App/App/LocalMedDatabasePlugin.swift',
  iosBridge: 'apps/app/ios/App/App/LocalMedBridgeViewController.swift',
  iosProject: 'apps/app/ios/App/App.xcodeproj/project.pbxproj',
  storyboard: 'apps/app/ios/App/App/Base.lproj/Main.storyboard',
  typescriptPlugin: 'packages/storage-capacitor/src/plugin.ts',
  database: 'apps/app/public/content/core.db',
  report: 'apps/app/public/content/core-report.json',
  androidLlamaPlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LlamaInferencePlugin.kt',
  androidUpdatePlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LocalMedUpdatePlugin.kt',
  typescriptUpdatePlugin: 'apps/app/src/state/native-update.ts',
  androidSharePlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LocalMedSharePlugin.kt',
  androidPatientVaultPlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LocalMedPatientVaultPlugin.kt',
  androidLlamaCmake: 'apps/app/android/app/src/main/cpp/CMakeLists.txt',
  typescriptLlamaPlugin: 'apps/app/src/features/models/llama-plugin.ts',
  typescriptSharePlugin: 'apps/app/src/state/native-share.ts',
  typescriptPatientVaultPlugin: 'apps/app/src/state/patient-vault-native.ts',
  iosPatientVaultPlugin: 'apps/app/ios/App/App/LocalMedPatientVaultPlugin.swift',
  androidTranscriberPlugin:
    'apps/app/android/app/src/main/java/dev/localmed/search/LocalMedTranscriberPlugin.kt',
  typescriptTranscriberPlugin: 'apps/app/src/state/native-transcriber.ts',
  transcriptionModelManifest: 'apps/app/src/features/asr/native-transcription-models.ts',
  speechDenoiserManifest: 'apps/app/src/features/asr/speech-denoiser-model.ts',
};

const entries = await Promise.all(
  Object.entries(files).map(async ([name, path]) => [
    name,
    await readFile(resolve(root, path), name === 'database' ? undefined : 'utf8'),
  ]),
);
const content = Object.fromEntries(entries);

function requireText(name, needle) {
  const value = content[name];
  if (typeof value !== 'string' || !value.includes(needle)) {
    throw new Error(`${files[name]} is missing: ${needle}`);
  }
}

for (const method of ['openPack', 'query', 'searchVectors', 'close']) {
  requireText('typescriptPlugin', `${method}(`);
  requireText('androidPlugin', `void ${method}(`);
  requireText('iosPlugin', `name: "${method}"`);
}
requireText(
  'typescriptPlugin',
  'registerPlugin<LocalMedDatabasePlugin & NativeCoreDownloadPlugin>',
);
for (const method of [
  'hasCorePack',
  'prepareNativeDownload',
  'inspectNativeDownload',
  'installDownloadedCore',
]) {
  requireText('typescriptPlugin', `${method}(`);
  requireText('androidPlugin', `void ${method}(`);
}
// The Android core is a gzip transfer: the JS contract and the native installer must agree on it.
requireText('typescriptPlugin', "readonly compression?: 'gzip'");
requireText('androidPlugin', 'VerifiedPackFiles.openTransfer(');
requireText('androidPlugin', '@CapacitorPlugin(name = "LocalMedDatabase")');
requireText('androidActivity', 'registerPlugin(LocalMedDatabasePlugin.class)');
requireText('iosPlugin', 'public let jsName = "LocalMedDatabase"');
requireText('iosBridge', 'registerPluginInstance(LocalMedDatabasePlugin())');
requireText('iosProject', 'LocalMedDatabasePlugin.swift in Sources');
requireText('iosProject', 'LocalMedBridgeViewController.swift in Sources');
requireText('iosProject', 'libsqlite3.tbd in Frameworks');
requireText('storyboard', 'customClass="LocalMedBridgeViewController"');

for (const method of ['ensureModel', 'initializeModel', 'complete', 'unload']) {
  requireText('typescriptLlamaPlugin', `${method}(`);
  requireText('androidLlamaPlugin', `fun ${method}(`);
}
requireText('typescriptLlamaPlugin', "registerPlugin<LlamaInferencePlugin>('LlamaInference')");
requireText('androidLlamaPlugin', '@CapacitorPlugin(name = "LlamaInference")');
requireText('androidActivity', 'registerPlugin(LlamaInferencePlugin.class)');
requireText('androidLlamaPlugin', 'expectedSha256');
requireText('androidLlamaCmake', `add_subdirectory(\${LLAMA_SRC} build-llama)`);

for (const method of [
  'startApkDownload',
  'getApkDownloadStatus',
  'getLatestApkDownloadStatus',
  'cancelApkDownload',
  'installDownloadedApk',
]) {
  requireText('androidUpdatePlugin', `fun ${method}(`);
  requireText('typescriptUpdatePlugin', `${method}(`);
}
requireText('androidActivity', 'registerPlugin(LocalMedUpdatePlugin.class)');
requireText('androidSharePlugin', 'fun shareText(');
requireText('androidSharePlugin', '@CapacitorPlugin(name = "LocalMedShare")');
requireText('androidActivity', 'registerPlugin(LocalMedSharePlugin.class)');
requireText('typescriptSharePlugin', "registerPlugin<LocalMedSharePlugin>('LocalMedShare')");
requireText('androidActivity', 'installSplashScreen');
requireText('androidActivity', 'setDecorFitsSystemWindows');
requireText('androidUpdatePlugin', '@CapacitorPlugin(name = "LocalMedUpdate")');
requireText('typescriptUpdatePlugin', "registerPlugin<LocalMedUpdatePlugin>('LocalMedUpdate')");
requireText('androidUpdatePlugin', 'releaseVersion');
requireText('typescriptUpdatePlugin', 'releaseVersion');

for (const method of ['isAvailable', 'wrapKey', 'unwrapKey', 'deleteKey']) {
  requireText('typescriptPatientVaultPlugin', `${method}(`);
  requireText('androidPatientVaultPlugin', `fun ${method}(`);
  requireText('iosPatientVaultPlugin', `name: "${method}"`);
}
requireText(
  'typescriptPatientVaultPlugin',
  "registerPlugin<LocalMedPatientVaultPlugin>('LocalMedPatientVault')",
);
requireText('androidPatientVaultPlugin', '@CapacitorPlugin(name = "LocalMedPatientVault")');
requireText('androidActivity', 'registerPlugin(LocalMedPatientVaultPlugin.class)');
requireText('androidPatientVaultPlugin', 'AndroidKeyStore');
requireText('androidPatientVaultPlugin', 'setEncryptionPaddings');
requireText('iosPatientVaultPlugin', 'kSecAttrAccessibleWhenUnlockedThisDeviceOnly');
requireText('iosPatientVaultPlugin', 'SecItemCopyMatching');
requireText('iosBridge', 'registerPluginInstance(LocalMedPatientVaultPlugin())');
requireText('iosProject', 'LocalMedPatientVaultPlugin.swift in Sources');

for (const method of [
  'inspectModel',
  'installModelFile',
  'removeOptionalModel',
  'startRecording',
  'stopRecording',
  'transcribe',
  'denoisePcm',
  'deleteRecording',
  'openAppSettings',
  'microphoneStatusAfterRefusal',
]) {
  requireText('androidTranscriberPlugin', `fun ${method}(`);
  requireText('typescriptTranscriberPlugin', `${method}(`);
}
requireText('androidTranscriberPlugin', '@CapacitorPlugin(');
requireText('androidTranscriberPlugin', 'name = "LocalMedTranscriber"');
requireText('androidActivity', 'registerPlugin(LocalMedTranscriberPlugin.class)');
requireText('androidManifest', 'android.permission.RECORD_AUDIO');
requireText('androidManifest', 'android.permission.MODIFY_AUDIO_SETTINGS');
requireText(
  'typescriptTranscriberPlugin',
  "registerPlugin<LocalMedTranscriberPlugin>('LocalMedTranscriber')",
);
requireText('typescriptTranscriberPlugin', 'downloadFileWithRetry');
for (const checksum of [
  '369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf',
  '38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4',
  '602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c',
  '39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7',
  'd582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d',
  '357a834f702b80161e5b981182c038e18553c1f2ca752ed6cec2052365d4129b',
]) {
  requireText('androidTranscriberPlugin', checksum);
  requireText('transcriptionModelManifest', checksum);
}
requireText(
  'androidTranscriberPlugin',
  '6079c2011a2cb6e09c14d2f5a3dc54964acadb463f3c563458d31cc892bce444',
);
requireText(
  'speechDenoiserManifest',
  '6079c2011a2cb6e09c14d2f5a3dc54964acadb463f3c563458d31cc892bce444',
);
requireText('androidTranscriberPlugin', 'MediaRecorder.OutputFormat.OGG');
requireText('androidTranscriberPlugin', 'MediaRecorder.AudioEncoder.OPUS');
requireText('androidTranscriberPlugin', 'MediaRecorder.OutputFormat.MPEG_4');
requireText('androidTranscriberPlugin', 'MediaRecorder.AudioEncoder.AAC');
requireText('androidTranscriberPlugin', 'minimed-downloads');
requireText('androidTranscriberPlugin', 'localmed/transcription-models');

for (const native of ['androidPlugin', 'iosPlugin']) {
  requireText(native, 'PRAGMA quick_check');
  requireText(native, 'chunks_fts');
  requireText(native, 'chunk_embeddings');
  requireText(native, 'vector_norm');
  requireText(native, 'expectedSha256');
}
requireText('androidPlugin', '".backup"');
requireText('iosPlugin', 'appendingPathExtension("backup")');
requireText('androidEngine', 'SQLiteDatabase.OPEN_READONLY');
requireText('androidEngine', 'System.loadLibrary("sqlcipher")');
requireText('androidEngine', 'throw error;');
requireText('androidPlugin', 'NativePackDatabase.openReadOnly(target)');
requireText('androidPlugin', 'import net.zetetic.database.sqlcipher.SQLiteDatabase;');
requireText('androidGradle', 'net.zetetic:sqlcipher-android:4.17.0');
requireText('iosPlugin', 'SQLITE_OPEN_READONLY');
requireText('iosPlugin', 'isExcludedFromBackup = true');
requireText('androidManifest', 'android:fullBackupContent="@xml/backup_rules"');
requireText('androidManifest', 'android:dataExtractionRules="@xml/data_extraction_rules"');

const ignoreAssetsPattern = content.androidGradle
  .split('\n')
  .find((line) => line.includes('ignoreAssetsPattern ='));
if (!ignoreAssetsPattern) {
  throw new Error(`${files.androidGradle} is missing ignoreAssetsPattern`);
}
if (/(?:^|:)[*][.]db(?::|$)/u.test(ignoreAssetsPattern.replaceAll(/\s/gu, ''))) {
  throw new Error(
    'ignoreAssetsPattern must not ignore all database files; aapt has no keep exception and that omits core.db',
  );
}
if (!ignoreAssetsPattern.includes('core.db')) {
  throw new Error('ignoreAssetsPattern must omit downloadable core.db from the APK');
}
for (const kept of ['regulatory.db', 'reference.db']) {
  if (ignoreAssetsPattern.includes(kept)) {
    throw new Error(`ignoreAssetsPattern must keep ${kept} in the APK`);
  }
}
for (const skipped of ['medications.db', 'mkb.db', 'ambulatory.db']) {
  if (!ignoreAssetsPattern.includes(skipped)) {
    throw new Error(`ignoreAssetsPattern must skip ${skipped}`);
  }
}
for (const rules of ['androidBackupRules', 'androidExtractionRules']) {
  requireText(rules, 'path="localmed/content/"');
  requireText(rules, 'domain="external" path="minimed-downloads/"');
  requireText(rules, 'domain="sharedpref" path="minimed.native.downloads.v1.xml"');
}
if (content.androidStyles.includes('windowFullscreen')) {
  throw new Error(
    `${files.androidStyles} must not use windowFullscreen; splash and boot draw under system bars from the first frame`,
  );
}

const report = JSON.parse(content.report);
const database = content.database;
if (!(database instanceof Buffer)) throw new Error('Database asset was not read as bytes.');
const actual = `sha256:${createHash('sha256').update(database).digest('hex')}`;
if (report.outputChecksum !== actual) {
  throw new Error(`Published database checksum mismatch: ${report.outputChecksum} != ${actual}`);
}

console.log(`Native bridge source check passed; packaged DB ${actual}.`);
