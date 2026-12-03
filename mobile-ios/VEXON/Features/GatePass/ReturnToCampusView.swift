import CoreLocation
import SwiftUI
import VEXONKit

/// One fresh, precise position for the gate-pass return check. It listens for up to
/// 20 s and keeps the most precise fresh reading, stopping early once it is within
/// 20 m (mobile-kotlin core/ReturnLocation.kt `FixSampler`). Read once, only when
/// the student taps; never in the background, never stored.
@MainActor
final class ReturnLocator: NSObject, CLLocationManagerDelegate {
    enum Outcome {
        case fix(CLLocation)
        case denied
        case servicesOff
        case timeout
        case stale
        case unavailable
    }

    private let manager = CLLocationManager()
    private var best: CLLocation?
    private var sawOld = false
    private var continuation: CheckedContinuation<Outcome, Never>?
    private var authContinuation: CheckedContinuation<Void, Never>?
    private var timer: Task<Void, Never>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    var hasPrecise: Bool { manager.accuracyAuthorization == .fullAccuracy }
    var isDenied: Bool { [.denied, .restricted].contains(manager.authorizationStatus) }

    func read() async -> Outcome {
        guard CLLocationManager.locationServicesEnabled() else { return .servicesOff }
        if manager.authorizationStatus == .notDetermined {
            await withCheckedContinuation { c in
                authContinuation = c
                manager.requestWhenInUseAuthorization()
            }
        }
        guard [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus) else { return .denied }
        if manager.accuracyAuthorization == .reducedAccuracy {
            // Ask once for precise location for this check (Info.plist purpose key "GateReturn").
            await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "GateReturn") { _ in c.resume() }
            }
        }
        best = nil
        sawOld = false
        return await withCheckedContinuation { c in
            continuation = c
            manager.startUpdatingLocation()
            timer = Task { [weak self] in
                try? await Task.sleep(for: .seconds(ReturnLocation.sampleSeconds))
                self?.finish()
            }
        }
    }

    private func fresh(_ l: CLLocation) -> Bool {
        let age = -l.timestamp.timeIntervalSinceNow
        return age >= -1 && age <= ReturnLocation.maxFixAge
    }

    private func finish() {
        manager.stopUpdatingLocation()
        timer?.cancel()
        timer = nil
        guard let c = continuation else { return }
        continuation = nil
        if let best, fresh(best) { c.resume(returning: .fix(best)) }
        else if best != nil || sawOld { c.resume(returning: .stale) }
        else { c.resume(returning: .timeout) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        MainActor.assumeIsolated {
            if status != .notDetermined, let c = authContinuation {
                authContinuation = nil
                c.resume()
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        MainActor.assumeIsolated {
            for l in locations {
                guard l.horizontalAccuracy >= 0, fresh(l) else { sawOld = true; continue }
                if best == nil || l.horizontalAccuracy <= best!.horizontalAccuracy || !fresh(best!) { best = l }
                if l.horizontalAccuracy <= ReturnLocation.goodEnoughMeters { finish(); return }
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let code = (error as? CLError)?.code
        MainActor.assumeIsolated {
            guard let c = continuation, code == .denied else { return }
            self.manager.stopUpdatingLocation()
            timer?.cancel()
            continuation = nil
            c.resume(returning: .denied)
        }
    }
}

/// Student outside campus: one explicit location check → a temporary return QR /
/// code for security. A failed check never marks the student as returned.
struct ReturnToCampusView: View {
    let pass: JSONValue
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @State private var existing: LoadState<JSONValue> = .idle
    @State private var fresh: JSONValue?
    @State private var step = Step.idle
    @State private var failure = ""
    @State private var needsSettings = false
    @State private var showQR = false
    @State private var locator = ReturnLocator()

    private enum Step { case idle, intro, locating, sending, denied, failed }

    private var credential: JSONValue? {
        if let fresh { return fresh }
        if let e = existing.value, !e["code"].isNull { return e }
        return nil
    }

    var body: some View {
        Group {
            if existing.isLoading {
                ProgressView().frame(maxWidth: .infinity)
            } else {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    let left = Countdown.seconds(until: credential?["expiresAt"].date, now: context.date)
                    if credential != nil && left > 0 && step == .idle {
                        verified(left: left)
                    } else if step == .idle {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(credential != nil ? "Your return code expired. Verify your location again to get a new one." : "You are currently OUT.")
                                .font(.footnote).foregroundStyle(Theme.textSecondary)
                            Button { step = .intro } label: { Label("Return to campus", systemImage: "arrow.down.to.line") }
                                .buttonStyle(.primary)
                        }
                    } else {
                        checkPanel
                    }
                }
            }
        }
        .task { existing = await app.fetch(API.returnCredential(id: pass.id ?? ""), keeping: existing) }
    }

    private func verified(left: Int) -> some View {
        VStack(spacing: 10) {
            Label("Location verified", systemImage: "checkmark.circle.fill").font(.subheadline.weight(.bold)).foregroundStyle(Theme.success)
            Text("You are within the campus verification area.").font(.footnote).multilineTextAlignment(.center)
            Text("Return code").font(.caption.weight(.semibold)).foregroundStyle(Theme.textSecondary)
            CodeText(code: credential?["code"].str ?? "")
            if showQR { QRImage(dataURI: credential?["qr"].str, description: "Return QR code") }
            Button(showQR ? "Hide return QR" : "Show return QR") { showQR.toggle() }.buttonStyle(.secondaryGlass)
            Text("Show this QR/code to Security. Expires in \(Countdown.mmss(left))").font(.footnote).foregroundStyle(Theme.textSecondary).monospacedDigit()
        }
        .padding(14)
        .frame(maxWidth: .infinity)
        .background(Theme.success.opacity(0.10), in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
        .keepsScreenBright()
    }

    private var checkPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Verify return to campus").font(.subheadline.weight(.semibold))
            if step == .denied {
                FieldError(text: locator.isDenied ? ReturnLocation.permissionBlocked : ReturnLocation.permission)
                Button { openSettings() } label: { Label("Open Settings", systemImage: "gear") }.buttonStyle(.primary)
            } else {
                Text("We need your current location to verify that you have returned to the college campus. It is read once, only now.")
                    .font(.footnote)
                if step == .failed, !failure.isEmpty { FieldError(text: failure) }
                Button { Task { await check() } } label: {
                    if step == .locating || step == .sending {
                        HStack(spacing: 8) { ProgressView().tint(.white); Text(step == .sending ? "Verifying…" : "Finding your location…") }
                    } else {
                        Label(step == .failed ? (needsSettings ? "Open Settings" : "Try again") : "Verify my location", systemImage: "location.fill")
                    }
                }
                .buttonStyle(.primary)
                .disabled(step == .locating || step == .sending)
                if step == .failed && needsSettings {
                    Button("Try again") { Task { needsSettings = false; await check() } }.buttonStyle(.secondaryGlass)
                }
            }
            Button("Cancel") { step = .idle }
                .font(.footnote.weight(.semibold))
                .disabled(step == .locating || step == .sending)
        }
        .padding(14)
        .background(Theme.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
    }

    private func check() async {
        if step == .failed && needsSettings { openSettings(); return }
        failure = ""
        showQR = false
        needsSettings = false
        step = .locating
        switch await locator.read() {
        case .denied: step = .denied
        case .servicesOff: fail(ReturnLocation.servicesOff)
        case .timeout: fail(ReturnLocation.timeout)
        case .stale: fail(ReturnLocation.stale)
        case .unavailable: fail(ReturnLocation.unavailable)
        case .fix(let l):
            step = .sending
            let body = ReturnLocation.body(latitude: l.coordinate.latitude, longitude: l.coordinate.longitude,
                                           accuracy: l.horizontalAccuracy, takenAt: l.timestamp)
            switch await app.perform(API.verifyReturnLocation(id: pass.id ?? "", reading: body)) {
            case .success(let r):
                fresh = r
                step = .idle
            case .failure(let f):
                if f.isCancelled { step = .idle; return }
                let precise = locator.hasPrecise
                needsSettings = ReturnLocation.needsPrecise(f.error, accuracy: l.horizontalAccuracy, preciseGranted: precise)
                fail(ReturnLocation.verifyProblem(f.error, accuracy: l.horizontalAccuracy, preciseGranted: precise))
            }
        }
    }

    private func fail(_ message: String) {
        failure = message
        step = .failed
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
    }
}
