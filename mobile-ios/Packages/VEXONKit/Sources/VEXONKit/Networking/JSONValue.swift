import Foundation

/// Any JSON value, for the modules ported from the Android app, which reads every
/// response as flexible JSON (`JsonElement` in mobile-kotlin). Lookups never throw:
/// a missing key or a wrong type reads as `.null`, so a field the server adds or
/// drops never breaks a screen.
public enum JSONValue: Sendable, Equatable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    // MARK: Lookup

    public subscript(key: String) -> JSONValue {
        if case .object(let o) = self { return o[key] ?? .null }
        return .null
    }

    public subscript(index: Int) -> JSONValue {
        if case .array(let a) = self, a.indices.contains(index) { return a[index] }
        return .null
    }

    public var isNull: Bool { self == .null }

    /// A string value (numbers and booleans are written out, like Android's `.str`).
    public var str: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return n.rounded() == n && abs(n) < 1e15 ? String(Int64(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return nil
        }
    }

    /// `str`, but nil when blank (Android's `.text`).
    public var text: String? {
        guard let s = str?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
        return s
    }

    public var int: Int? {
        switch self {
        case .number(let n): return n.isFinite ? Int(n) : nil
        case .string(let s): return Int(s) ?? Double(s).map { Int($0) }
        default: return nil
        }
    }

    public var double: Double? {
        switch self {
        case .number(let n): return n
        case .string(let s): return Double(s)
        default: return nil
        }
    }

    /// True only for JSON `true` (or the string "true"), like Android's `.bool`.
    public var bool: Bool {
        switch self {
        case .bool(let b): return b
        case .string(let s): return s == "true"
        default: return false
        }
    }

    /// The array's items (an object or scalar reads as empty).
    public var list: [JSONValue] {
        if case .array(let a) = self { return a }
        return []
    }

    public var strings: [String] { list.compactMap(\.str) }

    public var object: [String: JSONValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    /// A Mongo id: `_id` / `id` of an object, or the value itself when it is a bare id string.
    public var id: String? {
        switch self {
        case .string(let s): return s
        case .object: return self["_id"].str ?? self["id"].str
        default: return nil
        }
    }

    /// An ISO-8601 date string or epoch milliseconds.
    public var date: Date? {
        switch self {
        case .string(let s): return VEXONJSON.parseDate(s)
        case .number(let ms): return Date(timeIntervalSince1970: ms / 1000)
        default: return nil
        }
    }

    // MARK: Building request bodies

    /// An object from optional values; `nil` entries are left out (Android's `Omit`).
    public static func obj(_ pairs: KeyValuePairs<String, JSONValue?>) -> JSONValue {
        var o: [String: JSONValue] = [:]
        for (k, v) in pairs { if let v { o[k] = v } }
        return .object(o)
    }

    /// The same value with `key` set (or removed when `value` is nil).
    public func setting(_ key: String, _ value: JSONValue?) -> JSONValue {
        var o = object ?? [:]
        o[key] = value
        return .object(o)
    }
}

extension JSONValue: Codable {
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }
}

extension JSONValue: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral,
    ExpressibleByBooleanLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral, ExpressibleByNilLiteral {
    public init(stringLiteral value: String) { self = .string(value) }
    public init(integerLiteral value: Int) { self = .number(Double(value)) }
    public init(floatLiteral value: Double) { self = .number(value) }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    public init(dictionaryLiteral elements: (String, JSONValue)...) {
        self = .object(Dictionary(elements, uniquingKeysWith: { _, new in new }))
    }
    public init(nilLiteral: ()) { self = .null }
}

public extension JSONValue {
    init(_ string: String?) { self = string.map { .string($0) } ?? .null }
    init(_ int: Int?) { self = int.map { .number(Double($0)) } ?? .null }
    init(_ double: Double?) { self = double.map { .number($0) } ?? .null }
    init(_ bool: Bool) { self = .bool(bool) }
    init(_ strings: [String]) { self = .array(strings.map { .string($0) }) }
}
