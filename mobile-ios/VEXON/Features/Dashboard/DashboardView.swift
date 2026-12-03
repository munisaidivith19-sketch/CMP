import SwiftUI
import VEXONKit

/// The attendance ring shared by Home and Attendance (the old dashboard is now Features/Home).
struct AttendanceRing: View {
    let percentage: Double
    let threshold: Double
    /// The ring draws itself in the first time it appears.
    @State private var drawn = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var color: Color { percentage >= threshold ? Theme.success : Theme.danger }
    private var fraction: Double { max(0, min(1, percentage / 100)) }

    var body: some View {
        ZStack {
            Circle().stroke(color.opacity(0.18), lineWidth: 8)
            Circle()
                .trim(from: 0, to: drawn ? fraction : 0)
                .stroke(color, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text("\(Int(percentage.rounded()))%")
                .font(.subheadline.weight(.bold))
                .monospacedDigit()
                .minimumScaleFactor(0.6)
                .lineLimit(1)
                .contentTransition(.numericText())
                .padding(.horizontal, 10)
        }
        .padding(4) // the stroke is centred on the circle's edge; keep it inside the frame
        .animation(reduceMotion ? Motion.reduced : Motion.smooth, value: percentage)
        .onAppear {
            guard !drawn else { return }
            withAnimation(reduceMotion ? Motion.reduced : .spring(response: 0.9, dampingFraction: 0.85)) { drawn = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Attendance \(Int(percentage.rounded())) percent, threshold \(Int(threshold)) percent")
    }
}

extension Feature {
    var systemImage: String {
        switch self {
        case .attendance: return "checkmark.circle"
        case .timetable: return "calendar"
        case .exams: return "doc.text"
        case .studyMaterials: return "books.vertical"
        case .complaints: return "exclamationmark.bubble"
        case .chat: return "bubble.left.and.bubble.right"
        case .busTracking: return "bus"
        case .notifications: return "bell"
        case .profile: return "person.crop.circle"
        }
    }
}
