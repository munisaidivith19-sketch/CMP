import SwiftUI
import VEXONKit

/// The Home tab: a different home per role, as on Android (screens/Tabs.kt `HomeScreen`).
struct HomeView: View {
    let user: User

    var body: some View {
        switch user.role {
        case .security: SecurityHome(user: user)
        case .alumni: AlumniHome(user: user)
        case .coe: SimpleRoleHome(user: user, title: "Controller of Examinations", items: [
            .init(path: "/exams", icon: "calendar.badge.clock", title: "Exam timetable", text: "Campus-wide exams · manage them on the web dashboard"),
            .init(path: "/timetable", icon: "calendar", title: "Class timetable", text: "Any department, year and section · read-only"),
            .init(path: "/attendance", icon: "checklist", title: "Attendance", text: "Campus-wide attendance · read-only"),
        ])
        case .office: SimpleRoleHome(user: user, title: "Office", items: [
            .init(path: "/attendance", icon: "checklist", title: "Attendance", text: "College-wide student and faculty attendance · read-only"),
            .init(path: "/attendance?tab=low", icon: "chart.line.downtrend.xyaxis", title: "Students below 75 %", text: "Low-attendance list"),
        ])
        case .transport: SimpleRoleHome(user: user, title: "Transport", items: [
            .init(path: "/transport", icon: "bus", title: "Bus Tracking", text: "Live buses, trips and ETAs"),
        ], footnote: "Buses, routes, stops and rider assignments are managed on the web dashboard (Bus Tracking → Manage buses).")
        default: GeneralHome(user: user)
        }
    }
}

// MARK: - Shared pieces

/// "Dr. Suresh Kumar" → "Suresh": honorifics are skipped in the greeting.
private func firstName(_ name: String) -> String {
    name.split(separator: " ").map(String.init).first {
        !$0.isEmpty && $0.range(of: #"^(dr|prof|mr|mrs|ms|miss)\.?$"#, options: [.regularExpression, .caseInsensitive]) == nil
    } ?? name
}

private func greeting(_ date: Date = Date()) -> String {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = Fmt.campusZone
    let h = cal.component(.hour, from: date)
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"
}

struct Greeting: View {
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav

    var body: some View {
        HStack(spacing: Theme.Spacing.m) {
            Button {
                nav.popToRoot(.profile)
                nav.tab = .profile
            } label: {
                AvatarView(name: user.name, url: avatarURL, size: 48)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open your profile")
            .accessibilityIdentifier("home.profile")
            VStack(alignment: .leading, spacing: 2) {
                Text("\(greeting()),").font(.subheadline).foregroundStyle(Theme.textSecondary)
                // Students see their full name; staff keep the first name.
                Text(FeatureAccess.isStudent(user.role) ? user.name : firstName(user.displayName))
                    .font(.title2.bold())
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(3)
                    .minimumScaleFactor(0.8)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }

    private var avatarURL: URL? {
        guard let avatar = user.avatar else { return nil }
        return ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: app.serverAddress)).assetURL(avatar)
    }
}

/// A role home that is a short list of what that role works on.
private struct SimpleRoleHome: View {
    struct Item: Identifiable {
        let path: String
        let icon: String
        let title: String
        let text: String
        var id: String { path }
    }

    let user: User
    let title: String
    let items: [Item]
    var footnote: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Greeting(user: user).entrance(0)
                GlassGroup {
                    VStack(spacing: Theme.Spacing.m) {
                        ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                            NavigationLink(value: AppRoute(item.path)) {
                                LinkRow(systemImage: item.icon, title: item.title, subtitle: item.text)
                            }
                            .buttonStyle(.pressable)
                            .entrance(i + 1)
                        }
                    }
                }
                if let footnote {
                    Text(footnote).font(.footnote).foregroundStyle(Theme.textSecondary)
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(title)
    }
}

// MARK: - General home (students and most staff)

private let openPassStatuses = ["pending_faculty", "parent_verified", "pending_hod", "pending_principal", "pending_authority", "approved", "active"]
/// Sees today's college (college-wide roles, COE, Office) or department (HOD) attendance summary.
private let summaryRoles: Set<Role> = [.hod, .admin, .principal, .chairman, .dean, .ao, .coe, .office]
/// No achievements module for these roles (server rule).
private let achievementBlocked: Set<Role> = [.warden, .security, .coe, .office, .transport]

private struct GeneralHome: View {
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var dash: LoadState<JSONValue> = .idle
    @State private var now: LoadState<JSONValue> = .idle
    @State private var attendance: LoadState<JSONValue> = .idle
    @State private var summary: LoadState<JSONValue> = .idle
    @State private var passes: LoadState<JSONValue> = .idle
    @State private var rejected: LoadState<JSONValue> = .idle
    @State private var myBus: LoadState<JSONValue> = .idle
    @State private var exams: LoadState<JSONValue> = .idle
    @State private var showSummary = false

    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }
    private var seesSummary: Bool { summaryRoles.contains(user.role) }
    private var hasTimetable: Bool { FeatureAccess.allows(.timetable, for: user.role) }
    private var busUser: Bool { isStudent && user.isDayScholar }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Greeting(user: user).entrance(0)
                hero.entrance(1)
                if isStudent, let pass = trackedPass {
                    GatePassTracker(pass: pass).entrance(2)
                }
                switch dash {
                case .idle, .loading:
                    ProgressView().frame(maxWidth: .infinity, minHeight: 120)
                case .failed(let error):
                    ErrorStateView(error: error) { await load() }
                case .loaded(let d):
                    GlassGroup { TileGrid { tiles(d) } }.entrance(3)
                    noticeBoard(d)
                    recommended(d)
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Home")
        .toolbar(.hidden, for: .navigationBar)
        .refreshable { await load() }
        .task { await load() }
        .task {
            for await event in app.realtime.events() {
                switch event.name {
                case "timetable:updated", "holiday:changed", "connect": await loadNow()
                case "attendance:updated": await loadAttendance()
                case "gatepass:updated": await loadPasses()
                case "announcement:changed", "event:changed": await loadDashboard()
                default: break
                }
            }
        }
        .sheet(isPresented: $showSummary) { AttendanceSummarySheet(summary: summary.value, isHod: user.role == .hod) }
    }

    // MARK: Hero

    private var currentSlot: (label: String, slot: JSONValue)? {
        guard let n = now.value else { return nil }
        if !n["current"].isNull { return ("Now", n["current"]) }
        if !n["next"].isNull { return ("Next", n["next"]) }
        return nil
    }

    private var hero: some View {
        HeroCard {
            Text(Fmt.date(Date(), "EEEE, dd MMMM")).font(.footnote).opacity(0.85)
            Text(heroTitle).font(.title3.bold()).lineLimit(3)
            if hasTimetable, let (_, slot) = currentSlot {
                Text(heroLine(slot)).font(.footnote).opacity(0.85)
            }
        }
    }

    private var heroTitle: String {
        guard hasTimetable else { return "Welcome back" }
        if let (label, slot) = currentSlot {
            // A break period has no subject: show its label ("Lunch Break").
            return "\(label): \(slot["subject"]["name"].text ?? slot["breakLabel"].text ?? "Break")"
        }
        guard let n = now.value else { return now.isLoading ? "Loading today…" : "Welcome back" }
        return n["today"].list.isEmpty ? "No classes today" : "Classes are done for today"
    }

    private func heroLine(_ slot: JSONValue) -> String {
        var line = "\(Fmt.to12h(slot["startTime"])) – \(Fmt.to12h(slot["endTime"]))"
        if let room = slot["room"].text { line += " · \(room)" }
        if isStudent, let f = slot["faculty"]["name"].text { line += " · \(f)" }
        if !isStudent, let s = slot["section"].text { line += " · Section \(s)" }
        return line
    }

    // MARK: Gate pass tracker

    /// The open pass, else a rejection from the last two days.
    private var trackedPass: JSONValue? {
        if let open = passes.value?["passes"].list.first(where: { openPassStatuses.contains($0["status"].str ?? "") }) { return open }
        let twoDaysAgo = Date().addingTimeInterval(-2 * 86_400)
        return rejected.value?["passes"].list.first {
            $0["status"].str == "rejected" && ($0["updatedAt"].date ?? .distantPast) > twoDaysAgo
        }
    }

    // MARK: Tiles

    /// Only four tiles: Bus tracking (Gate pass for hostellers), Attendance, Upcoming exams
    /// and Timetable (each when the role has it).
    @ViewBuilder private func tiles(_ d: JSONValue) -> some View {
        if isStudent && !busUser {
            // Hosteller: gate passes matter, buses do not (the server allows bus tracking for day scholars only).
            let pass = trackedPass
            NavigationLink(value: AppRoute("/gate-pass")) {
                StatTile(systemImage: "door.left.hand.open", label: "Gate pass",
                         value: pass.map { GatePass.statusLabel($0["status"].str, $0) } ?? "No active pass",
                         hint: pass == nil ? "Tap to request" : "Tap to view")
            }
            .buttonStyle(.pressable)
        } else if busUser {
            let a = myBus.value?["assignment"] ?? .null
            NavigationLink(value: AppRoute("/transport")) {
                StatTile(systemImage: "bus", label: "Bus tracking",
                         value: a["bus"]["number"].text.map { "Bus \($0)" } ?? "Live buses",
                         hint: a["stop"]["name"].text.map { "Stop: \($0)" } ?? "Tap to track")
            }
            .buttonStyle(.pressable)
        } else if FeatureAccess.allows(.busTracking, for: user.role) {
            NavigationLink(value: AppRoute("/transport")) {
                StatTile(systemImage: "bus", label: "Bus tracking", value: "Live buses", hint: "Tap to track")
            }
            .buttonStyle(.pressable)
        }
        attendanceTile
        if hasTimetable { examsTile }
        if hasTimetable {
            let classes = now.value?["today"].list.filter { !$0["isBreak"].bool }.count ?? 0
            NavigationLink(value: AppRoute("/timetable")) {
                StatTile(systemImage: "calendar", label: "Timetable", value: "\(classes) class\(classes == 1 ? "" : "es") today")
            }
            .buttonStyle(.pressable)
        }
    }

    @ViewBuilder private var attendanceTile: some View {
        let o = attendance.value?["overall"] ?? .null
        let threshold = attendance.value?["threshold"].double ?? 75
        let low = (o["totalPeriods"].int ?? 0) > 0 && (o["percentage"].double ?? 0) < threshold
        let s = summary.value?["students"] ?? .null
        let isHod = user.role == .hod
        let value: String = {
            if isStudent { return o.isNull ? "—" : "\(Fmt.num(o["percentage"]))%" }
            if seesSummary {
                if s.isNull { return summary.isLoading ? "…" : "—" }
                return isHod ? "\(Fmt.num(s["absent"])) absent" : "\(Fmt.num(s["percentage"]))% present"
            }
            return "Mark classes"
        }()
        let hint: String? = {
            if isStudent { return o.isNull ? nil : (low ? "Below \(Fmt.num(.number(threshold)))%" : "\(Fmt.num(o["presentPeriods"]))/\(Fmt.num(o["totalPeriods"])) periods") }
            if seesSummary { return s.isNull ? "Tap for today" : (isHod ? "of \(Fmt.num(s["total"])) students today" : "\(Fmt.num(s["present"]))/\(Fmt.num(s["total"])) students") }
            return "Your sections"
        }()
        let tile = StatTile(systemImage: "checklist", label: isHod ? "Dept attendance" : "Attendance", value: value, hint: hint,
                            color: low ? Theme.danger : Theme.success)
        if seesSummary {
            Button { showSummary = true } label: { tile }.buttonStyle(.pressable)
        } else {
            NavigationLink(value: AppRoute("/attendance")) { tile }.buttonStyle(.pressable)
        }
    }

    private var examsTile: some View {
        let list = exams.value?["exams"].list.filter { $0["status"].str != "cancelled" } ?? []
        let value: String = exams.value == nil ? (exams.isLoading ? "…" : "—") : (list.isEmpty ? "None scheduled" : "\(list.count) exam\(list.count == 1 ? "" : "s")")
        let next = list.first.map { "Next: \($0["subjectCode"].text ?? $0["subjectName"].text ?? "") · \(Fmt.classDay($0["date"], "dd MMM"))" }
        return NavigationLink(value: AppRoute("/exams")) {
            StatTile(systemImage: "doc.text.magnifyingglass", label: "Upcoming exams", value: value, hint: next)
        }
        .buttonStyle(.pressable)
    }

    // MARK: Notice board and events

    @ViewBuilder private func noticeBoard(_ d: JSONValue) -> some View {
        SectionHeader(title: "Notice board", action: "See all") { nav.push("/announcements") }
        let anns = d["announcements"].list
        if anns.isEmpty {
            EmptyCard(systemImage: "megaphone", title: "No announcements yet")
        }
        ForEach(Array(anns.prefix(3).enumerated()), id: \.offset) { _, a in
            NavigationLink(value: AppRoute("/announcements")) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        Image(systemName: "megaphone.fill").font(.footnote).foregroundStyle(Theme.primary).accessibilityHidden(true)
                        Text(a["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                        Spacer(minLength: 0)
                        if let p = a["priority"].text, p != "normal" { StatusPill(text: Fmt.label(p), color: p == "urgent" ? Theme.danger : Theme.warning) }
                    }
                    Text(a["content"].str ?? "").font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(2).multilineTextAlignment(.leading)
                    Text("\(a["author"]["name"].str ?? "") · \(Fmt.timeAgo(a["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                .glassCard()
                .accessibilityElement(children: .combine)
            }
            .buttonStyle(.pressable)
        }
    }

    @ViewBuilder private func recommended(_ d: JSONValue) -> some View {
        let rec = d["recommended"].list
        if !rec.isEmpty {
            SectionHeader(title: "Recommended for you", action: "All events") { nav.push("/events") }
            ForEach(Array(rec.prefix(3).enumerated()), id: \.offset) { _, e in
                NavigationLink(value: AppRoute("/events/\(e.id ?? "")")) {
                    LinkRow(systemImage: "sparkles", title: e["title"].str ?? "Event",
                            subtitle: "\(Fmt.date(e["startDate"], "EEE, dd MMM · h:mm a")) · \(e["venue"].str ?? "")")
                }
                .buttonStyle(.pressable)
            }
        }
    }

    // MARK: Loading

    /// Every card loads on its own, so one unavailable service never blanks the screen.
    private func load() async {
        async let a: Void = loadDashboard()
        async let b: Void = loadNow()
        async let c: Void = loadAttendance()
        async let d: Void = loadPasses()
        async let e: Void = loadExtras()
        _ = await (a, b, c, d, e)
    }

    private func loadDashboard() async { dash = await app.fetch(API.dashboard(), keeping: dash) }

    private func loadNow() async {
        guard hasTimetable else { return }
        now = await app.fetch(API.getJSON("/timetable/current"), keeping: now)
    }

    private func loadExtras() async {
        if busUser { myBus = await app.fetch(API.transportMeJSON(), keeping: myBus) }
        if hasTimetable { exams = await app.fetch(API.examsJSON(from: Fmt.todayKey()), keeping: exams) }
    }

    private func loadAttendance() async {
        if isStudent {
            attendance = await app.fetch(API.getJSON("/attendance/my", query: ["range": "all", "semester": user.semester.map(String.init)]), keeping: attendance)
        } else if seesSummary {
            if summary.value == nil { summary = .loading }
            summary = await app.fetch(API.attendanceSummary(), keeping: summary)
        }
    }

    private func loadPasses() async {
        guard isStudent else { return }
        // Ask for the open pass by status: a plain "latest" can be all completed passes.
        passes = await app.fetch(API.gatePasses(["limit": "1", "status": openPassStatuses.joined(separator: ",")]), keeping: passes)
        rejected = await app.fetch(API.gatePasses(["limit": "1", "status": "rejected"]), keeping: rejected)
    }
}

/// Today's attendance at a glance (HOD: own department; college-wide roles: whole college).
private struct AttendanceSummarySheet: View {
    let summary: JSONValue?
    let isHod: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Group {
                    if let summary {
                        let s = summary["students"], f = summary["faculty"]
                        InfoLine(label: "Total students", value: Fmt.num(s["total"]))
                        if isHod {
                            InfoLine(label: "Absent students", value: Fmt.num(s["absent"]))
                            if (s["unmarked"].int ?? 0) > 0 { Text("\(Fmt.num(s["unmarked"])) not marked yet").font(.footnote).foregroundStyle(Theme.textSecondary) }
                        } else {
                            InfoLine(label: "Students present", value: Fmt.num(s["present"]))
                            InfoLine(label: "Students absent", value: Fmt.num(s["absent"]))
                            InfoLine(label: "Total faculty", value: Fmt.num(f["total"]))
                            InfoLine(label: "Faculty present", value: "\(Fmt.num(f["percentage"]))%")
                            InfoLine(label: "Faculty absent", value: Fmt.num(.number((f["absent"].double ?? 0) + (f["leave"].double ?? 0))))
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity)
                    }
                }
                .glassRow()
            }
            .glassList()
            .navigationTitle(isHod ? "Today · \(summary?["department"].text ?? "Your department")" : "Today · whole college")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .glassSheet()
    }
}

// MARK: - Security home

private struct SecurityHome: View {
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Greeting(user: user)
                JSONStateView(state: state, retry: load) { data in
                    VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                        GlassGroup {
                            TileGrid {
                                StatTile(systemImage: "person.3", label: "Total students", value: Fmt.num(data["total"]))
                                NavigationLink(value: AppRoute("/gate-pass/students/in")) {
                                    StatTile(systemImage: "arrow.down.forward.circle", label: "Students in", value: Fmt.num(data["inside"]), hint: "Tap to view", color: Theme.success)
                                }.buttonStyle(.pressable)
                                NavigationLink(value: AppRoute("/gate-pass/students/out")) {
                                    StatTile(systemImage: "arrow.up.forward.circle", label: "Students out", value: Fmt.num(data["outside"]), hint: "Tap to view", color: Theme.warning)
                                }.buttonStyle(.pressable)
                                NavigationLink(value: AppRoute("/gate-pass/students/left")) {
                                    StatTile(systemImage: "door.left.hand.open", label: "Left today", value: Fmt.num(data["leftToday"]), hint: "Tap to view")
                                }.buttonStyle(.pressable)
                            }
                        }
                        HStack(spacing: Theme.Spacing.m) {
                            GateActionButton(title: "IN", text: "Return verification · scan Return QR or code", systemImage: "arrow.down.to.line", path: "/gate-pass/in")
                            GateActionButton(title: "OUT", text: "Verify a student leaving", systemImage: "arrow.up.to.line", path: "/gate-pass/out")
                        }
                        let outside = data["outsideStudents"].list
                        SectionHeader(title: "Students outside (\(outside.count))", action: outside.isEmpty ? nil : "View all") {
                            nav.push("/gate-pass/students/out")
                        }
                        if outside.isEmpty { EmptyCard(systemImage: "person.3", title: "Everyone is on campus") }
                        ForEach(Array(outside.enumerated()), id: \.offset) { _, p in
                            let s = p["student"]
                            HStack(spacing: Theme.Spacing.m) {
                                AvatarView(name: s["name"].str, url: nil, size: 40)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(s["name"].str ?? "Student").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Text("\(s["rollNo"].text ?? "—") · Year \(s["year"].text ?? "—") · \(s["department"].text ?? "—")")
                                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                }
                                Spacer(minLength: 0)
                                if p["overdue"].bool { StatusPill(text: "Overdue", color: Theme.danger) }
                            }
                            .glassCard()
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Gate")
        .toolbar(.hidden, for: .navigationBar)
        .refreshable { await load() }
        .task {
            // The gate console refreshes itself every 30 s, and at once on a gate pass change.
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(30))
            }
        }
        .task {
            for await event in app.realtime.events() where event.name == "gatepass:updated" { await load() }
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.securityDashboard(), keeping: state)
    }
}

/// A big crimson IN / OUT action on the Security home.
private struct GateActionButton: View {
    let title: String
    let text: String
    let systemImage: String
    let path: String

    var body: some View {
        NavigationLink(value: AppRoute(path)) {
            VStack(spacing: Theme.Spacing.s) {
                Image(systemName: systemImage).font(.title.weight(.semibold))
                Text(title).font(.title2.bold())
                Text(text).font(.caption).multilineTextAlignment(.center).opacity(0.9)
            }
            .foregroundStyle(Theme.onPrimary)
            .padding(Theme.Spacing.xl)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.heroGradient, in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(title). \(text)")
        }
        .buttonStyle(.pressable)
    }
}

// MARK: - Alumni home

private struct AlumniHome: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Greeting(user: user)
                JSONStateView(state: state, retry: load) { data in
                    let profile = data["profile"], stats = data["stats"]
                    let verified = profile["isVerified"].bool
                    VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                        HeroCard {
                            HStack {
                                Text(Fmt.date(Date(), "EEEE, dd MMMM")).font(.footnote).opacity(0.85)
                                Spacer()
                                Text(verified ? "Verified Alumnus" : "Pending Review").font(.caption.weight(.bold))
                                    .padding(.horizontal, 10).padding(.vertical, 4)
                                    .background(Color.white.opacity(0.2), in: Capsule())
                            }
                            Text("Alumni Career & Mentorship Portal").font(.title3.bold())
                            Text("Profile strength: \(profile["completeness"].int ?? 0)% · Mentoring: \(profile["mentorshipAvailable"].bool ? "Accepting mentees" : "Paused")")
                                .font(.footnote).opacity(0.85)
                        }
                        ForEach(Array(data["attention"].list.enumerated()), id: \.offset) { _, att in
                            Callout(text: att["message"].str ?? "", title: "Action needed", systemImage: "exclamationmark.triangle",
                                    color: att["level"].str == "danger" ? Theme.danger : Theme.warning)
                        }
                        GlassGroup {
                            TileGrid {
                                StatTile(systemImage: "checkmark.seal", label: "Status", value: verified ? "Verified" : "Pending", hint: "Directory verification")
                                StatTile(systemImage: "sparkles", label: "Profile", value: "\(profile["completeness"].int ?? 0)%", hint: "Completeness")
                                StatTile(systemImage: "person.2", label: "Mentees", value: "\(stats["activeMentees"].int ?? 0) / \(stats["menteeCapacity"].int ?? 3)", hint: "Active mentees")
                                StatTile(systemImage: "timer", label: "Requests", value: "\(stats["pendingRequests"].int ?? 0)", hint: "Awaiting response")
                                StatTile(systemImage: "calendar", label: "Sessions", value: "\(stats["upcomingSessions"].int ?? 0)", hint: "Upcoming 1-on-1s")
                                StatTile(systemImage: "briefcase", label: "Jobs", value: "\(stats["jobsPosted"].int ?? 0)", hint: "\(stats["applicants"].int ?? 0) applicants")
                            }
                        }
                        NavigationLink(value: AppRoute("/alumni")) {
                            LinkRow(systemImage: "graduationcap", title: "Open Alumni Network", subtitle: "Directory, jobs, events, chapters and mentorship")
                        }
                        .buttonStyle(.pressable)
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Home")
        .toolbar(.hidden, for: .navigationBar)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniDashboard(), keeping: state)
    }
}
