import Foundation
import CryptoKit
import VEXONKit

/// End-to-end encrypted chat on this iPhone (port of mobile-kotlin core/E2e.kt).
///
/// * The device's private key lives in the Keychain (this device only, never synced)
///   and never leaves the phone; the server only sees public keys and ciphertext.
/// * The key is announced to the server at every sign-in, so other people's apps
///   encrypt new messages for this iPhone too.
/// * Messages sent before this iPhone was set up were never encrypted for it, so
///   they cannot be read here (that is the point of end-to-end encryption).
@MainActor
final class ChatE2E {
    static let pending = "🔒 Decrypting…"
    static let noKey = "🔒 This message was not encrypted for this iPhone, so it cannot be read here."
    static let failed = "🔒 This message could not be decrypted on this iPhone."

    private let client: APIClient
    private let store: SecureStore
    private var device: Task<ChatE2ECrypto.DeviceKey, Error>?
    private var deviceUser: String?
    /// Opened texts by envelope, so a message is decrypted once (bounded).
    private var plain: [String: String] = [:]
    private var order: [String] = []

    init(client: APIClient, store: SecureStore) {
        self.client = client
        self.store = store
    }

    func resetSession() {
        device?.cancel()
        device = nil
        deviceUser = nil
        plain.removeAll()
        order.removeAll()
    }

    private static func storeKey(_ userId: String) -> String { "vexon.chatE2EDevice.\(userId)" }

    private func load(_ userId: String) -> ChatE2ECrypto.DeviceKey? {
        guard let raw = store.string(for: Self.storeKey(userId)),
              let json = try? VEXONJSON.decoder().decode(JSONValue.self, from: Data(raw.utf8)),
              let priv = json["privateKey"].str, let pub = json["publicKey"].str else { return nil }
        return ChatE2ECrypto.DeviceKey(deviceId: json["deviceId"].str, privatePKCS8: priv, publicSPKI: pub)
    }

    private func save(_ userId: String, _ key: ChatE2ECrypto.DeviceKey) throws {
        let json = JSONValue.obj(["deviceId": key.deviceId.map { .string($0) }, "privateKey": .string(key.privatePKCS8), "publicKey": .string(key.publicSPKI)])
        let data = try JSONEncoder().encode(json)
        store.set(String(decoding: data, as: UTF8.self), for: Self.storeKey(userId))
        // Never announce a key that will disappear when the in-memory cache is lost.
        guard load(userId) == key else {
            throw APIError.decoding("Could not securely save the chat device key. Please try again.")
        }
    }

    private func setUp(_ userId: String) async throws -> ChatE2ECrypto.DeviceKey {
        try Task.checkCancellation()
        var key: ChatE2ECrypto.DeviceKey
        if let saved = load(userId) {
            key = saved
        } else {
            key = ChatE2ECrypto.newDeviceKey()
            try save(userId, key)
        }
        // Announce the key on every start: registers it, or marks the device as still in use.
        let response: JSONValue
        do {
            response = try await client.send(API.registerChatDevice(publicKey: key.publicSPKI))
        } catch let error as APIError where error.body?.code == "E2E_DEVICE_REVOKED" {
            try Task.checkCancellation()
            // Removed from the account: start again with a brand-new key.
            key = ChatE2ECrypto.newDeviceKey()
            try save(userId, key)
            response = try await client.send(API.registerChatDevice(publicKey: key.publicSPKI))
        }
        try Task.checkCancellation()
        guard let id = response["deviceId"].str else { throw APIError.decoding("No device id") }
        if key.deviceId != id {
            key.deviceId = id
            try save(userId, key)
        }
        return key
    }

    /// This iPhone's chat device for the signed-in user (set up once per session).
    @discardableResult
    func ensureDevice(userId: String) async throws -> ChatE2ECrypto.DeviceKey {
        if deviceUser != userId || device == nil {
            deviceUser = userId
            device = Task { try await setUp(userId) }
        }
        let job = device!
        do {
            return try await job.value
        } catch {
            if device == job { device = nil } // try again next time
            throw error
        }
    }

    // MARK: Reading

    private func envId(_ env: JSONValue, conversationId: String, userId: String) -> String {
        // Authenticate each distinct envelope. A cache hit must never bypass
        // authentication after ciphertext changes or across conversations/accounts.
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let value: JSONValue = [.string(userId), .string(conversationId), env]
        guard let data = try? encoder.encode(value) else { return UUID().uuidString }
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    func cached(_ env: JSONValue, conversationId: String, userId: String) -> String? {
        plain[envId(env, conversationId: conversationId, userId: userId)]
    }

    /// Plain text of an envelope on this iPhone (never throws).
    func open(conversationId: String, envelope: JSONValue, userId: String) async -> String {
        if let hit = cached(envelope, conversationId: conversationId, userId: userId) { return hit }
        // History needs only the saved private key, even offline. Registration may
        // fail or rotate a revoked device; neither should replace a key just to read.
        guard let me = load(userId), let deviceId = me.deviceId else { return Self.failed }
        let text: String
        do {
            text = try ChatE2ECrypto.decrypt(conversationId: conversationId, envelope: envelope, deviceId: deviceId, privatePKCS8: me.privatePKCS8)
        } catch ChatE2ECrypto.Failure.noKeyForDevice {
            // Re-registration can assign a new id to the same public key. The
            // original id is part of key derivation, so use the envelope entry’s
            // id and accept it only if authenticated decryption succeeds.
            for entry in envelope["keys"].list {
                guard let originalId = entry["d"].str,
                      let recovered = try? ChatE2ECrypto.decrypt(conversationId: conversationId,
                          envelope: envelope, deviceId: originalId, privatePKCS8: me.privatePKCS8) else { continue }
                remember(envelope, recovered, conversationId: conversationId, userId: userId)
                return recovered
            }
            return Self.noKey
        } catch {
            return Self.failed
        }
        remember(envelope, text, conversationId: conversationId, userId: userId)
        return text
    }

    private func remember(_ env: JSONValue, _ text: String, conversationId: String, userId: String) {
        let id = envId(env, conversationId: conversationId, userId: userId)
        if plain[id] == nil { order.append(id) }
        plain[id] = text
        if order.count > 3000 { plain[order.removeFirst()] = nil }
    }

    // MARK: Sending

    /// Send only when every participant has an encryption device. An incomplete
    /// key list must never silently downgrade a private message to server-readable text.
    /// A 409 "devices changed" (someone just set up a new device) is retried once.
    func send(conversationId: String, text: String, userId: String) async throws {
        func attempt() async throws {
            let me = try await ensureDevice(userId: userId)
            guard let deviceId = me.deviceId else { throw APIError.decoding("No chat device id") }
            let keys = try await client.send(API.conversationE2EKeys(conversationId: conversationId))
            guard keys["complete"].bool else {
                throw APIError.conflict(ServerErrorBody(message:
                    "Encrypted chat is not ready on every participant’s device. Ask them to open Chat, then try again."))
            }
            var recipients = keys["devices"].list.compactMap { d -> ChatE2ECrypto.Recipient? in
                guard let id = d["deviceId"].str, let pub = d["publicKey"].str else { return nil }
                return .init(deviceId: id, publicKey: pub)
            }
            // Include the sending phone even if the server list omits it. Otherwise
            // our plaintext cache hides an unreadable outgoing message until relaunch.
            recipients.removeAll { $0.deviceId == deviceId }
            recipients.append(.init(deviceId: deviceId, publicKey: me.publicSPKI))
            let envelope = try ChatE2ECrypto.encrypt(conversationId: conversationId, text: text, devices: recipients)
            _ = try ChatE2ECrypto.decrypt(conversationId: conversationId, envelope: envelope,
                                          deviceId: deviceId, privatePKCS8: me.privatePKCS8)
            _ = try await client.send(API.sendEncryptedMessage(conversationId: conversationId, envelope: envelope))
            remember(envelope, text, conversationId: conversationId, userId: userId)
        }
        do {
            try await attempt()
        } catch let error as APIError where error.status == 409 && error.body?.code == "E2E_DEVICES_CHANGED" {
            try await attempt()
        }
    }
}
