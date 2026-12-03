import Foundation
import Testing
@testable import VEXONKit

#if canImport(CryptoKit)
@Suite("Chat end-to-end encryption")
struct ChatE2ECryptoTests {
    /// Made by the web app's own e2eCrypto.js (WebCrypto) — pins the wire format.
    static let webVector = #"""
{
  "conversationId": "6650a1b2c3d4e5f601234567",
  "deviceId": "b7a8c2d4-1111-4222-8333-944455556666",
  "devicePrivatePkcs8": "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgWu2Jsr6tkNXK1Rj/JzZ+ldr9rJVeL+r6+bE2LfgaGlGhRANCAATy9g0LEajJLFNQZ8y+dJz0rVgjqfiiYnY1jTEPnWrjtd16Ht7CbuYgzNytpn+Ye03Sa+q8EhungJ0ZvDbFY3lA",
  "devicePublicSpki": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE8vYNCxGoySxTUGfMvnSc9K1YI6n4omJ2NY0xD51q47Xdeh7ewm7mIMzcraZ/mHtN0mvqvBIbp4CdGbw2xWN5QA==",
  "text": "Lab moved to 3rd floor 🙂 — ಸರಿ \"quoted\" \\ done",
  "envelope": {
    "v": 1,
    "epk": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEkq/l2RvvGkPIh630QBjbmgA6IvAII8Anu+kYIgFdLHGLsmFsSOEi+vmlqZZr7BX6R9O0zz+yk++jjzP/cIkVhw==",
    "iv": "Z/rWnDtXwgAfkQSq",
    "ct": "wzQEyCkRBBZbsf1FEHR69/4bFUiMtFHvKbDPuoTIxiall5oZDHg1XB3KkLkxlyGLOF0LGUFeloHjVKt3059tiKwbGp3RHqH4NiGq2ngtlHT+xW5F",
    "keys": [
      {
        "d": "b7a8c2d4-1111-4222-8333-944455556666",
        "iv": "6QjGwKUjT8q4GEzt",
        "wk": "X6ZhZeLGwXWn5ChI7wSTgMiFu47RaJGLF0EDs8ufjNlun455z14QsYgtOxQRfVR0"
      }
    ]
  }
}
"""#

    private let conv = "6650a1b2c3d4e5f601234567"

    @Test("Reads a message encrypted by the web app")
    func readsWebVector() throws {
        let v = try VEXONJSON.decoder().decode(JSONValue.self, from: Data(Self.webVector.utf8))
        let text = try ChatE2ECrypto.decrypt(conversationId: v["conversationId"].str!, envelope: v["envelope"],
                                             deviceId: v["deviceId"].str!, privatePKCS8: v["devicePrivatePkcs8"].str!)
        #expect(text == v["text"].str)
    }

    @Test("Every listed device reads it, and no one else")
    func recipientsOnly() throws {
        var alice = ChatE2ECrypto.newDeviceKey(); alice.deviceId = "alice"
        var bob = ChatE2ECrypto.newDeviceKey(); bob.deviceId = "bob"
        let eve = ChatE2ECrypto.newDeviceKey()
        let text = "Lab moved to 3rd floor 🙂 — ಸರಿ"
        let env = try ChatE2ECrypto.encrypt(conversationId: conv, text: text, devices: [alice, bob].map { .init(deviceId: $0.deviceId!, publicKey: $0.publicSPKI) })
        let wire = String(decoding: try JSONEncoder().encode(env), as: UTF8.self)
        #expect(!wire.contains("Lab moved"))
        #expect(env["keys"].list.allSatisfy { Data(base64Encoded: $0["wk"].str ?? "")?.count == 48 })
        #expect(try ChatE2ECrypto.decrypt(conversationId: conv, envelope: env, deviceId: "alice", privatePKCS8: alice.privatePKCS8) == text)
        #expect(try ChatE2ECrypto.decrypt(conversationId: conv, envelope: env, deviceId: "bob", privatePKCS8: bob.privatePKCS8) == text)
        #expect(throws: ChatE2ECrypto.Failure.noKeyForDevice) {
            try ChatE2ECrypto.decrypt(conversationId: conv, envelope: env, deviceId: "eve", privatePKCS8: eve.privatePKCS8)
        }
        // Eve using Bob's entry cannot unwrap it, and the text is bound to its conversation.
        #expect(throws: (any Error).self) { try ChatE2ECrypto.decrypt(conversationId: conv, envelope: env, deviceId: "bob", privatePKCS8: eve.privatePKCS8) }
        #expect(throws: (any Error).self) { try ChatE2ECrypto.decrypt(conversationId: "ffffffffffffffffffffffff", envelope: env, deviceId: "bob", privatePKCS8: bob.privatePKCS8) }

        // Optional cross-check: E2E_EXPORT=/path writes an envelope for the web vector's device.
        if let path = ProcessInfo.processInfo.environment["E2E_EXPORT"] {
            let v = try VEXONJSON.decoder().decode(JSONValue.self, from: Data(Self.webVector.utf8))
            let out = try ChatE2ECrypto.encrypt(conversationId: conv, text: text, devices: [.init(deviceId: v["deviceId"].str!, publicKey: v["devicePublicSpki"].str!)])
            try JSONEncoder().encode(["text": .string(text), "envelope": out] as JSONValue).write(to: URL(fileURLWithPath: path))
        }
    }

    @Test("A changed ciphertext is rejected")
    func tamper() throws {
        var bob = ChatE2ECrypto.newDeviceKey(); bob.deviceId = "bob"
        let env = try ChatE2ECrypto.encrypt(conversationId: conv, text: "secret", devices: [.init(deviceId: "bob", publicKey: bob.publicSPKI)])
        var ct = Data(base64Encoded: env["ct"].str!)!
        ct[0] ^= 1
        let tampered = env.setting("ct", .string(ct.base64EncodedString()))
        #expect(throws: (any Error).self) { try ChatE2ECrypto.decrypt(conversationId: conv, envelope: tampered, deviceId: "bob", privatePKCS8: bob.privatePKCS8) }
    }
}
#endif
