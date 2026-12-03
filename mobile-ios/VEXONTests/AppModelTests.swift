import Foundation
import Testing
import VEXONKit
@testable import VEXON

// SYNTHETIC TEST DATA ONLY — no real accounts, buses or GPS positions.

@MainActor
@Suite("Trip permission cancellation")
struct TripSharingSecurityTests {
    @Test("Sign-out while permission is pending cannot start location sharing")
    func signOutDuringPermission() async {
        var permission: CheckedContinuation<Bool, Never>?
        let service = TripSharingService(permissionCheck: {
            await withCheckedContinuation { permission = $0 }
        })
        let transport = StubTransport([:])
        let start = Task {
            await service.start(busId: "test-bus", busNumber: "TEST", direction: nil,
                                client: Stub.client(transport))
        }
        while permission == nil { await Task.yield() }
        service.stopForSignOut()
        permission?.resume(returning: true)
        await start.value
        #expect(service.phase == .idle)
        #expect(!service.isActive)
        #expect(transport.paths.isEmpty)
    }
}

@MainActor
@Suite("Download file boundaries")
struct MaterialDownloadSecurityTests {
    @Test("Untrusted names and IDs cannot create path components")
    func names() {
        let name = MaterialDownloader.fileName(name: "../../photo.p/d/f", title: "Ignored", id: "../a/b")
        #expect(!name.contains("/"))
        #expect(!name.contains("\\"))
        #expect(!name.contains("\n"))
        let other = MaterialDownloader.fileName(name: "../../photo.p/d/f", title: "Ignored", id: "different/a/b")
        #expect(name != other)
        #expect(!MaterialDownloader.fileName(name: nil, title: "", id: "test").isEmpty)
    }
}


@MainActor
@Suite("Decrypted message cache isolation")
struct ChatCacheSecurityTests {
    @Test("Cache cannot bypass ciphertext authentication, account scope or conversation scope")
    func isolation() async throws {
        let store = MemorySecureStore()
        let key = ChatE2ECrypto.newDeviceKey()
        let saved: JSONValue = ["deviceId": "phone", "privateKey": .string(key.privatePKCS8),
                                "publicKey": .string(key.publicSPKI)]
        store.set(String(decoding: try JSONEncoder().encode(saved), as: UTF8.self),
                  for: "vexon.chatE2EDevice.user1")
        let client = Stub.client(StubTransport([:]))
        let reader = ChatE2E(client: client, store: store)
        let envelope = try ChatE2ECrypto.encrypt(conversationId: "conversation1", text: "Private",
            devices: [.init(deviceId: "phone", publicKey: key.publicSPKI)])
        #expect(await reader.open(conversationId: "conversation1", envelope: envelope, userId: "user1") == "Private")
        #expect(await reader.open(conversationId: "conversation1", envelope: envelope, userId: "user2") != "Private")
        #expect(await reader.open(conversationId: "other", envelope: envelope, userId: "user1") != "Private")
        let tampered = envelope.setting("ct", .string(Data(repeating: 0, count: 32).base64EncodedString()))
        #expect(await reader.open(conversationId: "conversation1", envelope: tampered, userId: "user1") != "Private")
        reader.resetSession()
        #expect(reader.cached(envelope, conversationId: "conversation1", userId: "user1") == nil)
        #expect(await reader.open(conversationId: "conversation1", envelope: envelope, userId: "user1") == "Private")
    }
}

@MainActor
@Suite("Chat quoted replies")
struct ChatReplyTests {
    private func message(deleted: Bool = false) throws -> ChatMessage {
        let body = """
        {"_id":"message1","sender":{"_id":"sender1","name":"Test Sender"},
         "body":"First line\\nSecond line","createdAt":"2026-12-03T10:00:00Z",
         "deletedAt":\(deleted ? "\"2026-12-03T10:01:00Z\"" : "null")}
        """
        return try VEXONJSON.decoder().decode(ChatMessage.self, from: Data(body.utf8))
    }

    @Test("Quotes round-trip as ordinary message content and preserve multiline text")
    func roundTrip() {
        let quote = ChatReplyQuote(author: "Test Sender", text: "First line\n\nSecond line")
        let parsed = ChatReplyQuote.split(quote.message(body: "My answer\nAnother line"))
        #expect(parsed.quote == quote)
        #expect(parsed.body == "My answer\nAnother line")
        #expect(ChatReplyQuote.split("Ordinary message").quote == nil)
        #expect(ChatReplyQuote.split("> **Incomplete**\nanswer").quote == nil)
    }

    @Test("Selecting and cancelling a reply preserves the draft")
    func selection() throws {
        let model = ChatThreadModel(conversationId: "conversation1")
        model.draft = "My answer"
        #expect(model.reply(to: try message(), author: "Test Sender"))
        let outgoing = try #require(model.outgoingMessage)
        #expect(ChatReplyQuote.split(outgoing.body).quote?.text == "First line\nSecond line")
        model.cancelReply()
        #expect(model.replyQuote == nil)
        #expect(model.draft == "My answer")
        #expect(model.outgoingMessage?.body == "My answer")
        #expect(!model.reply(to: try message(deleted: true), author: "Test Sender"))
    }

    @Test("A failed send keeps both the reply target and draft for retry")
    func failedSend() async throws {
        let model = ChatThreadModel(conversationId: "conversation1")
        #expect(model.reply(to: try message(), author: "Test Sender"))
        model.draft = "My answer"
        await model.send(client: Stub.client(StubTransport([
            "/api/chat/conversations/conversation1/messages": (500, #"{"message":"Try later"}"#)
        ])))
        #expect(model.replyQuote != nil)
        #expect(model.draft == "My answer")
        #expect(model.sendError != nil)
    }

    @Test("Successful send clears the quote; quoted content counts toward the limit")
    func successfulSend() async throws {
        let model = ChatThreadModel(conversationId: "conversation1")
        #expect(model.reply(to: try message(), author: "Test Sender"))
        model.draft = String(repeating: "a", count: 5000)
        #expect(model.outgoingMessage == nil)
        model.draft = "My answer"
        await model.send(client: Stub.client(StubTransport([
            "/api/chat/conversations/conversation1/messages": (200, "{}")
        ])))
        #expect(model.replyQuote == nil)
        #expect(model.draft.isEmpty)
    }
}

@Suite("Chat participant photos")
struct ChatParticipantAvatarTests {
    private let personId = "6650a1b2c3d4e5f601234567"

    @Test("Abbreviated conversation participant gets its photo from the profile")
    func missingAvatar() async throws {
        let transport = StubTransport([
            "/api/users/6650a1b2c3d4e5f601234567": (200, #"{"_id":"6650a1b2c3d4e5f601234567","avatar":"/uploads/profile.png"}"#)
        ])
        let person = PersonRef(id: personId, name: "Test Student")
        let path = try await ChatParticipantAvatar.path(for: person, client: Stub.client(transport))
        #expect(path == "/uploads/profile.png")
        let config = ServerConfiguration(environment: .testing, buildBaseURL: URL(string: "https://vexon.example.test"))
        #expect(config.assetURL(path)?.absoluteString == "https://vexon.example.test/uploads/profile.png")
    }

    @Test("An existing conversation photo needs no profile request")
    func existingAvatar() async throws {
        let transport = StubTransport([:])
        let person = PersonRef(id: personId, name: "Test Student", avatar: "https://images.example.test/photo.png")
        let path = try await ChatParticipantAvatar.path(for: person, client: Stub.client(transport))
        #expect(path == person.avatar)
        #expect(transport.paths.isEmpty)
    }

    @Test("An empty participant avatar also loads the profile; no photo keeps the fallback")
    func emptyAvatar() async throws {
        let transport = StubTransport([
            "/api/users/6650a1b2c3d4e5f601234567": (200, #"{"_id":"6650a1b2c3d4e5f601234567","avatar":null}"#)
        ])
        let person = PersonRef(id: personId, name: "Test Student", avatar: " ")
        #expect(try await ChatParticipantAvatar.path(for: person, client: Stub.client(transport)) == nil)
        #expect(transport.paths.count == 1)
    }
}

@MainActor
@Suite("Chat encryption after reopening")
struct ChatE2EReopenTests {
    @Test("Outgoing messages remain readable without the sender cache")
    func reopenSentMessage() async throws {
        let store = MemorySecureStore()
        let transport = ChatEnvelopeTransport()
        let client = APIClient(configuration: ServerConfiguration(environment: .testing,
                               buildBaseURL: URL(string: "https://vexon.example.test")),
                               transport: transport, store: store)
        let sender = ChatE2E(client: client, store: store)
        try await sender.send(conversationId: "6650a1b2c3d4e5f601234567", text: "Still readable", userId: "user1")
        let envelope = try #require(transport.sentEnvelope())
        #expect(envelope["keys"].list.contains { $0["d"].str == "this-iphone" })
        // A fresh service has no plaintext or device-task cache. Reads must not
        // depend on another registration request, including while offline.
        let reopened = ChatE2E(client: client, store: store)
        #expect(await reopened.open(conversationId: "6650a1b2c3d4e5f601234567", envelope: envelope, userId: "user1") == "Still readable")
        #expect(transport.registrationCount() == 1)
    }

    @Test("Incomplete encryption keys never send a plaintext message")
    func incompleteKeys() async {
        let transport = StubTransport([
            "/api/chat/e2e/devices": (200, #"{"deviceId":"phone"}"#),
            "/api/chat/conversations/6650a1b2c3d4e5f601234567/e2e-keys": (200, #"{"complete":false,"devices":[]}"#)
        ])
        let client = Stub.client(transport)
        let sender = ChatE2E(client: client, store: MemorySecureStore())
        do {
            try await sender.send(conversationId: "6650a1b2c3d4e5f601234567",
                                  text: "Must stay encrypted", userId: "user1")
            Issue.record("Plaintext fallback was allowed")
        } catch {
            #expect(!transport.paths.contains { $0.hasSuffix("/messages") })
        }
    }

    @Test("A key that cannot be saved is never registered or used to send")
    func storageFailure() async {
        let transport = ChatEnvelopeTransport()
        let store = RejectingChatStore()
        let client = APIClient(configuration: ServerConfiguration(environment: .testing,
                               buildBaseURL: URL(string: "https://vexon.example.test")),
                               transport: transport, store: store)
        do {
            try await ChatE2E(client: client, store: store).send(
                conversationId: "6650a1b2c3d4e5f601234567", text: "Must not disappear", userId: "user1")
            Issue.record("Expected key persistence failure")
        } catch {
            #expect(transport.registrationCount() == 0)
            #expect(transport.sentEnvelope() == nil)
        }
    }

    @Test("History remains readable if registration changes the device id")
    func changedDeviceId() async throws {
        let store = MemorySecureStore()
        let transport = ChatEnvelopeTransport()
        let client = APIClient(configuration: ServerConfiguration(environment: .testing,
                               buildBaseURL: URL(string: "https://vexon.example.test")),
                               transport: transport, store: store)
        let key = ChatE2ECrypto.newDeviceKey()
        let envelope = try ChatE2ECrypto.encrypt(conversationId: "6650a1b2c3d4e5f601234567", text: "Old device id",
            devices: [.init(deviceId: "previous-device-id", publicKey: key.publicSPKI)])
        let saved: JSONValue = ["deviceId": "this-iphone", "privateKey": .string(key.privatePKCS8),
                                "publicKey": .string(key.publicSPKI)]
        store.set(String(decoding: try JSONEncoder().encode(saved), as: UTF8.self),
                  for: "vexon.chatE2EDevice.user1")
        let reader = ChatE2E(client: client, store: store)
        #expect(await reader.open(conversationId: "6650a1b2c3d4e5f601234567", envelope: envelope, userId: "user1") == "Old device id")
        #expect(transport.registrationCount() == 0)
        // A different conversation must still fail authentication.
        let otherReader = ChatE2E(client: client, store: store)
        #expect(await otherReader.open(conversationId: "other", envelope: envelope, userId: "user1") == ChatE2E.noKey)
    }

    @Test("A missing local key does not permanently cache a decryption failure")
    func retryAfterKeyBecomesAvailable() async throws {
        let store = MemorySecureStore()
        let transport = ChatEnvelopeTransport()
        let client = APIClient(configuration: ServerConfiguration(environment: .testing,
                               buildBaseURL: URL(string: "https://vexon.example.test")),
                               transport: transport, store: store)
        let key = ChatE2ECrypto.newDeviceKey()
        let envelope = try ChatE2ECrypto.encrypt(conversationId: "6650a1b2c3d4e5f601234567", text: "Recovered",
            devices: [.init(deviceId: "this-iphone", publicKey: key.publicSPKI)])
        let reader = ChatE2E(client: client, store: store)
        #expect(await reader.open(conversationId: "6650a1b2c3d4e5f601234567", envelope: envelope, userId: "user1") == ChatE2E.failed)
        let saved: JSONValue = ["deviceId": "this-iphone", "privateKey": .string(key.privatePKCS8),
                                "publicKey": .string(key.publicSPKI)]
        store.set(String(decoding: try JSONEncoder().encode(saved), as: UTF8.self),
                  for: "vexon.chatE2EDevice.user1")
        #expect(await reader.open(conversationId: "6650a1b2c3d4e5f601234567", envelope: envelope, userId: "user1") == "Recovered")
        #expect(transport.registrationCount() == 0)
    }
}

private struct RejectingChatStore: SecureStore {
    func string(for key: String) -> String? { nil }
    func set(_ value: String?, for key: String) {}
}

private final class ChatEnvelopeTransport: HTTPTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var envelope: JSONValue?
    private var registrations = 0

    func send(_ request: URLRequest) async throws -> (Data, Int) {
        try respond(request)
    }

    private func respond(_ request: URLRequest) throws -> (Data, Int) {
        lock.lock()
        defer { lock.unlock() }
        switch request.url?.path {
        case "/api/chat/e2e/devices":
            registrations += 1
            return (Data(#"{"deviceId":"this-iphone"}"#.utf8), 200)
        case "/api/chat/conversations/6650a1b2c3d4e5f601234567/e2e-keys":
            // Reproduce a server snapshot that has not included this phone yet.
            return (Data(#"{"complete":true,"devices":[]}"#.utf8), 200)
        case "/api/chat/conversations/6650a1b2c3d4e5f601234567/messages":
            let body = try VEXONJSON.decoder().decode(JSONValue.self, from: request.httpBody ?? Data())
            envelope = body["e2e"]
            return (Data("{}".utf8), 200)
        default:
            return (Data("{}".utf8), 404)
        }
    }

    func sentEnvelope() -> JSONValue? {
        lock.lock()
        defer { lock.unlock() }
        return envelope
    }

    func registrationCount() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return registrations
    }
}

/// Scripted HTTP transport keyed by request path.
final class StubTransport: HTTPTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var routes: [String: (Int, String)]
    private(set) var paths: [String] = []

    init(_ routes: [String: (Int, String)]) { self.routes = routes }

    func set(_ path: String, _ status: Int, _ body: String) {
        lock.lock(); routes[path] = (status, body); lock.unlock()
    }

    func send(_ request: URLRequest) async throws -> (Data, Int) {
        guard let (status, body) = route(for: request.url?.path ?? "") else { return (Data(#"{"message":"not stubbed"}"#.utf8), 404) }
        return (Data(body.utf8), status)
    }

    private func route(for path: String) -> (Int, String)? {
        lock.lock(); defer { lock.unlock() }
        paths.append(path)
        return routes[path]
    }
}

enum Stub {
    static func client(_ transport: StubTransport) -> APIClient {
        APIClient(configuration: ServerConfiguration(environment: .testing, buildBaseURL: URL(string: "https://vexon.example.test")),
                  transport: transport, store: MemorySecureStore(), retryDelay: { _ in })
    }

    static let config = #"{"mapStyleUrl":"https://tiles.example.test/style.json","mapAttribution":"test","studentVisibility":"all","liveSeconds":60,"staleSeconds":300,"canManage":false,"canShare":false}"#

    static func buses(at: String) -> String {
        """
        {"buses":[
          {"_id":"bus1","number":"TEST-01","route":{"_id":"r1","name":"Test Route"},"location":{"lat":12.90,"lng":77.50,"at":"\(at)","speed":5,"heading":90},"tracking":"live","trip":null},
          {"_id":"bus2","number":"TEST-02","route":"r2","location":null,"tracking":"offline","trip":null}
        ],"serverTime":"\(at)"}
        """
    }

    static func iso(_ date: Date) -> String { VEXONJSON.formatISO(date) }
}

@MainActor
@Suite("Bus tracking model")
struct BusTrackingModelTests {
    @Test("Initial snapshot loads all authorised buses, offline ones included")
    func snapshot() async {
        let now = Date()
        let transport = StubTransport(["/api/transport/config": (200, Stub.config), "/api/transport/buses": (200, Stub.buses(at: Stub.iso(now)))])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        #expect(model.buses.map(\.number) == ["TEST-01", "TEST-02"])
        #expect(model.liveCount == 1)
        #expect(model.buses.last?.tracking == .offline)
    }

    @Test("A newer fix moves the bus; older, invalid or unknown-bus fixes are ignored")
    func liveFixes() async throws {
        let t0 = Date()
        let transport = StubTransport(["/api/transport/config": (200, Stub.config), "/api/transport/buses": (200, Stub.buses(at: Stub.iso(t0)))])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()

        func event(_ bus: String, _ lat: Double, _ at: Date) throws -> BusLocationEvent {
            try VEXONJSON.decoder().decode(BusLocationEvent.self, from: Data("""
            {"busId":"\(bus)","lat":\(lat),"lng":77.5,"at":"\(Stub.iso(at))","accuracy":5,"speed":6,"heading":45,"source":"phone","tripId":"t1"}
            """.utf8))
        }

        await model.apply(try event("bus1", 12.91, t0.addingTimeInterval(5)))
        #expect(model.busesById["bus1"]?.location?.lat == 12.91)
        #expect(model.lastMovedBusId == "bus1")

        await model.apply(try event("bus1", 12.80, t0.addingTimeInterval(-30))) // out of order
        #expect(model.busesById["bus1"]?.location?.lat == 12.91)

        await model.apply(try event("bus1", 95, t0.addingTimeInterval(10))) // invalid latitude
        #expect(model.busesById["bus1"]?.location?.lat == 12.91)

        await model.apply(try event("not-mine", 12.5, t0.addingTimeInterval(10))) // not in this viewer's snapshot
        #expect(model.busesById["not-mine"] == nil)

        // First fix for a bus that had none brings it online.
        await model.apply(try event("bus2", 12.95, t0.addingTimeInterval(10)))
        #expect(model.busesById["bus2"]?.tracking == .live)
    }

    @Test("A bus that stops reporting turns stale, then offline, without a reload")
    func freshnessDowngrade() async {
        let t0 = Date()
        let transport = StubTransport(["/api/transport/config": (200, Stub.config), "/api/transport/buses": (200, Stub.buses(at: Stub.iso(t0)))])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        model.tick(t0.addingTimeInterval(120))
        #expect(model.buses.first?.tracking == .stale)
        model.tick(t0.addingTimeInterval(600))
        #expect(model.buses.first?.tracking == .offline)
    }

    @Test("Selecting a bus loads detail; an unavailable ETA keeps the server's reason")
    func detailAndEta() async {
        let now = Stub.iso(Date())
        let transport = StubTransport([
            "/api/transport/config": (200, Stub.config),
            "/api/transport/buses": (200, Stub.buses(at: now)),
            "/api/transport/buses/bus1": (200, """
            {"bus":{"_id":"bus1","number":"TEST-01","route":{"_id":"r1","name":"Test Route"},"location":{"lat":12.9,"lng":77.5,"at":"\(now)"},"tracking":"live","trip":null},
             "route":{"_id":"r1","name":"Test Route","stops":[{"_id":"s1","name":"Stop A","lat":12.9,"lng":77.5,"sequence":1},{"_id":"s2","name":"Stop B","lat":12.95,"lng":77.55,"sequence":2}],"geometry":null},
             "progress":{"fraction":0.1,"offRoute":false,"passedSequences":[1],"alongMeters":100},
             "eta":{"status":"unavailable","reason":"Not enough movement data yet — the bus may be stopped","computedAt":"\(now)"},
             "myStop":"s2","travelled":[],"serverTime":"\(now)"}
            """),
        ])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        await model.select(busId: "bus1")
        #expect(model.detail.value?.route?.stops.count == 2)
        #expect(model.selectedStopId == "s2") // the student's assigned stop
        #expect(BusMath.etaText(model.detail.value?.eta) == "Not enough movement data yet — the bus may be stopped")
    }

    @Test("Access revoked (404 on detail) removes the bus and clears the selection")
    func revokedBus() async {
        let transport = StubTransport(["/api/transport/config": (200, Stub.config), "/api/transport/buses": (200, Stub.buses(at: Stub.iso(Date())))])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        transport.set("/api/transport/buses/bus1", 404, #"{"message":"Bus not found"}"#)
        await model.select(busId: "bus1")
        #expect(model.selectedBusId == nil)
        #expect(model.busesById["bus1"] == nil)
    }

    @Test("A forbidden role sees the server's message, not an empty map")
    func forbidden() async {
        let transport = StubTransport(["/api/transport/config": (403, #"{"message":"You do not have access to bus tracking"}"#)])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        guard case .failed(let error) = model.listState else { Issue.record("expected failure"); return }
        #expect(error.userMessage == "You do not have access to bus tracking")
    }

    @Test("Multiple buses update independently")
    func multipleBuses() async throws {
        let t0 = Date()
        let transport = StubTransport(["/api/transport/config": (200, Stub.config), "/api/transport/buses": (200, Stub.buses(at: Stub.iso(t0)))])
        let model = BusTrackingModel(client: Stub.client(transport))
        await model.load()
        for i in 1...20 {
            for bus in ["bus1", "bus2"] {
                let e = try VEXONJSON.decoder().decode(BusLocationEvent.self, from: Data("""
                {"busId":"\(bus)","lat":\(12.9 + Double(i) * 0.001),"lng":77.5,"at":"\(Stub.iso(t0.addingTimeInterval(Double(i))))"}
                """.utf8))
                await model.apply(e)
            }
        }
        #expect(model.busesById["bus1"]?.location?.lat == model.busesById["bus2"]?.location?.lat)
        #expect(abs((model.busesById["bus1"]?.location?.lat ?? 0) - 12.92) < 0.0001)
    }
}

@MainActor
@Suite("Sign-in form")
struct LoginFormModelTests {
    @Test("Validation mirrors the Android sign-in screen")
    func validation() {
        let form = LoginFormModel()
        #expect(!form.validate())
        #expect(form.emailError == "Email is required")
        form.email = "not-an-email"
        form.password = "x"
        #expect(!form.validate())
        #expect(form.emailError == "Enter a valid email")
        form.email = "student@example.test"
        #expect(form.validate())
    }

    @Test("Locked account disables the form")
    func locked() async {
        let form = LoginFormModel()
        form.email = "student@example.test"
        form.password = "wrong"
        await form.submit { _, _ in throw APIError.locked(ServerErrorBody(message: "Locked for 15 minutes", locked: true)) }
        #expect(form.isLocked)
        #expect(form.lockedMessage == "Locked for 15 minutes")
    }

    @Test("Remaining attempts are shown after a failed sign-in; password cleared on success")
    func attempts() async {
        let form = LoginFormModel()
        form.email = "student@example.test"
        form.password = "wrong"
        await form.submit { _, _ in throw APIError.unauthorized(ServerErrorBody(message: "Invalid credentials", remainingAttempts: 3)) }
        #expect(form.remainingAttempts == 3)
        #expect(form.errorMessage == "Invalid credentials")
        await form.submit { _, _ in }
        #expect(form.password.isEmpty)
    }
}

@MainActor
@Suite("Chat thread")
struct ChatThreadModelTests {
    @Test("Socket and refetch copies of a message are merged once, in order")
    func merge() async throws {
        let model = ChatThreadModel(conversationId: "c1")
        func message(_ id: String, _ seconds: Int) throws -> ChatMessage {
            try VEXONJSON.decoder().decode(ChatMessage.self, from: Data("""
            {"_id":"\(id)","conversation":"c1","sender":{"_id":"u2","name":"Test Friend"},"body":"m\(id)","createdAt":"2026-10-16T08:00:\(String(format: "%02d", seconds)).000Z"}
            """.utf8))
        }
        model.merge([try message("b", 20), try message("a", 10)])
        let event = RealtimeEvent(name: "chat:message", payload: Data("""
        {"conversationId":"c1","message":{"_id":"b","conversation":"c1","sender":{"_id":"u2","name":"Test Friend"},"body":"mb","createdAt":"2026-10-16T08:00:20.000Z"}}
        """.utf8))
        await model.handle(event)
        let other = RealtimeEvent(name: "chat:message", payload: Data("""
        {"conversationId":"OTHER","message":{"_id":"z","conversation":"OTHER","sender":"u3","body":"x","createdAt":"2026-10-16T08:00:30.000Z"}}
        """.utf8))
        await model.handle(other)
        #expect(model.messages.map(\.id) == ["a", "b"])
    }

    @Test("Messages sent in the same millisecond keep one stable order across merges")
    func sameTimestampIsStable() throws {
        let model = ChatThreadModel(conversationId: "c1")
        func message(_ id: String) throws -> ChatMessage {
            try VEXONJSON.decoder().decode(ChatMessage.self, from: Data("""
            {"_id":"\(id)","conversation":"c1","sender":{"_id":"u2","name":"Test Friend"},"body":"m\(id)","createdAt":"2026-10-16T08:00:10.000Z"}
            """.utf8))
        }
        model.merge([try message("m3"), try message("m1"), try message("m2")])
        let first = model.messages.map(\.id)
        for _ in 0..<20 { model.merge([try message("m2")]) } // refetch copies arriving again and again
        #expect(first == ["m1", "m2", "m3"])
        #expect(model.messages.map(\.id) == first)
    }
}
