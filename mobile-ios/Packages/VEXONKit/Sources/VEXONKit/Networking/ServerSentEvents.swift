import Foundation

/// One Server-Sent Event (`event: delta` / `data: {"text":"…"}`).
public struct ServerSentEvent: Sendable, Equatable {
    public let event: String
    public let data: String

    public init(event: String, data: String) {
        self.event = event
        self.data = data
    }

    /// The `data` line as JSON (`.null` when it is not JSON).
    public var json: JSONValue {
        (try? VEXONJSON.decoder().decode(JSONValue.self, from: Data(data.utf8))) ?? .null
    }
}

/// Splits a text/event-stream into events, line by line (WHATWG SSE rules, the
/// subset the server uses): `event:` and `data:` fields, a blank line dispatches,
/// `:` lines are comments, `\r\n` line endings are accepted.
public struct ServerSentEventParser: Sendable {
    private var event = ""
    private var data: [String] = []

    public init() {}

    /// Feed one line (without its line break). Returns an event when the line completes one.
    public mutating func feed(line raw: String) -> ServerSentEvent? {
        let line = raw.hasSuffix("\r") ? String(raw.dropLast()) : raw
        if line.isEmpty { return dispatch() }
        if line.hasPrefix(":") { return nil }
        let field: Substring
        var value: Substring
        if let colon = line.firstIndex(of: ":") {
            field = line[..<colon]
            value = line[line.index(after: colon)...]
            if value.hasPrefix(" ") { value = value.dropFirst() }
        } else {
            field = Substring(line)
            value = ""
        }
        switch field {
        case "event": event = String(value)
        case "data": data.append(String(value))
        default: break
        }
        return nil
    }

    /// The last event when the stream ends without a trailing blank line.
    public mutating func finish() -> ServerSentEvent? { dispatch() }

    private mutating func dispatch() -> ServerSentEvent? {
        defer { event = ""; data = [] }
        guard !data.isEmpty else { return nil }
        return ServerSentEvent(event: event.isEmpty ? "message" : event, data: data.joined(separator: "\n"))
    }
}
