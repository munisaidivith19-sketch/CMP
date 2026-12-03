import SwiftUI
import VEXONKit

/// `/holidays`: everyone sees the holidays that apply to them; only the Principal
/// declares, edits and deletes (the server refuses those calls from anyone else).
/// Port of mobile-kotlin screens/AttendanceTools.kt `HolidaysScreen`.
struct HolidaysView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var editing: JSONValue?
    @State private var formOpen = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?

    var body: some View {
        let data = state.value ?? .null
        let canManage = data["canManage"].bool
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(canManage ? "Declare, edit or delete college holidays. Attendance is closed on these days."
                               : "Holidays that apply to you. Attendance is not taken on these days.")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                if canManage && !formOpen {
                    Button { editing = nil; formOpen = true } label: { Label("Add holiday", systemImage: "plus") }.buttonStyle(.primary)
                }
                if canManage && formOpen {
                    HolidayForm(editing: editing) {
                        formOpen = false
                        editing = nil
                        Task { await load() }
                    }
                    .id(editing?.id ?? "new")
                }
                JSONStateView(state: state, retry: load) { d in
                    let today = Fmt.todayKey()
                    let holidays = d["holidays"].list
                    let upcoming = holidays.filter { ($0["endDate"].str ?? "") >= today }
                    let past = Array(holidays.filter { ($0["endDate"].str ?? "") < today }.reversed().prefix(10))
                    VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                        SectionHeader(title: "Upcoming")
                        if upcoming.isEmpty { EmptyCard(systemImage: "calendar.badge.minus", title: "No upcoming holidays") }
                        ForEach(Array(upcoming.enumerated()), id: \.offset) { _, h in row(h, muted: false, canManage: canManage) }
                        if !past.isEmpty {
                            SectionHeader(title: "Past")
                            ForEach(Array(past.enumerated()), id: \.offset) { _, h in row(h, muted: true, canManage: canManage) }
                        }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Holidays")
        .refreshable { await load() }
        .task { await load() }
        .task { for await e in app.realtime.events() where e.name == "holiday:changed" { await load() } }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    static func dates(_ h: JSONValue) -> String {
        let s = h["startDate"].str, e = h["endDate"].str
        return s == e ? Fmt.classDay(h["startDate"]) : "\(Fmt.classDay(h["startDate"])) – \(Fmt.classDay(h["endDate"]))"
    }

    private func row(_ h: JSONValue, muted: Bool, canManage: Bool) -> some View {
        HStack(alignment: .top, spacing: 10) {
            RoundedRectangle(cornerRadius: 3).fill(Theme.danger).frame(width: 5, height: 40).padding(.top, 2)
            VStack(alignment: .leading, spacing: 4) {
                Text(h["reason"].str ?? "Holiday").font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(Self.dates(h)).font(.footnote).foregroundStyle(Theme.textSecondary)
                HStack(spacing: 6) {
                    StatusPill(text: h["scope"].str ?? "", color: h["entireCollege"].bool ? Theme.warning : Theme.info)
                    StatusPill(text: h["type"].str == "SINGLE" ? "Single day" : "Custom", color: Theme.textSecondary)
                }
            }
            Spacer(minLength: 0)
            if canManage {
                VStack(spacing: 4) {
                    Button { editing = h; formOpen = true } label: { Image(systemName: "pencil").frame(width: 36, height: 36) }
                        .accessibilityLabel("Edit \(h["reason"].str ?? "holiday")")
                    Button {
                        confirm = ConfirmPrompt(title: "Delete holiday?", message: "This removes the holiday and restores normal timetable and attendance rules.",
                                                confirm: "Delete", destructive: true) { Task { await delete(h) } }
                    } label: { Image(systemName: "trash").frame(width: 36, height: 36) }
                    .foregroundStyle(Theme.danger)
                    .accessibilityLabel("Delete \(h["reason"].str ?? "holiday")")
                }
                .foregroundStyle(Theme.primary)
            }
        }
        .glassCard()
        .opacity(muted ? 0.6 : 1)
        .accessibilityElement(children: .contain)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.holidays(), keeping: state)
    }

    private func delete(_ h: JSONValue) async {
        switch await app.perform(API.deleteHoliday(id: h.id ?? "")) {
        case .success:
            alert = AlertMessage(title: "Holiday deleted")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not delete", message: f.message) }
        }
    }
}

/// Principal-only declare / edit form. The server re-validates everything.
private struct HolidayForm: View {
    let editing: JSONValue?
    let onDone: () -> Void
    @Environment(AppModel.self) private var app
    @State private var options: JSONValue = .null
    @State private var reason: String
    @State private var type: String
    @State private var start: Date?
    @State private var end: Date?
    @State private var dept: String
    @State private var year: String
    @State private var section: String
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var saved = false

    init(editing: JSONValue?, onDone: @escaping () -> Void) {
        self.editing = editing
        self.onDone = onDone
        let e = editing ?? .null
        _reason = State(initialValue: e["reason"].str ?? "")
        _type = State(initialValue: e["type"].text ?? "SINGLE")
        _start = State(initialValue: Self.day(e["startDate"].str))
        _end = State(initialValue: Self.day(e["endDate"].str))
        _dept = State(initialValue: e["department"].text ?? "ALL")
        _year = State(initialValue: e["year"].text ?? "ALL")
        _section = State(initialValue: e["section"].text ?? "ALL")
    }

    /// "yyyy-MM-dd" ↔ a date at local midnight (the day the principal sees and picks).
    private static func day(_ key: String?) -> Date? {
        guard let key, key.count >= 10 else { return nil }
        let p = key.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
    }

    private static func key(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    private var scopePreview: String {
        if dept == "ALL" { return "Entire college" }
        return [dept, year == "ALL" ? nil : "Year \(year)", section == "ALL" ? nil : "Section \(section)"].compactMap { $0 }.joined(separator: " → ")
    }

    var body: some View {
        let departments = options["departments"].strings
        let sections = options["sections"].strings
        let years = options["years"].list.compactMap(\.int).isEmpty ? [1, 2, 3, 4] : options["years"].list.compactMap(\.int)
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(editing != nil ? "Edit holiday" : "Declare a holiday").font(.headline)
                Spacer()
                Button { onDone() } label: { Image(systemName: "xmark").frame(width: 36, height: 36) }
                    .foregroundStyle(Theme.textSecondary).accessibilityLabel("Close form")
            }
            FormField(label: "Reason", text: $reason, placeholder: "e.g. Diwali", error: errors["reason"], maxLength: 200)
            Picker("Type", selection: $type) {
                Text("Single day").tag("SINGLE")
                Text("Custom range").tag("CUSTOM")
            }
            .pickerStyle(.segmented)
            .onChange(of: type) { _, t in if t == "SINGLE" { end = nil } }
            dateRow(type == "SINGLE" ? "Date" : "From date", $start, error: errors["start"])
            if type == "CUSTOM" { dateRow("To date", $end, error: errors["end"]) }
            Picker("Department", selection: $dept) {
                Text("ALL").tag("ALL")
                ForEach(departments, id: \.self) { Text($0).tag($0) }
            }
            .pickerStyle(.menu)
            // The scope is a hierarchy: choosing ALL above clears what sits below it.
            .onChange(of: dept) { _, v in if v == "ALL" { year = "ALL"; section = "ALL" } }
            if dept != "ALL" {
                Picker("Year", selection: $year) {
                    Text("ALL").tag("ALL")
                    ForEach(years, id: \.self) { Text("\($0)").tag("\($0)") }
                }
                .pickerStyle(.menu)
                .onChange(of: year) { _, v in if v == "ALL" { section = "ALL" } }
            }
            if year != "ALL" {
                Picker("Section", selection: $section) {
                    Text("ALL SECTIONS").tag("ALL")
                    ForEach(sections, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.menu)
            }
            Callout(text: "Holiday applies to: \(scopePreview)", systemImage: "scope", color: dept == "ALL" ? Theme.warning : Theme.primary)
            HStack(spacing: 8) {
                Button("Cancel") { onDone() }.buttonStyle(.secondaryGlass)
                Button { submit() } label: {
                    if busy { ProgressView().tint(.white) } else { Text(editing != nil ? "Save changes" : "Submit") }
                }
                .buttonStyle(.primary)
                .disabled(busy)
            }
        }
        .card()
        .task { if let o = try? await app.client.send(API.holidayOptions()) { options = o } }
        .dialogs(alert: $alert, confirm: $confirm)
        .onChange(of: alert) { _, a in if a == nil && saved { onDone() } }
    }

    @ViewBuilder private func dateRow(_ label: String, _ date: Binding<Date?>, error: String?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if let value = date.wrappedValue {
                DatePicker(label, selection: Binding(get: { value }, set: { date.wrappedValue = $0 }), displayedComponents: .date)
            } else {
                HStack {
                    Text(label)
                    Spacer()
                    Button("Choose") { date.wrappedValue = Calendar.current.startOfDay(for: Date()) }.font(.subheadline.weight(.semibold))
                }
            }
            if let error { FieldError(text: error) }
        }
    }

    private func submit() {
        var e: [String: String] = [:]
        if reason.trimmingCharacters(in: .whitespaces).count < 3 { e["reason"] = "Enter a reason (at least 3 characters)" }
        if start == nil { e["start"] = type == "SINGLE" ? "Choose the date" : "Choose the \"From\" date" }
        if type == "CUSTOM" {
            if let en = end { if let s = start, en < s { e["end"] = "\"To\" cannot be before \"From\"" } } else { e["end"] = "Choose the \"To\" date" }
        }
        errors = e
        guard e.isEmpty else { return }
        if dept == "ALL" {
            confirm = ConfirmPrompt(title: "Entire college", message: "This holiday will apply to the entire college. Continue?", confirm: "Continue") {
                Task { await save() }
            }
        } else {
            Task { await save() }
        }
    }

    private func save() async {
        guard let start else { return }
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "reason": .string(reason.trimmingCharacters(in: .whitespaces)), "type": .string(type),
            "startDate": .string(Self.key(start)),
            "endDate": type == "CUSTOM" ? end.map { .string(Self.key($0)) } : nil,
            "department": .string(dept), "year": Int(year).map { .number(Double($0)) } ?? .string("ALL"), "section": .string(section),
        ])
        let endpoint = editing.flatMap(\.id).map { API.updateHoliday(id: $0, body) } ?? API.createHoliday(body)
        switch await app.perform(endpoint) {
        case .success:
            saved = true
            alert = AlertMessage(title: editing != nil ? "Holiday updated" : "Holiday declared")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not save", message: f.message) }
        }
    }
}
