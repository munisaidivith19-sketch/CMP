import SwiftUI
import VEXONKit

// Gate pass helpers shared by the student, staff and security screens
// (port of mobile-kotlin screens/GatePass.kt "Shared helpers").

enum GatePass {
    static let open: Set<String> = ["pending_faculty", "parent_verified", "pending_hod", "pending_principal", "pending_authority", "approved", "active"]
    static let pending: [String] = ["pending_faculty", "parent_verified", "pending_hod", "pending_principal", "pending_authority"]
    static let authorityLabels: KeyValuePairs<String, String> = ["principal": "PRINCIPAL", "ao": "AO", "dean": "DEAN", "chairman": "CHAIRMAN"]
    static let regarding: KeyValuePairs<String, String> = ["outing": "Outing", "home": "Home"]
    static let bindRoles: Set<Role> = [.faculty, .hod, .principal, .admin]
    static let authorityOnly: Set<Role> = [.ao, .dean, .chairman]

    static func authorityLabel(_ key: String?) -> String? { authorityLabels.first { $0.key == key }?.value }
    static func regardingLabel(_ key: String?) -> String { regarding.first { $0.key == key }?.value ?? Fmt.label(key) }

    static func isEmergency(_ p: JSONValue) -> Bool { p["passType"].str == "emergency" }
    /// A day scholar's same-day Outing (no destination, no return step).
    static func isOuting(_ p: JSONValue) -> Bool { p["dayScholarOuting"].bool }

    static func title(_ p: JSONValue) -> String {
        if isEmergency(p) { return "Emergency gate pass" }
        if isOuting(p) { return "Outing · \(p["subject"].str ?? "")" }
        return regardingLabel(p["regarding"].str)
    }

    static func statusLabel(_ status: String?, _ pass: JSONValue) -> String {
        if status == "pending_authority" { return "Pending — \(authorityLabel(pass["emergencyAuthority"].str) ?? "") approval" }
        if status == "parent_verified" { return "Parent verified" }
        return Fmt.label((status ?? "").replacingOccurrences(of: "pending_", with: "waiting: "))
    }

    static func destination(_ d: JSONValue, empty: String = "") -> String {
        let parts = [d["area"].text, d["district"].text, d["state"].text].compactMap { $0 }
        return parts.isEmpty ? empty : parts.joined(separator: ", ")
    }

    static func yearLabel(_ v: JSONValue) -> String? {
        guard let y = v.int else { return v.text }
        return [1: "1st Year", 2: "2nd Year", 3: "3rd Year", 4: "4th Year"][y] ?? "Year \(y)"
    }

    /// Leave window for the Security lists: dates for a normal pass, one day for an
    /// outing or same-day pass, exact times for an emergency pass.
    static func period(_ p: JSONValue) -> String? {
        if p.isNull { return nil }
        if isEmergency(p), !p["leaveAt"].isNull {
            return "\(Fmt.dateTime(p["leaveAt"])) → \(p["expectedReturnAt"].isNull ? "—" : Fmt.dateTime(p["expectedReturnAt"]))"
        }
        let from = Fmt.classDay(p["fromDate"]), to = Fmt.classDay(p["toDate"])
        return isOuting(p) || from == to ? from : "\(from) → \(to)"
    }
}

/// Avatar, name and roll / department line of a student.
struct StudentLine: View {
    let student: JSONValue
    var extra = ""

    var body: some View {
        HStack(spacing: 10) {
            AvatarView(name: student["name"].str, url: nil, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(student["name"].str ?? "Student").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Text("\(student["rollNo"].text ?? "—") · \(student["department"].str ?? "")\(student["section"].text.map { " · Sec \($0)" } ?? "")\(extra)")
                    .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Emergency facts for reviewers, the pass holder and the detail screen.
struct EmergencyDetails: View {
    let pass: JSONValue
    var showReason = true
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    var body: some View {
        let s = pass["student"]
        VStack(alignment: .leading, spacing: 8) {
            if showReason { Text("Reason: \(pass["description"].str ?? "")").font(.footnote).foregroundStyle(Theme.textPrimary) }
            FactsGrid(rows: [
                ("Roll number", s["rollNo"].str),
                ("Department", s["department"].text ?? pass["department"].str),
                ("Year", GatePass.yearLabel(s["year"])),
                ("Section", s["section"].text ?? pass["section"].str),
                ("Destination", pass["destination"]["area"].str),
                ("Sent to", GatePass.authorityLabel(pass["emergencyAuthority"].str)),
                ("Leaving", Fmt.dateTime(pass["leaveAt"])),
                ("Expected return", Fmt.dateTime(pass["expectedReturnAt"])),
                ("Requested", Fmt.timeAgo(pass["createdAt"])),
            ])
            if let path = pass["supportingDocument"]["url"].text, let url = assetURL(path) {
                Button {
                    openURL(url)
                } label: {
                    Label(pass["supportingDocument"]["name"].text ?? "Supporting document", systemImage: "doc.text")
                        .font(.footnote.weight(.semibold))
                }
                .foregroundStyle(Theme.primary)
            }
        }
    }

    private func assetURL(_ path: String) -> URL? {
        ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: app.serverAddress)).assetURL(path)
    }
}

struct EmergencyBadge: View {
    var body: some View { StatusPill(text: "Emergency", color: Theme.danger) }
}

/// Owner-only code for an approved pass — show the QR or read the code to security.
struct PassQRView: View {
    let pass: JSONValue
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle

    private var usable: Bool { ["approved", "active"].contains(pass["status"].str ?? "") }

    var body: some View {
        if usable {
            Group {
                switch state {
                case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
                case .failed(let e): Callout(text: e.userMessage, systemImage: "exclamationmark.circle", color: Theme.danger)
                case .loaded(let data):
                    VStack(spacing: 8) {
                        QRImage(dataURI: data["qr"].str, description: "Gate pass QR code")
                        CodeText(code: data["code"].str ?? "")
                        Text(data["exitDeadline"].isNull
                             ? "Tell this code to security at the gate · valid until you use it"
                             : "Tell this code to security at the gate · leave campus by \(Fmt.dateTime(data["exitDeadline"])), or this pass expires")
                            .font(.footnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .keepsScreenBright()
                }
            }
            .task(id: pass.id) { state = await app.fetch(API.gatePassQr(id: pass.id ?? ""), keeping: state) }
        }
    }
}

/// Approved emergency pass: its one code, with the QR on request.
struct EmergencyApprovedCode: View {
    let pass: JSONValue
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var showQR = false

    var body: some View {
        Group {
            switch state {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let e): Callout(text: e.userMessage, systemImage: "exclamationmark.circle", color: Theme.danger)
            case .loaded(let data):
                VStack(spacing: 10) {
                    Label("EMERGENCY GATE PASS APPROVED", systemImage: "checkmark.circle.fill")
                        .font(.subheadline.weight(.bold)).foregroundStyle(Theme.success)
                    Text("Approved by: \(GatePass.authorityLabel(pass["emergencyAuthority"].str) ?? "")").font(.footnote)
                    Text("Gate pass code").font(.caption.weight(.semibold)).foregroundStyle(Theme.textSecondary)
                    CodeText(code: data["code"].str ?? "")
                    if showQR { QRImage(dataURI: data["qr"].str, description: "Gate pass QR code") }
                    Button(showQR ? "Hide QR" : "Show QR") { showQR.toggle() }.buttonStyle(.secondaryGlass)
                    Text("Present this code or QR to Security." + (data["exitDeadline"].isNull ? "" : " Leave campus by \(Fmt.dateTime(data["exitDeadline"])), or this pass expires."))
                        .font(.footnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
                }
                .padding(14)
                .frame(maxWidth: .infinity)
                .background(Theme.success.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
                .keepsScreenBright()
            }
        }
        .task(id: pass.id) { state = await app.fetch(API.gatePassQr(id: pass.id ?? ""), keeping: state) }
    }
}

/// A gate code in large monospaced letters, read out letter by letter by VoiceOver.
struct CodeText: View {
    let code: String

    var body: some View {
        Text(code)
            .font(.system(.largeTitle, design: .monospaced).weight(.bold))
            .tracking(6)
            .foregroundStyle(Theme.textPrimary)
            .textSelection(.enabled)
            .accessibilityLabel("Code \(code.map(String.init).joined(separator: " "))")
    }
}
