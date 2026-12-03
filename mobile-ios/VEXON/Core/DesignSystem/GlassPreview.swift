import SwiftUI

/// Local preview data only; no account or network access is needed.
private struct GlassShowcase: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Campus").font(.largeTitle.bold())
                HeroCard {
                    Text("Your day at a glance").font(.subheadline)
                    Text("Welcome back").font(.title2.bold())
                }
                HStack(spacing: 12) {
                    StatTile(systemImage: "door.left.hand.open", label: "Gate pass", value: "No active pass")
                    StatTile(systemImage: "checklist", label: "Attendance", value: "92%", color: Theme.success)
                }
                LinkRow(systemImage: "calendar", title: "Timetable", subtitle: "Your classes and campus schedule")
                GlassGroup {
                    HStack(spacing: 12) {
                        Button("Continue") {}.buttonStyle(.primary)
                        Button("Details") {}.buttonStyle(.secondaryGlass)
                    }
                }
                Label("Floating controls", systemImage: "slider.horizontal.3")
                    .padding().glass(in: Capsule(), interactive: true)
            }
            .padding(20)
        }
        .screenBackground()
    }
}

#Preview("Glass • Light") {
    GlassShowcase().preferredColorScheme(.light)
}

#Preview("Glass • Larger text") {
    GlassShowcase()
        .preferredColorScheme(.light)
        .dynamicTypeSize(.accessibility3)
}

#Preview("Glass • Dark") {
    GlassShowcase().preferredColorScheme(.dark)
}
