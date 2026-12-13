// Cửa sổ nhỏ hiện ra khi bấm biểu tượng extension.
import { DecryptError } from "./core/crypto";
import { createVault, decryptAll, deleteItem, newItemId, nowIso, unlockVault, upsertItem, VaultFile, VaultItem } from "./core/vault";
import { hostOf, urlMatches } from "./core/match";
import { DEFAULT_GENERATOR, generatePassword, GeneratorOptions } from "./core/generator";
import { fillCredentials, FillResult } from "./fill";
import { getKey, loadSyncState, loadVault, lock, rememberKey, saveVault, updateVault } from "./storage";
import type { SyncReply } from "./syncRunner";
import { errorText, field, h, render, toast } from "./ui";
import { locale, t } from "./i18n";

const app = document.getElementById("app")!;
const MIN_MASTER = 10;

interface Entry { id: string; item: VaultItem }
interface Tab { id: number; url: string; host: string }

let file: VaultFile | null = null;
let key: Uint8Array | null = null;
let entries: Entry[] = [];
let tab: Tab | null = null;
let query = "";
let onList = false;

async function currentTab(): Promise<Tab | null> {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!t?.id || !t.url) return null;
  try {
    const u = new URL(t.url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { id: t.id, url: t.url, host: u.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

async function start() {
  tab = await currentTab();
  file = await loadVault();
  if (!file) return showSetup();
  key = await getKey();
  if (!key) return showUnlock();
  await afterUnlock();
}

async function afterUnlock(sync = true) {
  entries = (await decryptAll(key!, file!)).sort((a, b) => a.item.title.localeCompare(b.item.title, locale()));
  showList();
  if (sync) requestSync();
}

/** Sửa kho dựa trên bản mới nhất đã lưu (có thể vừa được đồng bộ từ máy khác). */
async function persist(op: (current: VaultFile) => Promise<VaultFile> | VaultFile) {
  file = await updateVault(op);
  await afterUnlock();
}

// ---------- Đồng bộ ----------
let syncLine: HTMLElement | null = null;

async function drawSyncLine(msg?: string) {
  if (!syncLine) return;
  const s = await loadSyncState();
  if (!s.config) { syncLine.textContent = ""; return; }
  syncLine.className = "sync-line" + (s.lastError ? " error" : "");
  syncLine.textContent = msg ?? (s.needsLogin
    ? t().syncStopped
    : s.lastError
      ? t().syncFailed(s.lastError)
      : s.lastSyncAt ? t().syncedAt(new Date(s.lastSyncAt).toLocaleTimeString(locale())) : "");
}

/** Nhờ nền đồng bộ; xong thì vẽ lại danh sách nếu có mục mới. */
function requestSync() {
  void loadSyncState().then((s) => {
    if (!s.config || s.needsLogin) return drawSyncLine();
    void drawSyncLine(t().syncing);
    chrome.runtime.sendMessage({ type: "sync" }).then(async (r: SyncReply | undefined) => {
      if (r?.ok && r.summary?.changed && key && onList) {
        file = await loadVault();
        await afterUnlock(false);
        if (r.summary.conflicts) toast(t().conflictsKept(r.summary.conflicts));
      }
      await drawSyncLine();
    }, () => drawSyncLine());
  });
}

// ---------- Tạo vault ----------
function showSetup() {
  const pw = h("input", { type: "password", autocomplete: "new-password", autofocus: true });
  const pw2 = h("input", { type: "password", autocomplete: "new-password" });
  const ack = h("input", { type: "checkbox" });
  const err = h("p", { class: "error" });
  const btn = h("button", { class: "primary", type: "submit" }, t().createVault);
  const form = h("form", { class: "section" },
    h("h1", {}, t().setupTitle),
    h("p", { class: "muted" }, t().setupIntro(MIN_MASTER)),
    field(t().masterPassword, pw),
    field(t().repeat, pw2),
    h("label", { class: "row" }, ack, h("span", {}, t().setupAck)),
    err,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: () => chrome.runtime.openOptionsPage() }, t().importFromFile),
      h("span", { class: "spacer" }), btn),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if ([...pw.value].length < MIN_MASTER) return void (err.textContent = t().minLength(MIN_MASTER));
    if (pw.value !== pw2.value) return void (err.textContent = t().mismatch);
    if (!ack.checked) return void (err.textContent = t().setupNeedAck);
    btn.disabled = true;
    btn.textContent = t().creating;
    const created = await createVault(pw.value);
    await saveVault(created.file);
    await rememberKey(created.vaultKey);
    file = created.file;
    key = created.vaultKey;
    await afterUnlock();
  });
  render(app, form);
}

// ---------- Mở khoá ----------
function showUnlock() {
  onList = false;
  const pw = h("input", { type: "password", autocomplete: "current-password", autofocus: true });
  const err = h("p", { class: "error" });
  const btn = h("button", { class: "primary", type: "submit" }, t().unlock);
  const form = h("form", { class: "section" },
    h("h1", {}, t().lockedTitle),
    field(t().masterPassword, pw), err,
    h("div", { class: "actions" }, btn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = t().unlocking;
    try {
      key = await unlockVault(file!, pw.value);
      await rememberKey(key);
      await afterUnlock();
    } catch (ex) {
      err.textContent = ex instanceof DecryptError ? t().wrongMaster : errorText(ex);
      btn.disabled = false;
      btn.textContent = t().unlock;
      pw.select();
    }
  });
  render(app, form);
  pw.focus();
}

// ---------- Danh sách ----------
function itemRow(e: Entry, withFill: boolean) {
  const first = e.item.urls.map(hostOf).find(Boolean) ?? "";
  return h("div", { class: "item", onclick: () => showEdit(e) },
    h("div", { class: "text" },
      h("div", { class: "title" }, e.item.title || first || t().untitled),
      h("div", { class: "sub" }, e.item.username || first)),
    withFill ? h("button", { class: "primary", onclick: (ev: Event) => { ev.stopPropagation(); void fill(e); } }, t().fill) : null,
    h("button", { class: "icon", title: t().copyPassword, onclick: (ev: Event) => { ev.stopPropagation(); void copy(e.item.password, t().copiedPassword); } }, "⧉"),
  );
}

function matches(e: Entry, q: string) {
  if (!q) return true;
  const hay = `${e.item.title} ${e.item.username} ${e.item.urls.join(" ")} ${e.item.notes}`.toLocaleLowerCase(locale());
  return q.toLocaleLowerCase(locale()).split(/\s+/).every((w) => hay.includes(w));
}

function showList() {
  onList = true;
  syncLine = h("p", { class: "sync-line" });
  void drawSyncLine();
  const search = h("input", { type: "search", placeholder: t().search, value: query, autofocus: true });
  const body = h("div", { class: "body" });
  const draw = () => {
    const forTab = tab ? entries.filter((e) => urlMatches(tab!.url, e.item.urls)) : [];
    const shown = entries.filter((e) => matches(e, query));
    const nodes: Node[] = [];
    if (tab && !query) {
      nodes.push(h("h2", {}, t().forSite(tab.host)));
      nodes.push(forTab.length
        ? h("div", { class: "list" }, ...forTab.map((e) => itemRow(e, true)))
        : h("p", { class: "muted" }, t().noneForSite));
      nodes.push(h("h2", {}, t().all(entries.length)));
    }
    nodes.push(shown.length
      ? h("div", { class: "list" }, ...shown.map((e) => itemRow(e, false)))
      : h("p", { class: "muted" }, entries.length ? t().notFound : t().emptyVault));
    body.replaceChildren(...nodes);
  };
  search.addEventListener("input", () => { query = search.value.trim(); draw(); });
  draw();
  render(app,
    h("div", { class: "toolbar" },
      search,
      h("button", { class: "icon primary", title: t().addItem, onclick: () => showEdit(null) }, "+"),
      h("button", { class: "icon", title: t().settings, onclick: () => chrome.runtime.openOptionsPage() }, "⚙"),
      h("button", { class: "icon", title: t().lock, onclick: async () => { await lock(); key = null; entries = []; showUnlock(); } }, "🔒"),
    ),
    body,
    syncLine);
  search.focus();
}

async function copy(text: string, msg: string) {
  await navigator.clipboard.writeText(text);
  toast(msg);
}

const fillMessages = (): Record<FillResult, string> => ({
  "filled": t().fillFilled,
  "username-only": t().fillUsernameOnly,
  "password-only": t().fillPasswordOnly,
  "no-fields": t().fillNoFields,
  "wrong-site": t().fillWrongSite,
});

async function fill(e: Entry) {
  if (!tab || !urlMatches(tab.url, e.item.urls)) return toast(t().fillNotThisSite);
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      func: fillCredentials,
      args: [tab.host, e.item.username, e.item.password],
    });
    const r = res?.result as FillResult | undefined;
    toast(r ? fillMessages()[r] : t().fillFailed);
    if (r === "filled" || r === "password-only") setTimeout(() => window.close(), 600);
  } catch (ex) {
    toast(t().fillFailedWith(errorText(ex)));
  }
}

// ---------- Thêm / sửa ----------
function generatorPanel(onUse: (pw: string) => void) {
  const opts: GeneratorOptions = { ...DEFAULT_GENERATOR };
  const out = h("input", { type: "text", class: "mono", readonly: true });
  const len = h("input", { type: "range", min: 8, max: 64, value: opts.length });
  const lenLabel = h("span", {}, String(opts.length));
  const regen = () => {
    try { out.value = generatePassword(opts); } catch (ex) { out.value = ""; toast(errorText(ex)); }
  };
  const check = (k: keyof Omit<GeneratorOptions, "length">, label: string) => {
    const c = h("input", { type: "checkbox", checked: opts[k] });
    c.addEventListener("change", () => { opts[k] = c.checked; regen(); });
    return h("label", {}, c, " " + label);
  };
  len.addEventListener("input", () => { opts.length = Number(len.value); lenLabel.textContent = len.value; regen(); });
  regen();
  return h("div", { class: "gen" },
    h("div", { class: "row" }, out, h("button", { type: "button", class: "icon", title: t().regenerate, onclick: regen }, "↻")),
    h("div", { class: "row" }, h("span", { class: "muted" }, t().length), len, lenLabel),
    h("div", { class: "checks" }, check("lower", "a-z"), check("upper", "A-Z"), check("digits", "0-9"), check("symbols", "!@#"), check("avoidAmbiguous", t().avoidAmbiguous)),
    h("div", { class: "actions" }, h("button", { type: "button", class: "primary", onclick: () => onUse(out.value) }, t().usePassword)));
}

function showEdit(existing: Entry | null) {
  onList = false;
  const it = existing?.item;
  const site = tab ? new URL(tab.url).origin : "";
  const title = h("input", { type: "text", value: it?.title ?? (tab && !existing ? tab.host : "") });
  const user = h("input", { type: "text", value: it?.username ?? "", autocomplete: "off" });
  const pw = h("input", { type: "password", class: "mono", value: it?.password ?? "", autocomplete: "off" });
  const urls = h("textarea", { rows: 2 });
  urls.value = (it?.urls ?? (site ? [site] : [])).join("\n");
  const notes = h("textarea", { rows: 3 });
  notes.value = it?.notes ?? "";
  const genSlot = h("div", {});
  const err = h("p", { class: "error" });

  const toggle = h("button", { type: "button", class: "icon", title: t().showHide, onclick: () => { pw.type = pw.type === "password" ? "text" : "password"; } }, "👁");
  const genBtn = h("button", { type: "button", class: "icon", title: t().generatePassword, onclick: () => {
    genSlot.replaceChildren(genSlot.childElementCount ? "" : generatorPanel((v) => { pw.value = v; pw.type = "text"; genSlot.replaceChildren(); }));
  } }, "🎲");

  const form = h("form", { class: "section" },
    h("h1", {}, existing ? t().editItem : t().addItem),
    field(t().name, title),
    field(t().username, user, h("button", { type: "button", class: "icon", title: t().copy, onclick: () => copy(user.value, t().copiedUsername) }, "⧉")),
    field(t().password, pw, h("span", { class: "row" }, toggle, genBtn,
      h("button", { type: "button", class: "icon", title: t().copy, onclick: () => copy(pw.value, t().copiedPassword) }, "⧉"))),
    genSlot,
    field(t().urls, urls),
    field(t().notes, notes),
    err,
    h("div", { class: "actions" },
      existing ? h("button", { type: "button", class: "danger", onclick: async () => {
        if (!confirm(t().confirmDelete(existing.item.title))) return;
        await persist((f) => deleteItem(f, existing.id));
        toast(t().deleted);
      } }, t().delete) : null,
      h("span", { class: "spacer" }),
      h("button", { type: "button", onclick: () => showList() }, t().cancel),
      h("button", { type: "submit", class: "primary" }, t().save)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const list = urls.value.split("\n").map((s) => s.trim()).filter(Boolean);
    const bad = list.find((u) => !hostOf(u));
    if (bad) return void (err.textContent = t().badUrl(bad));
    if (!title.value.trim() && !list.length) return void (err.textContent = t().needTitleOrUrl);
    const now = nowIso();
    const item: VaultItem = {
      title: title.value.trim(), username: user.value, password: pw.value, urls: list, notes: notes.value,
      createdAt: it?.createdAt ?? now, updatedAt: now,
    };
    const id = existing?.id ?? newItemId();
    await persist((f) => upsertItem(f, key!, id, item));
    toast(t().saved);
  });
  render(app, form);
  (existing ? user : title).focus();
}

document.documentElement.lang = locale();
start().catch((e) => render(app, h("p", { class: "error" }, errorText(e))));
