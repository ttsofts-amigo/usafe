import SwiftUI
import VaultCore

/// Xem trước và nhập file CSV từ trình quản lý khác.
struct CsvImportView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let data: Data
    @State private var done: Int?

    private var parsed: Result<CsvImport.Result, Error> {
        Result { try CsvImport.importText(String(decoding: data, as: UTF8.self)) }
    }

    var body: some View {
        NavigationStack {
            Form {
                switch parsed {
                case .failure:
                    Text(String(localized: "Không nhận ra file này. Cần file CSV có cột password (hoặc notes)."))
                        .foregroundStyle(.red)
                case .success(let r):
                    let split = CsvImport.newOnly(existing: model.entries.map(\.item), incoming: r.items)
                    Section {
                        LabeledContent(String(localized: "Định dạng"), value: Self.formatName(r.format))
                        LabeledContent(String(localized: "Mục mới"), value: "\(split.add.count)")
                        if split.duplicates > 0 { LabeledContent(String(localized: "Đã có, bỏ qua"), value: "\(split.duplicates)") }
                        if r.skippedRows > 0 { LabeledContent(String(localized: "Dòng trống, bỏ qua"), value: "\(r.skippedRows)") }
                    }
                    Section {
                        Text(String(localized: "File CSV chứa mật khẩu ở dạng chữ thường. Nhập xong hãy xoá file (trong app Tệp và mục Đã xoá gần đây)."))
                            .font(.callout).foregroundStyle(.orange)
                    }
                    if let done {
                        Label(String(localized: "Đã nhập \(done) mục."), systemImage: "checkmark.circle").foregroundStyle(.green)
                    } else {
                        Button {
                            Task { if let n = await model.importItems(r.items) { done = n } }
                        } label: {
                            if model.busy { ProgressView() } else { Text(String(localized: "Nhập \(split.add.count) mục")).bold() }
                        }
                        .disabled(model.busy || split.add.isEmpty)
                    }
                }
                ErrorText(message: model.errorMessage)
            }
            .navigationTitle(String(localized: "Nhập từ CSV"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(String(localized: "Xong")) { dismiss() } }
            }
        }
    }

    static func formatName(_ f: CsvImport.Format) -> String {
        switch f {
        case .lastpass: "LastPass"
        case .bitwarden: "Bitwarden"
        case .chrome: "Chrome / Edge / Safari"
        case .onePassword: "1Password"
        case .firefox: "Firefox"
        case .generic: String(localized: "CSV chung")
        }
    }
}
