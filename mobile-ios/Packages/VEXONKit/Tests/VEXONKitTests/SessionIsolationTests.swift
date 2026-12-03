import Foundation
import Testing
@testable import VEXONKit

/// A response deliberately ignores cancellation to exercise late server replies.
private actor ResponseGate {
    private var entered = false
    private var pending: CheckedContinuation<Void, Never>?
    private var observers: [CheckedContinuation<Void, Never>] = []

    func pause() async {
        await withCheckedContinuation { continuation in
            pending = continuation
            entered = true
            for observer in observers { observer.resume() }
            observers.removeAll()
        }
    }

    func waitUntilEntered() async {
        if entered { return }
        await withCheckedContinuation { observers.append($0) }
    }

    func release() { pending?.resume(); pending = nil }
}

@Suite("Session isolation across suspended requests")
struct SessionIsolationTests {
    @Test("An in-flight refresh cannot restore a logged-out session")
    func refreshAfterLogout() async {
        let gate = ResponseGate()
        let store = MemorySecureStore([SecureStoreKey.refreshToken: "old-refresh"])
        let transport = MockTransport { request in
            if request.url?.path == "/api/auth/refresh" {
                await gate.pause()
                return (Fixtures.session(), 200)
            }
            return (Data("{}".utf8), 200)
        }
        let client = Fixtures.client(store: store, transport: transport)
        let refresh = Task { await client.refreshSession() }
        await gate.waitUntilEntered()
        await client.logout()
        await gate.release()
        #expect(await refresh.value == .expired)
        #expect(await client.currentUser == nil)
        #expect(await client.socketToken == nil)
        #expect(store.string(for: SecureStoreKey.refreshToken) == nil)
    }

    @Test("A login response from the previous server is discarded")
    func loginAfterServerChange() async {
        let gate = ResponseGate()
        let transport = MockTransport { _ in
            await gate.pause()
            return (Fixtures.session(), 200)
        }
        let client = Fixtures.client(transport: transport)
        let login = Task { try await client.login(email: "test@example.test", password: "synthetic") }
        await gate.waitUntilEntered()
        await client.setServerOverride(URL(string: "https://other.example.test"))
        await gate.release()
        do {
            _ = try await login.value
            Issue.record("Old server login was accepted")
        } catch {
            #expect(error as? APIError == .cancelled)
        }
        #expect(await client.socketToken == nil)
    }

    @Test("A late logout response cannot clear a newer sign-in")
    func oldLogoutAfterLogin() async throws {
        let gate = ResponseGate()
        let count = Counter()
        let store = MemorySecureStore()
        let transport = MockTransport { request in
            if request.url?.path == "/api/auth/logout" {
                await gate.pause()
                return (Data("{}".utf8), 200)
            }
            let n = count.next()
            return (Fixtures.session(access: "access-\(n)", refresh: "refresh-\(n)"), 200)
        }
        let client = Fixtures.client(store: store, transport: transport)
        _ = try await client.login(email: "first@example.test", password: "synthetic")
        let logout = Task { await client.logout() }
        await gate.waitUntilEntered()
        #expect(await client.socketToken == nil)
        _ = try await client.login(email: "second@example.test", password: "synthetic")
        await gate.release()
        await logout.value
        #expect(await client.socketToken == "access-2")
        #expect(store.string(for: SecureStoreKey.refreshToken) == "refresh-2")
    }

    @Test("Old account responses are not returned after sign-out", arguments: [200, 401])
    func oldResponse(status: Int) async throws {
        let gate = ResponseGate()
        let transport = MockTransport { request in
            if request.url?.path == "/api/auth/login" { return (Fixtures.session(), 200) }
            if request.url?.path == "/api/auth/me" {
                await gate.pause()
                return (Fixtures.json(#"{"_id":"old","name":"Old Account","role":"student"}"#), status)
            }
            return (Data("{}".utf8), 200)
        }
        let client = Fixtures.client(transport: transport)
        _ = try await client.login(email: "test@example.test", password: "synthetic")
        let request = Task { try await client.send(API.me()) }
        await gate.waitUntilEntered()
        await client.logout()
        await gate.release()
        do {
            _ = try await request.value
            Issue.record("Old account response was returned")
        } catch {
            #expect(error as? APIError == .cancelled)
        }
        #expect(transport.count(path: "/api/auth/refresh") == 0)
    }
}
