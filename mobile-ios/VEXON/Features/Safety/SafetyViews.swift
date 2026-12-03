import SwiftUI
import VEXONKit

// MARK: - Campus SOS

/// `/sos`: anyone can raise an emergency alert; responders (security, admin, HOD,
/// principal, chairman) see the live feed and acknowledge / resolve
/// (mobile-kotlin screens/Parity.kt `SosScreen`). The server decides who sees what.
struct SOSView: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var raising = false
    @State private var filter = ""
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var prompt: TextPrompt?
    @State private var choose: JSONValue?

    static let responderRoles: Set<Role> = [.security, .admin, .hod, .principal, .chairman]
    private var responder: Bool { Self.responderRoles.contains(user.role) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(responder ? "Live emergency dispatch & responder feed" : "Rapid emergency alert system")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                VStack(alignment: .leading, spacing: 10) {
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Need immediate emergency help?").font(.headline).foregroundStyle(Theme.danger)
                            Text("Press below to alert Security & Administration instantly.").font(.footnote)
                        }
                    } icon: {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.danger).font(.title2)
                    }
                    Button { raising = true } label: { Label("Trigger emergency SOS", systemImage: "exclamationmark.triangle.fill") }
                        .buttonStyle(.primary)
                        .accessibilityIdentifier("sos.raise")
                }
                .padding(Theme.Spacing.xl)
                .frosted(cornerRadius: Theme.cornerRadius, tint: Theme.danger)
                if responder {
                    SegmentedChoice(options: [("", "All"), ("active", "Active"), ("acknowledged", "Acked"), ("resolved", "Resolved")].map { (value: $0.0, label: $0.1) },
                                    selection: $filter)
                    JSONStateView(state: state, retry: load) { data in
                        let items = data["items"].list
                        if items.isEmpty {
                            EmptyCard(systemImage: "checkmark.circle", title: "No emergency alerts", message: "All clear on campus. Live alerts appear here.")
                        } else {
                            VStack(spacing: Theme.Spacing.m) {
                                ForEach(Array(items.enumerated()), id: \.offset) { _, a in alertCard(a) }
                            }
                        }
                    }
                } else {
                    Text("Your alert goes to security, the wardens, HODs, the principal and the chairman at once. You will get a notification when someone acknowledges it.")
                        .font(.footnote).foregroundStyle(Theme.textSecondary).card()
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Campus SOS")
        .refreshable { await load() }
        .task(id: filter) {
            guard responder else { return }
            state = .loading
            // The responder feed refreshes every 10 s, and at once on a new or updated alert.
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .task {
            guard responder else { return }
            for await e in app.realtime.events() where ["sos:new", "sos:updated"].contains(e.name) { await load() }
        }
        .sheet(isPresented: $raising) { RaiseSOSSheet() }
        .confirmationDialog("Close this alert", isPresented: Binding(get: { choose != nil }, set: { if !$0 { choose = nil } }), titleVisibility: .visible, presenting: choose) { a in
            Button("Resolved") { askResolution(a, "resolved") }
            Button("False alarm") { askResolution(a, "false_alarm") }
            Button("Cancel", role: .cancel) {}
        }
        .dialogs(alert: $alert, prompt: $prompt)
    }

    @ViewBuilder private func alertCard(_ a: JSONValue) -> some View {
        let status = a["status"].str ?? ""
        let u = a["user"]
        let tone: Color = switch status {
        case "active": Theme.danger
        case "acknowledged": Theme.warning
        case "resolved": Theme.success
        default: Theme.textSecondary
        }
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("\(Fmt.label(a["type"].str)) alert").font(.headline)
                Spacer()
                StatusPill(text: Fmt.label(status), color: tone)
            }
            HStack(spacing: 8) {
                AvatarView(name: u["name"].str, url: nil, size: 30)
                Text("\(u["name"].str ?? "Someone") · \(a["department"].str ?? u["department"].str ?? "Campus")\(a["section"].text.map { " - \($0)" } ?? "") · \(Fmt.timeAgo(a["createdAt"]))")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
            }
            if let note = a["note"].text { Text("“\(note)”").font(.subheadline) }
            if let lat = a["location"]["lat"].str, let lng = a["location"]["lng"].str,
               let url = URL(string: "https://maps.apple.com/?ll=\(lat),\(lng)&q=SOS") {
                Link(destination: url) { Label("Open location", systemImage: "mappin.and.ellipse") }.font(.footnote.weight(.semibold))
            }
            if let by = a["acknowledgedBy"]["name"].text { Text("Acknowledged by \(by)").font(.caption).foregroundStyle(Theme.warning) }
            if let r = a["resolutionNote"].text { Text("Resolution: \(r)").font(.caption).foregroundStyle(Theme.success) }
            if ["active", "acknowledged"].contains(status) {
                HStack(spacing: 8) {
                    if status == "active" {
                        Button("Acknowledge") { Task { await ack(a) } }.buttonStyle(.primary).disabled(busy)
                    }
                    Button("Resolve") { choose = a }.buttonStyle(.secondaryGlass).disabled(busy)
                }
            }
        }
        .glassCard()
        .overlay {
            if status == "active" {
                RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.danger.opacity(0.6), lineWidth: 1.5)
            }
        }
    }

    private func load() async {
        state = await app.fetch(API.sosAlerts(["status": filter.isEmpty ? nil : filter]), keeping: state)
    }

    private func ack(_ a: JSONValue) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.ackSos(id: a.id ?? "")) {
        case .success:
            alert = AlertMessage(title: "Acknowledged", message: "The person who raised it has been told help is on the way.")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not acknowledge", message: f.message) }
        }
    }

    private func askResolution(_ a: JSONValue, _ status: String) {
        prompt = TextPrompt(title: status == "resolved" ? "Resolve alert" : "Mark as false alarm", message: "Resolution note (required)",
                            placeholder: "What happened?", confirm: "Close alert", required: true, destructive: false) { note in
            Task {
                busy = true
                defer { busy = false }
                switch await app.perform(API.resolveSos(id: a.id ?? "", ["status": .string(status), "resolutionNote": .string(note)])) {
                case .success: await load()
                case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not close the alert", message: f.message) }
                }
            }
        }
    }
}

private struct RaiseSOSSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var type = "medical"
    @State private var note = ""
    @State private var sending = false
    @State private var alert: AlertMessage?
    @State private var sent = false

    private static let types = [("medical", "Medical emergency", "cross.case.fill"), ("security", "Security threat", "shield.lefthalf.filled"),
                                ("fire", "Fire hazard", "flame.fill"), ("ragging", "Ragging / harassment", "hand.raised.fill"),
                                ("other", "Other immediate help", "exclamationmark.bubble.fill")]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    Text("Alerts campus security and administration immediately.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                    Text("Emergency type").font(Theme.Font.label)
                    VStack(spacing: 8) {
                        ForEach(Self.types, id: \.0) { value, label, icon in
                            Button { type = value } label: {
                                HStack {
                                    Image(systemName: icon).foregroundStyle(Theme.danger).frame(width: 28)
                                    Text(label).foregroundStyle(Theme.textPrimary)
                                    Spacer()
                                    if type == value { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.primary) }
                                }
                                .padding(14)
                                .frosted(cornerRadius: Theme.Radius.medium, tint: type == value ? Theme.primary : nil)
                            }
                            .buttonStyle(.pressable)
                            .accessibilityAddTraits(type == value ? .isSelected : [])
                        }
                    }
                    FormField(label: "Details (optional)", text: $note, placeholder: "Where are you? What happened?", multiline: true, maxLength: 300)
                    Button { Task { await send() } } label: {
                        if sending { ProgressView().tint(.white) } else { Label("Send SOS now", systemImage: "exclamationmark.triangle.fill") }
                    }
                    .buttonStyle(.primary)
                    .disabled(sending)
                }
                .padding()
            }
            .screenBackground()
            .navigationTitle("Emergency SOS alert")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(sending) } }
            .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil; if sent { dismiss() } } })) {
                Button("OK", role: .cancel) {}
            } message: { if let m = alert?.message { Text(m) } }
        }
        .interactiveDismissDisabled(sending)
        .glassSheet()
    }

    private func send() async {
        sending = true
        defer { sending = false }
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        switch await app.perform(API.createSos(.obj(["type": .string(type), "note": trimmed.isEmpty ? nil : .string(trimmed)]))) {
        case .success:
            sent = true
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            alert = AlertMessage(title: "Emergency alert sent", message: "Campus security, wardens and management have been notified immediately.")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Failed to send SOS", message: f.message) }
        }
    }
}

// MARK: - Hostel

/// `/hostel`: who is inside and outside campus right now (admin, principal, dean,
/// AO, chairman, warden — enforced by the server).
struct HostelView: View {
    @Environment(AppModel.self) private var app
    @State private var gender = ""
    @State private var status = "outside"
    @State private var search = ""
    @State private var summary: LoadState<JSONValue> = .idle
    @State private var list: LoadState<JSONValue> = .idle
    @FocusState private var searchFocused: Bool

    var body: some View {
        if let role = app.user?.role, !CampusView.hostelRoles.contains(role) {
            EmptyCard(systemImage: "bed.double", title: "Not available for your role").padding().screenBackground().navigationTitle("Hostel")
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    Text("Who is inside and outside campus right now.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                    searchField
                    SegmentedChoice(options: [("", "Everyone"), ("male", "Boys"), ("female", "Girls")].map { (value: $0.0, label: $0.1) }, selection: $gender)
                    JSONStateView(state: summary, retry: loadSummary) { s in
                        let counts = gender == "male" ? s["boys"] : gender == "female" ? s["girls"] : s
                        GlassGroup {
                            HStack(spacing: Theme.Spacing.m) {
                                countTile("all", "Hostelers", counts["total"], "bed.double")
                                countTile("inside", "Inside", counts["inside"], "building.2")
                                countTile("outside", "Outside", counts["outside"], "figure.walk.departure")
                            }
                        }
                    }
                    JSONStateView(state: list, retry: loadList) { d in
                        let rows = d["students"].list
                        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                            if rows.isEmpty {
                                EmptyCard(systemImage: "bed.double", title: status == "outside" ? "Everyone is on campus" : "No hostelers found")
                            }
                            if (d["total"].int ?? 0) > rows.count {
                                Text("Showing \(rows.count) of \(d["total"].int ?? 0) — search to narrow down.").font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                            ForEach(Array(rows.enumerated()), id: \.offset) { _, st in studentRow(st) }
                        }
                    }
                }
                .padding()
            }
            .screenBackground()
            .navigationTitle("Hostel")
            .scrollDismissesKeyboard(.interactively)
            .refreshable {
                await loadSummary()
                await loadList()
            }
            .task {
                while !Task.isCancelled {
                    await loadSummary()
                    try? await Task.sleep(for: .seconds(60))
                }
            }
            .task(id: "\(gender)|\(status)|\(search)") {
                if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
                guard !Task.isCancelled else { return }
                // Keep the current rows on screen while the next search loads; swapping them
                // for a spinner on every keystroke rebuilt the screen and dropped the keyboard.
                if list.value == nil { list = .loading }
                await loadList()
            }
        }
    }

    /// Search box inside the screen (like Android's), so it keeps focus while results reload.
    private var searchField: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(Theme.textSecondary).accessibilityHidden(true)
            TextField("Search name or roll no.", text: $search)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .focused($searchFocused)
                .accessibilityIdentifier("hostel.search")
            if !search.isEmpty {
                Button { search = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.textSecondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 48)
        .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { searchFocused = true }
    }

    private func countTile(_ value: String, _ label: String, _ n: JSONValue, _ icon: String) -> some View {
        Button { status = value } label: {
            StatTile(systemImage: icon, label: label, value: Fmt.num(n), color: status == value ? Theme.primary : Theme.textSecondary)
                .overlay {
                    if status == value {
                        RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.primary, lineWidth: 1.5)
                    }
                }
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(status == value ? .isSelected : [])
    }

    private func studentRow(_ st: JSONValue) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                AvatarView(name: st["name"].str, url: nil, size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    Text(st["name"].str ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(st["rollNo"].str ?? "—") · \(st["department"].str ?? "")\(st["year"].text.map { " · Y\($0)" } ?? "")\(st["section"].text.map { " · Sec \($0)" } ?? "")")
                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                if let phone = st["phone"].text, let url = URL(string: "tel:\(phone.filter { $0.isNumber || $0 == "+" })") {
                    Link(destination: url) {
                        Image(systemName: "phone.fill").foregroundStyle(Theme.primary).frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Call \(st["name"].str ?? "")")
                }
            }
            if status == "outside" {
                HStack(spacing: 6) {
                    Text("Left \(Fmt.dateTime(st["leftAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                    if !st["returnBy"].isNull { StatusPill(text: "due \(Fmt.classDay(st["returnBy"]))", color: Theme.info) }
                }
            }
        }
        .glassCard()
        .accessibilityElement(children: .combine)
    }

    private func loadSummary() async { summary = await app.fetch(API.hostelSummary(), keeping: summary) }

    private func loadList() async {
        // Roll numbers are stored with 0–9, but Hindi and other Indian keyboards type their own
        // digits (११०२); turn any decimal digit into its ASCII form before searching.
        let q = String(search.trimmingCharacters(in: .whitespaces).map { c -> Character in
            guard let d = c.wholeNumberValue, c.unicodeScalars.count == 1,
                  c.unicodeScalars.first?.properties.numericType == .decimal else { return c }
            return Character(String(d))
        })
        list = await app.fetch(API.hostelStudents(["status": status, "gender": gender.isEmpty ? nil : gender, "q": q.isEmpty ? nil : q, "limit": "100"]), keeping: list)
    }
}
