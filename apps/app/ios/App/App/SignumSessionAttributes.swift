import ActivityKit
import Foundation

/// Privacy-first ActivityKit attributes for Signum patient observation & check-in Live Activity.
/// Strictly omits medication names, dosages, or clinical notes — only generic progress & timers.
@available(iOS 16.2, *)
public struct SignumSessionAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var completedCount: Int
        public var totalCount: Int
        public var nextCheckInAt: Date?
        public var observationEndsAt: Date?
        public var privacyHidden: Bool

        public init(
            completedCount: Int,
            totalCount: Int,
            nextCheckInAt: Date? = nil,
            observationEndsAt: Date? = nil,
            privacyHidden: Bool = true
        ) {
            self.completedCount = completedCount
            self.totalCount = totalCount
            self.nextCheckInAt = nextCheckInAt
            self.observationEndsAt = observationEndsAt
            self.privacyHidden = privacyHidden
        }
    }

    public var sessionId: String

    public init(sessionId: String) {
        self.sessionId = sessionId
    }
}
