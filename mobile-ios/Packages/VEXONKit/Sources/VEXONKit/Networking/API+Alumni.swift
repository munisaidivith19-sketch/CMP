import Foundation

/// Alumni network, People, Complaints handling and Achievements endpoints, copied
/// from mobile-kotlin core/Api.kt (same paths, queries and bodies). The server
/// enforces every role, scope and ownership rule.
public extension API {

    // MARK: People

    static func person(id: String) -> JSONEndpoint { getJSON("/users/\(oid(id))") }

    // MARK: Alumni directory and profiles

    static func alumni(_ query: [String: String?] = [:]) -> JSONEndpoint { getJSON("/alumni", query: query) }
    static func alumniFilters() -> JSONEndpoint { getJSON("/alumni/filters") }
    static func alumniProfile(userId: String) -> JSONEndpoint { getJSON("/alumni/\(oid(userId))") }
    static func myAlumniProfile() -> JSONEndpoint { getJSON("/alumni/me") }
    static func upsertAlumniProfile(_ body: JSONValue) -> JSONEndpoint { sendJSON(.put, "/alumni/me", body: body) }
    static func verifyAlumniProfile(id: String) -> JSONEndpoint { sendJSON(.patch, "/alumni/\(oid(id))/verify") }
    static func rejectAlumniProfile(id: String, reason: String) -> JSONEndpoint {
        sendJSON(.post, "/alumni/\(oid(id))/reject", body: ["reason": .string(reason)])
    }
    static func alumniAnalytics() -> JSONEndpoint { getJSON("/alumni/analytics") }

    // MARK: Mentorship

    static func mentorshipRequests() -> JSONEndpoint { getJSON("/mentorship-requests") }
    static func createMentorshipRequest(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/mentorship-requests", body: body) }
    static func respondMentorshipRequest(id: String, _ body: JSONValue) -> JSONEndpoint {
        sendJSON(.patch, "/mentorship-requests/\(oid(id))", body: body)
    }
    static func mentorshipSlots(_ query: [String: String?]) -> JSONEndpoint { getJSON("/mentorship/slots", query: query) }
    static func bookMentorshipSession(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/mentorship/sessions", body: body) }
    static func mentorshipSessions(_ query: [String: String?]) -> JSONEndpoint { getJSON("/mentorship/sessions", query: query) }
    static func cancelMentorshipSession(id: String, reason: String?) -> JSONEndpoint {
        sendJSON(.patch, "/mentorship/sessions/\(oid(id))/cancel", body: .obj(["reason": reason.map { .string($0) }]))
    }
    static func completeMentorshipSession(id: String, outcome: String?) -> JSONEndpoint {
        sendJSON(.patch, "/mentorship/sessions/\(oid(id))/complete", body: .obj(["outcome": outcome.map { .string($0) }]))
    }
    static func updateMentorshipSessionNotes(id: String, _ body: JSONValue) -> JSONEndpoint {
        sendJSON(.patch, "/mentorship/sessions/\(oid(id))/notes", body: body)
    }

    // MARK: Alumni jobs

    static func alumniJobs(_ query: [String: String?] = [:]) -> JSONEndpoint { getJSON("/alumni/jobs", query: query) }
    static func alumniJob(id: String) -> JSONEndpoint { getJSON("/alumni/jobs/\(oid(id))") }
    static func createAlumniJob(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/alumni/jobs", body: body) }
    static func closeAlumniJob(id: String) -> JSONEndpoint { sendJSON(.patch, "/alumni/jobs/\(oid(id))/close") }
    static func reopenAlumniJob(id: String) -> JSONEndpoint { sendJSON(.patch, "/alumni/jobs/\(oid(id))/reopen") }
    static func applyToAlumniJob(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/alumni/jobs/\(oid(id))/apply", body: body) }
    static func alumniJobApplications(id: String) -> JSONEndpoint { getJSON("/alumni/jobs/\(oid(id))/applications") }
    static func myJobApplications() -> JSONEndpoint { getJSON("/alumni/job-applications/mine") }
    static func updateJobApplication(id: String, _ body: JSONValue) -> JSONEndpoint {
        sendJSON(.patch, "/alumni/job-applications/\(oid(id))", body: body)
    }
    static func withdrawJobApplication(id: String) -> JSONEndpoint { sendJSON(.patch, "/alumni/job-applications/\(oid(id))/withdraw") }

    // MARK: Alumni events

    static func alumniEvents(_ query: [String: String?]) -> JSONEndpoint { getJSON("/alumni/events", query: query) }
    static func alumniEvent(id: String) -> JSONEndpoint { getJSON("/alumni/events/\(oid(id))") }
    static func createAlumniEvent(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/alumni/events", body: body) }
    static func rsvpAlumniEvent(id: String) -> JSONEndpoint { sendJSON(.post, "/alumni/events/\(oid(id))/rsvp") }
    static func cancelAlumniRsvp(id: String) -> JSONEndpoint { sendJSON(.delete, "/alumni/events/\(oid(id))/rsvp") }
    static func alumniEventAttendees(id: String) -> JSONEndpoint { getJSON("/alumni/events/\(oid(id))/attendees") }
    static func checkInAlumniAttendee(id: String, userId: String) -> JSONEndpoint {
        sendJSON(.post, "/alumni/events/\(oid(id))/checkin", body: ["userId": .string(userId)])
    }

    // MARK: Chapters

    static func chapters() -> JSONEndpoint { getJSON("/alumni/chapters") }
    static func chapter(slug value: String) -> JSONEndpoint { getJSON("/alumni/chapters/\(slug(value))") }
    static func joinChapter(slug value: String) -> JSONEndpoint { sendJSON(.post, "/alumni/chapters/\(slug(value))/join") }
    static func leaveChapter(slug value: String) -> JSONEndpoint { sendJSON(.delete, "/alumni/chapters/\(slug(value))/join") }
    static func chapterPosts(slug value: String) -> JSONEndpoint { getJSON("/alumni/chapters/\(slug(value))/posts") }
    static func createChapterPost(slug value: String, _ body: JSONValue) -> JSONEndpoint {
        sendJSON(.post, "/alumni/chapters/\(slug(value))/posts", body: body)
    }
    static func likeChapterPost(id: String) -> JSONEndpoint { sendJSON(.post, "/alumni/chapters/posts/\(oid(id))/like") }
    static func chapterPostComments(postId: String) -> JSONEndpoint { getJSON("/alumni/chapters/posts/\(oid(postId))/comments") }
    static func addChapterPostComment(postId: String, body: String) -> JSONEndpoint {
        sendJSON(.post, "/alumni/chapters/posts/\(oid(postId))/comments", body: ["body": .string(body)])
    }

    // MARK: Complaints handling

    static func complaintsJSON(_ query: [String: String?]) -> JSONEndpoint { getJSON("/complaints", query: query) }
    static func complaint(id: String) -> JSONEndpoint { getJSON("/complaints/\(oid(id))") }
    static func complaintDashboard(_ query: [String: String?]) -> JSONEndpoint { getJSON("/complaints/dashboard", query: query) }
    static func createComplaintJSON(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/complaints", body: body) }
    static func authorityUpdateComplaint(id: String, _ body: JSONValue) -> JSONEndpoint {
        sendJSON(.patch, "/complaints/\(oid(id))/authority-update", body: body)
    }
    static func markComplaintNotResolved(id: String) -> JSONEndpoint { sendJSON(.patch, "/complaints/\(oid(id))/not-resolved") }
    static func markComplaintResolved(id: String) -> JSONEndpoint { sendJSON(.patch, "/complaints/\(oid(id))/resolved") }
    static func cancelComplaintJSON(id: String) -> JSONEndpoint { sendJSON(.patch, "/complaints/\(oid(id))/cancel") }

    // MARK: College attendance dashboard (web pages/attendance/HodDepartmentCards.jsx)

    /// Day headcount by department (college roles, no department) or by year (one department).
    static func attendanceBreakdown(_ query: [String: String?]) -> JSONEndpoint { getJSON("/attendance/summary/breakdown", query: query) }
    /// The day's students with their status, narrowed by department / year / section.
    static func attendanceSummaryStudents(_ query: [String: String?]) -> JSONEndpoint { getJSON("/attendance/summary/students", query: query) }

    // MARK: Achievements

    static func achievements(_ query: [String: String?]) -> JSONEndpoint { getJSON("/achievements", query: query) }
    static func achievement(id: String) -> JSONEndpoint { getJSON("/achievements/\(oid(id))") }
    static func studentAchievements(id: String) -> JSONEndpoint { getJSON("/achievements/student/\(oid(id))") }
    static func achievementStats() -> JSONEndpoint { getJSON("/achievements/stats") }
    static func achievementStudents(q: String) -> JSONEndpoint { getJSON("/achievements/students", query: ["q": q.isEmpty ? nil : q]) }
    static func createAchievement(_ body: JSONValue) -> JSONEndpoint { sendJSON(.post, "/achievements", body: body) }
    static func updateAchievement(id: String, _ body: JSONValue) -> JSONEndpoint { sendJSON(.put, "/achievements/\(oid(id))", body: body) }
    static func deleteAchievement(id: String) -> JSONEndpoint { sendJSON(.delete, "/achievements/\(oid(id))") }
    static func restoreAchievement(id: String) -> JSONEndpoint { sendJSON(.post, "/achievements/\(oid(id))/restore") }
    static func toggleFeaturedAchievement(id: String) -> JSONEndpoint { sendJSON(.patch, "/achievements/\(oid(id))/feature") }
    static func congratulateAchievement(id: String) -> JSONEndpoint { sendJSON(.post, "/achievements/\(oid(id))/congratulate") }
    static func requestAchievementHide(id: String, reason: String?) -> JSONEndpoint {
        sendJSON(.post, "/achievements/\(oid(id))/hide-request", body: .obj(["reason": reason.flatMap { $0.isEmpty ? nil : .string($0) }]))
    }
    static func resolveAchievementHide(id: String, requestId: String, action: String) -> JSONEndpoint {
        sendJSON(.patch, "/achievements/\(oid(id))/hide-request/\(oid(requestId))", body: ["action": .string(action)])
    }
}
