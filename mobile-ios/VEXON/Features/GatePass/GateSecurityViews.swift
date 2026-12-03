import AudioToolbox
import SwiftUI
import VEXONKit

// Security at the gate: the console, the OUT / Return verification pages, fast
// scanning and the in / out lists (mobile-kotlin GatePass.kt + FastGateScan.kt).
// The server alone decides whether a code is valid; the app shows its answer.

enum GateMode { case `in`, out }

/// A verification result held by the security screens.
private struct Verify {
    var data: JSONValue = .null
    var credential: String?
    var problems: [String] = []
    var done = false

    var valid: Bool { data["valid"].bool }
    var pass: JSONValue { data["pass"] }
    var allProblems: [String] { problems + data["problems"].strings }
}

private struct ResultBanner: View {
    let valid: Bool
    let text: String

    var body: some View {
        Label(text, systemImage: valid ? "checkmark.circle.fill" : "xmark.circle.fill")
            .font(.headline)
            .foregroundStyle(valid ? Theme.success : Theme.danger)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background((valid ? Theme.success : Theme.danger).opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
    }
}

/// Scan, fast scan, or type the code: one card shared by the console and the verify pages.
private struct VerifyCard: View {
    @Binding var code: String
    let placeholder: String
    let maxLength: Int
    let verifying: Bool
    let onScan: () -> Void
    let onFast: () -> Void
    let onVerify: () -> Void
    var uppercase = true

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button(action: onScan) { Label("Scan QR code", systemImage: "qrcode.viewfinder") }.buttonStyle(.primary)
            Button(action: onFast) { Label("Fast scan (no taps)", systemImage: "bolt.fill") }.buttonStyle(.secondaryGlass)
            Text("Fast scan keeps the camera on and records each student’s exit or return as soon as their QR is seen.")
                .font(.caption).foregroundStyle(Theme.textSecondary)
            HStack {
                Rectangle().fill(Color.primary.opacity(0.12)).frame(height: 1)
                Text("or enter code manually").font(.caption).foregroundStyle(Theme.textSecondary).fixedSize()
                Rectangle().fill(Color.primary.opacity(0.12)).frame(height: 1)
            }
            FormField(label: "Code", text: $code, placeholder: placeholder, maxLength: maxLength)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .onSubmit(onVerify)
                .onChange(of: code) { _, v in
                    let up = uppercase ? v.uppercased() : v
                    if up != v { code = up }
                }
            Button(action: onVerify) {
                if verifying { ProgressView().tint(.white) } else { Label("Verify", systemImage: "checkmark.shield") }
            }
            .buttonStyle(.primary)
            .disabled(verifying || code.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .card()
    }
}

// MARK: - Console

struct SecurityConsoleView: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var dash: LoadState<JSONValue> = .idle
    @State private var code = ""
    @State private var scanning = false
    @State private var fast = false
    @State private var result: Verify?
    @State private var verifying = false
    @State private var recording = false
    @State private var alert: AlertMessage?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text("Verify a student's exit code, or use Return verification when they come back.")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: dash, retry: load) { d in
                    GlassGroup {
                        HStack(spacing: Theme.Spacing.m) {
                            StatTile(systemImage: "building.2", label: "Inside", value: Fmt.num(d["inside"]), color: Theme.success)
                            StatTile(systemImage: "figure.walk.departure", label: "Outside", value: Fmt.num(d["outside"]), color: Theme.warning)
                            StatTile(systemImage: "door.left.hand.open", label: "Left today", value: Fmt.num(d["leftToday"]))
                        }
                    }
                }
                Text("Verify a gate pass").font(Theme.Font.sectionTitle)
                VerifyCard(code: $code, placeholder: "A4G5", maxLength: 4, verifying: verifying,
                           onScan: { scanning = true }, onFast: { fast = true }, onVerify: { Task { await check(code) } })
                if let r = result { resultCard(r) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Security console")
        .refreshable { await load() }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(30))
            }
        }
        .sheet(isPresented: $scanning) {
            QRScannerSheet(title: "Scan gate pass QR") { value in
                if let problem = GateQr.scanProblem(value, expected: .exit) {
                    result = Verify(problems: [problem])
                } else {
                    Task { await check(value) }
                }
            }
        }
        .fullScreenCover(isPresented: $fast, onDismiss: { Task { await load() } }) { FastGateScanSheet() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private func resultCard(_ r: Verify) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ResultBanner(valid: r.valid || r.done, text: r.done ? "Recorded" : r.valid ? "Valid pass" : "Not valid")
            ForEach(r.allProblems, id: \.self) { FieldError(text: $0) }
            if !r.valid && !r.done {
                Button { scanning = true } label: { Label("Scan again", systemImage: "qrcode.viewfinder") }.buttonStyle(.secondaryGlass)
            }
            if !r.pass.isNull {
                StudentLine(student: r.pass["student"])
                Text("\(GatePass.title(r.pass)) · \(Fmt.classDay(r.pass["fromDate"])) → \(Fmt.classDay(r.pass["toDate"]))")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
                if !r.done && r.data["nextAction"].str == "out" {
                    Button { Task { await recordOut(r) } } label: {
                        if recording { ProgressView().tint(.white) } else { Label("OUT — record exit", systemImage: "arrow.up.to.line") }
                    }
                    .buttonStyle(.primary)
                    .disabled(recording)
                }
                if r.data["returnRequired"].bool {
                    Callout(text: "This student is outside. To record their return, scan their Return QR or enter their Return Code.",
                            systemImage: "exclamationmark.triangle", color: Theme.warning)
                    Button { nav.push("/gate-pass/in") } label: { Label("Return verification", systemImage: "arrow.down.to.line") }
                        .buttonStyle(.secondaryGlass)
                }
            }
        }
        .card()
    }

    private func load() async {
        if dash.value == nil { dash = .loading }
        dash = await app.fetch(API.securityDashboard(), keeping: dash)
    }

    private func check(_ raw: String) async {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return }
        verifying = true
        defer { verifying = false }
        switch await app.perform(API.verifyGatePass(code: value)) {
        case .success(let data): result = Verify(data: data, credential: value)
        case .failure(let f): if !f.isCancelled { result = Verify(problems: [f.message]) }
        }
    }

    private func recordOut(_ r: Verify) async {
        recording = true
        defer { recording = false }
        switch await app.perform(API.recordGateOut(id: r.pass.id ?? "", code: r.credential ?? "")) {
        case .success:
            alert = AlertMessage(title: "OUT recorded", message: "Have a safe trip.")
            var done = r
            done.done = true
            done.data = r.data.setting("nextAction", nil)
            result = done
            code = ""
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not record", message: f.message) }
        }
    }
}

// MARK: - OUT / Return verification pages

/// The guard's dedicated OUT page (exit code) and Return verification page (return QR / code).
struct GateVerifyView: View {
    let mode: GateMode
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var scanning = false
    @State private var fast = false
    @State private var result: Verify?
    @State private var verifying = false
    @State private var recording = false
    @State private var alert: AlertMessage?

    private var isReturn: Bool { mode == .in }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(isReturn ? "Scan the student's Return QR or enter their Return Code." : "Ask the student for their code, then confirm they’re leaving.")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                VerifyCard(code: $code, placeholder: isReturn ? "Return code" : "A4G5", maxLength: isReturn ? 80 : 4, verifying: verifying,
                           onScan: { scanning = true }, onFast: { fast = true }, onVerify: { Task { await check(code) } },
                           uppercase: !(isReturn && code.lowercased().hasPrefix("ccrt:")))
                if let r = result { resultCard(r) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(isReturn ? "Return verification" : "Student OUT")
        .sheet(isPresented: $scanning) {
            QRScannerSheet(title: isReturn ? "Scan return QR" : "Scan gate pass QR") { value in
                if let problem = GateQr.scanProblem(value, expected: isReturn ? .return : .exit) {
                    result = Verify(problems: [problem])
                } else {
                    Task { await check(value) }
                }
            }
        }
        .fullScreenCover(isPresented: $fast) { FastGateScanSheet() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private func resultCard(_ r: Verify) -> some View {
        let matches = r.data["nextAction"].str == (isReturn ? "inside" : "out")
        let student = r.pass["student"]
        VStack(alignment: .leading, spacing: 12) {
            ResultBanner(valid: r.valid, text: r.valid ? (isReturn ? "Return verification ready" : "Valid pass") : "Not valid")
            ForEach(r.allProblems, id: \.self) { FieldError(text: $0) }
            if !r.valid {
                Button { scanning = true } label: { Label("Scan again", systemImage: "qrcode.viewfinder") }.buttonStyle(.secondaryGlass)
            }
            if !r.pass.isNull {
                HStack {
                    StudentLine(student: student)
                    if !isReturn { StatusBadge(status: r.pass["status"].str) }
                }
                if isReturn {
                    FactsGrid(rows: [
                        ("Department", student["department"].str),
                        ("Year", GatePass.yearLabel(student["year"])),
                        ("Section", student["section"].str),
                        ("Gate pass", r.data["passRef"].str),
                        ("Status", "Return verification ready"),
                    ])
                } else {
                    Text("\(GatePass.isEmergency(r.pass) ? "Emergency gate pass" : GatePass.regardingLabel(r.pass["regarding"].str)) · \(Fmt.classDay(r.pass["fromDate"])) → \(Fmt.classDay(r.pass["toDate"]))")
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                }
                if r.valid && !matches && !isReturn {
                    Callout(text: "This student is already outside — use Return verification when they come back.",
                            systemImage: "exclamationmark.triangle", color: Theme.warning)
                }
                if matches {
                    Button { Task { await confirm(r) } } label: {
                        if recording { ProgressView().tint(.white) } else {
                            Label(isReturn ? "Student is inside" : "Confirm OUT", systemImage: isReturn ? "arrow.down.to.line" : "arrow.up.to.line")
                        }
                    }
                    .buttonStyle(.primary)
                    .disabled(recording)
                }
            }
        }
        .card()
    }

    private func check(_ raw: String) async {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return }
        verifying = true
        defer { verifying = false }
        let endpoint = isReturn ? API.verifyReturnCredential(code: value) : API.verifyGatePass(code: value)
        switch await app.perform(endpoint) {
        case .success(let data): result = Verify(data: data, credential: value)
        case .failure(let f): if !f.isCancelled { result = Verify(problems: [f.message]) }
        }
    }

    private func confirm(_ r: Verify) async {
        recording = true
        defer { recording = false }
        let id = r.pass.id ?? "", credential = r.credential ?? ""
        switch await app.perform(isReturn ? API.recordGateIn(id: id, code: credential) : API.recordGateOut(id: id, code: credential)) {
        case .success:
            result = nil
            code = ""
            alert = isReturn
                ? AlertMessage(title: "Return recorded", message: "The parent and class faculty have been notified.")
                : AlertMessage(title: "OUT recorded", message: "Have a safe trip.")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not record", message: f.message) }
        }
    }
}

// MARK: - Fast scan

/// Supermarket-style gate scanning: the camera stays on and every QR shown to it is
/// verified AND recorded in one server call (exit for a gate pass QR, return for a
/// Return QR). Each scan has its own id, so a retry after a dropped connection can
/// never record twice. An unclear answer is asked again for about a minute; after
/// that the guard is told to check the student's pass.
struct FastGateScanSheet: View {
    @Environment(AppModel.self) private var app
    @State private var items: [Item] = []
    @State private var gate = GateQr.RepeatGate()
    @State private var flash: String?
    /// Finished scans by outcome, since the scanner was opened (the rows show only the last ones).
    @State private var totals: [String: Int] = [:]

    /// Rows kept on screen; the counters cover every scan.
    private static let keepRows = 12
    private static let unfinished: Set<String> = ["sending", "checking"]

    struct Item: Identifiable, Equatable {
        let id: String
        var outcome: String
        var message: String
        var name: String?
        var roll: String?
        var direction: String?
        var at = Date()
    }

    /// Pauses between asks while a scan's result is unclear (about a minute in all).
    private static let confirmWaits: [Double] = [0, 1, 2, 4, 8, 15, 30]

    var body: some View {
        QRScannerSheet(title: "Fast scan — exit & return", continuous: true, flash: flash, onScan: receive) {
            let ok = totals["success"] ?? 0
            let rep = totals["duplicate"] ?? 0
            let bad = (totals["rejected"] ?? 0) + (totals["failed"] ?? 0)
            let open = items.filter { Self.unfinished.contains($0.outcome) }.count
            let unsure = totals["unknown"] ?? 0
            Text("\(ok) recorded · \(rep) repeat · \(bad) refused" + (open > 0 ? " · \(open) checking" : "") + (unsure > 0 ? " · \(unsure) not confirmed" : ""))
                .font(.footnote.weight(.semibold)).foregroundStyle(.white)
                .padding(.horizontal, 12).padding(.vertical, 5)
                .background(Color.black.opacity(0.6), in: Capsule())
            if !items.isEmpty {
                ScrollView {
                    VStack(spacing: 6) {
                        ForEach(Array(items.enumerated()), id: \.element.id) { i, item in row(item, big: i == 0) }
                    }
                }
                .frame(maxHeight: 230)
            }
        }
    }

    private func row(_ item: Item, big: Bool) -> some View {
        let bg: Color = switch item.outcome {
        case "success": Color(hex: 0x047857)
        case "duplicate", "unknown": Color(hex: 0xB45309)
        case "sending", "checking": Color.black.opacity(0.7)
        default: Color(hex: 0xBE123C)
        }
        return HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name.map { [$0, item.roll].compactMap { $0 }.joined(separator: " · ") } ?? item.message)
                    .font(big ? .headline : .subheadline.weight(.bold)).lineLimit(1)
                if item.name != nil { Text(item.message).font(.caption).lineLimit(1).opacity(0.9) }
            }
            Spacer(minLength: 0)
            if item.outcome == "success" {
                Text(item.direction == "in" ? "IN" : "OUT").font(.caption.weight(.heavy))
                    .padding(.horizontal, 8).padding(.vertical, 2).background(Color.white.opacity(0.2), in: Capsule())
            }
            Text(item.at.formatted(date: .omitted, time: .standard)).font(.caption2).opacity(0.7)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 12).padding(.vertical, big ? 10 : 6)
        .background(bg.opacity(0.92), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private func receive(_ payload: String) {
        // The same QR held in view is sent once; the next student can follow at once.
        guard gate.accept(payload, now: ProcessInfo.processInfo.systemUptime) else { return }
        let id = GateQr.newScanId()
        items.insert(Item(id: id, outcome: "sending", message: "Checking…"), at: 0)
        // A scan still waiting for its answer is never dropped from the list.
        while items.count > Self.keepRows, let oldest = items.lastIndex(where: { !Self.unfinished.contains($0.outcome) }) {
            items.remove(at: oldest)
        }
        Task { await send(id: id, payload: payload) }
    }

    private func send(id: String, payload: String) async {
        // Same scanId every time, so the server records this scan at most once.
        for wait in Self.confirmWaits {
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            if Task.isCancelled { return }
            switch await app.perform(API.submitGateScan(scanId: id, payload: payload)) {
            case .success(let r):
                if r["pending"].bool {
                    replace(id) { $0.outcome = "checking"; $0.message = "Checking with the server…" }
                    continue
                }
                let outcome = r["outcome"].str ?? "failed"
                replace(id) {
                    $0.outcome = outcome
                    $0.message = r["message"].str ?? ""
                    $0.name = r["student"]["name"].str
                    $0.roll = r["student"]["rollNo"].str
                    $0.direction = r["direction"].str
                }
                show(outcome)
                return
            case .failure(let f):
                if f.isCancelled { return }
                let unclear = f.error.isConnectivity || (f.error.status ?? 0) >= 500 || f.error.status == 429
                if !unclear {
                    // A clear refusal (e.g. signed out, not allowed): nothing was recorded.
                    replace(id) { $0.outcome = "failed"; $0.message = f.message }
                    show("failed")
                    return
                }
                replace(id) { $0.outcome = "checking"; $0.message = "Checking with the server…" }
            }
        }
        replace(id) { $0.outcome = "unknown"; $0.message = "Could not confirm — check this student's gate pass before letting them pass." }
        show("unknown")
    }

    private func replace(_ id: String, _ change: (inout Item) -> Void) {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return }
        change(&items[i])
    }

    /// A short sound and a coloured flash, so the guard does not need to read the screen.
    private func show(_ outcome: String) {
        switch outcome {
        case "success": AudioServicesPlaySystemSound(1057)
        case "duplicate": AudioServicesPlaySystemSound(1052)
        default: AudioServicesPlaySystemSound(1053)
        }
        let notifier = UINotificationFeedbackGenerator()
        notifier.notificationOccurred(outcome == "success" ? .success : outcome == "duplicate" ? .warning : .error)
        totals[outcome, default: 0] += 1
        flash = outcome == "unknown" ? "failed" : outcome
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            if flash == outcome { flash = nil }
        }
    }
}

// MARK: - Security home lists

/// Opened from a Security home card: who it counts (in / out / left today), with each leave period.
struct GateStudentsView: View {
    let view: String
    @Environment(AppModel.self) private var app
    @State private var search = ""
    @State private var page = 1
    @State private var state: LoadState<JSONValue> = .idle

    private var spec: (title: String, subtitle: String, empty: String) {
        switch view {
        case "in": return ("Students in", "On campus now · last leave period", "No students on campus")
        case "out": return ("Students out", "Outside campus now · leave period", "Everyone is on campus")
        default: return ("Left today", "Students who went out today", "No one has left today")
        }
    }

    var body: some View {
        if !["in", "out", "left"].contains(view) {
            NotOnIOSView(route: AppRoute("/gate-pass/students/\(view)"))
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                    Text(spec.subtitle).font(.subheadline).foregroundStyle(Theme.textSecondary)
                    JSONStateView(state: state, retry: load) { data in
                        let items = data["items"].list
                        let total = data["total"].int ?? 0
                        let pages = data["pages"].int ?? 1
                        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                            Text("\(total) student\(total == 1 ? "" : "s")").font(.caption).foregroundStyle(Theme.textSecondary)
                            if items.isEmpty {
                                EmptyCard(systemImage: "person.3", title: search.isEmpty ? spec.empty : "No match for “\(search)”")
                            }
                            ForEach(Array(items.enumerated()), id: \.offset) { _, item in card(item) }
                            if pages > 1 {
                                HStack {
                                    Button("Previous") { page -= 1 }.disabled(page <= 1)
                                    Spacer()
                                    Text("Page \(page) of \(pages)").font(.footnote)
                                    Spacer()
                                    Button("Next") { page += 1 }.disabled(page >= pages)
                                }
                                .font(.subheadline.weight(.semibold))
                            }
                        }
                    }
                }
                .padding()
            }
            .screenBackground()
            .navigationTitle(spec.title)
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search by name or roll no")
            .onChange(of: search) { page = 1 }
            .refreshable { await load() }
            .task(id: "\(search)|\(page)") {
                if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
                guard !Task.isCancelled else { return }
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(for: .seconds(30))
                }
            }
        }
    }

    private func card(_ item: JSONValue) -> some View {
        let s = item["student"], p = item["pass"]
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                AvatarView(name: s["name"].str, url: nil, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(s["name"].str ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(s["rollNo"].text ?? "—") · Year \(s["year"].text ?? "—") · \(s["department"].text ?? "—")")
                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                if p["overdue"].bool { StatusPill(text: "Overdue", color: Theme.danger) }
                else if view != "in" && p["status"].str == "active" { StatusPill(text: "Outside", color: Theme.warning) }
                else if view == "left" && !p["actualReturn"].isNull { StatusPill(text: "Back", color: Theme.success) }
                else if GatePass.isEmergency(p) { EmergencyBadge() }
            }
            VStack(alignment: .leading, spacing: 4) {
                Label(view == "in" ? "Last leave" : "Leave period", systemImage: "clock").font(.caption.weight(.semibold)).foregroundStyle(Theme.primary)
                if let period = GatePass.period(p) {
                    Text(period).font(.subheadline.weight(.semibold)).lineLimit(1)
                    let times = [p["actualExit"].isNull ? nil : "Out \(Fmt.dateTime(p["actualExit"]))",
                                 p["actualReturn"].isNull ? nil : "In \(Fmt.dateTime(p["actualReturn"]))"].compactMap { $0 }
                    if !times.isEmpty { Text(times.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.textSecondary) }
                } else {
                    Text("No leave on record").font(.caption).foregroundStyle(Theme.textSecondary)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
        }
        .glassCard()
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        let query: [String: String?] = ["view": view, "page": String(page), "limit": "30",
                                        "search": search.trimmingCharacters(in: .whitespaces).isEmpty ? nil : search.trimmingCharacters(in: .whitespaces)]
        state = await app.fetch(API.getJSON("/gate-pass/dashboard/security/students", query: query), keeping: state)
    }
}
