import SwiftUI
import VEXONKit

/// `/chat/new`: start a private chat, or (admin, HOD, faculty) create a group
/// (mobile-kotlin screens/Chat.kt `NewChatScreen`). Who can be found and added is
/// decided by the server's chat rules; the picker only shows what it returns.
struct NewChatView: View {
    let user: User
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @State private var group = false
    @State private var name = ""
    @State private var reason = ""
    @State private var category = "custom"
    @State private var year = ""
    @State private var section = ""
    @State private var picked: [JSONValue] = []
    @State private var search = ""
    @State private var users: LoadState<JSONValue> = .idle
    @State private var filters: JSONValue = .null
    @State private var classList: [JSONValue] = []
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let groupCreators: Set<Role> = [.admin, .hod, .faculty]
    private static let chatStaff: Set<Role> = [.faculty, .hod]
    private static let groupScope: [Role: String] = [
        .admin: "Add anyone on campus.",
        .hod: "Goes live as soon as you create it — no principal approval needed.",
        .faculty: "Add students of your sections. The group goes live as soon as you create it.",
    ]
    private static let privateScope: [Role: String] = [
        .student: "Your classmates, and faculty, HODs, principal, chairman, dean and AO.",
        .clubAdmin: "Your classmates, and faculty, HODs, principal, chairman, dean and AO.",
        .faculty: "Students of your classes, and campus staff.",
        .hod: "Your department’s students, classes you handle, and campus staff.",
    ]
    // CUSTOM: own-department students from several classes; ACADEMICS: one class;
    // FACULTY: faculty from anywhere on campus. The server enforces the same rules.
    private static let categories = [("custom", "CUSTOM"), ("academic", "ACADEMICS"), ("faculty", "FACULTY")]

    private var isHod: Bool { user.role == .hod }
    private var canGroup: Bool { Self.groupCreators.contains(user.role) }
    private var hodBuilder: Bool { group && isHod }

    private var people: [JSONValue] {
        let all = (users.value?["items"].list ?? []).filter { $0.id != user.id }
        guard hodBuilder else { return all }
        switch category {
        case "faculty": return all.filter { Self.chatStaff.contains(Role(rawValue: $0["role"].str ?? "")) }
        case "academic": return classList
        default:
            // Custom: the chosen class's students, or a student search across the department.
            if !search.trimmingCharacters(in: .whitespaces).isEmpty { return all.filter { FeatureAccess.isStudent(Role(rawValue: $0["role"].str ?? "")) } }
            return classList
        }
    }

    private func isPicked(_ u: JSONValue) -> Bool { picked.contains { $0.id == u.id } }

    var body: some View {
        List {
            Group {
                Section {
                    Text(group ? (Self.groupScope[user.role] ?? "") : (Self.privateScope[user.role] ?? "Start a private chat with anyone on campus."))
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                    if canGroup {
                        Picker("Type", selection: $group) {
                            Text("Private").tag(false)
                            Text("Group").tag(true)
                        }
                        .pickerStyle(.segmented)
                    }
                }
                if group { groupSection }
                if !(hodBuilder && category == "academic") {
                    Section {
                        TextField(hodBuilder ? (category == "faculty" ? "Search faculty on campus" : "Search students of your department") : "Search by name, department or skill",
                                  text: $search)
                            .autocorrectionDisabled()
                    }
                }
                Section {
                    if users.isLoading && people.isEmpty {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if people.isEmpty {
                        Text("No people found").foregroundStyle(Theme.textSecondary)
                    }
                    ForEach(Array(people.enumerated()), id: \.offset) { _, u in personRow(u) }
                }
            }
            .glassRow()
        }
        .glassList()
        .navigationTitle(group ? "New group" : "New message")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: "\(group)|\(category)|\(search)") {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await loadUsers()
        }
        .task(id: "\(hodBuilder)|\(category)|\(year)|\(section)") { await loadClass() }
        .task(id: hodBuilder) {
            if hodBuilder, filters.isNull, let f = try? await app.client.send(API.peopleFilters()) { filters = f }
        }
        .dialogs(alert: $alert)
    }

    @ViewBuilder private var groupSection: some View {
        Section("Group") {
            TextField("Group name", text: $name)
            if hodBuilder {
                Picker("Group type", selection: Binding(get: { category }, set: { pickCategory($0) })) {
                    ForEach(Self.categories, id: \.0) { Text($0.1).tag($0.0) }
                }
                TextField("Description / purpose (optional)", text: $reason, axis: .vertical).lineLimit(2...5)
                if category != "faculty" {
                    let years = filters["years"].list.compactMap(\.int).isEmpty ? [1, 2, 3, 4] : filters["years"].list.compactMap(\.int)
                    Picker("Year", selection: Binding(get: { year }, set: { pickClass($0, section) })) {
                        Text("Choose").tag("")
                        ForEach(years, id: \.self) { Text("Year \($0)").tag("\($0)") }
                    }
                    Picker("Section", selection: Binding(get: { section }, set: { pickClass(year, $0) })) {
                        Text("Choose").tag("")
                        ForEach(filters["sections"].strings, id: \.self) { Text("Sec \($0)").tag($0) }
                    }
                    if !classList.isEmpty {
                        let all = classList.allSatisfy(isPicked)
                        Button(all ? "Unselect this section" : "Select all \(classList.count) students") {
                            if all { picked.removeAll { u in classList.contains { $0.id == u.id } } }
                            else { picked += classList.filter { s in !picked.contains { $0.id == s.id } } }
                        }
                    }
                }
            }
            if !picked.isEmpty {
                Text("\(picked.count) selected member\(picked.count == 1 ? "" : "s"): \(picked.map { ($0["name"].str ?? "").split(separator: " ").first.map(String.init) ?? "" }.joined(separator: ", "))")
                    .font(.footnote).lineLimit(2)
            }
            Button { Task { await createGroup() } } label: {
                if busy { ProgressView() } else { Label("Create group", systemImage: "person.3.fill") }
            }
            .disabled(busy || picked.isEmpty || name.trimmingCharacters(in: .whitespaces).count < 2)
        }
    }

    private func personRow(_ u: JSONValue) -> some View {
        let on = isPicked(u)
        return Button {
            if group {
                if on { picked.removeAll { $0.id == u.id } } else { picked.append(u) }
            } else {
                Task { await start(u) }
            }
        } label: {
            HStack(spacing: 12) {
                AvatarView(name: u["name"].str, url: app.assetURL(u["avatar"].str), size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(u["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                    Text([Role(rawValue: u["role"].str ?? "").label, u["department"].text, u["section"].text.map { "Sec \($0)" }].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Spacer(minLength: 0)
                if group && on { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.primary) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityAddTraits(group && on ? .isSelected : [])
    }

    private func pickClass(_ y: String, _ s: String) {
        year = y
        section = s
        // An academic group is one class: another class replaces the students.
        if category == "academic" { picked.removeAll() }
    }

    private func pickCategory(_ c: String) {
        category = c
        search = ""
        switch c {
        case "faculty": picked.removeAll { !Self.chatStaff.contains(Role(rawValue: $0["role"].str ?? "")) }
        case "custom": picked.removeAll { !FeatureAccess.isStudent(Role(rawValue: $0["role"].str ?? "")) }
        default: picked.removeAll()
        }
    }

    private func loadUsers() async {
        var query: [String: String?] = ["q": search.isEmpty ? nil : search, "limit": "30", "context": "picker"]
        // Faculty group members come from their own department (admins: anyone).
        if group && user.role == .faculty { query["department"] = user.department }
        // HOD builder: Custom searches students, Faculty searches faculty.
        if hodBuilder && category == "custom" { query["role"] = "student" }
        if users.value == nil { users = .loading }
        users = await app.fetch(API.users(query), keeping: users)
    }

    private func loadClass() async {
        guard hodBuilder, category != "faculty", !year.isEmpty, !section.isEmpty else { classList = []; return }
        if let r = try? await app.client.send(API.groupClass(year: year, section: section)) { classList = r["students"].list }
    }

    private func start(_ u: JSONValue) async {
        guard let id = u.id else { return }
        busy = true
        defer { busy = false }
        switch await app.perform(API.createConversation(["type": "private", "participantIds": [.string(id)]])) {
        case .success(let conv): open(conv)
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not start chat", message: f.message) }
        }
    }

    private func createGroup() async {
        busy = true
        defer { busy = false }
        let body = JSONValue.obj([
            "type": "group", "name": .string(name.trimmingCharacters(in: .whitespaces)),
            "participantIds": .array(picked.compactMap(\.id).map { .string($0) }),
            "category": isHod ? .string(category) : nil,
            "reason": isHod && !reason.trimmingCharacters(in: .whitespaces).isEmpty ? .string(reason.trimmingCharacters(in: .whitespaces)) : nil,
        ])
        switch await app.perform(API.createConversation(body)) {
        case .success(let conv): open(conv) // HOD and faculty groups go live at once — no approval step
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not create group", message: f.message) }
        }
    }

    /// Replace this screen with the new conversation's thread.
    private func open(_ conv: JSONValue) {
        guard let id = conv.id else { return }
        nav.open("/chat/\(id)", from: nav.tab)
    }
}
