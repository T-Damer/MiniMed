import ActivityKit
import Foundation
import SwiftUI
import WidgetKit

/// Privacy-first Lock Screen & Dynamic Island presentation for Signum patient check-ins.
/// Never displays drug names or clinical notes; `.privacySensitive()` redacts counts when locked.
@available(iOS 16.2, *)
struct SignumSessionLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: SignumSessionAttributes.self) { context in
            HStack(spacing: 12) {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(.teal)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Signum · План дня")
                        .font(.subheadline.weight(.semibold))
                    if let next = context.state.nextCheckInAt {
                        HStack(spacing: 4) {
                            Text("Следующий чек-ин:")
                            Text(next, style: .time)
                        }
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    } else {
                        Text("Отмечено \(context.state.completedCount) из \(context.state.totalCount)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if let ends = context.state.observationEndsAt, ends > Date() {
                    Text(timerInterval: Date()...ends, countsDown: true)
                        .font(.caption.monospacedDigit().weight(.medium))
                } else {
                    Text("\(context.state.completedCount)/\(context.state.totalCount)")
                        .font(.subheadline.monospacedDigit().weight(.semibold))
                }
            }
            .padding()
            .privacySensitive()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(.teal)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(context.state.completedCount)/\(context.state.totalCount)")
                        .font(.subheadline.monospacedDigit().weight(.semibold))
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        Text("Signum · План на сегодня")
                            .font(.caption)
                        Spacer()
                        if let next = context.state.nextCheckInAt {
                            Text(next, style: .time)
                                .font(.caption.monospacedDigit())
                        }
                    }
                }
            } compactLeading: {
                Image(systemName: "checkmark.circle")
                    .foregroundStyle(.teal)
            } compactTrailing: {
                Text("\(context.state.completedCount)/\(context.state.totalCount)")
                    .font(.caption2.monospacedDigit())
            } minimal: {
                Image(systemName: "checkmark.circle")
                    .foregroundStyle(.teal)
            }
        }
    }
}
