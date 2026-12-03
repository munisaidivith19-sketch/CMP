import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Session-level events the app reacts to (sign the user out, show the offline banner).
public enum SessionEvent: Sendable, Equatable {
    /// The server ended the session (revoked, expired, password changed, account disabled).
    case expired
    /// Connectivity changed: true after any HTTP answer, false after a network failure.
    case reachability(Bool)
}

/// Outcome of exchanging the stored refresh token.
public enum RefreshOutcome: Sendable, Equatable {
    case refreshed(User)
    /// The network or server is down — keep the stored token and try later.
    case offline
    /// No token, or the server rejected it (401) — the user must sign in again.
    case expired
}

/// Result of restoring a session at launch.
public enum RestoreOutcome: Sendable, Equatable {
    case signedIn(User)
    case signedOut
    /// The saved session could not be checked because the server is unreachable.
    case offline
}

/// Central API client — the single place that talks HTTP to the VEXON backend.
///
/// Mirrors the Android `Http` + `Auth` objects:
///  * Every request carries `x-client-platform: mobile` so the server returns the
///    refresh token in the body (never a cookie) and records a mobile session.
///  * The access token lives only in memory; the refresh token only in the
///    `SecureStore` (Keychain).
///  * On 401 the session is refreshed once (single-flight — the server rotates the
///    refresh token on every use and revokes the session if an old one is replayed)
///    and the request is replayed.
///  * GETs are retried (max 2 times, exponential backoff) after connectivity
///    failures or 502/503/504; writes are never retried automatically.
public actor APIClient {
    public private(set) var configuration: ServerConfiguration
    public private(set) var currentUser: User?
    private var accessToken: String?
    private var refreshTask: Task<RefreshOutcome, Never>?
    /// Invalidates work suspended across logout, sign-in or a server change.
    private var sessionGeneration: UInt64 = 0

    private let transport: HTTPTransport
    private let store: SecureStore
    private let log: LogSink
    private let deviceName: String
    private let allowInsecureHTTP: Bool
    private let retryDelay: @Sendable (Int) async throws -> Void

    public nonisolated let events: AsyncStream<SessionEvent>
    private let eventContinuation: AsyncStream<SessionEvent>.Continuation

    private static let noRefreshPaths = ["/auth/login", "/auth/refresh", "/auth/logout"]

    public init(
        configuration: ServerConfiguration,
        transport: HTTPTransport = URLSessionTransport(),
        store: SecureStore,
        log: LogSink = SilentLogSink(),
        deviceName: String = "iPhone",
        allowInsecureHTTP: Bool = false,
        retryDelay: (@Sendable (Int) async throws -> Void)? = nil
    ) {
        var config = configuration
        if config.overrideBaseURL == nil,
           let saved = store.string(for: SecureStoreKey.serverURL),
           case .success(let url) = ServerConfiguration.clean(saved, allowInsecureHTTP: allowInsecureHTTP) {
            config.setOverride(url)
        }
        self.configuration = config
        self.transport = transport
        self.store = store
        self.log = log
        self.deviceName = String(deviceName.prefix(60))
        self.allowInsecureHTTP = allowInsecureHTTP
        self.retryDelay = retryDelay ?? { attempt in
            try await Task.sleep(nanoseconds: UInt64(500_000_000) << UInt64(attempt))
        }
        let (stream, continuation) = AsyncStream.makeStream(of: SessionEvent.self, bufferingPolicy: .bufferingNewest(16))
        self.events = stream
        self.eventContinuation = continuation
    }

    // MARK: - Configuration

    /// Save (or clear, with nil) the device-level server address. Signs out,
    /// because a session belongs to one server.
    public func setServerOverride(_ url: URL?) {
        configuration.setOverride(url)
        store.set(url?.absoluteString, for: SecureStoreKey.serverURL)
        clearSession()
    }

    public var socketToken: String? { accessToken }

    // MARK: - Session lifecycle

    public func login(email: String, password: String) async throws -> User {
        clearSession()
        let generation = sessionGeneration
        struct Body: Encodable, Sendable { let email: String; let password: String }
        let payload = try await perform(
            Endpoint<SessionPayload>(.post, "/auth/login", body: Body(email: email, password: password), authenticated: false),
            token: nil
        )
        guard generation == sessionGeneration else { throw APIError.cancelled }
        try adopt(payload)
        return payload.user
    }

    /// Restore the saved session at launch. Offline is reported separately so the
    /// user is not thrown back to sign-in just because the network is down.
    public func restore() async -> RestoreOutcome {
        switch await refreshSession() {
        case .refreshed(let user): return .signedIn(user)
        case .offline: return .offline
        case .expired: return .signedOut
        }
    }

    /// Exchange the stored refresh token for a new session. Concurrent callers share one request.
    public func refreshSession() async -> RefreshOutcome {
        if let running = refreshTask { return await running.value }
        let generation = sessionGeneration
        let task = Task { await self.performRefresh(generation: generation) }
        refreshTask = task
        let outcome = await task.value
        guard generation == sessionGeneration else { return .expired }
        refreshTask = nil
        return outcome
    }

    private func performRefresh(generation: UInt64) async -> RefreshOutcome {
        guard generation == sessionGeneration else { return .expired }
        guard let token = store.string(for: SecureStoreKey.refreshToken), !token.isEmpty else { return .expired }
        guard configuration.baseURL != nil else { return .expired }
        struct Body: Encodable, Sendable { let refreshToken: String }
        do {
            let payload = try await perform(
                Endpoint<SessionPayload>(.post, "/auth/refresh", body: Body(refreshToken: token), authenticated: false, timeout: 15),
                token: nil
            )
            guard generation == sessionGeneration else { return .expired }
            try adopt(payload)
            return .refreshed(payload.user)
        } catch let error as APIError {
            guard generation == sessionGeneration else { return .expired }
            if case .unauthorized = error {
                clearSession()
                eventContinuation.yield(.expired)
                return .expired
            }
            return .offline // network down / server error — keep the stored token
        } catch {
            return .offline
        }
    }

    /// Sign out on the server (best effort) and forget the session locally.
    public func logout() async {
        let savedRefresh = store.string(for: SecureStoreKey.refreshToken)
        let savedAccess = accessToken
        clearSession() // Clear immediately; the best-effort network request can take seconds.
        if let token = savedRefresh {
            struct Body: Encodable, Sendable { let refreshToken: String }
            _ = try? await perform(
                Endpoint<EmptyResponse>(.post, "/auth/logout", body: Body(refreshToken: token), authenticated: false, timeout: 10),
                token: savedAccess
            )
        }
    }

    /// Change this account's password. The answer is a rotated session for this device.
    public func changePassword(current: String, new: String) async throws -> User {
        let generation = sessionGeneration
        struct Body: Encodable, Sendable { let currentPassword: String; let newPassword: String }
        let payload = try await send(Endpoint<SessionPayload>(.post, "/auth/change-password", body: Body(currentPassword: current, newPassword: new)))
        guard generation == sessionGeneration else { throw APIError.cancelled }
        try adopt(payload)
        return payload.user
    }

    public func updateCurrentUser(_ user: User) {
        guard currentUser?.id == user.id else { return }
        currentUser = user
    }

    private func adopt(_ payload: SessionPayload) throws {
        if let refresh = payload.refreshToken, !refresh.isEmpty {
            store.set(refresh, for: SecureStoreKey.refreshToken)
            guard store.string(for: SecureStoreKey.refreshToken) == refresh else {
                throw APIError.decoding("Session credentials could not be saved securely")
            }
        }
        accessToken = payload.accessToken
        currentUser = payload.user
    }

    private func clearSession() {
        sessionGeneration &+= 1
        refreshTask?.cancel()
        refreshTask = nil
        accessToken = nil
        currentUser = nil
        store.set(nil, for: SecureStoreKey.refreshToken)
    }

    // MARK: - Requests

    /// Send an endpoint with auth, refresh-and-replay and bounded retries.
    public func send<T>(_ endpoint: Endpoint<T>) async throws -> T {
        let generation = sessionGeneration
        var attempt = 0
        while true {
            do {
                guard generation == sessionGeneration else { throw APIError.cancelled }
                let result = try await sendAuthenticated(endpoint)
                guard generation == sessionGeneration else { throw APIError.cancelled }
                return result
            } catch let error as APIError {
                guard generation == sessionGeneration else { throw APIError.cancelled }
                guard endpoint.isIdempotent, attempt < 2, Self.isRetryable(error) else { throw error }
                attempt += 1
                do { try await retryDelay(attempt) } catch { throw APIError.cancelled }
            }
        }
    }

    static func isRetryable(_ error: APIError) -> Bool {
        switch error {
        case .network, .timeout: return true
        case .server(let status, _): return [502, 503, 504].contains(status)
        default: return false
        }
    }

    private func sendAuthenticated<T>(_ endpoint: Endpoint<T>) async throws -> T {
        guard endpoint.authenticated else { return try await perform(endpoint, token: nil) }
        let generation = sessionGeneration
        do {
            return try await perform(endpoint, token: accessToken)
        } catch APIError.unauthorized(let body) {
            guard generation == sessionGeneration else { throw APIError.cancelled }
            // Exact match: "/auth/login-history" is an ordinary signed-in request.
            if Self.noRefreshPaths.contains(endpoint.path) { throw APIError.unauthorized(body) }
            let outcome = await refreshSession()
            guard generation == sessionGeneration else { throw APIError.cancelled }
            switch outcome {
            case .refreshed:
                return try await perform(endpoint, token: accessToken)
            case .offline:
                throw APIError.unauthorized(body)
            case .expired:
                eventContinuation.yield(.expired)
                throw APIError.unauthorized(body)
            }
        }
    }

    private func validatedAPIURL(path: String, query: [URLQueryItem]) throws -> URL {
        guard let base = configuration.baseURL,
              case .success = ServerConfiguration.clean(base.absoluteString, allowInsecureHTTP: allowInsecureHTTP),
              let url = configuration.apiURL(path: path, query: query) else { throw APIError.notConfigured }
        return url
    }

    private func perform<T>(_ endpoint: Endpoint<T>, token: String?) async throws -> T {
        if Task.isCancelled { throw APIError.cancelled }
        let url = try validatedAPIURL(path: endpoint.path, query: endpoint.query)
        var request = URLRequest(url: url, timeoutInterval: endpoint.timeout)
        request.httpMethod = endpoint.method.rawValue
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("mobile", forHTTPHeaderField: "x-client-platform")
        request.setValue(deviceName, forHTTPHeaderField: "x-device-name")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body = endpoint.body {
            request.httpBody = try VEXONJSON.encoder().encode(AnyEncodable(body))
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }

        let started = Date()
        let data: Data
        let status: Int
        do {
            (data, status) = try await transport.send(request)
        } catch let error as APIError {
            if error.isConnectivity { eventContinuation.yield(.reachability(false)) }
            log.log(.warning, "\(Redactor.describe(method: endpoint.method.rawValue, url: url)) failed: \(Redactor.redact(String(describing: error)))")
            throw error
        } catch is CancellationError {
            // The caller went away (screen closed, newer search): not a connectivity problem.
            throw APIError.cancelled
        } catch {
            if Task.isCancelled { throw APIError.cancelled }
            eventContinuation.yield(.reachability(false))
            throw APIError.network
        }
        eventContinuation.yield(.reachability(true))
        let ms = Int(Date().timeIntervalSince(started) * 1000)
        log.log(.debug, "\(Redactor.describe(method: endpoint.method.rawValue, url: url)) → \(status) (\(ms) ms)")

        guard (200..<300).contains(status) else {
            throw APIError.from(status: status, body: data)
        }
        if T.self == EmptyResponse.self, let empty = EmptyResponse() as? T { return empty }
        do {
            return try VEXONJSON.decoder().decode(T.self, from: data)
        } catch {
            log.log(.error, "Decoding \(T.self) from \(endpoint.path) failed: \(Redactor.redact(String(describing: error)))")
            throw APIError.decoding(String(describing: T.self))
        }
    }
}

// MARK: - File upload (multipart/form-data)

extension APIClient {
    /// Upload one file as `multipart/form-data` (field `file`), the Android app's
    /// `Http.imagePart` — e.g. `POST /uploads?kind=image|document`. Same headers and
    /// session rules as `send` (Bearer token, refresh once on 401). Never retried
    /// automatically (it is a write). Returns the server's JSON answer.
    public func upload(path: String, query: [String: String?] = [:], fileName: String, mimeType: String, data: Data,
                       timeout: TimeInterval = 90) async throws -> JSONValue {
        let generation = sessionGeneration
        do {
            let result = try await performUpload(path: path, query: query, fileName: fileName, mimeType: mimeType, data: data, timeout: timeout)
            guard generation == sessionGeneration else { throw APIError.cancelled }
            return result
        } catch APIError.unauthorized(let body) {
            guard generation == sessionGeneration else { throw APIError.cancelled }
            let outcome = await refreshSession()
            guard generation == sessionGeneration else { throw APIError.cancelled }
            switch outcome {
            case .refreshed:
                let result = try await performUpload(path: path, query: query, fileName: fileName, mimeType: mimeType, data: data, timeout: timeout)
                guard generation == sessionGeneration else { throw APIError.cancelled }
                return result
            case .offline:
                throw APIError.unauthorized(body)
            case .expired:
                eventContinuation.yield(.expired)
                throw APIError.unauthorized(body)
            }
        }
    }

    /// The multipart body. The file name is reduced to safe characters so it can never
    /// break out of its header (quotes, CR/LF).
    static func multipartBody(boundary: String, fileName: String, mimeType: String, data: Data) -> Data {
        let safeName = String(fileName.map { $0.isLetter || $0.isNumber || "._- ()".contains($0) ? $0 : "_" }.prefix(120))
        let safeType = mimeType.allSatisfy { $0.isLetter || $0.isNumber || "/.+-".contains($0) } ? mimeType : "application/octet-stream"
        var body = Data()
        body.append(Data("--\(boundary)\r\n".utf8))
        body.append(Data("Content-Disposition: form-data; name=\"file\"; filename=\"\(safeName.isEmpty ? "file" : safeName)\"\r\n".utf8))
        body.append(Data("Content-Type: \(safeType)\r\n\r\n".utf8))
        body.append(data)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }

    private func performUpload(path: String, query: [String: String?], fileName: String, mimeType: String, data: Data,
                               timeout: TimeInterval) async throws -> JSONValue {
        if Task.isCancelled { throw APIError.cancelled }
        let items = query.compactMap { key, value in value.map { URLQueryItem(name: key, value: $0) } }.sorted { $0.name < $1.name }
        let url = try validatedAPIURL(path: path, query: items)
        let boundary = "vexon-\(UUID().uuidString)"
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("mobile", forHTTPHeaderField: "x-client-platform")
        request.setValue(deviceName, forHTTPHeaderField: "x-device-name")
        if let accessToken { request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization") }
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.httpBody = Self.multipartBody(boundary: boundary, fileName: fileName, mimeType: mimeType, data: data)

        let started = Date()
        let responseData: Data
        let status: Int
        do {
            (responseData, status) = try await transport.send(request)
        } catch let error as APIError {
            if error.isConnectivity { eventContinuation.yield(.reachability(false)) }
            log.log(.warning, "\(Redactor.describe(method: "POST", url: url)) upload failed: \(Redactor.redact(String(describing: error)))")
            throw error
        } catch is CancellationError {
            throw APIError.cancelled
        } catch {
            if Task.isCancelled { throw APIError.cancelled }
            eventContinuation.yield(.reachability(false))
            throw APIError.network
        }
        eventContinuation.yield(.reachability(true))
        log.log(.debug, "\(Redactor.describe(method: "POST", url: url)) → \(status) upload (\(Int(Date().timeIntervalSince(started) * 1000)) ms)")
        guard (200..<300).contains(status) else { throw APIError.from(status: status, body: responseData) }
        do {
            return try VEXONJSON.decoder().decode(JSONValue.self, from: responseData)
        } catch {
            throw APIError.decoding("JSONValue")
        }
    }
}

#if canImport(Darwin)
// MARK: - Streaming (Server-Sent Events)

extension APIClient {
    /// A long-lived session for streamed answers: no cache, no cookies (as the
    /// normal transport), and room for an AI answer that takes a while.
    private static let streamSession: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 120
        config.timeoutIntervalForResource = 300
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        return URLSession(configuration: config, delegate: APIRedirectDelegate.shared, delegateQueue: nil)
    }()

    /// POST `body` to `path` and read the `text/event-stream` answer as it arrives
    /// (the web app's `streamAssistantChat`). Same headers and session rules as
    /// `send`: Bearer token, refresh once on 401, server-written errors as
    /// `APIError`. Never retried automatically (it is a write). Cancelling the
    /// consuming task cancels the request.
    public nonisolated func streamEvents(path: String, body: JSONValue) -> AsyncThrowingStream<ServerSentEvent, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    try await self.runStream(path: path, body: body) { continuation.yield($0) }
                    continuation.finish()
                } catch is CancellationError {
                    continuation.finish(throwing: APIError.cancelled)
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    private func runStream(path: String, body: JSONValue, onEvent: @Sendable (ServerSentEvent) -> Void) async throws {
        let generation = sessionGeneration
        var refreshed = false
        while true {
            let url = try validatedAPIURL(path: path, query: [])
            var request = URLRequest(url: url, timeoutInterval: 120)
            request.httpMethod = "POST"
            request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
            request.setValue("mobile", forHTTPHeaderField: "x-client-platform")
            request.setValue(deviceName, forHTTPHeaderField: "x-device-name")
            if let accessToken { request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization") }
            request.httpBody = try VEXONJSON.encoder().encode(body)
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")

            let started = Date()
            let bytes: URLSession.AsyncBytes
            let response: URLResponse
            do {
                (bytes, response) = try await Self.streamSession.bytes(for: request)
            } catch {
                if Task.isCancelled { throw APIError.cancelled }
                let mapped = URLSessionTransport.map(error)
                if mapped.isConnectivity { eventContinuation.yield(.reachability(false)) }
                log.log(.warning, "\(Redactor.describe(method: "POST", url: url)) stream failed: \(Redactor.redact(String(describing: mapped)))")
                throw mapped
            }
            guard generation == sessionGeneration else { throw APIError.cancelled }
            guard let http = response as? HTTPURLResponse else { throw APIError.network }
            eventContinuation.yield(.reachability(true))
            log.log(.debug, "\(Redactor.describe(method: "POST", url: url)) → \(http.statusCode) stream (\(Int(Date().timeIntervalSince(started) * 1000)) ms)")

            if http.statusCode == 401 && !refreshed {
                let outcome = await refreshSession()
                guard generation == sessionGeneration else { throw APIError.cancelled }
                switch outcome {
                case .refreshed:
                    refreshed = true
                    continue
                case .offline:
                    throw APIError.unauthorized(nil)
                case .expired:
                    eventContinuation.yield(.expired)
                    throw APIError.unauthorized(nil)
                }
            }
            let type = http.value(forHTTPHeaderField: "Content-Type") ?? ""
            guard (200..<300).contains(http.statusCode), type.contains("text/event-stream") else {
                // A normal JSON answer (an error before the first token): read it whole.
                var data = Data()
                for try await byte in bytes { data.append(byte) }
                throw APIError.from(status: (200..<300).contains(http.statusCode) ? 502 : http.statusCode, body: data)
            }

            // Lines are split by hand: AsyncBytes.lines drops the blank lines that end an event.
            var parser = ServerSentEventParser()
            var line = Data()
            for try await byte in bytes {
                guard generation == sessionGeneration else { throw APIError.cancelled }
                if byte == 0x0A {
                    if let event = parser.feed(line: String(decoding: line, as: UTF8.self)) { onEvent(event) }
                    line.removeAll(keepingCapacity: true)
                } else {
                    line.append(byte)
                }
            }
            guard generation == sessionGeneration else { throw APIError.cancelled }
            if !line.isEmpty, let event = parser.feed(line: String(decoding: line, as: UTF8.self)) { onEvent(event) }
            if let event = parser.finish() { onEvent(event) }
            return
        }
    }
}
#endif

/// Type-erases an `Encodable` so a heterogeneous body can be encoded.
struct AnyEncodable: Encodable {
    let value: any Encodable
    init(_ value: any Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
