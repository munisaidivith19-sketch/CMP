import SwiftUI
import VEXONKit

/// Sign-in form logic, kept out of the view so it can be unit-tested.
@MainActor
@Observable
final class LoginFormModel {
    var email = ""
    var password = ""
    private(set) var emailError: String?
    private(set) var passwordError: String?
    private(set) var errorMessage: String?
    private(set) var lockedMessage: String?
    private(set) var remainingAttempts: Int?
    private(set) var isSubmitting = false

    var isLocked: Bool { lockedMessage != nil }

    /// Same checks as the Android sign-in screen; the server re-validates.
    func validate() -> Bool {
        let trimmed = email.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty {
            emailError = "Email is required"
        } else if trimmed.range(of: #"^\S+@\S+\.\S+$"#, options: .regularExpression) == nil {
            emailError = "Enter a valid email"
        } else {
            emailError = nil
        }
        passwordError = password.isEmpty ? "Password is required" : nil
        return emailError == nil && passwordError == nil
    }

    /// Submit once; a second tap while a request is running is ignored.
    func submit(using signIn: @MainActor (String, String) async throws -> Void) async {
        guard !isSubmitting, !isLocked, validate() else { return }
        isSubmitting = true
        errorMessage = nil
        defer { isSubmitting = false }
        do {
            try await signIn(email.trimmingCharacters(in: .whitespaces), password)
            password = ""
            remainingAttempts = nil
        } catch {
            let apiError = APIError.wrap(error)
            if case .cancelled = apiError { return }
            if case .locked(let body) = apiError {
                lockedMessage = body?.message ?? apiError.userMessage
                remainingAttempts = nil
            } else {
                remainingAttempts = apiError.body?.remainingAttempts
                errorMessage = apiError.userMessage
            }
        }
    }
}

struct LoginView: View {
    let sessionEnded: Bool
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var form = LoginFormModel()
    @State private var showPassword = false
    @FocusState private var focus: Field?

    private enum Field { case email, password }

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Spacing.xxl) {
                header
                    .entrance(0)
                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    banners
                    emailField
                    passwordField
                    if let message = form.errorMessage, !form.isLocked {
                        Callout(text: message, systemImage: "exclamationmark.circle", color: Theme.danger)
                            .transition(.opacity)
                            .accessibilityIdentifier("login.error")
                    }
                    Button {
                        focus = nil
                        Task { await form.submit(using: app.signIn) }
                    } label: {
                        if form.isSubmitting { ProgressView().tint(.white) } else { Text(form.isLocked ? "Locked" : "Sign in") }
                    }
                    .buttonStyle(.primary)
                    .disabled(form.isSubmitting || form.isLocked)
                    .accessibilityIdentifier("login.submit")

                    Text("Forgot your password? Contact your Class In-Charge or Admin to reset your password.")
                        .font(.footnote)
                        .foregroundStyle(Theme.textSecondary)
                        .frame(maxWidth: .infinity)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(Theme.Spacing.xl + 4)
                .frosted(cornerRadius: Theme.Radius.xLarge)
                .entrance(1)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: form.errorMessage)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: form.emailError)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: form.passwordError)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: form.lockedMessage)

            }
            .padding(.horizontal, 20)
            .padding(.vertical, 24)
            // Comfortable on the largest iPhone, full width on the smallest.
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
        .defaultScrollAnchor(.center)
        .scrollDismissesKeyboard(.interactively)
        .screenBackground()
    }

    private var header: some View {
        VStack(spacing: Theme.Spacing.m) {
            // The college seal on a white disc (not glass), so the red-on-white logo stays
            // crisp in dark mode too. Large enough for the seal's lettering to be read.
            Image("Logo")
                .resizable()
                .scaledToFit()
                .frame(width: 128, height: 128)
                .padding(8)
                .background(Circle().fill(Color.white))
                .overlay { Circle().strokeBorder(Color.black.opacity(0.06), lineWidth: 1) }
                .shadow(color: Color.black.opacity(0.10), radius: 14, y: 6)
                .accessibilityLabel("J.N.N Institute of Engineering logo")
            Text("J.N.N Institute of Engineering")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.primary)
                .multilineTextAlignment(.center)
                .padding(.top, Theme.Spacing.xs)
            Text("Welcome back")
                .font(Theme.Font.screenTitle)
                .foregroundStyle(Theme.textPrimary)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Text("Sign in with your college email to continue.")
                .font(.subheadline)
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var banners: some View {
        if sessionEnded && !form.isLocked {
            Callout(text: "You were signed out because your session ended or was revoked. Please sign in again.",
                    systemImage: "info.circle", color: Theme.warning)
                .accessibilityIdentifier("login.sessionEnded")
        }
        if let locked = form.lockedMessage {
            Callout(text: locked, title: "Account temporarily locked", systemImage: "lock.shield", color: Theme.danger)
                .transition(.opacity)
        }
        if !form.isLocked, let left = form.remainingAttempts, left > 0 {
            Callout(text: "Invalid credentials. \(left) attempt\(left == 1 ? "" : "s") remaining before temporary lockout.",
                    systemImage: "exclamationmark.triangle", color: Theme.warning)
        }
    }

    /// The well a text field sits in; the rim lights up crimson while it has focus.
    private func fieldWell(focused: Bool, invalid: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous)
        return shape
            .fill(GlassTokens.well)
            .overlay {
                shape.strokeBorder(
                    invalid ? Theme.danger : (focused ? Theme.primary : Color.primary.opacity(0.10)),
                    lineWidth: focused || invalid ? 1.5 : 1
                )
            }
            .animation(Motion.snappy, value: focused)
    }

    private var emailField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("College email").font(Theme.Font.label).foregroundStyle(Theme.textPrimary)
            HStack(spacing: 10) {
                Image(systemName: "envelope")
                    .foregroundStyle(focus == .email ? Theme.primary : Theme.textSecondary)
                    .accessibilityHidden(true)
                TextField("you@jnn.edu.in", text: $form.email)
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .email)
                    .onSubmit { focus = .password }
                    .accessibilityIdentifier("login.email")
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 52)
            .background { fieldWell(focused: focus == .email, invalid: form.emailError != nil) }
            .disabled(form.isLocked)
            if let error = form.emailError {
                FieldError(text: error).transition(.opacity)
            }
        }
    }

    private var passwordField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Password").font(Theme.Font.label).foregroundStyle(Theme.textPrimary)
            HStack(spacing: 0) {
                Image(systemName: "lock")
                    .foregroundStyle(focus == .password ? Theme.primary : Theme.textSecondary)
                    .padding(.trailing, 10)
                    .accessibilityHidden(true)
                Group {
                    if showPassword {
                        TextField("Password", text: $form.password)
                    } else {
                        SecureField("Password", text: $form.password)
                    }
                }
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .focused($focus, equals: .password)
                .onSubmit { Task { await form.submit(using: app.signIn) } }
                .frame(minHeight: 52)
                .accessibilityIdentifier("login.password")
                Button {
                    // Swapping the secure field for a plain one drops focus; keep the keyboard up.
                    let wasEditing = focus == .password
                    showPassword.toggle()
                    if wasEditing { Task { focus = .password } }
                } label: {
                    Image(systemName: showPassword ? "eye.slash" : "eye")
                        .contentTransition(.symbolEffect(.replace))
                        .frame(width: 44, height: 52)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(showPassword ? "Hide password" : "Show password")
                .foregroundStyle(Theme.textSecondary)
            }
            .padding(.leading, 14)
            .background { fieldWell(focused: focus == .password, invalid: form.passwordError != nil) }
            .disabled(form.isLocked)
            if let error = form.passwordError {
                FieldError(text: error).transition(.opacity)
            }
        }
    }
}

/// Shown at launch when the saved session could not be checked because the server is unreachable.
struct OfflineLaunchView: View {
    @Environment(AppModel.self) private var app
    @State private var retrying = false

    var body: some View {
        ContentUnavailableView {
            Label("Can’t reach JNN", systemImage: "icloud.slash")
        } description: {
            Text("Check your mobile data or Wi-Fi. You are still signed in — we’ll pick up where you left off.")
        } actions: {
            Button {
                retrying = true
                Task {
                    await app.start()
                    retrying = false
                }
            } label: {
                if retrying { ProgressView() } else { Text("Try again") }
            }
            .buttonStyle(.borderedProminent)
            .disabled(retrying)
            Button("Go to sign in") { app.skipOfflineLaunch() }
                .frame(minHeight: 44)
        }
        .screenBackground()
    }
}
