import SwiftUI
import VaultCore

struct ItemListView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var adding = Demo.is("generator")
    @State private var showSettings = Demo.is("settings")
    @State private var path: [String] = Demo.is("detail") ? ["1"] : []

    private var shown: [Entry] {
        let words = query.lowercased().split(separator: " ")
        guard !words.isEmpty else { return model.entries }
        return model.entries.filter { e in
            let hay = "\(e.item.title) \(e.item.username) \(e.item.urls.joined(separator: " ")) \(e.item.notes)".lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List(shown) { e in
                NavigationLink(value: e.id) {
                    VStack(alignment: .leading) {
                        Text(e.item.title.isEmpty ? String(localized: "(không tên)") : e.item.title)
                        Text(e.item.username).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .overlay {
                if model.entries.isEmpty {
                    ContentUnavailableView(String(localized: "Kho đang trống"), systemImage: "key", description: Text(String(localized: "Bấm + để thêm mục đầu tiên.")))
                } else if shown.isEmpty {
                    ContentUnavailableView.search(text: query)
                }
            }
            .safeAreaInset(edge: .bottom) {
                if model.syncConnected { SyncStatusText().padding(.bottom, 4) }
            }
            .refreshable { await model.syncNow(showErrors: true) }
            .alert(String(localized: "Đồng bộ"), isPresented: Binding(get: { model.syncNotice != nil }, set: { if !$0 { model.syncNotice = nil } })) {
                Button("OK") { model.syncNotice = nil }
            } message: { Text(model.syncNotice ?? "") }
            .searchable(text: $query, prompt: String(localized: "Tìm"))
            .navigationTitle("uSafe")
            .navigationDestination(for: String.self) { id in ItemDetailView(id: id) }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { model.lock() } label: { Image(systemName: "lock") }.accessibilityLabel(String(localized: "Khoá"))
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }.accessibilityLabel(String(localized: "Cài đặt"))
                    Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel(String(localized: "Thêm mục"))
                }
            }
            .sheet(isPresented: $adding) { ItemEditView(id: nil, original: VaultItem()) }
            .sheet(isPresented: $showSettings) { SettingsView() }
        }
    }
}
