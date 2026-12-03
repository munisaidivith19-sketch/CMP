import SwiftUI
import VEXONKit

// Complaint handling (mobile-kotlin screens/Complaints.kt): the authority list,
// the admin / chairman dashboard, the register form with supporting files, and the
// detail page with its timeline and the student's and authority's actions. The
// server decides who sees what (including whether an identity is visible).

enum ComplaintText {
    static let statuses = ["SUBMITTED", "IN_REVIEW", "IN_PROGRESS", "RESOLVED", "NOT_RESOLVED", "ESCALATED", "CANCELLED", "CLOSED"]

    static func category(_ c: String?) -> String { ComplaintCatalog.label(c ?? "") }
    static func role(_ r: String?) -> String { r.map { Role(rawValue: $0).label } ?? "" }
    static func status(_ s: String?) -> String { Fmt.label(s?.lowercased()) }
}

/// One complaint in a list (Android `ComplaintCard`).
struct ComplaintCard: View {
    let item: JSONValue
    var showDepartment = false

    var body: some View {
        NavigationLink(value: AppRoute("/complaints/\(item.id ?? "")")) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.bubble.fill").foregroundStyle(Theme.primary).accessibilityHidden(true)
                    Text(ComplaintText.category(item["category"].str) + (item["subCategory"].text.map { " · \(ComplaintCatalog.label($0))" } ?? ""))
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                    Spacer(minLength: 4)
                    StatusBadge(status: item["status"].str, label: ComplaintText.status(item["status"].str))
                }
                if item["anonymous"].bool {
                    Label("Anonymous", systemImage: "eye.slash").font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Text((item["complaintCode"].str ?? "") + (showDepartment ? " · \(item["department"].text ?? "College-wide")" : "")
                     + " · Assigned to \(ComplaintText.role(item["currentAuthorityRole"].str)) · Updated \(Fmt.timeAgo(item["updatedAt"]))")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassCard()
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(.pressable)
    }
}

// MARK: - Staff lists

/// `/complaints` for staff: the admin / chairman dashboard, else "assigned to you".
struct ComplaintsStaffView: View {
    let user: User

    var body: some View {
        if [.admin, .chairman].contains(user.role) { ComplaintDashboardView() } else { AuthorityComplaintsView() }
    }
}

private struct AuthorityComplaintsView: View {
    @Environment(AppModel.self) private var app
    @State private var page = 1
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Complaints currently waiting on your review.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: state, retry: load) { d in
                    let list = d["complaints"].list
                    if list.isEmpty {
                        EmptyCard(systemImage: "checkmark.circle", title: "Nothing assigned to you", message: "New complaints appear here the moment they're routed to you.")
                    }
                    ForEach(Array(list.enumerated()), id: \.offset) { _, c in ComplaintCard(item: c) }
                    PagerBar(page: page, pages: d["pagination"]["pages"].int ?? 1) { page = $0 }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Complaints assigned to you")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task(id: page) { await load() }
        .task { for await e in app.realtime.events() where e.name == "complaint:updated" { await load() } }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.complaintsJSON(["page": String(page), "limit": "12"]), keeping: state)
    }
}

private struct ComplaintDashboardView: View {
    @Environment(AppModel.self) private var app
    @State private var department = ""
    @State private var category = ""
    @State private var status = ""
    @State private var anonymous = ""
    @State private var page = 1
    @State private var dash: LoadState<JSONValue> = .idle
    @State private var list: LoadState<JSONValue> = .idle

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("College-wide complaint monitoring, filters and statistics.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: dash, retry: load) { d in
                    TileGrid {
                        StatTile(systemImage: "exclamationmark.bubble", label: "Total", value: Fmt.num(d["total"]))
                        StatTile(systemImage: "clock", label: "Open", value: Fmt.num(d["open"]), hint: "\(Fmt.num(d["pending"])) pending", color: Theme.warning)
                        StatTile(systemImage: "checkmark.circle", label: "Resolved", value: Fmt.num(d["resolved"]), color: Theme.success)
                        StatTile(systemImage: "arrow.up.right", label: "Escalated", value: Fmt.num(d["escalated"]), hint: "\(Fmt.num(d["cancelled"])) cancelled", color: Theme.info)
                    }
                }
                VStack(alignment: .leading, spacing: 12) {
                    Text("Filters").font(.headline)
                    Picker("Department", selection: reset($department)) {
                        Text("All departments").tag("")
                        ForEach(Campus.departments, id: \.self) { Text($0).tag($0) }
                    }
                    .pickerStyle(.menu)
                    ChipChoice(label: "Category", options: [(value: "", label: "All")] + ComplaintCatalog.categories.map { (value: $0, label: ComplaintCatalog.label($0)) },
                               selection: reset($category))
                    ChipChoice(label: "Status", options: [(value: "", label: "Any")] + ComplaintText.statuses.map { (value: $0, label: ComplaintText.status($0)) },
                               selection: reset($status))
                    ChipChoice(label: "Identity", options: [(value: "", label: "Anonymous & visible"), (value: "true", label: "Anonymous only"), (value: "false", label: "Visible only")],
                               selection: reset($anonymous))
                }
                .card()
                JSONStateView(state: list, retry: load) { d in
                    let items = d["complaints"].list
                    if items.isEmpty { EmptyCard(systemImage: "xmark.circle", title: "No complaints match these filters") }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, c in ComplaintCard(item: c, showDepartment: true) }
                    PagerBar(page: page, pages: d["pagination"]["pages"].int ?? 1) { page = $0 }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Complaints")
        .refreshable { await load() }
        .task(id: "\(department)|\(category)|\(status)|\(anonymous)|\(page)") { await load() }
    }

    private func reset(_ binding: Binding<String>) -> Binding<String> {
        Binding(get: { binding.wrappedValue }, set: { binding.wrappedValue = $0; page = 1 })
    }

    private func load() async {
        let scope: [String: String?] = ["department": department.isEmpty ? nil : department, "category": category.isEmpty ? nil : category]
        var query = scope
        query["page"] = String(page)
        query["limit"] = "15"
        query["status"] = status.isEmpty ? nil : status
        query["anonymous"] = anonymous.isEmpty ? nil : anonymous
        if dash.value == nil { dash = .loading }
        if list.value == nil { list = .loading }
        dash = await app.fetch(API.complaintDashboard(scope), keeping: dash)
        list = await app.fetch(API.complaintsJSON(query), keeping: list)
    }
}

// MARK: - Register

struct RegisterComplaintView: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var anonymous = false
    @State private var category = "academics"
    @State private var subCategory = ""
    @State private var escalateTo = ""
    @State private var description = ""
    @State private var attachments: [JSONValue] = []
    @State private var newFile: JSONValue?
    @State private var uploading = false
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let maxFiles = 5

    var body: some View {
        let subOptions = ComplaintCatalog.subcategories[category] ?? []
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Tell us what happened — we'll route it to the right authority.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Choose how your complaint will be submitted").font(Theme.Font.label)
                        SegmentedChoice(options: [(value: "true", label: "Anonymous"), (value: "false", label: "Visible")],
                                        selection: Binding(get: { anonymous ? "true" : "false" }, set: { anonymous = $0 == "true" }))
                        Text(anonymous
                             ? "Your identity will be hidden from the authorities handling the complaint. Your identity can only be accessed by authorized Chairman/Admin accounts according to the system’s privacy rules."
                             : "The responsible authority will be able to see your identity.")
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    // Dependent choices reset whenever the category changes (same as the web form).
                    ChipChoice(label: "Complaint category", options: ComplaintCatalog.categories.map { (value: $0, label: ComplaintCatalog.label($0)) },
                               selection: Binding(get: { category }, set: { category = $0; subCategory = ""; escalateTo = "" }))
                    if !subOptions.isEmpty {
                        ChipChoice(label: category == "academics" ? "Academic category" : "Select category",
                                   options: subOptions.map { (value: $0, label: ComplaintCatalog.label($0)) }, selection: $subCategory, error: errors["subCategory"])
                    }
                    ChipChoice(label: "Escalate to", options: (ComplaintCatalog.escalateTo[category] ?? []).map { (value: $0, label: ComplaintText.role($0)) },
                               selection: $escalateTo, error: errors["escalateTo"])
                    FormField(label: "Complaint description", text: $description, placeholder: "Describe what happened in detail…",
                              error: errors["description"], multiline: true, maxLength: 2000)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Upload supporting files").font(Theme.Font.label)
                        ForEach(Array(attachments.enumerated()), id: \.offset) { i, a in
                            HStack(spacing: 8) {
                                Image(systemName: "doc.fill").accessibilityHidden(true)
                                Text(a["name"].str ?? "File").font(.caption).lineLimit(1)
                                Spacer(minLength: 0)
                                Button { attachments.remove(at: i) } label: { Image(systemName: "xmark") }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel("Remove attachment")
                            }
                            .foregroundStyle(Theme.primary)
                            .padding(.horizontal, 12).padding(.vertical, 9)
                            .background(Theme.primary.opacity(0.1), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                        if attachments.count < Self.maxFiles {
                            AttachmentField(label: "Add file", kind: .photo, value: $newFile, uploading: $uploading)
                        }
                        Text("Images · max 5 MB each · up to \(Self.maxFiles) files").font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    Button { Task { await submit() } } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Submit complaint") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy || uploading)
                }
                .card()
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Register a complaint")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .dialogs(alert: $alert)
        .onChange(of: newFile) { _, file in
            guard let file, let body = AttachmentField.body(file) else { return }
            if attachments.count < Self.maxFiles { attachments.append(body) }
            newFile = nil
        }
    }

    private func submit() async {
        let subOptions = ComplaintCatalog.subcategories[category] ?? []
        let text = description.trimmingCharacters(in: .whitespacesAndNewlines)
        var e: [String: String] = [:]
        if !subOptions.isEmpty && subCategory.isEmpty { e["subCategory"] = "Required" }
        if escalateTo.isEmpty { e["escalateTo"] = "Required" }
        if text.isEmpty { e["description"] = "Please describe the complaint" } else if text.count < 10 { e["description"] = "At least 10 characters" }
        errors = e
        guard e.isEmpty else { return }
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "anonymous": .bool(anonymous), "category": .string(category), "subCategory": subCategory.isEmpty ? nil : .string(subCategory),
            "escalateTo": .string(escalateTo), "description": .string(text), "attachments": .array(attachments),
        ])
        switch await app.perform(API.createComplaintJSON(body)) {
        case .success(let c):
            dismiss()
            if let id = c.id { nav.push("/complaints/\(id)") }
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }
}

// MARK: - Detail

struct ComplaintDetailView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var state: LoadState<JSONValue> = .idle
    @State private var editing = false
    @State private var newStatus = "IN_REVIEW"
    @State private var comment = ""
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    private static let cancellable: Set<String> = ["SUBMITTED", "IN_REVIEW", "IN_PROGRESS"]
    private static let escalatable: Set<String> = ["SUBMITTED", "IN_REVIEW", "IN_PROGRESS", "ESCALATED", "RESOLVED"]
    private static let confirmable: Set<String> = ["IN_REVIEW", "IN_PROGRESS", "RESOLVED", "ESCALATED"]
    private static let authorityStatuses = [(value: "IN_REVIEW", label: "In review"), (value: "IN_PROGRESS", label: "In progress"), (value: "RESOLVED", label: "Resolved")]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: state, retry: load) { c in content(c) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value.map { ComplaintText.category($0["category"].str) } ?? "Complaint")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .task { for await e in app.realtime.events() where e.name == "complaint:updated" { await load() } }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    @ViewBuilder private func content(_ c: JSONValue) -> some View {
        let st = c["status"].str ?? ""
        let isOwner = c["student"].id == user.id
        let isAuthority = c["currentAuthorityUserId"].id == user.id || user.role == .admin
        let escalateAt = c["notResolvedAvailableAt"].date
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(c["complaintCode"].str ?? "").font(.caption.monospaced()).foregroundStyle(Theme.textSecondary)
                Spacer()
                StatusBadge(status: st, label: ComplaintText.status(st))
            }
            FlowLayout(spacing: 6) {
                if let sub = c["subCategory"].text { StatusPill(text: ComplaintCatalog.label(sub), color: Theme.textSecondary) }
                StatusPill(text: "Assigned to \(ComplaintText.role(c["currentAuthorityRole"].str))", color: Theme.primary)
                StatusPill(text: "Escalation level \(c["escalationLevel"].str ?? "")", color: Theme.info)
                if c["anonymous"].bool { StatusPill(text: "Anonymous", color: Theme.textSecondary) }
            }
            // Only an explicit `identityHidden: false` from the server reveals the student.
            let student = c["student"]
            if c["identityHidden"] == .bool(false), !student["name"].isNull, !isOwner {
                HStack(spacing: 10) {
                    AvatarView(name: student["name"].str, url: app.assetURL(student["avatar"].str), size: 36)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(student["name"].str ?? "").font(.subheadline.weight(.semibold))
                        Text("\(student["rollNo"].str ?? "") · \(student["department"].str ?? "")").font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                }
                .padding(10)
                .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .accessibilityElement(children: .combine)
            }
            Text(c["description"].str ?? "").font(.subheadline)
            let files = c["attachments"].list
            if !files.isEmpty {
                Text("Supporting files").font(Theme.Font.label)
                FlowLayout(spacing: 6) {
                    ForEach(Array(files.enumerated()), id: \.offset) { _, a in
                        if let url = app.assetURL(a["url"].str) {
                            Link(destination: url) {
                                Label(a["name"].text ?? "File", systemImage: "doc.fill").font(.caption).lineLimit(1)
                                    .padding(.horizontal, 12).padding(.vertical, 7)
                                    .background(Theme.primary.opacity(0.1), in: Capsule())
                            }
                            .accessibilityLabel("Open \(a["name"].str ?? "file")")
                        }
                    }
                }
            }
            Text("Submitted \(Fmt.dateTime(c["createdAt"])) · Last updated \(Fmt.timeAgo(c["updatedAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)

            if isOwner {
                Divider()
                FlowLayout(spacing: 8) {
                    if Self.cancellable.contains(st) {
                        Button("Cancel", role: .destructive) {
                            confirm = ConfirmPrompt(title: "Cancel this complaint?", message: "This withdraws the complaint immediately.",
                                                    confirm: "Cancel complaint", destructive: true) { Task { await act(API.cancelComplaintJSON(id: id), done: "Complaint cancelled", leave: true) } }
                        }
                        .buttonStyle(.secondaryGlass)
                    }
                    if Self.escalatable.contains(st) {
                        Button("Not resolved") { Task { await act(API.markComplaintNotResolved(id: id), done: "Escalated to the next authority") } }
                            .buttonStyle(.secondaryGlass)
                            .disabled((escalateAt ?? .distantFuture) > Date())
                    }
                    if Self.confirmable.contains(st) {
                        Button("Resolved") { Task { await act(API.markComplaintResolved(id: id), done: "Marked as resolved — thanks for confirming") } }
                            .buttonStyle(.primary)
                    }
                }
                .disabled(busy)
                if Self.escalatable.contains(st), let escalateAt, escalateAt > Date() {
                    TimelineView(.periodic(from: .now, by: 30)) { ctx in
                        let left = max(0, Int(escalateAt.timeIntervalSince(ctx.date)))
                        if left > 0 {
                            Label("Escalation available in \(left / 3600)h \((left % 3600) / 60)m", systemImage: "clock")
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                    }
                }
            }

            if isAuthority && !isOwner && !["CANCELLED", "CLOSED"].contains(st) {
                Divider()
                if editing {
                    Text("Update complaint status").font(.headline)
                    ChipChoice(label: nil, options: Self.authorityStatuses, selection: $newStatus)
                    FormField(label: "Comment (shared with the student)", text: $comment, multiline: true, maxLength: 500)
                    HStack(spacing: 8) {
                        Button("Cancel") { editing = false }.buttonStyle(.secondaryGlass)
                        Button("Save") {
                            let note = comment.trimmingCharacters(in: .whitespacesAndNewlines)
                            let body = JSONValue.obj(["status": .string(newStatus), "comment": note.isEmpty ? nil : .string(note)])
                            Task { await act(API.authorityUpdateComplaint(id: id, body), done: "Status updated — the student has been notified") }
                        }
                        .buttonStyle(.primary)
                    }
                    .disabled(busy)
                } else {
                    Button("Update status") { newStatus = "IN_REVIEW"; comment = ""; editing = true }.buttonStyle(.secondaryGlass)
                }
            }
        }
        .card()
        SectionHeader(title: "Timeline")
        timeline(c["history"].list).card()
    }

    @ViewBuilder private func timeline(_ history: [JSONValue]) -> some View {
        if history.isEmpty {
            Text("No history yet.").font(.footnote).foregroundStyle(Theme.textSecondary)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(history.enumerated()), id: \.offset) { _, h in
                    let action = h["action"].str ?? ""
                    let done = ["resolved", "closed"].contains(action)
                    let bad = ["not_resolved", "cancelled"].contains(action)
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: done ? "checkmark.circle.fill" : bad ? "xmark.circle.fill" : "clock.fill")
                            .foregroundStyle(done ? Theme.success : bad ? Theme.danger : Theme.primary)
                            .frame(width: 28, height: 28)
                            .background(Theme.primary.opacity(0.1), in: Circle())
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Self.historyLabel(h)).font(.footnote.weight(.semibold))
                            Text(Fmt.timeAgo(h["timestamp"])).font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    static func historyLabel(_ h: JSONValue) -> String {
        switch h["action"].str {
        case "submitted": return "Complaint submitted · assigned to \(ComplaintText.role(h["newAuthority"].str))"
        case "authority_update":
            return "\(ComplaintText.role(h["actorRole"].str)) updated status to \(ComplaintText.status(h["newStatus"].str))" + (h["comment"].text.map { " — “\($0)”" } ?? "")
        case "not_resolved": return "Marked not resolved — no further escalation available"
        case "escalated": return "Escalated from \(ComplaintText.role(h["previousAuthority"].str)) to \(ComplaintText.role(h["newAuthority"].str))"
        case "resolved": return "Marked resolved"
        case "closed": return "Student confirmed resolution — complaint closed"
        case "cancelled": return "Complaint cancelled by the student"
        case "identity_accessed": return "Identity accessed by \(ComplaintText.role(h["actorRole"].str))"
        default: return Fmt.label(h["action"].str)
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.complaint(id: id), keeping: state)
    }

    private func act(_ endpoint: Endpoint<JSONValue>, done: String, leave: Bool = false) async {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success:
            editing = false
            if leave { dismiss() } else {
                alert = AlertMessage(title: done)
                await load()
            }
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}
