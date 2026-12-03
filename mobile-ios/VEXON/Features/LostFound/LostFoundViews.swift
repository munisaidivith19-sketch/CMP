import SwiftUI
import VEXONKit

// Lost & found (mobile-kotlin screens/LostFound.kt): browse open reports, report an
// item with an optional photo, see possible matches. Matches are suggestions only —
// staff verify ownership before any handover.

private struct ItemIcon: View {
    let type: String?
    var size: CGFloat = 72

    var body: some View {
        let lost = type == "lost"
        Image(systemName: "shippingbox.fill")
            .font(.system(size: size * 0.38))
            .foregroundStyle(lost ? Theme.danger : Theme.info)
            .frame(width: size, height: size)
            .background((lost ? Theme.danger : Theme.info).opacity(0.12), in: RoundedRectangle(cornerRadius: size * 0.25, style: .continuous))
            .accessibilityHidden(true)
    }
}

private struct ItemPhoto: View {
    let item: JSONValue
    var size: CGFloat = 72
    @Environment(AppModel.self) private var app

    var body: some View {
        if let url = app.assetURL(item["photo"].text) {
            AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.1) }
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: size * 0.25, style: .continuous))
                .accessibilityHidden(true)
        } else {
            ItemIcon(type: item["type"].str, size: size)
        }
    }
}

struct LostFoundView: View {
    @Environment(AppModel.self) private var app
    @State private var tab = "all"
    @State private var search = ""
    @State private var state: LoadState<JSONValue> = .idle

    var body: some View {
        let summary = state.value?["summary"] ?? .null
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.m) {
                Text("Matches are suggestions — staff verify ownership.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                SegmentedChoice(options: [
                    (value: "all", label: "All"),
                    (value: "lost", label: summary["lostOpen"].int.map { "Lost (\($0))" } ?? "Lost"),
                    (value: "found", label: summary["foundOpen"].int.map { "Found (\($0))" } ?? "Found"),
                    (value: "mine", label: "Mine"),
                ], selection: $tab)
                JSONStateView(state: state, retry: load) { data in
                    let items = data["items"].list
                    if items.isEmpty {
                        EmptyCard(systemImage: "shippingbox", title: "Nothing here", message: "Lost something? Report it and we’ll look for possible matches.")
                    }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                        NavigationLink(value: AppRoute("/lost-found/\(item.id ?? "")")) { row(item) }.buttonStyle(.pressable)
                    }
                }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Lost & found")
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search items or places")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink(value: AppRoute("/lost-found/new")) { Label("Report", systemImage: "plus") }
            }
        }
        .refreshable { await load() }
        .task(id: "\(tab)|\(search)") {
            if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .task { for await e in app.realtime.events() where e.name == "lostfound:updated" { await load() } }
    }

    private func row(_ item: JSONValue) -> some View {
        let lost = item["type"].str == "lost"
        return HStack(alignment: .top, spacing: 12) {
            ItemPhoto(item: item)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text((item["type"].str ?? "").uppercased()).font(.caption2.weight(.bold)).foregroundStyle(lost ? Theme.danger : Theme.info)
                    StatusBadge(status: item["status"].str)
                }
                Text(item["itemName"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Label("\(item["location"].str ?? "") · \(Fmt.dateTime(item["dateTime"]))", systemImage: "mappin")
                    .font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                Text("\(Fmt.label(item["category"].str)) · \(item["isMine"].bool ? "you" : (item["reporter"]["name"].str ?? "")) · \(Fmt.timeAgo(item["createdAt"]))")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 0)
        }
        .glassCard()
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        if state.value == nil { state = .loading }
        var query: [String: String?] = ["limit": "30", "status": "open", "search": search.isEmpty ? nil : search]
        if tab == "lost" || tab == "found" { query["type"] = tab }
        if tab == "mine" { query["mine"] = "true"; query["status"] = nil }
        state = await app.fetch(API.lostFound(query), keeping: state)
    }
}

struct LostFoundItemView: View {
    let id: String
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<JSONValue> = .idle
    @State private var matches: LoadState<JSONValue> = .idle
    @State private var alert: AlertMessage?
    @State private var confirm: ConfirmPrompt?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.l) {
                JSONStateView(state: state, retry: load) { item in content(item) }
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle(state.value?["itemName"].str ?? "Item")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .dialogs(alert: $alert, confirm: $confirm)
    }

    @ViewBuilder private func content(_ item: JSONValue) -> some View {
        let resolved = ["returned", "closed"].contains(item["status"].str ?? "")
        if let url = app.assetURL(item["photo"].text) {
            AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Theme.primary.opacity(0.1) }
                .frame(maxWidth: .infinity).frame(height: 220)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.xLarge, style: .continuous))
                .accessibilityHidden(true)
        }
        VStack(alignment: .leading, spacing: 8) {
            Text(item["itemName"].str ?? "").font(.title3.bold())
            Text("\(Fmt.label(item["type"].str)) · \(Fmt.label(item["category"].str))").font(.caption).foregroundStyle(Theme.textSecondary)
            StatusBadge(status: item["status"].str)
            if let d = item["description"].text { Text(d).font(.subheadline) }
            Label(item["location"].str ?? "", systemImage: "mappin").font(.footnote)
            Text("When: \(Fmt.dateTime(item["dateTime"]))").font(.footnote).foregroundStyle(Theme.textSecondary)
            if let a = item["additionalDetails"].text { Text(a).font(.footnote) }
            if let r = item["resolutionNote"].text { Text("Resolution: \(r)").font(.footnote) }
            let matched = item["matchedWith"]
            if matched.id != nil, !matched["itemName"].isNull {
                NavigationLink(value: AppRoute("/lost-found/\(matched.id ?? "")")) {
                    Callout(text: "Linked \(item["status"].str == "returned" ? "and returned" : "as a possible match"): \(matched["itemName"].str ?? "")",
                            systemImage: "link", color: Theme.warning)
                }
                .buttonStyle(.plain)
            }
        }
        .card()
        HStack(spacing: 12) {
            AvatarView(name: item["reporter"]["name"].str, url: app.assetURL(item["reporter"]["avatar"].str), size: 42)
            VStack(alignment: .leading, spacing: 2) {
                Text(item["isMine"].bool ? "You" : (item["reporter"]["name"].str ?? "")).font(.subheadline.weight(.semibold))
                Text("Reported \(Fmt.timeAgo(item["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                if let email = item["reporter"]["email"].text { Text(email).font(.caption).foregroundStyle(Theme.textSecondary) }
            }
            Spacer(minLength: 0)
        }
        .glassCard()
        if item["isMine"].bool && !resolved {
            Button("Close my report") {
                confirm = ConfirmPrompt(title: "Close this report?", message: "Use this when you no longer need help.", confirm: "Close") {
                    Task { await close() }
                }
            }
            .buttonStyle(.secondaryGlass)
            .disabled(busy)
        }
        if (item["isMine"].bool || item["canManage"].bool) && !resolved {
            SectionHeader(title: "Possible matches")
            Callout(text: "Possible matches are automatic suggestions, not proof of ownership. Staff verify before any handover.", systemImage: "info.circle")
            switch matches {
            case .idle, .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let e): Text(e.userMessage).font(.footnote).foregroundStyle(Theme.textSecondary)
            case .loaded(let list):
                if list.list.isEmpty { Text("No similar reports yet.").font(.footnote).foregroundStyle(Theme.textSecondary).frame(maxWidth: .infinity) }
                ForEach(Array(list.list.enumerated()), id: \.offset) { _, m in
                    NavigationLink(value: AppRoute("/lost-found/\(m.id ?? "")")) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(m["itemName"].str ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                            Text("\(m["location"].str ?? "") · \(Fmt.dateTime(m["dateTime"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                            HStack(spacing: 4) {
                                ForEach(m["matchReasons"].strings, id: \.self) { StatusPill(text: $0, color: Theme.textSecondary) }
                            }
                        }
                        .glassCard()
                    }
                    .buttonStyle(.pressable)
                }
            }
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        state = await app.fetch(API.lostFoundItem(id: id), keeping: state)
        if let item = state.value, item["isMine"].bool || item["canManage"].bool {
            matches = await app.fetch(API.lostFoundMatches(id: id), keeping: matches)
        }
    }

    private func close() async {
        busy = true
        defer { busy = false }
        switch await app.perform(API.closeLostFound(id: id)) {
        case .success: await load()
        case .failure(let f): if !f.isCancelled { alert = AlertMessage(title: "Could not close", message: f.message) }
        }
    }
}

struct ReportItemView: View {
    @Environment(AppModel.self) private var app
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var type = "lost"
    @State private var itemName = ""
    @State private var category = "electronics"
    @State private var location = ""
    @State private var description = ""
    @State private var whenAt = Date()
    @State private var contact = "email"
    @State private var photo: JSONValue?
    @State private var uploading = false
    @State private var errors: [String: String] = [:]
    @State private var busy = false
    @State private var alert: AlertMessage?

    private static let categories = ["electronics", "documents", "clothing", "accessories", "books", "keys", "wallet", "bag", "sports", "other"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Your contact details are shared only with staff.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                VStack(alignment: .leading, spacing: 14) {
                    Picker("Type", selection: $type) {
                        Text("I lost something").tag("lost")
                        Text("I found something").tag("found")
                    }
                    .pickerStyle(.segmented)
                    FormField(label: "Item", text: $itemName, placeholder: "e.g. Black HP laptop charger", error: errors["itemName"], maxLength: 120)
                    Picker("Category", selection: $category) {
                        ForEach(Self.categories, id: \.self) { Text(Fmt.label($0)).tag($0) }
                    }
                    .pickerStyle(.menu)
                    FormField(label: type == "lost" ? "Last seen at" : "Found at", text: $location, placeholder: "e.g. Library, 2nd floor",
                              error: errors["location"], maxLength: 200)
                    DatePicker("When", selection: $whenAt, in: ...Date())
                    FormField(label: "Description", text: $description, placeholder: "Colour, brand, marks…", multiline: true, maxLength: 1000)
                    Picker("How staff can reach you", selection: $contact) {
                        Text("Email").tag("email")
                        Text("Phone").tag("phone")
                        Text("In person").tag("in_person")
                    }
                    .pickerStyle(.menu)
                    AttachmentField(label: "Photo", kind: .photo, value: $photo, uploading: $uploading)
                    Text("JPG, PNG, WEBP or GIF · max 5 MB").font(.caption).foregroundStyle(Theme.textSecondary)
                    Button { Task { await submit() } } label: {
                        if busy { ProgressView().tint(.white) } else { Text("Submit report") }
                    }
                    .buttonStyle(.primary)
                    .disabled(busy || uploading)
                }
                .card()
            }
            .padding()
        }
        .screenBackground()
        .navigationTitle("Report an item")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .dialogs(alert: $alert)
    }

    private func submit() async {
        var e: [String: String] = [:]
        if itemName.trimmingCharacters(in: .whitespaces).count < 2 { e["itemName"] = "What is the item?" }
        if location.trimmingCharacters(in: .whitespaces).count < 2 { e["location"] = "Where was it lost or found?" }
        errors = e
        guard e.isEmpty else { return }
        busy = true
        defer { busy = false }
        let trimmed = description.trimmingCharacters(in: .whitespacesAndNewlines)
        let body = JSONValue.obj([
            "type": .string(type), "itemName": .string(itemName.trimmingCharacters(in: .whitespaces)), "category": .string(category),
            "location": .string(location.trimmingCharacters(in: .whitespaces)), "description": trimmed.isEmpty ? nil : .string(trimmed),
            "dateTime": .string(VEXONJSON.formatISO(min(whenAt, Date()))), "contactMethod": .string(contact),
            "photo": photo?["url"].str.map { .string($0) },
        ])
        switch await app.perform(API.reportLostFound(body)) {
        case .success(let item):
            dismiss()
            if let id = item.id { nav.push("/lost-found/\(id)") }
        case .failure(let f):
            if !f.isCancelled { alert = AlertMessage(title: "Could not submit", message: f.message) }
        }
    }
}
