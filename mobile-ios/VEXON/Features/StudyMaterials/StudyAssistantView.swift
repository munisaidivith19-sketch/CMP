import SwiftUI
import VEXONKit

/// One line of the Study Assistant conversation.
struct AssistantMessage: Identifiable, Equatable {
    let id: String
    let role: String // "user" | "assistant"
    var content: String = ""
    var pending = false
    var error: String?
    var retry: String?
    var notices: [String] = []
    var sources: [JSONValue] = []

    init(id: String, role: String, content: String = "", pending: Bool = false, error: String? = nil, retry: String? = nil) {
        self.id = id
        self.role = role
        self.content = content
        self.pending = pending
        self.error = error
        self.retry = retry
    }

    /// A message saved on the server (`{ _id, role, content, notices, sources }`).
    init(_ json: JSONValue, fallbackId: String) {
        id = json.id ?? fallbackId
        role = json["role"].str ?? "assistant"
        content = json["content"].str ?? ""
        notices = json["notices"].strings
        sources = json["sources"].list
    }
}

/// The JNN Study Assistant chat (web components/StudyAssistant.jsx): same backend,
/// same streamed answers, sources and conversation memory. Which materials a student
/// may use, and the rate limits, are decided by the server.
@MainActor
@Observable
final class StudyAssistantModel {
    static let maxLength = 4000 // mirrors the backend default; the server is the real limit
    static let suggestions = ["Explain a difficult topic", "Summarize a concept", "Analyze my study material", "Find additional resources", "Research a technical topic"]

    private(set) var messages: [AssistantMessage] = []
    private(set) var conversationId: String?
    private(set) var busy = false
    private(set) var restoring = false
    var input = ""
    var webSearch = true

    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private let userId: String

    init(userId: String) {
        self.userId = userId
        conversationId = UserDefaults.standard.string(forKey: Self.storageKey(userId))
    }

    /// Only the conversation id is kept on the phone (per account), as the web keeps it in the browser.
    private static func storageKey(_ userId: String) -> String { "jnn-assistant:conversation:\(userId)" }

    private func store(_ id: String?) {
        conversationId = id
        UserDefaults.standard.set(id, forKey: Self.storageKey(userId))
    }

    /// Restore the last conversation.
    func restore(client: APIClient) async {
        guard let id = conversationId, messages.isEmpty else { return }
        restoring = true
        defer { restoring = false }
        do {
            let c = try await client.send(API.assistantConversation(id: id))
            messages = c["messages"].list.enumerated().map { AssistantMessage($1, fallbackId: "m-\($0)") }
        } catch {
            if APIError.wrap(error) != .cancelled { store(nil) }
        }
    }

    var tooLong: Bool { input.count > Self.maxLength }

    func send(_ text: String, client: APIClient) {
        let question = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty, !busy, question.count <= Self.maxLength else { return }
        busy = true
        input = ""
        let pendingId = "pending-\(UUID().uuidString)"
        messages.removeAll { $0.error != nil }
        messages.append(AssistantMessage(id: "u-\(pendingId)", role: "user", content: question))
        messages.append(AssistantMessage(id: pendingId, role: "assistant", pending: true))
        let body = API.studyAssistantChatBody(conversationId: conversationId, message: question, useWebSearch: webSearch)
        task = Task {
            defer { busy = false; task = nil }
            var final: JSONValue?
            do {
                for try await event in client.streamEvents(path: API.studyAssistantChatPath, body: body) {
                    let data = event.json
                    switch event.event {
                    case "delta":
                        if let t = data["text"].str, let i = messages.firstIndex(where: { $0.id == pendingId }) { messages[i].content += t }
                    case "done":
                        final = data
                    case "error":
                        throw AssistantFailure(message: data["message"].str ?? "Something went wrong.", status: data["status"].int)
                    default:
                        break
                    }
                }
                // Connection dropped before the server confirmed the saved answer.
                guard let final else { throw AssistantFailure(message: "The connection was interrupted. Please try again.", status: 0) }
                // Swap the streamed draft for the saved message (final text + verified sources).
                if let i = messages.firstIndex(where: { $0.id == pendingId }) {
                    messages[i] = AssistantMessage(final["message"], fallbackId: pendingId)
                }
                if let id = final["conversationId"].str { store(id) }
            } catch {
                if Task.isCancelled || APIError.wrap(error) == .cancelled, !(error is AssistantFailure) { return }
                let failure = error as? AssistantFailure
                let message = failure?.message ?? (error as? APIError)?.userMessage ?? "The Study Assistant is unavailable right now. Please try again."
                // Drop the half-written draft and the unsent question; offer a retry instead.
                messages.removeAll { $0.id == pendingId || $0.id == "u-\(pendingId)" }
                messages.append(AssistantMessage(id: "err-\(pendingId)", role: "assistant", error: message, retry: question))
                let status = failure?.status ?? (error as? APIError)?.status
                if status == 404 { store(nil) }
            }
        }
    }

    func clear(client: APIClient) async {
        task?.cancel()
        let id = conversationId
        messages = []
        store(nil)
        if let id { _ = try? await client.send(API.deleteAssistantConversation(id: id)) }
    }

    func stop() { task?.cancel() }
}

private struct AssistantFailure: Error {
    let message: String
    let status: Int?
}

struct StudyAssistantView: View {
    let model: StudyAssistantModel
    let downloader: MaterialDownloader
    let onOpenFile: (URL) -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @FocusState private var focused: Bool

    var body: some View {
        @Bindable var model = model
        VStack(spacing: 0) {
            header
            Divider().opacity(0.5)
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        if model.restoring && model.messages.isEmpty {
                            ProgressView().frame(maxWidth: .infinity, minHeight: 200)
                        } else if model.messages.isEmpty {
                            welcome
                        } else {
                            ForEach(model.messages) { m in
                                bubble(m).id(m.id)
                            }
                        }
                    }
                    .padding(16)
                }
                .defaultScrollAnchor(.bottom)
                .scrollDismissesKeyboard(.interactively)
                // Keep the newest content in view while streaming.
                .onChange(of: model.messages.last?.content) { _, _ in
                    if let last = model.messages.last?.id { proxy.scrollTo(last, anchor: .bottom) }
                }
            }
            composer
        }
        .frosted(cornerRadius: Theme.Radius.xLarge)
        .task { await model.restore(client: app.client) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("JNN Study Assistant")
    }

    // MARK: Header

    private var header: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("JNN Study Assistant").font(.headline).foregroundStyle(Theme.textPrimary)
                Text("Ask questions, explore study resources, and learn with AI.").font(.caption).foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 0)
            Button { model.webSearch.toggle() } label: {
                Label("Web", systemImage: "globe").font(.caption.weight(.bold))
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .foregroundStyle(model.webSearch ? Theme.onPrimary : Theme.textSecondary)
                    .background(model.webSearch ? AnyShapeStyle(Theme.primaryFill) : AnyShapeStyle(Color.primary.opacity(0.06)), in: Capsule())
            }
            .buttonStyle(.pressable)
            .accessibilityLabel("Web research")
            .accessibilityValue(model.webSearch ? "On" : "Off")
            .accessibilityHint(model.webSearch ? "The assistant may search the web when useful" : "Answers use JNN materials and general knowledge")
            Button { Task { await model.clear(client: app.client) } } label: {
                Image(systemName: "trash").frame(width: 36, height: 36)
            }
            .foregroundStyle(Theme.textSecondary)
            .disabled(model.messages.isEmpty && model.conversationId == nil)
            .accessibilityLabel("Clear conversation")
        }
        .padding(14)
    }

    // MARK: Conversation

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("👋 Hi! I'm JNN Study Assistant.").font(.headline)
            Text("Ask me to:").font(.subheadline).foregroundStyle(Theme.textSecondary)
            FlowChips(items: StudyAssistantModel.suggestions) { s in
                model.input = "\(s): "
                focused = true
            }
        }
        .padding(.top, 24)
    }

    @ViewBuilder private func bubble(_ m: AssistantMessage) -> some View {
        if m.role == "user" {
            HStack {
                Spacer(minLength: 40)
                Text(m.content)
                    .foregroundStyle(Theme.onPrimary)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Theme.primaryFill, in: UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: 20, bottomTrailingRadius: 6, topTrailingRadius: 20, style: .continuous))
                    .textSelection(.enabled)
            }
        } else if let error = m.error {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                Text(error).frame(maxWidth: .infinity, alignment: .leading)
                if let retry = m.retry, !model.busy {
                    Button { model.send(retry, client: app.client) } label: { Label("Retry", systemImage: "arrow.counterclockwise") }
                        .font(.footnote.weight(.bold))
                }
            }
            .font(.footnote)
            .foregroundStyle(Theme.danger)
            .padding(12)
            .background(Theme.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
            .accessibilityElement(children: .combine)
        } else {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "sparkles").font(.footnote.weight(.bold)).foregroundStyle(Theme.onPrimary)
                    .frame(width: 28, height: 28).background(Theme.primaryFill, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 8) {
                    if m.pending && m.content.isEmpty {
                        ThinkingDots()
                    } else {
                        MarkdownText(text: m.content + (m.pending ? " ▍" : ""))
                            .font(.subheadline)
                            .foregroundStyle(Theme.textPrimary)
                    }
                    ForEach(m.notices, id: \.self) { n in
                        Text(n).font(.caption.weight(.medium)).foregroundStyle(Theme.warning)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(Theme.warning.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.small, style: .continuous))
                    }
                    if !m.pending && !m.sources.isEmpty { sources(m.sources) }
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.04), in: UnevenRoundedRectangle(topLeadingRadius: 6, bottomLeadingRadius: 20, bottomTrailingRadius: 20, topTrailingRadius: 20, style: .continuous))
            }
            .accessibilityElement(children: .combine)
        }
    }

    // MARK: Sources

    private static let groups = [("study_material", "📚 JNN Study Materials"), ("web", "🌐 Web Research"), ("dataset", "📊 Datasets")]

    private func sources(_ list: [JSONValue]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("SOURCES").font(.caption2.weight(.bold)).tracking(0.8).foregroundStyle(Theme.textSecondary)
            ForEach(Self.groups, id: \.0) { type, label in
                let items = list.filter { $0["type"].str == type }
                if !items.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(label).font(.caption.weight(.bold))
                        ForEach(Array(items.enumerated()), id: \.offset) { _, s in sourceRow(s) }
                    }
                }
            }
        }
        .padding(10)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
    }

    @ViewBuilder private func sourceRow(_ s: JSONValue) -> some View {
        let title = "\(s["title"].str ?? "Source")\(s["page"].text.map { " — Page \($0)" } ?? "")"
        let publisher = s["publisher"].text.flatMap { $0 == s["title"].str ? nil : $0 }
        let url = safeURL(s["url"].str)
        Button {
            guard let url else { return }
            if s["type"].str == "study_material" {
                // Our own (signed) material files are downloaded to the phone like the list's.
                Task {
                    if let file = await downloader.file(id: "src-\(s["url"].str ?? title)", name: nil, title: s["title"].str ?? "Material", url: url, refresh: { nil }) {
                        onOpenFile(file)
                    }
                }
            } else {
                openURL(url)
            }
        } label: {
            HStack(alignment: .top, spacing: 6) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.caption.weight(.semibold)).lineLimit(1)
                    if let publisher { Text(publisher).font(.caption2).foregroundStyle(Theme.textSecondary).lineLimit(1) }
                }
                Spacer(minLength: 0)
                if url != nil { Image(systemName: "arrow.up.right.square").font(.caption2) }
            }
            .foregroundStyle(Theme.textPrimary)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(url == nil)
    }

    /// Our own uploads (resolved against the server in use) and real http(s) links only.
    private func safeURL(_ raw: String?) -> URL? {
        guard let raw, !raw.isEmpty else { return nil }
        if raw.lowercased().hasPrefix("http://") || raw.lowercased().hasPrefix("https://") { return URL(string: raw) }
        guard raw.hasPrefix("/uploads/") else { return nil }
        return ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: app.serverAddress)).assetURL(raw)
    }

    // MARK: Composer

    private var composer: some View {
        @Bindable var model = model
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .bottom, spacing: 8) {
                TextField("Ask JNN Study Assistant...", text: $model.input, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($focused)
                    .padding(.horizontal, 14).padding(.vertical, 11)
                    .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
                    .overlay {
                        if model.tooLong {
                            RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous).strokeBorder(Theme.danger, lineWidth: 1.5)
                        }
                    }
                    .accessibilityLabel("Ask JNN Study Assistant")
                    .accessibilityIdentifier("assistant.input")
                Button { model.send(model.input, client: app.client) } label: {
                    Group {
                        if model.busy { ProgressView().tint(.white) } else { Image(systemName: "paperplane.fill").font(.body.weight(.bold)) }
                    }
                    .foregroundStyle(Theme.onPrimary)
                    .frame(width: 44, height: 44)
                    .background(Theme.primaryFill, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
                    .opacity(model.busy || model.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.tooLong ? 0.5 : 1)
                }
                .buttonStyle(.pressable)
                .disabled(model.busy || model.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.tooLong)
                .accessibilityLabel("Send")
            }
            HStack {
                Text("AI can make mistakes — check important facts with your sources.")
                Spacer(minLength: 8)
                if Double(model.input.count) > Double(StudyAssistantModel.maxLength) * 0.8 {
                    Text("\(model.input.count)/\(StudyAssistantModel.maxLength)")
                        .fontWeight(model.tooLong ? .bold : .regular)
                        .foregroundStyle(model.tooLong ? Theme.danger : Theme.textSecondary)
                        .monospacedDigit()
                }
            }
            .font(.caption2)
            .foregroundStyle(Theme.textSecondary)
        }
        .padding(12)
    }
}

/// Three bouncing dots and "Thinking…" (a still label with Reduce Motion).
private struct ThinkingDots: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var on = false

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 4) {
                ForEach(0..<3, id: \.self) { i in
                    Circle().fill(Theme.primary).frame(width: 6, height: 6)
                        .offset(y: on && !reduceMotion ? -3 : 0)
                        .animation(reduceMotion ? nil : .easeInOut(duration: 0.4).repeatForever().delay(Double(i) * 0.15), value: on)
                }
            }
            Text("Thinking…").font(.caption.weight(.semibold)).foregroundStyle(Theme.textSecondary)
        }
        .onAppear { on = true }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Thinking")
    }
}

/// Suggestion chips that wrap onto several lines.
private struct FlowChips: View {
    let items: [String]
    let onTap: (String) -> Void

    var body: some View {
        WrapLayout(spacing: 8) {
            ForEach(items, id: \.self) { s in
                Button { onTap(s) } label: {
                    Text("• \(s)").font(.footnote.weight(.semibold)).foregroundStyle(Theme.primary)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Theme.primary.opacity(0.10), in: Capsule())
                }
                .buttonStyle(.pressable)
            }
        }
    }
}

/// Lays children out left to right, wrapping to a new line when the row is full.
private struct WrapLayout: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { y += row + spacing; x = 0; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX && x + s.width > bounds.maxX { y += row + spacing; x = bounds.minX; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}
