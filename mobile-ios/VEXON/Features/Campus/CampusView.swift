import SwiftUI
import VEXONKit

/// The Campus tab: every module this role can open, in one grid
/// (mobile-kotlin screens/Tabs.kt `CampusScreen`, same items and role rules).
struct CampusView: View {
    let user: User

    struct Item: Identifiable, Hashable {
        let path: String
        let label: String
        let hint: String
        let icon: String
        var color: Color = Theme.primary
        var id: String { path }
    }

    static let all: [Item] = [
        Item(path: "/sos", label: "Emergency SOS", hint: "Instant alert", icon: "exclamationmark.triangle.fill", color: Theme.danger),
        Item(path: "/timetable", label: "Timetable", hint: "Today & this week", icon: "calendar"),
        Item(path: "/transport", label: "Bus Tracking", hint: "Live buses & ETA", icon: "bus"),
        Item(path: "/attendance", label: "Attendance", hint: "Subject-wise %", icon: "checklist"),
        Item(path: "/od-leave", label: "OD & Leave", hint: "Apply & track", icon: "calendar.badge.checkmark"),
        Item(path: "/holidays", label: "Holidays", hint: "College holidays", icon: "calendar.badge.minus"),
        Item(path: "/study-materials", label: "Study Materials", hint: "Notes & AI assistant", icon: "books.vertical"),
        Item(path: "/alumni", label: "Alumni Network", hint: "Mentors, jobs & chapters", icon: "graduationcap"),
        Item(path: "/gate-pass", label: "Gate pass", hint: "Request & QR", icon: "door.left.hand.open"),
        Item(path: "/hostel", label: "Hostel", hint: "Inside & outside", icon: "bed.double"),
        Item(path: "/lost-found", label: "Lost & found", hint: "Report or search", icon: "shippingbox"),
        Item(path: "/complaints", label: "Complaints", hint: "Register & track", icon: "exclamationmark.bubble"),
        Item(path: "/achievements", label: "Achievements", hint: "Student honors & awards", icon: "trophy"),
        Item(path: "/skill-wallet", label: "Skill Wallet", hint: "Projects & team invites", icon: "lightbulb"),
        Item(path: "/people", label: "People", hint: "Students & faculty", icon: "person.3"),
        Item(path: "/events", label: "Events", hint: "Register", icon: "calendar.badge.plus"),
        Item(path: "/clubs", label: "Clubs", hint: "Join & follow", icon: "square.grid.2x2"),
        Item(path: "/announcements", label: "Announcements", hint: "Campus news", icon: "megaphone"),
        Item(path: "/discussions", label: "Discussions", hint: "Ask & answer", icon: "bubble.left.and.text.bubble.right"),
        Item(path: "/settings/security", label: "Security", hint: "Devices & password", icon: "lock.shield"),
    ]

    // Same role rules as Android (the server enforces them again).
    private static let hiddenForSecurity: Set<String> = ["/timetable", "/study-materials", "/attendance", "/events", "/clubs", "/announcements", "/discussions", "/complaints", "/alumni", "/holidays"]
    private static let hiddenForNoTimetable: Set<String> = ["/timetable", "/study-materials", "/holidays"]
    private static let hiddenForAlumni: Set<String> = ["/timetable", "/attendance", "/study-materials", "/gate-pass", "/lost-found", "/complaints", "/holidays"]
    private static let odLeaveRoles: Set<Role> = [.student, .clubAdmin, .faculty, .hod, .principal, .admin]
    static let hostelRoles: Set<Role> = [.admin, .principal, .dean, .ao, .chairman, .warden]
    private static let achievementBlocked: Set<Role> = [.warden, .security, .coe, .office, .transport]
    private static let peopleRoles: Set<Role> = [.faculty, .hod, .admin, .principal, .chairman, .dean, .ao]

    /// Bus tracking: staff roles the server allows, and among students only day scholars
    /// (the server refuses hostellers). Used everywhere the bus map can be opened.
    static func canTrackBuses(_ user: User) -> Bool {
        guard FeatureAccess.allows(.busTracking, for: user.role) else { return false }
        return !FeatureAccess.isStudent(user.role) || user.isDayScholar
    }

    static func items(for user: User) -> [Item] {
        let role = user.role
        let staff = !FeatureAccess.isStudent(role)
        var items: [Item] = []
        if role == .admin { items.append(Item(path: "/admin/create-user", label: "Create login", hint: "Students, faculty, HOD", icon: "person.badge.plus")) }
        if user.isClassInCharge { items.append(Item(path: "/class/students", label: "My class", hint: "Student logins", icon: "person.3.sequence")) }
        items += all.filter { item in
            (role != .security || !hiddenForSecurity.contains(item.path))
                && (![.warden, .security].contains(role) || !hiddenForNoTimetable.contains(item.path))
                && (role != .alumni || !hiddenForAlumni.contains(item.path))
                && (item.path != "/od-leave" || odLeaveRoles.contains(role))
                && (item.path != "/hostel" || hostelRoles.contains(role))
                && (item.path != "/skill-wallet" || FeatureAccess.isStudent(role))
                && (item.path != "/transport" || Self.canTrackBuses(user))
                && (item.path != "/achievements" || !achievementBlocked.contains(role))
                && (item.path != "/people" || peopleRoles.contains(role))
        }
        .map { item in
            guard item.path == "/attendance", staff else { return item }
            return Item(path: item.path, label: item.label, hint: role == .principal ? "College summary" : "Mark & review", icon: item.icon)
        }
        if role == .alumni, let i = items.firstIndex(where: { $0.path == "/alumni" }) {
            items.insert(items.remove(at: i), at: 0)
        }
        return items
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text("Everything on JNN, in one place.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.textSecondary)
                GlassGroup {
                    TileGrid {
                        ForEach(Array(Self.items(for: user).enumerated()), id: \.element.id) { i, item in
                            NavigationLink(value: AppRoute(item.path)) {
                                VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                                    IconTile(systemImage: item.icon, color: item.color)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                                            .multilineTextAlignment(.leading).lineLimit(2)
                                        Text(item.hint).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(2)
                                    }
                                }
                                .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
                                .glassCard()
                                .contentShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                                .accessibilityElement(children: .combine)
                                .accessibilityHint(item.hint)
                            }
                            .buttonStyle(.pressable)
                            .entrance(min(i, 8))
                            .accessibilityIdentifier("campus.\(item.path)")
                        }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Campus")
    }
}
