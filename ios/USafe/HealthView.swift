import SwiftUI
import VaultCore

/// Sức khoẻ mật khẩu (tính trên máy) và kiểm tra mật khẩu bị lộ qua Have I Been Pwned (chỉ khi bạn bấm).
struct HealthView: View {
    @Environment(AppModel.self) private var model
    @State private var pwned: [String: Int]?
    @State private var checking = false
    @State private var pwnedError: String?

    private var report: PasswordHealth.Report { PasswordHealth.analyze(model.entries) }
    private func entry(_ id: String) -> Entry? { model.entries.first { $0.id == id } }

    var body: some View {
        let r = report
        List {
            Section {
                Text(String(localized: "\(r.total) mật khẩu: \(r.weak.count) yếu, \(r.reused.count) nhóm dùng lại, \(r.old.count) lâu chưa đổi."))
                if r.issueCount > 0 {
                    Text(String(localized: "Mở từng mục, đổi mật khẩu trên trang web đó, rồi cập nhật trong uSafe (nút xúc xắc tạo mật khẩu mạnh)."))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if !r.weak.isEmpty {
                Section(String(localized: "Mật khẩu yếu")) { ForEach(r.weak, id: \.self) { link($0) } }
            }
            if !r.reused.isEmpty {
                ForEach(Array(r.reused.enumerated()), id: \.offset) { _, group in
                    Section(String(localized: "Dùng chung một mật khẩu (\(group.count) mục)")) { ForEach(group, id: \.self) { link($0) } }
                }
            }
            if !r.old.isEmpty {
                Section(String(localized: "Hơn 1 năm chưa đổi")) { ForEach(r.old, id: \.self) { link($0) } }
            }
            Section {
                Button {
                    Task { await checkPwned() }
                } label: {
                    if checking { ProgressView() } else { Text(String(localized: "Kiểm tra ngay")) }
                }
                .disabled(checking || r.total == 0)
                if let pwnedError { Text(pwnedError).foregroundStyle(.red).font(.callout) }
                if let pwned {
                    let hits = model.entries.filter { (pwned[$0.item.password] ?? 0) > 0 }
                    if hits.isEmpty {
                        Label(String(localized: "Không thấy mật khẩu nào trong các vụ lộ đã biết."), systemImage: "checkmark.shield")
                            .foregroundStyle(.green)
                    } else {
                        ForEach(hits) { e in
                            link(e.id, detail: String(localized: "Lộ \(pwned[e.item.password] ?? 0) lần"))
                        }
                    }
                }
            } header: {
                Text(String(localized: "Kiểm tra mật khẩu đã bị lộ"))
            } footer: {
                Text(String(localized: "So với danh sách hơn 900 triệu mật khẩu bị lộ của Have I Been Pwned. Chỉ 5 ký tự đầu của mã băm SHA-1 mỗi mật khẩu được gửi đi; việc so khớp làm trên máy này, mật khẩu không rời máy."))
            }
        }
        .navigationTitle(String(localized: "Sức khoẻ mật khẩu"))
    }

    @ViewBuilder private func link(_ id: String, detail: String? = nil) -> some View {
        if let e = entry(id) {
            NavigationLink { ItemDetailView(id: id) } label: {
                HStack {
                    VStack(alignment: .leading) {
                        Text(e.item.title.isEmpty ? String(localized: "(không tên)") : e.item.title)
                        Text(e.item.subtitle).font(.caption).foregroundStyle(.secondary)
                    }
                    if let detail { Spacer(); Text(detail).font(.caption).foregroundStyle(.red) }
                }
            }
        }
    }

    private func checkPwned() async {
        checking = true
        pwnedError = nil
        defer { checking = false }
        let passwords = model.entries.filter { $0.item.type == .login || $0.item.type == .wifi }.map(\.item.password)
        do {
            pwned = try await PwnedCheck.counts(passwords)
        } catch {
            pwnedError = String(localized: "Không kiểm tra được: \(error.localizedDescription)")
        }
    }
}
