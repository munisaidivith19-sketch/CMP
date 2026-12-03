import Foundation
import VEXONKit

extension AppModel {
    /// Load one resource for a screen. A failure only replaces the screen with an
    /// error when nothing is showing yet; cancellation keeps what is there.
    func fetch<T>(_ endpoint: Endpoint<T>, keeping current: LoadState<T> = .idle) async -> LoadState<T> {
        do {
            return .loaded(try await client.send(endpoint))
        } catch {
            let e = APIError.wrap(error)
            if e == .cancelled || current.value != nil { return current }
            return .failed(e)
        }
    }

    /// Run a write. Returns the response, or the server's message on failure.
    /// Writes are never retried automatically (see APIClient).
    func perform(_ endpoint: Endpoint<JSONValue>) async -> Result<JSONValue, AppFailure> {
        do {
            return .success(try await client.send(endpoint))
        } catch {
            let e = APIError.wrap(error)
            return .failure(AppFailure(error: e))
        }
    }

    /// A server file path (`/uploads/…`) as a full URL on the server in use.
    func assetURL(_ path: String?) -> URL? {
        guard let path, !path.isEmpty else { return nil }
        return ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: serverAddress)).assetURL(path)
    }

    /// Accept the Terms version shown on the first-sign-in screen.
    func acceptTerms(version: Int) async -> AppFailure? {
        switch await perform(API.acceptTerms(version: version)) {
        case .success(let legal):
            guard case .signedIn(let user) = phase else { return nil }
            let status = User.LegalStatus(
                termsRequired: legal["termsRequired"].bool,
                termsAccepted: legal["termsAccepted"].bool,
                termsVersion: legal["termsVersion"].int
            )
            let updated = user.withLegal(status)
            await client.updateCurrentUser(updated)
            replaceSignedInUser(updated)
            return nil
        case .failure(let failure):
            return failure
        }
    }
}

/// A failed write, with the message to show and the server's error code.
struct AppFailure: Error, Identifiable {
    let id = UUID()
    let error: APIError
    var message: String { error.userMessage }
    var code: String? { error.body?.code }
    var isCancelled: Bool { error == .cancelled }
}
