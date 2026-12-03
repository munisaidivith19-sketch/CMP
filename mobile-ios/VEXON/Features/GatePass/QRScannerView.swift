@preconcurrency import AVFoundation
import SwiftUI

/// Camera QR scanning for the gate (mobile-kotlin ui/Native.kt `QrScanner`).
/// Asks for camera access only when opened; frames are never recorded or stored.
/// `continuous` keeps scanning (fast scan); otherwise the first code closes it.
struct QRScannerSheet<Overlay: View>: View {
    let title: String
    var continuous = false
    /// "success" / "duplicate" / anything else → a coloured flash around the viewfinder.
    var flash: String?
    let onScan: (String) -> Void
    @ViewBuilder var overlay: () -> Overlay
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var access: AVAuthorizationStatus = AVCaptureDevice.authorizationStatus(for: .video)
    @State private var scanned = false

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                switch access {
                case .authorized:
                    if AVCaptureDevice.default(for: .video) == nil {
                        unavailable("No camera is available on this device. Enter the code manually instead.")
                    } else {
                        CameraPreview { code in
                            if continuous {
                                onScan(code)
                            } else if !scanned {
                                // The camera reports the same QR on many frames: only the first one counts.
                                scanned = true
                                onScan(code)
                                dismiss()
                            }
                        }
                        .ignoresSafeArea()
                        viewfinder
                    }
                case .notDetermined:
                    ProgressView().tint(.white)
                default:
                    unavailable("Camera access is off for JNN. Turn it on in Settings → JNN → Camera to scan gate pass QR codes, or enter the code manually.") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                }
                VStack(spacing: 8) {
                    Spacer()
                    overlay()
                }
                .padding()
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
            .task {
                if access == .notDetermined {
                    _ = await AVCaptureDevice.requestAccess(for: .video)
                    access = AVCaptureDevice.authorizationStatus(for: .video)
                }
            }
        }
    }

    private var viewfinder: some View {
        let color: Color = switch flash {
        case "success": Theme.success
        case "duplicate": Theme.warning
        case nil: .white
        default: Theme.danger
        }
        return RoundedRectangle(cornerRadius: 28, style: .continuous)
            .strokeBorder(color, lineWidth: flash == nil ? 3 : 8)
            .frame(width: 250, height: 250)
            .animation(.easeOut(duration: 0.15), value: flash)
            .accessibilityHidden(true)
    }

    private func unavailable(_ text: String, action: (() -> Void)? = nil) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "camera.metering.unknown").font(.largeTitle).foregroundStyle(.white)
            Text(text).font(.subheadline).foregroundStyle(.white).multilineTextAlignment(.center)
            if let action { Button("Open Settings", action: action).buttonStyle(.primary).frame(maxWidth: 260) }
        }
        .padding(30)
    }
}

extension QRScannerSheet where Overlay == EmptyView {
    init(title: String, onScan: @escaping (String) -> Void) {
        self.init(title: title, continuous: false, flash: nil, onScan: onScan) { EmptyView() }
    }
}

/// AVFoundation preview that reports QR payloads on the main thread.
private struct CameraPreview: UIViewRepresentable {
    let onCode: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        context.coordinator.attach(to: view)
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {
        context.coordinator.onCode = onCode
    }

    static func dismantleUIView(_ uiView: PreviewView, coordinator: Coordinator) {
        coordinator.stop()
    }

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    final class Coordinator: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
        var onCode: (String) -> Void
        /// Configured and started only on `queue`, as AVFoundation requires.
        nonisolated(unsafe) private let session = AVCaptureSession()
        private let queue = DispatchQueue(label: "vexon.qr.session")

        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }

        @MainActor func attach(to view: PreviewView) {
            view.previewLayer.session = session
            view.previewLayer.videoGravity = .resizeAspectFill
            queue.async { [session] in
                guard let device = AVCaptureDevice.default(for: .video),
                      let input = try? AVCaptureDeviceInput(device: device),
                      session.canAddInput(input) else { return }
                session.beginConfiguration()
                session.addInput(input)
                let output = AVCaptureMetadataOutput()
                if session.canAddOutput(output) {
                    session.addOutput(output)
                    output.setMetadataObjectsDelegate(self, queue: .main)
                    output.metadataObjectTypes = [.qr]
                }
                session.commitConfiguration()
                session.startRunning()
            }
        }

        func stop() {
            queue.async { [session] in session.stopRunning() }
        }

        func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
            for case let object as AVMetadataMachineReadableCodeObject in metadataObjects {
                if let value = object.stringValue, !value.isEmpty { onCode(value) }
            }
        }
    }
}
