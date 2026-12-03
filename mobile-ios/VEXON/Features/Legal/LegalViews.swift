import SwiftUI
import VEXONKit

// Terms and Conditions / Privacy Policy / About the App — the same documents
// as the web and Android apps (server/src/services/legal.js).

/// The profile's "About the App" section: exactly the three entries in `Legal.aboutEntries`.
struct AboutTheAppSection: View {
    var body: some View {
        Section("About the App") {
            ForEach(Legal.aboutEntries) { entry in
                NavigationLink(entry.label) {
                    switch entry {
                    case .about: AboutAppView()
                    case .terms: PolicyView(policy: .terms)
                    case .privacy: PolicyView(policy: .privacy)
                    }
                }
            }
        }
    }
}

/// One policy's text, version and effective date. Rendered from plain-text
/// blocks (`Legal.blocks`) — never as HTML or a web view.
struct PolicyDocumentView: View {
    let document: PolicyDocument

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(document.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
            Text("Version \(document.version) · Effective \(Legal.formatEffective(document.effectiveAt))")
                .font(.footnote)
                .foregroundStyle(.secondary)
            ForEach(Array(Legal.blocks(document.content).enumerated()), id: \.offset) { _, block in
                switch block {
                case .heading(let text):
                    Text(inline(text)).font(.headline).padding(.top, 6).accessibilityAddTraits(.isHeader)
                case .bullet(let text):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("•").foregroundStyle(Theme.primary)
                        Text(inline(text))
                    }
                case .paragraph(let text):
                    Text(inline(text))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    /// **bold** / *italic* only; anything else stays literal text.
    private func inline(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

/// Loads one published policy (public endpoint, no session needed).
private struct PolicyLoader<Content: View>: View {
    let policy: Legal.Policy
    @Binding var state: LoadState<PolicyDocument>
    @ViewBuilder let content: (PolicyDocument) -> Content
    @Environment(AppModel.self) private var app

    var body: some View {
        LoadStateView(state: state, retry: load) { doc in content(doc) }
            .task { await load() }
    }

    private func load() async {
        state = .loading
        do {
            state = .loaded(try await app.client.send(API.legalPolicy(policy)))
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }
}

struct PolicyView: View {
    let policy: Legal.Policy
    @State private var state: LoadState<PolicyDocument> = .idle

    var body: some View {
        PolicyLoader(policy: policy, state: $state) { doc in
            ScrollView { PolicyDocumentView(document: doc).card().padding() }
        }
        .screenBackground()
        .navigationTitle(policy.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// First sign-in of a new chairman, AO, faculty or principal account: their
/// edition of the Terms must be accepted before anything else, even choosing a
/// password. Shown by RootView instead of the whole app, once. The server refuses
/// every other API until then (firstSignInTermsGate).
struct TermsAcceptanceView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<PolicyDocument> = .idle
    @State private var agreed = false
    @State private var accepting = false
    @State private var signingOut = false
    @State private var failure: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                    Text("This is a one-time step for your new account. Please read and agree to the Terms and Conditions. After that, you will set your own password and enter the app.")
                        .font(.subheadline)
                        .foregroundStyle(Theme.textSecondary)
                    switch state {
                    case .idle, .loading:
                        ProgressView().frame(maxWidth: .infinity, minHeight: 160)
                    case .failed(let error):
                        ErrorStateView(error: error) { await load() }
                    case .loaded(let doc):
                        PolicyDocumentView(document: doc).card()
                        VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                            Toggle(isOn: $agreed) {
                                Text("I have read and agree to the Terms and Conditions.").font(.subheadline)
                            }
                            .tint(Theme.primary)
                            .accessibilityIdentifier("terms.agree")
                            if let failure { Callout(text: failure, systemImage: "exclamationmark.circle", color: Theme.danger) }
                            Button {
                                Task { await accept(doc) }
                            } label: {
                                if accepting { ProgressView().tint(.white) } else { Text("Agree and continue") }
                            }
                            .buttonStyle(.primary)
                            .disabled(!agreed || accepting || signingOut)
                            .accessibilityIdentifier("terms.accept")
                        }
                        .card()
                    }
                    Button {
                        signingOut = true
                        Task { await app.signOut() }
                    } label: {
                        if signingOut { ProgressView() } else { Text("Sign out") }
                    }
                    .buttonStyle(.secondaryGlass)
                    .disabled(signingOut)
                }
                .padding()
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .screenBackground()
            .navigationTitle("Terms and Conditions")
            .navigationBarTitleDisplayMode(.inline)
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.legalPolicy(.terms), keeping: state)
    }

    private func accept(_ doc: PolicyDocument) async {
        accepting = true
        failure = nil
        defer { accepting = false }
        guard let problem = await app.acceptTerms(version: doc.version) else { return }
        if problem.isCancelled { return }
        // A newer version was published while reading: show it and ask again.
        if problem.code == "POLICY_VERSION_CHANGED" {
            agreed = false
            state = .loading
            await load()
        }
        failure = problem.message
    }
}

struct AboutAppView: View {
    var body: some View {
        List {
            Group {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(Legal.appName).font(.title3.bold())
                    Text("\(Legal.appName) is the campus platform of \(Legal.institution). It brings attendance, timetables, announcements, events and clubs, gate passes, hostel and transport information, complaints, chat and study tools together for students, faculty and staff on the web, Android and iOS.")
                }
                .padding(.vertical, 4)
            }
            Section {
                LabeledContent("Application", value: Legal.appName)
                LabeledContent("Version", value: "\(BuildSettings.appVersion) (iOS)")
                LabeledContent("Institution", value: Legal.institution)
                // Not shown as a link until the College confirms its official address.
                LabeledContent("Official website", value: "To be announced by the College")
            }
            Section {
                NavigationLink("Terms and Conditions") { PolicyView(policy: .terms) }
                NavigationLink("Privacy Policy") { PolicyView(policy: .privacy) }
            }
            }
            .glassRow()
        }
        .glassList()
        .navigationTitle("About the App")
    }
}
