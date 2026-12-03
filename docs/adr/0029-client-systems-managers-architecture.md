# ADR 0029: Client systems and managers

Status: accepted (2026-12-03).

## Context

The Xiaomi 14 WebView trace of 0.6.144 measured 25.6 seconds of main-thread blocking.
Module queue publications repeatedly rebuilt whole-catalog projections, even on unrelated
screens. A core reload and repeated reads of immutable module facts compounded this.
This is a scheduling and ownership issue, not a TypeScript-versus-native throughput issue.

## Decision

- UI → Systems → Managers → helpers, adapters and state. Systems provide application
  entry points; managers own lifecycle, subscriptions and cached projections; helpers are
  pure. The existing medical-core ports and verified content installers remain authorities.
- `DownloadUploadManager` shares installed/catalog snapshots separately from changing task
  snapshots. A single trailing progress publisher per owner caps view invalidations at 4 Hz;
  kept-alive hidden routes unsubscribe, and a backgrounded app does not schedule view work.
  Stable group and row identities prevent DOM remounts on byte ticks. Durable state and
  exact task completion remain independent of the view's update cadence.
- A batch admits modules and journals pending intents before publishing the queue. The browser
  runtime continues to use resumable transport and Android's system DownloadManager for HTTPS.
  Foreground recovery reads the durable intent journal without turning backgrounding into
  cancellation; an explicit pause and cancellation still take precedence.
- Requested documents promote their exact module using the existing queue priority mechanism.
  Installation, checksum validation and module activation are unchanged.
- A module facts cache uses immutable file identity plus app build, deduplicates concurrent
  reads and retains a bounded in-memory working set over IndexedDB. Core reconnects are
  skipped when the currently published installed-set version already matches; recovered batches
  reconnect at settlement or after a bounded 120-second quiet window.
- The registry references existing CSS tokens; the CSS remains the owner of theme values.
  JS motion uses canonical timing and curve values, not independent component constants.

## Consequences

No backend, network dependency, alternative database owner, or new native plugin is required.
Future ReaderManager, SearchManager, ExaminationViewerManager, OCRManager and
PatientsStorageManager should own their own typed state and subscriptions; systems coordinate
cross-domain actions without introducing cyclic UI imports. Migrate existing functionality
incrementally rather than duplicate a working adapter. Measure long animation frames and
input latency on the same phone after release; unit tests do not qualify real-device performance.
