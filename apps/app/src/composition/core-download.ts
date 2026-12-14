// Android downloads a separately published encoding of the same corpus. `checksum` is the exact
// SQLite file that gets installed; `url` is its gzip transfer (76 MB instead of 441 MB), whose own
// checksum and size are recorded in core-report.json. The native installer inflates the stream and
// verifies the decoded checksum, so a damaged or truncated archive never becomes an installed core.
// The raw `MiniMed-*-core.db` asset of the same release stays published for older app builds.
export const ANDROID_CORE_DOWNLOAD = {
  url: 'https://github.com/T-Damer/MiniMed/releases/download/core-0.6.183/core.db.gz',
  compression: 'gzip',
  transferSha256: 'sha256:79bd866f20960684eed3fecf4d3a763eeace8363e17268a2c180db2410bbb40e',
  transferSizeBytes: 76_505_839,
  checksum: 'sha256:aa8aa5c06e3044381ce2077d737f6373febf386c8edc476d847d6bda3194da47',
} as const;

/**
 * What the user downloads for the core, for copy such as «Скачать · 76 МБ». Browser and Android
 * both fetch the gzip archive of the same corpus; their sizes differ by kilobytes.
 */
export const CORE_DOWNLOAD_SIZE_LABEL = `${Math.round(ANDROID_CORE_DOWNLOAD.transferSizeBytes / 1_000_000)} МБ`;
