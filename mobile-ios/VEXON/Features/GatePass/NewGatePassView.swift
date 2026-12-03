import SwiftUI
import VEXONKit

/// `/gate-pass/new`: a normal gate pass (hostellers), a same-day outing (day
/// scholars) or an emergency pass (mobile-kotlin GatePass.kt `NewGatePassScreen`).
/// The server checks every rule again.
struct NewGatePassView: View {
    let user: User
    @Environment(AppModel.self) private var app
    @State private var me: LoadState<JSONValue> = .idle
    @State private var type: String

    init(user: User) {
        self.user = user
        _type = State(initialValue: user.isDayScholar ? "outing" : "normal")
    }

    /// The parent OTP always goes to the number the administrator registered.
    private var parentPhone: String? { me.value?["parentPhone"].text }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                Text(subtitle).font(.subheadline).foregroundStyle(Theme.textSecondary)
                Picker("Type", selection: $type) {
                    if user.isDayScholar { Text("Outing").tag("outing") } else { Text("Normal gate pass").tag("normal") }
                    Text("Emergency gate pass").tag("emergency")
                }
                .pickerStyle(.segmented)
                switch type {
                case "emergency": EmergencyRequestForm(user: user)
                case "outing": OutingForm(registeredParentPhone: parentPhone ?? "", loaded: me.value != nil)
                default: NormalPassForm(parentPhone: parentPhone, loaded: me.value != nil)
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(user.isDayScholar ? "Request an outing" : "Request gate pass")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        // Re-read the profile so a parent number the administrator just added is picked up.
        .task { me = await app.fetch(API.getJSON("/auth/me"), keeping: me) }
    }

    private var subtitle: String {
        switch type {
        case "emergency": return "Goes straight to the authority you choose — no faculty, HOD or parent OTP."
        case "outing": return "For today only. Class faculty (parent OTP) → HOD → principal."
        default: return "Goes to your class faculty, then HOD, then the principal."
        }
    }
}

private let indianStates = [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
    "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
    "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
    "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
    "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
    "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
]

/// Shared "submit, then go back" behaviour for the three forms.
private struct SubmitButton: View {
    let title: String
    let busy: Bool
    var destructive = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if busy { ProgressView().tint(.white) } else { Text(title) }
        }
        .buttonStyle(.primary)
        .disabled(busy)
    }
}

private struct NormalPassForm: View {
    let parentPhone: String?
    let loaded: Bool
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var regarding = "outing"
    @State private var description = ""
    @State private var state = ""
    @State private var district = ""
    @State private var area = ""
    @State private var fromDate = Calendar.current.startOfDay(for: Date())
    @State private var toDate = Calendar.current.startOfDay(for: Date())
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var done = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Regarding").font(Theme.Font.label)
                Picker("Regarding", selection: $regarding) {
                    ForEach(GatePass.regarding, id: \.key) { Text($0.value).tag($0.key) }
                }
                .pickerStyle(.segmented)
            }
            FormField(label: "Description", text: $description, placeholder: "Why do you need to leave campus?",
                      error: errors["description"], multiline: true, maxLength: 500)
            VStack(alignment: .leading, spacing: 6) {
                Text("Parent's mobile number (registered)").font(Theme.Font.label)
                Text(parentPhone ?? "Not on file").font(.body).foregroundStyle(Theme.textSecondary)
                    .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
                if parentPhone == nil && loaded {
                    FieldError(text: "Your parent's mobile number is not on file — ask the administrator to add it before requesting a gate pass.")
                }
            }
            DatePicker("From date", selection: $fromDate, in: Calendar.current.startOfDay(for: Date())..., displayedComponents: .date)
            DatePicker("To date (return by)", selection: $toDate, in: fromDate..., displayedComponents: .date)
            if let e = errors["toDate"] { FieldError(text: e) }
            VStack(alignment: .leading, spacing: 6) {
                Picker("State", selection: $state) {
                    Text("Select state").tag("")
                    ForEach(indianStates, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.menu)
                if let e = errors["state"] { FieldError(text: e) }
            }
            FormField(label: "District", text: $district, error: errors["district"], maxLength: 80)
            FormField(label: "Village / area", text: $area, error: errors["area"], maxLength: 120)
            SubmitButton(title: "Submit request", busy: busy) { Task { await submit() } }
        }
        .card()
        .onChange(of: fromDate) { _, f in if toDate < f { toDate = f } }
        .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil; if done { dismiss() } } })) {
            Button("OK", role: .cancel) {}
        } message: { if let m = alert?.message { Text(m) } }
    }

    private func submit() async {
        var e: [String: String] = [:]
        if description.trimmingCharacters(in: .whitespaces).count < 5 { e["description"] = "Please describe the reason (5+ characters)" }
        if state.isEmpty { e["state"] = "Select a state" }
        if district.trimmingCharacters(in: .whitespaces).isEmpty { e["district"] = "Required" }
        if area.trimmingCharacters(in: .whitespaces).isEmpty { e["area"] = "Required" }
        if toDate < fromDate { e["toDate"] = "Cannot be before the departure date" }
        errors = e
        guard e.isEmpty else { return }
        guard parentPhone != nil else {
            alert = AlertMessage(title: "Parent number missing", message: "Your parent's mobile number is not on file — ask the administrator to add it before requesting a gate pass.")
            return
        }
        busy = true
        defer { busy = false }
        let body: JSONValue = [
            "regarding": .string(regarding),
            "description": .string(description.trimmingCharacters(in: .whitespaces)),
            "destination": ["state": .string(state), "district": .string(district.trimmingCharacters(in: .whitespaces)), "area": .string(area.trimmingCharacters(in: .whitespaces))],
            "fromDate": .string(Fmt.todayKey(fromDate)),
            "toDate": .string(Fmt.todayKey(toDate)),
        ]
        switch await app.perform(API.createGatePass(body)) {
        case .success:
            done = true
            alert = AlertMessage(title: "Request sent", message: "Your class faculty has been notified.")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }
}

/// Day scholar Outing: today only (the server sets the date), no destination and no
/// return check-in — it completes when security records the exit.
private struct OutingForm: View {
    let registeredParentPhone: String
    let loaded: Bool
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var subject = ""
    @State private var description = ""
    @State private var parentPhone = ""
    @State private var edited = false
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var done = false
    @State private var doc: JSONValue?
    @State private var uploading = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            FormField(label: "Subject", text: $subject, placeholder: "e.g. Doctor appointment", error: errors["subject"], maxLength: 120)
            FormField(label: "Description", text: $description, placeholder: "Why do you need to go out today?", error: errors["description"], multiline: true, maxLength: 500)
            FormField(label: "Parent mobile", text: Binding(get: { parentPhone }, set: { parentPhone = $0; edited = true }),
                      error: errors["parentPhone"], hint: "The parent verification OTP is sent to this number.", maxLength: 20, keyboard: .phonePad)
            AttachmentField(label: "Attachment", kind: .document, value: $doc, uploading: $uploading)
            Text("For today only. No return check-in is needed — the pass is complete once security records your exit.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)
            SubmitButton(title: "Request outing", busy: busy) { Task { await submit() } }
                .disabled(uploading)
        }
        .card()
        .onAppear { if !edited { parentPhone = registeredParentPhone } }
        .onChange(of: registeredParentPhone) { _, v in if !edited { parentPhone = v } }
        .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil; if done { dismiss() } } })) {
            Button("OK", role: .cancel) {}
        } message: { if let m = alert?.message { Text(m) } }
    }

    private func submit() async {
        var e: [String: String] = [:]
        if subject.trimmingCharacters(in: .whitespaces).count < 2 { e["subject"] = "At least 2 characters" }
        if description.trimmingCharacters(in: .whitespaces).count < 5 { e["description"] = "At least 5 characters" }
        let digits = parentPhone.filter(\.isNumber).count
        if parentPhone.range(of: #"^[0-9+\-\s()]*$"#, options: .regularExpression) == nil || digits < 6 || digits > 15 {
            e["parentPhone"] = "Enter a valid mobile number"
        }
        errors = e
        guard e.isEmpty else { return }
        busy = true
        defer { busy = false }
        let body: JSONValue = .obj([
            "subject": .string(subject.trimmingCharacters(in: .whitespaces)),
            "description": .string(description.trimmingCharacters(in: .whitespaces)),
            "parentPhone": .string(parentPhone.trimmingCharacters(in: .whitespaces)),
            "supportingDocument": AttachmentField.body(doc),
        ])
        switch await app.perform(API.createDayScholarOuting(body)) {
        case .success:
            done = true
            alert = AlertMessage(title: "Outing requested", message: "Your class faculty has been notified.")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }
}

/// Emergency request: identity is read-only, from the signed-in account; it goes
/// straight to the authority the student chooses.
private struct EmergencyRequestForm: View {
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var authority = ""
    @State private var reason = ""
    @State private var destination = ""
    @State private var leaveAt = Self.roundedMinute(Date().addingTimeInterval(15 * 60))
    @State private var returnAt = Self.roundedMinute(Date().addingTimeInterval(4 * 3600))
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var done = false
    @State private var doc: JSONValue?
    @State private var uploading = false

    private static func roundedMinute(_ d: Date) -> Date {
        Calendar.current.date(bySetting: .second, value: 0, of: d) ?? d
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            FactsGrid(rows: [
                ("Student name", user.name), ("Roll number", user.rollNo), ("Department", user.department),
                ("Year", user.year.map { "Year \($0)" }), ("Section", user.section),
            ])
            .padding(12)
            .background(Theme.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                Picker("Authority to escalate to", selection: $authority) {
                    Text("Select authority").tag("")
                    ForEach(GatePass.authorityLabels, id: \.key) { Text($0.value).tag($0.key) }
                }
                .pickerStyle(.menu)
                if let e = errors["authority"] { FieldError(text: e) }
            }
            FormField(label: "Reason", text: $reason, placeholder: "What is the emergency?", error: errors["reason"], multiline: true, maxLength: 500)
            FormField(label: "Destination", text: $destination, error: errors["destination"], maxLength: 120)
            DatePicker("Date & requested leaving time", selection: $leaveAt, in: Date()...)
            DatePicker("Expected return time", selection: $returnAt, in: leaveAt...)
            if let e = errors["returnAt"] { FieldError(text: e) }
            AttachmentField(label: "Supporting document", kind: .photo, value: $doc, uploading: $uploading)
            Button { Task { await submit() } } label: {
                if busy { ProgressView().tint(.white) } else { Label("Send emergency request", systemImage: "exclamationmark.triangle.fill") }
            }
            .buttonStyle(.primary)
            .disabled(busy || uploading)
        }
        .card()
        .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil; if done { dismiss() } } })) {
            Button("OK", role: .cancel) {}
        } message: { if let m = alert?.message { Text(m) } }
    }

    private func submit() async {
        var e: [String: String] = [:]
        if authority.isEmpty { e["authority"] = "Choose who should approve it" }
        if reason.trimmingCharacters(in: .whitespaces).count < 5 { e["reason"] = "Please describe the emergency (5+ characters)" }
        if destination.trimmingCharacters(in: .whitespaces).count < 2 { e["destination"] = "Required" }
        if returnAt <= leaveAt { e["returnAt"] = "Must be after the leaving time" }
        errors = e
        guard e.isEmpty else { return }
        busy = true
        defer { busy = false }
        let body: JSONValue = .obj([
            "authority": .string(authority),
            "reason": .string(reason.trimmingCharacters(in: .whitespaces)),
            "destination": .string(destination.trimmingCharacters(in: .whitespaces)),
            "leaveAt": .string(VEXONJSON.formatISO(leaveAt)),
            "expectedReturnAt": .string(VEXONJSON.formatISO(returnAt)),
            "supportingDocument": AttachmentField.body(doc),
        ])
        switch await app.perform(API.createEmergencyGatePass(body)) {
        case .success:
            done = true
            alert = AlertMessage(title: "Emergency request sent", message: "It went straight to the \(GatePass.authorityLabel(authority) ?? "authority").")
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }
}
