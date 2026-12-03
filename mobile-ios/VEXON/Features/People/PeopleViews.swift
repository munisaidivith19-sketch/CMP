import SwiftUI
import VEXONKit

// People directory and a person's profile (mobile-kotlin screens/AttendanceTools.kt
// `PeopleScreen` and screens/Explore.kt `PersonScreen`). Which filters appear is
// decided by the server from the signed-in account, and every query is scoped
// again on the server, so an out-of-scope value simply returns nothing.

struct PeopleView: View {
    @Environment(AppModel.self) private var app
    @State private var config: LoadState<JSONValue> = .idle
    @State private var list: LoadState<JSONValue> = .idle
    @State private var search = ""
    @State private var department = ""
    @State private var role = ""
    @State private var year = ""
    @State private var section = ""
    @State private var page = 1

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: config, retry: loadConfig) { c in content(c) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("People")
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await loadList() }
        .task { await loadConfig() }
        .task(id: "\(search)|\(department)|\(role)|\(year)|\(section)|\(page)|\(config.value != nil)") {
            guard config.value != nil else { return }
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await loadList()
        }
    }

    private func can(_ c: JSONValue) -> Set<String> {
        let f = c["filters"].strings
        return Set(f.isEmpty ? ["search"] : f)
    }

    @ViewBuilder private func content(_ c: JSONValue) -> some View {
        let can = can(c)
        Text(subtitle(c)).font(.subheadline).foregroundStyle(Theme.textSecondary)
        VStack(alignment: .leading, spacing: 10) {
            SearchBox(text: reset($search), prompt: "Search by name, skill or interest…", identifier: "people.search")
            if can.contains("department") {
                Picker("Department", selection: reset($department)) {
                    Text("All departments").tag("")
                    ForEach(c["departments"].strings, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.menu)
            }
            if can.contains("year") {
                let years = c["years"].list.compactMap(\.int)
                ChipChoice(label: nil, options: [(value: "", label: "All years")] + (years.isEmpty ? Campus.years : years).map { (value: "\($0)", label: "Year \($0)") },
                           selection: reset($year))
            }
            if can.contains("section") {
                ChipChoice(label: nil, options: [(value: "", label: "All sections")] + c["sections"].strings.map { (value: $0, label: "Sec \($0)") },
                           selection: reset($section))
            }
            if can.contains("role") {
                let roles = c["roles"].strings
                Picker("Role", selection: reset($role)) {
                    Text("All roles").tag("")
                    ForEach(roles, id: \.self) { Text(Role(rawValue: $0).label).tag($0) }
                }
                .pickerStyle(.menu)
            }
        }
        .card()
        if c["scope"].str == "assignment" {
            Callout(text: "Your People list follows your teaching assignment — department, year, section and semester are set automatically.",
                    systemImage: "shield")
        }
        JSONStateView(state: list, retry: loadList) { d in
            let items = d["items"].list
            if items.isEmpty {
                EmptyCard(systemImage: "person.3", title: "No people found", message: "Try a different search or filter.")
            }
            ForEach(Array(items.enumerated()), id: \.offset) { _, u in
                NavigationLink(value: AppRoute("/people/\(u.id ?? "")")) { personRow(u) }.buttonStyle(.pressable)
            }
            PagerBar(page: page, pages: d["pages"].int ?? 1) { page = $0 }
        }
    }

    private func personRow(_ u: JSONValue) -> some View {
        HStack(spacing: 12) {
            AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 46)
            VStack(alignment: .leading, spacing: 2) {
                Text(u["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Text([Role(rawValue: u["role"].str ?? "").label, u["department"].text, u["year"].text.map { "Year \($0)" },
                      u["section"].text.map { "Sec \($0)" }, u["rollNo"].text].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.caption).foregroundStyle(Theme.textSecondary).accessibilityHidden(true)
        }
        .glassCard()
        .accessibilityElement(children: .combine)
    }

    private func subtitle(_ c: JSONValue) -> String {
        switch c["scope"].str {
        case "assignment": return "The students of the classes you teach."
        case "department": return "\(c["department"].str ?? "") — students and faculty of your department."
        default: return "Find students and faculty by name, department or skill."
        }
    }

    /// A binding that also goes back to page 1, like Android's `reset { }`.
    private func reset(_ binding: Binding<String>) -> Binding<String> {
        Binding(get: { binding.wrappedValue }, set: { binding.wrappedValue = $0; page = 1 })
    }

    private func loadConfig() async {
        if config.value == nil { config = .loading }
        config = await app.fetch(API.peopleFilters(), keeping: config)
    }

    private func loadList() async {
        guard let c = config.value else { return }
        let can = can(c)
        let q = search.trimmingCharacters(in: .whitespaces)
        let query: [String: String?] = [
            "q": q.isEmpty ? nil : q,
            "department": can.contains("department") && !department.isEmpty ? department : nil,
            "role": can.contains("role") && !role.isEmpty ? role : nil,
            "year": can.contains("year") && !year.isEmpty ? year : nil,
            "section": can.contains("section") && !section.isEmpty ? section : nil,
            "page": String(page),
        ]
        if list.value == nil { list = .loading }
        list = await app.fetch(API.users(query), keeping: list)
    }
}

/// An in-screen search box (keeps keyboard focus while results reload).
struct SearchBox: View {
    @Binding var text: String
    let prompt: String
    var identifier: String?

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(Theme.textSecondary).accessibilityHidden(true)
            TextField(prompt, text: $text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .accessibilityIdentifier(identifier ?? "")
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.textSecondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 48)
        .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
    }
}

/// `/people/:id` — a person's public profile with a Message button.
struct PersonView: View {
    let id: String
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var state: LoadState<JSONValue> = .idle
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: state, retry: load) { u in content(u) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value?["name"].str ?? "Profile")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private func content(_ u: JSONValue) -> some View {
        VStack(spacing: 8) {
            AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 84)
            Text(u["name"].str ?? "").font(.title3.bold()).multilineTextAlignment(.center)
            Text(Role(rawValue: u["role"].str ?? "").label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.primary)
            Text((u["department"].str ?? "") + (u["year"].text.map { " · Year \($0)" } ?? "") + (u["designation"].text.map { " · \($0)" } ?? ""))
                .font(.footnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
            if u.id != user.id && FeatureAccess.allows(.chat, for: user.role) {
                Button { Task { await message(u) } } label: {
                    if busy { ProgressView() } else { Label("Message", systemImage: "bubble.left.fill") }
                }
                .buttonStyle(.secondaryGlass)
                .disabled(busy)
            }
        }
        .frame(maxWidth: .infinity)
        .card()
        if !AchievementRules.blocked.contains(user.role), let uid = u.id {
            StudentHonors(userId: uid)
        }
        if let bio = u["bio"].text { Text(bio).font(.subheadline).card() }
        let skills = u["skills"].strings
        if !skills.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("Skills").font(Theme.Font.label)
                FlowLayout(spacing: 6) { ForEach(skills, id: \.self) { StatusPill(text: $0, color: Theme.textSecondary) } }
            }
            .card()
        }
        let st = u["stats"]
        if !st.isNull {
            HStack {
                ForEach([("Events", st["eventsJoined"]), ("Attended", st["eventsAttended"]), ("Clubs", st["clubs"]), ("Posts", st["discussions"])], id: \.0) { item in
                    VStack(spacing: 2) {
                        Text(Fmt.num(item.1)).font(.title3.bold())
                        Text(item.0).font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .combine)
                }
            }
            .card()
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.person(id: id), keeping: state)
    }

    private func message(_ u: JSONValue) async {
        guard let uid = u.id else { return }
        busy = true
        defer { busy = false }
        switch await app.perform(API.createConversation(["type": "private", "participantIds": [.string(uid)]])) {
        case .success(let conv): if let cid = conv.id { nav.push("/chat/\(cid)") }
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not start chat", message: f.message) }
        }
    }
}
