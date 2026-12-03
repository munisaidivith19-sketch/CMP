import SwiftUI
import VEXONKit

/// Home-screen tracker for the student's current gate pass: every stage it goes
/// through (parent OTP, faculty, HOD, principal, gate exit, return), which are done,
/// which one it is waiting on, and where it stopped if it was rejected
/// (port of mobile-kotlin screens/GatePassTracker.kt). Tapping opens Gate pass.
struct GatePassTracker: View {
    let pass: JSONValue
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Step { let short: String; let waiting: String }
    private enum Dot { case done, current, todo, failed }

    private static let normal: [Step] = [
        Step(short: "Sent", waiting: "Request sent"),
        Step(short: "Parent", waiting: "Waiting for your parent's OTP confirmation"),
        Step(short: "Faculty", waiting: "Waiting for faculty approval"),
        Step(short: "HOD", waiting: "Waiting for HOD approval"),
        Step(short: "Principal", waiting: "Waiting for Principal approval"),
        Step(short: "Exit", waiting: "Approved — show this QR at the gate when you leave"),
        Step(short: "Return", waiting: "You are out — check in at the gate when you return"),
    ]

    private var emergency: Bool { GatePass.isEmergency(pass) }
    private var outing: Bool { GatePass.isOuting(pass) }
    private var status: String? { pass["status"].str }
    private var rejected: Bool { status == "rejected" }

    private var steps: [Step] {
        if emergency {
            let authority = GatePass.authorityLabel(pass["emergencyAuthority"].str) ?? "authority"
            let short = authority.count <= 3 ? authority : authority.capitalized
            return [
                Step(short: "Sent", waiting: "Request sent"),
                Step(short: short, waiting: "Waiting for \(authority) approval"),
                Step(short: "Exit", waiting: "Approved — show your code at the gate when you leave"),
                Step(short: "Return", waiting: "You are out — check in at the gate when you return"),
            ]
        }
        return outing ? Array(Self.normal.dropLast()) : Self.normal
    }

    private var failedAt: Int {
        guard rejected else { return -1 }
        if emergency { return 1 }
        switch pass["rejectedStage"].str {
        case "hod": return 3
        case "principal": return 4
        default: return 2
        }
    }

    private var rank: Int {
        if rejected { return failedAt }
        if emergency {
            switch status {
            case "pending_authority": return 1
            case "approved": return 2
            case "active": return 3
            case "completed": return 4
            default: return 0
            }
        }
        switch status {
        case "pending_faculty": return 1
        case "parent_verified": return 2
        case "pending_hod": return 3
        case "pending_principal": return 4
        case "approved": return 5
        case "active": return 6
        case "completed": return outing ? 6 : 7
        default: return 0
        }
    }

    private var dots: [Dot] {
        steps.indices.map { i in
            if i == failedAt { return .failed }
            if i < rank { return .done }
            if i == rank { return .current }
            return .todo
        }
    }

    private var headline: String {
        if rejected { return "Rejected at \(steps[failedAt].short)" + (pass["rejectedReason"].text.map { ": \($0)" } ?? "") }
        if rank >= steps.count { return "Completed" }
        return steps[rank].waiting
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            NavigationLink(value: AppRoute("/gate-pass")) {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        IconTile(systemImage: "door.left.hand.open", color: rejected ? Theme.danger : Theme.primary, size: 40)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("GATE PASS TRACKING").font(.caption2.weight(.bold)).tracking(0.8).foregroundStyle(Theme.textSecondary)
                            Text(GatePass.title(pass)).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                            Text("Requested \(Fmt.timeAgo(pass["createdAt"]))").font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.right").foregroundStyle(Theme.primary)
                    }
                    stepper
                    let tone = rejected ? Theme.danger : (rank >= steps.count ? Theme.success : Theme.primary)
                    HStack(spacing: 8) {
                        Circle().fill(tone).frame(width: 8, height: 8)
                        Text(headline).font(.footnote).foregroundStyle(rejected ? Theme.danger : Theme.textPrimary).lineLimit(2)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 12).padding(.vertical, 9)
                    .background(tone.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.medium, style: .continuous))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Gate pass \(GatePass.title(pass)): \(headline). Done \(dots.filter { $0 == .done }.count) of \(steps.count) steps.")
                .accessibilityHint("Opens Gate pass")
            }
            .buttonStyle(.plain)
            // Approved and not yet scanned: the QR / code right here until security scans it.
            if status == "approved" {
                if emergency { EmergencyApprovedCode(pass: pass) } else { PassQRView(pass: pass) }
            }
        }
        .glassCard()
    }

    private var stepper: some View {
        HStack(spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                VStack(spacing: 6) {
                    ZStack {
                        HStack(spacing: 0) {
                            Rectangle().fill(i > 0 && dots[i] != .todo ? Theme.success : Color.primary.opacity(0.12))
                                .frame(height: 3).opacity(i > 0 ? 1 : 0)
                            Rectangle().fill(i < steps.count - 1 && dots[i + 1] != .todo ? Theme.success : Color.primary.opacity(0.12))
                                .frame(height: 3).opacity(i < steps.count - 1 ? 1 : 0)
                        }
                        dotView(dots[i])
                    }
                    .frame(height: 26)
                    Text(step.short)
                        .font(.system(size: 10, weight: dots[i] == .current || dots[i] == .failed ? .bold : .semibold))
                        .foregroundStyle(dots[i] == .current ? Theme.primary : dots[i] == .failed ? Theme.danger : dots[i] == .done ? Theme.textPrimary : Theme.textSecondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity)
            }
        }
    }

    @ViewBuilder private func dotView(_ dot: Dot) -> some View {
        switch dot {
        case .done:
            Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                .frame(width: 22, height: 22).background(Theme.success, in: Circle())
        case .failed:
            Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                .frame(width: 22, height: 22).background(Theme.danger, in: Circle())
        case .current:
            Circle().fill(Color.white).frame(width: 8, height: 8)
                .frame(width: 22, height: 22).background(Theme.primaryFill, in: Circle())
                .background {
                    if !reduceMotion { PulseRing() }
                }
        case .todo:
            Circle().strokeBorder(Color.primary.opacity(0.2), lineWidth: 2)
                .background(Circle().fill(Theme.background))
                .frame(width: 22, height: 22)
        }
    }
}

/// A soft ring that grows and fades: "in progress". Off with Reduce Motion.
private struct PulseRing: View {
    @State private var on = false

    var body: some View {
        Circle()
            .fill(Theme.primary.opacity(on ? 0 : 0.35))
            .frame(width: 22, height: 22)
            .scaleEffect(on ? 1.7 : 1)
            .onAppear { withAnimation(.linear(duration: 1.4).repeatForever(autoreverses: false)) { on = true } }
    }
}
