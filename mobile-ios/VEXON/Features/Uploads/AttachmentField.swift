import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import VEXONKit

/// An optional (or required) attachment for a form: a photo from the library or the
/// camera, or — for documents — a PDF / Word / text file from Files (Android
/// `AttachDocument` / the emergency pass photo). The file is uploaded as soon as it
/// is chosen (`POST /uploads?kind=…`); `value` holds the server's `{ url, name, mimeType }`.
struct AttachmentField: View {
    enum Kind { case photo, document }

    let label: String
    var kind: Kind = .photo
    var required = false
    var error: String?
    @Binding var value: JSONValue?
    @Binding var uploading: Bool

    @Environment(AppModel.self) private var app
    @State private var photoItem: PhotosPickerItem?
    @State private var preview: UIImage?
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var failure: String?

    static let maxBytes = 5 * 1024 * 1024

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label + (required ? " *" : " (optional)")).font(Theme.Font.label).foregroundStyle(Theme.textPrimary)
            if let preview {
                Image(uiImage: preview).resizable().scaledToFill()
                    .frame(maxWidth: .infinity).frame(height: 140)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.large, style: .continuous))
                    .accessibilityLabel("Attached photo")
            }
            if let value {
                HStack(spacing: 8) {
                    Image(systemName: "doc.fill").foregroundStyle(Theme.primary)
                    Text(value["name"].text ?? "Attachment").font(.footnote).lineLimit(1)
                    Spacer(minLength: 0)
                    Button {
                        self.value = nil
                        preview = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.textSecondary).frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Remove attachment")
                }
            }
            let pickTitle = value == nil ? "Choose photo" : "Replace photo"
            HStack(spacing: 8) {
                PhotosPicker(selection: $photoItem, matching: .images) {
                    Label(pickTitle, systemImage: "photo.on.rectangle")
                        .frame(maxWidth: .infinity)
                }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button { showCamera = true } label: { Label("Camera", systemImage: "camera").frame(maxWidth: .infinity) }
                }
                if kind == .document {
                    Button { showFiles = true } label: { Label("Files", systemImage: "folder").frame(maxWidth: .infinity) }
                }
            }
            .buttonStyle(.secondaryGlass)
            .disabled(uploading)
            .overlay { if uploading { ProgressView() } }
            if uploading { Text("Uploading…").font(.caption).foregroundStyle(Theme.textSecondary) }
            if let message = failure ?? error { FieldError(text: message) }
        }
        .onChange(of: photoItem) { _, item in
            guard let item else { return }
            Task {
                defer { photoItem = nil }
                guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
                    failure = "That photo could not be read. Try another one."
                    return
                }
                await uploadPhoto(image)
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in Task { await uploadPhoto(image) } }.ignoresSafeArea()
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.pdf, .image, .plainText,
                                                                     UTType("com.microsoft.word.doc") ?? .data,
                                                                     UTType("org.openxmlformats.wordprocessingml.document") ?? .data]) { result in
            guard case .success(let url) = result else { return }
            Task { await uploadFile(url) }
        }
    }

    /// Photos are downscaled and JPEG-compressed so they stay under the 5 MB limit.
    private func uploadPhoto(_ image: UIImage) async {
        guard let data = Self.jpeg(image) else {
            failure = "Please choose an image under 5 MB."
            return
        }
        preview = image
        await upload(data: data, name: "photo-\(Int(Date().timeIntervalSince1970)).jpg", mimeType: "image/jpeg", kindParam: kind == .photo ? "image" : "document")
    }

    private func uploadFile(_ url: URL) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            failure = "That file could not be read."
            return
        }
        guard data.count <= Self.maxBytes else {
            failure = "Please choose a file under 5 MB."
            return
        }
        let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        preview = type.hasPrefix("image/") ? UIImage(data: data) : nil
        await upload(data: data, name: url.lastPathComponent, mimeType: type, kindParam: "document")
    }

    private func upload(data: Data, name: String, mimeType: String, kindParam: String) async {
        failure = nil
        uploading = true
        defer { uploading = false }
        do {
            value = try await app.client.upload(path: "/uploads", query: ["kind": kindParam], fileName: name, mimeType: mimeType, data: data)
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { failure = "Upload failed: \(e.userMessage)" }
            preview = nil
        }
    }

    /// Longest side at most 2048 px, quality stepped down until it fits in 5 MB.
    static func jpeg(_ image: UIImage) -> Data? {
        let maxSide: CGFloat = 2048
        let scale = min(1, maxSide / max(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        for quality in [0.8, 0.6, 0.45, 0.3] {
            if let data = resized.jpegData(compressionQuality: quality), data.count <= maxBytes { return data }
        }
        return nil
    }

    /// The server's upload as the `{ url, name, mimeType }` a form sends on (Android `docBody`).
    static func body(_ value: JSONValue?) -> JSONValue? {
        guard let value, let url = value["url"].str else { return nil }
        return .obj(["url": .string(url), "name": JSONValue(value["name"].str), "mimeType": JSONValue(value["mimeType"].str)])
    }
}

/// The system camera for one photo (UIKit's picker; SwiftUI has no camera view).
private struct CameraPicker: UIViewControllerRepresentable {
    let onPicked: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onPicked(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
