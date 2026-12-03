import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// API credentials and POST bodies must stay at the original origin.
final class APIRedirectDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let shared = APIRedirectDelegate()

    static func allows(from original: URL?, to destination: URL?) -> Bool {
        guard let original, let destination,
              let scheme = original.scheme?.lowercased(), ["https", "http"].contains(scheme),
              destination.scheme?.lowercased() == scheme,
              let host = original.host?.lowercased(), destination.host?.lowercased() == host,
              destination.user == nil, destination.password == nil else { return false }
        let defaultPort = scheme == "https" ? 443 : 80
        return (original.port ?? defaultPort) == (destination.port ?? defaultPort)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(Self.allows(from: task.originalRequest?.url, to: request.url) ? request : nil)
    }
}

/// The raw HTTP layer, behind a protocol so the API client can be tested with a
/// scripted transport and no network.
public protocol HTTPTransport: Sendable {
    /// Perform the request. Must throw `APIError.network`, `.timeout` or
    /// `.cancelled` for transport failures; any HTTP status is a normal return.
    func send(_ request: URLRequest) async throws -> (Data, Int)
}

/// URLSession-backed transport. Cancelling the calling task cancels the request.
public final class URLSessionTransport: HTTPTransport, @unchecked Sendable {
    private let session: URLSession

    public init(session: URLSession? = nil) {
        if let session {
            self.session = session
        } else {
            let config = URLSessionConfiguration.ephemeral // no on-disk cache of personal data
            config.timeoutIntervalForRequest = 20
            config.timeoutIntervalForResource = 60
            #if canImport(Darwin)
            config.waitsForConnectivity = false // read-only in swift-corelibs-foundation
            #endif
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            config.httpCookieStorage = nil // mobile sessions use Bearer + body refresh token, never cookies
            config.httpShouldSetCookies = false
            self.session = URLSession(configuration: config, delegate: APIRedirectDelegate.shared, delegateQueue: nil)
        }
    }

    public func send(_ request: URLRequest) async throws -> (Data, Int) {
        final class TaskBox: @unchecked Sendable {
            var task: URLSessionDataTask?
            let lock = NSLock()
            func set(_ t: URLSessionDataTask) { lock.lock(); task = t; lock.unlock() }
            func cancel() { lock.lock(); task?.cancel(); lock.unlock() }
        }
        let box = TaskBox()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<(Data, Int), Error>) in
                let task = session.dataTask(with: request) { data, response, error in
                    if let error {
                        continuation.resume(throwing: Self.map(error))
                        return
                    }
                    guard let http = response as? HTTPURLResponse else {
                        continuation.resume(throwing: APIError.network)
                        return
                    }
                    continuation.resume(returning: (data ?? Data(), http.statusCode))
                }
                box.set(task)
                if Task.isCancelled { task.cancel() }
                task.resume()
            }
        } onCancel: {
            box.cancel()
        }
    }

    static func map(_ error: Error) -> APIError {
        guard let urlError = error as? URLError else { return .network }
        switch urlError.code {
        case .cancelled: return .cancelled
        case .timedOut: return .timeout
        default: return .network
        }
    }
}
