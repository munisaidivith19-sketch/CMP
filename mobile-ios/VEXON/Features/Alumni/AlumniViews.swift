import SwiftUI
import VEXONKit

// Alumni network hub (mobile-kotlin screens/Alumni.kt): Directory, Jobs, Events,
// Chapters, Mentorship and My Profile, the alumnus profile page and the "Post a
// job" form. The server checks every role and ownership rule.

enum AlumniRules {
    static let domains = [
        ("software_engineering", "Software Eng"), ("data_science", "Data & AI"), ("core_engineering", "Core Eng"),
        ("cybersecurity", "Cybersecurity"), ("higher_studies", "Higher Studies"), ("entrepreneurship", "Startups"),
    ]
    static let staff: Set<Role> = [.admin, .hod, .principal, .dean, .chairman]
    static let managers: Set<Role> = [.admin, .hod, .principal]

    static func careerLine(_ profile: JSONValue, _ user: JSONValue) -> String {
        let d = profile["designation"].text
        let c = profile["company"].text
        return (d ?? "") + (d != nil && c != nil ? " at " : "") + (c ?? (d == nil ? (user["designation"].text ?? "Alumnus") : ""))
    }

    static func pretty(_ key: String?) -> String { Fmt.label(key) }

    /// Opens only http(s) links (Android `ExternalLink.safe`).
    static func safeURL(_ raw: String?) -> URL? {
        guard let raw, let url = URL(string: raw.trimmingCharacters(in: .whitespaces)),
              ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        return url
    }
}

/// Small tinted tag (skills on directory cards).
struct MiniTag: View {
    let text: String
    var body: some View {
        Text(text).font(.caption2.weight(.semibold)).foregroundStyle(Theme.primary)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(Theme.primary.opacity(0.12), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
    }
}

/// "Request mentorship" sheet used by the directory and the alumnus profile.
struct MentorshipRequestSheet: View {
    let mentorName: String?
    let alumniUserId: String
    let initialDomain: String
    var onSent: () -> Void = {}
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var domain = ""
    @State private var message = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Request guidance from \(mentorName ?? "")").font(.subheadline).foregroundStyle(Theme.textSecondary)
                    ChipChoice(label: "Focus Domain", options: AlumniRules.domains.map { (value: $0.0, label: $0.1) }, selection: $domain)
                    FormField(label: "Note to mentor", text: $message, placeholder: "Explain your goals, questions, and what guidance you are seeking...", multiline: true)
                    Button { Task { await send() } } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Send Request") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy || message.trimmingCharacters(in: .whitespacesAndNewlines).count < 5)
                }
                .padding()
            }
            .navigationTitle("Request Mentorship")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .dialogs(alert: $alert)
            .onAppear { if domain.isEmpty { domain = initialDomain } }
        }
        .glassSheet()
    }

    private func send() async {
        busy = true
        defer { busy = false }
        let body = JSONValue.obj(["alumni": .string(alumniUserId), "domain": .string(domain), "message": .string(message.trimmingCharacters(in: .whitespacesAndNewlines))])
        switch await app.perform(API.createMentorshipRequest(body)) {
        case .success:
            onSent()
            dismiss()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not send request", message: f.message) }
        }
    }
}

// MARK: - Hub

struct AlumniView: View {
    let user: User
    let route: AppRoute
    @State private var tab: String

    private static let tabs = [("directory", "Directory"), ("jobs", "Jobs"), ("events", "Events"), ("chapters", "Chapters"), ("mentorship", "Mentorship"), ("profile", "My Profile")]

    init(user: User, route: AppRoute) {
        self.user = user
        self.route = route
        // Notification links use the web's tab names (e.g. /alumni?tab=my_profile).
        let t = route.q("tab")
        let initial = t == "my_profile" ? "profile" : (Self.tabs.contains { $0.0 == t } ? t! : "directory")
        _tab = State(initialValue: initial)
    }

    private var isStaff: Bool { AlumniRules.staff.contains(user.role) }
    private var isAlumni: Bool { user.role == .alumni }
    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Connect with mentors, careers, and chapters.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(Self.tabs, id: \.0) { t in ChoiceChip(title: t.1, selected: tab == t.0) { tab = t.0 } }
                    }
                }
                switch tab {
                case "jobs": AlumniJobsTab(canPost: isAlumni || isStaff)
                case "events": AlumniEventsTab(canPropose: isAlumni || isStaff)
                case "chapters": AlumniChaptersTab()
                case "mentorship": AlumniMentorshipTab(isStudent: isStudent, isAlumni: isAlumni)
                case "profile": AlumniMyProfileTab(user: user)
                default: AlumniDirectoryTab(isStudent: isStudent)
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Alumni Network")
        .scrollDismissesKeyboard(.interactively)
        .toolbar {
            if isStaff {
                ToolbarItemGroup(placement: .primaryAction) {
                    NavigationLink(value: AppRoute("/alumni/admin/verification")) { Label("Verification queue", systemImage: "person.badge.shield.checkmark") }
                    NavigationLink(value: AppRoute("/alumni/admin/analytics")) { Label("Analytics", systemImage: "chart.line.uptrend.xyaxis") }
                }
            }
        }
    }
}

/// Card footer: a divider and a row.
private struct CardFooter<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(spacing: 8) {
            Divider()
            HStack(spacing: 8) { content }
        }
    }
}

private struct AlumniDirectoryTab: View {
    let isStudent: Bool
    @Environment(AppModel.self) private var app
    @State private var search = ""
    @State private var dept = ""
    @State private var mentorsOnly = false
    @State private var referralsOnly = false
    @State private var filters: JSONValue = .null
    @State private var state: LoadState<JSONValue> = .idle
    @State private var requestFor: JSONValue?

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            SearchBox(text: $search, prompt: "Search name, company, skills...", identifier: "alumni.search")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ChoiceChip(title: "All Depts", selected: dept.isEmpty) { dept = "" }
                    ForEach(filters["departments"].strings, id: \.self) { d in ChoiceChip(title: d, selected: dept == d) { dept = dept == d ? "" : d } }
                    ChoiceChip(title: "Mentors Only", selected: mentorsOnly) { mentorsOnly.toggle() }
                    ChoiceChip(title: "Referrals Only", selected: referralsOnly) { referralsOnly.toggle() }
                }
            }
            JSONStateView(state: state, retry: load) { d in
                let items = d["items"].list
                if items.isEmpty { EmptyCard(systemImage: "graduationcap", title: "No Alumni Found", message: "Try adjusting search or filters to see more alumni.") }
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in card(item) }
            }
        }
        .task { if let f = try? await app.client.send(API.alumniFilters()) { filters = f } }
        .task(id: "\(search)|\(dept)|\(mentorsOnly)|\(referralsOnly)") {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .sheet(item: Binding(get: { requestFor.map { IdentifiedJSON(value: $0) } }, set: { requestFor = $0?.value })) { m in
            MentorshipRequestSheet(mentorName: m.value["user"]["name"].str, alumniUserId: m.value["user"].id ?? "",
                                   initialDomain: m.value["domains"].strings.first ?? "software_engineering")
        }
    }

    private func card(_ item: JSONValue) -> some View {
        let u = item["user"]
        let userId = u.id ?? ""
        return VStack(alignment: .leading, spacing: 12) {
            NavigationLink(value: AppRoute("/alumni/\(userId)")) {
                HStack(spacing: 12) {
                    AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 48)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(u["name"].text ?? "Alumnus").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                            if item["isVerified"].bool { StatusPill(text: "Verified", color: Theme.success) }
                        }
                        Text(AlumniRules.careerLine(item, u)).font(.caption).foregroundStyle(Theme.textPrimary).lineLimit(1)
                        Text("\(u["department"].str ?? "") \(item["gradYear"].text.map { "· Class of '\($0.suffix(2))" } ?? "")")
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            let skills = item["skills"].strings
            if !skills.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(skills.prefix(3), id: \.self) { MiniTag(text: $0) }
                    if skills.count > 3 { Text("+\(skills.count - 3) more").font(.caption2).foregroundStyle(Theme.textSecondary) }
                }
            }
            CardFooter {
                if item["mentorshipAvailable"].bool { StatusPill(text: "Mentoring", color: Theme.primary) }
                if item["openToReferrals"].bool { StatusPill(text: "Referrals", color: Theme.info) }
                Spacer()
                if isStudent && item["mentorshipAvailable"].bool {
                    Button("Request") { requestFor = item }.font(.footnote.weight(.semibold))
                }
                NavigationLink("Profile", value: AppRoute("/alumni/\(userId)")).font(.footnote.weight(.semibold))
            }
        }
        .glassCard()
    }

    private func load() async {
        let q = search.trimmingCharacters(in: .whitespaces)
        let query: [String: String?] = [
            "search": q.isEmpty ? nil : q, "department": dept.isEmpty ? nil : dept,
            "mentorshipAvailable": mentorsOnly ? "true" : nil, "openToReferrals": referralsOnly ? "true" : nil, "limit": "30",
        ]
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumni(query), keeping: state)
    }
}

/// A JSON value usable with `.sheet(item:)`.
struct IdentifiedJSON: Identifiable {
    let id = UUID()
    let value: JSONValue
}

private struct AlumniJobsTab: View {
    let canPost: Bool
    @Environment(AppModel.self) private var app
    @State private var mine = false
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            HStack(spacing: 8) {
                if canPost {
                    ChoiceChip(title: "All Open Roles", selected: !mine) { mine = false }
                    ChoiceChip(title: "Posted by Me", selected: mine) { mine = true }
                    Spacer()
                    NavigationLink(value: AppRoute("/alumni/jobs/new")) { Label("Post Job", systemImage: "plus") }.font(.footnote.weight(.semibold))
                } else {
                    Text("Verified job postings and campus referrals").font(.caption).foregroundStyle(Theme.textSecondary)
                }
            }
            JSONStateView(state: state, retry: load) { d in
                let items = d["items"].list
                if items.isEmpty { EmptyCard(systemImage: "briefcase", title: "No Jobs Found", message: "No open job listings right now. Check back soon!") }
                ForEach(Array(items.enumerated()), id: \.offset) { _, j in
                    NavigationLink(value: AppRoute("/alumni/jobs/\(j.id ?? "")")) {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(j["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Text(j["company"].str ?? "").font(.caption).foregroundStyle(Theme.textPrimary)
                                }
                                Spacer()
                                StatusPill(text: AlumniRules.pretty(j["type"].str), color: Theme.primary)
                            }
                            FlowLayout(spacing: 12) {
                                Label("\(j["location"].str ?? "") (\(AlumniRules.pretty(j["workMode"].str)))", systemImage: "mappin")
                                if !j["deadline"].isNull { Label("Closes \(Fmt.date(j["deadline"], "MMM d"))", systemImage: "calendar") }
                            }
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                            CardFooter {
                                Text("Posted by \(j["postedBy"]["name"].text ?? "Alumnus")").font(.caption).foregroundStyle(Theme.textSecondary)
                                Spacer()
                                Text("View details →").font(.caption.weight(.bold)).foregroundStyle(Theme.primary)
                            }
                        }
                        .glassCard()
                    }
                    .buttonStyle(.pressable)
                }
            }
        }
        .task(id: mine) { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniJobs(mine ? ["mine": "true"] : [:]), keeping: state)
    }
}

private struct AlumniEventsTab: View {
    let canPropose: Bool
    @Environment(AppModel.self) private var app
    @State private var when = "upcoming"
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            HStack(spacing: 8) {
                SegmentedChoice(options: [(value: "upcoming", label: "Upcoming"), (value: "mine", label: "My RSVPs"), (value: "past", label: "Past")], selection: $when)
                if canPropose {
                    NavigationLink(value: AppRoute("/alumni/events/new")) { Label("Host", systemImage: "plus") }.font(.footnote.weight(.semibold))
                }
            }
            JSONStateView(state: state, retry: load) { d in
                let items = d["items"].list
                if items.isEmpty { EmptyCard(systemImage: "calendar", title: "No Events Found", message: "No alumni reunions or sessions in this category.") }
                ForEach(Array(items.enumerated()), id: \.offset) { _, e in
                    NavigationLink(value: AppRoute("/alumni/events/\(e.id ?? "")")) {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(e["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Text(Fmt.date(e["startsAt"], "EEE, MMM d, yyyy · h:mm a")).font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                                Spacer()
                                StatusPill(text: AlumniRules.pretty(e["type"].str), color: Theme.info)
                            }
                            Label(e["mode"].str == "virtual" ? "Virtual (Meeting link upon RSVP)" : (e["venue"].text ?? "Campus"), systemImage: "mappin")
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                            CardFooter {
                                Text("\(e["attendeeCount"].int ?? 0) attending \(e["capacity"].text.map { "/ \($0) max" } ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
                                Spacer()
                                Text(e["userRsvp"].truthy ? "Registered ✓" : "RSVP →").font(.caption.weight(.bold)).foregroundStyle(Theme.primary)
                            }
                        }
                        .glassCard()
                    }
                    .buttonStyle(.pressable)
                }
            }
        }
        .task(id: when) { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniEvents(["when": when]), keeping: state)
    }
}

private struct AlumniChaptersTab: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        JSONStateView(state: state, retry: load) { d in
            let items = d.list
            if items.isEmpty { EmptyCard(systemImage: "person.3", title: "No Chapters Yet", message: "Regional and departmental chapters will appear here.") }
            ForEach(Array(items.enumerated()), id: \.offset) { _, c in
                NavigationLink(value: AppRoute("/alumni/chapters/\(c["slug"].str ?? "")")) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(c["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                                Text("\((c["type"].str ?? "").uppercased()) CHAPTER").font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                            Spacer()
                            StatusPill(text: "\(c["memberCount"].int ?? 0) members", color: Theme.primary)
                        }
                        if let desc = c["description"].text { Text(desc).font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(2).multilineTextAlignment(.leading) }
                        CardFooter {
                            let member = c["isMember"].bool
                            Text(member ? "Joined Community ✓" : "View Community Wall").font(.caption.weight(.bold)).foregroundStyle(member ? Theme.success : Theme.textSecondary)
                            Spacer()
                            Text("Open →").font(.caption.weight(.bold)).foregroundStyle(Theme.primary)
                        }
                    }
                    .glassCard()
                }
                .buttonStyle(.pressable)
            }
        }
        .task { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.chapters(), keeping: state)
    }
}

private struct AlumniMentorshipTab: View {
    let isStudent: Bool
    let isAlumni: Bool
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            HStack(spacing: 10) {
                NavigationLink(value: AppRoute("/alumni/sessions")) { quickCard("calendar", "Sessions", "Scheduled 1-on-1s") }.buttonStyle(.pressable)
                if isStudent {
                    NavigationLink(value: AppRoute("/alumni/sessions/book")) { quickCard("sparkles", "Book Slot", "Choose a mentor slot") }.buttonStyle(.pressable)
                }
            }
            SectionHeader(title: "Mentorship Connections")
            JSONStateView(state: state, retry: load) { d in
                let requests = d["items"].list
                if requests.isEmpty {
                    EmptyCard(systemImage: "person.3", title: "No Mentorship Requests",
                              message: isStudent ? "Find an alumnus in the Directory and request 1-on-1 mentorship." : "Students will reach out to you for mentorship guidance.")
                }
                ForEach(Array(requests.enumerated()), id: \.offset) { _, r in row(r) }
            }
        }
        .task { await load() }
        .dialogs(alert: $alert)
    }

    private func quickCard(_ icon: String, _ title: String, _ hint: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: icon).font(.title2).foregroundStyle(Theme.primary).accessibilityHidden(true)
            Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
            Text(hint).font(.caption).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .glassCard()
    }

    private func row(_ r: JSONValue) -> some View {
        let counterpart = isStudent ? r["alumni"] : r["student"]
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                AvatarView(name: counterpart["name"].str, url: app.assetURL(counterpart["avatar"].str), size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(counterpart["name"].text ?? "User").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(r["domain"].text.map(AlumniRules.pretty) ?? "General").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                StatusBadge(status: r["status"].str)
            }
            if let m = r["message"].text {
                Text("“\(m)”").font(.caption).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            if isAlumni && r["status"].str == "pending" {
                HStack(spacing: 10) {
                    Button("Accept") { Task { await respond(r, "accepted") } }.buttonStyle(.primary)
                    Button("Decline") { Task { await respond(r, "declined") } }.buttonStyle(.secondaryGlass)
                }
                .disabled(busy)
            }
            if r["status"].str == "accepted" && isStudent {
                NavigationLink(value: AppRoute("/alumni/sessions/book?mentor=\(r["alumni"].id ?? "")")) { Text("Book 1-on-1 Session") }
                    .buttonStyle(.primary)
            }
        }
        .glassCard()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.mentorshipRequests(), keeping: state)
    }

    private func respond(_ r: JSONValue, _ status: String) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.respondMentorshipRequest(id: r.id ?? "", ["status": .string(status)])) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not respond", message: f.message) }
        }
    }
}

private struct AlumniMyProfileTab: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var company = ""
    @State private var designation = ""
    @State private var location = ""
    @State private var gradYear = ""
    @State private var skills = ""
    @State private var mentorship = false
    @State private var maxMentees = "3"
    @State private var referrals = false
    @State private var emailPrivacy = "mentees"
    @State private var phonePrivacy = "hidden"
    @State private var loaded = false
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let privacy = [(value: "public", label: "Public"), (value: "mentees", label: "Accepted Mentees Only"), (value: "hidden", label: "Hidden")]

    var body: some View {
        JSONStateView(state: state, retry: load) { profile in
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                VStack(spacing: 10) {
                    AvatarView(name: user.name, url: app.assetURL(user.avatar), size: 64)
                    Text(user.name).font(.headline)
                    Text("\(user.email ?? "") · \(user.department ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
                    if profile["isVerified"].bool { StatusPill(text: "Verified Alumnus", color: Theme.success) }
                    else { StatusPill(text: "Verification Pending", color: Theme.warning) }
                }
                .frame(maxWidth: .infinity)
                .card()
                VStack(alignment: .leading, spacing: 12) {
                    Text("Career Details").font(.headline)
                    FormField(label: "Current Company", text: $company, placeholder: "e.g. Google, Qualcomm")
                    FormField(label: "Job Title / Designation", text: $designation, placeholder: "e.g. Senior Software Engineer")
                    FormField(label: "Location", text: $location, placeholder: "e.g. Bengaluru, India")
                    FormField(label: "Graduation Year", text: digits($gradYear), placeholder: "e.g. 2022", maxLength: 4, keyboard: .numberPad)
                    FormField(label: "Skills (comma-separated)", text: $skills, placeholder: "React, Node.js, Python, System Design")
                }
                .card()
                VStack(alignment: .leading, spacing: 12) {
                    Text("Mentorship & Referrals").font(.headline)
                    Toggle("Available for 1-on-1 Mentorship", isOn: $mentorship).tint(Theme.primary)
                    if mentorship { FormField(label: "Maximum Active Mentees", text: digits($maxMentees), placeholder: "3", keyboard: .numberPad) }
                    Divider()
                    Toggle("Open to Job Referrals", isOn: $referrals).tint(Theme.primary)
                }
                .card()
                VStack(alignment: .leading, spacing: 12) {
                    Text("Privacy Settings").font(.headline)
                    Text("Control who can see your contact info on your public profile").font(.caption).foregroundStyle(Theme.textSecondary)
                    ChipChoice(label: "Email Visibility", options: Self.privacy, selection: $emailPrivacy)
                    ChipChoice(label: "Phone Visibility", options: Self.privacy, selection: $phonePrivacy)
                }
                .card()
                Button { Task { await save() } } label: {
                    if busy { ProgressView().tint(.white) } else { Text("Save Profile") }
                }
                .buttonStyle(.primary)
                .disabled(busy)
            }
        }
        .task { await load() }
        .dialogs(alert: $alert)
    }

    private func digits(_ b: Binding<String>) -> Binding<String> {
        Binding(get: { b.wrappedValue }, set: { b.wrappedValue = $0.filter(\.isNumber) })
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.myAlumniProfile(), keeping: state)
        // Populate from the server once.
        guard !loaded, let p = state.value else { return }
        company = p["company"].str ?? ""
        designation = p["designation"].str ?? ""
        location = p["location"].text ?? p["currentLocation"].str ?? ""
        gradYear = p["gradYear"].str ?? ""
        skills = p["skills"].strings.joined(separator: ", ")
        mentorship = p["mentorshipAvailable"].bool
        maxMentees = p["maxActiveMentees"].text ?? "3"
        referrals = p["openToReferrals"].bool
        emailPrivacy = p["privacy"]["email"].text ?? "mentees"
        phonePrivacy = p["privacy"]["phone"].text ?? "hidden"
        loaded = true
    }

    private func save() async {
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "company": .string(company.trimmingCharacters(in: .whitespaces)), "designation": .string(designation.trimmingCharacters(in: .whitespaces)),
            "currentLocation": .string(location.trimmingCharacters(in: .whitespaces)), "gradYear": Int(gradYear).map { .number(Double($0)) },
            "skills": .array(skills.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.map { .string($0) }),
            "mentorshipAvailable": .bool(mentorship), "maxActiveMentees": .number(Double(Int(maxMentees) ?? 3)), "openToReferrals": .bool(referrals),
            "privacy": ["email": .string(emailPrivacy), "phone": .string(phonePrivacy)],
        ])
        switch await app.perform(API.upsertAlumniProfile(body)) {
        case .success:
            alert = AlertMessage(title: "Profile updated successfully!")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update profile", message: f.message) }
        }
    }
}

// MARK: - Alumnus profile

struct AlumniProfileView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var state: LoadState<JSONValue> = .idle
    @State private var showRequest = false
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?

    private var isStaff: Bool { AlumniRules.managers.contains(user.role) }
    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: state, retry: load) { data in content(data) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Alumnus Profile")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert, prompt: $prompt)
    }

    @ViewBuilder private func content(_ data: JSONValue) -> some View {
        let profile = data["profile"].isNull ? data : data["profile"]
        let u = data["user"].isNull ? profile["user"] : data["user"]
        let verified = profile["isVerified"].bool
        let userId = u.id ?? id
        VStack(spacing: 10) {
            AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 72)
            HStack(spacing: 6) {
                Text(u["name"].str ?? "").font(.title3.bold())
                StatusPill(text: verified ? "Verified" : "Unverified", color: verified ? Theme.success : Theme.warning)
            }
            Text(AlumniRules.careerLine(profile, u)).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center)
            Text("\(u["department"].str ?? "") \(profile["gradYear"].text.map { "· Class of \($0)" } ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
            if let loc = profile["location"].text ?? profile["currentLocation"].text { Label(loc, systemImage: "mappin").font(.caption).foregroundStyle(Theme.textSecondary) }
            HStack(spacing: 8) {
                if profile["mentorshipAvailable"].bool { StatusPill(text: "Mentorship Available", color: Theme.primary) }
                if profile["openToReferrals"].bool { StatusPill(text: "Open to Referrals", color: Theme.info) }
            }
        }
        .frame(maxWidth: .infinity)
        .card()
        if isStaff && !verified {
            VStack(alignment: .leading, spacing: 10) {
                Callout(text: "This alumnus profile is pending verification. Confirm their degree and credentials before approving.",
                        title: "Verification Required", systemImage: "checkmark.shield", color: Theme.warning)
                HStack(spacing: 10) {
                    Button("Verify Profile") { Task { await verify(profile) } }.buttonStyle(.primary)
                    Button("Reject", role: .destructive) {
                        prompt = TextPrompt(title: "Reject Alumni Profile", message: "Please explain why this profile cannot be verified (min 5 chars).",
                                            placeholder: "Reason for rejection", confirm: "Confirm Reject", required: true) { reason in
                            Task { await reject(profile, reason) }
                        }
                    }
                    .buttonStyle(.secondaryGlass)
                }
                .disabled(busy)
            }
            .card()
        }
        if profile["mentorshipAvailable"].bool {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label("Mentorship Offering", systemImage: "sparkles").font(.headline)
                    Spacer()
                    Text("\(profile["activeMenteeCount"].int ?? 0) / \(profile["maxActiveMentees"].int ?? 3) mentees").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                let domains = profile["domains"].strings
                if !domains.isEmpty {
                    Text("Domains of Guidance").font(Theme.Font.label)
                    FlowLayout(spacing: 6) { ForEach(domains, id: \.self) { StatusPill(text: AlumniRules.pretty($0), color: Theme.primary) } }
                }
                if isStudent {
                    switch data["mentorshipStatus"].str {
                    case "accepted":
                        StatusPill(text: "You are actively mentoring with this alumnus ✓", color: Theme.success)
                        NavigationLink(value: AppRoute("/alumni/sessions/book?mentor=\(userId)")) { Text("Book 1-on-1 Session") }.buttonStyle(.primary)
                    case "pending":
                        StatusPill(text: "Mentorship Request Pending Review", color: Theme.warning)
                    default:
                        Button("Request 1-on-1 Mentorship") { showRequest = true }.buttonStyle(.primary)
                    }
                }
            }
            .card()
            .sheet(isPresented: $showRequest) {
                MentorshipRequestSheet(mentorName: u["name"].str, alumniUserId: userId, initialDomain: profile["domains"].strings.first ?? "software_engineering") {
                    Task { await load() }
                }
            }
        }
        let skills = profile["skills"].strings
        if !skills.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text("Expertise & Skills").font(.headline)
                FlowLayout(spacing: 6) { ForEach(skills, id: \.self) { StatusPill(text: $0, color: Theme.textSecondary) } }
            }
            .card()
        }
        VStack(alignment: .leading, spacing: 12) {
            Text("Contact & Social").font(.headline)
            contactRow("envelope", "Email", u["email"].text, scheme: "mailto:")
            contactRow("phone", "Phone", u["phone"].text, scheme: "tel:")
            if let url = AlumniRules.safeURL(profile["linkedin"].text) {
                Link(destination: url) { Label("LinkedIn Profile", systemImage: "arrow.up.right.square").font(.subheadline.weight(.semibold)) }
            }
        }
        .card()
    }

    private func contactRow(_ icon: String, _ label: String, _ value: String?, scheme: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon).foregroundStyle(Theme.textSecondary).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption).foregroundStyle(Theme.textSecondary)
                if let value, let url = Self.contactURL(scheme: scheme, value) {
                    Link(value, destination: url).font(.subheadline.weight(.semibold))
                } else {
                    Text("Hidden by user privacy").font(.caption).foregroundStyle(Theme.textSecondary)
                }
            }
        }
    }

    /// A `tel:` link keeps only digits and "+"; a `mailto:` link needs one plain address
    /// (no "?", "&" or extra "@" that could add a subject, body or more recipients).
    static func contactURL(scheme: String, _ value: String) -> URL? {
        let trimmed = value.trimmingCharacters(in: .whitespaces)
        if scheme == "tel:" {
            let number = trimmed.filter { $0.isASCII && ($0.isNumber || $0 == "+") }
            return number.count >= 3 ? URL(string: "tel:" + number) : nil
        }
        guard trimmed.range(of: #"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$"#, options: .regularExpression) != nil else { return nil }
        return URL(string: "mailto:" + trimmed)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniProfile(userId: id), keeping: state)
    }

    private func verify(_ profile: JSONValue) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.verifyAlumniProfile(id: profile.id ?? "")) {
        case .success:
            alert = AlertMessage(title: "Alumni profile verified successfully!")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not verify profile", message: f.message) }
        }
    }

    private func reject(_ profile: JSONValue, _ reason: String) async {
        guard reason.count >= 5 else { alert = AlertMessage(title: "Please give a reason of at least 5 characters."); return }
        busy = true
        defer { busy = false }
        switch await app.perform(API.rejectAlumniProfile(id: profile.id ?? "", reason: reason)) {
        case .success: dismiss()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not reject profile", message: f.message) }
        }
    }
}

// MARK: - Post a job

struct PostAlumniJobView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var company = ""
    @State private var location = ""
    @State private var type = "full_time"
    @State private var workMode = "in_office"
    @State private var applyMode = "internal"
    @State private var externalUrl = ""
    @State private var daysValid = "30"
    @State private var description = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let jobTypes = [(value: "full_time", label: "Full Time"), (value: "internship", label: "Internship"), (value: "part_time", label: "Part Time"), (value: "contract", label: "Contract")]
    private static let workModes = [(value: "in_office", label: "In-Office"), (value: "hybrid", label: "Hybrid"), (value: "remote", label: "Remote")]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Share opportunities with your college community").font(.subheadline).foregroundStyle(Theme.textSecondary)
                VStack(alignment: .leading, spacing: 14) {
                    FormField(label: "Job Title *", text: $title, placeholder: "e.g. Software Engineer, Product Analyst")
                    FormField(label: "Company Name *", text: $company, placeholder: "e.g. Microsoft, Razorpay")
                    FormField(label: "Location *", text: $location, placeholder: "e.g. Bengaluru, Hyderabad")
                    ChipChoice(label: "Employment Type", options: Self.jobTypes, selection: $type)
                    ChipChoice(label: "Work Mode", options: Self.workModes, selection: $workMode)
                    Text("How Should Students Apply?").font(Theme.Font.label)
                    SegmentedChoice(options: [(value: "internal", label: "Campus Application"), (value: "external", label: "External Website")], selection: $applyMode)
                    if applyMode == "external" {
                        FormField(label: "Application Link (URL) *", text: $externalUrl, placeholder: "https://company.com/careers/job-123", keyboard: .URL)
                    }
                    FormField(label: "Deadline (Days from today)", text: Binding(get: { daysValid }, set: { daysValid = $0.filter(\.isNumber) }),
                              placeholder: "30", maxLength: 3, keyboard: .numberPad)
                    FormField(label: "Job Description & Requirements *", text: $description,
                              placeholder: "Describe the role, responsibilities, team, and required qualifications...", multiline: true)
                    Button { Task { await submit() } } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Publish Job") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy)
                }
                .card()
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Post a Job")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .dialogs(alert: $alert)
    }

    private func submit() async {
        let t = { (s: String) in s.trimmingCharacters(in: .whitespacesAndNewlines) }
        if t(title).isEmpty || t(company).isEmpty || t(location).isEmpty || t(description).count < 20 {
            alert = AlertMessage(title: "Please fill all required fields (description must be at least 20 characters).")
            return
        }
        if applyMode == "external" && !t(externalUrl).hasPrefix("http") {
            alert = AlertMessage(title: "Please provide a valid URL starting with http:// or https://")
            return
        }
        let days = Int(daysValid).flatMap { $0 > 0 ? $0 : nil } ?? 30
        let deadline = VEXONJSON.formatISO(Date().addingTimeInterval(Double(days) * 86_400))
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "title": .string(t(title)), "company": .string(t(company)), "location": .string(t(location)), "type": .string(type), "workMode": .string(workMode),
            "applyMode": .string(applyMode), "externalUrl": applyMode == "external" ? .string(t(externalUrl)) : nil,
            "deadline": .string(deadline), "description": .string(t(description)),
        ])
        switch await app.perform(API.createAlumniJob(body)) {
        case .success: dismiss()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not post job", message: f.message) }
        }
    }
}
