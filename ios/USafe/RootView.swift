import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.screen {
        case .loading: ProgressView()
        case .setup: SetupView()
        case .locked: UnlockView()
        case .unlocked: ItemListView()
        }
    }
}

/// Dòng báo lỗi dùng chung.
struct ErrorText: View {
    let message: String?
    var body: some View {
        if let message { Text(message).foregroundStyle(.red).font(.callout) }
    }
}
