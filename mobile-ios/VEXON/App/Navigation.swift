import SwiftUI
import VEXONKit

/// A screen addressed by the same path the web and Android apps use
/// ("/gate-pass/123", "/attendance?tab=od-leave"), so a notification's `link`
/// opens the matching iOS screen. Port of mobile-kotlin nav/Nav.kt + screens/Routes.kt.
struct AppRoute: Hashable, Identifiable {
    let path: String
    let query: [String: String]

    var id: String { path + "?" + query.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "&") }

    init(_ link: String) {
        // Accept full URLs and "vexon://" links too; only the path and query matter.
        var raw = link.trimmingCharacters(in: .whitespacesAndNewlines)
        if let url = URL(string: raw), url.scheme != nil {
            raw = url.path + (url.query.map { "?" + $0 } ?? "")
        }
        let parts = raw.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
        var path = parts.first.map(String.init) ?? "/"
        if !path.hasPrefix("/") { path = "/" + path }
        while path.count > 1 && path.hasSuffix("/") { path.removeLast() }
        self.path = path
        var q: [String: String] = [:]
        if parts.count == 2 {
            for item in URLComponents(string: "?" + parts[1])?.queryItems ?? [] {
                if let v = item.value { q[item.name] = v }
            }
        }
        self.query = q
    }

    /// Path segments: "/gate-pass/abc" → ["gate-pass", "abc"].
    var segments: [String] { path.split(separator: "/").map(String.init) }
    func q(_ key: String) -> String? { query[key] }
}

enum MainTab: Hashable { case home, chat, campus, notifications, profile }

/// Which tab is showing and each tab's navigation stack. Lives for one signed-in
/// session (MainTabView is rebuilt for every account).
@MainActor
@Observable
final class Navigator {
    var tab: MainTab = .home
    var paths: [MainTab: NavigationPath] = [:]

    func binding(_ tab: MainTab) -> Binding<NavigationPath> {
        Binding(get: { self.paths[tab] ?? NavigationPath() }, set: { self.paths[tab] = $0 })
    }

    /// Push a path on the current tab ("Nav.push" on Android).
    func push(_ link: String) {
        paths[tab, default: NavigationPath()].append(AppRoute(link))
    }

    /// Open a link from a notification: on the Alerts tab, over its list.
    func open(_ link: String, from tab: MainTab = .notifications) {
        self.tab = tab
        var path = NavigationPath()
        path.append(AppRoute(link))
        paths[tab] = path
    }

    func popToRoot(_ tab: MainTab) { paths[tab] = NavigationPath() }
}

/// The route table (Android `RouteContent`). A route the iOS app does not have
/// yet lands on `NotOnIOSView` instead of an error.
struct RouteView: View {
    let route: AppRoute
    let user: User

    var body: some View {
        content
    }

    @ViewBuilder private var content: some View {
        let s = route.segments
        switch route.path {
        case "/", "/home": HomeView(user: user)
        case "/campus": CampusView(user: user)
        case "/about": AboutAppView()
        case "/terms": PolicyView(policy: .terms)
        case "/privacy-policy", "/privacy": PolicyView(policy: .privacy)
        case "/notifications": NotificationsView()
        case "/settings/notifications": NotificationSettingsView()
        case "/settings/security": SecuritySettingsView()
        case "/chat": ConversationsView()
        case "/chat/new": NewChatView(user: user)
        case "/timetable": TimetableView(user: user)
        case "/exams": ExamsView()
        case "/study-materials": StudyMaterialsView()
        case "/complaints" where FeatureAccess.isStudent(user.role): ComplaintsView()
        case "/complaints": ComplaintsStaffView(user: user)
        case "/complaints/new": RegisterComplaintView()
        case "/people": PeopleView()
        case "/achievements": AchievementsView(user: user, route: route)
        case "/achievements/new": AchievementFormView(user: user, editId: nil)
        case "/alumni": AlumniView(user: user, route: route)
        case "/alumni/jobs/new": PostAlumniJobView()
        case "/alumni/events/new": HostAlumniEventView()
        case "/alumni/sessions": MentorshipSessionsView(user: user)
        case "/alumni/sessions/book": BookMentorshipSessionView(route: route)
        case "/alumni/admin/analytics": AlumniAnalyticsView()
        case "/alumni/admin/verification": AlumniVerificationView()
        // Hostellers never reach the bus map, whatever opened it (a link, a notification).
        case "/transport" where CampusView.canTrackBuses(user): BusTrackingView()
        case "/transport": BusDayScholarsOnlyView()
        case "/transport/history" where CampusView.canTrackBuses(user): TransportHistoryView()
        case "/transport/history": BusDayScholarsOnlyView()
        case "/attendance" where route.q("tab") == nil || route.q("tab") == "mark":
            if FeatureAccess.isStudent(user.role) { AttendanceView(user: user) } else { StaffAttendanceView(user: user) }
        case "/gate-pass": GatePassView(user: user)
        case "/gate-pass/new": NewGatePassView(user: user)
        case "/gate-pass/in": GateVerifyView(mode: .in)
        case "/gate-pass/out": GateVerifyView(mode: .out)
        case "/gate-pass/mass": MassOutpassView()
        case "/holidays": HolidaysView()
        case "/announcements": AnnouncementsView(user: user)
        case "/clubs": ClubsView()
        case "/events": EventsView()
        case "/discussions": DiscussionsView()
        case "/discussions/new": NewDiscussionView()
        case "/lost-found": LostFoundView()
        case "/lost-found/new": ReportItemView()
        case "/od-leave": ODLeaveView(user: user)
        // Notification links for OD / Leave point at the web's Attendance tab.
        case "/attendance" where route.q("tab") == "od-leave": ODLeaveView(user: user)
        case "/attendance/college" where CollegeAttendance.roles.contains(user.role):
            CollegeAttendanceDrillView(department: route.q("department") ?? "", year: route.q("year").flatMap(Int.init), date: route.q("date") ?? Fmt.todayKey())
        case "/sos": SOSView(user: user)
        case "/hostel": HostelView()
        default:
            if s.count == 2, s[0] == "chat" {
                ChatThreadLoader(conversationId: s[1])
            } else if s.count == 3, s[0] == "transport", s[1] == "history" {
                if CampusView.canTrackBuses(user) { TransportHistoryTripView(tripId: s[2]) } else { BusDayScholarsOnlyView() }
            } else if s.count == 2, s[0] == "people" {
                PersonView(id: s[1], user: user)
            } else if s.count == 2, s[0] == "complaints" {
                ComplaintDetailView(id: s[1], user: user)
            } else if s.count == 3, s[0] == "achievements", s[2] == "edit" {
                AchievementFormView(user: user, editId: s[1])
            } else if s.count == 2, s[0] == "achievements" {
                AchievementDetailView(id: s[1])
            } else if s.count == 3, s[0] == "alumni", s[1] == "jobs" {
                AlumniJobDetailView(id: s[2], user: user)
            } else if s.count == 3, s[0] == "alumni", s[1] == "events" {
                AlumniEventDetailView(id: s[2], user: user)
            } else if s.count == 3, s[0] == "alumni", s[1] == "chapters" {
                ChapterWallView(slug: s[2], user: user)
            } else if s.count == 2, s[0] == "alumni" {
                AlumniProfileView(id: s[1], user: user)
            } else if s.count == 2, s[0] == "clubs" {
                ClubDetailView(slug: s[1], user: user)
            } else if s.count == 2, s[0] == "events" {
                EventDetailView(id: s[1], user: user)
            } else if s.count == 2, s[0] == "lost-found" {
                LostFoundItemView(id: s[1])
            } else if s.count == 2, s[0] == "discussions" {
                DiscussionDetailView(id: s[1])
            } else if s.count == 3, s[0] == "gate-pass", s[1] == "students" {
                GateStudentsView(view: s[2])
            } else if s.count == 2, s[0] == "gate-pass" {
                GatePassDetailView(id: s[1], user: user)
            } else {
                NotOnIOSView(route: route)
            }
        }
    }
}

/// Registers `RouteView` for every `AppRoute` pushed inside a tab's stack.
struct RouteDestinations: ViewModifier {
    let user: User
    func body(content: Content) -> some View {
        content.navigationDestination(for: AppRoute.self) { RouteView(route: $0, user: user) }
    }
}

extension View {
    func routeDestinations(user: User) -> some View { modifier(RouteDestinations(user: user)) }
}

/// A link to a module the iOS app does not have yet (or a staff-only web page).
struct NotOnIOSView: View {
    let route: AppRoute
    @Environment(Navigator.self) private var nav

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Spacing.l) {
                Image(systemName: "desktopcomputer")
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(Theme.primary)
                    .frame(width: 72, height: 72)
                    .glass(cornerRadius: Theme.Radius.xLarge, tint: Theme.primary)
                    .accessibilityHidden(true)
                Text("Not in the iOS app yet")
                    .font(.title3.bold())
                    .foregroundStyle(Theme.textPrimary)
                    .accessibilityAddTraits(.isHeader)
                Text("This part of JNN is available on the web and Android apps. It is coming to iPhone in a later update.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.textSecondary)
                    .multilineTextAlignment(.center)
                Button("Go home") {
                    nav.popToRoot(nav.tab)
                    nav.tab = .home
                }
                .buttonStyle(.primary)
            }
            .padding(Theme.Spacing.xxl)
            .frosted(cornerRadius: Theme.Radius.xLarge)
            .padding(Theme.Spacing.xl)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
        }
        .screenBackground()
        .navigationTitle("JNN")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Shown instead of the bus map to hostellers (only day scholars may track college buses).
struct BusDayScholarsOnlyView: View {
    var body: some View {
        VStack {
            EmptyCard(systemImage: "bus", title: "Bus tracking is for day scholars",
                      message: "Live bus tracking is available to day scholars. If you travel by college bus, ask the office to update your stay type to Day scholar.")
                .padding()
            Spacer()
        }
        .screenBackground()
        .navigationTitle("Bus Tracking")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// `/chat/:id` from a link: find the conversation, then show its thread.
struct ChatThreadLoader: View {
    let conversationId: String
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<Conversation> = .idle

    var body: some View {
        LoadStateView(state: state, retry: load) { conversation in
            ChatThreadView(conversation: conversation)
        }
        .screenBackground()
        .task { await load() }
    }

    private func load() async {
        state = .loading
        do {
            let list = try await app.client.send(API.conversations())
            if let c = list.first(where: { $0.id == conversationId }) { state = .loaded(c) } else { state = .failed(.notFound(nil)) }
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }
}
