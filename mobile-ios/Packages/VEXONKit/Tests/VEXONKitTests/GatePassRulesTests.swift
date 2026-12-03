import Foundation
import Testing
@testable import VEXONKit

@Suite("Gate pass rules")
struct GatePassRulesTests {
    @Test("A scanned QR must be a gate-pass QR meant for this screen")
    func scanProblem() {
        #expect(GateQr.scanProblem("CCGP:abc", expected: .exit) == nil)
        #expect(GateQr.scanProblem("ccrt:abc", expected: .return) == nil)
        #expect(GateQr.scanProblem("https://example.test", expected: .exit) == "Invalid Gate Pass QR code.")
        #expect(GateQr.scanProblem("CCRT:abc", expected: .exit)?.contains("return QR") == true)
        #expect(GateQr.scanProblem("CCGP:abc", expected: .return)?.contains("exit QR") == true)
    }

    @Test("Fast scan sends a QR once while it stays in view, and again after it has left")
    func repeatGate() {
        var gate = GateQr.RepeatGate(window: 3)
        let results = [
            gate.accept("CCGP:1", now: 0),
            gate.accept("CCGP:1", now: 1),
            gate.accept("CCGP:2", now: 1.5),
            gate.accept("CCGP:1", now: 3.5), // seen at 1 s, still within the window
            gate.accept("CCGP:1", now: 7),
            gate.accept(nil, now: 8),
        ]
        #expect(results == [true, false, true, false, true, false])
    }

    @Test("Parent mobile numbers: Indian 10-digit rule, formatting ignored")
    func parentMobile() {
        #expect(ParentMobile.isValid("9876543210"))
        #expect(ParentMobile.isValid("+91 98765-43210"))
        #expect(ParentMobile.isValid("09876543210"))
        #expect(!ParentMobile.isValid("1234567890"))
        #expect(!ParentMobile.isValid("98765"))
        #expect(!ParentMobile.differs("+91 98765 43210", "9876543210"))
        #expect(ParentMobile.differs("9876543211", "9876543210"))
    }

    @Test("The return reading never claims a time after it was sent")
    func returnBody() {
        let now = Date(timeIntervalSince1970: 1_000)
        let body = ReturnLocation.body(latitude: 10, longitude: 77, accuracy: 12, takenAt: now.addingTimeInterval(5), now: now)
        #expect(body["timestamp"].double == 1_000_000)
        #expect(body["sentAt"].double == 1_000_000)
        #expect(body["accuracy"].double == 12)
    }

    @Test("Return check messages: network, low accuracy, server wording, never 5xx details")
    func returnProblems() {
        #expect(ReturnLocation.verifyProblem(.network, accuracy: 10, preciseGranted: true) == ReturnLocation.network)
        let low = APIError.validation(ServerErrorBody(message: "Too far", errors: [.init(field: "location", message: "x", code: "low_accuracy")]))
        #expect(ReturnLocation.verifyProblem(low, accuracy: 900, preciseGranted: true) == ReturnLocation.approximate)
        #expect(ReturnLocation.verifyProblem(low, accuracy: 60, preciseGranted: true).contains("±60 m"))
        #expect(ReturnLocation.needsPrecise(low, accuracy: 60, preciseGranted: false))
        let outside = APIError.validation(ServerErrorBody(message: "You are not on campus yet."))
        #expect(ReturnLocation.verifyProblem(outside, accuracy: 10, preciseGranted: true) == "You are not on campus yet.")
        #expect(ReturnLocation.verifyProblem(.server(status: 500, ServerErrorBody(message: "stack trace")), accuracy: 10, preciseGranted: true) == ReturnLocation.failed)
    }
}

@Suite("Flexible JSON")
struct JSONValueTests {
    @Test("Lookups never throw and read like Android's JsonElement helpers")
    func lookups() throws {
        let json = try VEXONJSON.decoder().decode(JSONValue.self, from: Data(#"{"_id":"abc","n":3,"s":" x ","t":true,"list":[1,"2"],"o":{"name":"A"}}"#.utf8))
        #expect(json.id == "abc")
        #expect(json["n"].int == 3)
        #expect(json["n"].str == "3")
        #expect(json["s"].text == "x")
        #expect(json["t"].bool)
        #expect(json["missing"].isNull)
        #expect(json["missing"]["deeper"].str == nil)
        #expect(json["list"].list.count == 2)
        #expect(json["list"][1].int == 2)
        #expect(json["o"]["name"].str == "A")
    }

    @Test("Bodies leave out nil values and round-trip through JSON")
    func bodies() throws {
        let body = JSONValue.obj(["a": "x", "b": nil, "c": .number(2)])
        #expect(body.object?.keys.sorted() == ["a", "c"])
        let data = try VEXONJSON.encoder().encode(body)
        #expect(try VEXONJSON.decoder().decode(JSONValue.self, from: data) == body)
    }

    @Test("Path values are checked before they go into a URL")
    func pathValues() {
        #expect(API.oid("0123456789abcdef01234567") == "0123456789abcdef01234567")
        #expect(API.oid("../../admin") == API.invalidPathValue)
        #expect(API.oid("0123456789ABCDEF01234567") == API.invalidPathValue)
        #expect(API.slug("cse-club") == "cse-club")
        #expect(API.slug("a/b") == API.invalidPathValue)
        #expect(API.gatePass(id: "x/../y").path == "/gate-pass/\(API.invalidPathValue)")
    }
}
