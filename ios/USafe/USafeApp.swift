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
                // Quét mã QR trong uSafe trên Chrome: mở màn hình kết nối, chỉ cần nhập master password.
                .onOpenURL { model.handle(url: $0) }
                .sheet(item: Binding(get: { model.pendingConnect }, set: { model.pendingConnect = $0 })) { link in
                    ConnectSheet(link: link).environment(model)
                }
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
