import SwiftUI

// VEXON's glass design system.
//
// Two kinds of surface, used consistently:
//
// * `glass(...)`   — a FLOATING surface over live content (map controls, banners,
//                    the chat composer, panels over the map). On iOS 26+ it is real
//                    Liquid Glass (`glassEffect`); on iOS 17–25 it is a blurred
//                    system material with a light rim and a soft shadow.
// * `frosted(...)` — a CONTENT surface (cards): a translucent fill, soft depth,
//                    and a subtle reflected edge. Native Liquid Glass stays in the
//                    floating control layer, keeping content easy to read.
// * `glassRow()`   — grouped List / Form rows keep the translucent fill on every iOS
//                    (a glass effect per row would be heavy and visually busy).
//
// All honour Reduce Transparency (they become opaque) and adapt to dark mode.

// MARK: - Tokens

enum GlassTokens {
    /// Translucent fill for content cards and list rows on every supported iOS.
    static let fill = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1, alpha: 0.06)
            : UIColor(white: 1, alpha: 0.72)
    })

    /// Used instead of any translucency when Reduce Transparency is on.
    static let opaqueFill = Color(uiColor: .secondarySystemGroupedBackground)

    /// Fill of a text field or an inset well drawn on top of glass.
    static let well = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1, alpha: 0.07)
            : UIColor(white: 0, alpha: 0.045)
    })

    /// Reflected edge for frosted surfaces, bright at the top-left and quiet below.
    static func rim(_ scheme: ColorScheme) -> LinearGradient {
        LinearGradient(
            colors: scheme == .dark
                ? [Color.white.opacity(0.28), Color.white.opacity(0.05), Color.white.opacity(0.12)]
                : [Color.white.opacity(0.95), Color.white.opacity(0.30), Color.black.opacity(0.07)],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }

    /// How strongly a `tint` colours a Liquid Glass surface.
    static let liquidTint = 0.25
}

// MARK: - Backdrop

/// The soft colour field every screen sits on. Static (no animation), so it costs
/// nothing while scrolling. Fills the whole screen, including behind the bars and
/// the keyboard.
struct AppBackground: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        GeometryReader { proxy in
            let w = proxy.size.width
            let h = proxy.size.height
            let dark = scheme == .dark
            // One faint crimson glow at the top and a soft neutral one at the bottom:
            // enough colour for the glass to pick up, calm enough to read on.
            ZStack {
                Theme.background
                if !reduceTransparency {
                    glow(Theme.primary, opacity: dark ? 0.18 : 0.13, radius: w * 0.95)
                        .position(x: w * 0.02, y: h * 0.05)
                    glow(Theme.info, opacity: dark ? 0.12 : 0.07, radius: w * 0.85)
                        .position(x: w, y: h * 0.85)
                }
            }
        }
        .ignoresSafeArea()
        // Decoration only: the glows reach past their frame and must never take a tap
        // meant for a control above them (e.g. the Study Materials tab switch).
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func glow(_ color: Color, opacity: Double, radius: CGFloat) -> some View {
        Circle()
            .fill(RadialGradient(
                colors: [color.opacity(opacity), color.opacity(0)],
                center: .center,
                startRadius: 0,
                endRadius: max(radius, 1)
            ))
            .frame(width: max(radius, 1) * 2, height: max(radius, 1) * 2)
    }
}

// MARK: - Surfaces

struct GlassSurface<S: InsettableShape>: ViewModifier {
    enum Kind { case floating, content }

    let shape: S
    let kind: Kind
    var tint: Color?
    var interactive = false

    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorScheme) private var scheme

    @ViewBuilder
    func body(content: Content) -> some View {
        if reduceTransparency {
            content
                .background { shape.fill(GlassTokens.opaqueFill) }
                .overlay { shape.strokeBorder(Color.primary.opacity(0.18), lineWidth: 1).allowsHitTesting(false) }
        } else {
            #if compiler(>=6.2)
            if #available(iOS 26.0, *) {
                switch kind {
                case .floating:
                    content.glassEffect(liquid, in: shape)
                case .content:
                    frosted(content)
                }
            } else {
                fallback(content)
            }
            #else
            fallback(content)
            #endif
        }
    }

    @ViewBuilder
    private func fallback(_ content: Content) -> some View {
        switch kind {
        case .content: frosted(content)
        case .floating: material(content)
        }
    }

    /// Content stays on a quiet surface, distinct from the floating glass layer.
    private func frosted(_ content: Content) -> some View {
        content
            .background {
                shape.fill(GlassTokens.fill)
                    .overlay { shape.fill((tint ?? Color.clear).opacity(tint == nil ? 0 : 0.08)) }
                    .overlay {
                        shape.fill(LinearGradient(
                            colors: [Color.white.opacity(scheme == .dark ? 0.05 : 0.32), .clear],
                            startPoint: .topLeading, endPoint: .bottomTrailing
                        ))
                    }
                    .shadow(color: Color.black.opacity(scheme == .dark ? 0.20 : 0.045), radius: 18, y: 8)
                    .shadow(color: Color.black.opacity(scheme == .dark ? 0.12 : 0.025), radius: 2, y: 1)
            }
            .overlay { shape.strokeBorder(GlassTokens.rim(scheme), lineWidth: 1).allowsHitTesting(false) }
    }

    /// iOS 17–25 floating surface: blurred system material, tint wash, hairline and shadow.
    private func material(_ content: Content) -> some View {
        content
            .background {
                shape.fill(.thinMaterial)
                    .overlay { shape.fill((tint ?? Color.clear).opacity(tint == nil ? 0 : 0.12)) }
                    .shadow(color: Color.black.opacity(scheme == .dark ? 0.40 : 0.10), radius: 16, y: 6)
            }
            .overlay { shape.strokeBorder(GlassTokens.rim(scheme), lineWidth: 1).allowsHitTesting(false) }
    }

    #if compiler(>=6.2)
    @available(iOS 26.0, *)
    private var liquid: Glass {
        var glass = Glass.regular
        if let tint { glass = glass.tint(tint.opacity(GlassTokens.liquidTint)) }
        if interactive { glass = glass.interactive() }
        return glass
    }
    #endif
}

/// Groups neighbouring glass surfaces so that on iOS 26+ they render together and
/// blend into each other when close (Liquid Glass can't sample other glass).
/// A plain container before iOS 26.
struct GlassGroup<Content: View>: View {
    var spacing: CGFloat = Theme.Spacing.l
    @ViewBuilder let content: Content

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { content }
        } else {
            content
        }
        #else
        content
        #endif
    }
}

/// Row background for grouped lists and forms.
struct GlassRowBackground: View {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        Rectangle().fill(reduceTransparency ? GlassTokens.opaqueFill : GlassTokens.fill)
    }
}

extension View {
    /// Floating glass in any shape (Liquid Glass on iOS 26+).
    func glass<S: InsettableShape>(in shape: S, tint: Color? = nil, interactive: Bool = false) -> some View {
        modifier(GlassSurface(shape: shape, kind: .floating, tint: tint, interactive: interactive))
    }

    /// Floating glass in a continuous rounded rectangle.
    func glass(cornerRadius: CGFloat = Theme.cornerRadius, tint: Color? = nil, interactive: Bool = false) -> some View {
        glass(in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous), tint: tint, interactive: interactive)
    }

    /// Frosted content surface in any shape.
    func frosted<S: InsettableShape>(in shape: S, tint: Color? = nil) -> some View {
        modifier(GlassSurface(shape: shape, kind: .content, tint: tint))
    }

    /// Frosted content surface in a continuous rounded rectangle.
    func frosted(cornerRadius: CGFloat = Theme.cornerRadius, tint: Color? = nil) -> some View {
        frosted(in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous), tint: tint)
    }

    /// The app backdrop behind a screen that is not a list.
    func screenBackground() -> some View {
        background { AppBackground() }
    }

    /// A `List` / `Form` on the app backdrop instead of the opaque system background.
    func glassList() -> some View {
        scrollContentBackground(.hidden).background { AppBackground() }
    }

    /// Frosted rows for a grouped `List` / `Form` (apply to a row, a `Section`, or a `Group` of them).
    func glassRow() -> some View {
        listRowBackground(GlassRowBackground())
    }

    /// A full-width frosted card around compact content (the inside of a button label, for example).
    func glassCard() -> some View {
        padding(Theme.Spacing.l)
            .frame(maxWidth: .infinity, alignment: .leading)
            .frosted(cornerRadius: Theme.cornerRadius)
    }

    /// A row of a plain `List` with no separator or background of its own, for card rows.
    func clearListRow() -> some View {
        listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
    }

    /// A row of a plain `List` drawn as its own frosted card (no separators).
    func glassCardRow() -> some View {
        glassCard().clearListRow()
    }

    /// A sheet whose backdrop is glass. iOS 26 sheets are Liquid Glass already.
    @ViewBuilder
    func glassSheet() -> some View {
        if #available(iOS 26.0, *) {
            self
        } else {
            presentationBackground(.regularMaterial)
        }
    }

    /// iOS 26: the floating tab bar shrinks out of the way while scrolling down.
    @ViewBuilder
    func minimizingTabBar() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            tabBarMinimizeBehavior(.onScrollDown)
        } else {
            self
        }
        #else
        self
        #endif
    }
}

// MARK: - Motion

enum Motion {
    /// Screen and panel changes.
    static let smooth = Animation.spring(response: 0.45, dampingFraction: 0.86)
    /// Small state changes (a pill, an error line, a press).
    static let snappy = Animation.spring(response: 0.3, dampingFraction: 0.8)
    /// Used instead of movement when Reduce Motion is on.
    static let reduced = Animation.easeInOut(duration: 0.2)
}

/// Fades and lifts a view in the first time it appears; `index` staggers a column of cards.
/// With Reduce Motion it only fades.
struct Entrance: ViewModifier {
    let index: Int
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 16)
            .onAppear {
                guard !shown else { return }
                let animation = reduceMotion ? Motion.reduced : Motion.smooth.delay(Double(min(index, 8)) * 0.06)
                withAnimation(animation) { shown = true }
            }
    }
}

extension View {
    func entrance(_ index: Int = 0) -> some View { modifier(Entrance(index: index)) }
}

/// Pressed: slightly smaller and dimmed, springing back on release.
struct PressableButtonStyle: ButtonStyle {
    var scale: CGFloat = 0.96
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? scale : 1)
            .opacity(configuration.isPressed ? 0.82 : 1)
            .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == PressableButtonStyle {
    static var pressable: PressableButtonStyle { PressableButtonStyle() }
}

/// The main call-to-action: full-width crimson with white text. On iOS 26+ it is
/// crimson-tinted interactive Liquid Glass over a solid crimson base (so white text
/// keeps AA contrast); before that, solid crimson with a soft shadow.
struct PrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        PrimaryButtonBody(configuration: configuration)
    }

    private struct PrimaryButtonBody: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous)
            configuration.label
                .font(.headline)
                .foregroundStyle(Theme.onPrimary)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(Theme.primaryFill, in: shape)
                .primaryGlass(in: shape)
                .shadow(color: Theme.primaryFill.opacity(isEnabled ? 0.25 : 0), radius: 10, y: 4)
                .opacity(isEnabled ? 1 : 0.55)
                .scaleEffect(configuration.isPressed && !reduceMotion ? 0.985 : 1)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: configuration.isPressed)
                .contentShape(shape)
        }
    }
}

extension ButtonStyle where Self == PrimaryButtonStyle {
    static var primary: PrimaryButtonStyle { PrimaryButtonStyle() }
}

/// A secondary action: full-width clear glass with crimson text ("Open Settings", "Cancel request").
struct SecondaryGlassButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        SecondaryBody(configuration: configuration)
    }

    private struct SecondaryBody: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            configuration.label
                .font(.headline)
                .foregroundStyle(Theme.primary)
                .frame(maxWidth: .infinity, minHeight: 52)
                .glass(cornerRadius: Theme.Radius.medium, interactive: true)
                .opacity(isEnabled ? 1 : 0.5)
                .scaleEffect(configuration.isPressed && !reduceMotion ? 0.985 : 1)
                .animation(reduceMotion ? Motion.reduced : Motion.snappy, value: configuration.isPressed)
                .contentShape(RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
        }
    }
}

extension ButtonStyle where Self == SecondaryGlassButtonStyle {
    static var secondaryGlass: SecondaryGlassButtonStyle { SecondaryGlassButtonStyle() }
}

private struct PrimaryGlass<S: Shape>: ViewModifier {
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    @ViewBuilder
    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *), !reduceTransparency {
            content.glassEffect(Glass.regular.tint(Theme.primaryFill).interactive(), in: shape)
        } else {
            content
        }
        #else
        content
        #endif
    }
}

private extension View {
    func primaryGlass<S: Shape>(in shape: S) -> some View { modifier(PrimaryGlass(shape: shape)) }
}

// MARK: - Layout

/// Content that is exactly as tall as it needs to be, up to `maxHeight`; beyond that
/// it scrolls. Used for panels over the map so they can never grow past the screen
/// on a small iPhone or at a large text size.
struct FittingScroll<Content: View>: View {
    let maxHeight: CGFloat
    @ViewBuilder let content: Content
    @State private var contentHeight: CGFloat = 0

    var body: some View {
        ScrollView {
            content
                .onGeometryChange(for: CGFloat.self) { proxy in
                    proxy.size.height
                } action: { height in
                    contentHeight = height
                }
        }
        .scrollBounceBehavior(.basedOnSize)
        // While everything fits, let shadows of the content draw past the edge.
        .scrollClipDisabled(contentHeight <= maxHeight)
        .frame(height: max(1, min(contentHeight, max(maxHeight, 1))))
    }
}
