import Foundation

/// Gate-pass QR helpers (port of mobile-kotlin core/Format.kt `GateQr`, web utils/gateQr.js).
public enum GateQr {
    public static let exitPrefix = "CCGP:"
    public static let returnPrefix = "CCRT:"

    public enum Expected: Sendable { case exit, `return` }

    /// Early, UX-only check that a scanned value is a gate-pass QR meant for this
    /// screen. It can only reject; anything that passes still goes to the server,
    /// which alone decides whether the credential is valid.
    public static func scanProblem(_ value: String?, expected: Expected) -> String? {
        let v = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        let isExit = v.hasPrefix(exitPrefix)
        let isReturn = v.hasPrefix(returnPrefix)
        if !isExit && !isReturn { return "Invalid Gate Pass QR code." }
        if expected == .exit && isReturn { return "This is a return QR. Use Return verification to record the student coming back." }
        if expected == .return && isExit { return "This is an exit QR. Use the OUT screen to record the student leaving." }
        return nil
    }

    /// A fresh id for `POST /gate-scanner/scans` (the server processes each id once).
    public static func newScanId() -> String { UUID().uuidString.lowercased() }

    /// Fast (supermarket-style) scanning: every NEW QR fires at once, while the same
    /// QR held in view is ignored until it has been out of frame for `window` seconds.
    public struct RepeatGate: Sendable {
        public let window: TimeInterval
        private var lastSeen: [String: TimeInterval] = [:]

        public init(window: TimeInterval = 3) { self.window = window }

        /// True when `data` should be sent now (`now` is a monotonic time in seconds).
        public mutating func accept(_ data: String?, now: TimeInterval) -> Bool {
            guard let data, !data.isEmpty else { return false }
            let seen = lastSeen[data]
            lastSeen[data] = now
            lastSeen = lastSeen.filter { now - $0.value <= window * 4 }
            if let seen, now - seen < window { return false }
            return true
        }
    }
}

/// Parent-OTP number checks, mirroring the server (otpService.normalizeIndianMobile).
/// UX only — the server validates again and decides.
public enum ParentMobile {
    static func last10(_ v: String?) -> String { String((v ?? "").filter(\.isNumber).suffix(10)) }

    /// True when `typed` is a different number from `registered` (formatting ignored).
    public static func differs(_ typed: String?, _ registered: String?) -> Bool { last10(typed) != last10(registered) }

    /// A 10-digit Indian mobile, optionally written with +91 / 0 / spaces / dashes.
    public static func isValid(_ typed: String?) -> Bool {
        var d = (typed ?? "").filter { ![" ", "-", "(", ")"].contains($0) }
        guard d.range(of: #"^\+?\d+$"#, options: .regularExpression) != nil else { return false }
        if d.hasPrefix("+") { d.removeFirst() }
        if d.count == 12 && d.hasPrefix("91") { d.removeFirst(2) } else if d.count == 11 && d.hasPrefix("0") { d.removeFirst() }
        return d.range(of: #"^[6-9]\d{9}$"#, options: .regularExpression) != nil
    }
}

/// Gate pass "Return to campus": the device-side rules (port of mobile-kotlin
/// core/ReturnLocation.kt). The phone reads one fresh position and sends the raw
/// reading; the server alone decides distance, accuracy and age.
public enum ReturnLocation {
    /// Keep listening this long for a precise fix (cold GPS start).
    public static let sampleSeconds: TimeInterval = 20
    /// Stop early once a fix is this precise.
    public static let goodEnoughMeters: Double = 20
    /// Never send a reading this old (server limit: 30 s).
    public static let maxFixAge: TimeInterval = 25
    /// Readings this coarse come from "approximate" location.
    public static let approximateMeters: Double = 500

    public static let permission = "Location permission is required to verify your return to campus. Tap Allow location and choose \"While Using the App\"."
    public static let permissionBlocked = "Location access is turned off for JNN. Open Settings → JNN → Location, choose \"While Using the App\" and turn on \"Precise Location\", then come back and try again."
    public static let servicesOff = "Location Services are switched off. Turn them on in Settings → Privacy & Security → Location Services, then try again."
    public static let unavailable = "Your iPhone could not provide a location right now. Make sure Location Services are on, then try again."
    public static let timeout = "Finding your location took too long. Move outdoors or near a window, keep the app open, and try again."
    public static let stale = "Your iPhone only returned an old location reading. Please try again."
    public static let approximate = "JNN has only approximate location, which cannot confirm you are on campus. Turn on Precise Location (Settings → JNN → Location → Precise Location), then try again."
    public static let network = "Your location was read, but it could not be sent — check your internet connection and try again."
    public static let failed = "Could not verify your location. Please try again."

    public static func poorAccuracy(_ meters: Double) -> String {
        "Your location is not accurate enough yet (about ±\(Int(meters.rounded())) m). Move to an open area or near a window and try again."
    }

    /// The request body: the raw reading, when it was taken, and the wall clock at
    /// send time, so the server can measure the reading's age on this device's clock.
    public static func body(latitude: Double, longitude: Double, accuracy: Double, takenAt: Date, now: Date = Date()) -> JSONValue {
        let nowMs = (now.timeIntervalSince1970 * 1000).rounded()
        let takenMs = min(nowMs, (takenAt.timeIntervalSince1970 * 1000).rounded())
        return [
            "latitude": .number(latitude),
            "longitude": .number(longitude),
            "accuracy": .number(accuracy),
            "timestamp": .number(takenMs),
            "sentAt": .number(nowMs),
        ]
    }

    /// The server's rejection code (outside_geofence, low_accuracy, stale_location), if any.
    public static func rejectionCode(_ error: APIError) -> String? { error.body?.errors?.first?.code ?? error.body?.code }

    /// Whether an "approximate only" situation should send the user to turn on Precise Location.
    public static func needsPrecise(_ error: APIError, accuracy: Double?, preciseGranted: Bool) -> Bool {
        guard let accuracy, !preciseGranted else { return false }
        return rejectionCode(error) == "low_accuracy" || accuracy >= approximateMeters
    }

    /// Message for a failed verify request. Server rejections use the server's
    /// wording; an accuracy rejection explains the device's own accuracy (never its
    /// coordinates or the distance to campus). Internal (5xx) details are never shown.
    public static func verifyProblem(_ error: APIError, accuracy: Double?, preciseGranted: Bool) -> String {
        switch error {
        case .network, .timeout: return network
        default: break
        }
        if rejectionCode(error) == "low_accuracy", let accuracy {
            return !preciseGranted || accuracy >= approximateMeters ? approximate : poorAccuracy(accuracy)
        }
        if let status = error.status, (400..<500).contains(status), let message = error.body?.message, !message.isEmpty {
            return message
        }
        return failed
    }
}
