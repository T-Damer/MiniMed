import Capacitor
import Foundation
import HealthKit

/**
 * Capacitor plugin bridging Apple HealthKit sleep, step, and heart-rate samples to JS.
 *
 * Privacy invariants:
 *   - Never logs clinical values, raw samples, or timestamps.
 *   - Emits Unix epoch milliseconds only; never exposes REM/Deep sleep stage breakdowns.
 */
@objc(LocalMedHealthTelemetryPlugin)
public final class LocalMedHealthTelemetryPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LocalMedHealthTelemetryPlugin"
    public let jsName = "LocalMedHealthTelemetry"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readRawTelemetry", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleBackgroundSync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelBackgroundSync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "configureBackgroundUpload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearBackgroundUpload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeCachedTelemetry", returnType: CAPPluginReturnPromise),
    ]

    private lazy var healthStore: HKHealthStore? =
        HKHealthStore.isHealthDataAvailable() ? HKHealthStore() : nil

    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            types.insert(sleep)
        }
        if let steps = HKObjectType.quantityType(forIdentifier: .stepCount) {
            types.insert(steps)
        }
        if let hr = HKObjectType.quantityType(forIdentifier: .heartRate) {
            types.insert(hr)
        }
        if let restingHr = HKObjectType.quantityType(forIdentifier: .restingHeartRate) {
            types.insert(restingHr)
        }
        // Blood pressure MUST be requested via its two component quantity types (never HKCorrelationType).
        if let systolic = HKObjectType.quantityType(forIdentifier: .bloodPressureSystolic) {
            types.insert(systolic)
        }
        if let diastolic = HKObjectType.quantityType(forIdentifier: .bloodPressureDiastolic) {
            types.insert(diastolic)
        }
        types.insert(HKObjectType.workoutType())
        return types
    }

    private let permissionNames = [
        "READ_SLEEP",
        "READ_STEPS",
        "READ_HEART_RATE",
        "READ_RESTING_HEART_RATE",
        "READ_BLOOD_PRESSURE",
        "READ_EXERCISE",
    ]

    @objc public func getStatus(_ call: CAPPluginCall) {
        guard let store = healthStore else {
            call.resolve([
                "status": "unsupported",
                "source": "none",
                "grantedPermissions": [],
            ])
            return
        }
        store.getRequestStatusForAuthorization(toShare: [], read: readTypes) { requestStatus, error in
            if error != nil {
                call.resolve([
                    "status": "unsupported",
                    "source": "none",
                    "grantedPermissions": [],
                ])
                return
            }
            switch requestStatus {
            case .unnecessary:
                call.resolve([
                    "status": "available",
                    "source": "apple_health",
                    "grantedPermissions": self.permissionNames,
                ])
            case .shouldRequest, .unknown:
                call.resolve([
                    "status": "permission_required",
                    "source": "none",
                    "grantedPermissions": [],
                ])
            @unknown default:
                call.resolve([
                    "status": "permission_required",
                    "source": "none",
                    "grantedPermissions": [],
                ])
            }
        }
    }

    @objc public override func requestPermissions(_ call: CAPPluginCall) {
        guard let store = healthStore else {
            call.resolve([
                "status": "unsupported",
                "source": "none",
                "grantedPermissions": [],
            ])
            return
        }
        let types = readTypes
        store.requestAuthorization(toShare: nil, read: types) { success, error in
            if !success || error != nil {
                call.resolve([
                    "status": "permission_required",
                    "source": "none",
                    "grantedPermissions": [],
                ])
                return
            }
            store.getRequestStatusForAuthorization(toShare: [], read: types) { requestStatus, _ in
                if requestStatus == .unnecessary {
                    call.resolve([
                        "status": "available",
                        "source": "apple_health",
                        "grantedPermissions": self.permissionNames,
                    ])
                } else {
                    call.resolve([
                        "status": "permission_required",
                        "source": "none",
                        "grantedPermissions": [],
                    ])
                }
            }
        }
    }

    @objc public func readRawTelemetry(_ call: CAPPluginCall) {
        guard let store = healthStore else {
            call.resolve([
                "status": "unsupported",
                "source": "apple_health",
                "sleepSessions": [],
                "stepIntervals": [],
                "heartRateSamples": [],
            ])
            return
        }
        guard
            let fromMs = call.getDouble("fromMs"),
            let toMs = call.getDouble("toMs"),
            toMs >= fromMs
        else {
            call.reject("Invalid time window.")
            return
        }

        let startDate = Date(timeIntervalSince1970: fromMs / 1000.0)
        let endDate = Date(timeIntervalSince1970: toMs / 1000.0)
        let sleepStartDate = Date(timeIntervalSince1970: (fromMs - 12.0 * 3600.0 * 1000.0) / 1000.0)

        let group = DispatchGroup()
        let lock = NSLock()
        var sleepSessions: [[String: Any]] = []
        var stepIntervals: [[String: Any]] = []
        var heartRateSamples: [[String: Any]] = []
        var workouts: [[String: Any]] = []
        var bloodPressureSamples: [[String: Any]] = []

        if let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: sleepStartDate,
                end: endDate,
                options: .strictEndDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(
                sampleType: sleepType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let categorySamples = samples as? [HKCategorySample] else { return }
                var mapped: [[String: Any]] = []
                for sample in categorySamples where Self.isAsleepValue(sample.value) {
                    let sMs = Int64((sample.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    let eMs = Int64((sample.endDate.timeIntervalSince1970 * 1000.0).rounded())
                    guard eMs > sMs else { continue }
                    var entry: [String: Any] = [
                        "startMs": sMs,
                        "endMs": eMs,
                        "sourceApp": sample.sourceRevision.source.bundleIdentifier,
                        "wearable": Self.isWearableSample(sample, isSleepOrHr: true),
                    ]
                    if let label = Self.deviceLabel(for: sample) {
                        entry["deviceLabel"] = label
                    }
                    mapped.append(entry)
                }
                lock.lock()
                sleepSessions.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        if let stepType = HKObjectType.quantityType(forIdentifier: .stepCount) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: startDate,
                end: endDate,
                options: .strictStartDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(
                sampleType: stepType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let quantitySamples = samples as? [HKQuantitySample] else { return }
                let unit = HKUnit.count()
                var mapped: [[String: Any]] = []
                for sample in quantitySamples {
                    let sMs = Int64((sample.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    let eMs = Int64((sample.endDate.timeIntervalSince1970 * 1000.0).rounded())
                    let count = Int(sample.quantity.doubleValue(for: unit).rounded())
                    guard eMs >= sMs, count >= 0 else { continue }
                    var entry: [String: Any] = [
                        "startMs": sMs,
                        "endMs": eMs,
                        "steps": count,
                        "sourceApp": sample.sourceRevision.source.bundleIdentifier,
                        "wearable": Self.isWearableSample(sample, isSleepOrHr: false),
                    ]
                    if let label = Self.deviceLabel(for: sample) {
                        entry["deviceLabel"] = label
                    }
                    mapped.append(entry)
                }
                lock.lock()
                stepIntervals.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        let bpmUnit = HKUnit.count().unitDivided(by: .minute())

        if let hrType = HKObjectType.quantityType(forIdentifier: .heartRate) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: startDate,
                end: endDate,
                options: .strictStartDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(
                sampleType: hrType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let quantitySamples = samples as? [HKQuantitySample] else { return }
                var mapped: [[String: Any]] = []
                for sample in quantitySamples {
                    let atMs = Int64((sample.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    let bpm = (sample.quantity.doubleValue(for: bpmUnit) * 10.0).rounded() / 10.0
                    guard bpm >= 25.0, bpm <= 220.0 else { continue }
                    var entry: [String: Any] = [
                        "atMs": atMs,
                        "bpm": bpm,
                        "sourceApp": sample.sourceRevision.source.bundleIdentifier,
                        "wearable": Self.isWearableSample(sample, isSleepOrHr: true),
                    ]
                    if let label = Self.deviceLabel(for: sample) {
                        entry["deviceLabel"] = label
                    }
                    mapped.append(entry)
                }
                lock.lock()
                heartRateSamples.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        if let restingType = HKObjectType.quantityType(forIdentifier: .restingHeartRate) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: startDate,
                end: endDate,
                options: .strictStartDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(
                sampleType: restingType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let quantitySamples = samples as? [HKQuantitySample] else { return }
                var mapped: [[String: Any]] = []
                for sample in quantitySamples {
                    let atMs = Int64((sample.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    let bpm = (sample.quantity.doubleValue(for: bpmUnit) * 10.0).rounded() / 10.0
                    guard bpm >= 25.0, bpm <= 220.0 else { continue }
                    var entry: [String: Any] = [
                        "atMs": atMs,
                        "bpm": bpm,
                        "resting": true,
                        "sourceApp": sample.sourceRevision.source.bundleIdentifier,
                        "wearable": Self.isWearableSample(sample, isSleepOrHr: true),
                    ]
                    if let label = Self.deviceLabel(for: sample) {
                        entry["deviceLabel"] = label
                    }
                    mapped.append(entry)
                }
                lock.lock()
                heartRateSamples.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        // Read workout intervals solely to mark exercise HR segments so they are not conflated with dose responses.
        do {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: startDate,
                end: endDate,
                options: .strictStartDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(
                sampleType: HKObjectType.workoutType(),
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let list = samples else { return }
                var mapped: [[String: Any]] = []
                for sample in list {
                    let sMs = Int64((sample.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    let eMs = Int64((sample.endDate.timeIntervalSince1970 * 1000.0).rounded())
                    guard eMs > sMs else { continue }
                    mapped.append([
                        "startMs": sMs,
                        "endMs": eMs,
                        "sourceApp": sample.sourceRevision.source.bundleIdentifier,
                    ])
                }
                lock.lock()
                workouts.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        if let bpCorrelation = HKObjectType.correlationType(forIdentifier: .bloodPressure),
           let sysType = HKObjectType.quantityType(forIdentifier: .bloodPressureSystolic),
           let diaType = HKObjectType.quantityType(forIdentifier: .bloodPressureDiastolic) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(
                withStart: startDate,
                end: endDate,
                options: .strictStartDate
            )
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let mmHg = HKUnit.millimeterOfMercury()
            let query = HKSampleQuery(
                sampleType: bpCorrelation,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sort]
            ) { _, samples, _ in
                defer { group.leave() }
                guard let correlations = samples as? [HKCorrelation] else { return }
                var mapped: [[String: Any]] = []
                for item in correlations {
                    guard
                        let sys = (item.objects(for: sysType).first as? HKQuantitySample)?.quantity.doubleValue(for: mmHg),
                        let dia = (item.objects(for: diaType).first as? HKQuantitySample)?.quantity.doubleValue(for: mmHg),
                        sys >= 50, sys <= 280, dia >= 30, dia < sys
                    else { continue }
                    let atMs = Int64((item.startDate.timeIntervalSince1970 * 1000.0).rounded())
                    mapped.append([
                        "atMs": atMs,
                        "systolic": Int(sys.rounded()),
                        "diastolic": Int(dia.rounded()),
                        "sourceApp": item.sourceRevision.source.bundleIdentifier,
                    ])
                }
                lock.lock()
                bloodPressureSamples.append(contentsOf: mapped)
                lock.unlock()
            }
            store.execute(query)
        }

        group.notify(queue: .main) {
            call.resolve([
                "status": "available",
                "source": "apple_health",
                "sleepSessions": sleepSessions,
                "stepIntervals": stepIntervals,
                "heartRateSamples": heartRateSamples,
                "workouts": workouts,
                "bloodPressureSamples": bloodPressureSamples,
            ])
        }
    }

    @objc public func scheduleBackgroundSync(_ call: CAPPluginCall) {
        call.resolve(["scheduled": false])
    }

    @objc public func cancelBackgroundSync(_ call: CAPPluginCall) {
        call.resolve(["cancelled": false])
    }

    @objc public func configureBackgroundUpload(_ call: CAPPluginCall) {
        call.resolve(["configured": false])
    }

    @objc public func clearBackgroundUpload(_ call: CAPPluginCall) {
        call.resolve(["cleared": true])
    }

    @objc public func consumeCachedTelemetry(_ call: CAPPluginCall) {
        call.resolve(["hasCached": false])
    }

    private static func isAsleepValue(_ value: Int) -> Bool {
        if #available(iOS 16.0, *) {
            return value == HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue
                || value == HKCategoryValueSleepAnalysis.asleepCore.rawValue
                || value == HKCategoryValueSleepAnalysis.asleepDeep.rawValue
                || value == HKCategoryValueSleepAnalysis.asleepREM.rawValue
        }
        return value == HKCategoryValueSleepAnalysis.asleep.rawValue
    }

    private static func deviceLabel(for sample: HKSample) -> String? {
        let candidate = [sample.device?.name, sample.device?.model, sample.sourceRevision.source.name]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { !$0.isEmpty }
        guard let label = candidate else { return nil }
        return String(label.prefix(80))
    }

    private static func isWearableSample(_ sample: HKSample, isSleepOrHr: Bool) -> Bool {
        let model = sample.device?.model?.lowercased() ?? ""
        let productType = sample.sourceRevision.productType?.lowercased() ?? ""
        let bundle = sample.sourceRevision.source.bundleIdentifier.lowercased()
        if model.contains("watch") || productType.contains("watch") || bundle.contains("watch") {
            return true
        }
        if !isSleepOrHr && (model.contains("iphone") || productType.contains("iphone")) {
            return false
        }
        return isSleepOrHr
    }
}
