import SwiftUI
import VEXONKit

/// `/od-leave`: On Duty (OD) and Leave (mobile-kotlin screens/Parity.kt). Students
/// apply and track; the class in-charge, HOD and principal review in turn. Every
/// rule (cut-off, stages, scope) is enforced again by the server.
struct ODLeaveView: View {
    let user: User

    static let reviewRoles: Set<Role> = [.faculty, .hod, .principal, .admin]

    var body: some View {
        if FeatureAccess.isStudent(user.role) {
            StudentODLeave()
        } else if Self.reviewRoles.contains(user.role) {
            ODLeaveReviews(user: user)
        } else {
            EmptyCard(systemImage: "calendar.badge.checkmark", title: "Not available for your role")
                .padding()
                .frame(maxHeight: .infinity, alignment: .top)
                .screenBackground()
                .navigationTitle("OD & Leave")
        }
    }
}

enum ODLeave {
    static let odCategories = ["Academic Conference / Seminar", "Paper Presentation", "Technical Symposium", "Sports Tournament / Meet",
                               "Cultural Event / Fest", "Hackathon / Project Expo", "Industrial Visit / Workshop", "Official College Representation", "Other"]
    static let leaveCategories = ["Medical / Sick Leave", "Personal / Family Reason", "Out of Station", "Family Function / Event", "Emergency", "Other"]
    static let statusLabel = ["pending_faculty": "Waiting: class in-charge", "pending_hod": "Waiting: HOD", "pending_principal": "Waiting: principal"]
    static let stageName = ["faculty": "class in-charge", "hod": "HOD", "principal": "principal"]
    static let myStage: [Role: String] = [.faculty: "pending_faculty", .hod: "pending_hod", .principal: "pending_principal"]

    /// The server's cut-off: the start day is at least tomorrow, and a request for
    /// tomorrow goes in before 5:00 PM today (campus time).
    static func cutoff(from: Date, now: Date = Date()) -> (danger: Bool, message: String)? {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = Fmt.campusZone
        let days = cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: from)).day ?? 0
        if days <= 0 { return (true, "Requests cannot be made for today or past dates — apply at least 1 day in advance, before 5:00 PM.") }
        if days == 1 && cal.component(.hour, from: now) >= 17 { return (true, "The 5:00 PM cut-off for tomorrow has passed.") }
        if days == 1 { return (false, "Requests for tomorrow must be sent before 5:00 PM today.") }
        return nil
    }

    static func range(_ r: JSONValue) -> String {
        let from = String((r["fromDate"].str ?? "").prefix(10)), to = String((r["toDate"].str ?? "").prefix(10))
        let n = r["daysCount"].int ?? 1
        let dates = from == to ? Fmt.classDay(.string(from)) : "\(Fmt.classDay(.string(from))) → \(Fmt.classDay(.string(to)))"
        return "\(dates) · \(n) day\(n == 1 ? "" : "s")"
    }
}

private struct TypeBadge: View {
    let type: String?
    var body: some View { StatusPill(text: type == "od" ? "On Duty (OD)" : "Leave", color: type == "od" ? Theme.info : Theme.warning) }
}

private struct ODStatus: View {
    let status: String?
    var body: some View {
        StatusBadge(status: status?.hasPrefix("pending_") == true ? "pending" : status, label: ODLeave.statusLabel[status ?? ""] ?? Fmt.label(status))
    }
}

/// The request's supporting document, opened in the browser (a signed link).
private struct DocLink: View {
    let doc: JSONValue
    @Environment(AppModel.self) private var app

    var body: some View {
        if let path = doc["url"].text,
           let url = ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: app.serverAddress)).assetURL(path) {
            Link(destination: url) { Label(doc["name"].text ?? "Supporting document", systemImage: "doc.text") }
                .font(.footnote.weight(.semibold)).foregroundStyle(Theme.primary)
        }
    }
}

// MARK: - Student

private struct StudentODLeave: View {
    @Environment(AppModel.self) private var app
    @State private var applying = false
    @State private var type = ""
    @State private var state: LoadState<JSONValue> = .idle
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text("Apply in advance — before 5 PM the day before.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                if applying {
                    ODApplyForm {
                        applying = false
                        Task { await load() }
                    }
                    Button("Close form") { applying = false }.buttonStyle(.secondaryGlass)
                }
                SegmentedChoice(options: [("", "All"), ("od", "OD"), ("leave", "Leave")].map { (value: $0.0, label: $0.1) }, selection: $type)
                JSONStateView(state: state, retry: load) { data in
                    let requests = data["requests"].list
                    if requests.isEmpty {
                        EmptyCard(systemImage: "calendar.badge.checkmark", title: "No requests yet",
                                  message: "Apply for On Duty or Leave and track every approval stage here.")
                    } else {
                        VStack(spacing: Theme.Spacing.m) {
                            ForEach(Array(requests.enumerated()), id: \.offset) { _, r in row(r) }
                        }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("OD & Leave")
        .toolbar {
            if !applying {
                ToolbarItem(placement: .primaryAction) {
                    Button { applying = true } label: { Label("Apply", systemImage: "plus") }
                }
            }
        }
        .refreshable { await load() }
        .task(id: type) {
            state = .loading
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(30))
            }
        }
        .task { for await e in app.realtime.events() where e.name == "od_leave:updated" { await load() } }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    @ViewBuilder private func row(_ r: JSONValue) -> some View {
        let status = r["status"].str ?? ""
        let canCancel = status.hasPrefix("pending_") || (status == "approved" && r["requestType"].str == "od")
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) { TypeBadge(type: r["requestType"].str); ODStatus(status: status) }
            Text(r["category"].str ?? "").font(.subheadline.weight(.semibold))
            Text(ODLeave.range(r)).font(.footnote).foregroundStyle(Theme.textSecondary)
            Text("“\(r["description"].str ?? "")”").font(.footnote)
            DocLink(doc: r["document"])
            if status == "rejected", let reason = r["rejectedReason"].text {
                FieldError(text: "Rejected\(r["rejectedStage"].str.map { " by \(ODLeave.stageName[$0] ?? $0)" } ?? ""): “\(reason)”")
            }
            if canCancel {
                Button("Cancel request", role: .destructive) {
                    confirm = ConfirmPrompt(title: "Cancel this request?",
                                            message: status == "approved" ? "Your OD attendance credit for these days will be removed." : "The request is withdrawn immediately.",
                                            confirm: "Cancel request", destructive: true) { Task { await cancel(r) } }
                }
                .font(.footnote.weight(.semibold))
                .disabled(busy)
            }
        }
        .glassCard()
    }

    private func load() async {
        state = await app.fetch(API.myOdLeave(requestType: type.isEmpty ? nil : type), keeping: state)
    }

    private func cancel(_ r: JSONValue) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.cancelOdLeave(id: r.id ?? "")) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not cancel", message: f.message) }
        }
    }
}

private struct ODApplyForm: View {
    let onDone: () -> Void
    @Environment(AppModel.self) private var app
    @State private var type = "od"
    @State private var from = Self.tomorrow
    @State private var to = Self.tomorrow
    @State private var category = ""
    @State private var description = ""
    @State private var doc: JSONValue?
    @State private var uploading = false
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var sent = false

    private static var tomorrow: Date { Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: Date())) ?? Date() }

    var body: some View {
        let cutoff = ODLeave.cutoff(from: from)
        VStack(alignment: .leading, spacing: 14) {
            Picker("Type", selection: $type) {
                Text("On Duty (OD)").tag("od")
                Text("Leave").tag("leave")
            }
            .pickerStyle(.segmented)
            .onChange(of: type) { category = "" }
            Text((type == "od" ? "Approved OD counts as Present for every period." : "Approved Leave marks scheduled periods Absent with an authorised Leave record.")
                 + " Goes Class In-Charge → HOD → Principal.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)
            if let cutoff {
                Callout(text: cutoff.message, systemImage: "exclamationmark.triangle", color: cutoff.danger ? Theme.danger : Theme.warning)
            }
            DatePicker("From date", selection: $from, in: Self.tomorrow..., displayedComponents: .date)
                .onChange(of: from) { _, f in if to < f { to = f } }
            DatePicker("To date", selection: $to, in: from..., displayedComponents: .date)
            if let e = errors["to"] { FieldError(text: e) }
            VStack(alignment: .leading, spacing: 4) {
                Picker("Category", selection: $category) {
                    Text("Select category").tag("")
                    ForEach(type == "od" ? ODLeave.odCategories : ODLeave.leaveCategories, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.menu)
                if let e = errors["category"] { FieldError(text: e) }
            }
            FormField(label: "Description", text: $description, placeholder: "Explain the reason", error: errors["description"], multiline: true, maxLength: 1000)
            AttachmentField(label: "Supporting document", kind: .document, required: type == "od", error: errors["doc"], value: $doc, uploading: $uploading)
            Button { Task { await submit(cutoff) } } label: {
                if busy { ProgressView().tint(.white) } else { Text("Submit request") }
            }
            .buttonStyle(.primary)
            .disabled(busy || uploading || cutoff?.danger == true)
        }
        .card()
        .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil; if sent { onDone() } } })) {
            Button("OK", role: .cancel) {}
        } message: { if let m = alert?.message { Text(m) } }
    }

    private func submit(_ cutoff: (danger: Bool, message: String)?) async {
        var e: [String: String] = [:]
        if category.isEmpty { e["category"] = "Select a category" }
        if description.trimmingCharacters(in: .whitespacesAndNewlines).count < 5 { e["description"] = "At least 5 characters" }
        if to < from { e["to"] = "Cannot be before the start date" }
        if type == "od" && doc == nil { e["doc"] = "A supporting document is compulsory for On Duty" }
        errors = e
        guard e.isEmpty, cutoff?.danger != true else { return }
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "requestType": .string(type), "category": .string(category),
            "fromDate": .string(Self.dayKey(from)), "toDate": .string(Self.dayKey(to)),
            "description": .string(description.trimmingCharacters(in: .whitespacesAndNewlines)),
            "document": AttachmentField.body(doc),
        ])
        switch await app.perform(API.createOdLeave(body)) {
        case .success:
            sent = true
            alert = AlertMessage(title: "Request sent", message: "Your class in-charge reviews it first, then the HOD and the principal.")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }

    /// The calendar day the student picked, as yyyy-MM-dd (device calendar, like Android's LocalDate).
    private static func dayKey(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}

// MARK: - Reviewers

private struct ODLeaveReviews: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var status: String
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?

    init(user: User) {
        self.user = user
        _status = State(initialValue: ODLeave.myStage[user.role] ?? "")
    }

    private var finalApprover: Bool { [.principal, .admin].contains(user.role) }

    private var tabs: [(value: String, label: String)] {
        var t: [(value: String, label: String)] = []
        if let mine = ODLeave.myStage[user.role] { t.append((mine, "To review")) }
        t += [("", "All"), ("approved", "Approved"), ("rejected", "Rejected")]
        return t
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(user.role == .faculty ? "Requests from your class" : user.role == .hod ? "Forwarded by class in-charges" : "Final approval")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                SegmentedChoice(options: tabs, selection: $status)
                JSONStateView(state: state, retry: load) { data in
                    let requests = data["requests"].list
                    if requests.isEmpty {
                        EmptyCard(systemImage: "checkmark.circle", title: "Nothing here", message: "New requests appear here as students send them.")
                    } else {
                        VStack(spacing: Theme.Spacing.m) {
                            ForEach(Array(requests.enumerated()), id: \.offset) { _, r in row(r) }
                        }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("OD & Leave")
        .refreshable { await load() }
        .task(id: status) {
            state = .loading
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(30))
            }
        }
        .task { for await e in app.realtime.events() where e.name == "od_leave:updated" { await load() } }
        .dialogs(alert: $alert, prompt: $prompt)
    }

    private func canAct(_ r: JSONValue) -> Bool {
        let s = r["status"].str ?? ""
        return user.role == .admin ? s.hasPrefix("pending_") : s == ODLeave.myStage[user.role]
    }

    @ViewBuilder private func row(_ r: JSONValue) -> some View {
        let s = r["student"]
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                AvatarView(name: s["name"].str, url: nil, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(s["name"].str ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(s["rollNo"].str ?? "—") · \(r["department"].str ?? "") · Y\(r["year"].str ?? "") · Sec \(r["section"].str ?? "")")
                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                }
            }
            HStack(spacing: 6) { TypeBadge(type: r["requestType"].str); ODStatus(status: r["status"].str) }
            Text(r["category"].str ?? "").font(.subheadline.weight(.semibold))
            Text(ODLeave.range(r)).font(.footnote).foregroundStyle(Theme.textSecondary)
            Text("“\(r["description"].str ?? "")”").font(.footnote)
            DocLink(doc: r["document"])
            if canAct(r) {
                HStack(spacing: 8) {
                    Button(finalApprover ? "Approve" : (user.role == .faculty ? "Forward to HOD" : "Forward to Principal")) {
                        Task { await act(r, finalApprover ? "approve" : "forward") }
                    }
                    .buttonStyle(.primary)
                    Button("Reject", role: .destructive) {
                        prompt = TextPrompt(title: "Reject request", message: "Reason (shared with the student, 3+ characters)", placeholder: "Reason",
                                            confirm: "Reject", required: true) { reason in Task { await act(r, "reject", reason: reason) } }
                    }
                    .buttonStyle(.secondaryGlass)
                }
                .disabled(busy)
            }
        }
        .glassCard()
        .accessibilityElement(children: .contain)
    }

    private func load() async {
        state = await app.fetch(API.odLeaveReviews(status: status.isEmpty ? nil : status), keeping: state)
    }

    private func act(_ r: JSONValue, _ action: String, reason: String? = nil) async {
        busy = true
        defer { busy = false }
        let body = JSONValue.obj(["action": .string(action), "reason": reason.flatMap { $0.isEmpty ? nil : .string($0) }])
        switch await app.perform(API.reviewOdLeave(id: r.id ?? "", body)) {
        case .success:
            alert = AlertMessage(title: action == "reject" ? "Rejected" : action == "approve" ? "Approved" : "Forwarded",
                                 message: action == "approve" ? "Attendance has been updated for these days." : nil)
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}
