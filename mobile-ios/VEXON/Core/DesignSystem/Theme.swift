import SwiftUI

/// VEXON palette for J.N.N Institute of Engineering: the logo crimson as the one
/// accent, navy-charcoal ink, and AA-contrast status colours, resolved for light
/// and dark mode. Every text colour here meets WCAG AA (4.5:1) on the app background.
enum Theme {
    /// Brand crimson for tint, links, icons and focus rings (AccentColor asset: #B5121B / #F87171).
    static let primary = Color("AccentColor")
    /// Solid crimson behind white text (buttons, hero, my chat bubbles).
    static let primaryFill = dynamic(light: 0xB5121B, dark: 0xC62828)
    /// Text and icons drawn on `primaryFill`.
    static let onPrimary = Color.white
    static let background = Color("Background")

    /// Headings and body text (navy-charcoal).
    static let textPrimary = dynamic(light: 0x1B2333, dark: 0xF2F4F7)
    /// Captions, hints and secondary lines.
    static let textSecondary = dynamic(light: 0x4B5565, dark: 0xA9B1BD)

    static let success = dynamic(light: 0x047857, dark: 0x34D399)
    static let warning = dynamic(light: 0xB45309, dark: 0xFBBF24)
    /// Errors: a rose-red kept distinct from the brand crimson; always paired with an icon.
    static let danger = dynamic(light: 0xBE123C, dark: 0xFB7185)
    /// Neutral statuses (on duty, open): slate-navy, so crimson stays the only accent.
    static let info = dynamic(light: 0x334E68, dark: 0x9FB3C8)

    /// Bus marker body colours by tracking state (shared with web busMarker.js and Android BusIcon.kt).
    static let busLive = UIColor(red: 0xCB / 255, green: 0x01 / 255, blue: 0x01 / 255, alpha: 1)
    static let busStale = UIColor(red: 0xD9 / 255, green: 0x77 / 255, blue: 0x06 / 255, alpha: 1)
    static let busOffline = UIColor(red: 0x6B / 255, green: 0x72 / 255, blue: 0x80 / 255, alpha: 1)

    /// Crimson depth for the hero card and primary surfaces. White text passes AA on every stop.
    static let heroGradient = LinearGradient(
        colors: [Color(hex: 0xD32F2F), Color(hex: 0xB5121B), Color(hex: 0x7F0A12)],
        startPoint: .topLeading, endPoint: .bottomTrailing
    )

    /// Cards. Kept as the single name existing screens use.
    static let cornerRadius: CGFloat = Radius.large

    enum Radius {
        /// Pills, small chips.
        static let small: CGFloat = 10
        /// Buttons, text fields, icon tiles.
        static let medium: CGFloat = 14
        /// Cards.
        static let large: CGFloat = 20
        /// Large panels, the sign-in card, floating sheets.
        static let xLarge: CGFloat = 28
    }

    enum Spacing {
        static let xs: CGFloat = 4
        static let s: CGFloat = 8
        static let m: CGFloat = 12
        static let l: CGFloat = 16
        static let xl: CGFloat = 20
        static let xxl: CGFloat = 28
        static let xxxl: CGFloat = 40
    }

    /// Dynamic Type text styles only, so every size scales with the user's setting.
    enum Font {
        static let screenTitle = SwiftUI.Font.largeTitle.bold()
        static let sectionTitle = SwiftUI.Font.title3.weight(.semibold)
        static let cardTitle = SwiftUI.Font.headline
        static let body = SwiftUI.Font.body
        static let label = SwiftUI.Font.subheadline.weight(.semibold)
        static let caption = SwiftUI.Font.footnote
        static let small = SwiftUI.Font.caption
    }

    private static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: alpha
        )
    }
}

extension Color {
    init(hex: UInt32) { self.init(uiColor: UIColor(hex: hex)) }
}

/// Card surface used across screens: Liquid Glass on iOS 26+, a light frosted panel before (see Glass.swift).
struct CardBackground: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(Theme.Spacing.xl)
            .frame(maxWidth: .infinity, alignment: .leading)
            .frosted(cornerRadius: Theme.cornerRadius)
    }
}

extension View {
    func card() -> some View { modifier(CardBackground()) }
}

/// A coloured capsule label ("Live", "Present", "ESCALATED").
struct StatusPill: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .foregroundStyle(color)
            .background(color.opacity(0.12), in: Capsule())
            .accessibilityLabel(text)
    }
}

/// A rounded tinted notice with an icon (session ended, attempts left, locked, offline…).
/// The icon means colour is never the only signal.
struct Callout: View {
    let text: String
    var title: String?
    var systemImage = "info.circle"
    var color: Color = Theme.info

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                if let title { Text(title).bold() }
                Text(text)
            }
        } icon: {
            Image(systemName: systemImage)
        }
        .font(.footnote)
        .foregroundStyle(color)
        .fixedSize(horizontal: false, vertical: true)
        .padding(Theme.Spacing.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// An inline field error with an icon.
struct FieldError: View {
    let text: String

    var body: some View {
        Label(text, systemImage: "exclamationmark.circle")
            .font(.caption)
            .foregroundStyle(Theme.danger)
            .fixedSize(horizontal: false, vertical: true)
    }
}
