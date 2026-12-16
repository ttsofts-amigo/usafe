// Phần "Đồng bộ giữa các thiết bị" trong trang cài đặt.
import qrcode from "qrcode-generator";
import { SyncApi, SyncError, connectLink, loginAccount, syncOnce } from "./core/sync";
import {
  chromeSyncStore, loadSyncState, loadVault, peekKey, rememberKey, saveSyncState, saveVaultAndSync, withVaultLock,
} from "./storage";
import { errorText, field, h, toast } from "./ui";
import { locale, t } from "./i18n";
import { accountForm, enableSync } from "./syncConnect";

export async function syncSection(reload: () => void): Promise<HTMLElement> {
  const state = await loadSyncState();
  const box = h("div", { class: "section" }, h("h2", {}, t().syncTitle));
  const err = h("p", { class: "error" });

  if (!state.config) {
    const form = accountForm();
    const hasVault = !!(await loadVault());
    const btn = h("button", { class: "primary" }, hasVault ? t().enableSync : t().loginAccount);
    btn.addEventListener("click", async () => {
      err.textContent = "";
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = t().connecting;
      try {
        const r = await enableSync({ ...form.values(), confirmMerge: (n, a) => confirm(t().confirmMerge(n, a)) });
        if (r === "cancelled") return;
        form.clearPassword();
        toast(r === "created" ? t().accountCreated : t().connected);
        reload();
      } catch (e) {
        err.textContent = errorText(e);
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
    box.append(
      h("p", {}, t().syncIntro),
      ...form.nodes,
      h("p", { class: "muted" }, hasVault ? t().syncHintVault : t().syncHintNoVault),
      err,
      h("div", { class: "actions" }, btn),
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

  const qrBox = h("div", {});
  const showQr = () => {
    const qr = qrcode(0, "M");
    qr.addData(connectLink(c.server, c.account));
    qr.make();
    qrBox.replaceChildren(
      h("h2", {}, t().addDeviceTitle),
      h("img", { class: "qr", src: qr.createDataURL(5, 2), alt: t().addDeviceTitle }),
      h("ol", { class: "steps" }, h("li", {}, t().addDeviceStep1), h("li", {}, t().addDeviceStep2), h("li", {}, t().addDeviceStep3)),
      h("p", { class: "muted" }, t().addDeviceManual(c.account)));
  };

  box.append(
    h("div", { class: "actions" },
      h("button", { onclick: showQr }, t().addDevice),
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
    qrBox,
    devices);
  return box;
}
