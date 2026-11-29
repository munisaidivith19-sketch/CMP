import Foundation

/// App modules the iOS client presents.
public enum Feature: String, Sendable, CaseIterable, Identifiable {
    case attendance, timetable, exams, studyMaterials, complaints, chat, busTracking, notifications, profile
    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .attendance: return "Attendance"
        case .timetable: return "Timetable"
        case .exams: return "Exams"
        case .studyMaterials: return "Study Materials"
        case .complaints: return "Grievances"
        case .chat: return "Chat"
        case .busTracking: return "Bus Tracking"
        case .notifications: return "Notifications"
        case .profile: return "Profile"
        }
    }
}

/// Which modules to SHOW for a role. This is presentation only — hiding a
/// button is not authorization. The server enforces the same rules
/// (server/src/constants.js, middleware/coeGuard.js) and answers 403 otherwise;
/// the app shows that message instead of failing.
public enum FeatureAccess {
    static let studentRoles: Set<Role> = [.student, .clubAdmin]
    /// TIMETABLE_BLOCKED_ROLES.
    static let timetableBlocked: Set<Role> = [.warden, .security, .alumni, .office, .transport]
    /// TRANSPORT_VIEW_ROLES.
    static let transportView: Set<Role> = [.student, .clubAdmin, .faculty, .hod, .principal, .admin, .security, .dean, .ao, .chairman, .warden, .transport]
    /// STUDY_MATERIAL_BLOCKED_ROLES.
    static let studyMaterialsBlocked: Set<Role> = [.warden, .security, .alumni, .ao, .coe, .office, .transport]
    /// Staff with an iOS attendance module: markers plus the Principal (Attendance Flow).
    public static let attendanceStaff: Set<Role> = [.faculty, .hod, .admin, .principal]
    /// Roles that mark classes (`STAFF` in routes/index.js).
    public static let attendanceMarkers: Set<Role> = [.faculty, .hod, .admin]
    /// Confined roles (coeGuard.js): only their own module plus account / notifications.
    static let confined: Set<Role> = [.coe, .office, .transport]

    public static func isStudent(_ role: Role) -> Bool { studentRoles.contains(role) }

    public static func allows(_ feature: Feature, for role: Role) -> Bool {
        switch feature {
        case .notifications, .profile:
            return true
        case .busTracking:
            return transportView.contains(role)
        case .timetable, .exams:
            if case .other = role { return false }
            return !timetableBlocked.contains(role)
        case .studyMaterials:
            if case .other = role { return false }
            return !studyMaterialsBlocked.contains(role)
        case .attendance:
            // Students: their own record (GET /attendance/my). Faculty / HOD /
            // admin: mark classes. Principal: the college-wide Attendance Flow.
            // Other staff reports remain on the web and Android apps.
            return isStudent(role) || attendanceStaff.contains(role)
        case .complaints:
            // Students file and track grievances; authority review is not in this phase.
            return isStudent(role)
        case .chat:
            if case .other = role { return false }
            return !confined.contains(role)
        }
    }

    public static func features(for role: Role) -> [Feature] {
        Feature.allCases.filter { allows($0, for: role) }
    }
}
