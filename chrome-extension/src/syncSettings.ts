// Phần "Đồng bộ giữa các thiết bị" trong trang cài đặt.
import { DecryptError } from "./core/crypto";
import { SyncApi, SyncError, createAccount, loginAccount, normalizeServer, syncOnce } from "./core/sync";
import { unlockVault } from "./core/vault";
import {
  chromeSyncStore, loadSyncState, loadVault, peekKey, rememberKey, saveSyncState, saveVaultAndSync, withVaultLock,
} from "./storage";
import { errorText, field, h, toast } from "./ui";
import { locale, t } from "./i18n";

const defaultDevice = () => {
  const p = (navigator as any).userAgentData?.platform || navigator.platform || t().computer;
  return t().defaultDevice(p);
};

export async function syncSection(reload: () => void): Promise<HTMLElement> {
  const state = await loadSyncState();
  const box = h("div", { class: "section" }, h("h2", {}, t().syncTitle));
  const err = h("p", { class: "error" });

  if (!state.config) {
    const server = h("input", { type: "url", placeholder: "https://…", autocomplete: "off" });
    const account = h("input", { type: "text", placeholder: t().accountExample, autocomplete: "off" });
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    const device = h("input", { type: "text", value: defaultDevice() });
    const code = h("input", { type: "text", autocomplete: "off" });
    const hasVault = !!(await loadVault());

    const connect = async (mode: "create" | "login", btn: HTMLButtonElement) => {
      err.textContent = "";
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = t().connecting;
      try {
        const api = new SyncApi(normalizeServer(server.value));
        const acct = account.value.trim();
        if (!acct) throw new SyncError(t().needAccount);
        if (mode === "create") {
          const file = await loadVault();
          if (!file) throw new SyncError(t().noVaultYet);
          const key = await unlockVault(file, pw.value).catch((e) => {
            throw e instanceof DecryptError ? new SyncError(t().wrongLocalMaster) : e;
          });
          const { state: next } = await createAccount({ api, file, password: pw.value, account: acct, device: device.value, signupCode: code.value });
          await saveSyncState(next);
          await rememberKey(key);
          await syncOnce(chromeSyncStore, key);
        } else {
          const file = await loadVault();
          const localKey = file ? await peekKey() : null;
          if (file && !localKey) throw new SyncError(t().unlockToMerge);
          if (file && !confirm(t().confirmMerge(file.items.length, acct))) return;
          const r = await loginAccount({ api, password: pw.value, account: acct, device: device.value,
            local: file && localKey ? { file, vaultKey: localKey } : null });
          await withVaultLock(() => saveVaultAndSync(r.file, r.state));
          await rememberKey(r.vaultKey);
          await syncOnce(chromeSyncStore, r.vaultKey);
        }
        pw.value = "";
        toast(t().connected);
        reload();
      } catch (e) {
        err.textContent = errorText(e);
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    };

    const createBtn = h("button", { class: "primary" }, t().createAccount);
    const loginBtn = h("button", { class: hasVault ? "" : "primary" }, t().loginAccount);
    createBtn.addEventListener("click", () => connect("create", createBtn));
    loginBtn.addEventListener("click", () => connect("login", loginBtn));
    box.append(
      h("p", {}, t().syncIntro),
      field(t().serverUrl, server),
      field(t().accountName, account),
      field(t().masterPassword, pw),
      field(t().deviceName, device),
      field(t().signupCode, code),
      h("p", { class: "muted" }, hasVault ? t().syncHintVault : t().syncHintNoVault),
      err,
      h("div", { class: "actions" }, hasVault ? createBtn : null, loginBtn),
    );
    return box;
  }

  // Đã kết nối
  const c = state.config;
  const status = h("p", { class: state.lastError ? "error" : "muted" },
    state.needsLogin ? t().sessionRejected
      : state.lastError ? t().lastSyncError(state.lastError)
        : state.lastSyncAt ? t().lastSync(new Date(state.lastSyncAt).toLocaleString(locale())) : t().neverSynced);
  box.append(
    h("p", {}, t().syncingWith(c.server, c.account, c.device)),
    status, err);

  if (state.needsLogin) {
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    const btn = h("button", { class: "primary" }, t().relogin);
    btn.addEventListener("click", async () => {
      err.textContent = "";
      btn.disabled = true;
      try {
        const file = await loadVault();
        const localKey = await peekKey();
        if (file && !localKey) throw new SyncError(t().unlockToRelogin);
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
        toast(t().reloggedIn);
        reload();
      } catch (e) {
        err.textContent = errorText(e);
        btn.disabled = false;
      }
    });
    box.append(field(t().accountMaster, pw), h("div", { class: "actions" }, btn));
  }

  const devices = h("div", {});
  const showDevices = async () => {
    try {
      const a = await new SyncApi(c.server, c.token).account();
      devices.replaceChildren(h("h2", {}, t().devicesTitle(a.items)),
        h("ul", { class: "devices" }, ...a.devices.map((d) =>
          h("li", {}, t().deviceLine(d.device, !!d.current, new Date(d.lastUsed).toLocaleString(locale()))))),
        h("div", { class: "actions" }, h("button", { onclick: async () => {
          if (!confirm(t().confirmLogoutOthers)) return;
          await new SyncApi(c.server, c.token).logoutOthers();
          toast(t().loggedOutOthers);
          void showDevices();
        } }, t().logoutOthers)));
    } catch (e) {
      devices.replaceChildren(h("p", { class: "error" }, errorText(e)));
    }
  };

  box.append(
    h("div", { class: "actions" },
      h("button", { onclick: () => void showDevices() }, t().showDevices),
      h("button", { class: "danger", onclick: async () => {
        if (!confirm(t().confirmDisconnect)) return;
        await new SyncApi(c.server, c.token).logout().catch(() => {});
        await withVaultLock(async () => saveSyncState({ ...(await loadSyncState()), config: null, synced: {}, lastSeq: 0 }));
        reload();
      } }, t().disconnect),
      state.needsLogin ? null : h("button", { class: "primary", onclick: async () => {
        err.textContent = "";
        const key = await peekKey();
        if (!key) return void (err.textContent = t().unlockFirst);
        try {
          const r = await syncOnce(chromeSyncStore, key);
          toast(t().syncedSummary(r.pulled, r.pushed, r.conflicts));
        } catch (e) {
          err.textContent = errorText(e);
        }
        reload();
      } }, t().syncNow)),
    devices);
  return box;
}
