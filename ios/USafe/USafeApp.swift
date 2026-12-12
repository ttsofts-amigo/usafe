import SwiftUI

@main
struct USafeApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                // Che nội dung khi app ở màn hình chuyển app.
                .overlay { if scenePhase != .active { PrivacyCover() } }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { model.lock() } // rời app là khoá
            if phase == .active { Task { await model.syncNow() } }
        }
    }
}

struct PrivacyCover: View {
    var body: some View {
        ZStack {
            Rectangle().fill(.background).ignoresSafeArea()
            Image(systemName: "lock.fill").font(.system(size: 48)).foregroundStyle(.secondary)
        }
    }
}
