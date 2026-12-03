import Foundation
import VEXONKit

/// Display formatting shared with Android (mobile-kotlin core/Format.kt). Campus
/// dates and times are on the college clock (Asia/Kolkata).
enum Fmt {
    static let campusZone = TimeZone(identifier: "Asia/Kolkata") ?? .current

    private static func formatter(_ pattern: String, zone: TimeZone = campusZone) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_IN")
        f.timeZone = zone
        f.dateFormat = pattern
        return f
    }

    /// Today on the campus clock as `yyyy-MM-dd`.
    static func todayKey(_ date: Date = Date()) -> String {
        let f = formatter("yyyy-MM-dd")
        f.locale = Locale(identifier: "en_US_POSIX")
        return f.string(from: date)
    }

    /// "13:30" → "1:30 PM" (anything else is returned unchanged).
    static func to12h(_ value: JSONValue) -> String { to12h(value.str) }

    static func to12h(_ hhmm: String?) -> String {
        guard let hhmm, !hhmm.isEmpty else { return "—" }
        let parts = hhmm.split(separator: ":")
        guard parts.count >= 2, let h = Int(parts[0]), let m = Int(parts[1]) else { return hhmm }
        let hour = h % 12 == 0 ? 12 : h % 12
        return String(format: "%d:%02d %@", hour, m, h < 12 ? "AM" : "PM")
    }

    /// A date in the campus zone with a `DateFormatter` pattern.
    static func date(_ value: JSONValue, _ pattern: String = "dd MMM yyyy") -> String {
        guard let d = value.date else { return "—" }
        return formatter(pattern).string(from: d)
    }

    static func date(_ d: Date?, _ pattern: String = "dd MMM yyyy") -> String {
        guard let d else { return "—" }
        return formatter(pattern).string(from: d)
    }

    /// A calendar day ("2026-12-02" or an ISO date at UTC midnight) without shifting it a day.
    static func classDay(_ value: JSONValue, _ pattern: String = "EEE, dd MMM") -> String {
        guard let d = value.date else { return "—" }
        return formatter(pattern, zone: TimeZone(identifier: "UTC") ?? .gmt).string(from: d)
    }

    static func dateTime(_ value: JSONValue) -> String { date(value, "dd MMM, h:mm a") }

    /// "5 min ago", "yesterday"…
    static func timeAgo(_ value: JSONValue) -> String {
        guard let d = value.date else { return "" }
        return d.formatted(.relative(presentation: .named))
    }

    /// A number without a trailing ".0".
    static func num(_ value: JSONValue) -> String {
        guard let d = value.double else { return value.text ?? "0" }
        return d.rounded() == d ? String(Int(d)) : String(format: "%.1f", d)
    }

    /// "pending_faculty" → "Pending faculty".
    static func label(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty else { return "—" }
        let spaced = raw.replacingOccurrences(of: "_", with: " ")
        return spaced.prefix(1).uppercased() + spaced.dropFirst()
    }
}
