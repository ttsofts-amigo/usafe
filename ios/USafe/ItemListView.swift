import SwiftUI
import VaultCore

struct ItemListView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var adding = Demo.is("generator")
    @State private var addKind = ItemKind.login
    @State private var showSettings = Demo.is("settings")
    @State private var path: [String] = Demo.is("detail") ? ["1"] : []

    private var shown: [Entry] {
        let words = query.lowercased().split(separator: " ")
        guard !words.isEmpty else { return model.entries }
        return model.entries.filter { e in
            let hay = e.item.searchText
            return words.allSatisfy { hay.contains($0) }
        }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List(shown) { e in
                NavigationLink(value: e.id) {
                    HStack(spacing: 12) {
                        Image(systemName: e.item.type.symbol).foregroundStyle(.tint).frame(width: 24)
                            .accessibilityLabel(e.item.type.label)
                        VStack(alignment: .leading) {
                            Text(e.item.title.isEmpty ? String(localized: "(không tên)") : e.item.title)
                            Text(e.item.subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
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
                    Menu {
                        ForEach(ItemKind.allCases, id: \.self) { kind in
                            Button { addKind = kind; adding = true } label: { Label(kind.label, systemImage: kind.symbol) }
                        }
                    } label: { Image(systemName: "plus") } primaryAction: { addKind = .login; adding = true }
                    .accessibilityLabel(String(localized: "Thêm mục"))
                }
            }
            .sheet(isPresented: $adding) { ItemEditView(id: nil, original: VaultItem(type: addKind)) }
            .sheet(isPresented: $showSettings) { SettingsView() }
        }
    }
}
