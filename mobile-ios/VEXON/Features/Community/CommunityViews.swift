import SwiftUI
import VEXONKit

// Announcements, Clubs, Events and Discussions (mobile-kotlin screens/Community.kt
// and the announcement form / event participants in Parity.kt). Same endpoints as
// the web; the server decides every audience, scope and permission.

enum Campus {
    static let departments = ["CSE (Cyber Security)", "CSE", "AI & DS", "ECE", "VLSI", "Robotics", "Agri", "Bio Medical", "Science & Humanities"]
    static let firstYearHodDept = "Science & Humanities"
    static let sections = ["A", "B", "C", "D", "E", "F", "G", "H", "J"]
    static let years = [1, 2, 3, 4]
}

struct PriorityBadge: View {
    let priority: String?
    var body: some View {
        if let priority, priority != "normal" {
            StatusPill(text: Fmt.label(priority), color: priority == "urgent" ? Theme.danger : Theme.warning)
        }
    }
}

// MARK: - Announcements

struct AnnouncementsView: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var composing = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    private var scopes: [String] { AnnouncementForm.scopes(user.role) }

    // Same rules as the API: admin / principal pin anything, faculty / HOD only their own; admin or the author deletes.
    private func canPin(_ a: JSONValue) -> Bool {
        [.admin, .principal].contains(user.role) || ([.faculty, .hod].contains(user.role) && a["author"].id == user.id)
    }
    private func canDelete(_ a: JSONValue) -> Bool { user.role == .admin || a["author"].id == user.id }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Only what’s addressed to you.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: state, retry: load) { data in
                    let items = data["items"].list
                    if items.isEmpty { EmptyCard(systemImage: "megaphone", title: "No announcements yet") }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, a in card(a) }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Announcements")
        .toolbar {
            if !scopes.isEmpty {
                ToolbarItem(placement: .primaryAction) {
                    Button { composing = true } label: { Label("Post", systemImage: "plus") }
                }
            }
        }
        .refreshable { await load() }
        .task { await load() }
        .task { for await e in app.realtime.events() where e.name == "announcement:changed" { await load() } }
        .sheet(isPresented: $composing) { AnnouncementForm(user: user) { Task { await load() } } }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    private func card(_ a: JSONValue) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                if a["isPinned"].bool { Image(systemName: "pin.fill").font(.caption).foregroundStyle(Theme.primary).accessibilityLabel("Pinned") }
                Text(a["title"].str ?? "").font(.headline)
                Spacer(minLength: 0)
                PriorityBadge(priority: a["priority"].str)
            }
            Text(a["content"].str ?? "").font(.subheadline).textSelection(.enabled)
            if !a["deadline"].isNull { Text("Deadline: \(Fmt.dateTime(a["deadline"]))").font(.caption).foregroundStyle(Theme.danger) }
            HStack(spacing: 8) {
                AvatarView(name: a["author"]["name"].str, url: app.assetURL(a["author"]["avatar"].str), size: 26)
                Text("\(a["author"]["name"].str ?? "") · \(Fmt.timeAgo(a["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                Spacer(minLength: 0)
                if canPin(a) {
                    Button { Task { await run(API.togglePinAnnouncement(id: a.id ?? ""), failTitle: "Could not update") } } label: {
                        Image(systemName: a["isPinned"].bool ? "pin.slash" : "pin").frame(width: 36, height: 36)
                    }
                    .foregroundStyle(a["isPinned"].bool ? Theme.primary : Theme.textSecondary)
                    .accessibilityLabel(a["isPinned"].bool ? "Unpin" : "Pin")
                }
                if canDelete(a) {
                    Button {
                        confirm = ConfirmPrompt(title: "Delete this announcement?", message: a["title"].str, confirm: "Delete", destructive: true) {
                            Task { await run(API.deleteAnnouncement(id: a.id ?? ""), failTitle: "Could not delete") }
                        }
                    } label: { Image(systemName: "trash").frame(width: 36, height: 36) }
                    .foregroundStyle(Theme.danger)
                    .accessibilityLabel("Delete")
                }
            }
        }
        .glassCard()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.announcements(), keeping: state)
    }

    private func run(_ endpoint: Endpoint<JSONValue>, failTitle: String) async {
        switch await app.perform(endpoint) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: failTitle, message: f.message) }
        }
    }
}

/// Principal: whole campus, or any department / year / section. Branch HOD: own
/// department, 2nd–4th year. First-year HOD: 1st year. The API re-checks every audience.
private struct AnnouncementForm: View {
    let user: User
    let onPosted: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var content = ""
    @State private var priority = "normal"
    @State private var scope: String
    @State private var department: String
    @State private var year: Int
    @State private var section = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    static func scopes(_ role: Role) -> [String] {
        switch role {
        case .principal: return ["all", "department", "year", "section"]
        case .hod: return ["department", "year", "section"]
        default: return []
        }
    }
    private static let scopeLabel = ["all": "Whole campus", "department": "Department", "year": "Year", "section": "Section"]

    private var firstYear: Bool { user.role == .hod && user.department == Campus.firstYearHodDept }
    private var lockedDept: String { user.role == .hod && !firstYear ? (user.department ?? "") : "" }
    private var years: [Int] { user.role != .hod ? Campus.years : (firstYear ? [1] : Campus.years.filter { $0 != 1 }) }
    private var deptOptions: [String] { firstYear ? Campus.departments : Campus.departments.filter { $0 != Campus.firstYearHodDept } }

    init(user: User, onPosted: @escaping () -> Void) {
        self.user = user
        self.onPosted = onPosted
        let first = user.role == .hod && user.department == Campus.firstYearHodDept
        _scope = State(initialValue: Self.scopes(user.role).first ?? "all")
        _department = State(initialValue: first ? Campus.firstYearHodDept : (user.role == .hod ? (user.department ?? "") : ""))
        _year = State(initialValue: user.role != .hod ? 1 : (first ? 1 : 2))
    }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section {
                        TextField("Title", text: $title)
                        TextField("Message", text: $content, axis: .vertical).lineLimit(4...12)
                        Picker("Priority", selection: $priority) {
                            Text("Normal").tag("normal")
                            Text("Important").tag("important")
                            Text("Urgent").tag("urgent")
                        }
                        .pickerStyle(.segmented)
                    }
                    Section("Audience") {
                        Picker("Audience", selection: $scope) {
                            ForEach(Self.scopes(user.role), id: \.self) { Text(Self.scopeLabel[$0] ?? $0).tag($0) }
                        }
                        if scope != "all" {
                            if !lockedDept.isEmpty {
                                LabeledContent("Department", value: lockedDept)
                            } else {
                                Picker(scope == "year" ? "Department (optional)" : "Department", selection: $department) {
                                    Text("Select department").tag("")
                                    ForEach(deptOptions, id: \.self) { Text($0).tag($0) }
                                }
                            }
                        }
                        if scope == "year" || scope == "section" {
                            Picker("Year", selection: $year) { ForEach(years, id: \.self) { Text("Year \($0)").tag($0) } }
                        }
                        if scope == "section" {
                            Picker("Section", selection: $section) {
                                Text("Select section").tag("")
                                ForEach(Campus.sections, id: \.self) { Text($0).tag($0) }
                            }
                        }
                    }
                }
                .glassRow()
            }
            .glassList()
            .navigationTitle("New announcement")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) {
                    Button { Task { await submit() } } label: { if busy { ProgressView() } else { Text("Post") } }.disabled(busy)
                }
            }
            .dialogs(alert: $alert)
        }
        .glassSheet()
    }

    private func submit() async {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines), c = content.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.count < 3 { alert = AlertMessage(title: "Title must be at least 3 characters"); return }
        if c.count < 5 { alert = AlertMessage(title: "Please write the announcement (5+ characters)"); return }
        var audience: [String: JSONValue] = ["scope": .string(scope)]
        if scope == "department" {
            if department.isEmpty { alert = AlertMessage(title: "Choose a department"); return }
            audience["department"] = .string(department)
        }
        if scope == "year" || scope == "section" {
            audience["year"] = .number(Double(year))
            // A first-year HOD posting to "Year 1" means every 1st year, unless a branch is chosen.
            if !department.isEmpty && !(firstYear && department == Campus.firstYearHodDept) { audience["department"] = .string(department) }
        }
        if scope == "section" {
            if audience["department"] == nil || section.isEmpty { alert = AlertMessage(title: "Choose a department and a section"); return }
            audience["section"] = .string(section)
        }
        busy = true
        defer { busy = false }
        switch await app.perform(API.createAnnouncement(["title": .string(t), "content": .string(c), "priority": .string(priority), "audience": .object(audience)])) {
        case .success:
            onPosted()
            dismiss()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not post", message: f.message) }
        }
    }
}

// MARK: - Clubs

struct ClubsView: View {
    @Environment(AppModel.self) private var app
    @State private var search = ""
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Find your people.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: state, retry: load) { data in
                    let items = data["items"].list
                    if items.isEmpty { EmptyCard(systemImage: "square.grid.2x2", title: "No clubs found") }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, c in
                        NavigationLink(value: AppRoute("/clubs/\(c["slug"].str ?? "")")) {
                            HStack(spacing: 12) {
                                AvatarView(name: c["name"].str, url: app.assetURL(c["logo"].str), size: 50)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(c["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Text(c["tagline"].text ?? Fmt.label(c["category"].str)).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                    Text("\(c["memberCount"].int ?? 0) members").font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                                Spacer(minLength: 0)
                                if c["isMember"].bool { StatusPill(text: "Member", color: Theme.success) }
                                else if c["hasRequested"].bool { StatusPill(text: "Requested", color: Theme.warning) }
                            }
                            .glassCard()
                            .accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.pressable)
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Clubs")
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search clubs")
        .refreshable { await load() }
        .task(id: search) {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .task { for await e in app.realtime.events() where e.name == "club:changed" { await load() } }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.clubs(search: search.isEmpty ? nil : search), keeping: state)
    }
}

struct ClubDetailView: View {
    let slug: String
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                JSONStateView(state: state, retry: load) { c in content(c) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value?["name"].str ?? "Club")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    @ViewBuilder private func content(_ c: JSONValue) -> some View {
        let id = c.id ?? ""
        VStack(spacing: 8) {
            AvatarView(name: c["name"].str, url: app.assetURL(c["logo"].str), size: 72)
            Text(c["name"].str ?? "").font(.title3.bold()).multilineTextAlignment(.center)
            Text(Fmt.label(c["category"].str)).font(.caption).foregroundStyle(Theme.textSecondary)
            if let t = c["tagline"].text { Text(t).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center) }
            Text("\(c["memberCount"].int ?? 0) members").font(.footnote).foregroundStyle(Theme.textSecondary)
            if FeatureAccess.isStudent(user.role) {
                Group {
                    if c["isMember"].bool {
                        Button("Leave club", role: .destructive) {
                            confirm = ConfirmPrompt(title: "Leave this club?", confirm: "Leave", destructive: true) {
                                Task { await run(API.leaveClub(id: id), ok: nil) }
                            }
                        }
                        .buttonStyle(.secondaryGlass)
                    } else if c["hasRequested"].bool {
                        Button("Cancel join request") { Task { await run(API.cancelClubJoin(id: id), ok: "Request withdrawn") } }.buttonStyle(.secondaryGlass)
                    } else {
                        Button("Request to join") { Task { await run(API.joinClub(id: id, message: nil), ok: "Request sent — club admins will review it") } }.buttonStyle(.primary)
                    }
                }
                .disabled(busy)
            }
        }
        .frame(maxWidth: .infinity)
        .card()
        if let d = c["description"].text { Text(d).font(.subheadline).card() }
        let events = c["upcomingEvents"].list
        if !events.isEmpty {
            SectionHeader(title: "Upcoming events")
            ForEach(Array(events.enumerated()), id: \.offset) { _, e in
                NavigationLink(value: AppRoute("/events/\(e.id ?? "")")) {
                    LinkRow(systemImage: "calendar", title: e["title"].str ?? "Event", subtitle: "\(Fmt.dateTime(e["startDate"])) · \(e["venue"].str ?? "")")
                }
                .buttonStyle(.pressable)
            }
        }
        let anns = c["announcements"].list
        if !anns.isEmpty {
            SectionHeader(title: "Club announcements")
            ForEach(Array(anns.enumerated()), id: \.offset) { _, a in
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Text(a["title"].str ?? "").font(.subheadline.weight(.semibold)); Spacer(); PriorityBadge(priority: a["priority"].str) }
                    Text(a["content"].str ?? "").font(.footnote).lineLimit(3)
                }
                .glassCard()
            }
        }
        let admins = c["admins"].list
        if !admins.isEmpty {
            SectionHeader(title: "Admins")
            VStack(spacing: 10) {
                ForEach(Array(admins.enumerated()), id: \.offset) { _, m in
                    HStack(spacing: 10) {
                        AvatarView(name: m["name"].str, url: app.assetURL(m["avatar"].str), size: 34)
                        Text(m["name"].str ?? "").font(.subheadline.weight(.semibold))
                        Spacer()
                        Text(m["department"].str ?? "").font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                }
            }
            .card()
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.club(slug: slug), keeping: state)
    }

    private func run(_ endpoint: Endpoint<JSONValue>, ok: String?) async {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success:
            if let ok { alert = AlertMessage(title: ok) }
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}

// MARK: - Events

/// Poster thumbnail, or a crimson month / day tile when there is none.
struct EventThumb: View {
    let event: JSONValue
    var size: CGFloat = 54
    @Environment(AppModel.self) private var app

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.33, style: .continuous)
        if let poster = app.assetURL(event["poster"].text) {
            AsyncImage(url: poster) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.13) }
                .frame(width: size, height: size).clipShape(shape).accessibilityHidden(true)
        } else {
            VStack(spacing: 0) {
                Text(Fmt.date(event["startDate"], "MMM").uppercased()).font(.system(size: size > 48 ? 10 : 9, weight: .bold))
                Text(Fmt.date(event["startDate"], "dd")).font(size > 48 ? .title2.bold() : .headline)
            }
            .foregroundStyle(Theme.onPrimary)
            .frame(width: size, height: size)
            .background(Theme.heroGradient, in: shape)
            .accessibilityHidden(true)
        }
    }
}

struct EventsView: View {
    @Environment(AppModel.self) private var app
    @State private var tab = "upcoming"
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Workshops, fests, talks and more.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                SegmentedChoice(options: [("upcoming", "Upcoming"), ("mine", "Registered"), ("past", "Past")].map { (value: $0.0, label: $0.1) }, selection: $tab)
                JSONStateView(state: state, retry: load) { data in
                    let items = data["items"].list
                    if items.isEmpty { EmptyCard(systemImage: "calendar", title: "No events here") }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, e in
                        NavigationLink(value: AppRoute("/events/\(e.id ?? "")")) {
                            HStack(spacing: 12) {
                                EventThumb(event: e)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Label("\(e["venue"].str ?? "") · \(Fmt.date(e["startDate"], "h:mm a"))", systemImage: "mappin")
                                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                    Text((e["club"]["name"].text ?? e["category"].str ?? "") + ((e["capacity"].int ?? 0) > 0 ? " · \(e["spotsLeft"].int ?? 0) spots left" : ""))
                                        .font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                                Spacer(minLength: 0)
                                if let s = e["myStatus"].text { StatusBadge(status: s) }
                            }
                            .glassCard()
                            .accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.pressable)
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Events")
        .refreshable { await load() }
        .task(id: tab) {
            state = .loading
            await load()
        }
        .task { for await e in app.realtime.events() where e.name == "event:changed" { await load() } }
    }

    private func load() async {
        let query: [String: String?] = tab == "mine" ? ["mine": "true", "when": "all", "limit": "30"] : ["when": tab, "limit": "30"]
        state = await app.fetch(API.events(query), keeping: state)
    }
}

struct EventDetailView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                JSONStateView(state: state, retry: load) { e in content(e) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value?["title"].str ?? "Event")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private func content(_ e: JSONValue) -> some View {
        let capacity = e["capacity"].int ?? 0
        let full = capacity > 0 && e["spotsLeft"].int == 0
        let myStatus = e["myStatus"].text
        if let poster = app.assetURL(e["poster"].text) {
            AsyncImage(url: poster) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.13) }
                .frame(maxWidth: .infinity).frame(height: 190)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.xLarge, style: .continuous))
                .accessibilityHidden(true)
        }
        VStack(alignment: .leading, spacing: 10) {
            Text(e["title"].str ?? "").font(.title3.bold())
            Text(Fmt.label(e["category"].str)).font(.caption).foregroundStyle(Theme.textSecondary)
            Label("\(Fmt.dateTime(e["startDate"])) → \(Fmt.dateTime(e["endDate"]))", systemImage: "calendar").font(.footnote)
            Label(e["venue"].str ?? "", systemImage: "mappin").font(.footnote)
            if !e["club"].isNull {
                Button("Hosted by \(e["club"]["name"].str ?? "")") { nav.push("/clubs/\(e["club"]["slug"].str ?? "")") }
                    .font(.footnote.weight(.semibold)).foregroundStyle(Theme.primary)
            }
            if capacity > 0 {
                let wait = e["waitlistCount"].int ?? 0
                Label("\(e["registeredCount"].int ?? 0)/\(capacity) registered\(wait > 0 ? " · \(wait) waitlisted" : "")", systemImage: "person.3")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
                ProgressView(value: min(1, (e["registeredCount"].double ?? 0) / Double(capacity))).tint(Theme.primary)
            }
            if let d = e["description"].text { Text(d).font(.subheadline) }
        }
        .card()
        if let myStatus { StatusBadge(status: myStatus, label: "You are \(myStatus)") }
        if FeatureAccess.isStudent(user.role) {
            if e["isPast"].bool {
                Text("This event has ended.").font(.footnote).foregroundStyle(Theme.textSecondary).frame(maxWidth: .infinity)
            } else {
                Button { Task { await toggle(registered: myStatus != nil) } } label: {
                    if busy { ProgressView().tint(.white) } else { Text(myStatus != nil ? "Cancel registration" : (full ? "Join waitlist" : "Register")) }
                }
                .buttonStyle(.primary)
                .disabled(busy)
            }
        }
        // Organiser, coordinators and staff (server-decided) see who registered; coordinators mark each day.
        if e["canViewParticipants"].bool { EventParticipantsView(event: e) }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.event(id: id), keeping: state)
    }

    private func toggle(registered: Bool) async {
        busy = true
        defer { busy = false }
        switch await app.perform(registered ? API.cancelEventRegistration(id: id) : API.registerEvent(id: id)) {
        case .success(let r):
            alert = AlertMessage(title: registered ? "Registration cancelled" : (r["status"].str == "waitlisted" ? "You’re on the waitlist" : "You’re registered! 🎉"))
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}

/// Participants and per-day attendance. Present gives On Duty credit for that day's
/// classes; Absent marks them absent and alerts the class in-charge.
private struct EventParticipantsView: View {
    let event: JSONValue
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var day = ""
    @State private var search = ""
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    /// Every calendar day the event spans (at most 30), as yyyy-MM-dd.
    private var days: [String] {
        guard let s = event["startDate"].date else { return [] }
        let e = event["endDate"].date ?? s
        var out: [String] = []
        var d = Calendar.current.startOfDay(for: s)
        while d <= e && out.count < 30 {
            let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
            out.append(String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0))
            d = Calendar.current.date(byAdding: .day, value: 1, to: d) ?? e.addingTimeInterval(1)
        }
        return out.isEmpty ? [Fmt.todayKey(s)] : out
    }

    static func status(_ reg: JSONValue, day: String) -> String {
        if reg["status"].str == "waitlisted" { return "waitlisted" }
        if let rec = reg["attendanceDays"].list.first(where: { $0["date"].str == day }) { return rec["attended"].bool ? "attended" : "absent" }
        return reg["status"].str == "attended" ? "attended" : "pending"
    }

    private static func color(_ s: String) -> Color {
        switch s {
        case "attended": return Theme.success
        case "absent": return Theme.danger
        case "waitlisted": return Theme.warning
        default: return Theme.textSecondary
        }
    }

    var body: some View {
        let canMark = event["canMarkAttendance"].bool
        let all = state.value?.list ?? []
        let needle = search.trimmingCharacters(in: .whitespaces).lowercased()
        let rows = all.filter { needle.isEmpty || ($0["user"]["name"].str ?? "").lowercased().contains(needle) || ($0["user"]["rollNo"].str ?? "").lowercased().contains(needle) }
        let counts = Dictionary(grouping: all, by: { Self.status($0, day: day) }).mapValues(\.count)
        VStack(alignment: .leading, spacing: 10) {
            Label("Participants (\(all.count))", systemImage: "person.3.fill").font(.headline)
            if days.count > 1 {
                Picker("Day", selection: $day) { ForEach(days, id: \.self) { Text(Fmt.classDay(.string($0), "EEE dd MMM")).tag($0) } }
                    .pickerStyle(.menu)
            }
            HStack(spacing: 6) {
                StatusPill(text: "Present \(counts["attended"] ?? 0)", color: Theme.success)
                StatusPill(text: "Absent \(counts["absent"] ?? 0)", color: Theme.danger)
                StatusPill(text: "Pending \(counts["pending"] ?? 0)", color: Theme.textSecondary)
                if let w = counts["waitlisted"] { StatusPill(text: "Waitlist \(w)", color: Theme.warning) }
            }
            FormField(label: "Search", text: $search, placeholder: "Search name or roll no.")
            switch state {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let e): Text(e.userMessage).font(.footnote).foregroundStyle(Theme.danger)
            case .loaded:
                if rows.isEmpty {
                    Text(needle.isEmpty ? "No registrations yet" : "No participants match").font(.footnote).foregroundStyle(Theme.textSecondary)
                }
                ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
                    let u = r["user"], s = Self.status(r, day: day)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 10) {
                            AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 32)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(u["name"].str ?? "").font(.subheadline.weight(.semibold)).lineLimit(1)
                                Text("\(u["rollNo"].str ?? "—") · \(u["department"].str ?? "")\(u["year"].text.map { " · Y\($0)" } ?? "")\(u["section"].text.map { " · Sec \($0)" } ?? "")")
                                    .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                            StatusPill(text: Fmt.label(s), color: Self.color(s))
                        }
                        if canMark && s != "waitlisted" {
                            HStack(spacing: 8) {
                                Button("Present") { Task { await mark(r, attended: true) } }
                                    .buttonStyle(.secondaryGlass).tint(s == "attended" ? Theme.success : Theme.primary)
                                Button("Absent") {
                                    confirm = ConfirmPrompt(title: "Mark absent?",
                                                            message: "\(u["name"].str ?? "This student") is marked absent for that day’s classes and their class in-charge is alerted.",
                                                            confirm: "Mark absent", destructive: true) { Task { await mark(r, attended: false) } }
                                }
                                .buttonStyle(.secondaryGlass)
                            }
                            .disabled(busy)
                        }
                    }
                    .padding(.top, 6)
                }
            }
        }
        .card()
        .task {
            if day.isEmpty { day = days.contains(Fmt.todayKey()) ? Fmt.todayKey() : (days.first ?? Fmt.todayKey()) }
            await load()
        }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    private func load() async {
        state = await app.fetch(API.eventParticipants(id: event.id ?? ""), keeping: state)
    }

    private func mark(_ r: JSONValue, attended: Bool) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.markEventAttendance(id: event.id ?? "", userId: r["user"].id ?? "", attended: attended, date: day)) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}

// MARK: - Discussions

struct DiscussionsView: View {
    @Environment(AppModel.self) private var app
    @State private var search = ""
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Ask, answer and share.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: state, retry: load) { data in
                    let items = data["items"].list
                    if items.isEmpty { EmptyCard(systemImage: "bubble.left.and.text.bubble.right", title: "No discussions yet") }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, d in
                        NavigationLink(value: AppRoute("/discussions/\(d.id ?? "")")) {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack(spacing: 6) {
                                    StatusPill(text: Fmt.label(d["category"].str), color: Theme.textSecondary)
                                    if d["isPinned"].bool { StatusPill(text: "Pinned", color: Theme.primary) }
                                }
                                Text(d["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                                HStack(spacing: 14) {
                                    Label("\(d["upvoteCount"].int ?? 0)", systemImage: "hand.thumbsup")
                                    Label("\(d["replyCount"].int ?? 0)", systemImage: "bubble.left")
                                    Text("\(d["author"]["name"].str ?? "") · \(Fmt.timeAgo(d["lastActivityAt"].isNull ? d["createdAt"] : d["lastActivityAt"]))").lineLimit(1)
                                }
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                            .glassCard()
                            .accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.pressable)
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Discussions")
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search discussions")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink(value: AppRoute("/discussions/new")) { Label("New", systemImage: "square.and.pencil") }
            }
        }
        .refreshable { await load() }
        .task(id: search) {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .task { for await e in app.realtime.events() where e.name == "discussion:changed" { await load() } }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.discussions(search: search.isEmpty ? nil : search), keeping: state)
    }
}

struct DiscussionDetailView: View {
    let id: String
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var text = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                JSONStateView(state: state, retry: load) { d in content(d) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Discussion")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await load() }
        .task { await load() }
        .task { await live() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private func content(_ d: JSONValue) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                StatusPill(text: Fmt.label(d["category"].str), color: Theme.textSecondary)
                if d["isLocked"].bool { StatusPill(text: "Locked", color: Theme.warning) }
            }
            Text(d["title"].str ?? "").font(.title3.bold())
            Text(d["body"].str ?? "").font(.subheadline).textSelection(.enabled)
            HStack(spacing: 8) {
                AvatarView(name: d["author"]["name"].str, url: app.assetURL(d["author"]["avatar"].str), size: 28)
                Text("\(d["author"]["name"].str ?? "") · \(Fmt.timeAgo(d["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                Spacer(minLength: 0)
                let up = d["hasUpvoted"].bool
                Button { Task { await upvote() } } label: {
                    Label("\(d["upvoteCount"].int ?? 0)", systemImage: up ? "hand.thumbsup.fill" : "hand.thumbsup")
                        .font(.caption.weight(.bold))
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .foregroundStyle(up ? Theme.onPrimary : Theme.primary)
                        .background(up ? AnyShapeStyle(Theme.primaryFill) : AnyShapeStyle(Theme.primary.opacity(0.12)), in: Capsule())
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("Upvote, \(d["upvoteCount"].int ?? 0)")
            }
        }
        .card()
        let replies = d["replies"].list
        SectionHeader(title: "\(replies.count) replies")
        ForEach(Array(replies.enumerated()), id: \.offset) { _, r in
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    AvatarView(name: r["author"]["name"].str, url: app.assetURL(r["author"]["avatar"].str), size: 26)
                    Text(r["author"]["name"].str ?? "").font(.subheadline.weight(.semibold))
                    Spacer()
                    Text(Fmt.timeAgo(r["createdAt"])).font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Text(r["body"].str ?? "").font(.subheadline).textSelection(.enabled)
            }
            .glassCard()
            .accessibilityElement(children: .combine)
        }
        if d["isLocked"].bool {
            Label("This discussion is locked.", systemImage: "lock").font(.footnote).foregroundStyle(Theme.textSecondary).glassCard()
        } else {
            VStack(spacing: 10) {
                FormField(label: "Reply", text: $text, placeholder: "Write a reply…", multiline: true, maxLength: 3000)
                Button { Task { await reply() } } label: {
                    if busy { ProgressView().tint(.white) } else { Label("Reply", systemImage: "paperplane.fill") }
                }
                .buttonStyle(.primary)
                .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .card()
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.discussion(id: id), keeping: state)
    }

    /// Live replies from the web or other phones (the server checks access on join).
    private func live() async {
        let realtime = app.realtime
        if realtime.isConnected { _ = await realtime.emitWithAck("discussion:join", id) }
        for await event in realtime.events() {
            if event.name == "connect" {
                _ = await realtime.emitWithAck("discussion:join", id)
            } else if event.name == "discussion:reply" {
                await load()
            }
        }
        realtime.emit("discussion:leave", id)
    }

    private func upvote() async {
        if case .failure(let f) = await app.perform(API.upvoteDiscussion(id: id)), !f.isCancelled {
            alert = AlertMessage(title: "Could not upvote", message: f.message)
        }
        await load()
    }

    private func reply() async {
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else { return }
        busy = true
        defer { busy = false }
        switch await app.perform(API.addDiscussionReply(id: id, body: body)) {
        case .success:
            text = ""
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Reply not posted", message: f.message) }
        }
    }
}

struct NewDiscussionView: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var bodyText = ""
    @State private var category = "general"
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let categories = ["general", "academics", "placements", "events", "clubs", "help", "other"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                FormField(label: "Title", text: $title, maxLength: 160)
                Picker("Category", selection: $category) {
                    ForEach(Self.categories, id: \.self) { Text(Fmt.label($0)).tag($0) }
                }
                .pickerStyle(.menu)
                FormField(label: "Details", text: $bodyText, multiline: true, maxLength: 5000)
                Button { Task { await post() } } label: {
                    if busy { ProgressView().tint(.white) } else { Text("Post") }
                }
                .buttonStyle(.primary)
                .disabled(busy)
            }
            .card()
            .padding()
        }
        .screenBackground()
        .navigationTitle("Start a discussion")
        .navigationBarTitleDisplayMode(.inline)
        .dialogs(alert: $alert)
    }

    private func post() async {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines), b = bodyText.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.count < 5 { alert = AlertMessage(title: "Title must be at least 5 characters"); return }
        if b.count < 10 { alert = AlertMessage(title: "Please add a bit more detail (10+ characters)"); return }
        busy = true
        defer { busy = false }
        switch await app.perform(API.createDiscussion(["title": .string(t), "body": .string(b), "category": .string(category)])) {
        case .success(let d):
            dismiss()
            if let id = d.id { nav.push("/discussions/\(id)") }
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not post", message: f.message) }
        }
    }
}
