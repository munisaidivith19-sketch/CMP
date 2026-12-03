#if canImport(CryptoKit)
import CryptoKit
import Foundation

/// End-to-end encryption for chat, protocol v1 — the same bytes as the web app
/// (client/src/services/e2eCrypto.js) and Android (core/E2eCrypto.kt):
///
/// * a random 32-byte content key encrypts `{"t": text}` with AES-256-GCM, bound to
///   the conversation by the additional data `"vexon-chat-e2e-v1|<conversationId>"`;
/// * for every recipient device, ECDH (P-256) between a fresh ephemeral key and the
///   device's key, then HKDF-SHA256 (salt = the label, info = the device id), gives a
///   key that wraps the content key with AES-256-GCM (additional data = the device id).
///
/// Keys are exchanged as SPKI DER (public) and PKCS#8 DER (private), base64.
/// The server only ever sees the envelope `{ v, epk, iv, ct, keys: [{ d, iv, wk }] }`.
public enum ChatE2ECrypto {
    public static let version = 1
    static let label = "vexon-chat-e2e-v1"

    public enum Failure: Error, Equatable {
        /// The message was not encrypted for this device (sent before it was set up).
        case noKeyForDevice
        case unsupportedVersion
        case malformed
    }

    /// One device key: the private key (PKCS#8 DER, base64) and its public key (SPKI DER, base64).
    public struct DeviceKey: Sendable, Equatable {
        public var deviceId: String?
        public let privatePKCS8: String
        public let publicSPKI: String

        public init(deviceId: String?, privatePKCS8: String, publicSPKI: String) {
            self.deviceId = deviceId
            self.privatePKCS8 = privatePKCS8
            self.publicSPKI = publicSPKI
        }
    }

    /// A recipient device: its id and SPKI public key (base64).
    public struct Recipient: Sendable, Equatable {
        public let deviceId: String
        public let publicKey: String

        public init(deviceId: String, publicKey: String) {
            self.deviceId = deviceId
            self.publicKey = publicKey
        }
    }

    public static func newDeviceKey() -> DeviceKey {
        let key = P256.KeyAgreement.PrivateKey()
        return DeviceKey(deviceId: nil, privatePKCS8: key.derRepresentation.base64EncodedString(),
                         publicSPKI: key.publicKey.derRepresentation.base64EncodedString())
    }

    // MARK: Encrypt

    /// The envelope for `text`, readable by exactly the given devices.
    public static func encrypt(conversationId: String, text: String, devices: [Recipient]) throws -> JSONValue {
        let contentKey = SymmetricKey(size: .bits256)
        let plain = try JSONEncoder().encode(["t": text])
        let content = try AES.GCM.seal(plain, using: contentKey, nonce: AES.GCM.Nonce(), authenticating: contentAAD(conversationId))
        let ephemeral = P256.KeyAgreement.PrivateKey()
        let ckBytes = contentKey.withUnsafeBytes { Data($0) }
        let keys: [JSONValue] = try devices.map { d in
            let wrapKey = try kek(ephemeral, try publicKey(d.publicKey), deviceId: d.deviceId)
            let wrapped = try AES.GCM.seal(ckBytes, using: wrapKey, nonce: AES.GCM.Nonce(), authenticating: Data(d.deviceId.utf8))
            return ["d": .string(d.deviceId), "iv": .string(Data(wrapped.nonce).base64EncodedString()),
                    "wk": .string((wrapped.ciphertext + wrapped.tag).base64EncodedString())]
        }
        return [
            "v": .number(Double(version)),
            "epk": .string(ephemeral.publicKey.derRepresentation.base64EncodedString()),
            "iv": .string(Data(content.nonce).base64EncodedString()),
            "ct": .string((content.ciphertext + content.tag).base64EncodedString()),
            "keys": .array(keys),
        ]
    }

    // MARK: Decrypt

    /// Plain text of an envelope. Throws `.noKeyForDevice`, or a CryptoKit error when
    /// the data was tampered with, the key is wrong or it belongs to another conversation.
    public static func decrypt(conversationId: String, envelope: JSONValue, deviceId: String, privatePKCS8: String) throws -> String {
        guard envelope["v"].int == version else { throw Failure.unsupportedVersion }
        guard let entry = envelope["keys"].list.first(where: { $0["d"].str == deviceId }) else { throw Failure.noKeyForDevice }
        guard let privateData = Data(base64Encoded: privatePKCS8), let epk = envelope["epk"].str,
              let kiv = entry["iv"].str.flatMap({ Data(base64Encoded: $0) }), let wk = entry["wk"].str.flatMap({ Data(base64Encoded: $0) }),
              let iv = envelope["iv"].str.flatMap({ Data(base64Encoded: $0) }), let ct = envelope["ct"].str.flatMap({ Data(base64Encoded: $0) }),
              wk.count > 16, ct.count > 16 else { throw Failure.malformed }
        let mine = try P256.KeyAgreement.PrivateKey(derRepresentation: privateData)
        let unwrapKey = try kek(mine, try publicKey(epk), deviceId: deviceId)
        let ck = try AES.GCM.open(sealed(nonce: kiv, combined: wk), using: unwrapKey, authenticating: Data(deviceId.utf8))
        let plain = try AES.GCM.open(sealed(nonce: iv, combined: ct), using: SymmetricKey(data: ck), authenticating: contentAAD(conversationId))
        let json = try JSONDecoder().decode(JSONValue.self, from: plain)
        return json["t"].str ?? ""
    }

    // MARK: Pieces

    private static func contentAAD(_ conversationId: String) -> Data { Data("\(label)|\(conversationId)".utf8) }

    private static func publicKey(_ spkiB64: String) throws -> P256.KeyAgreement.PublicKey {
        guard let data = Data(base64Encoded: spkiB64) else { throw Failure.malformed }
        return try P256.KeyAgreement.PublicKey(derRepresentation: data)
    }

    /// ECDH, then HKDF-SHA256 (RFC 5869) to a 32-byte AES key.
    private static func kek(_ mine: P256.KeyAgreement.PrivateKey, _ theirs: P256.KeyAgreement.PublicKey, deviceId: String) throws -> SymmetricKey {
        let shared = try mine.sharedSecretFromKeyAgreement(with: theirs)
        return shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data(label.utf8), sharedInfo: Data(deviceId.utf8), outputByteCount: 32)
    }

    /// WebCrypto / Java write AES-GCM as ciphertext followed by the 16-byte tag.
    private static func sealed(nonce: Data, combined: Data) throws -> AES.GCM.SealedBox {
        try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce), ciphertext: combined.dropLast(16), tag: combined.suffix(16))
    }
}
#endif
