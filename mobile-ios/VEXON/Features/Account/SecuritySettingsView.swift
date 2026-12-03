import SwiftUI
import VEXONKit

/// `/settings/security`: signed-in devices, change password and sign-in history
/// (mobile-kotlin screens/Account.kt `SecuritySettingsScreen`).
struct SecuritySettingsView: View {
    @Environment(AppModel.self) private var app
    @State private var sessions: LoadState<JSONValue> = .idle
    @State private var history: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text("Devices, password and sign-in history.").font(.subheadline).foregroundStyle(Theme.textSecondary)

                SectionHeader(title: "Signed-in devices")
                JSONStateView(state: sessions, retry: load) { list in
                    let all = list.list
                    let others = all.filter { !$0["current"].bool }
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(all.enumerated()), id: \.offset) { _, s in
                            HStack(spacing: 10) {
                                Image(systemName: s["client"].str == "mobile" ? "iphone" : "laptopcomputer").foregroundStyle(Theme.primary).frame(width: 24)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(s["device"].text ?? "Unknown device").font(.subheadline.weight(.semibold)).lineLimit(1)
                                    Text("Active \(Fmt.timeAgo(s["lastUsedAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                                Spacer(minLength: 0)
                                if s["current"].bool {
                                    StatusPill(text: "This device", color: Theme.success)
                                } else {
                                    Button("Sign out") { Task { await revoke(s) } }.font(.footnote.weight(.semibold)).disabled(busy)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                        if !others.isEmpty {
                            Button("Sign out all other devices", role: .destructive) {
                                confirm = ConfirmPrompt(title: "Sign out other devices?", message: "Every other browser and phone will need to sign in again.",
                                                        confirm: "Sign out", destructive: true) { Task { await revokeOthers() } }
                            }
                            .buttonStyle(.secondaryGlass)
                            .disabled(busy)
                        }
                    }
                    .card()
                }

                SectionHeader(title: "Change password")
                ChangePasswordCard()

                SectionHeader(title: "Sign-in history")
                JSONStateView(state: history, retry: load) { h in
                    VStack(alignment: .leading, spacing: 10) {
                        let records = h["records"].list
                        if records.isEmpty { Text("No sign-ins recorded yet.").font(.footnote).foregroundStyle(Theme.textSecondary) }
                        ForEach(Array(records.enumerated()), id: \.offset) { _, r in
                            let ok = r["success"].bool
                            HStack(spacing: 10) {
                                Image(systemName: ok ? "checkmark.circle.fill" : "xmark.circle.fill").foregroundStyle(ok ? Theme.success : Theme.danger)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(ok ? "Signed in" : "Failed sign-in") · \(r["device"].text ?? "Unknown")").font(.subheadline.weight(.semibold)).lineLimit(1)
                                    Text(Fmt.dateTime(r["createdAt"])).font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    .card()
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Account security")
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    private func load() async {
        if sessions.value == nil { sessions = .loading }
        if history.value == nil { history = .loading }
        sessions = await app.fetch(API.sessions(), keeping: sessions)
        history = await app.fetch(API.loginHistory(), keeping: history)
    }

    private func revoke(_ s: JSONValue) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.revokeSession(id: s.id ?? "")) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not sign out", message: f.message) }
        }
    }

    private func revokeOthers() async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.revokeOtherSessions()) {
        case .success:
            alert = AlertMessage(title: "Other devices signed out")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not sign out", message: f.message) }
        }
    }
}

/// Change the password (the server's rules are mirrored by `PasswordRule`; it checks again).
private struct ChangePasswordCard: View {
    @Environment(AppModel.self) private var app
    @State private var current = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SecureField("Current password", text: $current).textContentType(.password).fieldWell()
            SecureField("New password", text: $new).textContentType(.newPassword).fieldWell()
            SecureField("Confirm new password", text: $confirm).textContentType(.newPassword).fieldWell()
            Text(PasswordRule.hint).font(.caption).foregroundStyle(Theme.textSecondary)
            if let problem { FieldError(text: problem) }
            Button { Task { await submit() } } label: {
                if busy { ProgressView().tint(.white) } else { Text("Update password") }
            }
            .buttonStyle(.primary)
            .disabled(busy || current.isEmpty || new.isEmpty || confirm.isEmpty)
        }
        .card()
        .dialogs(alert: $alert)
    }

    private func submit() async {
        if let weak = PasswordRule.problem(new) { problem = weak; return }
        guard new == confirm else { problem = "Passwords do not match."; return }
        problem = nil
        busy = true
        defer { busy = false }
        do {
            try await app.changePassword(current: current, new: new)
            current = ""; new = ""; confirm = ""
            alert = AlertMessage(title: "Password updated", message: "Other devices will need to sign in again with the new password.")
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { problem = e.userMessage }
        }
    }
}

private extension View {
    /// A text field drawn as the design system's inset well.
    func fieldWell() -> some View {
        padding(.horizontal, 14)
            .frame(minHeight: 48)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
    }
}
