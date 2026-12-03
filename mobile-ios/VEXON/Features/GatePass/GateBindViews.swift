import SwiftUI
import VEXONKit

// Bulk gate-pass approval ("bind groups": class in-charge builds, HOD forwards,
// principal approves) and the principal's institutional mass outpass
// (mobile-kotlin screens/Parity.kt). The server enforces every stage.

private let groupLabel = ["open": "Draft", "pending_hod": "Waiting on HOD", "pending_principal": "Waiting on principal", "approved": "Approved", "rejected": "Rejected"]
private let memberLabel = ["parent_verified": "Parent verified", "pending_hod": "Waiting: HOD", "pending_principal": "Waiting: principal"]

/// The Bind tab of the staff gate-pass screen.
struct BindPanel: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
            if user.role == .faculty { CreateBindGroup { Task { await load() } } }
            switch state {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity, minHeight: 120)
            case .failed(let e): ErrorStateView(error: e) { await load() }
            case .loaded(let data):
                let groups = data.list
                if groups.isEmpty {
                    EmptyCard(systemImage: "link", title: "No bind groups",
                              message: user.role == .faculty ? "Create a group, then bind parent-verified requests to it from the Review tab." : "Groups sent to you appear here.")
                } else {
                    let pending = groups.filter(actionable), rest = groups.filter { !actionable($0) }
                    ForEach(Array(pending.enumerated()), id: \.offset) { _, g in
                        BindGroupCard(group: g, user: user, defaultOpen: user.role != .principal) { Task { await load() } }
                    }
                    if !rest.isEmpty { SectionHeader(title: "Earlier groups") }
                    ForEach(Array(rest.enumerated()), id: \.offset) { _, g in
                        BindGroupCard(group: g, user: user, defaultOpen: false) { Task { await load() } }
                    }
                }
            }
        }
        .task { await load() }
    }

    private func actionable(_ g: JSONValue) -> Bool {
        let s = g["status"].str
        return (s == "open" && (g["createdBy"].id == user.id || user.role == .admin))
            || (s == "pending_hod" && [.hod, .admin].contains(user.role))
            || (s == "pending_principal" && [.principal, .admin].contains(user.role))
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.bindGroups(), keeping: state)
    }
}

private struct CreateBindGroup: View {
    let onCreated: () -> Void
    @Environment(AppModel.self) private var app
    @State private var title = ""
    @State private var name = ""
    @State private var reason = ""
    @State private var busy = false
    @State private var alert: AlertMessage?

    private var valid: Bool {
        title.trimmingCharacters(in: .whitespaces).count >= 2 && name.trimmingCharacters(in: .whitespaces).count >= 2
            && reason.trimmingCharacters(in: .whitespaces).count >= 5
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Create a bind group").font(.headline)
            Text("Group students from your class leaving for the same reason and send them to the HOD together.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)
            FormField(label: "Title", text: $title, placeholder: "e.g. Pongal holidays", maxLength: 120)
            FormField(label: "Group name", text: $name, placeholder: "e.g. III CSE-A · Pongal batch", maxLength: 80)
            FormField(label: "Reason", text: $reason, placeholder: "Why these students are leaving (5+ characters)", multiline: true, maxLength: 500)
            Button { Task { await create() } } label: {
                if busy { ProgressView().tint(.white) } else { Label("Create bind group", systemImage: "plus") }
            }
            .buttonStyle(.primary)
            .disabled(!valid || busy)
        }
        .card()
        .dialogs(alert: $alert)
    }

    private func create() async {
        busy = true
        defer { busy = false }
        let body: JSONValue = ["title": .string(title.trimmingCharacters(in: .whitespaces)),
                               "name": .string(name.trimmingCharacters(in: .whitespaces)),
                               "reason": .string(reason.trimmingCharacters(in: .whitespaces))]
        switch await app.perform(API.createBindGroup(body)) {
        case .success:
            title = ""; name = ""; reason = ""
            alert = AlertMessage(title: "Bind group created", message: "Bind parent-verified requests to it from the Review tab.")
            onCreated()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not create", message: f.message) }
        }
    }
}

private struct BindGroupCard: View {
    let group: JSONValue
    let user: User
    let defaultOpen: Bool
    let onChange: () -> Void
    @Environment(AppModel.self) private var app
    @State private var open: Bool?
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?
    @State private var confirm: ConfirmPrompt?

    private var status: String { group["status"].str ?? "" }
    private var id: String { group.id ?? "" }
    private var members: [JSONValue] { group["members"].list }
    private var canBuild: Bool { status == "open" && (group["createdBy"].id == user.id || user.role == .admin) }
    private var canHod: Bool { status == "pending_hod" && [.hod, .admin].contains(user.role) }
    private var canPrincipal: Bool { status == "pending_principal" && [.principal, .admin].contains(user.role) }

    var body: some View {
        let isOpen = open ?? defaultOpen
        let ready = members.filter { $0["status"].str == "parent_verified" }.count
        let waiting = members.filter { $0["status"].str == status }.count
        let counts = group["counts"]
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "person.3.fill").foregroundStyle(Theme.primary)
                VStack(alignment: .leading, spacing: 4) {
                    Text(group["name"].str ?? "Bind group").font(.subheadline.weight(.semibold))
                    StatusBadge(status: status == "open" ? "closed" : status, label: groupLabel[status] ?? Fmt.label(status))
                    Text("\(group["title"].str ?? "") · \(group["reason"].str ?? "")").font(.footnote)
                    let total = counts["total"].int ?? members.count
                    Text((group["department"].text != nil ? "\(group["department"].str ?? "") · Year \(group["year"].str ?? "") · Sec \(group["section"].str ?? "")" : "Class is set by the first student you bind")
                         + " · \(total) student\(total == 1 ? "" : "s")" + (group["createdBy"]["name"].text.map { " · by \($0)" } ?? "") + " · \(Fmt.timeAgo(group["updatedAt"]))")
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer(minLength: 0)
                Button(isOpen ? "Hide" : "Show") { open = !isOpen }.font(.footnote.weight(.semibold))
            }
            if status == "approved" {
                let waitingCodes = counts["codesWaiting"].int ?? 0
                Text("QR codes ready: \(counts["codesIssued"].int ?? 0) / \(counts["approved"].int ?? 0)" + (waitingCodes > 0 ? " · \(waitingCodes) being generated" : ""))
                    .font(.footnote).foregroundStyle(Theme.success)
            }
            if status == "rejected", let r = group["rejectedReason"].text { FieldError(text: "Rejected: “\(r)”") }
            if isOpen {
                if members.isEmpty {
                    Text("No students yet. In the Review tab, verify a student’s parent OTP, then tap Bind.").font(.footnote).foregroundStyle(Theme.textSecondary)
                }
                ForEach(Array(members.enumerated()), id: \.offset) { _, m in member(m) }
            }
            if canBuild {
                HStack(spacing: 8) {
                    Button("Send to HOD\(ready > 0 ? " (\(ready))" : "")") {
                        confirm = ConfirmPrompt(title: "Send this group to the HOD?", message: "\(ready) parent-verified student(s) move to the HOD together. You cannot add students afterwards.", confirm: "Send") {
                            run("Sent to the HOD") { API.submitBindGroup(id: id) }
                        }
                    }
                    .buttonStyle(.primary)
                    .disabled(ready == 0 || busy)
                    Button("Delete", role: .destructive) {
                        confirm = ConfirmPrompt(title: "Delete this bind group?", message: "Its requests go back to your Review queue.", confirm: "Delete", destructive: true) {
                            run("Bind group deleted") { API.deleteBindGroup(id: id) }
                        }
                    }
                    .buttonStyle(.secondaryGlass)
                    .disabled(busy)
                }
            }
            if canHod || canPrincipal {
                HStack(spacing: 8) {
                    if canHod {
                        Button("Forward to Principal") {
                            confirm = ConfirmPrompt(title: "Forward this group?", message: "\(waiting) student(s) go to the principal.", confirm: "Forward") {
                                run("Forwarded to the principal") { API.hodReviewBindGroup(id: id, ["action": "forward"]) }
                            }
                        }
                        .buttonStyle(.primary)
                        .disabled(waiting == 0 || busy)
                    } else {
                        Button("Approve all") {
                            confirm = ConfirmPrompt(title: "Approve every student in this group?", message: "\(waiting) student(s) are approved. QR codes are generated a few at a time.", confirm: "Approve") {
                                run("Approved") { API.principalReviewBindGroup(id: id, ["action": "approve"]) }
                            }
                        }
                        .buttonStyle(.primary)
                        .disabled(waiting == 0 || busy)
                    }
                    Button("Reject group", role: .destructive) {
                        prompt = TextPrompt(title: "Reject the entire group", message: "Reason (shared with the students)", placeholder: "Optional", confirm: "Reject") { reason in
                            let body = JSONValue.obj(["action": "reject", "reason": reason.isEmpty ? nil : .string(reason)])
                            run("Group rejected") { status == "pending_hod" ? API.hodReviewBindGroup(id: id, body) : API.principalReviewBindGroup(id: id, body) }
                        }
                    }
                    .buttonStyle(.secondaryGlass)
                    .disabled(busy)
                }
            }
        }
        .glassCard()
        .dialogs(alert: $alert, prompt: $prompt, confirm: $confirm)
    }

    @ViewBuilder private func member(_ m: JSONValue) -> some View {
        let s = m["student"], mStatus = m["status"].str, code = m["codeIssue"]
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(s["name"].str ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(s["rollNo"].str ?? "—") · \(s["department"].str ?? "—") · Y\(s["year"].str ?? "—") · Sec \(s["section"].str ?? "—")")
                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                if mStatus == "approved" && code["state"].str == "issued" {
                    StatusPill(text: "QR ready", color: Theme.success)
                } else if mStatus == "approved" && ["queued", "processing"].contains(code["state"].str ?? "") {
                    StatusPill(text: "QR at \(Fmt.dateTime(code["scheduledAt"]))", color: Theme.info)
                } else {
                    StatusBadge(status: mStatus, label: memberLabel[mStatus ?? ""])
                }
            }
            if mStatus == "rejected", let r = m["rejectedReason"].text { FieldError(text: "“\(r)”") }
            if canBuild {
                Button { run(nil) { API.unbindGatePass(id: m.id ?? "") } } label: { Label("Unbind", systemImage: "link.badge.plus") }
                    .font(.footnote.weight(.semibold)).disabled(busy)
            }
            if (canHod || canPrincipal) && mStatus == status {
                Button("Reject student", role: .destructive) {
                    prompt = TextPrompt(title: "Reject this student", message: s["name"].str, placeholder: "Reason (optional)", confirm: "Reject") { reason in
                        run("Student rejected") { API.rejectBindMember(groupId: id, passId: m.id ?? "", reason: reason) }
                    }
                }
                .font(.footnote.weight(.semibold))
                .disabled(busy)
            }
        }
        .padding(.top, 6)
    }

    private func run(_ ok: String?, _ endpoint: @escaping () -> Endpoint<JSONValue>) {
        Task {
            busy = true
            defer { busy = false }
            switch await app.perform(endpoint()) {
            case .success:
                if let ok { alert = AlertMessage(title: ok) }
                onChange()
            case .failure(let f):
                if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
            }
        }
    }
}

/// Review card action: put a parent-verified request into one of my open groups.
struct BindButton: View {
    let pass: JSONValue
    let onDone: () -> Void
    @Environment(AppModel.self) private var app
    @State private var choosing = false
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        let bound = pass["bindGroup"]
        Group {
            if bound.id != nil {
                HStack(spacing: 8) {
                    StatusPill(text: "In group: \(bound["name"].text ?? "bind group")", color: Theme.info)
                    Button { Task { await unbind() } } label: { Label("Unbind", systemImage: "link") }
                        .font(.footnote.weight(.semibold))
                        .disabled(busy)
                }
            } else {
                Button { choosing = true } label: { Label("Bind", systemImage: "link") }
                    .font(.footnote.weight(.semibold))
            }
        }
        .sheet(isPresented: $choosing) {
            BindChooser(pass: pass) {
                choosing = false
                onDone()
            }
        }
        .dialogs(alert: $alert)
    }

    private func unbind() async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.unbindGatePass(id: pass.id ?? "")) {
        case .success: onDone()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not unbind", message: f.message) }
        }
    }
}

private struct BindChooser: View {
    let pass: JSONValue
    let onBound: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        NavigationStack {
            List {
                Group {
                    Text(pass["student"]["name"].str ?? "").font(.subheadline.weight(.semibold))
                    switch state {
                    case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
                    case .failed(let e): Text(e.userMessage).foregroundStyle(Theme.danger)
                    case .loaded(let data):
                        if data.list.isEmpty { Text("You have no open bind groups. Create one in the Bind tab first.").foregroundStyle(Theme.textSecondary) }
                        ForEach(Array(data.list.enumerated()), id: \.offset) { _, g in
                            Button("\(g["name"].str ?? "") — \(g["title"].str ?? "") (\(g["counts"]["total"].int ?? 0))") {
                                Task { await bind(g) }
                            }
                            .disabled(busy)
                        }
                    }
                }
                .glassRow()
            }
            .glassList()
            .navigationTitle("Bind to a group")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task { state = await app.fetch(API.bindGroups(["status": "open"]), keeping: state) }
            .dialogs(alert: $alert)
        }
        .presentationDetents([.medium, .large])
        .glassSheet()
    }

    private func bind(_ g: JSONValue) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.bindGatePass(id: pass.id ?? "", groupId: g.id ?? "")) {
        case .success: onBound()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not bind", message: f.message) }
        }
    }
}

/// Principal only: pre-approved passes for every eligible hosteler inside campus.
struct MassOutpassView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var dash: LoadState<JSONValue> = .idle
    @State private var from = Calendar.current.date(bySetting: .second, value: 0, of: Date()) ?? Date()
    @State private var to = (Calendar.current.date(bySetting: .second, value: 0, of: Date()) ?? Date()).addingTimeInterval(3 * 86_400)
    @State private var regarding = "home"
    @State private var area = "Home / Native"
    @State private var district = ""
    @State private var state = "Tamil Nadu"
    @State private var purpose = ""
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var done = false
    /// The answer of the last authorisation: who got a pass, who did not and why.
    @State private var result: JSONValue?

    var body: some View {
        if let result {
            ScrollView {
                MassOutpassResultView(result: result) { dismiss() }.padding()
            }
            .screenBackground()
            .navigationTitle("Mass outpass result")
        } else if app.user?.role != .principal {
            EmptyCard(systemImage: "door.left.hand.open", title: "Only the principal can authorise a mass outpass")
                .padding()
                .screenBackground()
                .navigationTitle("Mass outpass")
        } else {
            let summary = dash.value?["hostelSummary"] ?? .null
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    Text("Pre-approved passes for hostelers — no student request needed.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                    if !summary.isNull {
                        GlassGroup {
                            HStack(spacing: Theme.Spacing.m) {
                                StatTile(systemImage: "building.2", label: "Inside", value: Fmt.num(summary["inside"]))
                                StatTile(systemImage: "figure.walk.departure", label: "Outside", value: Fmt.num(summary["outside"]))
                                StatTile(systemImage: "bed.double", label: "Hostelers", value: Fmt.num(summary["total"]))
                            }
                        }
                    }
                    VStack(alignment: .leading, spacing: 14) {
                        DatePicker("Departure", selection: $from, in: Date()...)
                        DatePicker("Return due", selection: $to, in: from...)
                        if let e = errors["to"] { FieldError(text: e) }
                        Picker("Regarding", selection: $regarding) {
                            Text("Home / Vacation").tag("home")
                            Text("Outing / Event").tag("outing")
                        }
                        .pickerStyle(.segmented)
                        FormField(label: "Destination area", text: $area, error: errors["area"], maxLength: 120)
                        FormField(label: "District", text: $district, placeholder: "Optional", maxLength: 120)
                        FormField(label: "State", text: $state, maxLength: 120)
                        FormField(label: "Purpose", text: $purpose, placeholder: "e.g. Pongal festival holidays", error: errors["description"], multiline: true, maxLength: 500)
                        Button { submit(summary) } label: {
                            if busy { ProgressView().tint(.white) } else {
                                Label("Authorise mass outpass\(summary["inside"].text.map { " (\($0) eligible)" } ?? "")", systemImage: "checkmark.circle")
                            }
                        }
                        .buttonStyle(.primary)
                        .disabled(busy)
                    }
                    .card()
                }
                .padding()
            }
            .screenBackground()
            .navigationTitle("Mass outpass")
            .task { dash = await app.fetch(API.gateDashboard(), keeping: dash) }
            .dialogs(alert: $alert, confirm: $confirm)
            .onChange(of: alert) { _, a in if a == nil && done { dismiss() } }
        }
    }

    private func submit(_ summary: JSONValue) {
        var e: [String: String] = [:]
        if purpose.trimmingCharacters(in: .whitespaces).count < 3 { e["description"] = "At least 3 characters" }
        if to <= from { e["to"] = "Return must be after departure" } else if to.timeIntervalSince(from) >= 30 * 86_400 { e["to"] = "A gate pass can cover at most 30 days" }
        if area.trimmingCharacters(in: .whitespaces).isEmpty { e["area"] = "Required" }
        errors = e
        guard e.isEmpty else { return }
        confirm = ConfirmPrompt(
            title: "Authorise mass outpass?",
            message: "Every eligible hosteler inside campus\(summary["inside"].text.map { " (\($0))" } ?? "") gets an approved gate pass. The pending requests of students who get a pass are replaced.",
            confirm: "Authorise"
        ) { Task { await authorise() } }
    }

    private func authorise() async {
        busy = true
        defer { busy = false }
        let body: JSONValue = [
            "fromDate": .string(VEXONJSON.formatISO(from)), "toDate": .string(VEXONJSON.formatISO(to)),
            "regarding": .string(regarding), "description": .string(purpose.trimmingCharacters(in: .whitespaces)),
            "destination": ["area": .string(area.trimmingCharacters(in: .whitespaces)), "district": .string(district.trimmingCharacters(in: .whitespaces)),
                            "state": .string(state.trimmingCharacters(in: .whitespaces))],
        ]
        switch await app.perform(API.massApproveGatePass(body)) {
        case .success(let r):
            result = r
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not authorise", message: f.message) }
        }
    }
}
