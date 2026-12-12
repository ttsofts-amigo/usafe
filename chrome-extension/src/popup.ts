// Cửa sổ nhỏ hiện ra khi bấm biểu tượng extension.
import { DecryptError } from "./core/crypto";
import { createVault, decryptAll, deleteItem, newItemId, nowIso, unlockVault, upsertItem, VaultFile, VaultItem } from "./core/vault";
import { hostOf, urlMatches } from "./core/match";
import { DEFAULT_GENERATOR, generatePassword, GeneratorOptions } from "./core/generator";
import { fillCredentials, FillResult } from "./fill";
import { getKey, loadSyncState, loadVault, lock, rememberKey, saveVault, updateVault } from "./storage";
import type { SyncReply } from "./syncRunner";
import { errorText, field, h, render, toast } from "./ui";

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
  entries = (await decryptAll(key!, file!)).sort((a, b) => a.item.title.localeCompare(b.item.title, "vi"));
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
    ? "Đồng bộ đã dừng: cần đăng nhập lại trong Cài đặt."
    : s.lastError
      ? `Đồng bộ lỗi: ${s.lastError}`
      : s.lastSyncAt ? `Đã đồng bộ lúc ${new Date(s.lastSyncAt).toLocaleTimeString("vi")}` : "");
}

/** Nhờ nền đồng bộ; xong thì vẽ lại danh sách nếu có mục mới. */
function requestSync() {
  void loadSyncState().then((s) => {
    if (!s.config || s.needsLogin) return drawSyncLine();
    void drawSyncLine("Đang đồng bộ…");
    chrome.runtime.sendMessage({ type: "sync" }).then(async (r: SyncReply | undefined) => {
      if (r?.ok && r.summary?.changed && key && onList) {
        file = await loadVault();
        await afterUnlock(false);
        if (r.summary.conflicts) toast(`Có ${r.summary.conflicts} mục bị sửa ở hai nơi; đã giữ cả hai bản`);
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
  const btn = h("button", { class: "primary", type: "submit" }, "Tạo kho");
  const form = h("form", { class: "section" },
    h("h1", {}, "Tạo kho mật khẩu"),
    h("p", { class: "muted" }, `Master password dùng để mở khoá mọi thứ. Nên dài ít nhất ${MIN_MASTER} ký tự, ví dụ một câu ngắn bạn nhớ được.`),
    field("Master password", pw),
    field("Nhập lại", pw2),
    h("label", { class: "row" }, ack, h("span", {}, "Tôi hiểu: quên master password thì không ai lấy lại được dữ liệu.")),
    err,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: () => chrome.runtime.openOptionsPage() }, "Nhập từ file…"),
      h("span", { class: "spacer" }), btn),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if ([...pw.value].length < MIN_MASTER) return void (err.textContent = `Master password cần ít nhất ${MIN_MASTER} ký tự.`);
    if (pw.value !== pw2.value) return void (err.textContent = "Hai lần nhập không giống nhau.");
    if (!ack.checked) return void (err.textContent = "Bạn cần đánh dấu ô xác nhận ở trên.");
    btn.disabled = true;
    btn.textContent = "Đang tạo…";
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
  const btn = h("button", { class: "primary", type: "submit" }, "Mở khoá");
  const form = h("form", { class: "section" },
    h("h1", {}, "uSafe đang khoá"),
    field("Master password", pw), err,
    h("div", { class: "actions" }, btn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = "Đang mở…";
    try {
      key = await unlockVault(file!, pw.value);
      await rememberKey(key);
      await afterUnlock();
    } catch (ex) {
      err.textContent = ex instanceof DecryptError ? "Sai master password." : errorText(ex);
      btn.disabled = false;
      btn.textContent = "Mở khoá";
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
      h("div", { class: "title" }, e.item.title || first || "(không tên)"),
      h("div", { class: "sub" }, e.item.username || first)),
    withFill ? h("button", { class: "primary", onclick: (ev: Event) => { ev.stopPropagation(); void fill(e); } }, "Điền") : null,
    h("button", { class: "icon", title: "Chép mật khẩu", onclick: (ev: Event) => { ev.stopPropagation(); void copy(e.item.password, "Đã chép mật khẩu"); } }, "⧉"),
  );
}

function matches(e: Entry, q: string) {
  if (!q) return true;
  const hay = `${e.item.title} ${e.item.username} ${e.item.urls.join(" ")} ${e.item.notes}`.toLocaleLowerCase("vi");
  return q.toLocaleLowerCase("vi").split(/\s+/).every((w) => hay.includes(w));
}

function showList() {
  onList = true;
  syncLine = h("p", { class: "sync-line" });
  void drawSyncLine();
  const search = h("input", { type: "search", placeholder: "Tìm…", value: query, autofocus: true });
  const body = h("div", { class: "body" });
  const draw = () => {
    const forTab = tab ? entries.filter((e) => urlMatches(tab!.url, e.item.urls)) : [];
    const shown = entries.filter((e) => matches(e, query));
    const nodes: Node[] = [];
    if (tab && !query) {
      nodes.push(h("h2", {}, `Cho ${tab.host}`));
      nodes.push(forTab.length
        ? h("div", { class: "list" }, ...forTab.map((e) => itemRow(e, true)))
        : h("p", { class: "muted" }, "Chưa có mục nào cho trang này."));
      nodes.push(h("h2", {}, `Tất cả (${entries.length})`));
    }
    nodes.push(shown.length
      ? h("div", { class: "list" }, ...shown.map((e) => itemRow(e, false)))
      : h("p", { class: "muted" }, entries.length ? "Không tìm thấy." : "Kho đang trống. Bấm + để thêm mục đầu tiên."));
    body.replaceChildren(...nodes);
  };
  search.addEventListener("input", () => { query = search.value.trim(); draw(); });
  draw();
  render(app,
    h("div", { class: "toolbar" },
      search,
      h("button", { class: "icon primary", title: "Thêm mục", onclick: () => showEdit(null) }, "+"),
      h("button", { class: "icon", title: "Cài đặt", onclick: () => chrome.runtime.openOptionsPage() }, "⚙"),
      h("button", { class: "icon", title: "Khoá", onclick: async () => { await lock(); key = null; entries = []; showUnlock(); } }, "🔒"),
    ),
    body,
    syncLine);
  search.focus();
}

async function copy(text: string, msg: string) {
  await navigator.clipboard.writeText(text);
  toast(msg);
}

const FILL_MESSAGES: Record<FillResult, string> = {
  "filled": "Đã điền tên đăng nhập và mật khẩu",
  "username-only": "Đã điền tên đăng nhập. Sang bước sau thì bấm Điền lần nữa.",
  "password-only": "Đã điền mật khẩu",
  "no-fields": "Không thấy ô đăng nhập trên trang này",
  "wrong-site": "Trang đã đổi địa chỉ nên mình không điền",
};

async function fill(e: Entry) {
  if (!tab || !urlMatches(tab.url, e.item.urls)) return toast("Mục này không thuộc trang đang mở");
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      func: fillCredentials,
      args: [tab.host, e.item.username, e.item.password],
    });
    const r = res?.result as FillResult | undefined;
    toast(r ? FILL_MESSAGES[r] : "Không điền được");
    if (r === "filled" || r === "password-only") setTimeout(() => window.close(), 600);
  } catch (ex) {
    toast("Không điền được: " + errorText(ex));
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
    h("div", { class: "row" }, out, h("button", { type: "button", class: "icon", title: "Tạo lại", onclick: regen }, "↻")),
    h("div", { class: "row" }, h("span", { class: "muted" }, "Độ dài"), len, lenLabel),
    h("div", { class: "checks" }, check("lower", "a-z"), check("upper", "A-Z"), check("digits", "0-9"), check("symbols", "!@#"), check("avoidAmbiguous", "Bỏ ký tự dễ nhầm")),
    h("div", { class: "actions" }, h("button", { type: "button", class: "primary", onclick: () => onUse(out.value) }, "Dùng mật khẩu này")));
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

  const toggle = h("button", { type: "button", class: "icon", title: "Hiện/ẩn", onclick: () => { pw.type = pw.type === "password" ? "text" : "password"; } }, "👁");
  const genBtn = h("button", { type: "button", class: "icon", title: "Tạo mật khẩu", onclick: () => {
    genSlot.replaceChildren(genSlot.childElementCount ? "" : generatorPanel((v) => { pw.value = v; pw.type = "text"; genSlot.replaceChildren(); }));
  } }, "🎲");

  const form = h("form", { class: "section" },
    h("h1", {}, existing ? "Sửa mục" : "Thêm mục"),
    field("Tên", title),
    field("Tên đăng nhập", user, h("button", { type: "button", class: "icon", title: "Chép", onclick: () => copy(user.value, "Đã chép tên đăng nhập") }, "⧉")),
    field("Mật khẩu", pw, h("span", { class: "row" }, toggle, genBtn,
      h("button", { type: "button", class: "icon", title: "Chép", onclick: () => copy(pw.value, "Đã chép mật khẩu") }, "⧉"))),
    genSlot,
    field("Địa chỉ trang (mỗi dòng một địa chỉ)", urls),
    field("Ghi chú", notes),
    err,
    h("div", { class: "actions" },
      existing ? h("button", { type: "button", class: "danger", onclick: async () => {
        if (!confirm(`Xoá "${existing.item.title}"? Không lấy lại được.`)) return;
        await persist((f) => deleteItem(f, existing.id));
        toast("Đã xoá");
      } }, "Xoá") : null,
      h("span", { class: "spacer" }),
      h("button", { type: "button", onclick: () => showList() }, "Huỷ"),
      h("button", { type: "submit", class: "primary" }, "Lưu")));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const list = urls.value.split("\n").map((s) => s.trim()).filter(Boolean);
    const bad = list.find((u) => !hostOf(u));
    if (bad) return void (err.textContent = `Địa chỉ không hợp lệ: ${bad}`);
    if (!title.value.trim() && !list.length) return void (err.textContent = "Cần có tên hoặc địa chỉ trang.");
    const now = nowIso();
    const item: VaultItem = {
      title: title.value.trim(), username: user.value, password: pw.value, urls: list, notes: notes.value,
      createdAt: it?.createdAt ?? now, updatedAt: now,
    };
    const id = existing?.id ?? newItemId();
    await persist((f) => upsertItem(f, key!, id, item));
    toast("Đã lưu");
  });
  render(app, form);
  (existing ? user : title).focus();
}

start().catch((e) => render(app, h("p", { class: "error" }, errorText(e))));
