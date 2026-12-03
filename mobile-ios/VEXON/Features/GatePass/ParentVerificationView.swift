import SwiftUI
import VEXONKit

/// Faculty step: confirm the parent with a server-issued OTP before forwarding to
/// the HOD (mobile-kotlin GatePass.kt `ParentVerification`). The server sends,
/// counts attempts and expires the code; the app only shows its state.
struct ParentVerificationView: View {
    let pass: JSONValue
    let onVerified: () -> Void
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var sent: JSONValue?
    @State private var otp = ""
    @State private var problem = ""
    /// The number the OTP goes to: the registered parent mobile unless the faculty edits it.
    @State private var mobile: String?
    @State private var reason = ""
    /// Parent not answering: switch to a temporary number while an OTP is still live.
    @State private var changing = false
    @State private var sending = false
    @State private var verifying = false
    @State private var alert: AlertMessage?

    private static let notLiveText = [
        "expired": "The OTP expired. Send a new one to the parent.",
        "locked": "Too many incorrect attempts. Send a new OTP to the parent.",
        "failed": "The last OTP could not be sent. Try again.",
    ]

    private var current: JSONValue { sent ?? state.value ?? .null }
    private var registered: String { state.value?["parentMobile"].text ?? pass["parentPhone"].str ?? "" }
    private var typedMobile: String { mobile ?? registered }
    private var edited: Bool { ParentMobile.differs(typedMobile, registered) }
    private var length: Int { current["otpLength"].int ?? 6 }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let expiresIn = current["status"].str == "active" ? Countdown.seconds(until: current["expiresAt"].date, now: context.date) : 0
            let live = expiresIn > 0
            let resendIn = Countdown.seconds(until: current["resendAvailableAt"].date, now: context.date)
            let status = current["status"].str == "active" && !live ? "expired" : current["status"].str
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 6) {
                    Label("Parent verification", systemImage: "checkmark.shield").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.primary)
                    if current["devMode"].bool { StatusPill(text: "Development OTP service", color: Theme.warning) }
                }
                let s = pass["student"]
                FactsGrid(rows: [
                    ("Student", s["name"].str),
                    ("Department", s["department"].text ?? pass["department"].str),
                    ("Year", GatePass.yearLabel(s["year"])),
                    ("Section", s["section"].text ?? pass["section"].str),
                    ("Registered parent mobile", registered.isEmpty ? "—" : registered),
                ])
                if state.value == nil && sent == nil {
                    if case .failed(let e) = state { FieldError(text: e.userMessage) } else { ProgressView().frame(maxWidth: .infinity) }
                } else if live && !changing {
                    Text(current["alternateMobile"].bool ? "OTP sent to the alternate number \(current["maskedMobile"].str ?? "")." : "OTP sent to the registered parent mobile number.")
                        .font(.footnote)
                    FormField(label: "Enter \(length)-digit OTP", text: $otp, placeholder: String(repeating: "•", count: length),
                              error: problem.isEmpty ? nil : problem, maxLength: length, keyboard: .numberPad)
                        .textContentType(.oneTimeCode)
                        .onChange(of: otp) { _, v in
                            let digits = v.filter(\.isNumber)
                            if digits != v { otp = digits }
                            problem = ""
                        }
                    Button { Task { await verify() } } label: {
                        if verifying { ProgressView().tint(.white) } else { Label("Verify OTP", systemImage: "checkmark.shield") }
                    }
                    .buttonStyle(.primary)
                    .disabled(verifying)
                    Button(resendIn > 0 ? "Resend OTP in \(resendIn)s" : "Resend OTP") { Task { await send() } }
                        .buttonStyle(.secondaryGlass)
                        .disabled(resendIn > 0 || sending)
                    let attempts = current["attemptsLeft"].int ?? 0
                    Text("\(Countdown.mmss(expiresIn)) remaining · \(attempts) attempt\(attempts == 1 ? "" : "s") left")
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                        .monospacedDigit()
                    Button("Parent not answering? Use a temporary number") {
                        changing = true
                        otp = ""
                        problem = ""
                    }
                    .font(.footnote.weight(.semibold))
                } else {
                    FormField(label: "Send OTP to", text: Binding(get: { typedMobile }, set: {
                        mobile = String($0.filter { $0.isNumber || $0 == "+" || $0 == " " || $0 == "-" }.prefix(16))
                        problem = ""
                    }), placeholder: "10-digit mobile number",
                    hint: edited ? nil : (changing ? "Type the temporary number (another parent or guardian), 10 digits" : "Registered parent number · edit it if the parent is not reachable"),
                    keyboard: .phonePad)
                    if edited {
                        FormField(label: "Reason for a different number", text: $reason, placeholder: "e.g. Father not reachable — mother’s number",
                                  hint: "Recorded in the audit log and shown to the HOD and principal.", maxLength: 200)
                        Button("Use the registered number") {
                            mobile = nil
                            reason = ""
                            problem = ""
                        }
                        .font(.footnote.weight(.semibold))
                    }
                    if !problem.isEmpty { FieldError(text: problem) }
                    Text(Self.notLiveText[status ?? ""] ?? "Send an OTP to the parent’s mobile number, then enter the code they read out.")
                        .font(.footnote)
                    Button { Task { await send() } } label: {
                        if sending { ProgressView().tint(.white) } else {
                            Label(resendIn > 0 ? "Send new OTP in \(resendIn)s" : (status != nil && status != "none" ? "Send new OTP" : "Send OTP"), systemImage: "paperplane")
                        }
                    }
                    .buttonStyle(.primary)
                    .disabled(resendIn > 0 || sending)
                    if changing && live {
                        Button("Back to entering the OTP") {
                            changing = false
                            problem = ""
                        }
                        .font(.footnote.weight(.semibold))
                    }
                }
            }
        }
        .padding(12)
        .background(Theme.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Parent verification")
        .task { await load() }
        .dialogs(alert: $alert)
    }

    private func load() async {
        state = await app.fetch(API.parentOtp(id: pass.id ?? ""), keeping: state)
    }

    private func send() async {
        if edited && !ParentMobile.isValid(typedMobile) { problem = "Enter a valid 10-digit mobile number"; return }
        if edited && reason.trimmingCharacters(in: .whitespaces).count < 3 {
            problem = "Say why the OTP is going to a different number (e.g. parent not reachable)"
            return
        }
        sending = true
        defer { sending = false }
        let endpoint = edited
            ? API.requestParentOtp(id: pass.id ?? "", mobile: typedMobile.trimmingCharacters(in: .whitespaces), reason: reason.trimmingCharacters(in: .whitespaces))
            : API.requestParentOtp(id: pass.id ?? "")
        switch await app.perform(endpoint) {
        case .success(let r):
            sent = r
            changing = false
            otp = ""
            problem = ""
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not send OTP", message: f.message) }
            await load()
        }
    }

    private func verify() async {
        guard otp.count == length else { problem = "Enter the \(length)-digit OTP"; return }
        verifying = true
        defer { verifying = false }
        switch await app.perform(API.verifyParentOtp(id: pass.id ?? "", otp: otp)) {
        case .success:
            alert = AlertMessage(title: "Parent verified", message: "You can now forward the request to the HOD.")
            onVerified()
        case .failure(let f):
            guard !f.isCancelled else { return }
            problem = f.message
            otp = ""
            sent = nil
            await load()
        }
    }
}
