import Foundation
import Observation
import VEXONKit

/// Downloads study materials into the app's Documents/Study Materials folder,
/// which the Files app shows as On My iPhone › JNN › Study Materials. A downloaded
/// material opens straight from the phone (also offline) instead of downloading again.
///
/// The server hands out signed, short-lived, viewer-bound links; an expired one
/// (410) is refreshed once through `refresh`.
@MainActor
@Observable
final class MaterialDownloader {
    enum State: Equatable {
        case downloading(Double?) // fraction when the size is known
        case failed(String)
    }

    private(set) var states: [String: State] = [:]
    /// Material id → file name in the folder, kept across launches.
    private var saved: [String: String]
    @ObservationIgnored private let defaultsKey = "jnn.studyMaterials.downloads"

    init() {
        saved = UserDefaults.standard.dictionary(forKey: "jnn.studyMaterials.downloads") as? [String: String] ?? [:]
    }

    static var folder: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        return docs.appendingPathComponent("Study Materials", isDirectory: true)
    }

    /// The file on this iPhone, if it was downloaded and is still there (the user may delete it in Files).
    func localFile(for id: String) -> URL? {
        guard let name = saved[id] else { return nil }
        let url = Self.folder.appendingPathComponent(name)
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    func isDownloaded(_ id: String) -> Bool { localFile(for: id) != nil }

    /// The local file for a material, downloading it first when needed.
    /// `refresh` returns a newer link when the server says this one expired.
    func file(id: String, name: String?, title: String, url: URL, refresh: () async -> URL?) async -> URL? {
        if let local = localFile(for: id) { return local }
        if case .downloading = states[id] { return nil } // one download at a time per material
        states[id] = .downloading(nil)
        do {
            let file = try await download(id: id, from: url, name: Self.fileName(name: name, title: title, id: id))
            states[id] = nil
            return file
        } catch DownloadError.expired {
            if let fresh = await refresh(), let file = try? await download(id: id, from: fresh, name: Self.fileName(name: name, title: title, id: id)) {
                states[id] = nil
                return file
            }
            states[id] = .failed("This link expired. Pull to refresh the list and try again.")
        } catch is CancellationError {
            states[id] = nil
        } catch let DownloadError.server(message) {
            states[id] = .failed(message)
        } catch {
            states[id] = .failed("The file could not be downloaded. Check your connection and try again.")
        }
        return nil
    }

    func clearError(_ id: String) {
        if case .failed = states[id] { states[id] = nil }
    }

    private enum DownloadError: Error {
        case expired
        case server(String)
    }

    private func download(id: String, from url: URL, name: String) async throws -> URL {
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { throw DownloadError.server("The file could not be downloaded.") }
        if http.statusCode == 410 { throw DownloadError.expired }
        guard (200..<300).contains(http.statusCode) else {
            throw DownloadError.server(http.statusCode == 404 ? "This file is no longer available." : "The file could not be downloaded (error \(http.statusCode)).")
        }
        let expected = http.expectedContentLength > 0 ? Double(http.expectedContentLength) : nil
        var data = Data()
        if let expected { data.reserveCapacity(Int(expected)) }
        var lastReport = 0.0
        for try await byte in bytes {
            data.append(byte)
            if let expected, Double(data.count) - lastReport > 64 * 1024 {
                lastReport = Double(data.count)
                states[id] = .downloading(min(1, Double(data.count) / expected))
            }
        }
        try FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
        let target = Self.folder.appendingPathComponent(name)
        try data.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        saved[id] = name
        UserDefaults.standard.set(saved, forKey: defaultsKey)
        return target
    }

    /// A readable, safe file name: the uploaded name (or the title), made unique per material.
    static func fileName(name: String?, title: String, id: String) -> String {
        let source = (name?.isEmpty == false ? name! : title)
        let ext = (source as NSString).pathExtension
        var base = ((source as NSString).deletingPathExtension)
            .replacingOccurrences(of: #"[/\\:*?"<>|\x00-\x1F]"#, with: "_", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if base.isEmpty { base = "Material" }
        base = String(base.prefix(80))
        let suffix = String(id.suffix(6))
        return ext.isEmpty ? "\(base) (\(suffix))" : "\(base) (\(suffix)).\(ext.prefix(8))"
    }
}
