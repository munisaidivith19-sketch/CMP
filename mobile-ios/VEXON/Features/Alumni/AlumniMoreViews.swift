import SwiftUI
import VEXONKit

// Alumni detail screens (mobile-kotlin screens/AlumniMore.kt): job detail with
// applications, hosting an event, event detail with RSVP and check-in, mentorship
// sessions and booking, chapter walls with posts and comments, and the staff-only
// analytics and verification queue.

/// Avatar + name + subtitle that opens the alumnus profile.
private struct PersonChip: View {
    let person: JSONValue
    let fallbackName: String
    let subtitle: String
    @Environment(AppModel.self) private var app

    var body: some View {
        NavigationLink(value: AppRoute("/alumni/\(person.id ?? "")")) {
            HStack(spacing: 10) {
                AvatarView(name: person["name"].str, url: app.assetURL(person["avatar"].str), size: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(person["name"].text ?? fallbackName).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                    Text(subtitle).font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(person.id == nil)
        .accessibilityElement(children: .combine)
    }
}

/// Shared load-and-act plumbing for the detail screens below.
private struct DetailScaffold<Content: View>: View {
    let title: String
    let state: LoadState<JSONValue>
    let load: () async -> Void
    @ViewBuilder let content: (JSONValue) -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: state, retry: load) { content($0) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
    }
}

// MARK: - Job detail

struct AlumniJobDetailView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var myApps: [JSONValue] = []
    @State private var apps: [JSONValue] = []
    @State private var showApply = false
    @State private var coverNote = ""
    @State private var askReferral = false
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let appStatuses = ["pending", "referred", "shortlisted", "rejected", "hired"]
    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }

    private func canManage(_ j: JSONValue) -> Bool { j["postedBy"].id == user.id || AlumniRules.managers.contains(user.role) }

    var body: some View {
        DetailScaffold(title: state.value?["company"].str ?? "Job Opportunity", state: state, load: load) { j in content(j) }
            .task { await load() }
            .dialogs(alert: $alert)
            .sheet(isPresented: $showApply) { applySheet }
    }

    @ViewBuilder private func content(_ j: JSONValue) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(j["title"].str ?? "").font(.title3.bold())
                    Text(j["company"].str ?? "").font(.subheadline.weight(.semibold))
                }
                Spacer()
                let st = j["status"].text ?? "open"
                StatusPill(text: Fmt.label(st), color: st == "open" ? Theme.success : Theme.textSecondary)
            }
            FlowLayout(spacing: 12) {
                Label(AlumniRules.pretty(j["type"].str), systemImage: "briefcase")
                Label("\(j["location"].str ?? "") (\(AlumniRules.pretty(j["workMode"].str)))", systemImage: "mappin")
                if !j["deadline"].isNull { Label("Deadline: \(Fmt.date(j["deadline"], "MMM d, yyyy"))", systemImage: "calendar") }
            }
            .font(.caption).foregroundStyle(Theme.textSecondary)
            PersonChip(person: j["postedBy"], fallbackName: "Alumnus", subtitle: "\(j["postedBy"]["designation"].text ?? "Verified Alumnus") · Tap to view profile")
        }
        .card()
        VStack(alignment: .leading, spacing: 8) {
            Text("Job Description").font(.headline)
            Text(j["description"].str ?? "").font(.subheadline)
        }
        .card()
        if isStudent {
            let myApp = myApps.first { $0["job"].id == id }
            VStack(alignment: .leading, spacing: 10) {
                Text("Application Status").font(.headline)
                if let myApp {
                    HStack { Text("Current Status:"); Spacer(); StatusBadge(status: myApp["status"].str) }
                    if myApp["referralRequested"].bool { StatusPill(text: "Referral Requested", color: Theme.primary) }
                    if myApp["status"].str == "pending" {
                        Button("Withdraw Application") { Task { await act(API.withdrawJobApplication(id: myApp.id ?? ""), done: "Application withdrawn", fail: "Could not withdraw application") } }
                            .buttonStyle(.secondaryGlass).disabled(busy)
                    }
                } else if j["applyMode"].str == "external", let url = AlumniRules.safeURL(j["externalUrl"].text) {
                    Link(destination: url) { Label("Apply on Company Website", systemImage: "arrow.up.right.square") }.buttonStyle(.primary)
                } else {
                    Button("Apply for this Role") { showApply = true }.buttonStyle(.primary)
                }
            }
            .card()
        }
        if canManage(j) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("Manage Job (\(j["applicantCount"].int ?? apps.count) Applicants)").font(.headline)
                    Spacer()
                    if j["status"].str == "open" {
                        Button("Close") { Task { await act(API.closeAlumniJob(id: id), done: nil, fail: "Could not close job") } }.font(.footnote.weight(.semibold))
                    } else {
                        Button("Reopen") { Task { await act(API.reopenAlumniJob(id: id), done: nil, fail: "Could not reopen job") } }.font(.footnote.weight(.semibold))
                    }
                }
                if apps.isEmpty { Text("No candidate applications yet.").font(.caption).foregroundStyle(Theme.textSecondary) }
                ForEach(Array(apps.enumerated()), id: \.offset) { _, a in
                    let cand = a["student"]
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 10) {
                            AvatarView(name: cand["name"].str, url: app.assetURL(cand["avatar"].str), size: 40)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(cand["name"].text ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                                Text("\(cand["department"].str ?? "") · \(cand["rollNo"].text ?? cand["email"].str ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                            Spacer()
                            StatusBadge(status: a["status"].str)
                        }
                        if let note = a["note"].text { Text("“\(note)”").font(.caption) }
                        Text("Update Status").font(Theme.Font.label)
                        FlowLayout(spacing: 6) {
                            ForEach(Self.appStatuses, id: \.self) { st in
                                ChoiceChip(title: Fmt.label(st), selected: a["status"].str == st) {
                                    Task { await act(API.updateJobApplication(id: a.id ?? "", ["status": .string(st)]), done: nil, fail: "Could not update status") }
                                }
                            }
                        }
                        .disabled(busy)
                    }
                    .padding(12)
                    .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
            }
            .card()
        }
    }

    private var applySheet: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    FormField(label: "Cover Note / Why you're a fit", text: $coverNote,
                              placeholder: "Introduce yourself, your relevant coursework or projects, and why you're interested...", multiline: true)
                    Toggle("Request Alumnus Referral", isOn: $askReferral).tint(Theme.primary)
                    Button {
                        Task {
                            let body = JSONValue.obj(["note": .string(coverNote.trimmingCharacters(in: .whitespacesAndNewlines)), "referralRequested": .bool(askReferral)])
                            if await act(API.applyToAlumniJob(id: id, body), done: "Application submitted successfully!", fail: "Could not submit application") {
                                showApply = false
                                coverNote = ""
                            }
                        }
                    } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Submit Application") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy)
                }
                .padding()
            }
            .navigationTitle("Apply for \(state.value?["title"].str ?? "")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showApply = false } } }
        }
        .glassSheet()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniJob(id: id), keeping: state)
        if isStudent, let r = try? await app.client.send(API.myJobApplications()) { myApps = r.list }
        if let j = state.value, canManage(j), let r = try? await app.client.send(API.alumniJobApplications(id: id)) { apps = r.list }
    }

    @discardableResult
    private func act(_ endpoint: Endpoint<JSONValue>, done: String?, fail: String) async -> Bool {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success:
            if let done { alert = AlertMessage(title: done) }
            await load()
            return true
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: fail, message: f.message) }
            return false
        }
    }
}

// MARK: - Host an event

struct HostAlumniEventView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var type = "webinar"
    @State private var mode = "virtual"
    @State private var venue = ""
    @State private var link = ""
    @State private var startsAt = Calendar.current.date(bySettingHour: 18, minute: 0, second: 0,
                                                        of: Calendar.current.date(byAdding: .day, value: 7, to: Date()) ?? Date()) ?? Date()
    @State private var duration = "1"
    @State private var capacity = "50"
    @State private var description = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let types = [(value: "webinar", label: "Webinar"), (value: "workshop", label: "Workshop"), (value: "reunion", label: "Reunion"),
                                (value: "networking", label: "Networking"), (value: "talk", label: "Guest Talk")]
    private static let modes = [(value: "virtual", label: "Online Virtual"), (value: "in_person", label: "On Campus"), (value: "hybrid", label: "Hybrid")]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Organize a reunion, guest lecture, or workshop").font(.subheadline).foregroundStyle(Theme.textSecondary)
                VStack(alignment: .leading, spacing: 14) {
                    FormField(label: "Event Title *", text: $title, placeholder: "e.g. Masterclass on System Design & Microservices")
                    ChipChoice(label: "Event Category", options: Self.types, selection: $type)
                    ChipChoice(label: "Session Format", options: Self.modes, selection: $mode)
                    if mode != "virtual" { FormField(label: "Campus Venue *", text: $venue, placeholder: "e.g. Mechanical Seminar Hall, Campus Audi") }
                    if mode != "in_person" { FormField(label: "Virtual Video Link", text: $link, placeholder: "https://meet.google.com/xyz or Zoom link", keyboard: .URL) }
                    DatePicker("Starts", selection: $startsAt, in: Date()...)
                    FormField(label: "Duration (Hours)", text: Binding(get: { duration }, set: { duration = $0.filter { $0.isNumber || $0 == "." } }),
                              placeholder: "1", maxLength: 4, keyboard: .decimalPad)
                    FormField(label: "Maximum Capacity (Seats)", text: Binding(get: { capacity }, set: { capacity = $0.filter(\.isNumber) }),
                              placeholder: "50", maxLength: 5, keyboard: .numberPad)
                    FormField(label: "Event Agenda & Description *", text: $description,
                              placeholder: "Describe topics covered, guest speakers, prerequisites, and who should attend...", multiline: true)
                    Button { Task { await submit() } } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Create Event") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy)
                }
                .card()
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Host Alumni Event")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .dialogs(alert: $alert)
    }

    private func submit() async {
        let t = { (s: String) in s.trimmingCharacters(in: .whitespacesAndNewlines) }
        if t(title).isEmpty || t(description).count < 20 {
            alert = AlertMessage(title: "Please fill in a title and a detailed description (at least 20 characters).")
            return
        }
        if mode == "virtual" && !t(link).isEmpty && !t(link).hasPrefix("http") {
            alert = AlertMessage(title: "Please enter a valid video meeting URL starting with http:// or https://")
            return
        }
        let hours = Double(duration).flatMap { $0 > 0 ? $0 : nil } ?? 1
        let end = startsAt.addingTimeInterval(hours * 3600)
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "title": .string(t(title)), "type": .string(type), "mode": .string(mode),
            "venue": mode != "virtual" ? .string(t(venue).isEmpty ? "College Auditorium" : t(venue)) : nil,
            "meetingLink": mode != "in_person" && !t(link).isEmpty ? .string(t(link)) : nil,
            "startsAt": .string(VEXONJSON.formatISO(startsAt)), "endsAt": .string(VEXONJSON.formatISO(end)),
            "capacity": Int(capacity).map { .number(Double($0)) }, "description": .string(t(description)),
        ])
        switch await app.perform(API.createAlumniEvent(body)) {
        case .success: dismiss()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not schedule event", message: f.message) }
        }
    }
}

// MARK: - Event detail

struct AlumniEventDetailView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var attendees: [JSONValue] = []
    @State private var busy = false
    @State private var alert: AlertMessage?

    private func canManage(_ e: JSONValue) -> Bool { e["organizer"].id == user.id || AlumniRules.managers.contains(user.role) }

    var body: some View {
        DetailScaffold(title: (state.value?["type"].str ?? "Alumni Event").uppercased(), state: state, load: load) { e in content(e) }
            .task { await load() }
            .dialogs(alert: $alert)
    }

    @ViewBuilder private func content(_ e: JSONValue) -> some View {
        let registered = e["userRsvp"].truthy
        let capacity = e["capacity"].int ?? 0
        let count = e["attendeeCount"].int ?? 0
        let full = capacity > 0 && count >= capacity
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(e["title"].str ?? "").font(.title3.bold())
                    Text(Fmt.date(e["startsAt"], "EEEE, MMMM d, yyyy")).font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                StatusPill(text: AlumniRules.pretty(e["type"].str), color: Theme.primary)
            }
            Label("\(Fmt.date(e["startsAt"], "h:mm a")) – \(Fmt.date(e["endsAt"], "h:mm a"))", systemImage: "calendar").font(.subheadline.weight(.semibold))
            Label(e["mode"].str == "virtual" ? "Online Video Session" : (e["venue"].text ?? "Campus Venue"), systemImage: e["mode"].str == "virtual" ? "video" : "mappin")
                .font(.subheadline)
            // The meeting link is only for registered attendees and the organizers.
            if registered || canManage(e), let url = AlumniRules.safeURL(e["meetingLink"].text) {
                Link(destination: url) { Label("Join Video Meeting", systemImage: "arrow.up.right.square") }.buttonStyle(.secondaryGlass)
            }
            if capacity > 0 {
                HStack { Text("Attendance Capacity").font(.caption); Spacer(); Text("\(count) / \(capacity) seats taken").font(.caption.weight(.bold)) }
                PercentBar(percent: Double(count) / Double(capacity) * 100)
            }
            if !e["organizer"].isNull {
                PersonChip(person: e["organizer"], fallbackName: "Organizer", subtitle: "\(e["organizer"]["designation"].text ?? "Host") · Tap for profile")
            }
        }
        .card()
        VStack(alignment: .leading, spacing: 8) {
            Text("About this Event").font(.headline)
            Text(e["description"].str ?? "").font(.subheadline)
        }
        .card()
        VStack(alignment: .leading, spacing: 12) {
            Text("RSVP & Participation").font(.headline)
            if registered {
                HStack { Text("Your Status:"); Spacer(); StatusBadge(status: e["userRsvp"]["status"].text ?? "registered") }
                Button("Cancel RSVP") { Task { await act(API.cancelAlumniRsvp(id: id), fail: "Could not cancel RSVP") } }.buttonStyle(.secondaryGlass)
            } else {
                Button(full ? "Join Waitlist" : "RSVP for Event") { Task { await act(API.rsvpAlumniEvent(id: id), fail: "Could not RSVP for event") } }.buttonStyle(.primary)
            }
        }
        .disabled(busy)
        .card()
        if canManage(e) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Attendee Roster (\(attendees.count))").font(.headline)
                if attendees.isEmpty { Text("No RSVPs yet.").font(.caption).foregroundStyle(Theme.textSecondary) }
                ForEach(Array(attendees.enumerated()), id: \.offset) { _, att in
                    let u = att["user"]
                    HStack(spacing: 10) {
                        AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 38)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(u["name"].text ?? "Attendee").font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text("\(u["department"].str ?? "") · \(att["status"].str ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        Spacer()
                        if att["status"].str == "attended" {
                            StatusPill(text: "Attended ✓", color: Theme.success)
                        } else {
                            Button("Check In") { Task { await act(API.checkInAlumniAttendee(id: id, userId: u.id ?? ""), fail: "Could not check in attendee") } }
                                .font(.footnote.weight(.semibold)).disabled(busy)
                        }
                    }
                    .padding(10)
                    .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
            }
            .card()
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniEvent(id: id), keeping: state)
        if let e = state.value, canManage(e), let r = try? await app.client.send(API.alumniEventAttendees(id: id)) { attendees = r.list }
    }

    private func act(_ endpoint: Endpoint<JSONValue>, fail: String) async {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: fail, message: f.message) }
        }
    }
}

// MARK: - Mentorship sessions

struct MentorshipSessionsView: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var scope = "upcoming"
    @State private var state: LoadState<JSONValue> = .idle
    @State private var editing: JSONValue?
    @State private var shared = ""
    @State private var privateNotes = ""
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }
    private var isAlumni: Bool { user.role == .alumni }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("1-on-1 Guidance, reviews and career advice").font(.subheadline).foregroundStyle(Theme.textSecondary)
                SegmentedChoice(options: [(value: "upcoming", label: "Upcoming"), (value: "past", label: "Past Sessions")], selection: $scope)
                JSONStateView(state: state, retry: load) { d in
                    let sessions = d.object == nil ? d.list : (d["sessions"].isNull ? d["items"] : d["sessions"]).list
                    if sessions.isEmpty {
                        EmptyCard(systemImage: "calendar", title: "No Sessions Found",
                                  message: scope == "upcoming" ? "No upcoming mentorship appointments scheduled." : "No past mentorship records found.")
                    }
                    ForEach(Array(sessions.enumerated()), id: \.offset) { _, s in card(s) }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Mentorship Sessions")
        .toolbar {
            if isStudent {
                ToolbarItem(placement: .primaryAction) { NavigationLink(value: AppRoute("/alumni/sessions/book")) { Label("Book", systemImage: "plus") } }
            }
        }
        .refreshable { await load() }
        .task(id: scope) { await load() }
        .dialogs(alert: $alert, confirm: $confirm)
        .sheet(item: Binding(get: { editing.map { IdentifiedJSON(value: $0) } }, set: { editing = $0?.value })) { s in notesSheet(s.value) }
    }

    private func card(_ s: JSONValue) -> some View {
        let counterpart = isStudent ? s["mentor"] : s["student"]
        let scheduled = s["status"].str == "scheduled"
        let slot = s["slot"]
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                AvatarView(name: counterpart["name"].str, url: app.assetURL(counterpart["avatar"].str), size: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text(counterpart["name"].text ?? "Counterpart").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(isStudent ? (counterpart["designation"].text ?? "Alumnus Mentor") : (counterpart["department"].text ?? "Student Mentee"))
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                StatusBadge(status: s["status"].str)
            }
            VStack(alignment: .leading, spacing: 4) {
                Label(Fmt.date(slot["startsAt"].isNull ? s["createdAt"] : slot["startsAt"], "EEEE, MMM d · h:mm a"), systemImage: "clock")
                    .font(.subheadline.weight(.semibold))
                Text("Duration: \(slot["durationMin"].int ?? 30) minutes · Mode: \(slot["mode"].text ?? "virtual")").font(.caption).foregroundStyle(Theme.textSecondary)
            }
            .padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            if let agenda = s["agenda"].text { Text("Agenda: \(agenda)").font(.caption) }
            if scheduled, let url = AlumniRules.safeURL(slot["meetingLink"].text) {
                Link(destination: url) { Label("Join Video Meeting", systemImage: "arrow.up.right.square") }.font(.footnote.weight(.semibold))
            }
            if let notes = s["sharedNotes"].text {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Session Notes").font(Theme.Font.label)
                    Text(notes).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(3)
                }
            }
            Divider()
            HStack(spacing: 8) {
                Button("Notes", systemImage: "doc.text") {
                    shared = s["sharedNotes"].str ?? ""
                    privateNotes = s["alumniPrivateNotes"].str ?? ""
                    editing = s
                }
                .buttonStyle(.secondaryGlass)
                if scheduled {
                    Button("Cancel") {
                        confirm = ConfirmPrompt(title: "Cancel this session?",
                                                message: "Cancellations less than 2 hours before the start time may affect scheduling limits.",
                                                confirm: "Cancel session", destructive: true) {
                            Task { await act(API.cancelMentorshipSession(id: s.id ?? "", reason: "Cancelled by user"), fail: "Could not cancel session") }
                        }
                    }
                    .buttonStyle(.secondaryGlass)
                }
                if scheduled && isAlumni {
                    Button("Mark Complete") { Task { await act(API.completeMentorshipSession(id: s.id ?? "", outcome: "completed"), fail: "Could not complete session") } }
                        .buttonStyle(.primary)
                }
            }
            .disabled(busy)
        }
        .glassCard()
    }

    private func notesSheet(_ s: JSONValue) -> some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    FormField(label: "Shared Meeting Notes (Visible to Mentor & Mentee)", text: $shared,
                              placeholder: "Action items, advice, recommended learning resources...", multiline: true)
                    if isAlumni {
                        FormField(label: "Private Mentor Notes (Only visible to you)", text: $privateNotes,
                                  placeholder: "Candidate strengths, private evaluation notes...", multiline: true)
                    }
                    Button {
                        Task {
                            let body = JSONValue.obj(["sharedNotes": .string(shared.trimmingCharacters(in: .whitespacesAndNewlines)),
                                                      "alumniPrivateNotes": isAlumni ? .string(privateNotes.trimmingCharacters(in: .whitespacesAndNewlines)) : nil])
                            if await act(API.updateMentorshipSessionNotes(id: s.id ?? "", body), fail: "Could not update notes") { editing = nil }
                        }
                    } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Save Notes") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy)
                }
                .padding()
            }
            .navigationTitle("Session Notes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { editing = nil } } }
        }
        .glassSheet()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.mentorshipSessions(["scope": scope]), keeping: state)
    }

    @discardableResult
    private func act(_ endpoint: Endpoint<JSONValue>, fail: String) async -> Bool {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success:
            await load()
            return true
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: fail, message: f.message) }
            return false
        }
    }
}

// MARK: - Book a session

struct BookMentorshipSessionView: View {
    let route: AppRoute
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var requests: LoadState<JSONValue> = .idle
    @State private var selectedReqId: String?
    @State private var slots: LoadState<JSONValue> = .idle
    @State private var selectedSlot: JSONValue?
    @State private var agenda = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    private var accepted: [JSONValue] { (requests.value?["items"].list ?? []).filter { $0["status"].str == "accepted" } }

    /// The mentor from the link, else the chosen one, else the first accepted connection.
    private var activeReq: JSONValue? {
        if let r = accepted.first(where: { $0.id == selectedReqId }) { return r }
        if let m = route.q("mentor") { return accepted.first { $0["alumni"].id == m } }
        return accepted.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: requests, retry: load) { _ in
                    if accepted.isEmpty {
                        VStack(spacing: 12) {
                            Image(systemName: "person.3").font(.largeTitle).foregroundStyle(Theme.primary).accessibilityHidden(true)
                            Text("No Active Mentors Yet").font(.headline)
                            Text("You need an accepted mentorship request from an alumnus before you can schedule 1-on-1 sessions.")
                                .font(.subheadline).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
                            Button("Explore Alumni Directory") { dismiss() }.buttonStyle(.primary)
                        }
                        .frame(maxWidth: .infinity)
                        .card()
                    } else {
                        content
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Schedule 1-on-1")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .task(id: activeReq?["alumni"].id) { await loadSlots() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private var content: some View {
        Text("Select an available slot with your mentor").font(.subheadline).foregroundStyle(Theme.textSecondary)
        if accepted.count > 1 {
            Text("Choose Mentor").font(Theme.Font.label)
            FlowLayout(spacing: 6) {
                ForEach(Array(accepted.enumerated()), id: \.offset) { _, r in
                    ChoiceChip(title: r["alumni"]["name"].text ?? "Mentor", selected: activeReq?.id == r.id) { selectedReqId = r.id; selectedSlot = nil }
                }
            }
        }
        if let req = activeReq {
            HStack(spacing: 12) {
                AvatarView(name: req["alumni"]["name"].str, url: app.assetURL(req["alumni"]["avatar"].str), size: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(req["alumni"]["name"].str ?? "").font(.subheadline.weight(.semibold))
                    Text("\(req["alumni"]["designation"].text ?? "Alumnus Mentor") · \(AlumniRules.pretty(req["domain"].str))").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                StatusPill(text: "Accepted", color: Theme.success)
            }
            .glassCard()
        }
        Text("Available Open Slots").font(.headline)
        switch slots {
        case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
        case .failed(let e): Text(e.userMessage).font(.footnote).foregroundStyle(Theme.textSecondary)
        case .loaded(let d):
            let open = d["slots"].list.filter { !$0["isBooked"].bool }
            if open.isEmpty {
                EmptyCard(systemImage: "calendar", title: "No Open Slots",
                          message: "This mentor does not have open slots right now. Check back soon or message them in Campus Chat.")
            }
            ForEach(Array(open.enumerated()), id: \.offset) { _, slot in
                let selected = selectedSlot?.id == slot.id
                Button { selectedSlot = slot } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Label(Fmt.date(slot["startsAt"], "EEE, MMM d · h:mm a"), systemImage: "clock").font(.subheadline.weight(.semibold))
                                .foregroundStyle(selected ? Theme.primary : Theme.textPrimary)
                            Spacer()
                            StatusPill(text: "\(slot["durationMin"].int ?? 30) mins", color: selected ? Theme.primary : Theme.textSecondary)
                        }
                        Text("Format: \(slot["mode"].str == "virtual" ? "Online Video Call" : "In-Person Meeting")").font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    .glassCard()
                    .overlay {
                        if selected { RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.primary, lineWidth: 2) }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        if let slot = selectedSlot, let req = activeReq {
            VStack(alignment: .leading, spacing: 12) {
                Text("Session Agenda").font(.headline)
                FormField(label: "What would you like to discuss?", text: $agenda,
                          placeholder: "e.g. Resume review for frontend roles, interview prep tips...", multiline: true)
                Button { Task { await book(req, slot) } } label: {
                    if busy { ProgressView().tint(.white) } else { Text("Confirm Booking") }
                }
                .buttonStyle(.primary)
                .disabled(busy)
            }
            .card()
        }
    }

    private func load() async {
        if requests.value == nil { requests = .loading }
        requests = await app.fetch(API.mentorshipRequests(), keeping: requests)
    }

    private func loadSlots() async {
        guard let mentor = activeReq?["alumni"].id else { slots = .idle; return }
        slots = .loading
        slots = await app.fetch(API.mentorshipSlots(["alumni": mentor]))
    }

    private func book(_ req: JSONValue, _ slot: JSONValue) async {
        busy = true
        defer { busy = false }
        let a = agenda.trimmingCharacters(in: .whitespacesAndNewlines)
        let body = JSONValue.obj(["request": JSONValue(req.id), "slot": JSONValue(slot.id),
                                  "agenda": .string(a.isEmpty ? "General career guidance and mentorship" : a)])
        switch await app.perform(API.bookMentorshipSession(body)) {
        case .success:
            dismiss()
            nav.push("/alumni/sessions")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not book session", message: f.message) }
        }
    }
}

// MARK: - Chapter wall

struct ChapterWallView: View {
    let slug: String
    let user: User
    @Environment(AppModel.self) private var app
    @State private var chapter: LoadState<JSONValue> = .idle
    @State private var posts: LoadState<JSONValue> = .idle
    @State private var text = ""
    @State private var commentsFor: JSONValue?
    @State private var busy = false
    @State private var alert: AlertMessage?

    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: chapter, retry: load) { c in content(c) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(chapter.value?["name"].str ?? "Chapter Wall")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert)
        .sheet(item: Binding(get: { commentsFor.map { IdentifiedJSON(value: $0) } }, set: { commentsFor = $0?.value })) { p in
            ChapterCommentsSheet(post: p.value)
        }
    }

    @ViewBuilder private func content(_ c: JSONValue) -> some View {
        let member = c["isMember"].bool
        let canPost = !isStudent && (member || AlumniRules.managers.contains(user.role))
        Text("\((c["type"].str ?? "").uppercased()) CHAPTER · \(c["memberCount"].int ?? 0) Members").font(.caption).foregroundStyle(Theme.textSecondary)
        if c["description"].text != nil || !isStudent {
            VStack(alignment: .leading, spacing: 8) {
                if let d = c["description"].text { Text(d).font(.subheadline).foregroundStyle(Theme.textSecondary) }
                if !isStudent {
                    HStack {
                        Spacer()
                        Button(member ? "Leave Chapter" : "Join Chapter") {
                            Task { await act(member ? API.leaveChapter(slug: slug) : API.joinChapter(slug: slug), fail: "Could not update membership") }
                        }
                        .buttonStyle(.secondaryGlass)
                        .disabled(busy)
                    }
                }
            }
            .card()
        }
        if canPost {
            VStack(alignment: .leading, spacing: 8) {
                FormField(label: "New post", text: $text, placeholder: "Share an update or question with the chapter...", multiline: true)
                HStack {
                    Spacer()
                    Button("Post") {
                        Task {
                            if await act(API.createChapterPost(slug: slug, ["body": .string(text.trimmingCharacters(in: .whitespacesAndNewlines))]), fail: "Could not create post") { text = "" }
                        }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .card()
        }
        JSONStateView(state: posts, retry: load) { d in
            let list = d["items"].list
            if list.isEmpty { EmptyCard(systemImage: "bubble.left", title: "No Posts Yet", message: "Be the first to share an update or question in this chapter.") }
            ForEach(Array(list.enumerated()), id: \.offset) { _, p in postCard(p) }
        }
    }

    private func postCard(_ p: JSONValue) -> some View {
        let author = p["author"]
        let liked = p["hasLiked"].bool
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                AvatarView(name: author["name"].str, url: app.assetURL(author["avatar"].str), size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    Text(author["name"].text ?? "Alumnus").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(author["department"].text ?? author["role"].str ?? "") · \(Fmt.timeAgo(p["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                if p["pinned"].bool { StatusPill(text: "Pinned", color: Theme.primary) }
            }
            Text(p["body"].str ?? "").font(.subheadline)
            Divider()
            HStack(spacing: 16) {
                Button { Task { await act(API.likeChapterPost(id: p.id ?? ""), fail: nil) } } label: {
                    Label("\(p["likesCount"].int ?? 0)", systemImage: liked ? "heart.fill" : "heart").foregroundStyle(liked ? Theme.danger : Theme.textSecondary)
                }
                .accessibilityLabel(liked ? "Unlike" : "Like")
                Button { commentsFor = p } label: {
                    Label("\(p["commentsCount"].int ?? 0) Comments", systemImage: "bubble.left").foregroundStyle(Theme.textSecondary)
                }
            }
            .font(.footnote)
            .buttonStyle(.plain)
        }
        .glassCard()
    }

    private func load() async {
        if chapter.value == nil { chapter = .loading }
        chapter = await app.fetch(API.chapter(slug: slug), keeping: chapter)
        if posts.value == nil { posts = .loading }
        posts = await app.fetch(API.chapterPosts(slug: slug), keeping: posts)
    }

    @discardableResult
    private func act(_ endpoint: Endpoint<JSONValue>, fail: String?) async -> Bool {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success:
            await load()
            return true
        case .failure(let f):
            if let fail, !f.isCancelled { alert = AlertMessage(title: fail, message: f.message) }
            return false
        }
    }
}

private struct ChapterCommentsSheet: View {
    let post: JSONValue
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var state: LoadState<JSONValue> = .idle
    @State private var text = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    JSONStateView(state: state, retry: load) { d in
                        let comments = d.list
                        if comments.isEmpty {
                            Text("No comments yet. Start the conversation!").font(.footnote).foregroundStyle(Theme.textSecondary).frame(maxWidth: .infinity).padding(.vertical, 20)
                        }
                        ForEach(Array(comments.enumerated()), id: \.offset) { _, c in
                            HStack(alignment: .top, spacing: 8) {
                                AvatarView(name: c["author"]["name"].str, url: app.assetURL(c["author"]["avatar"].str), size: 32)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(c["author"]["name"].text ?? "User").font(.footnote.weight(.semibold))
                                    Text(c["body"].str ?? "").font(.footnote)
                                }
                                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                                .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
                .padding()
            }
            .safeAreaInset(edge: .bottom) {
                HStack(spacing: 8) {
                    TextField("Write a comment...", text: $text)
                        .padding(.horizontal, 14).frame(minHeight: 44)
                        .background(GlassTokens.well, in: Capsule())
                    Button("Send") { Task { await send() } }
                        .font(.subheadline.weight(.semibold))
                        .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding()
                .background(.bar)
            }
            .navigationTitle("Comments")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
            .task { await load() }
            .dialogs(alert: $alert)
        }
        .glassSheet()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.chapterPostComments(postId: post.id ?? ""), keeping: state)
    }

    private func send() async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.addChapterPostComment(postId: post.id ?? "", body: text.trimmingCharacters(in: .whitespacesAndNewlines))) {
        case .success:
            text = ""
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not post comment", message: f.message) }
        }
    }
}

// MARK: - Admin: analytics

struct AlumniAnalyticsView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        DetailScaffold(title: "Alumni Analytics", state: state, load: load) { d in content(d) }
            .task { await load() }
    }

    @ViewBuilder private func content(_ data: JSONValue) -> some View {
        let totals = data["totals"], mentorship = data["mentorship"], jobs = data["jobs"], events = data["events"], chapters = data["chapters"]
        Text("Program engagement & community KPI dashboard").font(.subheadline).foregroundStyle(Theme.textSecondary)
        TileGrid {
            StatTile(systemImage: "graduationcap", label: "Total Alumni", value: Fmt.num(totals["alumni"]))
            StatTile(systemImage: "checkmark.seal", label: "Verified", value: Fmt.num(totals["verified"]), color: Theme.success)
            StatTile(systemImage: "sparkles", label: "Active Mentors", value: Fmt.num(totals["mentors"]), color: Theme.info)
            StatTile(systemImage: "briefcase", label: "Open Jobs", value: Fmt.num(jobs["openJobs"]), color: Theme.warning)
        }
        VStack(alignment: .leading, spacing: 12) {
            Text("Mentorship Program").font(.headline)
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(mentorship["totalRequests"].int ?? 0) Total Requests").font(.subheadline.weight(.semibold))
                    Text("\(mentorship["acceptedRequests"].int ?? 0) Accepted · \(mentorship["completedRequests"].int ?? 0) Completed").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                VStack(alignment: .trailing) {
                    let rating = mentorship["avgRating"].text
                    Text(rating.flatMap { $0 == "0" ? nil : "\($0) ★" } ?? "—").font(.title3.bold()).foregroundStyle(Theme.primary)
                    Text("Avg Rating").font(.caption)
                }
            }
            let total = mentorship["totalRequests"].int ?? 0
            if total > 0 {
                Text("Completion Rate").font(.caption)
                PercentBar(percent: (mentorship["completedRequests"].double ?? 0) / Double(total) * 100)
            }
        }
        .card()
        VStack(alignment: .leading, spacing: 12) {
            Text("Career Opportunities").font(.headline)
            HStack {
                VStack(alignment: .leading) { Text(Fmt.num(jobs["totalApplications"])).font(.title3.bold()); Text("Student Applications").font(.caption) }
                Spacer()
                VStack(alignment: .trailing) { Text("\(Fmt.num(jobs["referralConversion"]))%").font(.title3.bold()).foregroundStyle(Theme.success); Text("Referral Rate").font(.caption) }
            }
        }
        .card()
        VStack(alignment: .leading, spacing: 12) {
            Text("Events & Chapters").font(.headline)
            HStack {
                metric(Fmt.num(events["upcomingEvents"]), "Upcoming Events")
                metric(Fmt.num(chapters["chapterCount"]), "Active Chapters")
                metric("\(Fmt.num(events["attendanceRate"]))%", "Check-in Rate")
            }
        }
        .card()
        let byDept = data["byDepartment"].list
        if !byDept.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text("Alumni by Department").font(.headline)
                let all = max(totals["alumni"].double ?? 0, 1)
                ForEach(Array(byDept.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(item["department"].text ?? item["_id"].str ?? "").font(.caption)
                            Spacer()
                            Text("\(item["count"].int ?? 0) alumni").font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        PercentBar(percent: (item["count"].double ?? 0) / all * 100)
                    }
                }
            }
            .card()
        }
        let companies = data["topCompanies"].list
        if !companies.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text("Top Alumni Employers").font(.headline)
                FlowLayout(spacing: 8) {
                    ForEach(Array(companies.prefix(10).enumerated()), id: \.offset) { _, c in
                        StatusPill(text: "\(c["name"].text ?? c["_id"].str ?? "") (\(c["count"].int ?? 0))", color: Theme.primary)
                    }
                }
            }
            .card()
        }
    }

    private func metric(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.title3.bold())
            Text(label).font(.caption).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumniAnalytics(), keeping: state)
    }
}

// MARK: - Admin: verification queue

struct AlumniVerificationView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?

    var body: some View {
        DetailScaffold(title: "Alumni Verification", state: state, load: load) { d in
            let pending = d["items"].list
            Text("\(pending.count) unverified alumni profiles pending review").font(.subheadline).foregroundStyle(Theme.textSecondary)
            if pending.isEmpty { EmptyCard(systemImage: "checkmark.circle", title: "Queue Is Clear", message: "All alumni profiles have been verified or resolved.") }
            ForEach(Array(pending.enumerated()), id: \.offset) { _, item in card(item) }
        }
        .task { await load() }
        .dialogs(alert: $alert, prompt: $prompt)
    }

    private func card(_ item: JSONValue) -> some View {
        let u = item["user"]
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(u["name"].text ?? "Alumnus").font(.subheadline.weight(.semibold)).lineLimit(1)
                    let d = item["designation"].text, c = item["company"].text
                    Text((d ?? "") + (d != nil && c != nil ? " at " : "") + (c ?? u["email"].str ?? "")).font(.caption)
                    Text("\(u["department"].str ?? "") · Class of \(item["gradYear"].text ?? "N/A")").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                StatusPill(text: "Pending", color: Theme.warning)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Email: \(u["email"].str ?? "")").font(.caption)
                if let loc = item["location"].text { Text("Location: \(loc)").font(.caption) }
                if let url = AlumniRules.safeURL(item["linkedin"].text) {
                    Link(destination: url) { Label("View LinkedIn Profile", systemImage: "arrow.up.right.square").font(.caption) }
                }
            }
            .padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            HStack(spacing: 10) {
                Button("Verify") { Task { await act(API.verifyAlumniProfile(id: item.id ?? ""), fail: "Could not verify profile") } }.buttonStyle(.primary)
                Button("Reject", role: .destructive) {
                    prompt = TextPrompt(title: "Reject Verification", message: "Rejecting profile for \(u["name"].str ?? ""). State why this profile is not eligible (min 5 chars).",
                                        placeholder: "Rejection Reason", confirm: "Confirm Reject", required: true) { reason in
                        guard reason.count >= 5 else { alert = AlertMessage(title: "Please give a reason of at least 5 characters."); return }
                        Task { await act(API.rejectAlumniProfile(id: item.id ?? "", reason: reason), fail: "Could not reject profile") }
                    }
                }
                .buttonStyle(.secondaryGlass)
            }
            .disabled(busy)
        }
        .glassCard()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.alumni(["unverified": "true"]), keeping: state)
    }

    private func act(_ endpoint: Endpoint<JSONValue>, fail: String) async {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: fail, message: f.message) }
        }
    }
}
