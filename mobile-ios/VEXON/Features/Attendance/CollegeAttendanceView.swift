import SwiftUI
import VEXONKit

// College attendance dashboard for the Principal, Chairman, AO and Dean (web
// pages/attendance/HodDepartmentCards.jsx + DailySummary.jsx): the day's college
// headcount in small cards, then department → year → section → students. Every
// count comes from the server's scoped summary endpoints; nothing here widens scope.

enum CollegeAttendance {
    /// Who sees the college-wide overview (the server allows these and more).
    static let roles: Set<Role> = [.principal, .chairman, .ao, .dean]

    static func yearLabel(_ y: Int?) -> String {
        switch y {
        case 1: return "1st Year"
        case 2: return "2nd Year"
        case 3: return "3rd Year"
        case 4: return "4th Year"
        default: return y.map { "Year \($0)" } ?? "—"
        }
    }

    /// `/attendance/college?department=…&year=…&date=…`, with every value percent-encoded.
    static func link(department: String, year: Int? = nil, date: String) -> AppRoute {
        var c = URLComponents()
        c.path = "/attendance/college"
        c.queryItems = [URLQueryItem(name: "department", value: department), URLQueryItem(name: "date", value: date)]
            + (year.map { [URLQueryItem(name: "year", value: String($0))] } ?? [])
        return AppRoute(c.string ?? "/attendance/college")
    }
}

/// Total / present / absent / not marked for one group.
struct AttendanceTally {
    var total = 0, present = 0, absent = 0, unmarked = 0

    init() {}
    init(_ v: JSONValue) {
        total = v["total"].int ?? 0
        present = v["present"].int ?? 0
        absent = v["absent"].int ?? 0
        unmarked = v["unmarked"].int ?? 0
    }

    /// Present out of everyone in the group (not just those marked), like the web card.
    var percent: Double { total > 0 ? Double(present) / Double(total) * 100 : 0 }
}

/// Today / Yesterday / any past day (the server refuses future days).
private struct AttendanceDateBar: View {
    @Binding var date: Date

    var body: some View {
        let cal = Calendar.current
        HStack(spacing: 8) {
            DatePicker("Date", selection: $date, in: ...Date(), displayedComponents: .date)
                .labelsHidden()
            ChoiceChip(title: "Today", selected: cal.isDateInToday(date)) { date = Date() }
            ChoiceChip(title: "Yesterday", selected: cal.isDateInYesterday(date)) {
                date = cal.date(byAdding: .day, value: -1, to: Date()) ?? Date()
            }
            Spacer(minLength: 0)
        }
    }
}

/// One department / year / section row: name, the four counts and a present bar.
private struct TallyRow: View {
    let title: String
    let tally: AttendanceTally
    var tappable = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title).font(.subheadline.weight(.bold)).foregroundStyle(Theme.textPrimary)
                Spacer()
                Text("\(Int(tally.percent.rounded()))% present").font(.caption.weight(.semibold)).foregroundStyle(Theme.success)
                if tappable { Image(systemName: "chevron.right").font(.caption).foregroundStyle(Theme.textSecondary).accessibilityHidden(true) }
            }
            HStack(spacing: 6) {
                count("Total", tally.total, Theme.primary)
                count("Present", tally.present, Theme.success)
                count("Absent", tally.absent, Theme.danger)
                count("Not marked", tally.unmarked, Theme.textSecondary)
            }
            PercentBar(percent: tally.percent, color: Theme.success)
        }
        .glassCard()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title): \(tally.present) of \(tally.total) present, \(tally.absent) absent, \(tally.unmarked) not marked")
    }

    private func count(_ label: String, _ value: Int, _ color: Color) -> some View {
        VStack(spacing: 1) {
            Text("\(value)").font(.subheadline.weight(.heavy)).monospacedDigit()
            Text(label).font(.caption2.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
        }
        .foregroundStyle(color)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 6)
        .background(color.opacity(0.1), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

// MARK: - College overview

struct CollegeAttendanceView: View {
    @Environment(AppModel.self) private var app
    @State private var date = Date()
    @State private var state: LoadState<JSONValue> = .idle

    private var dayKey: String { Fmt.todayKey(date) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                AttendanceDateBar(date: $date)
                JSONStateView(state: state, retry: load) { d in content(d) }
            }
            .padding()
        }
        .screenBackground()
        .refreshable { await load() }
        .task(id: dayKey) {
            // Today refreshes every minute, like the web dashboard.
            while !Task.isCancelled {
                await load()
                guard Calendar.current.isDateInToday(date) else { break }
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }

    @ViewBuilder private func content(_ d: JSONValue) -> some View {
        let total = AttendanceTally(d["totals"]["students"])
        let hostel = AttendanceTally(d["totals"]["hostellers"])
        TileGrid {
            StatTile(systemImage: "person.3.fill", label: "College Present", value: "\(total.present) / \(total.total)",
                     hint: "\(Int(total.percent.rounded()))% of all students", color: Theme.primary)
            StatTile(systemImage: "xmark.circle.fill", label: "Absent", value: "\(total.absent)", hint: "Marked absent", color: Theme.danger)
            StatTile(systemImage: "clock.fill", label: "Not marked", value: "\(total.unmarked)", hint: "No attendance yet", color: Theme.warning)
            StatTile(systemImage: "bed.double.fill", label: "Hostellers", value: "\(hostel.present) / \(hostel.total)", hint: "Present today", color: Theme.info)
        }
        SectionHeader(title: "Department-wise")
        Text("\(Fmt.date(date, "EEEE, dd MMM yyyy")) · tap a department for year and section counts")
            .font(.caption).foregroundStyle(Theme.textSecondary)
        let groups = d["groups"].list
        if groups.isEmpty { EmptyCard(systemImage: "graduationcap", title: "No departments", message: "No students are in scope yet.") }
        ForEach(Array(groups.enumerated()), id: \.offset) { _, g in
            let dept = g["department"].str ?? "—"
            NavigationLink(value: CollegeAttendance.link(department: dept, date: dayKey)) {
                TallyRow(title: dept, tally: AttendanceTally(g["students"]), tappable: true)
            }
            .buttonStyle(.pressable)
        }
        if groups.count > 1 { TallyRow(title: "College total", tally: total) }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.attendanceBreakdown(["date": dayKey]), keeping: state)
    }
}

// MARK: - Department → years, year → sections → students

/// `/attendance/college?department=…[&year=…]&date=…`
struct CollegeAttendanceDrillView: View {
    let department: String
    let year: Int?
    let date: String
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var openSection: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("\(department) · \(Fmt.classDay(.string(date), "EEEE, dd MMM yyyy"))")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                JSONStateView(state: state, retry: load) { d in
                    if let year { sections(d, year: year) } else { years(d) }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(year.map { "\(department) · \(CollegeAttendance.yearLabel($0))" } ?? department)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    /// One department: the server groups it by year.
    @ViewBuilder private func years(_ d: JSONValue) -> some View {
        let groups = d["groups"].list
        TallyRow(title: "\(department) total", tally: AttendanceTally(d["totals"]["students"]))
        SectionHeader(title: "Year-wise")
        if groups.isEmpty { EmptyCard(systemImage: "graduationcap", title: "No students", message: "No students in this department yet.") }
        ForEach(Array(groups.enumerated()), id: \.offset) { _, g in
            let y = g["year"].int
            if let y {
                NavigationLink(value: CollegeAttendance.link(department: department, year: y, date: date)) {
                    TallyRow(title: CollegeAttendance.yearLabel(y), tally: AttendanceTally(g["students"]), tappable: true)
                }
                .buttonStyle(.pressable)
            } else {
                TallyRow(title: CollegeAttendance.yearLabel(nil), tally: AttendanceTally(g["students"]))
            }
        }
    }

    /// One year: the day's students, counted per section here.
    @ViewBuilder private func sections(_ d: JSONValue, year: Int) -> some View {
        let students = d["students"].list
        let bySection = Dictionary(grouping: students) { $0["section"].text ?? "—" }
        let names = bySection.keys.sorted()
        TallyRow(title: "\(CollegeAttendance.yearLabel(year)) total", tally: Self.tally(students))
        SectionHeader(title: "Section-wise")
        if names.isEmpty { EmptyCard(systemImage: "person.3", title: "No students", message: "No students in this year yet.") }
        ForEach(names, id: \.self) { name in
            let list = bySection[name] ?? []
            VStack(alignment: .leading, spacing: 8) {
                Button {
                    withAnimation(Motion.smooth) { openSection = openSection == name ? nil : name }
                } label: {
                    TallyRow(title: name == "—" ? "No section" : "Section \(name)", tally: Self.tally(list), tappable: true)
                }
                .buttonStyle(.pressable)
                .accessibilityHint(openSection == name ? "Hides the students" : "Shows the students")
                if openSection == name { studentList(list) }
            }
        }
    }

    private func studentList(_ list: [JSONValue]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(list.enumerated()), id: \.offset) { i, s in
                HStack(spacing: 10) {
                    AvatarView(name: s["name"].str, url: app.assetURL(s["avatar"].str), size: 32)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s["name"].str ?? "").font(.subheadline.weight(.semibold)).lineLimit(1)
                        Text([s["rollNo"].text, (s["totalPeriods"].int ?? 0) > 0 ? "\(s["presentPeriods"].int ?? 0)/\(s["totalPeriods"].int ?? 0) periods" : nil]
                            .compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    let st = s["status"].str
                    StatusBadge(status: st, label: st == "unmarked" ? "Not marked" : nil)
                }
                .padding(.vertical, 8)
                .accessibilityElement(children: .combine)
                if i < list.count - 1 { Divider() }
            }
        }
        .padding(.horizontal, 12)
        .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
    }

    static func tally(_ students: [JSONValue]) -> AttendanceTally {
        var t = AttendanceTally()
        for s in students {
            t.total += 1
            switch s["status"].str {
            case "present": t.present += 1
            case "absent": t.absent += 1
            default: t.unmarked += 1
            }
        }
        return t
    }

    private func load() async {
        if state.value == nil { state = .loading }
        if let year {
            state = await app.fetch(API.attendanceSummaryStudents(["date": date, "department": department, "year": String(year)]), keeping: state)
        } else {
            state = await app.fetch(API.attendanceBreakdown(["date": date, "department": department]), keeping: state)
        }
    }
}
