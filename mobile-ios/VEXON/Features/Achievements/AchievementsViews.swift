import SwiftUI
import VEXONKit

// Student achievements (mobile-kotlin screens/Achievements.kt): the feed with
// filters, a detail page with congratulations and privacy opt-out, and the post /
// edit form for the Principal and HODs. The server decides every permission and
// returns `canEdit` / `canDelete` / `canFeature` / `canRestore` per item.

enum AchievementRules {
    /// Principal and HOD post achievements; admin moderates; warden / security never see them.
    static let posters: Set<Role> = [.principal, .hod]
    static let stats: Set<Role> = [.principal, .hod, .admin]
    static let blocked: Set<Role> = [.warden, .security]

    static let categories = [
        ("academic", "Academic"), ("sports", "Sports"), ("technical", "Hackathon / Technical"), ("cultural", "Cultural / Arts"),
        ("research", "Research / Publication"), ("placement", "Internship / Placement"), ("competition", "Competition"),
        ("certification", "Certification"), ("other", "Other"),
    ]
    static let levels = [("college", "College"), ("state", "State"), ("national", "National"), ("international", "International")]
    static let positions = [
        ("winner", "Winner"), ("first", "1st place"), ("second", "2nd place"), ("third", "3rd place"), ("runner_up", "Runner-up"),
        ("finalist", "Finalist"), ("participant", "Participant"), ("selected", "Selected"), ("published", "Published"), ("other", "Other"),
    ]

    static func category(_ c: String?) -> String { categories.first { $0.0 == c }?.1 ?? Fmt.label(c) }
    static func level(_ l: String?) -> String { levels.first { $0.0 == l }?.1 ?? Fmt.label(l) }
    static func position(_ p: String?) -> String { positions.first { $0.0 == p }?.1 ?? Fmt.label(p) }

    static func levelColor(_ l: String?) -> Color {
        switch l {
        case "state": return Theme.info
        case "national": return Theme.primary
        case "international": return Theme.warning
        default: return Theme.textSecondary
        }
    }
}

/// Photo banner, or a crimson panel with a trophy when there is no photo.
private struct AchievementBanner<Overlay: View>: View {
    let imageURL: URL?
    let height: CGFloat
    @ViewBuilder let overlay: Overlay

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            Theme.primary
            if let imageURL {
                AsyncImage(url: imageURL) { $0.resizable().scaledToFill() } placeholder: { Color.clear }
            } else {
                Image(systemName: "trophy.fill").font(.system(size: height * 0.4)).foregroundStyle(.white.opacity(0.25))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            LinearGradient(colors: [.clear, .black.opacity(0.2), .black.opacity(0.7)], startPoint: .top, endPoint: .bottom)
            overlay
        }
        .frame(height: height)
        .frame(maxWidth: .infinity)
        .clipped()
        .accessibilityHidden(true)
    }
}

/// White pill readable on the dark banner.
private struct BannerPill: View {
    let text: String
    var systemImage: String?
    var color: Color = Theme.textPrimary

    var body: some View {
        HStack(spacing: 4) {
            if let systemImage { Image(systemName: systemImage).foregroundStyle(Theme.warning) }
            Text(text)
        }
        .font(.caption2.weight(.bold))
        .foregroundStyle(color)
        .padding(.horizontal, 10).padding(.vertical, 4)
        .background(.white.opacity(0.95), in: Capsule())
    }
}

/// "Congratulate" toggle — optimistic like the web card, reverted if the server refuses.
private struct CongratulateButton: View {
    let item: JSONValue
    var large = false
    @Environment(AppModel.self) private var app
    @State private var on: Bool?
    @State private var count: Int?
    @State private var alert: AlertMessage?

    var body: some View {
        let isOn = on ?? item["congratulated"].bool
        let n = count ?? item["congratulationCount"].int ?? 0
        Button { Task { await toggle(isOn, n) } } label: {
            Label(n > 0 ? "\(n) Congratulations" : "Congratulate", systemImage: isOn ? "heart.fill" : "heart")
                .font(.footnote.weight(.bold))
                .foregroundStyle(isOn ? Theme.danger : Theme.textSecondary)
                .padding(.horizontal, 12).frame(minHeight: 36)
                .background(isOn ? Theme.danger.opacity(0.12) : Color.clear, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
        .dialogs(alert: $alert)
    }

    private func toggle(_ isOn: Bool, _ n: Int) async {
        on = !isOn
        count = n + (isOn ? -1 : 1)
        switch await app.perform(API.congratulateAchievement(id: item.id ?? "")) {
        case .success(let res):
            on = res["congratulated"].bool
            count = res["congratulationCount"].int ?? count
        case .failure(let f):
            on = isOn
            count = n
            if !f.isCancelled { alert = AlertMessage(title: "Could not congratulate", message: f.message) }
        }
    }
}

struct AchievementCard: View {
    let item: JSONValue
    var compact = false
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            NavigationLink(value: AppRoute("/achievements/\(item.id ?? "")")) {
                VStack(alignment: .leading, spacing: 0) {
                    AchievementBanner(imageURL: app.assetURL(item["images"][0]["url"].str), height: compact ? 112 : 160) {
                        VStack(alignment: .leading) {
                            HStack(spacing: 6) {
                                BannerPill(text: AchievementRules.position(item["position"].str), systemImage: "medal.fill")
                                BannerPill(text: AchievementRules.level(item["level"].str), color: AchievementRules.levelColor(item["level"].str))
                                Spacer()
                                if item["isFeatured"].bool { BannerPill(text: "Featured", systemImage: "star.fill") }
                            }
                            Spacer()
                            HStack {
                                Label(Fmt.date(item["achievedOn"]), systemImage: "calendar")
                                Spacer()
                                Text(item["departments"].strings.joined(separator: ", ").uppercased()).lineLimit(1)
                            }
                            .font(.caption2).foregroundStyle(.white.opacity(0.9))
                        }
                        .padding(12)
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            StatusPill(text: AchievementRules.category(item["category"].str), color: Theme.info)
                            if let e = item["eventName"].text { Text(e).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1) }
                        }
                        Text(item["title"].str ?? "").font(.headline).foregroundStyle(Theme.textPrimary).lineLimit(2).multilineTextAlignment(.leading)
                        Text(item["description"].str ?? "").font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(compact ? 1 : 2)
                            .multilineTextAlignment(.leading)
                        HStack(spacing: 6) {
                            let students = item["students"].list
                            ForEach(Array(students.prefix(3).enumerated()), id: \.offset) { _, s in
                                AvatarView(name: s["name"].str, url: app.assetURL(s["avatar"].str), size: 22)
                            }
                            Text(Self.studentsLine(students)).font(.caption.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                            Spacer(minLength: 0)
                            if item["isMine"].bool { StatusPill(text: "You", color: Theme.primary) }
                        }
                    }
                    .padding(14)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Divider()
            HStack {
                CongratulateButton(item: item)
                Spacer()
                NavigationLink("View details", value: AppRoute("/achievements/\(item.id ?? "")")).font(.footnote.weight(.bold))
            }
            .padding(.horizontal, 8).padding(.vertical, 6)
        }
        .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        .glassCard()
    }

    static func studentsLine(_ students: [JSONValue]) -> String {
        switch students.count {
        case 0: return "Student"
        case 1: return students[0]["name"].str ?? ""
        default: return "\(students[0]["name"].str ?? "") +\(students.count - 1)"
        }
    }
}

/// One-line achievement row (profile honors).
struct AchievementRow: View {
    let item: JSONValue

    var body: some View {
        NavigationLink(value: AppRoute("/achievements/\(item.id ?? "")")) {
            HStack(spacing: 10) {
                Image(systemName: "medal.fill").foregroundStyle(Theme.warning).frame(width: 38, height: 38)
                    .background(Theme.warning.opacity(0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item["title"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(2)
                    Text([AchievementRules.level(item["level"].str), AchievementRules.position(item["position"].str), item["eventName"].text,
                          Fmt.date(item["achievedOn"])].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " • "))
                        .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

/// "Verified college honors" on a student's profile (hidden when there are none).
struct StudentHonors: View {
    let userId: String
    @Environment(AppModel.self) private var app
    @State private var items: [JSONValue] = []

    var body: some View {
        Group {
            if !items.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Verified College Honors").font(.headline)
                            Text("Official achievements posted by college leadership").font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        Spacer()
                        Image(systemName: "trophy.fill").foregroundStyle(Theme.warning).accessibilityHidden(true)
                    }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, a in AchievementRow(item: a) }
                }
                .card()
            }
        }
        .task(id: userId) {
            if let r = try? await app.client.send(API.studentAchievements(id: userId)) { items = r["items"].list }
        }
    }
}

// MARK: - Feed

struct AchievementsView: View {
    let user: User
    let route: AppRoute
    @Environment(AppModel.self) private var app
    @State private var search = ""
    @State private var category = ""
    @State private var level = ""
    @State private var department = ""
    @State private var featured = false
    @State private var mine = false
    @State private var tab = "feed"
    @State private var page = 1
    @State private var state: LoadState<JSONValue> = .idle
    @State private var stats: JSONValue = .null
    @State private var busy = false
    @State private var alert: AlertMessage?

    init(user: User, route: AppRoute) {
        self.user = user
        self.route = route
        _featured = State(initialValue: route.q("featured") == "true")
        _mine = State(initialValue: route.q("mine") == "true")
    }

    private var canPost: Bool { AchievementRules.posters.contains(user.role) }
    private var isStudent: Bool { FeatureAccess.isStudent(user.role) }
    private var filtered: Bool { !search.isEmpty || !category.isEmpty || !level.isEmpty || !department.isEmpty || featured || mine }

    var body: some View {
        let items = state.value?["items"].list ?? []
        // Students tagged in a post can ask to be removed; its poster decides.
        let pending = items.filter { $0["canEdit"].bool }.flatMap { a in a["hideRequests"].list.map { (a, $0) } }
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Official recognitions, competition victories, hackathons and academic honors.")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                if !stats.isNull { statTiles }
                if canPost && !pending.isEmpty {
                    SegmentedChoice(options: [(value: "feed", label: "All Achievements"), (value: "requests", label: "Opt-out Requests (\(pending.count))")],
                                    selection: $tab)
                }
                if tab == "requests" && !pending.isEmpty {
                    requests(pending)
                } else {
                    filters(total: state.value?["total"].int ?? 0, shown: items.count)
                    JSONStateView(state: state, retry: load) { d in
                        if items.isEmpty {
                            EmptyCard(systemImage: "trophy", title: "No achievements found",
                                      message: mine ? "You haven't been tagged in any posted achievements yet." : "Try broadening your search or filter options.")
                        }
                        ForEach(Array(items.enumerated()), id: \.offset) { _, a in AchievementCard(item: a) }
                        PagerBar(page: page, pages: d["pages"].int ?? 1) { page = $0 }
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Achievements")
        .scrollDismissesKeyboard(.interactively)
        .toolbar {
            if canPost {
                ToolbarItem(placement: .primaryAction) {
                    NavigationLink(value: AppRoute("/achievements/new")) { Label("Post", systemImage: "plus") }
                }
            }
        }
        .refreshable { await load() }
        .task(id: "\(search)|\(category)|\(level)|\(department)|\(featured)|\(mine)|\(page)") {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .dialogs(alert: $alert)
    }

    private var statTiles: some View {
        TileGrid {
            StatTile(systemImage: "trophy.fill", label: "Honors this year", value: Fmt.num(stats["thisYear"]), color: Theme.warning)
            StatTile(systemImage: "sparkles", label: "All-time recognitions", value: Fmt.num(stats["total"]))
            StatTile(systemImage: "medal.fill", label: "Top level (\(stats["byLevel"][0]["count"].int ?? 0) awards)",
                     value: Fmt.label(stats["byLevel"][0]["key"].text ?? "national"), color: Theme.success)
            StatTile(systemImage: "building.columns", label: "Leading department", value: stats["byDepartment"][0]["key"].text ?? "Active", color: Theme.info)
        }
    }

    private func filters(total: Int, shown: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SearchBox(text: reset($search), prompt: "Search achievements, competitions or students…", identifier: "achievements.search")
            FlowLayout(spacing: 6) {
                if isStudent { ChoiceChip(title: "My Achievements", selected: mine) { mine.toggle(); page = 1 } }
                ChoiceChip(title: "Featured Only", selected: featured) { featured.toggle(); page = 1 }
                if filtered {
                    ChoiceChip(title: "Reset", selected: false) {
                        search = ""; category = ""; level = ""; department = ""; featured = false; mine = false; page = 1
                    }
                }
            }
            Picker("Category", selection: reset($category)) {
                Text("All Categories").tag("")
                ForEach(AchievementRules.categories, id: \.0) { Text($0.1).tag($0.0) }
            }
            .pickerStyle(.menu)
            Picker("Level", selection: reset($level)) {
                Text("All Levels").tag("")
                ForEach(AchievementRules.levels, id: \.0) { Text($0.1).tag($0.0) }
            }
            .pickerStyle(.menu)
            Picker("Department", selection: reset($department)) {
                Text("All Departments").tag("")
                ForEach(Campus.departments, id: \.self) { Text($0).tag($0) }
            }
            .pickerStyle(.menu)
            Text("Showing \(shown) of \(total)").font(.caption).foregroundStyle(Theme.textSecondary)
        }
        .card()
    }

    private func requests(_ pending: [(JSONValue, JSONValue)]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Pending opt-out requests").font(.headline)
            Text("Students tagged in an achievement who asked to be removed from the post.").font(.caption).foregroundStyle(Theme.textSecondary)
            ForEach(Array(pending.enumerated()), id: \.offset) { _, pair in
                let (a, r) = pair
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(r["student"]["name"].text ?? "A student") on “\(a["title"].str ?? "")”").font(.subheadline.weight(.semibold))
                    Text("Reason: \(r["reason"].text ?? "No specific reason provided.")").font(.caption).foregroundStyle(Theme.textSecondary)
                    HStack(spacing: 8) {
                        Button("Approve removal") { Task { await resolve(a, r, "approve") } }.buttonStyle(.primary)
                        Button("Decline", role: .destructive) { Task { await resolve(a, r, "reject") } }.buttonStyle(.secondaryGlass)
                    }
                    .disabled(busy)
                }
                .padding(12)
                .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
            }
        }
        .card()
    }

    private func reset(_ binding: Binding<String>) -> Binding<String> {
        Binding(get: { binding.wrappedValue }, set: { binding.wrappedValue = $0; page = 1 })
    }

    private func load() async {
        let q = search.trimmingCharacters(in: .whitespaces)
        let query: [String: String?] = [
            "page": String(page), "limit": "12", "q": q.isEmpty ? nil : q, "category": category.isEmpty ? nil : category,
            "level": level.isEmpty ? nil : level, "department": department.isEmpty ? nil : department,
            "featured": featured ? "true" : nil, "mine": mine ? "true" : nil,
        ]
        if state.value == nil { state = .loading }
        state = await app.fetch(API.achievements(query), keeping: state)
        if AchievementRules.stats.contains(user.role), let s = try? await app.client.send(API.achievementStats()) { stats = s }
    }

    private func resolve(_ a: JSONValue, _ r: JSONValue, _ action: String) async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.resolveAchievementHide(id: a.id ?? "", requestId: r.id ?? "", action: action)) {
        case .success:
            alert = AlertMessage(title: action == "approve" ? "Student removed from achievement" : "Request rejected")
            await load()
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not update", message: f.message) }
        }
    }
}

// MARK: - Detail

struct AchievementDetailView: View {
    let id: String
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var state: LoadState<JSONValue> = .idle
    @State private var photo = 0
    @State private var busy = false
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var prompt: TextPrompt?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                JSONStateView(state: state, retry: load) { a in content(a) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Achievement")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert, prompt: $prompt, confirm: $confirm)
    }

    @ViewBuilder private func content(_ a: JSONValue) -> some View {
        let images = a["images"].list
        if a["canFeature"].bool || a["canEdit"].bool || (a["canDelete"].bool && !a["isDeleted"].bool) || a["canRestore"].bool {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    if a["canFeature"].bool {
                        Button(a["isFeatured"].bool ? "Unfeature" : "Feature on top", systemImage: "star") { Task { await feature() } }
                            .buttonStyle(.secondaryGlass)
                    }
                    if a["canEdit"].bool {
                        NavigationLink(value: AppRoute("/achievements/\(id)/edit")) { Label("Edit", systemImage: "pencil") }
                            .buttonStyle(.secondaryGlass)
                    }
                    if a["canDelete"].bool && !a["isDeleted"].bool {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            confirm = ConfirmPrompt(title: "Delete achievement?",
                                                    message: "This removes the achievement from the public feed. Administrators can restore it if needed.",
                                                    confirm: "Delete", destructive: true) { Task { await remove() } }
                        }
                        .buttonStyle(.secondaryGlass)
                    }
                    if a["canRestore"].bool {
                        Button("Restore", systemImage: "arrow.uturn.backward") { Task { await restore() } }.buttonStyle(.secondaryGlass)
                    }
                }
                .disabled(busy)
            }
        }
        VStack(alignment: .leading, spacing: 0) {
            AchievementBanner(imageURL: app.assetURL((images.indices.contains(photo) ? images[photo] : images.first ?? .null)["url"].str), height: 260) {
                VStack(alignment: .leading, spacing: 8) {
                    FlowLayout(spacing: 6) {
                        BannerPill(text: AchievementRules.category(a["category"].str), color: Theme.info)
                        BannerPill(text: "\(AchievementRules.level(a["level"].str)) Level", color: AchievementRules.levelColor(a["level"].str))
                        BannerPill(text: AchievementRules.position(a["position"].str), systemImage: "medal.fill")
                        if a["isFeatured"].bool { BannerPill(text: "Featured", systemImage: "star.fill") }
                        if a["isDeleted"].bool { BannerPill(text: "Deleted (archive)", color: Theme.danger) }
                    }
                    Text(a["title"].str ?? "").font(.title3.bold()).foregroundStyle(.white)
                    Text([Fmt.date(a["achievedOn"]), a["eventName"].text, a["organizer"].text.map { "Organized by \($0)" }].compactMap { $0 }.joined(separator: " • "))
                        .font(.caption).foregroundStyle(.white.opacity(0.9))
                    let depts = a["departments"].strings
                    if !depts.isEmpty { Text(depts.joined(separator: ", ")).font(.caption).foregroundStyle(.white.opacity(0.8)) }
                }
                .padding(18)
            }
            if images.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(Array(images.enumerated()), id: \.offset) { i, img in
                            Button { photo = i } label: {
                                AsyncImage(url: app.assetURL(img["url"].str)) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.1) }
                                    .frame(width: 96, height: 64)
                                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                    .overlay { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(i == photo ? Theme.primary : .clear, lineWidth: 2) }
                                    .opacity(i == photo ? 1 : 0.7)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Photo \(i + 1)")
                        }
                    }
                    .padding(12)
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        VStack(alignment: .leading, spacing: 14) {
            Text("About the achievement").font(.headline)
            Text(a["description"].str ?? "").font(.subheadline).foregroundStyle(Theme.textSecondary)
            if let link = a["externalLink"].text, let url = URL(string: link), ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
                Link(destination: url) { Label("View external proof / coverage", systemImage: "arrow.up.right.square") }
                    .buttonStyle(.secondaryGlass)
            }
            Divider()
            let students = a["students"].list
            Text("Honored Students (\(students.count))").font(.headline)
            ForEach(Array(students.enumerated()), id: \.offset) { _, s in
                NavigationLink(value: AppRoute("/people/\(s.id ?? "")")) {
                    HStack(spacing: 10) {
                        AvatarView(name: s["name"].str, url: app.assetURL(s["avatar"].str), size: 40)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                            Text([s["rollNo"].text, s["department"].text, s["year"].text.map { "Year \($0)" }].compactMap { $0 }.joined(separator: " • "))
                                .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
            }
            VStack(alignment: .leading, spacing: 10) {
                let by = a["postedBy"]
                HStack(spacing: 10) {
                    AvatarView(name: by["name"].str, url: app.assetURL(by["avatar"].str), size: 32)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Posted by \(by["name"].text ?? "Department Head")").font(.caption.weight(.bold))
                        Text((by["designation"].text ?? (by["role"].str == "principal" ? "Principal" : "Head of Department")) + (by["department"].text.map { " • \($0)" } ?? ""))
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                }
                HStack(spacing: 10) {
                    CongratulateButton(item: a, large: true)
                    if a["isMine"].bool {
                        if a["myHideRequest"].str == "pending" {
                            StatusPill(text: "Opt-out request pending", color: Theme.warning)
                        } else {
                            Button("Request removal") {
                                prompt = TextPrompt(title: "Request privacy removal",
                                                    message: "Ask the poster or the Principal to remove your name from this achievement post.",
                                                    placeholder: "Reason (optional)", confirm: "Submit request") { reason in Task { await requestHide(reason) } }
                            }
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.danger)
                        }
                    }
                }
            }
            .padding(12)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
        }
        .card()
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.achievement(id: id), keeping: state)
    }

    private func run(_ endpoint: Endpoint<JSONValue>, failTitle: String, then: (JSONValue) async -> Void) async {
        busy = true
        defer { busy = false }
        switch await app.perform(endpoint) {
        case .success(let r): await then(r)
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: failTitle, message: f.message) }
        }
    }

    private func feature() async {
        await run(API.toggleFeaturedAchievement(id: id), failTitle: "Could not update") { r in
            alert = AlertMessage(title: r["isFeatured"].bool ? "Achievement marked as Featured" : "Unfeatured")
            await load()
        }
    }

    private func remove() async {
        await run(API.deleteAchievement(id: id), failTitle: "Could not delete") { _ in dismiss() }
    }

    private func restore() async {
        await run(API.restoreAchievement(id: id), failTitle: "Could not restore") { _ in
            alert = AlertMessage(title: "Achievement restored")
            await load()
        }
    }

    private func requestHide(_ reason: String) async {
        await run(API.requestAchievementHide(id: id, reason: reason), failTitle: "Could not submit") { _ in
            alert = AlertMessage(title: "Request submitted", message: "Your privacy removal request was sent to the department head.")
            await load()
        }
    }
}

// MARK: - Post / edit

struct AchievementFormView: View {
    let user: User
    let editId: String?
    @Environment(AppModel.self) private var app
    @State private var existing: LoadState<JSONValue> = .idle

    var body: some View {
        Group {
            if !AchievementRules.posters.contains(user.role) {
                EmptyCard(systemImage: "trophy", title: "Only the Principal and HODs can post achievements").padding()
            } else if let editId {
                ScrollView {
                    JSONStateView(state: existing, retry: { await load(editId) }) { a in AchievementForm(user: user, existing: a) }
                }
                .task { await load(editId) }
            } else {
                ScrollView { AchievementForm(user: user, existing: nil) }
            }
        }
        .screenBackground()
        .navigationTitle(editId == nil ? "Post achievement" : "Edit achievement")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
    }

    private func load(_ id: String) async {
        if existing.value == nil { existing = .loading }
        existing = await app.fetch(API.achievement(id: id), keeping: existing)
    }
}

private struct AchievementForm: View {
    let user: User
    let existing: JSONValue?
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var description: String
    @State private var category: String
    @State private var level: String
    @State private var position: String
    @State private var eventName: String
    @State private var organizer: String
    @State private var achievedOn: Date
    @State private var link: String
    @State private var students: [JSONValue]
    @State private var images: [JSONValue]
    @State private var studentSearch = ""
    @State private var results: [JSONValue]?
    @State private var newImage: JSONValue?
    @State private var uploading = false
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let maxStudents = 20
    private static let maxImages = 5

    init(user: User, existing: JSONValue?) {
        self.user = user
        self.existing = existing
        let e = existing ?? .null
        _title = State(initialValue: e["title"].str ?? "")
        _description = State(initialValue: e["description"].str ?? "")
        _category = State(initialValue: e["category"].text ?? "academic")
        _level = State(initialValue: e["level"].text ?? "college")
        _position = State(initialValue: e["position"].text ?? "winner")
        _eventName = State(initialValue: e["eventName"].str ?? "")
        _organizer = State(initialValue: e["organizer"].str ?? "")
        _achievedOn = State(initialValue: min(e["achievedOn"].date ?? Date(), Date()))
        _link = State(initialValue: e["externalLink"].str ?? "")
        _students = State(initialValue: e["students"].list)
        _images = State(initialValue: e["images"].list)
    }

    private var isPrincipal: Bool { user.role == .principal }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(isPrincipal ? "Post achievements for any student in the college." : "Post achievements for students in \(user.department ?? "your department").")
                .font(.subheadline).foregroundStyle(Theme.textSecondary)
            VStack(alignment: .leading, spacing: 14) {
                studentPicker
                FormField(label: "Achievement title *", text: $title, placeholder: "e.g. 1st Prize in Smart India Hackathon 2026", error: errors["title"], maxLength: 160)
                Picker("Category", selection: $category) { ForEach(AchievementRules.categories, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.menu)
                Picker("Level", selection: $level) { ForEach(AchievementRules.levels, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.menu)
                Picker("Position", selection: $position) { ForEach(AchievementRules.positions, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.menu)
                FormField(label: "Event / competition name", text: $eventName, placeholder: "e.g. Smart India Hackathon Grand Finale", maxLength: 160)
                FormField(label: "Organized by", text: $organizer, placeholder: "e.g. Ministry of Education & AICTE", maxLength: 160)
                DatePicker("Date of achievement *", selection: $achievedOn, in: ...Date(), displayedComponents: .date)
                FormField(label: "External link (optional)", text: $link, placeholder: "https://…", error: errors["link"], keyboard: .URL)
                FormField(label: "Description & highlights *", text: $description, placeholder: "Describe the achievement, project, rounds, prize or special mentions…",
                          error: errors["description"], multiline: true, maxLength: 3000)
                photos
                Button { Task { await submit() } } label: {
                    if busy { ProgressView().tint(.white) } else { Label(existing != nil ? "Save changes" : "Post achievement", systemImage: "trophy.fill") }
                }
                .buttonStyle(.primary)
                .disabled(busy || uploading)
            }
            .card()
        }
        .padding()
        .dialogs(alert: $alert)
        .task(id: studentSearch) {
            let q = studentSearch.trimmingCharacters(in: .whitespaces)
            guard !q.isEmpty else { results = nil; return }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            if let r = try? await app.client.send(API.achievementStudents(q: q)) { results = r["items"].list }
        }
        .onChange(of: newImage) { _, img in
            guard let img, let body = AttachmentField.body(img) else { return }
            if images.count < Self.maxImages { images.append(body) }
            newImage = nil
        }
    }

    private var studentPicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Featured student(s) *").font(Theme.Font.label)
            if students.isEmpty {
                Text("At least one student must be selected.").font(.caption).foregroundStyle(errors["students"] != nil ? Theme.danger : Theme.textSecondary)
            }
            FlowLayout(spacing: 6) {
                ForEach(Array(students.enumerated()), id: \.offset) { _, s in
                    HStack(spacing: 6) {
                        AvatarView(name: s["name"].str, url: app.assetURL(s["avatar"].str), size: 22)
                        Text(s["name"].str ?? "").font(.caption.weight(.bold)).lineLimit(1)
                        Button { students.removeAll { $0.id == s.id } } label: { Image(systemName: "xmark") }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Remove \(s["name"].str ?? "")")
                    }
                    .foregroundStyle(Theme.primary)
                    .padding(.vertical, 4).padding(.leading, 4).padding(.trailing, 8)
                    .background(Theme.primary.opacity(0.12), in: Capsule())
                }
            }
            SearchBox(text: $studentSearch, prompt: "Search student by name or roll number…", identifier: "achievement.studentSearch")
            Text(isPrincipal ? "Any active student in the college (up to \(Self.maxStudents))" : "Students of \(user.department ?? "your department")")
                .font(.caption).foregroundStyle(Theme.textSecondary)
            if !studentSearch.trimmingCharacters(in: .whitespaces).isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    if let results {
                        if results.isEmpty { Text("No matching students found.").font(.caption).foregroundStyle(Theme.textSecondary).frame(maxWidth: .infinity).padding(8) }
                        ForEach(Array(results.enumerated()), id: \.offset) { _, s in
                            let added = students.contains { $0.id == s.id }
                            Button {
                                if students.count >= Self.maxStudents { alert = AlertMessage(title: "Maximum \(Self.maxStudents) students per achievement") }
                                else { students.append(s); studentSearch = "" }
                            } label: {
                                HStack(spacing: 10) {
                                    AvatarView(name: s["name"].str, url: app.assetURL(s["avatar"].str), size: 32)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(s["name"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                        Text([s["rollNo"].text, s["department"].text, s["year"].text.map { "Year \($0)" }].compactMap { $0 }.joined(separator: " • "))
                                            .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                    }
                                    Spacer(minLength: 0)
                                    Image(systemName: added ? "checkmark" : "person.badge.plus").foregroundStyle(added ? Theme.success : Theme.primary)
                                }
                                .padding(8)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .disabled(added)
                            .opacity(added ? 0.5 : 1)
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(8)
                    }
                }
                .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
            }
        }
    }

    private var photos: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Photos (optional, max \(Self.maxImages))").font(Theme.Font.label)
            if !images.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(Array(images.enumerated()), id: \.offset) { i, img in
                            AsyncImage(url: app.assetURL(img["url"].str)) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.1) }
                                .frame(width: 96, height: 80)
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                                .overlay(alignment: .topTrailing) {
                                    Button { images.remove(at: i) } label: {
                                        Image(systemName: "xmark").font(.caption.bold()).foregroundStyle(.white)
                                            .frame(width: 24, height: 24).background(.black.opacity(0.6), in: Circle())
                                    }
                                    .padding(4)
                                    .accessibilityLabel("Remove image")
                                }
                        }
                    }
                }
            }
            if images.count < Self.maxImages {
                AttachmentField(label: "Add photo", kind: .photo, value: $newImage, uploading: $uploading)
            }
            Text("JPG, PNG or WebP · up to 5 MB each").font(.caption).foregroundStyle(Theme.textSecondary)
        }
    }

    private func submit() async {
        var e: [String: String] = [:]
        if students.isEmpty { e["students"] = "Please tag at least one student" }
        if title.trimmingCharacters(in: .whitespaces).count < 3 { e["title"] = "Title must be at least 3 characters" }
        if description.trimmingCharacters(in: .whitespacesAndNewlines).count < 10 { e["description"] = "Description must be at least 10 characters" }
        let trimmedLink = link.trimmingCharacters(in: .whitespaces)
        if !trimmedLink.isEmpty && trimmedLink.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) == nil {
            e["link"] = "Enter a full link starting with https://"
        }
        errors = e
        if let first = e.values.first {
            alert = AlertMessage(title: "Please check the form", message: e["students"] ?? first)
            return
        }
        busy = true
        defer { busy = false }
        let day = Fmt.date(achievedOn, "yyyy-MM-dd")
        let body = JSONValue.obj([
            "title": .string(title.trimmingCharacters(in: .whitespaces)),
            "description": .string(description.trimmingCharacters(in: .whitespacesAndNewlines)),
            "category": .string(category), "level": .string(level), "position": .string(position),
            "eventName": .string(eventName.trimmingCharacters(in: .whitespaces)), "organizer": .string(organizer.trimmingCharacters(in: .whitespaces)),
            "achievedOn": .string(day), "externalLink": trimmedLink.isEmpty ? nil : .string(trimmedLink),
            "students": .array(students.compactMap(\.id).map { .string($0) }), "images": .array(images),
        ])
        let endpoint = existing.flatMap(\.id).map { API.updateAchievement(id: $0, body) } ?? API.createAchievement(body)
        switch await app.perform(endpoint) {
        case .success: dismiss()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not save", message: f.message) }
        }
    }
}
