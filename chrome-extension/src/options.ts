// Trang cài đặt (mở trong tab riêng): tự khoá, xuất/nhập file vault, đổi master password, xoá kho.
// Nhập file nằm ở đây vì cửa sổ popup tự đóng khi Chrome mở hộp chọn file.
import { DecryptError } from "./core/crypto";
import { changeMasterPassword, parseVaultFile, unlockVault, VaultFile } from "./core/vault";
import { loadSettings, loadSyncState, loadVault, lock, removeVault, saveSettings, saveVault, saveVaultAndSync, withVaultLock } from "./storage";
import { SyncApi, changePasswordSynced } from "./core/sync";
import { syncSection } from "./syncSettings";
import { errorText, field, h, render, toast } from "./ui";
import { locale, t } from "./i18n";

const app = document.getElementById("app")!;

async function start() {
  const file = await loadVault();
  const settings = await loadSettings();
  const sync = await loadSyncState();
  const sections: Node[] = [h("h1", {}, t().settingsTitle)];

  // Tự khoá
  const minutes = h("input", { type: "number", min: 1, max: 240, value: settings.autoLockMinutes });
  sections.push(h("div", { class: "section" },
    h("h2", {}, t().autoLock),
    field(t().autoLockMinutes, minutes),
    h("p", { class: "muted" }, t().autoLockNote),
    h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
      const m = Math.round(Number(minutes.value));
      if (!(m >= 1 && m <= 240)) return toast(t().autoLockRange);
      await saveSettings({ ...settings, autoLockMinutes: m });
      toast(t().saved);
    } }, t().save))));

  // Đồng bộ
  sections.push(await syncSection(() => location.reload()));

  // Xuất
  if (file) {
    sections.push(h("div", { class: "section" },
      h("h2", {}, t().backupTitle),
      h("p", {}, t().backupNote),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: () => exportFile(file) }, t().exportVault))));
  }

  // Nhập
  if (sync.config) {
    sections.push(h("div", { class: "section" },
      h("h2", {}, t().importTitle),
      h("p", { class: "muted" }, t().importBlockedBySync)));
  }
  const picker = h("input", { type: "file", accept: ".json,application/json" });
  const importPw = h("input", { type: "password", autocomplete: "off" });
  const importErr = h("p", { class: "error" });
  if (!sync.config) sections.push(h("div", { class: "section" },
    h("h2", {}, t().importTitle),
    h("p", { class: file ? "error" : "muted" }, file ? t().importReplaceWarning : t().importPick),
    field(t().file, picker),
    field(t().filePassword, importPw),
    importErr,
    h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
      importErr.textContent = "";
      try {
        const f = picker.files?.[0];
        if (!f) throw new Error(t().noFile);
        const incoming = parseVaultFile(JSON.parse(await f.text()));
        (await unlockVault(incoming, importPw.value)).fill(0); // kiểm tra mật khẩu đúng
        if (file && !confirm(t().confirmReplace(file.items.length, incoming.items.length))) return;
        await lock();
        await saveVault(incoming);
        toast(t().imported);
        setTimeout(() => location.reload(), 800);
      } catch (ex) {
        importErr.textContent = ex instanceof DecryptError ? t().wrongFilePassword : errorText(ex);
      }
    } }, t().import))));

  // Đổi master password
  if (file) {
    const oldPw = h("input", { type: "password", autocomplete: "current-password" });
    const newPw = h("input", { type: "password", autocomplete: "new-password" });
    const newPw2 = h("input", { type: "password", autocomplete: "new-password" });
    const err = h("p", { class: "error" });
    sections.push(h("div", { class: "section" },
      h("h2", {}, t().changeTitle),
      field(t().currentPassword, oldPw), field(t().newPassword, newPw), field(t().repeatNewPassword, newPw2), err,
      h("p", { class: "muted" }, sync.config
        ? t().changeNoteSync
        : t().changeNote),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
        err.textContent = "";
        if ([...newPw.value].length < 10) return void (err.textContent = t().newMinLength(10));
        if (newPw.value !== newPw2.value) return void (err.textContent = t().mismatch);
        try {
          await withVaultLock(async () => {
            const current = (await loadVault())!;
            const st = await loadSyncState();
            if (st.config) {
              if (st.needsLogin) throw new Error(t().reloginFirst);
              const r = await changePasswordSynced({ api: new SyncApi(st.config.server, st.config.token), file: current, state: st,
                oldPassword: oldPw.value, newPassword: newPw.value });
              await saveVaultAndSync(r.file, r.state);
            } else {
              await saveVault(await changeMasterPassword(current, oldPw.value, newPw.value));
            }
          });
          await lock();
          toast(t().changed);
          oldPw.value = newPw.value = newPw2.value = "";
        } catch (ex) {
          err.textContent = ex instanceof DecryptError ? t().wrongCurrent : errorText(ex);
        }
      } }, t().change))));

    sections.push(h("div", { class: "section" },
      h("h2", {}, t().removeTitle),
      h("p", {}, sync.config ? t().removeNoteSync : t().removeNote),
      h("div", { class: "actions" }, h("button", { class: "danger", onclick: async () => {
        if (prompt(t().removePrompt)?.trim().toUpperCase() !== t().removeConfirmWord) return;
        await removeVault();
        location.reload();
      } }, t().removeVault))));
  }

  render(app, ...sections);
}

function exportFile(file: VaultFile) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `usafe-${new Date().toISOString().slice(0, 10)}.pmvault.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.documentElement.lang = locale();
document.title = t().settingsTitle;
start().catch((e) => render(app, h("p", { class: "error" }, errorText(e))));
