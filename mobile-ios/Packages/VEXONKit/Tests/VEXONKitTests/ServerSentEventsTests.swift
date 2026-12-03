import Foundation
import Testing
@testable import VEXONKit

@Suite("Server-Sent Events")
struct ServerSentEventsTests {
    private func parse(_ text: String) -> [ServerSentEvent] {
        var parser = ServerSentEventParser()
        // Split on the line-feed byte, as the client does (Swift treats "\r\n" as one Character).
        let lines = text.utf8.split(separator: 0x0A, omittingEmptySubsequences: false).map { String(decoding: $0, as: UTF8.self) }
        var out = lines.compactMap { parser.feed(line: $0) }
        if let last = parser.finish() { out.append(last) }
        return out
    }

    @Test("The study assistant stream: deltas, then done")
    func assistantStream() {
        let events = parse("event: delta\ndata: {\"text\":\"Hel\"}\n\nevent: delta\ndata: {\"text\":\"lo\"}\n\nevent: done\ndata: {\"success\":true,\"conversationId\":\"c1\"}\n\n")
        #expect(events.map(\.event) == ["delta", "delta", "done"])
        #expect(events.prefix(2).compactMap { $0.json["text"].str }.joined() == "Hello")
        #expect(events[2].json["conversationId"].str == "c1")
    }

    @Test("CRLF line endings, comments, multi-line data and a missing final blank line")
    func edgeCases() {
        let events = parse(": keep-alive\r\nevent: error\r\ndata: line one\r\ndata: line two\r\n\r\ndata: {\"text\":\"x\"}")
        #expect(events == [ServerSentEvent(event: "error", data: "line one\nline two"), ServerSentEvent(event: "message", data: "{\"text\":\"x\"}")])
        #expect(parse("\n\n").isEmpty)
    }
}

#if canImport(Darwin)
/// Runs only with SSE_TEST_URL set (a local stand-in server, see the iOS notes).
@Suite("Streaming client (local server)", .enabled(if: ProcessInfo.processInfo.environment["SSE_TEST_URL"] != nil))
struct StreamingClientTests {
    private func client() -> APIClient {
        let url = URL(string: ProcessInfo.processInfo.environment["SSE_TEST_URL"]!)!
        return APIClient(configuration: ServerConfiguration(environment: .development, buildBaseURL: url),
                         store: MemorySecureStore(), allowInsecureHTTP: true)
    }

    @Test("Deltas arrive in order, even when an event is split across packets, then done")
    func stream() async throws {
        var events: [ServerSentEvent] = []
        let body = API.studyAssistantChatBody(conversationId: nil, message: "hi", useWebSearch: true)
        for try await e in client().streamEvents(path: API.studyAssistantChatPath, body: body) { events.append(e) }
        #expect(events.map(\.event) == ["delta", "delta", "done"])
        #expect(events.filter { $0.event == "delta" }.compactMap { $0.json["text"].str }.joined() == "Hello world 🙂")
        let done = events.last!.json
        #expect(done["conversationId"].str == "6650a1b2c3d4e5f601234567")
        #expect(done["echo"]["stream"].bool && done["echo"]["useStudyMaterials"].bool && done["echo"]["conversationId"].isNull)
    }

    @Test("A JSON error before the stream starts becomes the server's message")
    func jsonError() async {
        let body = API.studyAssistantChatBody(conversationId: nil, message: "fail", useWebSearch: false)
        do {
            for try await _ in client().streamEvents(path: API.studyAssistantChatPath, body: body) {}
            Issue.record("expected an error")
        } catch let error as APIError {
            #expect(error.status == 429)
            #expect(error.userMessage.contains("too many questions"))
        } catch {
            Issue.record("unexpected \(error)")
        }
    }
}
#endif
