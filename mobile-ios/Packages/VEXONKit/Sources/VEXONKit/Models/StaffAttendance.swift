import Foundation

// MARK: - Staff attendance (faculty / HOD / admin marking, Principal flow)
//
// Payload shapes of server/src/controllers/attendanceController.js:
// GET /attendance/my-periods, GET /attendance/roster, POST /attendance/mark,
// GET|PUT /attendance/flow. Every rule (who may mark, when, day-wise windows)
// is enforced by the server; these types only display what it says.

/// The college-wide attendance flow chosen by the Principal.
public enum AttendanceFlow: String, Codable, Sendable, CaseIterable, Identifiable {
    /// Every period is taken by its own faculty while it runs.
    case period
    /// The first held period is copied to every period of the day.
    case day

    public var id: String { rawValue }
    public var label: String { self == .day ? "Day-wise" : "Period-wise" }
}

/// Day-wise details of one period (only present when the day is day-wise).
public struct DayWisePeriodInfo: Decodable, Sendable, Equatable {
    public let isMorning: Bool
    public let canEdit: Bool
    public let note: String?
}

/// One of the caller's periods on a class day.
public struct TeachingPeriod: Decodable, Sendable, Identifiable, Equatable {
    public struct NameRef: Decodable, Sendable, Equatable { public let name: String? }
    public struct Cover: Decodable, Sendable, Equatable { public let kind: String?; public let reason: String? }
    public struct Holiday: Decodable, Sendable, Equatable { public let reason: String? }
    public struct ExamBlock: Decodable, Sendable, Equatable {
        public let subjectCode: String?
        public let startTime: String?
        public let endTime: String?
    }

    public let slotId: String
    public let period: Int
    public let startTime: String
    public let endTime: String
    public let subject: SubjectRef?
    public let department: String?
    public let section: String?
    public let semester: Int?
    public let room: String?
    /// UPCOMING | ACTIVE | COMPLETED (server clock).
    public let status: String
    public let marked: Bool
    public let holiday: Holiday?
    public let examBlocked: ExamBlock?
    public let cover: Cover?
    public let coveredBy: NameRef?
    public let substituteFor: NameRef?
    public let dayWise: DayWisePeriodInfo?

    public var id: String { slotId }

    /// Can the caller open the sheet to take / correct it right now?
    /// Day-wise: the server decides (`dayWise.canEdit`); period-wise: while ACTIVE.
    public var canTake: Bool {
        if holiday != nil || examBlocked != nil || coveredBy != nil || cover?.kind == "not_conducted" { return false }
        if let dayWise { return dayWise.canEdit }
        return status == "ACTIVE"
    }

    /// Short state for the list row.
    public var stateLabel: String {
        if holiday != nil { return "Holiday" }
        if examBlocked != nil { return "Exam" }
        if let by = coveredBy { return "Covered by \(by.name ?? "a substitute")" }
        if cover?.kind == "not_conducted" { return "Not conducted" }
        if let d = dayWise, !d.isMorning {
            if d.canEdit { return "Correct" }
            return marked ? "From morning" : "Waits for morning"
        }
        if marked { return "Marked" }
        switch status {
        case "ACTIVE": return "In progress"
        case "UPCOMING": return "Upcoming"
        default: return "Ended"
        }
    }
}

/// GET /attendance/my-periods.
public struct MyPeriodsResponse: Decodable, Sendable, Equatable {
    public struct PreviousDay: Decodable, Sendable, Equatable {
        public let date: String
        public let editUntil: String?
        public let periods: [TeachingPeriod]
    }

    public let date: String
    public let time: String?
    public let flow: AttendanceFlow?
    public let periods: [TeachingPeriod]
    /// Day-wise: yesterday's periods, correctable until 3:00 PM today.
    public let previousDay: PreviousDay?
}

/// GET /attendance/roster.
public struct AttendanceRoster: Decodable, Sendable, Equatable {
    public struct Slot: Decodable, Sendable, Equatable {
        public let startTime: String?
        public let endTime: String?
    }

    public struct DayWise: Decodable, Sendable, Equatable {
        public let isMorning: Bool
        public let morningPeriod: Int?
        public let copiedCount: Int
        public let editFrom: String?
    }

    public struct Student: Decodable, Sendable, Identifiable, Equatable {
        public let id: String
        public let name: String?
        public let rollNo: String?
        /// present | absent | od | nil (not marked yet)
        public let status: String?
        /// Fixed by the server (approved OD / event): the sheet cannot change it.
        public let lockedStatus: Bool?
        public let badge: String?

        enum CodingKeys: String, CodingKey {
            case id = "_id"
            case name, rollNo, status, lockedStatus, badge
        }
    }

    public let subject: SubjectRef
    public let section: String?
    public let date: String
    public let period: Int
    public let slot: Slot?
    public let alreadyMarked: Bool?
    public let editable: Bool
    public let lockedReason: String?
    public let holiday: TeachingPeriod.Holiday?
    public let flow: AttendanceFlow?
    public let dayWise: DayWise?
    public let students: [Student]

    /// What the day-wise note on the sheet says (nil when the day is period-wise).
    public var dayWiseNote: String? {
        guard let dayWise, holiday == nil else { return nil }
        if dayWise.isMorning {
            return "Day-wise attendance: this is the morning period. Saving it copies each student’s status to every other period of this class today (periods already corrected are kept)."
        }
        let morning = dayWise.morningPeriod.map { "P\($0)" } ?? "P1"
        if dayWise.copiedCount > 0 {
            return "Day-wise attendance: \(dayWise.copiedCount) mark\(dayWise.copiedCount == 1 ? " was" : "s were") copied from the morning period (\(morning)). Saving makes them this period’s own marks."
        }
        return "Day-wise attendance: this period is filled from the morning period (\(morning))."
    }
}

/// POST /attendance/mark body. Nil fields are left out of the JSON.
public struct MarkAttendanceRequest: Encodable, Sendable, Equatable {
    public struct Record: Encodable, Sendable, Equatable {
        public let student: String
        public let status: String
        public init(student: String, status: String) {
            self.student = student
            self.status = status
        }
    }

    public var slotId: String?
    public var subjectId: String?
    public var date: String?
    public var period: Int?
    public var section: String?
    public var records: [Record]

    public init(slotId: String? = nil, subjectId: String? = nil, date: String? = nil, period: Int? = nil, section: String? = nil, records: [Record]) {
        self.slotId = slotId
        self.subjectId = subjectId
        self.date = date
        self.period = period
        self.section = section
        self.records = records
    }
}

/// POST /attendance/mark answer.
public struct MarkAttendanceResponse: Decodable, Sendable, Equatable {
    public struct DayWise: Decodable, Sendable, Equatable {
        public let copiedRecords: Int
        public let periods: Int
    }

    public let message: String?
    public let created: Int?
    public let modified: Int?
    public let flow: AttendanceFlow?
    /// Day-wise morning period: how many other periods it was copied to.
    public let dayWise: DayWise?
}

/// GET / PUT /attendance/flow.
public struct AttendanceFlowState: Decodable, Sendable, Equatable {
    public struct Upcoming: Decodable, Sendable, Equatable {
        public let flow: AttendanceFlow
        public let from: String
    }

    public struct Rules: Decodable, Sendable, Equatable {
        public let editFrom: String
        public let facultyHours: Int
        public let hodHours: Int
    }

    public struct Change: Decodable, Sendable, Equatable, Identifiable {
        public struct By: Decodable, Sendable, Equatable { public let name: String? }
        public let flow: AttendanceFlow
        public let from: String
        public let setAt: Date?
        public let setBy: By?
        public var id: String { "\(flow.rawValue)-\(from)-\(setAt?.timeIntervalSince1970 ?? 0)" }
    }

    public let current: AttendanceFlow
    public let today: String?
    public let upcoming: Upcoming?
    public let rules: Rules
    public let history: [Change]
    /// Only on PUT: whether anything changed.
    public let changed: Bool?

    /// The flow the next class day will use.
    public var next: AttendanceFlow { upcoming?.flow ?? current }
}

/// One subject in GET /subjects (HOD / admin class picker).
public struct SubjectOption: Decodable, Sendable, Identifiable, Equatable, Hashable {
    public let id: String
    public let name: String?
    public let code: String?
    public let semester: Int?
    public let department: String?
    public let sections: [String]?

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case name, code, semester, department, sections
    }

    public var display: String { "\(code ?? "Subject") · Sem \(semester.map(String.init) ?? "–")" }
}

/// "09:50" → "9:50 AM" (campus times from the server).
public func formatClockTime(_ hhmm: String?) -> String {
    guard let hhmm else { return "" }
    let parts = hhmm.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2 else { return hhmm }
    let (h, m) = (parts[0], parts[1])
    return "\((h + 11) % 12 + 1):\(String(format: "%02d", m)) \(h < 12 ? "AM" : "PM")"
}
