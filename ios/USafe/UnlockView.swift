import SwiftUI

struct UnlockView: View {
    @Environment(AppModel.self) private var model
    @State private var password = ""
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    SecureField("Master password", text: $password)
                        .textContentType(.password)
                        .focused($focused)
                        .onSubmit { Task { await model.unlock(password: password) } }
                    Button {
                        Task { await model.unlock(password: password) }
                    } label: {
                        if model.busy { ProgressView() } else { Text(String(localized: "Mở khoá")).bold() }
                    }
                    .disabled(model.busy || password.isEmpty)
                }
                ErrorText(message: model.errorMessage)
                if model.biometricsEnabled {
                    Button(String(localized: "Mở bằng \(BiometricKeyStore.biometryName)")) {
                        Task { await model.unlockWithBiometrics() }
                    }
                }
            }
            .navigationTitle(String(localized: "Kho đang khoá"))
            .task {
                if Demo.isOn { return }
                if model.biometricsEnabled { await model.unlockWithBiometrics() } else { focused = true }
            }
        }
    }
}
