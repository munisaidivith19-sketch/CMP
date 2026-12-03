import SwiftUI
import VEXONKit

/// Staff attendance: faculty mark their own periods (with day-wise corrections),
/// HOD / admin mark any class of their scope, and the Principal chooses the
/// college-wide Attendance Flow. Every rule is enforced by the server; this
/// screen only shows what it allows and reports what it refuses.
struct StaffAttendanceView: View {
    enum Tab: String, Hashable { case mark, flow, overview }

    let user: User
    @State private var tab: Tab

    init(user: User) {
        self.user = user
        let first: Tab = CollegeAttendance.roles.contains(user.role) ? .overview : FeatureAccess.attendanceMarkers.contains(user.role) ? .mark : .flow
        _tab = State(initialValue: first)
    }

    private var canMark: Bool { FeatureAccess.attendanceMarkers.contains(user.role) }
    private var canSetFlow: Bool { user.role == .principal }
    private var collegeView: Bool { CollegeAttendance.roles.contains(user.role) }

    var body: some View {
        Group {
            if collegeView {
                // Principal, Chairman, AO, Dean: the college overview first, their earlier screen second.
                VStack(spacing: 0) {
                    Picker("View", selection: $tab) {
                        Text("College overview").tag(Tab.overview)
                        if canSetFlow { Text("Attendance Flow").tag(Tab.flow) } else { Text("Classes").tag(Tab.mark) }
                    }
                    .pickerStyle(.segmented)
                    .padding([.horizontal, .top])
                    if tab == .overview { CollegeAttendanceView() } else { content }
                }
            } else if canMark && canSetFlow {
                // Not reachable today (the Principal never marks) but keeps both if roles change.
                VStack(spacing: 0) {
                    Picker("View", selection: $tab) {
                        Text("Mark").tag(Tab.mark)
                        Text("Attendance Flow").tag(Tab.flow)
                    }
                    .pickerStyle(.segmented)
                    .padding()
                    content
                }
            } else {
                content
            }
        }
        .navigationTitle(canMark || collegeView ? "Attendance" : "Attendance Flow")
    }

    @ViewBuilder private var content: some View {
        if tab == .flow && canSetFlow {
            AttendanceFlowScreen()
        } else if user.role == .faculty {
            FacultyPeriodsScreen()
        } else {
            ClassPickerScreen(user: user)
        }
    }
}

// MARK: - Faculty: my periods

private struct FacultyPeriodsScreen: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<MyPeriodsResponse> = .idle

    var body: some View {
        List {
            Group {
                switch state {
                case .idle, .loading:
                    Section { ProgressView().frame(maxWidth: .infinity) }
                case .failed(let error):
                    Section { ErrorStateView(error: error) { await load() } }
                case .loaded(let r):
                    if r.flow == .day {
                        Section {
                            Label("Day-wise attendance: take the morning period; the other periods are filled from it. Corrections open at 3:00 PM.", systemImage: "calendar.badge.checkmark")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                    Section("Today · \(r.date)") {
                        if r.periods.isEmpty {
                            Text("No periods today.").foregroundStyle(.secondary)
                        }
                        ForEach(r.periods) { p in periodRow(p, date: nil) }
                    }
                    if let prev = r.previousDay, !prev.periods.isEmpty {
                        Section("Correct yesterday · until \(formatClockTime(prev.editUntil ?? "15:00"))") {
                            ForEach(prev.periods) { p in periodRow(p, date: prev.date) }
                        }
                    }
                }
            }
            .glassRow()
        }
        .glassList()
        .refreshable { await load() }
        .task { await load() }
        .task {
            for await event in app.realtime.events() where event.name == "attendance:updated" || event.name == "timetable:updated" {
                await load()
            }
        }
    }

    @ViewBuilder private func periodRow(_ p: TeachingPeriod, date: String?) -> some View {
        let row = VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("P\(p.period) · \(p.subject?.code ?? "Class")").font(.headline)
                Spacer()
                StatusPill(text: p.stateLabel, color: p.canTake ? Theme.primary : (p.marked ? Theme.success : .secondary))
            }
            Text("\(formatClockTime(p.startTime)) – \(formatClockTime(p.endTime)) · \(p.department ?? "") \(p.section.map { "Sec \($0)" } ?? "")\(p.room.map { " · \($0)" } ?? "")")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            if let note = p.dayWise?.note {
                Text(note).font(.caption).foregroundStyle(.secondary)
            }
        }
        if p.canTake {
            NavigationLink {
                RosterScreen(query: .slot(id: p.slotId, date: date))
            } label: { row }
        } else {
            row
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        do { state = .loaded(try await app.client.send(API.myPeriods())) } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }
}

// MARK: - HOD / admin: choose a class

private struct ClassPickerScreen: View {
    @Environment(AppModel.self) private var app
    let user: User

    @State private var subjects: LoadState<[SubjectOption]> = .idle
    @State private var flow: AttendanceFlowState?
    @State private var subject: SubjectOption?
    @State private var section = ""
    @State private var period = 1
    @State private var daysBack = 0

    var body: some View {
        Form {
            switch subjects {
            case .idle, .loading:
                Section { ProgressView().frame(maxWidth: .infinity) }
            case .failed(let error):
                Section { ErrorStateView(error: error) { await load() } }
            case .loaded(let list):
                Section("Class") {
                    Picker("Subject", selection: $subject) {
                        Text("Choose subject").tag(SubjectOption?.none)
                        ForEach(list) { s in Text("\(s.display) · \(s.name ?? "")").tag(SubjectOption?.some(s)) }
                    }
                    if let sections = subject?.sections, !sections.isEmpty {
                        Picker("Section", selection: $section) {
                            Text("Choose section").tag("")
                            ForEach(sections, id: \.self) { Text("Section \($0)").tag($0) }
                        }
                    } else {
                        TextField("Section", text: $section).textInputAutocapitalization(.characters)
                    }
                    Stepper("Period \(period)", value: $period, in: 1...10)
                }
                Section {
                    Picker("Date", selection: $daysBack) {
                        Text("Today").tag(0)
                        Text("Yesterday").tag(1)
                        if flow?.current == .day { Text("2 days ago").tag(2) }
                    }
                    .pickerStyle(.segmented)
                } header: {
                    Text("Date")
                } footer: {
                    Text(flow?.current == .day
                         ? "Day-wise attendance: the HOD can edit on the day and for 48 hours from 3:00 PM."
                         : "Period-wise attendance: the server decides which days are still open.")
                }
                Section {
                    NavigationLink {
                        if let subject {
                            RosterScreen(query: .subject(id: subject.id, date: dateKey(daysBack), period: period, section: section))
                        }
                    } label: {
                        Label("Open class sheet", systemImage: "list.bullet.clipboard")
                    }
                    .disabled(subject == nil || section.isEmpty)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .task { await load() }
        .onChange(of: subject) { _, s in section = s?.sections?.count == 1 ? (s?.sections?.first ?? "") : "" }
    }

    private func load() async {
        if subjects.value == nil { subjects = .loading }
        do {
            let dept = user.role == .hod ? user.department : nil
            subjects = .loaded(try await app.client.send(API.subjects(department: dept)))
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { subjects = .failed(e) }
        }
        flow = try? await app.client.send(API.attendanceFlow())
    }

    /// Campus date (Asia/Kolkata) `days` ago, as yyyy-MM-dd.
    private func dateKey(_ days: Int) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Kolkata") ?? .current
        let day = cal.date(byAdding: .day, value: -days, to: Date()) ?? Date()
        let f = DateFormatter()
        f.calendar = cal
        f.timeZone = cal.timeZone
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: day)
    }
}

// MARK: - Roster: mark Present / Absent and save

private struct RosterScreen: View {
    enum Query: Hashable {
        case slot(id: String, date: String?)
        case subject(id: String, date: String, period: Int, section: String)
    }

    @Environment(AppModel.self) private var app
    let query: Query

    @State private var state: LoadState<AttendanceRoster> = .idle
    @State private var marks: [String: String] = [:]
    @State private var saving = false
    @State private var alert: (title: String, message: String)?

    var body: some View {
        List {
            Group {
                switch state {
                case .idle, .loading:
                    Section { ProgressView().frame(maxWidth: .infinity) }
                case .failed(let error):
                    Section { ErrorStateView(error: error) { await load() } }
                case .loaded(let r):
                    header(r)
                    students(r)
                }
            }
            .glassRow()
        }
        .glassList()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if case .loaded(let r) = state, r.editable {
                    Button { Task { await save(r) } } label: {
                        if saving { ProgressView() } else { Text("Save") }
                    }
                    .disabled(saving || r.students.isEmpty)
                }
            }
        }
        .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil } })) {
            Button("OK") { alert = nil }
        } message: {
            Text(alert?.message ?? "")
        }
        .task { await load() }
    }

    private var title: String {
        if case .loaded(let r) = state { return "\(r.subject.code ?? "Class") · P\(r.period)" }
        return "Class sheet"
    }

    @ViewBuilder private func header(_ r: AttendanceRoster) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Text(r.subject.name ?? r.subject.code ?? "Class").font(.headline)
                Text("\(r.date) · Section \(r.section ?? "–") · \(formatClockTime(r.slot?.startTime)) – \(formatClockTime(r.slot?.endTime))")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                if let reason = r.lockedReason, !r.editable {
                    Label(reason, systemImage: "lock").font(.footnote).foregroundStyle(Theme.warning)
                }
                if let note = r.dayWiseNote {
                    Label(note, systemImage: "calendar.badge.checkmark").font(.footnote).foregroundStyle(.secondary)
                }
            }
            if r.editable && !r.students.isEmpty {
                HStack {
                    Button("All present") { setAll(r, "present") }
                    Spacer()
                    Button("All absent") { setAll(r, "absent") }
                }
                .buttonStyle(.bordered)
            }
        }
    }

    @ViewBuilder private func students(_ r: AttendanceRoster) -> some View {
        Section("Students · \(presentCount(r)) / \(r.students.count) present") {
            if r.students.isEmpty { Text("No students in this class.").foregroundStyle(.secondary) }
            ForEach(r.students) { s in
                HStack {
                    VStack(alignment: .leading) {
                        Text(s.name ?? "Student")
                        Text(s.rollNo ?? "").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if s.lockedStatus == true {
                        StatusPill(text: s.badge ?? (s.status ?? "").uppercased(), color: Theme.info)
                    } else {
                        Picker("Status", selection: binding(for: s)) {
                            Text("P").tag("present")
                            Text("A").tag("absent")
                        }
                        .pickerStyle(.segmented)
                        .frame(width: 96)
                        .disabled(!r.editable)
                        .accessibilityLabel("\(s.name ?? "Student") status")
                    }
                }
            }
        }
    }

    private func binding(for s: AttendanceRoster.Student) -> Binding<String> {
        Binding(get: { marks[s.id] ?? s.status ?? "present" }, set: { marks[s.id] = $0 })
    }

    private func status(of s: AttendanceRoster.Student) -> String { marks[s.id] ?? s.status ?? "present" }

    private func presentCount(_ r: AttendanceRoster) -> Int {
        r.students.filter { ["present", "od"].contains(status(of: $0)) }.count
    }

    private func setAll(_ r: AttendanceRoster, _ value: String) {
        for s in r.students where s.lockedStatus != true { marks[s.id] = value }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        do {
            let r: AttendanceRoster
            switch query {
            case .slot(let id, let date):
                r = try await app.client.send(API.attendanceRoster(slotId: id, date: date))
            case .subject(let id, let date, let period, let section):
                r = try await app.client.send(API.attendanceRoster(subjectId: id, date: date, period: period, section: section))
            }
            state = .loaded(r)
            // Same as the web sheet: every student starts at their saved status (unmarked = present).
            marks = Dictionary(uniqueKeysWithValues: r.students.map { ($0.id, $0.status ?? "present") })
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }

    private func save(_ r: AttendanceRoster) async {
        saving = true
        defer { saving = false }
        // Every student is sent, as the web does; the server keeps OD / event locks.
        let records = r.students.map {
            MarkAttendanceRequest.Record(student: $0.id, status: status(of: $0))
        }
        var request = MarkAttendanceRequest(records: records)
        switch query {
        case .slot(let id, let date):
            request.slotId = id
            request.date = date
        case .subject(let id, let date, let period, let section):
            request.subjectId = id
            request.date = date
            request.period = period
            request.section = section
        }
        do {
            let res = try await app.client.send(API.markAttendance(request))
            var message = res.message ?? "Attendance saved."
            if let d = res.dayWise, d.periods > 0 {
                message += "\nCopied to \(d.periods) more period\(d.periods == 1 ? "" : "s") of this class today."
            }
            alert = ("Saved", message)
            await load()
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { alert = ("Could not save", e.userMessage) }
        }
    }
}

// MARK: - Principal: Attendance Flow

private struct AttendanceFlowScreen: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<AttendanceFlowState> = .idle
    @State private var confirm: AttendanceFlow?
    @State private var saving = false
    @State private var message: String?

    var body: some View {
        List {
            Group {
                switch state {
                case .idle, .loading:
                    Section { ProgressView().frame(maxWidth: .infinity) }
                case .failed(let error):
                    Section { ErrorStateView(error: error) { await load() } }
                case .loaded(let s):
                    Section {
                        LabeledContent("Today", value: s.current.label)
                        if let up = s.upcoming {
                            LabeledContent("From \(up.from)", value: up.flow.label)
                        }
                    } footer: {
                        Text("How attendance is taken across the whole college. A change starts on the next class day.")
                    }
                    ForEach(AttendanceFlow.allCases) { f in option(f, state: s) }
                    if !s.history.isEmpty {
                        Section("Change history") {
                            ForEach(s.history) { h in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(h.flow.label) from \(h.from)").font(.subheadline.weight(.semibold))
                                    Text("\(h.setBy?.name ?? "Principal")\(h.setAt.map { " · \($0.formatted(date: .abbreviated, time: .shortened))" } ?? "")")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .glassRow()
        }
        .glassList()
        .refreshable { await load() }
        .task { await load() }
        .confirmationDialog(confirm == .day ? "Switch to day-wise attendance?" : "Switch to period-wise attendance?",
                            isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } }),
                            titleVisibility: .visible) {
            Button("Confirm") { if let f = confirm { Task { await apply(f) } } }
            Button("Cancel", role: .cancel) { confirm = nil }
        } message: {
            Text("Starts on the next class day. Today’s attendance is not affected. Faculty, HODs and admins are notified.")
        }
        .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button("OK") { message = nil }
        }
    }

    @ViewBuilder private func option(_ f: AttendanceFlow, state s: AttendanceFlowState) -> some View {
        let selected = s.next == f
        Section {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(f.label).font(.headline)
                    if s.current == f { StatusPill(text: "In use today", color: Theme.success) }
                    Spacer()
                    if selected { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.primary) }
                }
                ForEach(points(f, s.rules), id: \.self) { p in
                    Label(p, systemImage: "checkmark.shield").font(.footnote).foregroundStyle(.secondary)
                }
            }
            Button(selected ? (s.upcoming?.flow == f ? "Starts next class day" : "Selected") : "Use \(f.label.lowercased())") {
                confirm = f
            }
            .disabled(selected || saving)
        }
    }

    private func points(_ f: AttendanceFlow, _ r: AttendanceFlowState.Rules) -> [String] {
        let at = formatClockTime(r.editFrom)
        switch f {
        case .period:
            return ["Every period is taken by its own faculty while it runs", "HOD edits today only", "No copying between periods"]
        case .day:
            return ["The first period held that day is the morning attendance and is copied to every period",
                    "Faculty correct their own period from \(at) until \(at) the next day (\(r.facultyHours) h)",
                    "HOD edits on the day and for \(r.hodHours) h from \(at)",
                    "A corrected period is never overwritten by the copy"]
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        do { state = .loaded(try await app.client.send(API.attendanceFlow())) } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }

    private func apply(_ f: AttendanceFlow) async {
        confirm = nil
        saving = true
        defer { saving = false }
        do {
            let res = try await app.client.send(API.setAttendanceFlow(f))
            state = .loaded(res)
            if res.changed == false {
                message = "No change"
            } else if let up = res.upcoming {
                message = "\(up.flow.label) attendance starts on \(up.from)"
            } else {
                message = "Pending change cancelled — today’s flow continues"
            }
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { message = e.userMessage }
        }
    }
}
