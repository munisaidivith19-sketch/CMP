import SwiftUI
import VEXONKit

/// A readable quote travels inside the existing message content, including when
/// encrypted. Older clients can display it without needing a new server schema.
struct ChatReplyQuote: Equatable {
    let author: String
    let text: String

    func message(body: String) -> String {
        let lines = text.components(separatedBy: "\n").map { "> " + $0 }.joined(separator: "\n")
        return "> **" + author + "**\n" + lines + "\n\n" + body
    }

    static func split(_ message: String) -> (quote: ChatReplyQuote?, body: String) {
        let lines = message.components(separatedBy: "\n")
        guard let first = lines.first, first.hasPrefix("> **"), first.hasSuffix("**"),
              let separator = lines.firstIndex(of: ""), separator >= 2,
              separator + 1 < lines.count,
              lines[1..<separator].allSatisfy({ $0.hasPrefix("> ") }) else { return (nil, message) }
        let author = String(first.dropFirst(4).dropLast(2))
        guard !author.isEmpty else { return (nil, message) }
        return (ChatReplyQuote(author: author,
                    text: lines[1..<separator].map { String($0.dropFirst(2)) }.joined(separator: "\n")),
                lines[(separator + 1)...].joined(separator: "\n"))
    }
}

/// Message history for one conversation, with live updates.
///
/// Joins the `chat:<id>` socket room only after the server checks membership
/// (`chat:join` ack); the room is re-joined after every reconnect and left
/// when the screen closes.
@MainActor
@Observable
final class ChatThreadModel {
    let conversationId: String
    private(set) var messages: [ChatMessage] = []
    private(set) var state: LoadState<Void> = .idle
    private(set) var hasOlder = false
    private(set) var loadingOlder = false
    private(set) var sending = false
    var draft = ""
    private(set) var replyQuote: ChatReplyQuote?

    func reply(to message: ChatMessage, author: String) -> Bool {
        guard message.deletedAt == nil, !sending else { return false }
        let content = text(of: message)
        guard ![ChatE2E.pending, ChatE2E.failed, ChatE2E.noKey].contains(content) else { return false }
        let cleanAuthor = author.replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "\r", with: " ")
        let body = ChatReplyQuote.split(content).body
        replyQuote = ChatReplyQuote(author: String(cleanAuthor.prefix(80)),
                                   text: String((body.isEmpty ? "Attachment" : body).prefix(500)))
        return true
    }

    func cancelReply() { replyQuote = nil }

    var outgoingMessage: NewChatMessage? {
        guard let message = NewChatMessage.validated(draft) else { return nil }
        return NewChatMessage.validated(replyQuote?.message(body: message.body) ?? message.body)
    }
    var sendError: String?
    /// Readable text of end-to-end encrypted messages, by message id (opened on this iPhone).
    private(set) var opened: [String: String] = [:]
    @ObservationIgnored private var e2e: ChatE2E?
    @ObservationIgnored private var userId: String?

    init(conversationId: String) { self.conversationId = conversationId }

    func configure(e2e: ChatE2E, userId: String?) {
        self.e2e = e2e
        self.userId = userId
    }

    /// The text to show: the opened end-to-end text, else the body.
    func text(of message: ChatMessage) -> String {
        guard let env = message.e2e else { return message.body ?? "" }
        return opened[message.id] ?? userId.flatMap { e2e?.cached(env, conversationId: conversationId, userId: $0) } ?? ChatE2E.pending
    }

    /// Decrypt any end-to-end encrypted messages not opened yet.
    private func reveal() async {
        guard let e2e, let userId else { return }
        for m in messages where m.e2e != nil && opened[m.id] == nil {
            guard let env = m.e2e else { continue }
            opened[m.id] = await e2e.open(conversationId: conversationId, envelope: env, userId: userId)
        }
    }

    func loadLatest(client: APIClient) async {
        if messages.isEmpty { state = .loading }
        do {
            let page = try await client.send(API.messages(conversationId: conversationId))
            merge(page.messages)
            hasOlder = page.pagination.hasMore
            state = .loaded(())
            await reveal()
            _ = try? await client.send(API.markConversationRead(id: conversationId))
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled, messages.isEmpty { state = .failed(e) }
        }
    }

    func loadOlder(client: APIClient) async {
        guard hasOlder, !loadingOlder, let oldest = messages.first?.createdAt else { return }
        loadingOlder = true
        defer { loadingOlder = false }
        if let page = try? await client.send(API.messages(conversationId: conversationId, before: oldest)) {
            merge(page.messages)
            hasOlder = page.pagination.hasMore
            await reveal()
        }
    }

    /// Insert or replace by id, keep chronological order — safe against the same
    /// message arriving via both the socket and a refetch.
    func merge(_ incoming: [ChatMessage]) {
        var byId = Dictionary(messages.map { ($0.id, $0) }, uniquingKeysWith: { _, new in new })
        for m in incoming {
            if let previous = byId[m.id], previous.e2e != m.e2e || previous.deletedAt != m.deletedAt {
                opened[m.id] = nil
            }
            byId[m.id] = m
        }
        // Ties (same timestamp) are broken by id, so the order never flips between merges.
        messages = byId.values.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
    }

    /// People typing in this conversation right now (`chat:typing`), by user id.
    private(set) var typing: Set<String> = []

    func handle(_ event: RealtimeEvent, client: APIClient? = nil) async {
        if event.name == "chat:typing", let p = event.decode(JSONValue.self), p["conversationId"].str == conversationId,
           let who = p["userId"].str, who != userId {
            if p["isTyping"].bool { typing.insert(who) } else { typing.remove(who) }
            return
        }
        if event.name == "chat:messageDeleted", let client, event.decode(JSONValue.self)?["conversationId"].str == conversationId {
            await loadLatest(client: client)
            return
        }
        guard event.name == "chat:message", let e = event.decode(ChatMessageEvent.self), e.conversationId == conversationId else { return }
        typing.remove(e.message.sender.id)
        merge([e.message])
        await reveal()
    }

    /// Delete one of my messages (the server keeps a "deleted" placeholder).
    func delete(_ message: ChatMessage, client: APIClient) async -> String? {
        do {
            _ = try await client.send(API.deleteChatMessage(conversationId: conversationId, messageId: message.id))
            await loadLatest(client: client)
            return nil
        } catch {
            let e = APIError.wrap(error)
            return e == .cancelled ? nil : e.userMessage
        }
    }

    func send(client: APIClient) async {
        guard !sending, let message = outgoingMessage else { return }
        sending = true
        sendError = nil
        defer { sending = false }
        do {
            if let e2e, let userId {
                // End-to-end encrypted when every participant has a device (as on web and Android).
                try await e2e.send(conversationId: conversationId, text: message.body, userId: userId)
            } else {
                _ = try await client.send(API.sendMessage(conversationId: conversationId, message))
            }
            draft = ""
            replyQuote = nil
            await loadLatest(client: client)
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { sendError = e.userMessage } // draft kept so nothing is lost
        }
    }
}

struct ChatThreadView: View {
    let conversation: Conversation
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: ChatThreadModel
    @FocusState private var composerFocused: Bool
    @State private var deleteError: String?
    @State private var typingSent = false
    @State private var typingStop: Task<Void, Never>?

    init(conversation: Conversation) {
        self.conversation = conversation
        _model = State(initialValue: ChatThreadModel(conversationId: conversation.id))
    }

    var body: some View {
        LoadStateView(state: model.state, retry: { await model.loadLatest(client: app.client) }) { _ in
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 10) {
                        if model.hasOlder {
                            Button {
                                Task { await model.loadOlder(client: app.client) }
                            } label: {
                                Text(model.loadingOlder ? "Loading…" : "Load earlier messages")
                                    .font(.footnote.weight(.semibold))
                                    .padding(.horizontal, 14)
                                    .frame(minHeight: 44)
                                    .frosted(in: Capsule())
                            }
                            .buttonStyle(.pressable)
                            .disabled(model.loadingOlder)
                        }
                        ForEach(model.messages) { message in
                            MessageBubble(message: message, text: model.text(of: message), mine: message.sender.id == app.user?.id, showSender: conversation.type != "private")
                                .simultaneousGesture(
                                    DragGesture(minimumDistance: 30)
                                        .onEnded { value in
                                            if value.translation.width > 65, abs(value.translation.height) < 30 {
                                                selectReply(message)
                                            }
                                        }
                                )
                                .accessibilityAction(named: Text("Reply")) { selectReply(message) }
                                .contextMenu {
                                    if message.deletedAt == nil {
                                        Button("Reply", systemImage: "arrowshape.turn.up.left") {
                                            selectReply(message)
                                        }
                                    }
                                    if message.sender.id == app.user?.id, message.deletedAt == nil {
                                        Button("Delete", systemImage: "trash", role: .destructive) {
                                            Task { deleteError = await model.delete(message, client: app.client) }
                                        }
                                    }
                                }
                                .id(message.id)
                                .transition(.opacity.combined(with: .scale(scale: 0.92, anchor: message.sender.id == app.user?.id ? .bottomTrailing : .bottomLeading)))
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .animation(reduceMotion ? Motion.reduced : Motion.smooth, value: model.messages.last?.id)
                }
                // Open on the newest message and stay there as the keyboard and new messages arrive.
                .defaultScrollAnchor(.bottom)
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: model.messages.last?.id) { _, last in
                    if let last { withAnimation(reduceMotion ? Motion.reduced : Motion.smooth) { proxy.scrollTo(last, anchor: .bottom) } }
                }
            }
        }
        // The composer is an inset, not an overlay: the last message always rests above it.
        .safeAreaInset(edge: .bottom, spacing: 0) { composer }
        .screenBackground()
        .navigationTitle(conversation.title(myId: app.user?.id))
        .navigationBarTitleDisplayMode(.inline)
        .alert("Could not delete", isPresented: Binding(get: { deleteError != nil }, set: { if !$0 { deleteError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(deleteError ?? "") }
        .task {
            model.configure(e2e: app.chatE2E, userId: app.user?.id)
            await model.loadLatest(client: app.client)
        }
        .onAppear { app.openConversationId = conversation.id }
        .onDisappear { if app.openConversationId == conversation.id { app.openConversationId = nil } }
        .task { await live() }
    }

    private func selectReply(_ message: ChatMessage) {
        let author = message.sender.value?.name
            ?? conversation.participants.first(where: { $0.id == message.sender.id })?.name
            ?? (message.sender.id == app.user?.id ? app.user?.name : nil)
            ?? "Message"
        if model.reply(to: message, author: author) { composerFocused = true }
    }

    private var canSend: Bool { !model.sending && model.outgoingMessage != nil }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let quote = model.replyQuote {
                HStack(alignment: .top, spacing: 4) {
                    ChatReplyPreview(quote: quote, outgoing: false)
                    Button {
                        model.cancelReply()
                    } label: {
                        Image(systemName: "xmark").font(.footnote.weight(.semibold))
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Cancel reply")
                    .disabled(model.sending)
                }
                .padding(.leading, 8)
                .padding(.top, 8)
            }
            if let error = model.sendError {
                Text(error).font(.caption).foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 8)
            }
            if !model.typing.isEmpty {
                Text(conversation.type == "private" ? "typing…" : "\(model.typing.count == 1 ? "Someone is" : "\(model.typing.count) people are") typing…")
                    .font(.caption).foregroundStyle(Theme.primary)
                    .padding(.horizontal, 8)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            HStack(alignment: .bottom, spacing: 6) {
                TextField("Message", text: $model.draft, axis: .vertical)
                    .focused($composerFocused)
                    .onChange(of: model.draft) { _, text in typed(text) }
                    .lineLimit(1...5)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 11)
                    .accessibilityIdentifier("chat.input")
                Button {
                    stopTyping()
                    Task { await model.send(client: app.client) }
                } label: {
                    Group {
                        if model.sending {
                            ProgressView().tint(.white)
                        } else {
                            Image(systemName: "arrow.up").font(.body.weight(.bold)).foregroundStyle(.white)
                        }
                    }
                    .frame(width: 36, height: 36)
                    .background(Theme.heroGradient, in: Circle())
                    .opacity(canSend || model.sending ? 1 : 0.4)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.pressable)
                .disabled(!canSend)
                .animation(Motion.snappy, value: canSend)
                .accessibilityLabel("Send")
            }
        }
        .padding(.leading, 4)
        .glass(cornerRadius: 24)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    /// Room membership for this screen's lifetime; re-joined after every reconnect.
    private func live() async {
        let realtime = app.realtime
        let id = conversation.id
        if realtime.isConnected { _ = await realtime.emitWithAck("chat:join", id) }
        for await event in realtime.events() {
            if event.name == "connect" {
                _ = await realtime.emitWithAck("chat:join", id)
                await model.loadLatest(client: app.client) // catch up on anything missed while offline
            } else {
                await model.handle(event, client: app.client)
            }
        }
        stopTyping()
        realtime.emit("chat:leave", id)
    }

    // Typing indicator for the others: "typing" while I type, cleared 2.5 s after the last key.
    private func typed(_ text: String) {
        if !typingSent && !text.trimmingCharacters(in: .whitespaces).isEmpty {
            app.realtime.emit("chat:typing", object: ["conversationId": conversation.id, "isTyping": true])
            typingSent = true
        }
        typingStop?.cancel()
        typingStop = Task {
            try? await Task.sleep(for: .seconds(2.5))
            if !Task.isCancelled { stopTyping() }
        }
    }

    private func stopTyping() {
        typingStop?.cancel()
        if typingSent { app.realtime.emit("chat:typing", object: ["conversationId": conversation.id, "isTyping": false]) }
        typingSent = false
    }
}

private struct ChatReplyPreview: View {
    let quote: ChatReplyQuote
    let outgoing: Bool

    var body: some View {
        HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 2)
                .fill(outgoing ? Color.white : Theme.primary)
                .frame(width: 3)
            VStack(alignment: .leading, spacing: 3) {
                Text(quote.author).font(.caption.weight(.semibold))
                    .foregroundStyle(outgoing ? Color.white : Theme.primary)
                    .lineLimit(1)
                Text(quote.text).font(.subheadline)
                    .foregroundStyle(outgoing ? Color.white.opacity(0.9) : Color.primary)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(8)
        .background(outgoing ? Color.black.opacity(0.14) : Theme.primary.opacity(0.08),
                    in: RoundedRectangle(cornerRadius: 8))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Replying to " + quote.author + ": " + quote.text)
    }
}

private struct MessageBubble: View {
    let message: ChatMessage
    /// Readable text (end-to-end encrypted messages are opened on this iPhone).
    let text: String
    let mine: Bool
    let showSender: Bool

    /// Rounded, with a tighter corner on the sender's side.
    private var shape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: 18,
            bottomLeadingRadius: mine ? 18 : 6,
            bottomTrailingRadius: mine ? 6 : 18,
            topTrailingRadius: 18,
            style: .continuous
        )
    }

    var body: some View {
        HStack {
            if mine { Spacer(minLength: 40) }
            VStack(alignment: mine ? .trailing : .leading, spacing: 2) {
                if showSender, !mine, let name = message.sender.value?.name {
                    Text(name).font(.caption2.weight(.semibold)).foregroundStyle(Theme.primary)
                }
                bubble
                if message.attachment?.url != nil {
                    Label("Attachment — open on the web app", systemImage: "paperclip").font(.caption2).foregroundStyle(.secondary)
                }
                Text(message.createdAt.formatted(date: .omitted, time: .shortened))
                    .font(.caption2).foregroundStyle(.secondary)
            }
            if !mine { Spacer(minLength: 40) }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var bubble: some View {
        let content = ChatReplyQuote.split(text)
        let label = VStack(alignment: .leading, spacing: 6) {
            if message.deletedAt == nil, let quote = content.quote {
                ChatReplyPreview(quote: quote, outgoing: mine)
            }
            Text(message.deletedAt != nil ? "This message was deleted" : content.body)
                .italic(message.deletedAt != nil)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        if mine {
            label
                .foregroundStyle(.white)
                .background(Theme.heroGradient, in: shape)
        } else {
            label
                .foregroundStyle(Color.primary)
                .frosted(in: shape)
        }
    }
}
