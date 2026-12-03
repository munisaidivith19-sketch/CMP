import SwiftUI
import VEXONKit

// Mass outpass: students not issued a pass, and why (mobile-kotlin
// screens/MassOutpassNotIssued.kt, same as the website).

enum NotIssued {
    /// Short label + colour per reason. Failures come first.
    static let order = ["create_failed", "invalid_record", "no_parent_phone", "already_outside", "already_approved"]

    static func label(_ r: String?) -> String {
        switch r {
        case "create_failed": return "Failed"
        case "invalid_record": return "Failed: incomplete record"
        case "no_parent_phone": return "No parent mobile"
        case "already_outside": return "Already outside"
        case "already_approved": return "Already has a pass"
        default: return r ?? ""
        }
    }

    static func color(_ r: String?) -> Color {
        switch r {
        case "create_failed", "invalid_record": return Theme.danger
        case "no_parent_phone": return Theme.warning
        case "already_outside": return Theme.info
        default: return Theme.textSecondary
        }
    }

    static func isFailure(_ r: String?) -> Bool { r == "create_failed" || r == "invalid_record" }

    static func classLine(_ n: JSONValue) -> String {
        [n["department"].text, GatePass.yearLabel(n["year"]).flatMap { n["year"].isNull ? nil : $0 }, n["section"].text.map { "Sec \($0)" }]
            .compactMap { $0 }.joined(separator: " · ")
    }
}

/// Counts per reason, e.g. "2 · Failed   5 · No parent mobile".
struct NotIssuedSummary: View {
    let entries: [JSONValue]

    var body: some View {
        let counts = NotIssued.order.map { r in (r, entries.filter { $0["reason"].str == r }.count) }.filter { $0.1 > 0 }
        if !counts.isEmpty {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { pills(counts) }
                VStack(alignment: .leading, spacing: 4) { pills(counts) }
            }
        }
    }

    @ViewBuilder private func pills(_ counts: [(String, Int)]) -> some View {
        ForEach(counts, id: \.0) { r, c in StatusPill(text: "\(c) · \(NotIssued.label(r))", color: NotIssued.color(r)) }
    }
}

/// Every student left out, with the reason (staff also see the technical detail of a failure).
struct NotIssuedList: View {
    let entries: [JSONValue]

    var body: some View {
        let rows = entries.sorted {
            let a = NotIssued.order.firstIndex(of: $0["reason"].str ?? "") ?? 99, b = NotIssued.order.firstIndex(of: $1["reason"].str ?? "") ?? 99
            return a != b ? a < b : ($0["rollNo"].str ?? "") < ($1["rollNo"].str ?? "")
        }
        VStack(spacing: Theme.Spacing.s) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, n in
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .top, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(n["name"].str ?? "Student").font(.subheadline.weight(.semibold)).lineLimit(1)
                            let line = [n["rollNo"].text, NotIssued.classLine(n).isEmpty ? nil : NotIssued.classLine(n)].compactMap { $0 }.joined(separator: " · ")
                            Text(line).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(2)
                        }
                        Spacer(minLength: 0)
                        StatusPill(text: NotIssued.label(n["reason"].str), color: NotIssued.color(n["reason"].str)).fixedSize()
                    }
                    if let t = n["reasonText"].text { Text(t).font(.footnote) }
                    if let d = n["detail"].text { Text("Detail: \(d)").font(.caption).foregroundStyle(Theme.danger) }
                }
                .glassCard()
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// Students left out of a recent mass outpass, on the gate pass screen. Staff see
/// their own scope (Principal: everyone, HOD: department, faculty: class); a student
/// sees a notice about themselves. Nothing shows when empty.
struct MassOutpassNotIssuedCard: View {
    let student: Bool
    var reload = 0
    @Environment(AppModel.self) private var app
    @State private var items: [JSONValue] = []

    var body: some View {
        Group {
            if student {
                ForEach(Array(items.enumerated()), id: \.offset) { _, mo in
                    ForEach(Array(mo["notIssued"].list.enumerated()), id: \.offset) { _, n in
                        VStack(alignment: .leading, spacing: 4) {
                            Label("No pass was issued for you in the mass outpass “\(mo["description"].str ?? "")”", systemImage: "exclamationmark.triangle.fill")
                                .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.warning)
                            if let t = n["reasonText"].text { Text(t).font(.footnote) }
                            Text("\(Fmt.classDay(mo["fromDate"])) → \(Fmt.classDay(mo["toDate"])) · authorised \(Fmt.dateTime(mo["createdAt"]))")
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        .padding(Theme.Spacing.l)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.warning.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                        .accessibilityElement(children: .combine)
                    }
                }
            } else if !items.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Label("Mass outpass: students not issued a pass", systemImage: "person.crop.circle.badge.xmark")
                        .font(.headline).foregroundStyle(Theme.danger)
                    Text("Students left out of a recent institutional mass outpass, and why. Failed ones need action.")
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                    ForEach(Array(items.enumerated()), id: \.offset) { _, mo in
                        let entries = mo["notIssued"].list
                        VStack(alignment: .leading, spacing: 8) {
                            Text(mo["description"].str ?? "").font(.subheadline.weight(.semibold))
                            Text(summaryLine(mo)).font(.caption).foregroundStyle(Theme.textSecondary)
                            NotIssuedSummary(entries: entries)
                            NotIssuedList(entries: entries)
                        }
                    }
                }
                .card()
            }
        }
        .task(id: reload) {
            if let r = try? await app.client.send(API.massOutpassNotIssued()) { items = r["items"].list }
        }
    }

    private func summaryLine(_ mo: JSONValue) -> String {
        var s = "\(Fmt.classDay(mo["fromDate"])) → \(Fmt.classDay(mo["toDate"])) · authorised \(Fmt.dateTime(mo["createdAt"]))"
        if let by = mo["by"]["name"].text { s += " by \(by)" }
        if let issued = mo["issuedCount"].int { s += " · \(issued) of \(mo["totalHostelers"].int ?? 0) hostellers got a pass" }
        return s
    }
}

/// After authorising a mass outpass: how many got a pass, and every student left out with the reason.
struct MassOutpassResultView: View {
    let result: JSONValue
    let onDone: () -> Void

    var body: some View {
        let notIssued = result["notIssued"].list
        let failed = notIssued.filter { NotIssued.isFailure($0["reason"].str) }.count
        VStack(alignment: .leading, spacing: Theme.Spacing.l) {
            GlassGroup {
                HStack(spacing: Theme.Spacing.m) {
                    StatTile(systemImage: "checkmark.circle", label: "Issued", value: "\(result["count"].int ?? 0)", color: Theme.success)
                    StatTile(systemImage: "person.crop.circle.badge.xmark", label: "Not issued", value: "\(notIssued.count)", color: Theme.warning)
                    StatTile(systemImage: "exclamationmark.triangle", label: "Failed", value: "\(failed)", color: failed > 0 ? Theme.danger : Theme.textSecondary)
                }
            }
            if let m = result["message"].text { Text(m).font(.subheadline) }
            if notIssued.isEmpty {
                Label("Every eligible hosteller got a pass.", systemImage: "checkmark.seal").font(.subheadline).foregroundStyle(Theme.success)
            } else {
                NotIssuedSummary(entries: notIssued)
                NotIssuedList(entries: notIssued)
                Text("This list also stays on the Gate pass screen for you, and each HOD, class faculty and student sees their own part of it until the return date.")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            Button("Done", action: onDone).buttonStyle(.primary)
        }
    }
}
