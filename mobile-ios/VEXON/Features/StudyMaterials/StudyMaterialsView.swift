import QuickLook
import SwiftUI
import VEXONKit

/// Study materials the account may read (a student: their department, current
/// semester and every earlier one). Every material shows by default; the
/// semester, subject and category dropdowns narrow the list on the server.
/// Uploading stays on web / Android.
struct StudyMaterialsView: View {
    @Environment(AppModel.self) private var app
    /// Study Assistant (AI chat) or the materials list; both stay alive so switching never loses the chat.
    @State private var tab = "materials"
    @State private var assistant: StudyAssistantModel?
    @State private var downloader = MaterialDownloader()
    /// The downloaded file shown in the preview (with Share / Save to Files).
    @State private var preview: URL?
    @State private var semester: Int?
    @State private var subjectId: String?
    @State private var category: String?
    @State private var filters: StudyMaterialFilters?
    @State private var state: LoadState<StudyMaterialsPage> = .idle

    private var isFiltered: Bool { semester != nil || subjectId != nil || category != nil }

    private var subjects: [SubjectRef] {
        (filters?.subjects ?? []).filter { semester == nil || $0.semester == semester }
    }

    var body: some View {
        VStack(spacing: 0) {
            Picker("View", selection: $tab) {
                Text("Study Assistant").tag("assistant")
                Text("Materials").tag("materials")
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.vertical, 10)
            .accessibilityIdentifier("materials.tab")
            ZStack {
                if let assistant {
                    StudyAssistantView(model: assistant, downloader: downloader) { preview = $0 }
                        .padding(.horizontal)
                        .padding(.bottom, 8)
                        .opacity(tab == "assistant" ? 1 : 0)
                        .allowsHitTesting(tab == "assistant")
                        .accessibilityHidden(tab != "assistant")
                }
                if tab == "materials" { materials }
            }
        }
        .screenBackground()
        .navigationTitle("Study Materials")
        .quickLookPreview($preview)
        .onAppear {
            if assistant == nil, let id = app.user?.id { assistant = StudyAssistantModel(userId: id) }
        }
    }

    private var materials: some View {
        List {
            Group {
            Section {
                Picker("Semester", selection: $semester) {
                    Text("All semesters").tag(Int?.none)
                    ForEach(filters?.semesterOptions ?? Array(1...8), id: \.self) { Text("Semester \($0)").tag(Int?.some($0)) }
                }
                Picker("Subject", selection: $subjectId) {
                    Text("All subjects").tag(String?.none)
                    ForEach(subjects) { Text($0.display).tag(String?.some($0.id)) }
                }
                Picker("Category", selection: $category) {
                    Text("All categories").tag(String?.none)
                    ForEach(StudyMaterialCategory.allCases) { Text($0.label).tag(String?.some($0.rawValue)) }
                }
                if isFiltered {
                    Button("Show all materials") {
                        semester = nil
                        subjectId = nil
                        category = nil
                    }
                }
            }
            .pickerStyle(.menu)

            switch state {
            case .idle, .loading:
                Section { ProgressView().frame(maxWidth: .infinity) }
            case .failed(let error):
                Section { ErrorStateView(error: error) { await load() } }
            case .loaded(let page):
                Section(page.total == 1 ? "1 material" : "\(page.total) materials") {
                    if page.items.isEmpty {
                        Text(isFiltered ? "No materials match these filters." : "Materials for your class will appear here once uploaded.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(page.items) { material in
                        row(material)
                    }
                }
            }
            }
            .glassRow()
        }
        .glassList()
        .refreshable { await load() }
        .onChange(of: semester) {
            // A subject from another semester no longer fits the list.
            if let subjectId, !subjects.contains(where: { $0.id == subjectId }) { self.subjectId = nil }
        }
        .task { await loadFilters() }
        .task(id: "\(semester ?? 0)|\(subjectId ?? "")|\(category ?? "")") { await load() }
    }

    private func row(_ material: StudyMaterial) -> some View {
        Button {
            Task { await open(material) }
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text(material.title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.primary)
                    Spacer(minLength: 8)
                    StatusPill(text: StudyMaterialCategory.label(for: material.category), color: Theme.primary).fixedSize()
                }
                Text(material.subjectLine).font(.caption).foregroundStyle(.secondary)
                if let description = material.description, !description.isEmpty {
                    Text(description).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
                }
                if let name = material.file?.name {
                    HStack(spacing: 8) {
                        Label(name, systemImage: downloader.isDownloaded(material.id) ? "checkmark.circle.fill" : "arrow.down.doc")
                            .font(.caption.weight(.semibold)).foregroundStyle(Theme.primary).lineLimit(1)
                        Spacer(minLength: 0)
                        switch downloader.states[material.id] {
                        case .downloading(let fraction):
                            if let fraction { ProgressView(value: fraction).frame(width: 60) } else { ProgressView().controlSize(.small) }
                        case .none:
                            if downloader.isDownloaded(material.id) {
                                Text("Downloaded").font(.caption2.weight(.semibold)).foregroundStyle(Theme.success)
                            }
                        case .failed:
                            EmptyView()
                        }
                    }
                }
                if case .failed(let message) = downloader.states[material.id] {
                    FieldError(text: message)
                }
            }
            .padding(.vertical, 2)
        }
        .disabled(fileURL(material) == nil && !downloader.isDownloaded(material.id))
        .accessibilityHint(downloader.isDownloaded(material.id) ? "Opens the file saved on this iPhone" : "Downloads the file to this iPhone and opens it")
    }

    /// Download (once) into Files › On My iPhone › JNN › Study Materials, then preview it.
    private func open(_ material: StudyMaterial) async {
        downloader.clearError(material.id)
        let local = downloader.localFile(for: material.id)
        guard let url = local ?? fileURL(material) else { return }
        let file = await downloader.file(
            id: material.id, name: material.file?.name, title: material.title, url: url,
            refresh: {
                // The signed link expired: reload the list for a fresh one.
                await load()
                return state.value?.items.first { $0.id == material.id }.flatMap(fileURL)
            }
        )
        if let file { preview = file }
    }

    private func fileURL(_ material: StudyMaterial) -> URL? {
        guard let path = material.file?.url else { return nil }
        // Resolve against the server actually in use (it may be overridden on the device).
        return ServerConfiguration(environment: BuildSettings.environment, buildBaseURL: URL(string: app.serverAddress)).assetURL(path)
    }

    private func loadFilters() async {
        filters = try? await app.client.send(API.studyMaterialFilters())
    }

    private func load() async {
        if state.value == nil { state = .loading }
        do {
            state = .loaded(try await app.client.send(API.studyMaterials(semester: semester, subjectId: subjectId, category: category)))
        } catch {
            let e = APIError.wrap(error)
            if e != .cancelled { state = .failed(e) }
        }
    }
}
