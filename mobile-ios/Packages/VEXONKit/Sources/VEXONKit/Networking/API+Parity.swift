import Foundation

/// Endpoints for the modules ported from the Android app (mobile-kotlin core/Api.kt),
/// with the same paths, query parameters and bodies. Responses are flexible
/// `JSONValue`, as on Android. Every rule (roles, scope, ownership) is enforced by
/// the server; these only describe the calls.
public extension API {
    typealias JSONEndpoint = Endpoint<JSONValue>

    // MARK: Safe path values (mobile-kotlin core/ApiPath.kt)

    /// A value that failed its check. One plain segment the server answers 404 to,
    /// so an id from a notification or payload can never add a path segment or "..".
    static let invalidPathValue = "invalid"

    /// A MongoDB ObjectId: exactly 24 lowercase hex characters.
    static func oid(_ value: String?) -> String {
        guard let value, value.count == 24, value.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }) else {
            return invalidPathValue
        }
        return value
    }

    static func slug(_ value: String?) -> String {
        guard let value, (1...80).contains(value.count),
              value.range(of: #"^[a-z0-9][a-z0-9-]*$"#, options: .regularExpression) != nil else { return invalidPathValue }
        return value
    }

    static func keyword(_ value: String?) -> String {
        guard let value, (1...40).contains(value.count),
              value.range(of: #"^[a-z0-9][a-z0-9_-]*$"#, options: .regularExpression) != nil else { return invalidPathValue }
        return value
    }

    // MARK: Generic

    static func getJSON(_ path: String, query: [String: String?] = [:]) -> JSONEndpoint {
        Endpoint(.get, path, query: query)
    }

    static func sendJSON(_ method: HTTPMethod, _ path: String, body: JSONValue? = nil, timeout: TimeInterval = 20) -> JSONEndpoint {
        Endpoint(method, path, body: body, timeout: timeout)
    }

    // MARK: Account / home

    static func dashboard() -> JSONEndpoint { getJSON("/dashboard") }
    static func chatUnread() -> JSONEndpoint { getJSON("/chat/unread") }
    static func notificationsJSON(limit: Int) -> JSONEndpoint { getJSON("/notifications", query: ["limit": String(limit)]) }
    static func transportMeJSON() -> JSONEndpoint { getJSON("/transport/me") }
    /// Exams from a campus day key (`yyyy-MM-dd`).
    static func examsJSON(from: String?) -> JSONEndpoint { getJSON("/exams", query: ["from": from]) }
    static func attendanceSummary() -> JSONEndpoint { getJSON("/attendance/summary") }
    static func alumniDashboard() -> JSONEndpoint { getJSON("/alumni/dashboard") }

    /// First sign-in: accept the Terms version shown. Returns the new legal status.
    static func acceptTerms(version: Int) -> JSONEndpoint {
        sendJSON(.post, "/legal/accept", body: ["policyId": "terms", "version": JSONValue(version), "agreed": true])
    }

    // MARK: JNN Study Assistant (AI)

    /// Streamed with `APIClient.streamEvents` (`delta` events, then `done` or `error`).
    static let studyAssistantChatPath = "/ai/study-assistant/chat"

    static func studyAssistantChatBody(conversationId: String?, message: String, useWebSearch: Bool) -> JSONValue {
        .obj(["conversationId": conversationId.map { .string($0) }, "message": .string(message),
              "useStudyMaterials": true, "useWebSearch": .bool(useWebSearch), "stream": true])
    }

    static func assistantConversation(id: String) -> JSONEndpoint { getJSON("/ai/study-assistant/conversations/\(oid(id))") }
    static func deleteAssistantConversation(id: String) -> JSONEndpoint { sendJSON(.delete, "/ai/study-assistant/conversations/\(oid(id))") }

    // MARK: Chat: new conversations, groups, deleting

    /// People search; `context: "picker"` is scoped by the server's chat rules.
    static func users(_ query: [String: String?]) -> JSONEndpoint { getJSON("/users", query: query) }
    static func peopleFilters() -> JSONEndpoint { getJSON("/users/people-filters") }
    /// HOD group builder: every student of one class.
    static func groupClass(year: String, section: String) -> JSONEndpoint {
        getJSON("/chat/group-class", query: ["year": year, "section": section])
    }
    static func createConversation(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/chat/conversations", body: body) }
    static func deleteChatMessage(conversationId: String, messageId: String) -> JSONEndpoint {
        sendJSON(.delete, "/chat/conversations/\(oid(conversationId))/messages/\(oid(messageId))")
    }

    // MARK: Chat end-to-end encryption

    /// Register (or re-announce) this device's chat public key. Returns `{ deviceId }`.
    static func registerChatDevice(publicKey: String) -> JSONEndpoint {
        sendJSON(.post, "/chat/e2e/devices", body: ["publicKey": .string(publicKey), "platform": "ios"])
    }

    /// Public keys of every participant's devices: `{ complete, devices: [{ deviceId, userId, publicKey }] }`.
    static func conversationE2EKeys(conversationId: String) -> JSONEndpoint {
        getJSON("/chat/conversations/\(oid(conversationId))/e2e-keys")
    }

    /// Send an end-to-end encrypted message (the server stores only the envelope).
    static func sendEncryptedMessage(conversationId: String, envelope: JSONValue) -> Endpoint<EmptyResponse> {
        Endpoint(.post, "/chat/conversations/\(oid(conversationId))/messages", body: ["e2e": envelope] as JSONValue)
    }

    // MARK: Gate pass

    static func gatePasses(_ query: [String: String?] = [:]) -> JSONEndpoint { getJSON("/gate-pass", query: query) }
    static func gatePass(id: String) -> JSONEndpoint { getJSON("/gate-pass/\(oid(id))") }
    static func gatePassQr(id: String) -> JSONEndpoint { getJSON("/gate-pass/\(oid(id))/qr") }
    static func gateDashboard() -> JSONEndpoint { getJSON("/gate-pass/dashboard") }
    static func securityDashboard() -> JSONEndpoint { getJSON("/gate-pass/dashboard/security") }
    /// `view`: in | out | left.
    static func securityStudents(view: String) -> JSONEndpoint {
        getJSON("/gate-pass/dashboard/security/students", query: ["view": view])
    }
    static func createGatePass(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/gate-pass", body: body) }
    static func createDayScholarOuting(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/gate-pass/outing", body: body) }
    static func createEmergencyGatePass(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/gate-pass/emergency", body: body) }
    static func facultyReviewGatePass(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/faculty-review", body: body) }
    static func hodReviewGatePass(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/hod-review", body: body) }
    static func principalReviewGatePass(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/principal-review", body: body) }
    static func emergencyReviewGatePass(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/emergency-review", body: body) }
    static func parentOtp(id: String) -> JSONEndpoint { getJSON("/gate-pass/\(oid(id))/parent-otp") }
    /// `mobile` + `reason` only when the faculty edited the number (registered one not reachable).
    static func requestParentOtp(id: String, mobile: String? = nil, reason: String? = nil) -> JSONEndpoint {
        sendJSON(.post, "/gate-pass/\(oid(id))/parent-otp", body: mobile.map { ["mobile": .string($0), "reason": .string(reason ?? "")] })
    }
    static func verifyParentOtp(id: String, otp: String) -> JSONEndpoint {
        sendJSON(.post, "/gate-pass/\(oid(id))/parent-otp/verify", body: ["otp": .string(otp)])
    }
    static func cancelGatePass(id: String) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/cancel") }
    static func verifyGatePass(code: String) -> JSONEndpoint { sendJSON(.post, "/gate-pass/verify", body: ["code": .string(code)]) }
    static func recordGateOut(id: String, code: String) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/out", body: ["code": .string(code)]) }
    static func recordGateIn(id: String, code: String) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/\(oid(id))/in", body: ["code": .string(code)]) }
    static func verifyReturnCredential(code: String) -> JSONEndpoint { sendJSON(.post, "/gate-pass/return/verify", body: ["code": .string(code)]) }
    static func verifyReturnLocation(id: String, reading: JSONValue) -> JSONEndpoint {
        sendJSON(.post, "/gate-pass/\(oid(id))/return-location/verify", body: reading)
    }
    static func returnCredential(id: String) -> JSONEndpoint { getJSON("/gate-pass/\(oid(id))/return-credential") }
    /// Fast scan: one call verifies AND records (exit or return — the QR decides). Idempotent per `scanId`.
    static func submitGateScan(scanId: String, payload: String) -> JSONEndpoint {
        sendJSON(.post, "/gate-scanner/scans", body: ["scanId": .string(scanId), "payload": .string(payload), "source": "camera"], timeout: 10)
    }
    static func massApproveGatePass(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/gate-pass/mass-approve", body: body) }
    /// Students left out of recent mass outpasses, in the viewer's scope (a student: themselves).
    static func massOutpassNotIssued() -> JSONEndpoint { getJSON("/gate-pass/mass-outpass/not-issued") }

    // Bulk approval ("Bind") groups: class in-charge builds, HOD forwards, principal approves.
    static func bindGroups(_ query: [String: String?] = [:]) -> JSONEndpoint { getJSON("/gate-pass/bind-groups", query: query) }
    static func createBindGroup(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/gate-pass/bind-groups", body: body) }
    static func deleteBindGroup(id: String) -> JSONEndpoint { sendJSON(.delete, "/gate-pass/bind-groups/\(oid(id))") }
    static func bindGatePass(id: String, groupId: String) -> JSONEndpoint {
        sendJSON(.post, "/gate-pass/\(oid(id))/bind", body: ["groupId": .string(groupId)])
    }
    static func unbindGatePass(id: String) -> JSONEndpoint { sendJSON(.delete, "/gate-pass/\(oid(id))/bind") }
    static func submitBindGroup(id: String) -> JSONEndpoint { sendJSON(.post, "/gate-pass/bind-groups/\(oid(id))/submit") }
    static func hodReviewBindGroup(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/bind-groups/\(oid(id))/hod-review", body: body) }
    static func principalReviewBindGroup(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/gate-pass/bind-groups/\(oid(id))/principal-review", body: body) }
    static func rejectBindMember(groupId: String, passId: String, reason: String?) -> JSONEndpoint {
        sendJSON(.patch, "/gate-pass/bind-groups/\(oid(groupId))/members/\(oid(passId))/reject",
                 body: .obj(["reason": reason.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : .string($0) }]))
    }

    // MARK: OD & Leave (students apply; class in-charge → HOD → principal review)

    static func myOdLeave(requestType: String?) -> JSONEndpoint {
        getJSON("/attendance/od-leave/my", query: ["limit": "30", "requestType": requestType])
    }
    static func odLeaveReviews(status: String?) -> JSONEndpoint {
        getJSON("/attendance/od-leave/reviews", query: ["limit": "30", "status": status])
    }
    static func createOdLeave(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/attendance/od-leave", body: body) }
    static func reviewOdLeave(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/attendance/od-leave/\(oid(id))/review", body: body) }
    static func cancelOdLeave(id: String) -> JSONEndpoint { sendJSON(.patch, "/attendance/od-leave/\(oid(id))/cancel") }

    // MARK: Holidays (everyone reads the ones that apply to them; only the Principal manages)

    static func holidays() -> JSONEndpoint { getJSON("/holidays") }
    static func holidayOptions() -> JSONEndpoint { getJSON("/holidays/options") }
    static func createHoliday(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/holidays", body: body) }
    static func updateHoliday(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.put, "/holidays/\(oid(id))", body: body) }
    static func deleteHoliday(id: String) -> JSONEndpoint { sendJSON(.delete, "/holidays/\(oid(id))") }

    // MARK: Announcements / events / clubs / discussions

    static func announcements() -> JSONEndpoint { getJSON("/announcements", query: ["limit": "40"]) }
    /// Posting: the Principal (whole campus or any class) and HODs (own scope); the server re-checks every audience.
    static func createAnnouncement(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/announcements", body: body) }
    static func deleteAnnouncement(id: String) -> JSONEndpoint { sendJSON(.delete, "/announcements/\(oid(id))") }
    static func togglePinAnnouncement(id: String) -> JSONEndpoint { sendJSON(.patch, "/announcements/\(oid(id))/pin") }

    static func events(_ query: [String: String?]) -> JSONEndpoint { getJSON("/events", query: query) }
    static func event(id: String) -> JSONEndpoint { getJSON("/events/\(oid(id))") }
    static func registerEvent(id: String) -> JSONEndpoint { sendJSON(.post, "/events/\(oid(id))/register") }
    static func cancelEventRegistration(id: String) -> JSONEndpoint { sendJSON(.delete, "/events/\(oid(id))/register") }
    static func eventParticipants(id: String) -> JSONEndpoint { getJSON("/events/\(oid(id))/participants") }
    static func markEventAttendance(id: String, userId: String, attended: Bool, date: String) -> JSONEndpoint {
        sendJSON(.patch, "/events/\(oid(id))/attendance/\(oid(userId))", body: ["attended": .bool(attended), "date": .string(date)])
    }

    static func clubs(search: String?) -> JSONEndpoint { getJSON("/clubs", query: ["q": search, "limit": "40"]) }
    /// A club by slug (the web and Android open clubs by slug).
    static func club(slug clubSlug: String) -> JSONEndpoint { getJSON("/clubs/\(slug(clubSlug))") }
    static func joinClub(id: String, message: String?) -> JSONEndpoint {
        sendJSON(.post, "/clubs/\(oid(id))/join", body: .obj(["message": message.flatMap { $0.isEmpty ? nil : .string($0) }]))
    }
    static func cancelClubJoin(id: String) -> JSONEndpoint { sendJSON(.delete, "/clubs/\(oid(id))/join") }
    static func leaveClub(id: String) -> JSONEndpoint { sendJSON(.post, "/clubs/\(oid(id))/leave") }

    static func discussions(search: String?) -> JSONEndpoint { getJSON("/discussions", query: ["q": search, "limit": "30"]) }
    static func discussion(id: String) -> JSONEndpoint { getJSON("/discussions/\(oid(id))") }
    static func createDiscussion(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/discussions", body: body) }
    static func addDiscussionReply(id: String, body: String) -> JSONEndpoint {
        sendJSON(.post, "/discussions/\(oid(id))/replies", body: ["body": .string(body)])
    }
    static func upvoteDiscussion(id: String) -> JSONEndpoint { sendJSON(.post, "/discussions/\(oid(id))/upvote") }

    // MARK: Lost & found

    static func lostFound(_ query: [String: String?]) -> JSONEndpoint { getJSON("/lost-found", query: query) }
    static func lostFoundItem(id: String) -> JSONEndpoint { getJSON("/lost-found/\(oid(id))") }
    static func lostFoundMatches(id: String) -> JSONEndpoint { getJSON("/lost-found/\(oid(id))/matches") }
    static func reportLostFound(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/lost-found", body: body) }
    static func closeLostFound(id: String) -> JSONEndpoint { sendJSON(.patch, "/lost-found/\(oid(id))/status", body: ["status": "closed"]) }

    // MARK: Account security

    static func sessions() -> JSONEndpoint { getJSON("/auth/sessions") }
    static func revokeSession(id: String) -> JSONEndpoint { sendJSON(.delete, "/auth/sessions/\(oid(id))") }
    static func revokeOtherSessions() -> JSONEndpoint { sendJSON(.post, "/auth/sessions/revoke-others") }
    static func loginHistory(limit: Int = 15) -> JSONEndpoint { getJSON("/auth/login-history", query: ["limit": String(limit)]) }

    // MARK: Hostel

    static func hostelSummary() -> JSONEndpoint { getJSON("/hostel/summary") }
    static func hostelStudents(_ query: [String: String?]) -> JSONEndpoint { getJSON("/hostel/students", query: query) }

    // MARK: SOS

    static func sosAlerts(_ query: [String: String?] = [:]) -> JSONEndpoint { getJSON("/sos", query: query) }
    static func createSos(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/sos", body: body) }
    static func ackSos(id: String) -> JSONEndpoint { sendJSON(.patch, "/sos/\(oid(id))/ack") }
    static func resolveSos(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.patch, "/sos/\(oid(id))/resolve", body: body) }
}
