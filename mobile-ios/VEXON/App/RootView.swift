import SwiftUI
import VEXONKit

/// Swaps the whole UI between launch, sign-in and the signed-in tabs.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Which top-level screen is showing — the value the screen transition animates on.
    private enum Screen: Equatable { case launching, offline, signIn, terms, passwordChange, checking, permission, main }

    private var screen: Screen {
        switch model.phase {
        case .launching: return .launching
        case .offlineLaunch: return .offline
        case .signedOut: return .signIn
        case .signedIn(let user) where user.legal?.termsRequired == true: return .terms
        case .signedIn(let user) where user.mustChangePassword == true: return .passwordChange
        case .signedIn:
            switch model.push.gate {
            case .allowed: return .main
            case .checking: return .checking
            case .canRequest, .settingsOnly: return .permission
            }
        }
    }

    private var showsOfflineBanner: Bool { model.user != nil && !model.isOnline }

    var body: some View {
        #if DEBUG
        // UI tests only: open one screen directly, with no sign-in (see VEXONUITests).
        if BuildSettings.isUITesting, ProcessInfo.processInfo.arguments.contains("-ui-test-hostel") {
            NavigationStack { HostelView() }.environment(Navigator())
        } else {
            app
        }
        #else
        app
        #endif
    }

    private var app: some View {
        ZStack {
            AppBackground()
            switch model.phase {
            case .launching:
                LaunchView().transition(.opacity)
            case .offlineLaunch:
                OfflineLaunchView().transition(.opacity)
            case .signedOut(let sessionEnded):
                LoginView(sessionEnded: sessionEnded).transition(.opacity)
            case .signedIn(let user) where user.legal?.termsRequired == true:
                // A new chairman / AO / faculty / principal account agrees to the Terms once, before even the password.
                TermsAcceptanceView().transition(.opacity)
            case .signedIn(let user) where user.mustChangePassword == true:
                PasswordChangeRequiredView().transition(.opacity)
            case .signedIn(let user):
                switch model.push.gate {
                case .allowed:
                    MainTabView(user: user)
                        // New identity = brand-new view tree: no state carries over between accounts.
                        .id(user.id)
                        .transition(.opacity)
                case .checking:
                    LaunchView().transition(.opacity)
                case .canRequest, .settingsOnly:
                    // Notifications are mandatory once signed in (sign-in itself is never gated).
                    NotificationRequiredView(state: model.push.gate).transition(.opacity)
                }
            }
        }
        // The offline pill takes its own row above the screen (the navigation bar moves
        // down for it), so it never covers a title or a toolbar button on any iPhone.
        .safeAreaInset(edge: .top, spacing: 0) {
            if showsOfflineBanner { OfflineBanner() }
        }
        .animation(reduceMotion ? Motion.reduced : Motion.smooth, value: screen)
        .animation(reduceMotion ? Motion.reduced : Motion.smooth, value: showsOfflineBanner)
    }
}

private struct LaunchView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var breathing = false

    var body: some View {
        VStack(spacing: 22) {
            Image("Logo")
                .resizable()
                .scaledToFit()
                .frame(width: 128, height: 128)
                .padding(8)
                .background(Circle().fill(Color.white))
                .shadow(color: Color.black.opacity(0.10), radius: 14, y: 6)
                .scaleEffect(breathing ? 1.04 : 0.97)
                .accessibilityHidden(true)
            ProgressView()
                .accessibilityLabel("Starting JNN")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true)) { breathing = true }
        }
    }
}

/// Thin pill while the server is unreachable; screens refetch when it comes back.
private struct OfflineBanner: View {
    var body: some View {
        Label("Offline — reconnecting…", systemImage: "wifi.slash")
            .font(.footnote.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 14)
            .padding(.vertical, 7)
            .glass(in: Capsule(), tint: Theme.warning)
            .padding(.horizontal, 16)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity)
            .transition(.move(edge: .top).combined(with: .opacity))
            .accessibilityAddTraits(.updatesFrequently)
    }
}

struct MainTabView: View {
    let user: User
    @Environment(AppModel.self) private var model
    @State private var nav = Navigator()
    @State private var banner: InAppBanner?
    @State private var chatUnread = 0
    @State private var alertsUnread = 0
    /// The signed-in user's photo, cut to a circle for the Profile tab.
    @State private var profilePhoto: UIImage?

    /// The COE, Office and Transport have no Chat or Campus modules (the server refuses them).
    private var confined: Bool { [.coe, .office, .transport].contains(user.role) }

    var body: some View {
        TabView(selection: $nav.tab) {
            tab(.home, "Home", "house") { HomeView(user: user) }
            if !confined && FeatureAccess.allows(.chat, for: user.role) {
                tab(.chat, "Chat", "bubble.left.and.bubble.right", badge: chatUnread) { ConversationsView() }
            }
            if !confined {
                tab(.campus, "Campus", "square.grid.2x2") { CampusView(user: user) }
            }
            tab(.notifications, "Alerts", "bell", badge: alertsUnread) { NotificationsView() }
            tab(.profile, "Profile", "person.crop.circle", photo: profilePhoto) { ProfileView(user: user) }
        }
        .environment(nav)
        .minimizingTabBar()
        .sensoryFeedback(.selection, trigger: nav.tab)
        .overlay(alignment: .top) {
            if let banner {
                InAppBannerView(banner: banner, onOpen: { open(banner) }, onDismiss: { self.banner = nil })
                    .id(banner.id)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(Motion.smooth, value: banner)
        .sensoryFeedback(.impact(weight: .light), trigger: banner?.id)
        .task { await popUps() }
        .task { await refreshBadges() }
        .task(id: user.avatar) { profilePhoto = await Self.loadTabPhoto(user.avatar, server: model.serverAddress) }
        .task(id: banner?.id) {
            // Auto-dismiss; a newer banner restarts the timer.
            guard banner != nil else { return }
            try? await Task.sleep(for: .seconds(4.5))
            if !Task.isCancelled { banner = nil }
        }
    }

    /// One tab with its own navigation stack; every pushed `AppRoute` resolves through `RouteView`.
    private func tab<Content: View>(_ tab: MainTab, _ title: String, _ icon: String, badge: Int = 0, photo: UIImage? = nil,
                                    @ViewBuilder content: () -> Content) -> some View {
        NavigationStack(path: nav.binding(tab)) {
            content().routeDestinations(user: user)
        }
        .tabItem {
            if let photo {
                // `.original` keeps the photo's own colours instead of the tab bar's tint.
                Label { Text(title) } icon: { Image(uiImage: photo).renderingMode(.original) }
            } else {
                Label(title, systemImage: icon)
            }
        }
        .badge(badge > 99 ? 99 : badge)
        .tag(tab)
    }

    /// Download the user's photo and cut it to a small circle with a thin ring, sized like a
    /// tab icon. Nil (the person symbol stays) when there is no photo or it fails to load.
    private static func loadTabPhoto(_ avatar: String?, server: String) async -> UIImage? {
        guard let avatar, !avatar.isEmpty,
              let url = ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: server)).assetURL(avatar),
              let (data, response) = try? await URLSession.shared.data(from: url),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let image = UIImage(data: data) else { return nil }
        let side: CGFloat = 28
        let format = UIGraphicsImageRendererFormat()
        format.scale = 3
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            let rect = CGRect(x: 0, y: 0, width: side, height: side)
            UIBezierPath(ovalIn: rect).addClip()
            // Fill the circle (aspect fill, centred).
            let scale = max(side / image.size.width, side / image.size.height)
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            image.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
            UIColor.white.withAlphaComponent(0.9).setStroke()
            let ring = UIBezierPath(ovalIn: rect.insetBy(dx: 0.75, dy: 0.75))
            ring.lineWidth = 1.5
            ring.stroke()
        }.withRenderingMode(.alwaysOriginal)
    }

    private func refreshBadges() async {
        await loadBadges()
        for await event in model.realtime.events() where ["notification", "chat:message", "chat:read", "connect"].contains(event.name) {
            await loadBadges()
        }
    }

    private func loadBadges() async {
        if !confined, let c = try? await model.client.send(API.chatUnread()) { chatUnread = c["total"].int ?? 0 }
        if let n = try? await model.client.send(API.notificationsJSON(limit: 1)) { alertsUnread = n["unread"].int ?? 0 }
    }

    /// While the app is open, new notifications and chat messages pop up as a
    /// banner — unless the user is already looking at them.
    private func popUps() async {
        for await event in model.realtime.events() {
            switch event.name {
            case "notification":
                guard nav.tab != .notifications, let n = event.decode(AppNotification.self) else { continue }
                banner = InAppBanner(title: n.title, text: n.message, isChat: n.category == "chat", link: n.link)
            case "chat:message":
                guard let e = event.decode(ChatMessageEvent.self), e.message.sender.id != user.id,
                      model.openConversationId != e.conversationId else { continue }
                // End-to-end encrypted messages are opened on this iPhone for the banner too.
                let text = if let env = e.message.e2e {
                    await model.chatE2E.open(conversationId: e.conversationId, envelope: env, userId: user.id)
                } else {
                    e.message.body ?? "📎 Attachment"
                }
                banner = InAppBanner(title: e.message.sender.value?.name ?? "New message", text: text,
                                     isChat: true, link: "/chat/\(e.conversationId)")
            default:
                continue
            }
        }
    }

    private func open(_ banner: InAppBanner) {
        self.banner = nil
        if banner.isChat && FeatureAccess.allows(.chat, for: user.role) && !confined {
            if let link = banner.link { nav.open(link, from: .chat) } else { nav.tab = .chat }
        } else if let link = banner.link, !link.isEmpty {
            nav.open(link)
        } else {
            nav.tab = .notifications
        }
    }
}
