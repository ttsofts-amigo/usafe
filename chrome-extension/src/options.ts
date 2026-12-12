// Trang cài đặt (mở trong tab riêng): tự khoá, xuất/nhập file vault, đổi master password, xoá kho.
// Nhập file nằm ở đây vì cửa sổ popup tự đóng khi Chrome mở hộp chọn file.
import { DecryptError } from "./core/crypto";
import { changeMasterPassword, parseVaultFile, unlockVault, VaultFile } from "./core/vault";
import { loadSettings, loadSyncState, loadVault, lock, removeVault, saveSettings, saveVault, saveVaultAndSync, withVaultLock } from "./storage";
import { SyncApi, changePasswordSynced } from "./core/sync";
import { syncSection } from "./syncSettings";
import { errorText, field, h, render, toast } from "./ui";

const app = document.getElementById("app")!;

async function start() {
  const file = await loadVault();
  const settings = await loadSettings();
  const sync = await loadSyncState();
  const sections: Node[] = [h("h1", {}, "Cài đặt uSafe")];

  // Tự khoá
  const minutes = h("input", { type: "number", min: 1, max: 240, value: settings.autoLockMinutes });
  sections.push(h("div", { class: "section" },
    h("h2", {}, "Tự khoá"),
    field("Khoá sau bao nhiêu phút không dùng", minutes),
    h("p", { class: "muted" }, "Kho cũng tự khoá khi bạn khoá màn hình máy tính hoặc tắt Chrome."),
    h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
      const m = Math.round(Number(minutes.value));
      if (!(m >= 1 && m <= 240)) return toast("Chọn từ 1 đến 240 phút");
      await saveSettings({ ...settings, autoLockMinutes: m });
      toast("Đã lưu");
    } }, "Lưu"))));

  // Đồng bộ
  sections.push(await syncSection(() => location.reload()));

  // Xuất
  if (file) {
    sections.push(h("div", { class: "section" },
      h("h2", {}, "Sao lưu và chuyển sang máy khác"),
      h("p", {}, "File xuất ra vẫn được mã hoá bằng master password hiện tại. Dùng để sao lưu, hoặc nhập vào app iOS."),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: () => exportFile(file) }, "Xuất file vault"))));
  }

  // Nhập
  if (sync.config) {
    sections.push(h("div", { class: "section" },
      h("h2", {}, "Nhập file vault"),
      h("p", { class: "muted" }, "Đang bật đồng bộ nên không nhập file thay kho được (việc đó sẽ xoá các mục trên mọi thiết bị). " +
        "Muốn nhập, hãy ngắt đồng bộ trước.")));
  }
  const picker = h("input", { type: "file", accept: ".json,application/json" });
  const importPw = h("input", { type: "password", autocomplete: "off" });
  const importErr = h("p", { class: "error" });
  if (!sync.config) sections.push(h("div", { class: "section" },
    h("h2", {}, "Nhập file vault"),
    h("p", { class: file ? "error" : "muted" }, file
      ? "Nhập sẽ thay toàn bộ kho hiện tại trong Chrome bằng nội dung file. Hãy xuất bản sao lưu trước."
      : "Chọn file vault đã xuất từ app iOS hoặc từ Chrome trên máy khác."),
    field("File", picker),
    field("Master password của file đó", importPw),
    importErr,
    h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
      importErr.textContent = "";
      try {
        const f = picker.files?.[0];
        if (!f) throw new Error("Chưa chọn file.");
        const incoming = parseVaultFile(JSON.parse(await f.text()));
        (await unlockVault(incoming, importPw.value)).fill(0); // kiểm tra mật khẩu đúng
        if (file && !confirm(`Thay kho hiện tại (${file.items.length} mục) bằng file này (${incoming.items.length} mục)?`)) return;
        await lock();
        await saveVault(incoming);
        toast("Đã nhập. Mở extension để dùng.");
        setTimeout(() => location.reload(), 800);
      } catch (ex) {
        importErr.textContent = ex instanceof DecryptError ? "Sai master password của file." : errorText(ex);
      }
    } }, "Nhập"))));

  // Đổi master password
  if (file) {
    const oldPw = h("input", { type: "password", autocomplete: "current-password" });
    const newPw = h("input", { type: "password", autocomplete: "new-password" });
    const newPw2 = h("input", { type: "password", autocomplete: "new-password" });
    const err = h("p", { class: "error" });
    sections.push(h("div", { class: "section" },
      h("h2", {}, "Đổi master password"),
      field("Mật khẩu hiện tại", oldPw), field("Mật khẩu mới", newPw), field("Nhập lại mật khẩu mới", newPw2), err,
      h("p", { class: "muted" }, sync.config
        ? "Mật khẩu được đổi cả trên máy chủ đồng bộ. Các thiết bị khác sẽ phải đăng nhập lại bằng mật khẩu mới. File đã xuất trước đây vẫn mở bằng mật khẩu cũ."
        : "Sau khi đổi, file đã xuất trước đây vẫn mở bằng mật khẩu cũ. Nếu dùng cả app iOS, hãy xuất file mới và nhập lại vào iPhone."),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
        err.textContent = "";
        if ([...newPw.value].length < 10) return void (err.textContent = "Mật khẩu mới cần ít nhất 10 ký tự.");
        if (newPw.value !== newPw2.value) return void (err.textContent = "Hai lần nhập không giống nhau.");
        try {
          await withVaultLock(async () => {
            const current = (await loadVault())!;
            const st = await loadSyncState();
            if (st.config) {
              if (st.needsLogin) throw new Error("Đăng nhập lại tài khoản đồng bộ trước, rồi mới đổi mật khẩu.");
              const r = await changePasswordSynced({ api: new SyncApi(st.config.server, st.config.token), file: current, state: st,
                oldPassword: oldPw.value, newPassword: newPw.value });
              await saveVaultAndSync(r.file, r.state);
            } else {
              await saveVault(await changeMasterPassword(current, oldPw.value, newPw.value));
            }
          });
          await lock();
          toast("Đã đổi master password");
          oldPw.value = newPw.value = newPw2.value = "";
        } catch (ex) {
          err.textContent = ex instanceof DecryptError ? "Sai mật khẩu hiện tại." : errorText(ex);
        }
      } }, "Đổi"))));

    sections.push(h("div", { class: "section" },
      h("h2", {}, "Xoá kho trong Chrome"),
      h("p", {}, sync.config
        ? "Xoá kho khỏi Chrome này và ngắt đồng bộ trên máy này. Dữ liệu trên máy chủ và các thiết bị khác giữ nguyên."
        : "Xoá vĩnh viễn kho mật khẩu khỏi Chrome này. Không lấy lại được nếu bạn chưa xuất file."),
      h("div", { class: "actions" }, h("button", { class: "danger", onclick: async () => {
        if (prompt('Gõ XOA để xác nhận xoá kho') !== "XOA") return;
        await removeVault();
        location.reload();
      } }, "Xoá kho"))));
  }

  render(app, ...sections);
}

function exportFile(file: VaultFile) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `usafe-${new Date().toISOString().slice(0, 10)}.pmvault.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

start().catch((e) => render(app, h("p", { class: "error" }, errorText(e))));
