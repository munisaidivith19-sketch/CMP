import Foundation
import Observation
import VEXONKit

/// App-wide session state (port of the Android `Auth` + `AppState` objects).
///
/// Owns the single `APIClient` and `RealtimeClient`. Signing in or out swaps
/// the whole UI, disconnects the socket and drops every cached screen state,
/// so one account's data is never shown to the next.
@MainActor
@Observable
final class AppModel {
    enum Phase: Equatable {
        case launching
        /// The saved session could not be checked because the server is unreachable.
        case offlineLaunch
        /// `sessionEnded`: the server ended the session (revoked / expired), not a manual sign-out.
        case signedOut(sessionEnded: Bool)
        case signedIn(User)
    }

    private(set) var phase: Phase = .launching
    private(set) var isOnline = true
    private(set) var serverAddress: String

    let client: APIClient
    let realtime = RealtimeClient()
    let push = PushManager()
    /// Lives at app level so an active staff trip keeps sharing while the user uses other tabs.
    let tripSharing = TripSharingService()
    /// End-to-end encrypted chat on this iPhone (device key in the Keychain).
    let chatE2E: ChatE2E
    let allowInsecureHTTP: Bool
    /// The chat thread on screen, so its new messages do not also pop up as a banner.
    var openConversationId: String?

    @ObservationIgnored private var eventsTask: Task<Void, Never>?

    var user: User? {
        if case .signedIn(let user) = phase { return user }
        return nil
    }

    init(client: APIClient? = nil) {
        let insecure = BuildSettings.allowInsecureHTTP
        allowInsecureHTTP = insecure
        let store: SecureStore = BuildSettings.isUITesting ? MemorySecureStore() : KeychainStore()
        let config = BuildSettings.serverConfiguration
        self.client = client ?? APIClient(
            configuration: config,
            store: store,
            log: OSLogSink(),
            deviceName: "Apple iPhone", // a generic label; never the user-assigned device name
            allowInsecureHTTP: insecure
        )
        serverAddress = config.baseURL?.absoluteString ?? ""
        chatE2E = ChatE2E(client: self.client, store: store)
        listenForSessionEvents()
    }

    // MARK: - Session

    func start() async {
        phase = .launching
        await push.refreshStatus() // the notification gate is decided before the first signed-in frame
        // The app talks only to the college server (tech.jnn.edu.in). An address saved on this
        // phone by the old Server option is dropped (that signs out once, as a server change must).
        let config = await client.configuration
        if config.isOverridden, config.overrideBaseURL != BuildSettings.serverConfiguration.buildBaseURL {
            await client.setServerOverride(nil)
        }
        await refreshServerAddress()
        switch await client.restore() {
        case .signedIn(let user): didSignIn(user)
        case .signedOut: phase = .signedOut(sessionEnded: false)
        case .offline: phase = .offlineLaunch
        }
    }

    /// From the offline launch screen: continue to sign-in without a session check.
    func skipOfflineLaunch() {
        phase = .signedOut(sessionEnded: false)
    }

    func signIn(email: String, password: String) async throws {
        let user = try await client.login(email: email, password: password)
        didSignIn(user)
    }

    func signOut() async {
        if tripSharing.isActive { await tripSharing.stop() } // end the trip on the server first
        tripSharing.stopForSignOut()
        await push.unregisterLocally()
        realtime.disconnect()
        chatE2E.resetSession()
        await client.logout()
        phase = .signedOut(sessionEnded: false)
    }

    /// Re-read the profile after it changed elsewhere.
    func reloadUser() async {
        guard let me = try? await client.send(API.me()) else { return }
        await client.updateCurrentUser(me)
        replaceSignedInUser(me)
    }

    /// Swap in a newer copy of the signed-in account (same id), e.g. after accepting the Terms.
    func replaceSignedInUser(_ user: User) {
        guard case .signedIn(let current) = phase, current.id == user.id else { return }
        phase = .signedIn(user)
    }

    /// Change the password. A new account's forced change ends here: RootView shows the app again.
    func changePassword(current: String, new: String) async throws {
        let user = try await client.changePassword(current: current, new: new)
        replaceSignedInUser(user)
    }

    // MARK: - Server address

    func setServerAddress(_ raw: String) async -> ServerAddressError? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            await client.setServerOverride(nil)
        } else {
            switch ServerConfiguration.clean(trimmed, allowInsecureHTTP: allowInsecureHTTP) {
            case .success(let url): await client.setServerOverride(url)
            case .failure(let error): return error
            }
        }
        tripSharing.stopForSignOut()
        realtime.disconnect()
        chatE2E.resetSession()
        await refreshServerAddress()
        phase = .signedOut(sessionEnded: false)
        return nil
    }

    private func refreshServerAddress() async {
        serverAddress = await client.configuration.baseURL?.absoluteString ?? ""
    }

    // MARK: - Private

    private func didSignIn(_ user: User) {
        chatE2E.resetSession()
        phase = .signedIn(user)
        Task { await connectRealtime() }
        // Announce this iPhone's chat key so other apps encrypt new messages for it too.
        Task {
            guard self.user?.id == user.id else { return }
            _ = try? await chatE2E.ensureDevice(userId: user.id)
        }
    }

    private func connectRealtime() async {
        guard let userId = user?.id,
              let base = await client.configuration.baseURL,
              user?.id == userId else { return }
        let client = self.client
        await realtime.connect(
            baseURL: base,
            tokenProvider: { await client.socketToken },
            reauthenticate: { [weak self] in
                switch await client.refreshSession() {
                case .refreshed: return true
                case .offline: return false
                case .expired:
                    if self?.user?.id == userId { self?.sessionExpired() }
                    return false
                }
            }
        )
    }

    private func sessionExpired() {
        guard case .signedIn = phase else { return }
        tripSharing.stopForSignOut() // never keep collecting location without a session
        realtime.disconnect()
        chatE2E.resetSession()
        phase = .signedOut(sessionEnded: true)
    }

    private func listenForSessionEvents() {
        let events = client.events
        eventsTask = Task { [weak self] in
            for await event in events {
                guard let self else { return }
                switch event {
                case .expired: self.sessionExpired()
                case .reachability(let online): if self.isOnline != online { self.isOnline = online }
                }
            }
        }
    }

    /// Called when the app returns to the foreground.
    func didBecomeActive() {
        // Back from Settings, or notifications revoked while away: re-check the mandatory permission.
        Task { await push.refreshStatus() }
        guard case .signedIn = phase else { return }
        realtime.resume()
    }
}
