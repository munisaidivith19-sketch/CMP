import SwiftUI
import VEXONKit

/// Conversations the user belongs to (the server applies the chat scope), with
/// New message / New group (`NewChatView`), as on Android.
struct ConversationsView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<[Conversation]> = .idle
    @State private var search = ""

    var body: some View {
        LoadStateView(
            state: state,
            isEmpty: { $0.isEmpty },
            emptyTitle: search.isEmpty ? "No conversations" : "No matches",
            emptySystemImage: "bubble.left.and.bubble.right",
            emptyMessage: search.isEmpty ? "Message a classmate or faculty member — tap the pencil button to start a chat." : nil,
            retry: load
        ) { conversations in
            List(conversations) { conversation in
                NavigationLink(value: conversation.id) {
                    ConversationRow(conversation: conversation, myId: app.user?.id)
                }
                .glassRow()
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
        }
        .screenBackground()
        .navigationTitle("Chat")
        .navigationDestination(for: String.self) { id in
            if let conversation = state.value?.first(where: { $0.id == id }) {
                ChatThreadView(conversation: conversation)
            }
        }
        .searchable(text: $search, prompt: "Search chats")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink(value: AppRoute("/chat/new")) { Label("New message", systemImage: "plus") }
                    .accessibilityIdentifier("chat.new")
            }
        }
        .task(id: search) {
            // Debounce typing; a newer search cancels this task.
            if !search.isEmpty { try? await Task.sleep(nanoseconds: 300_000_000) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .refreshable { await load() }
        .task {
            for await event in app.realtime.events() where ["chat:message", "chat:conversation", "chat:read", "chat:messageDeleted", "connect"].contains(event.name) {
                await load()
            }
        }
    }

    private func load() async {
        if state.value == nil { state = .loading }
        do { state = .loaded(try await app.client.send(API.conversations(search: search))) } catch {
            let e = APIError.wrap(error)
            if e != .cancelled, state.value == nil { state = .failed(e) }
        }
    }
}

/// Conversation participants may be abbreviated; fetch the public profile only
/// when its avatar is absent from the chat response.
enum ChatParticipantAvatar {
    static func path(for person: PersonRef, client: APIClient) async throws -> String? {
        if let avatar = person.avatar?.trimmingCharacters(in: .whitespacesAndNewlines), !avatar.isEmpty {
            return avatar
        }
        let profile = try await client.send(API.person(id: person.id))
        guard let avatar = profile["avatar"].str?.trimmingCharacters(in: .whitespacesAndNewlines),
              !avatar.isEmpty else { return nil }
        return avatar
    }
}

private struct ConversationRow: View {
    let conversation: Conversation
    let myId: String?
    @Environment(AppModel.self) private var app
    /// The end-to-end encrypted preview, opened on this iPhone.
    @State private var opened: String?
    @State private var profileAvatar: String?

    private var preview: String {
        guard let last = conversation.lastMessage else { return "No messages yet" }
        if let env = last.e2e { return opened ?? myId.flatMap { app.chatE2E.cached(env, conversationId: conversation.id, userId: $0) } ?? ChatE2E.pending }
        return last.body ?? "No messages yet"
    }

    private var other: PersonRef? { conversation.participants.first { $0.id != myId } }

    private var avatarURL: URL? {
        guard conversation.type == "private" else { return nil }
        let participantAvatar = other?.avatar?.trimmingCharacters(in: .whitespacesAndNewlines)
        return app.assetURL(profileAvatar ?? participantAvatar)
    }

    var body: some View {
        HStack(spacing: 12) {
            ZStack(alignment: .bottomTrailing) {
                AsyncImage(url: avatarURL) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                            .onAppear {
                                #if DEBUG
                                print("Chat avatar: image loaded")
                                #endif
                            }
                    } else {
                        Circle()
                            .fill(Theme.primary.opacity(0.15))
                            .overlay(
                                Image(systemName: conversation.type == "private" ? "person.fill" : "person.3.fill")
                                    .foregroundStyle(Theme.primary)
                            )
                            .onChange(of: phase.error != nil) { _, failed in
                                #if DEBUG
                                if failed, let error = phase.error as NSError? {
                                    print("Chat avatar: image failed, domain=\(error.domain), code=\(error.code)")
                                }
                                #endif
                            }
                    }
                }
                .frame(width: 44, height: 44)
                .clipShape(Circle())
                .accessibilityHidden(true)
                if conversation.type == "private", other?.online == true {
                    Circle().fill(Theme.success).frame(width: 12, height: 12)
                        .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: 2))
                        .accessibilityLabel("Online")
                }
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(conversation.title(myId: myId)).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Spacer(minLength: 8)
                    if let at = conversation.lastMessage?.sentAt {
                        Text(at.formatted(.relative(presentation: .named))).font(.caption2).foregroundStyle(.secondary)
                            .lineLimit(1).layoutPriority(1)
                    }
                }
                HStack {
                    Text(preview)
                        .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    Spacer()
                    if let unread = conversation.unreadCount, unread > 0 {
                        Text("\(unread)")
                            .font(.caption2.bold()).foregroundStyle(.white)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(Theme.primary, in: Capsule())
                            .contentTransition(.numericText())
                            .accessibilityLabel("\(unread) unread")
                    }
                }
            }
        }
        .padding(.vertical, 4)
        .task(id: other) {
            profileAvatar = nil
            guard conversation.type == "private", let other else { return }
            do {
                let avatar = try await ChatParticipantAvatar.path(for: other, client: app.client)
                guard !Task.isCancelled else { return }
                profileAvatar = avatar
                #if DEBUG
                print("Chat avatar: photo URL available=\(app.assetURL(avatar) != nil)")
                #endif
            } catch {
                #if DEBUG
                print("Chat avatar: profile lookup failed, status=\(APIError.wrap(error).status ?? -1)")
                #endif
            }
        }
        .task(id: conversation.lastMessage?.e2e) {
            opened = nil
            guard let env = conversation.lastMessage?.e2e, let myId else { return }
            opened = await app.chatE2E.open(conversationId: conversation.id, envelope: env, userId: myId)
        }
    }
}
