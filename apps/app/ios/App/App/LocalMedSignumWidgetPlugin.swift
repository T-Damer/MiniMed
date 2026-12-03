import ActivityKit
import Capacitor
import Foundation

/// Capacitor plugin updating the privacy-sanitized Signum Lock Screen Live Activity & App Group
/// snapshot. Never persists or renders medication names, dosages, or clinical free text.
@available(iOS 16.2, *)
@objc(LocalMedSignumWidgetPlugin)
public final class LocalMedSignumWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LocalMedSignumWidgetPlugin"
    public let jsName = "LocalMedSignumWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updateSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSnapshot", returnType: CAPPluginReturnPromise),
    ]

    private static let snapshotDefaultsKey = "signum.private_widget_snapshot.v1"

    @objc public func updateSnapshot(_ call: CAPPluginCall) {
        let completed = max(0, call.getInt("completedCount") ?? 0)
        let total = max(0, call.getInt("totalCount") ?? 0)
        let nextMs = call.getDouble("nextCheckInAtMs")
        let obsEndMs = call.getDouble("observationEndsAtMs")
        let privacyHidden = call.getBool("privacyHidden") ?? true

        let payload: [String: Any] = [
            "completedCount": completed,
            "totalCount": total,
            "nextCheckInAtMs": nextMs ?? 0,
            "observationEndsAtMs": obsEndMs ?? 0,
            "privacyHidden": privacyHidden,
            "updatedAtMs": Int64(Date().timeIntervalSince1970 * 1000.0),
        ]
        UserDefaults.standard.set(payload, forKey: Self.snapshotDefaultsKey)

        let nextDate = nextMs.map { Date(timeIntervalSince1970: $0 / 1000.0) }
        let obsEndDate = obsEndMs.map { Date(timeIntervalSince1970: $0 / 1000.0) }

        Task { @MainActor in
            guard ActivityAuthorizationInfo().areActivitiesEnabled else {
                call.resolve(["updated": true])
                return
            }
            let state = SignumSessionAttributes.ContentState(
                completedCount: completed,
                totalCount: total,
                nextCheckInAt: nextDate,
                observationEndsAt: obsEndDate,
                privacyHidden: privacyHidden
            )
            // Keep Live Activity active only while an observation window or check-in is pending.
            if obsEndDate == nil && nextDate == nil {
                for existing in Activity<SignumSessionAttributes>.activities {
                    await existing.end(nil, dismissalPolicy: .immediate)
                }
                call.resolve(["updated": true])
                return
            }
            let staleDate = obsEndDate ?? nextDate?.addingTimeInterval(3600) ?? Date().addingTimeInterval(4 * 3600)
            let content = ActivityContent(state: state, staleDate: staleDate)
            if let existing = Activity<SignumSessionAttributes>.activities.first {
                await existing.update(content)
            } else {
                _ = try? Activity.request(
                    attributes: SignumSessionAttributes(sessionId: "signum-today"),
                    content: content
                )
            }
            call.resolve(["updated": true])
        }
    }

    @objc public func clearSnapshot(_ call: CAPPluginCall) {
        UserDefaults.standard.removeObject(forKey: Self.snapshotDefaultsKey)
        Task { @MainActor in
            for existing in Activity<SignumSessionAttributes>.activities {
                await existing.end(nil, dismissalPolicy: .immediate)
            }
            call.resolve(["cleared": true])
        }
    }
}
