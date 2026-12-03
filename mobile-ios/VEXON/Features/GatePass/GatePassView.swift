import SwiftUI
import VEXONKit

/// `/gate-pass`: the student's passes, the staff review queues, or the security
/// console, by role (mobile-kotlin screens/GatePass.kt `GatePassScreen`). Every
/// rule is enforced by the server; this only shows what it allows.
struct GatePassView: View {
    let user: User

    var body: some View {
        if user.role == .security {
            SecurityConsoleView()
        } else if FeatureAccess.isStudent(user.role) {
            StudentGatePasses(user: user)
        } else {
            StaffGatePasses(user: user)
        }
    }
}

// MARK: - Student

private struct StudentGatePasses: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var list: LoadState<JSONValue> = .idle
    @State private var openPass: LoadState<JSONValue> = .idle
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var cancelling = false

    private var passes: [JSONValue] { list.value?["passes"].list ?? [] }
    /// The open pass is fetched by status: the list is sorted by status name, so with a
    /// long history it can fall outside the first page.
    private var current: JSONValue? {
        openPass.value?["passes"].list.first ?? passes.first { GatePass.open.contains($0["status"].str ?? "") }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text("Leave campus with an approved pass.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                MassOutpassNotIssuedCard(student: true)
                switch list {
                case .idle, .loading: ProgressView().frame(maxWidth: .infinity, minHeight: 160)
                case .failed(let e): ErrorStateView(error: e) { await load() }
                case .loaded:
                    if let current { currentCard(current) } else { noPass }
                    let history = passes.filter { $0.id != current?.id }
                    if !history.isEmpty { SectionHeader(title: "History") }
                    ForEach(Array(history.enumerated()), id: \.offset) { _, p in
                        NavigationLink(value: AppRoute("/gate-pass/\(p.id ?? "")")) {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(GatePass.title(p)).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                                    Spacer()
                                    StatusBadge(status: p["status"].str, label: GatePass.statusLabel(p["status"].str, p))
                                }
                                Text(p["description"].str ?? "").font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                Text("\(Fmt.classDay(p["fromDate"])) → \(Fmt.classDay(p["toDate"]))").font(.caption).foregroundStyle(Theme.textSecondary)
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
        .navigationTitle("Gate pass")
        .toolbar {
            if current == nil, list.value != nil {
                ToolbarItem(placement: .primaryAction) {
                    NavigationLink(value: AppRoute("/gate-pass/new")) { Label("Request", systemImage: "plus") }
                }
            }
        }
        .refreshable { await load() }
        .task { await load() }
        .task { for await e in app.realtime.events() where e.name == "gatepass:updated" { await load() } }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    private var noPass: some View {
        VStack(spacing: Theme.Spacing.m) {
            EmptyCard(systemImage: "door.left.hand.open", title: "No active gate pass", message: "Request one and tell your code to security once approved.")
            NavigationLink(value: AppRoute("/gate-pass/new")) {
                Label(user.isDayScholar ? "Request outing" : "Request gate pass", systemImage: "plus")
            }
            .buttonStyle(.primary)
        }
    }

    @ViewBuilder private func currentCard(_ p: JSONValue) -> some View {
        let status = p["status"].str ?? ""
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(GatePass.title(p)).font(.title3.bold()).foregroundStyle(Theme.textPrimary)
                Spacer()
                StatusBadge(status: status, label: GatePass.statusLabel(status, p))
                if p["overdue"].bool { StatusBadge(status: "overdue", label: "Overdue") }
            }
            if GatePass.isEmergency(p) {
                EmergencyBadge()
                EmergencyDetails(pass: p)
            } else if GatePass.isOuting(p) {
                Text(p["description"].str ?? "").font(.subheadline)
                Text("Today, \(Fmt.classDay(p["fromDate"])) · Parent: \(p["parentPhone"].str ?? "")").font(.footnote).foregroundStyle(Theme.textSecondary)
            } else {
                Text(p["description"].str ?? "").font(.subheadline)
                Label(GatePass.destination(p["destination"]), systemImage: "mappin").font(.footnote).foregroundStyle(Theme.textSecondary)
                Text("\(Fmt.classDay(p["fromDate"])) → \(Fmt.classDay(p["toDate"])) · Parent: \(p["parentPhone"].str ?? "")")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            if GatePass.pending.contains(status) {
                Callout(text: "You’ll get a notification the moment it moves to the next stage.", title: "Waiting for approval", systemImage: "clock")
            } else if status == "active" {
                ReturnToCampusView(pass: p)
            } else if GatePass.isEmergency(p) && status == "approved" {
                EmergencyApprovedCode(pass: p)
            } else {
                PassQRView(pass: p)
            }
            if GatePass.pending.contains(status) || status == "approved" {
                Button(role: .destructive) {
                    confirm = ConfirmPrompt(title: "Cancel this gate pass?", message: "The request is withdrawn immediately.", confirm: "Cancel pass", destructive: true) {
                        Task { await cancel(p) }
                    }
                } label: {
                    if cancelling { ProgressView() } else { Text("Cancel pass") }
                }
                .buttonStyle(.secondaryGlass)
                .tint(Theme.danger)
                .disabled(cancelling)
            }
        }
        .card()
    }

    private func load() async {
        if list.value == nil { list = .loading }
        list = await app.fetch(API.gatePasses(["limit": "20"]), keeping: list)
        openPass = await app.fetch(API.gatePasses(["limit": "1", "status": GatePass.open.joined(separator: ",")]), keeping: openPass)
    }

    private func cancel(_ p: JSONValue) async {
        cancelling = true
        defer { cancelling = false }
        if case .failure(let f) = await app.perform(API.cancelGatePass(id: p.id ?? "")), !f.isCancelled {
            alert = AlertMessage(title: "Could not cancel", message: f.message)
        }
        await load()
    }
}

// MARK: - Staff

private struct StaffGatePasses: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var tab = "review"
    @State private var dash: LoadState<JSONValue> = .idle
    @State private var reload = 0

    private var authorityOnly: Bool { GatePass.authorityOnly.contains(user.role) }
    /// Principal: every request at their stage + emergencies; AO / Dean / Chairman: emergencies sent to them.
    private var hasRequests: Bool { user.role == .principal || authorityOnly }

    private var subtitle: String {
        switch user.role {
        case .faculty: return "Requests from your class"
        case .hod: return "Forwarded by your faculty"
        case .principal: return "Final approval + emergency requests"
        default: return authorityOnly ? "Emergency requests + who is in and out" : "All stages"
        }
    }

    private var tabs: [(value: String, label: String)] {
        var t: [(String, String)] = [("review", "Review")]
        if GatePass.bindRoles.contains(user.role) { t.append(("bind", user.role == .faculty ? "Bind" : "Bind groups")) }
        if hasRequests { t.append(("requests", authorityOnly ? "My requests" : "Requests")) }
        t.append(("outside", "Outside"))
        return t.map { (value: $0.0, label: $0.1) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(subtitle).font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: dash, retry: loadDash) { d in GateStatCards(dash: d) }
                // Students left out of a recent mass outpass (each role sees its own scope).
                if [.principal, .hod, .faculty, .admin].contains(user.role) { MassOutpassNotIssuedCard(student: false, reload: reload) }
                if user.role == .principal {
                    NavigationLink(value: AppRoute("/gate-pass/mass")) {
                        LinkRow(systemImage: "door.left.hand.open", title: "Institutional mass outpass", subtitle: "Pre-approved passes for hostelers")
                    }
                    .buttonStyle(.pressable)
                }
                SegmentedChoice(options: tabs, selection: $tab)
                switch tab {
                case "bind": BindPanel(user: user)
                case "requests": MyRequests(reload: reload)
                case "outside": OutsideNow(dash: dash.value)
                default: ReviewQueue(user: user, reload: reload)
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Gate passes")
        .refreshable {
            await loadDash()
            reload += 1
        }
        .task { await loadDash() }
        .task {
            for await e in app.realtime.events() where e.name == "gatepass:updated" {
                await loadDash()
                reload += 1
            }
        }
    }

    private func loadDash() async {
        if dash.value == nil { dash = .loading }
        dash = await app.fetch(API.gateDashboard(), keeping: dash)
    }
}

/// The four dashboard counts; tapping one lists the students behind it
/// (the website's stat-card popups, Android `GateStatCards`).
private struct GateStatCards: View {
    let dash: JSONValue
    @State private var open: Stat?

    struct Stat: Identifiable, Equatable {
        let key, label, hint, list, icon: String
        var id: String { key }
    }

    static let stats = [
        Stat(key: "pending", label: "Pending", hint: "Tap to view requests & stages", list: "pendingStudents", icon: "hourglass"),
        Stat(key: "studentsOutside", label: "Outside now", hint: "Tap to view students outside", list: "outsideStudents", icon: "figure.walk.departure"),
        Stat(key: "todayExits", label: "Exits today", hint: "Tap to view today's exits", list: "todayExitsList", icon: "arrow.up.forward.circle"),
        Stat(key: "todayReturns", label: "Returns today", hint: "Tap to view today's returns", list: "todayReturnsList", icon: "arrow.down.forward.circle"),
    ]

    var body: some View {
        let overdue = dash["overdue"].int ?? 0
        GlassGroup {
            TileGrid {
                ForEach(Self.stats) { s in
                    let late = s.key == "studentsOutside" && overdue > 0
                    Button { open = s } label: {
                        StatTile(systemImage: s.icon, label: s.label, value: Fmt.num(dash[s.key]),
                                 hint: late ? "\(overdue) overdue" : s.hint, color: late ? Theme.warning : Theme.primary)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityHint(s.hint)
                }
            }
        }
        .sheet(item: $open) { s in GateStatSheet(stat: s, passes: dash[s.list].list) }
    }
}

private struct GateStatSheet: View {
    let stat: GateStatCards.Stat
    let passes: [JSONValue]
    @Environment(\.dismiss) private var dismiss
    @Environment(Navigator.self) private var nav

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: Theme.Spacing.m) {
                    if passes.isEmpty {
                        EmptyCard(systemImage: "person.3", title: {
                            switch stat.key {
                            case "pending": return "No pending requests"
                            case "studentsOutside": return "Everyone is on campus"
                            case "todayExits": return "No exits today"
                            default: return "No returns today"
                            }
                        }())
                    }
                    ForEach(Array(passes.enumerated()), id: \.offset) { _, p in
                        Button {
                            dismiss()
                            nav.push("/gate-pass/\(p.id ?? "")")
                        } label: { row(p) }
                        .buttonStyle(.pressable)
                    }
                }
                .padding()
            }
            .screenBackground()
            .navigationTitle("\(stat.label) (\(passes.count))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .glassSheet()
    }

    private func row(_ p: JSONValue) -> some View {
        let extra: String = switch stat.key {
        case "todayExits", "studentsOutside": " · left \(Fmt.timeAgo(p["actualExit"]))"
        case "todayReturns": " · returned \(Fmt.timeAgo(p["actualReturn"]))"
        default: " · requested \(Fmt.timeAgo(p["createdAt"]))"
        }
        return VStack(alignment: .leading, spacing: 4) {
            StudentLine(student: p["student"], extra: extra)
            HStack(spacing: 6) {
                if GatePass.isEmergency(p) { EmergencyBadge() }
                Text(stat.key == "pending" ? (p["stageLabel"].text ?? GatePass.statusLabel(p["status"].str, p)) : "due back \(Fmt.classDay(p["toDate"]))")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
                if p["overdue"].bool { StatusPill(text: "Overdue", color: Theme.danger) }
            }
        }
        .glassCard()
        .accessibilityElement(children: .combine)
    }
}

/// Every request this account can see, any status (principal: their stage + emergencies;
/// AO / Dean / Chairman: emergencies sent to them).
private struct MyRequests: View {
    var reload = 0
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        Group {
            switch state {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity, minHeight: 120)
            case .failed(let e): ErrorStateView(error: e) { await load() }
            case .loaded(let data):
                let passes = data["passes"].list
                if passes.isEmpty {
                    EmptyCard(systemImage: "door.left.hand.open", title: "No requests", message: "Requests sent to you appear here.")
                } else {
                    VStack(spacing: Theme.Spacing.m) {
                        ForEach(Array(passes.enumerated()), id: \.offset) { _, p in
                            NavigationLink(value: AppRoute("/gate-pass/\(p.id ?? "")")) {
                                VStack(alignment: .leading, spacing: 6) {
                                    StudentLine(student: p["student"], extra: " · \(GatePass.title(p))")
                                    HStack(spacing: 6) {
                                        if GatePass.isEmergency(p) { EmergencyBadge() }
                                        StatusBadge(status: p["status"].str, label: GatePass.statusLabel(p["status"].str, p))
                                    }
                                    Text("\(Fmt.classDay(p["fromDate"])) → \(Fmt.classDay(p["toDate"])) · requested \(Fmt.timeAgo(p["createdAt"]))")
                                        .font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                                .glassCard()
                                .accessibilityElement(children: .combine)
                            }
                            .buttonStyle(.pressable)
                        }
                    }
                }
            }
        }
        .task(id: reload) { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.gatePasses(["limit": "50"]), keeping: state)
    }
}

/// The current stage of a pass and the reviewer action at it.
private struct Stage {
    let hook: String
    var needsParentOtp = false
    var forwardLabel = ""
    var action = ""

    static func of(_ status: String?) -> Stage? {
        switch status {
        case "pending_faculty": return Stage(hook: "faculty", needsParentOtp: true)
        case "parent_verified": return Stage(hook: "faculty", forwardLabel: "Forward to HOD", action: "forward")
        case "pending_hod": return Stage(hook: "hod", forwardLabel: "Forward to Principal", action: "forward")
        case "pending_principal": return Stage(hook: "principal", forwardLabel: "Approve", action: "approve")
        case "pending_authority": return Stage(hook: "authority", forwardLabel: "Approve", action: "approve")
        default: return nil
        }
    }
}

private let stageStatuses: [Role: Set<String>] = [
    .faculty: ["pending_faculty", "parent_verified"],
    .hod: ["pending_hod"],
    .principal: ["pending_principal", "pending_authority"],
    .ao: ["pending_authority"], .dean: ["pending_authority"], .chairman: ["pending_authority"],
]

struct ReviewQueue: View {
    let user: User
    var reload = 0
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        Group {
            switch state {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity, minHeight: 120)
            case .failed(let e): ErrorStateView(error: e) { await load() }
            case .loaded(let data):
                let passes = data["passes"].list
                let mine = user.role == .admin ? passes : passes.filter { stageStatuses[user.role]?.contains($0["status"].str ?? "") == true }
                if mine.isEmpty {
                    EmptyCard(systemImage: "checkmark.circle", title: "No pending requests", message: "New requests appear here instantly.")
                } else {
                    VStack(spacing: Theme.Spacing.m) {
                        ForEach(Array(mine.enumerated()), id: \.offset) { _, p in
                            ReviewCard(pass: p, user: user) { Task { await load() } }
                        }
                    }
                }
            }
        }
        .task(id: reload) { await load() }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        // Faculty bind their own class's requests; other stages see unbound ones only.
        let bind: String? = user.role == .faculty ? nil : "none"
        let query: [String: String?] = user.role == .admin
            ? ["status": GatePass.pending.joined(separator: ","), "bind": bind]
            : ["bind": bind]
        state = await app.fetch(API.gatePasses(query), keeping: state)
    }
}

private struct ReviewCard: View {
    let pass: JSONValue
    let user: User
    let onDone: () -> Void
    @Environment(AppModel.self) private var app
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?

    var body: some View {
        if let stage = Stage.of(pass["status"].str) {
            // Only the authority the student chose may decide an emergency pass (the API enforces it too).
            let canDecide = stage.hook != "authority" || user.role.rawValue == pass["emergencyAuthority"].str
            let bound = pass["bindGroup"].id != nil
            VStack(alignment: .leading, spacing: 10) {
                StudentLine(student: pass["student"], extra: " · \(Fmt.timeAgo(pass["createdAt"]))")
                details
                if pass["status"].str == "parent_verified" {
                    Label("Parent verified by OTP\(pass["parentVerifiedBy"]["name"].text.map { " · \($0)" } ?? "")", systemImage: "checkmark.shield")
                        .font(.caption).foregroundStyle(Theme.success)
                }
                if stage.needsParentOtp { ParentVerificationView(pass: pass, onVerified: onDone) }
                if canDecide && pass["status"].str == "parent_verified" && [.faculty, .admin].contains(user.role) {
                    BindButton(pass: pass, onDone: onDone)
                }
                if canDecide {
                    HStack(spacing: 8) {
                        // A bound request moves with its group, so it has no Forward of its own.
                        if !stage.needsParentOtp && !bound {
                            Button(stage.forwardLabel) { Task { await act(stage, stage.action) } }
                                .buttonStyle(.primary)
                                .disabled(busy)
                        }
                        Button("Reject", role: .destructive) {
                            prompt = TextPrompt(title: "Reject gate pass", message: "Reason (shared with the student)", placeholder: "Optional", confirm: "Reject") { reason in
                                Task { await act(stage, "reject", reason: reason) }
                            }
                        }
                        .buttonStyle(.secondaryGlass)
                        .disabled(busy)
                    }
                }
            }
            .glassCard()
            .dialogs(alert: $alert, prompt: $prompt)
        }
    }

    @ViewBuilder private var details: some View {
        if GatePass.isEmergency(pass) {
            HStack { EmergencyBadge(); StatusBadge(status: pass["status"].str, label: GatePass.statusLabel(pass["status"].str, pass)) }
            EmergencyDetails(pass: pass)
        } else if GatePass.isOuting(pass) {
            StatusPill(text: "Day scholar outing", color: Theme.info)
            Text("\(pass["subject"].str ?? ""): \(pass["description"].str ?? "")").font(.footnote)
            Text("Today, \(Fmt.classDay(pass["fromDate"])) · Parent (entered by student): \(pass["parentPhone"].str ?? "")")
                .font(.caption).foregroundStyle(Theme.textSecondary)
            if pass["parentPhoneDiffers"].bool {
                Callout(text: "This is not the parent number registered on the student’s account. Confirm it is really the parent.",
                        systemImage: "exclamationmark.triangle", color: Theme.warning)
            }
        } else {
            Text("\(GatePass.regardingLabel(pass["regarding"].str)): \(pass["description"].str ?? "")").font(.footnote)
            Text(GatePass.destination(pass["destination"])).font(.caption).foregroundStyle(Theme.textSecondary)
            Text("\(Fmt.classDay(pass["fromDate"])) → \(Fmt.classDay(pass["toDate"])) · Parent: \(pass["parentPhone"].str ?? "")")
                .font(.caption).foregroundStyle(Theme.textSecondary)
        }
    }

    private func act(_ stage: Stage, _ action: String, reason: String? = nil) async {
        busy = true
        defer { busy = false }
        let id = pass.id ?? ""
        let body = JSONValue.obj(["action": .string(action), "reason": reason.flatMap { $0.isEmpty ? nil : .string($0) }])
        let endpoint: Endpoint<JSONValue>
        switch stage.hook {
        case "faculty": endpoint = API.facultyReviewGatePass(id: id, body)
        case "hod": endpoint = API.hodReviewGatePass(id: id, body)
        case "principal": endpoint = API.principalReviewGatePass(id: id, body)
        default: endpoint = API.emergencyReviewGatePass(id: id, body)
        }
        switch await app.perform(endpoint) {
        case .success: onDone()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}

private struct OutsideNow: View {
    let dash: JSONValue?

    var body: some View {
        let outside = dash?["outsideStudents"].list ?? []
        if outside.isEmpty {
            EmptyCard(systemImage: "person.3", title: "Everyone is on campus")
        } else {
            VStack(spacing: Theme.Spacing.m) {
                ForEach(Array(outside.enumerated()), id: \.offset) { _, p in
                    VStack(alignment: .leading, spacing: 6) {
                        StudentLine(student: p["student"], extra: " · left \(Fmt.timeAgo(p["actualExit"]))")
                        HStack {
                            Text("due back \(Fmt.classDay(p["toDate"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                            if p["overdue"].bool { StatusPill(text: "Overdue", color: Theme.danger) }
                        }
                    }
                    .glassCard()
                }
            }
        }
    }
}

// MARK: - Detail

struct GatePassDetailView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                JSONStateView(state: state, retry: load) { p in content(p) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value.map(GatePass.title) ?? "Gate pass")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .task { for await e in app.realtime.events() where e.name == "gatepass:updated" { await load() } }
    }

    @ViewBuilder private func content(_ p: JSONValue) -> some View {
        let status = p["status"].str ?? ""
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Spacer()
                StatusBadge(status: status, label: GatePass.statusLabel(status, p))
            }
            if GatePass.isEmergency(p) {
                EmergencyBadge()
                EmergencyDetails(pass: p)
            } else if GatePass.isOuting(p) {
                Text(p["description"].str ?? "")
                Text("Today, \(Fmt.classDay(p["fromDate"])) · no return check-in needed").font(.footnote).foregroundStyle(Theme.textSecondary)
                Text("Parent: \(p["parentPhone"].str ?? "")").font(.footnote).foregroundStyle(Theme.textSecondary)
            } else {
                Text(p["description"].str ?? "")
                Label(GatePass.destination(p["destination"], empty: "—"), systemImage: "mappin").font(.footnote).foregroundStyle(Theme.textSecondary)
                Text("\(Fmt.classDay(p["fromDate"])) → \(Fmt.classDay(p["toDate"]))").font(.footnote).foregroundStyle(Theme.textSecondary)
                Text("Parent: \(p["parentPhone"].str ?? "")").font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            if let r = p["rejectedReason"].text { FieldError(text: "Rejected (\(p["rejectedStage"].str ?? "")): \(r)") }
            if let r = p["revokeReason"].text { FieldError(text: "Revoked: \(r)") }
        }
        .card()

        VStack(alignment: .leading, spacing: 14) {
            StepRow(label: "Requested", at: p["createdAt"], done: true)
            if GatePass.isEmergency(p) {
                review("\(GatePass.authorityLabel(p["emergencyAuthority"].str) ?? "") approval", p["emergencyReview"])
            } else {
                if !p["parentVerifiedAt"].isNull || ["pending_faculty", "parent_verified"].contains(status) {
                    let alt = p["parentVerifiedAlternate"]
                    StepRow(label: alt["mobileMasked"].text.map { "Parent verified (OTP to alternate number \($0))" } ?? "Parent verified (OTP)",
                            at: p["parentVerifiedAt"], done: !p["parentVerifiedAt"].isNull, note: alt["reason"].text)
                }
                review("Faculty review", p["facultyReview"])
                review("HOD review", p["hodReview"])
                review("Principal approval", p["principalReview"])
            }
            if GatePass.isOuting(p) {
                StepRow(label: "Left campus · outing complete", at: p["actualExit"], done: !p["actualExit"].isNull)
            } else if p["endsAtExit"].bool {
                StepRow(label: "Left campus · pass complete", at: p["actualExit"], done: !p["actualExit"].isNull)
            } else {
                StepRow(label: "Left campus", at: p["actualExit"], done: !p["actualExit"].isNull)
                if !p["actualExit"].isNull {
                    StepRow(label: "Return location verified", at: p["returnLocationVerifiedAt"], done: !p["returnLocationVerifiedAt"].isNull)
                }
                StepRow(label: "Returned", at: p["actualReturn"], done: !p["actualReturn"].isNull)
            }
            if ["cancelled", "revoked", "expired"].contains(status) { StepRow(label: Fmt.label(status), done: true, bad: true) }
        }
        .card()

        let mine = p["student"].id == user.id
        if mine && status == "approved" {
            Group { if GatePass.isEmergency(p) { EmergencyApprovedCode(pass: p) } else { PassQRView(pass: p) } }.card()
        }
        if mine && status == "active" { ReturnToCampusView(pass: p).card() }
    }

    private func review(_ label: String, _ r: JSONValue) -> some View {
        let rejected = r["action"].str == "rejected"
        return StepRow(label: label, at: r["at"], done: !r.isNull, bad: rejected, note: rejected ? r["reason"].str : nil)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.gatePass(id: id), keeping: state)
    }
}

private struct StepRow: View {
    let label: String
    var at: JSONValue = .null
    let done: Bool
    var bad = false
    var note: String?

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: !done ? "clock" : bad ? "xmark.circle.fill" : "checkmark.circle.fill")
                .foregroundStyle(!done ? Theme.textSecondary : bad ? Theme.danger : Theme.success)
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(done ? Theme.textPrimary : Theme.textSecondary)
                if done, !at.isNull { Text(Fmt.timeAgo(at)).font(.caption).foregroundStyle(Theme.textSecondary) }
                if let note { Text("“\(note)”").font(.caption).foregroundStyle(Theme.danger) }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(done ? (bad ? "Stopped" : "Done") : "Not yet")
    }
}
