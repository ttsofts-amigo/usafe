// Trang cài đặt (mở trong tab riêng): tự khoá, xuất/nhập file vault, đổi master password, xoá kho.
// Nhập file nằm ở đây vì cửa sổ popup tự đóng khi Chrome mở hộp chọn file.
import { DecryptError } from "./core/crypto";
import { changeMasterPassword, createVault, decryptAll, newItemId, parseVaultFile, unlockVault, upsertItem, VaultFile, VaultItem } from "./core/vault";
import { applyLockMode, getKey, loadSettings, LockMode, loadSyncState, loadVault, lock, rememberKey, removeVault, saveSettings, saveVault, saveVaultAndSync, updateVault, withVaultLock } from "./storage";
import { importCsv, newOnly } from "./core/csv";
import { analyzeHealth } from "./core/health";
import { pwnedCounts } from "./core/pwned";
import { hostOf } from "./core/match";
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

  // Khoá kho
  const mode = h("select", {},
    ...(["never", "restart", "timeout"] as const).map((m) => h("option", { value: m, selected: settings.lockMode === m }, t().lockModes[m])));
  const minutes = h("input", { type: "number", min: 1, max: 240, value: settings.autoLockMinutes });
  const minutesField = field(t().autoLockMinutes, minutes);
  const note = h("p", { class: "muted" });
  const refresh = () => {
    minutesField.style.display = (mode as HTMLSelectElement).value === "timeout" ? "" : "none";
    note.textContent = t().lockModeNotes[(mode as HTMLSelectElement).value as LockMode];
  };
  mode.addEventListener("change", refresh);
  refresh();
  sections.push(h("div", { class: "section" },
    h("h2", {}, t().autoLock),
    field(t().lockModeLabel, mode),
    minutesField,
    note,
    h("div", { class: "actions" }, h("button", { class: "primary", onclick: async () => {
      const m = Math.round(Number(minutes.value));
      const lockMode = (mode as HTMLSelectElement).value as LockMode;
      if (lockMode === "timeout" && !(m >= 1 && m <= 240)) return toast(t().autoLockRange);
      Object.assign(settings, { lockMode, autoLockMinutes: m >= 1 && m <= 240 ? m : settings.autoLockMinutes });
      await saveSettings(settings);
      await applyLockMode();
      toast(t().saved);
    } }, t().save))));

  // Hỏi lưu mật khẩu
  sections.push(captureSection(settings));

  // Các phần cần kho đang mở: sức khoẻ mật khẩu, nhập CSV.
  const key = file ? await getKey() : null;
  if (file) {
    if (!key) {
      sections.push(h("div", { class: "section" }, h("h2", {}, t().healthTitle), h("p", { class: "muted" }, t().needUnlockHere)));
      sections.push(h("div", { class: "section" }, h("h2", {}, t().csvTitle), h("p", { class: "muted" }, t().needUnlockHere)));
    } else {
      const entries = await decryptAll(key, file);
      sections.push(healthSection(entries));
      sections.push(csvSection(key, entries.map((e) => e.item)));
    }
  } else {
    // Chưa có kho: nhập CSV (từ LastPass, Chrome…) và tạo kho mới trong một bước.
    sections.push(csvNewVaultSection());
  }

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
        const text = await f.text();
        if (!text.trimStart().startsWith("{")) throw new Error(t().csvUseOther);
        const incoming = parseVaultFile(JSON.parse(text));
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

function captureSection(settings: Awaited<ReturnType<typeof loadSettings>>) {
  const on = h("input", { type: "checkbox", checked: settings.captureLogins });
  on.addEventListener("change", async () => {
    settings.captureLogins = on.checked;
    await saveSettings(settings);
    toast(t().saved);
  });
  const inline = h("input", { type: "checkbox", checked: settings.inlineFill });
  inline.addEventListener("change", async () => {
    settings.inlineFill = inline.checked;
    await saveSettings(settings);
    toast(t().saved);
  });
  const list = h("div", { class: "list" });
  const draw = () => list.replaceChildren(...(settings.neverSave.length
    ? settings.neverSave.map((host) => h("div", { class: "item" },
      h("div", { class: "text" }, h("div", { class: "title" }, host)),
      h("button", { onclick: async () => {
        settings.neverSave = settings.neverSave.filter((x) => x !== host);
        await saveSettings(settings);
        draw();
      } }, t().remove)))
    : [h("div", { class: "item muted" }, t().neverEmpty)]));
  draw();
  return h("div", { class: "section" },
    h("h2", {}, t().captureSection),
    h("label", { class: "row" }, on, h("span", {}, t().captureEnable)),
    h("p", { class: "muted" }, t().captureExplain),
    h("label", { class: "row" }, inline, h("span", {}, t().inlineEnable)),
    h("p", { class: "muted" }, t().inlineExplain),
    h("p", {}, t().neverList), list);
}

type Entry = { id: string; item: VaultItem };

function healthSection(entries: Entry[]) {
  const r = analyzeHealth(entries);
  const reusedIds = new Set(r.reused.flat());
  const byId = new Map(entries.map((e) => [e.id, e.item]));
  const label = (id: string) => {
    const it = byId.get(id)!;
    const host = it.urls.map(hostOf).find(Boolean) ?? "";
    return `${it.title || host || t().untitled}${it.username ? ` (${it.username})` : ""}`;
  };
  const flagged = [...new Set([...r.weak, ...reusedIds, ...r.old])];
  const pwnedList = h("ul", { class: "health-list" });
  const pwnedMsg = h("p", {});
  const badges = new Map<string, HTMLElement>();
  const row = (id: string) => {
    const tags = h("span", {});
    if (r.weak.includes(id)) tags.append(h("span", { class: "badge bad" }, t().healthWeak));
    if (reusedIds.has(id)) tags.append(h("span", { class: "badge bad" }, t().healthReused));
    if (r.old.includes(id)) tags.append(h("span", { class: "badge" }, t().healthOld));
    badges.set(id, tags);
    return h("li", {}, label(id), tags);
  };
  const reusedCount = reusedIds.size;
  const pwnedBtn = h("button", {}, t().pwnedRun);
  pwnedBtn.addEventListener("click", async () => {
    pwnedBtn.disabled = true;
    pwnedBtn.textContent = t().pwnedRunning;
    pwnedMsg.className = "";
    try {
      const withPw = entries.filter((e) => e.item.password);
      const counts = await pwnedCounts(withPw.map((e) => e.item.password));
      const hit = withPw.filter((e) => (counts.get(e.item.password) ?? 0) > 0);
      pwnedMsg.textContent = hit.length ? t().pwnedFound(hit.length) : t().pwnedNone;
      pwnedMsg.className = hit.length ? "error" : "";
      pwnedList.replaceChildren(...hit.map((e) => h("li", {}, label(e.id), h("span", { class: "badge bad" }, `${t().healthPwned} · ${t().pwnedTimes(counts.get(e.item.password)!)}`))));
    } catch (ex) {
      pwnedMsg.textContent = t().pwnedFailed(errorText(ex));
      pwnedMsg.className = "error";
    } finally {
      pwnedBtn.disabled = false;
      pwnedBtn.textContent = t().pwnedRun;
    }
  });
  // Danh sách có thể rất dài: mặc định chỉ hiện tóm tắt, bấm nút mới mở chi tiết (dựng lúc mở).
  const details = h("div", { hidden: true });
  const toggle = h("button", { type: "button" }, t().healthShow(flagged.length));
  toggle.addEventListener("click", () => {
    if (!details.childElementCount) details.append(h("ul", { class: "health-list" }, ...flagged.map(row)), h("p", { class: "muted" }, t().healthFix));
    details.hidden = !details.hidden;
    toggle.textContent = details.hidden ? t().healthShow(flagged.length) : t().healthHide;
  });
  return h("div", { class: "section" },
    h("h2", {}, t().healthTitle),
    h("p", {}, flagged.length ? t().healthSummary(r.weak.length, reusedCount, r.old.length, r.total) : t().healthAllGood),
    flagged.length ? h("div", { class: "actions" }, toggle) : null,
    details,
    h("h2", {}, t().pwnedTitle),
    h("p", { class: "muted" }, t().pwnedExplain),
    h("div", { class: "actions" }, pwnedBtn),
    pwnedMsg, pwnedList);
}

function csvSection(key: Uint8Array, existing: VaultItem[]) {
  const picker = h("input", { type: "file", accept: ".csv,text/csv" });
  const msg = h("p", {});
  const actions = h("div", { class: "actions" });
  picker.addEventListener("change", async () => {
    msg.className = "";
    msg.textContent = "";
    actions.replaceChildren();
    const f = picker.files?.[0];
    if (!f) return;
    try {
      const parsed = importCsv(await f.text());
      const { add, duplicates } = newOnly(existing, parsed.items);
      if (!add.length) return void (msg.textContent = t().csvNothing);
      msg.textContent = t().csvFound(add.length, parsed.format, duplicates);
      actions.replaceChildren(h("button", { class: "primary", onclick: async (e: Event) => {
        (e.target as HTMLButtonElement).disabled = true;
        await updateVault(async (file) => {
          let next = file;
          for (const it of add) next = await upsertItem(next, key, newItemId(), it);
          return next;
        });
        void chrome.runtime.sendMessage({ type: "sync" }).catch(() => {});
        toast(t().csvImported(add.length));
        setTimeout(() => location.reload(), 900);
      } }, t().csvImport(add.length)));
    } catch (ex) {
      msg.className = "error";
      msg.textContent = errorText(ex) === "csv-unknown" ? t().csvUnknown : errorText(ex);
    }
  });
  return h("div", { class: "section" },
    h("h2", {}, t().csvTitle),
    h("p", {}, t().csvHelp),
    h("p", { class: "error" }, t().csvWarn),
    field(t().file, picker), msg, actions);
}

function csvNewVaultSection() {
  const picker = h("input", { type: "file", accept: ".csv,text/csv" });
  const pw = h("input", { type: "password", autocomplete: "new-password" });
  const pw2 = h("input", { type: "password", autocomplete: "new-password" });
  const ack = h("input", { type: "checkbox" });
  const msg = h("p", {});
  const btn = h("button", { class: "primary", disabled: true }, t().csvCreateAndImport(0));
  let items: VaultItem[] = [];
  picker.addEventListener("change", async () => {
    msg.className = "";
    msg.textContent = "";
    items = [];
    btn.disabled = true;
    const f = picker.files?.[0];
    if (!f) return;
    try {
      const parsed = importCsv(await f.text());
      items = newOnly([], parsed.items).add;
      if (!items.length) return void (msg.textContent = t().csvNothing);
      msg.textContent = t().csvFound(items.length, parsed.format, 0);
      btn.textContent = t().csvCreateAndImport(items.length);
      btn.disabled = false;
    } catch (ex) {
      msg.className = "error";
      msg.textContent = errorText(ex) === "csv-unknown" ? t().csvUnknown : errorText(ex);
    }
  });
  btn.addEventListener("click", async () => {
    msg.className = "error";
    if ([...pw.value].length < 10) return void (msg.textContent = t().minLength(10));
    if (pw.value !== pw2.value) return void (msg.textContent = t().mismatch);
    if (!ack.checked) return void (msg.textContent = t().setupNeedAck);
    btn.disabled = true;
    btn.textContent = t().creating;
    const created = await createVault(pw.value);
    let next = created.file;
    for (const it of items) next = await upsertItem(next, created.vaultKey, newItemId(), it);
    await saveVault(next);
    await rememberKey(created.vaultKey);
    toast(t().csvImported(items.length));
    setTimeout(() => location.reload(), 900);
  });
  return h("div", { class: "section" },
    h("h2", {}, t().csvTitle),
    h("p", {}, t().csvNewHelp),
    h("p", { class: "error" }, t().csvWarn),
    field(t().file, picker),
    field(t().masterPassword, pw),
    field(t().repeat, pw2),
    h("label", { class: "row" }, ack, h("span", {}, t().setupAck)),
    msg,
    h("div", { class: "actions" }, btn));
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
