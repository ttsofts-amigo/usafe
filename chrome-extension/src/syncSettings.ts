// Phần "Đồng bộ giữa các thiết bị" trong trang cài đặt.
import { DecryptError } from "./core/crypto";
import { SyncApi, SyncError, createAccount, loginAccount, normalizeServer, syncOnce } from "./core/sync";
import { unlockVault } from "./core/vault";
import {
  chromeSyncStore, loadSyncState, loadVault, peekKey, rememberKey, saveSyncState, saveVaultAndSync, withVaultLock,
} from "./storage";
import { errorText, field, h, toast } from "./ui";

const defaultDevice = () => {
  const p = (navigator as any).userAgentData?.platform || navigator.platform || "máy tính";
  return `Chrome trên ${p}`;
};

export async function syncSection(reload: () => void): Promise<HTMLElement> {
  const state = await loadSyncState();
  const box = h("div", { class: "section" }, h("h2", {}, "Đồng bộ giữa các thiết bị"));
  const err = h("p", { class: "error" });

  if (!state.config) {
    const server = h("input", { type: "url", placeholder: "https://…", autocomplete: "off" });
    const account = h("input", { type: "text", placeholder: "ví dụ: andy", autocomplete: "off" });
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    const device = h("input", { type: "text", value: defaultDevice() });
    const code = h("input", { type: "text", autocomplete: "off" });
    const hasVault = !!(await loadVault());

    const connect = async (mode: "create" | "login", btn: HTMLButtonElement) => {
      err.textContent = "";
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Đang kết nối…";
      try {
        const api = new SyncApi(normalizeServer(server.value));
        const acct = account.value.trim();
        if (!acct) throw new SyncError("Nhập tên tài khoản.");
        if (mode === "create") {
          const file = await loadVault();
          if (!file) throw new SyncError("Chưa có kho trong Chrome. Tạo kho trước, hoặc chọn Đăng nhập.");
          const key = await unlockVault(file, pw.value).catch((e) => {
            throw e instanceof DecryptError ? new SyncError("Sai master password của kho trong Chrome.") : e;
          });
          const { state: next } = await createAccount({ api, file, password: pw.value, account: acct, device: device.value, signupCode: code.value });
          await saveSyncState(next);
          await rememberKey(key);
          await syncOnce(chromeSyncStore, key);
        } else {
          const file = await loadVault();
          const localKey = file ? await peekKey() : null;
          if (file && !localKey) throw new SyncError("Mở khoá extension trước (bấm biểu tượng uSafe), để gộp kho trong Chrome vào tài khoản.");
          if (file && !confirm(
            `Kho trong Chrome (${file.items.length} mục) sẽ được gộp vào tài khoản "${acct}". ` +
            "Từ nay mở uSafe trong Chrome bằng master password của tài khoản. Tiếp tục?")) return;
          const r = await loginAccount({ api, password: pw.value, account: acct, device: device.value,
            local: file && localKey ? { file, vaultKey: localKey } : null });
          await withVaultLock(() => saveVaultAndSync(r.file, r.state));
          await rememberKey(r.vaultKey);
          await syncOnce(chromeSyncStore, r.vaultKey);
        }
        pw.value = "";
        toast("Đã kết nối và đồng bộ");
        reload();
      } catch (e) {
        err.textContent = errorText(e);
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    };

    const createBtn = h("button", { class: "primary" }, "Tạo tài khoản từ kho này");
    const loginBtn = h("button", { class: hasVault ? "" : "primary" }, "Đăng nhập tài khoản đã có");
    createBtn.addEventListener("click", () => connect("create", createBtn));
    loginBtn.addEventListener("click", () => connect("login", loginBtn));
    box.append(
      h("p", {}, "Dùng chung kho trên Chrome và iPhone qua máy chủ đồng bộ của bạn. Máy chủ chỉ nhận dữ liệu đã mã hoá; " +
        "đăng nhập bằng tên tài khoản và master password, nhưng master password không bao giờ rời khỏi máy này."),
      field("Địa chỉ máy chủ", server),
      field("Tên tài khoản", account),
      field("Master password", pw),
      field("Tên thiết bị này", device),
      field("Mã đăng ký (chỉ khi tạo tài khoản, nếu máy chủ yêu cầu)", code),
      h("p", { class: "muted" }, hasVault
        ? "Máy đầu tiên: chọn Tạo tài khoản, master password của kho này sẽ là mật khẩu tài khoản. Máy sau: chọn Đăng nhập."
        : "Chưa có kho trong Chrome: chọn Đăng nhập để tải kho từ tài khoản về."),
      err,
      h("div", { class: "actions" }, hasVault ? createBtn : null, loginBtn),
    );
    return box;
  }

  // Đã kết nối
  const c = state.config;
  const status = h("p", { class: state.lastError ? "error" : "muted" },
    state.needsLogin ? "Máy chủ không nhận phiên đăng nhập của máy này nữa (có thể master password đã đổi ở máy khác). Đăng nhập lại bên dưới."
      : state.lastError ? `Lần đồng bộ gần nhất bị lỗi: ${state.lastError}`
        : state.lastSyncAt ? `Đồng bộ lần cuối: ${new Date(state.lastSyncAt).toLocaleString("vi")}` : "Chưa đồng bộ lần nào.");
  box.append(
    h("p", {}, `Đang đồng bộ với ${c.server}, tài khoản "${c.account}", thiết bị "${c.device}".`),
    status, err);

  if (state.needsLogin) {
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    const btn = h("button", { class: "primary" }, "Đăng nhập lại");
    btn.addEventListener("click", async () => {
      err.textContent = "";
      btn.disabled = true;
      try {
        const file = await loadVault();
        const localKey = await peekKey();
        if (file && !localKey) throw new SyncError("Mở khoá extension trước (bằng master password cũ của máy này), rồi đăng nhập lại.");
        const r = await loginAccount({ api: new SyncApi(c.server), password: pw.value, account: c.account, device: c.device,
          local: file && localKey ? { file, vaultKey: localKey } : null });
        await withVaultLock(async () => {
          // Giữ trạng thái đã đồng bộ nếu vẫn cùng khoá kho, để không phải tải lại từ đầu.
          const old = await loadSyncState();
          const sameKey = localKey && localKey.every((x, i) => x === r.vaultKey[i]);
          await saveVaultAndSync(r.file, sameKey ? { ...old, config: r.state.config, needsLogin: false, lastError: undefined } : r.state);
        });
        await rememberKey(r.vaultKey);
        await syncOnce(chromeSyncStore, r.vaultKey);
        toast("Đã đăng nhập lại");
        reload();
      } catch (e) {
        err.textContent = errorText(e);
        btn.disabled = false;
      }
    });
    box.append(field("Master password hiện tại của tài khoản", pw), h("div", { class: "actions" }, btn));
  }

  const devices = h("div", {});
  const showDevices = async () => {
    try {
      const a = await new SyncApi(c.server, c.token).account();
      devices.replaceChildren(h("h2", {}, `Thiết bị đang đăng nhập (${a.items} mục trên máy chủ)`),
        h("ul", { class: "devices" }, ...a.devices.map((d) =>
          h("li", {}, `${d.device}${d.current ? " (máy này)" : ""}, dùng lần cuối ${new Date(d.lastUsed).toLocaleString("vi")}`))),
        h("div", { class: "actions" }, h("button", { onclick: async () => {
          if (!confirm("Đăng xuất mọi thiết bị khác khỏi tài khoản đồng bộ? Các máy đó vẫn giữ kho đã có, nhưng phải đăng nhập lại mới đồng bộ tiếp.")) return;
          await new SyncApi(c.server, c.token).logoutOthers();
          toast("Đã đăng xuất các thiết bị khác");
          void showDevices();
        } }, "Đăng xuất thiết bị khác")));
    } catch (e) {
      devices.replaceChildren(h("p", { class: "error" }, errorText(e)));
    }
  };

  box.append(
    h("div", { class: "actions" },
      h("button", { onclick: () => void showDevices() }, "Xem thiết bị"),
      h("button", { class: "danger", onclick: async () => {
        if (!confirm("Ngắt đồng bộ trên máy này? Kho trong Chrome giữ nguyên, dữ liệu trên máy chủ giữ nguyên.")) return;
        await new SyncApi(c.server, c.token).logout().catch(() => {});
        await withVaultLock(async () => saveSyncState({ ...(await loadSyncState()), config: null, synced: {}, lastSeq: 0 }));
        reload();
      } }, "Ngắt đồng bộ"),
      state.needsLogin ? null : h("button", { class: "primary", onclick: async () => {
        err.textContent = "";
        const key = await peekKey();
        if (!key) return void (err.textContent = "Mở khoá extension trước (bấm biểu tượng uSafe).");
        try {
          const r = await syncOnce(chromeSyncStore, key);
          toast(`Đã đồng bộ: nhận ${r.pulled}, gửi ${r.pushed}` + (r.conflicts ? `, ${r.conflicts} mục sửa ở hai nơi (đã giữ cả hai bản)` : ""));
        } catch (e) {
          err.textContent = errorText(e);
        }
        reload();
      } }, "Đồng bộ ngay")),
    devices);
  return box;
}
