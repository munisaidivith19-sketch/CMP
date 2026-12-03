import SwiftUI
import VEXONKit

// Building blocks shared by the ported screens (mobile-kotlin ui/Ui.kt), drawn
// with the Liquid Glass design system so every module looks the same.

/// A rounded icon on a soft tint of its colour.
struct IconTile: View {
    let systemImage: String
    var color: Color = Theme.primary
    var size: CGFloat = 42

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: size * 0.45, weight: .semibold))
            .foregroundStyle(color)
            .frame(width: size, height: size)
            .background(color.opacity(0.13), in: RoundedRectangle(cornerRadius: size * 0.32, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// A two-column dashboard tile: icon, label, value and an optional hint.
struct StatTile: View {
    let systemImage: String
    let label: String
    let value: String
    var hint: String?
    var color: Color = Theme.primary

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.s) {
            IconTile(systemImage: systemImage, color: color, size: 38)
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption.weight(.semibold)).foregroundStyle(Theme.textSecondary).lineLimit(1)
                Text(value).font(.headline).foregroundStyle(Theme.textPrimary).lineLimit(1).minimumScaleFactor(0.8)
                if let hint { Text(hint).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1) }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .topLeading)
        .glassCard()
        .accessibilityElement(children: .combine)
    }
}

/// Two adaptive columns that become one at the largest text sizes.
struct TileGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @ViewBuilder let content: Content

    var body: some View {
        let columns = typeSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.flexible(), spacing: Theme.Spacing.m), GridItem(.flexible(), spacing: Theme.Spacing.m)]
        LazyVGrid(columns: columns, spacing: Theme.Spacing.m) { content }
    }
}

/// "Notice board            See all".
struct SectionHeader: View {
    let title: String
    var action: String?
    var onAction: (() -> Void)?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(Theme.Font.sectionTitle).foregroundStyle(Theme.textPrimary).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            if let action, let onAction {
                Button(action, action: onAction).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.primary)
            }
        }
        .padding(.top, Theme.Spacing.s)
    }
}

/// The crimson hero card at the top of a home screen.
struct HeroCard<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.Radius.xLarge, style: .continuous)
        VStack(alignment: .leading, spacing: 6) { content }
            .foregroundStyle(Theme.onPrimary)
            .padding(Theme.Spacing.xl)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                shape.fill(Theme.heroGradient)
                    .overlay(alignment: .topTrailing) {
                        Circle().fill(Color.white.opacity(0.14)).frame(width: 150, height: 150).offset(x: 46, y: -62)
                    }
                    .clipShape(shape)
            }
            .heroGlass(in: shape)
            .shadow(color: Theme.primaryFill.opacity(0.25), radius: 16, y: 8)
            .accessibilityElement(children: .combine)
    }
}

private struct HeroGlass<S: Shape>: ViewModifier {
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    @ViewBuilder func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *), !reduceTransparency {
            content.glassEffect(Glass.regular.tint(Theme.primaryFill.opacity(0.55)), in: shape)
        } else {
            content.overlay { shape.stroke(Color.white.opacity(0.22), lineWidth: 1) }
        }
        #else
        content.overlay { shape.stroke(Color.white.opacity(0.22), lineWidth: 1) }
        #endif
    }
}

private extension View {
    func heroGlass<S: Shape>(in shape: S) -> some View { modifier(HeroGlass(shape: shape)) }
}

/// One tappable glass row: icon, title, subtitle, trailing chevron.
struct LinkRow: View {
    let systemImage: String
    let title: String
    var subtitle: String?
    var color: Color = Theme.primary

    var body: some View {
        HStack(spacing: Theme.Spacing.m) {
            IconTile(systemImage: systemImage, color: color, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                if let subtitle { Text(subtitle).font(.caption).foregroundStyle(Theme.textSecondary) }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
        }
        .glassCard()
        .contentShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// "Label ........ value" inside a card.
struct InfoLine: View {
    let label: String
    let value: String?

    var body: some View {
        if let value, !value.isEmpty {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(.subheadline).foregroundStyle(Theme.textSecondary)
                Spacer(minLength: 12)
                Text(value).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.trailing)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

/// A circular avatar from a user JSON (photo, else initials).
struct AvatarView: View {
    let name: String?
    let url: URL?
    var size: CGFloat = 44

    var body: some View {
        AsyncImage(url: url) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            Text(initials)
                .font(.system(size: size * 0.38, weight: .bold))
                .foregroundStyle(Theme.primary)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.primary.opacity(0.13))
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    private var initials: String {
        let parts = (name ?? "").split(separator: " ").filter { !$0.isEmpty }
        return parts.prefix(2).compactMap { $0.first.map(String.init) }.joined().uppercased()
    }
}

/// Loading / error / content for a JSON resource, with retry (pull to refresh is on the screen).
struct JSONStateView<Content: View>: View {
    let state: LoadState<JSONValue>
    let retry: () async -> Void
    @ViewBuilder let content: (JSONValue) -> Content

    var body: some View {
        switch state {
        case .idle, .loading:
            ProgressView().frame(maxWidth: .infinity, minHeight: 120)
        case .failed(let error):
            ErrorStateView(error: error, retry: retry)
        case .loaded(let value):
            content(value)
        }
    }
}

/// An empty state inside a card.
struct EmptyCard: View {
    let systemImage: String
    let title: String
    var message: String?

    var body: some View {
        VStack(spacing: Theme.Spacing.s) {
            Image(systemName: systemImage).font(.title2).foregroundStyle(Theme.textSecondary).accessibilityHidden(true)
            Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
            if let message { Text(message).font(.footnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center) }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Theme.Spacing.l)
        .glassCard()
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Dialogs (mobile-kotlin ui Dialogs.alert / prompt / confirm)

/// A simple message alert ("Request sent", "Could not cancel").
struct AlertMessage: Identifiable, Equatable {
    let id = UUID()
    let title: String
    var message: String?
}

/// An alert that asks for a short text (a rejection reason, a resolution note).
struct TextPrompt: Identifiable {
    let id = UUID()
    let title: String
    var message: String?
    var placeholder = "Reason"
    var confirm = "OK"
    var required = false
    var destructive = true
    let action: (String) -> Void
}

/// A yes / no confirmation.
struct ConfirmPrompt: Identifiable {
    let id = UUID()
    let title: String
    var message: String?
    var confirm = "Confirm"
    var destructive = false
    let action: () -> Void
}

private struct DialogHost: ViewModifier {
    @Binding var alert: AlertMessage?
    @Binding var prompt: TextPrompt?
    @Binding var confirm: ConfirmPrompt?
    @State private var text = ""

    func body(content: Content) -> some View {
        content
            .alert(alert?.title ?? "", isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil } }), presenting: alert) { _ in
                Button("OK", role: .cancel) {}
            } message: { a in
                if let m = a.message { Text(m) }
            }
            .alert(prompt?.title ?? "", isPresented: Binding(get: { prompt != nil }, set: { if !$0 { prompt = nil } }), presenting: prompt) { p in
                TextField(p.placeholder, text: $text)
                Button("Cancel", role: .cancel) { text = "" }
                Button(p.confirm, role: p.destructive ? .destructive : nil) {
                    let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    text = ""
                    if p.required && value.isEmpty { return }
                    p.action(value)
                }
            } message: { p in
                if let m = p.message { Text(m) }
            }
            .alert(confirm?.title ?? "", isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } }), presenting: confirm) { c in
                Button("Cancel", role: .cancel) {}
                Button(c.confirm, role: c.destructive ? .destructive : nil) { c.action() }
            } message: { c in
                if let m = c.message { Text(m) }
            }
    }
}

extension View {
    func dialogs(alert: Binding<AlertMessage?>, prompt: Binding<TextPrompt?> = .constant(nil), confirm: Binding<ConfirmPrompt?> = .constant(nil)) -> some View {
        modifier(DialogHost(alert: alert, prompt: prompt, confirm: confirm))
    }
}

// MARK: - Status pill for server status strings

/// Status → colour, same mapping as Android `statusTone` (never colour alone: the label is always shown).
enum StatusTone {
    static func color(_ status: String?) -> Color {
        switch status ?? "" {
        case "pending", "pending_authority", "pending_faculty", "pending_hod", "pending_principal", "waitlisted", "possible_match", "SUBMITTED", "ESCALATED":
            return Theme.warning
        case "approved", "returned", "present", "registered", "RESOLVED", "resolved":
            return Theme.success
        case "rejected", "revoked", "lost", "absent", "NOT_RESOLVED", "overdue":
            return Theme.danger
        case "parent_verified", "under_verification", "attended", "IN_REVIEW", "active", "found", "IN_PROGRESS":
            return Theme.info
        default:
            return Theme.textSecondary
        }
    }
}

struct StatusBadge: View {
    let status: String?
    var label: String?

    var body: some View {
        StatusPill(text: label ?? Fmt.label(status), color: StatusTone.color(status)).fixedSize()
    }
}

/// Label / value pairs in two columns (Android `Facts`).
struct FactsGrid: View {
    let rows: [(String, String?)]

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)], alignment: .leading, spacing: 10) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.0).font(.caption).foregroundStyle(Theme.textSecondary)
                    Text(row.1.flatMap { $0.isEmpty ? nil : $0 } ?? "—").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// A full-width segmented choice (Android `Segmented`).
struct SegmentedChoice: View {
    let options: [(value: String, label: String)]
    @Binding var selection: String

    var body: some View {
        Picker("", selection: $selection) {
            ForEach(options, id: \.value) { Text($0.label).tag($0.value) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
    }
}

/// A labelled text field drawn as a glass well, with an optional error.
struct FormField: View {
    let label: String
    @Binding var text: String
    var placeholder = ""
    var error: String?
    var hint: String?
    var multiline = false
    var maxLength: Int?
    var keyboard: UIKeyboardType = .default

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(Theme.Font.label).foregroundStyle(Theme.textPrimary)
            Group {
                if multiline {
                    TextField(placeholder, text: $text, axis: .vertical).lineLimit(3...8)
                } else {
                    TextField(placeholder, text: $text)
                }
            }
            .keyboardType(keyboard)
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(minHeight: 48)
            .background(GlassTokens.well, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous)
                    .strokeBorder(error != nil ? Theme.danger : Color.primary.opacity(0.08), lineWidth: error != nil ? 1.5 : 1)
            }
            .onChange(of: text) { _, new in
                if let maxLength, new.count > maxLength { text = String(new.prefix(maxLength)) }
            }
            .accessibilityLabel(label)
            if let error { FieldError(text: error) } else if let hint { Text(hint).font(.caption).foregroundStyle(Theme.textSecondary) }
        }
    }
}

/// A server-sent QR (`data:image/png;base64,…`) as an image.
struct QRImage: View {
    let dataURI: String?
    let description: String

    var body: some View {
        if let image = Self.decode(dataURI) {
            Image(uiImage: image)
                .interpolation(.none)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: 240, maxHeight: 240)
                .padding(12)
                .background(Color.white, in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
                .accessibilityLabel(description)
        }
    }

    static func decode(_ uri: String?) -> UIImage? {
        guard let uri, let comma = uri.firstIndex(of: ",") else { return nil }
        guard let data = Data(base64Encoded: String(uri[uri.index(after: comma)...])) else { return nil }
        return UIImage(data: data)
    }
}

/// Full brightness while a gate QR is on screen; the user's own brightness comes back afterwards.
struct KeepScreenBright: ViewModifier {
    @State private var before: CGFloat?

    func body(content: Content) -> some View {
        content
            .onAppear {
                guard let screen = Self.screen else { return }
                before = screen.brightness
                screen.brightness = 1
            }
            .onDisappear {
                if let before, let screen = Self.screen { screen.brightness = before }
            }
    }

    private static var screen: UIScreen? {
        (UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene)?.screen
    }
}

extension View {
    func keepsScreenBright() -> some View { modifier(KeepScreenBright()) }
}

/// Seconds left until `date`, re-evaluated every second by a TimelineView.
enum Countdown {
    static func seconds(until date: Date?, now: Date) -> Int {
        guard let date else { return 0 }
        return max(0, Int((date.timeIntervalSince(now)).rounded(.up)))
    }

    static func mmss(_ s: Int) -> String { String(format: "%d:%02d", s / 60, s % 60) }
}

// MARK: - Chips (mobile-kotlin ui Chip / ChipRow / FlowRow)

/// Lays its children out left to right, wrapping onto new lines (Android `FlowRow`).
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews: subviews)
        let width = rows.map { $0.width }.max() ?? 0
        let height = rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(width: bounds.width, subviews: subviews) {
            var x = bounds.minX
            for index in row.indices {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var indices: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(width: CGFloat, subviews: Subviews) -> [Row] {
        var rows: [Row] = [Row()]
        for (i, view) in subviews.enumerated() {
            let size = view.sizeThatFits(.unspecified)
            let extra = rows[rows.count - 1].indices.isEmpty ? size.width : size.width + spacing
            if rows[rows.count - 1].width + extra > width, !rows[rows.count - 1].indices.isEmpty {
                rows.append(Row())
            }
            let last = rows.count - 1
            rows[last].width += rows[last].indices.isEmpty ? size.width : size.width + spacing
            rows[last].height = max(rows[last].height, size.height)
            rows[last].indices.append(i)
        }
        return rows.filter { !$0.indices.isEmpty }
    }
}

/// A selectable capsule (filters, single choices). Selection is shown by fill and a checkmark, not colour alone.
struct ChoiceChip: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if selected { Image(systemName: "checkmark").font(.caption2.weight(.bold)).accessibilityHidden(true) }
                Text(title).font(.footnote.weight(.semibold)).lineLimit(1)
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 34)
            .foregroundStyle(selected ? Color.white : Theme.textPrimary)
            .background(selected ? AnyShapeStyle(Theme.primary) : AnyShapeStyle(GlassTokens.well), in: Capsule())
            .overlay { Capsule().strokeBorder(Color.primary.opacity(selected ? 0 : 0.08)) }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A labelled group of single-choice chips (Android `ChoiceChips`).
struct ChipChoice: View {
    let label: String?
    let options: [(value: String, label: String)]
    @Binding var selection: String
    var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let label { Text(label).font(Theme.Font.label).foregroundStyle(Theme.textPrimary) }
            FlowLayout(spacing: 6) {
                ForEach(options, id: \.value) { o in
                    ChoiceChip(title: o.label, selected: selection == o.value) { selection = o.value }
                }
            }
            if let error { FieldError(text: error) }
        }
    }
}

/// A thin progress bar (0…100) for capacity and completion rates.
struct PercentBar: View {
    let percent: Double
    var color: Color = Theme.primary

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(color.opacity(0.15))
                Capsule().fill(color).frame(width: geo.size.width * min(max(percent, 0), 100) / 100)
            }
        }
        .frame(height: 8)
        .accessibilityElement()
        .accessibilityLabel("\(Int(min(max(percent, 0), 100))) percent")
    }
}

/// Previous / page x of y / next (Android `Pager`).
struct PagerBar: View {
    let page: Int
    let pages: Int
    let onChange: (Int) -> Void

    var body: some View {
        if pages > 1 {
            HStack {
                Button("Previous") { onChange(page - 1) }.disabled(page <= 1)
                Spacer()
                Text("Page \(page) of \(pages)").font(.footnote).foregroundStyle(Theme.textSecondary)
                Spacer()
                Button("Next") { onChange(page + 1) }.disabled(page >= pages)
            }
            .font(.footnote.weight(.semibold))
        }
    }
}

extension JSONValue {
    /// JavaScript truthiness (an RSVP object, `true`, a non-empty string).
    var truthy: Bool {
        switch self {
        case .null: return false
        case .bool(let b): return b
        case .string(let s): return !s.isEmpty && s != "false" && s != "0"
        case .number(let n): return n != 0
        default: return true
        }
    }
}
