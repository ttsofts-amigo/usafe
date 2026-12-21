// Cửa sổ nhỏ hiện ra khi bấm biểu tượng extension.
import { DecryptError } from "./core/crypto";
import {
  createVault, decryptAll, deleteItem, ItemType, ITEM_TYPES, itemType, newItemId, nowIso, unlockVault, upsertItem, VaultFile, VaultItem,
  withPasswordHistory,
} from "./core/vault";
import { parseTotp, totpCode, totpRemaining } from "./core/totp";
import { hostOf, urlMatches } from "./core/match";
import { DEFAULT_GENERATOR, generatePassword, GeneratorOptions } from "./core/generator";
import { fillCard, fillCredentials, FillResult } from "./fill";
import { getKey, loadSyncState, loadVault, lock, rememberKey, removeVault, saveVault, updateVault } from "./storage";
import { SyncError } from "./core/sync";
import type { SyncReply } from "./syncRunner";
import { errorText, field, h, render, toast } from "./ui";
import { accountForm, enableSync } from "./syncConnect";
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
  if (!file) return showWelcome();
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

// ---------- Màn hình chào: ba lựa chọn ----------
function showWelcome() {
  const choice = (icon: string, title: string, desc: string, onclick: () => void) =>
    h("button", { type: "button", class: "choice", onclick },
      h("span", { class: "choice-icon" }, icon),
      h("span", { class: "choice-text" }, h("strong", {}, title), h("span", { class: "muted" }, desc)));
  render(app, h("div", { class: "section" },
    h("h1", {}, t().welcomeTitle),
    h("p", { class: "muted" }, t().welcomeIntro),
    h("div", { class: "choices" },
      choice("💻", t().choiceLocal, t().choiceLocalDesc, () => showSetup(true)),
      choice("☁️", t().choiceAccount, t().choiceAccountDesc, () => showSetup(false)),
      choice("🔑", t().choiceSignIn, t().choiceSignInDesc, showSignIn)),
    h("p", { class: "center" }, h("button", { type: "button", class: "link", onclick: () => chrome.runtime.openOptionsPage() }, t().importFromFile))));
}

// ---------- Tạo vault ----------
// localOnly: chỉ tạo kho trên máy. Ngược lại: tạo kho, tạo tài khoản và bật đồng bộ trong một bước.
function showSetup(localOnly: boolean) {
  const email = h("input", { type: "email", autocomplete: "username", placeholder: t().emailExample, autofocus: !localOnly });
  const pw = h("input", { type: "password", autocomplete: "new-password", autofocus: localOnly });
  const pw2 = h("input", { type: "password", autocomplete: "new-password" });
  const ack = h("input", { type: "checkbox" });
  const err = h("p", { class: "error" });
  const btn = h("button", { class: "primary", type: "submit" }, localOnly ? t().createVault : t().createAccountBtn);
  const form = h("form", { class: "section" },
    h("h1", {}, localOnly ? t().setupTitle : t().setupAccountTitle),
    h("p", { class: "muted" }, localOnly ? t().setupIntro(MIN_MASTER) : t().setupAccountIntro(MIN_MASTER)),
    localOnly ? null : field(t().accountName, email),
    field(t().masterPassword, pw),
    field(t().repeat, pw2),
    h("label", { class: "row" }, ack, h("span", {}, t().setupAck)),
    err,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: showWelcome }, t().back),
      h("span", { class: "spacer" }), btn),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const mail = email.value.trim();
    if (!localOnly && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return void (err.textContent = t().needEmail);
    if ([...pw.value].length < MIN_MASTER) return void (err.textContent = t().minLength(MIN_MASTER));
    if (pw.value !== pw2.value) return void (err.textContent = t().mismatch);
    if (!ack.checked) return void (err.textContent = t().setupNeedAck);
    btn.disabled = true;
    btn.textContent = t().creating;
    const created = await createVault(pw.value);
    await saveVault(created.file);
    await rememberKey(created.vaultKey);
    if (!localOnly) {
      try {
        await enableSync({ account: mail, password: pw.value, confirmMerge: () => true });
      } catch (ex) {
        // Không tạo được tài khoản: bỏ kho vừa tạo để làm lại từ đầu.
        await removeVault();
        err.textContent = ex instanceof SyncError && ex.status === 401 ? t().emailTaken : errorText(ex);
        btn.disabled = false;
        btn.textContent = t().createAccountBtn;
        return;
      }
    }
    file = await loadVault();
    key = await getKey();
    await afterUnlock(false);
    if (!localOnly) toast(t().accountCreated);
  });
  render(app, form);
}

// ---------- Đăng nhập tài khoản đã có (máy mới) ----------
function showSignIn() {
  const form = accountForm();
  const err = h("p", { class: "error" });
  const btn = h("button", { class: "primary", type: "submit" }, t().loginAccount);
  const el = h("form", { class: "section" },
    h("h1", {}, t().signInTitle),
    ...form.nodes,
    err,
    h("div", { class: "actions" },
      h("button", { type: "button", onclick: showWelcome }, t().back),
      h("span", { class: "spacer" }), btn));
  el.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = t().connecting;
    try {
      await enableSync({ ...form.values(), confirmMerge: () => true });
      form.clearPassword();
      file = await loadVault();
      key = await getKey();
      await afterUnlock(false);
      toast(t().connected);
    } catch (ex) {
      err.textContent = errorText(ex);
      btn.disabled = false;
      btn.textContent = t().loginAccount;
    }
  });
  render(app, el);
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
const typeIcon: Record<ItemType, string> = { login: "🔑", note: "📝", card: "💳", wifi: "📶" };
const typeLabel = (k: ItemType) => ({ login: t().typeLogin, note: t().typeNote, card: t().typeCard, wifi: t().typeWifi })[k];
const last4 = (n: string) => (n.replace(/\s/g, "").length >= 4 ? "•••• " + n.replace(/\s/g, "").slice(-4) : n);

function itemRow(e: Entry, withFill: boolean) {
  const k = itemType(e.item);
  const first = e.item.urls.map(hostOf).find(Boolean) ?? "";
  const sub = k === "login" ? e.item.username || first
    : k === "card" ? last4(e.item.card?.number ?? "")
      : k === "wifi" ? e.item.wifi?.ssid ?? "" : typeLabel(k);
  const btn = (title: string, label: string, run: () => void, cls = "icon") =>
    h("button", { class: cls, title, onclick: (ev: Event) => { ev.stopPropagation(); run(); } }, label);
  // Mục của trang đang mở: bấm vào cả dòng là điền, nút ✎ để xem/sửa.
  const fillRow = withFill && k === "login";
  return h("div", { class: fillRow ? "item fill-row" : "item", title: fillRow ? t().fill : "", onclick: () => fillRow ? void fill(e) : showEdit(e) },
    h("span", { class: "kind", "aria-hidden": "true" }, typeIcon[k]),
    h("div", { class: "text" },
      h("div", { class: "title" }, e.item.title || first || t().untitled),
      h("div", { class: "sub" }, sub)),
    fillRow ? h("span", { class: "fill-hint" }, t().fill) : null,
    fillRow ? btn(t().editItem, "✎", () => showEdit(e)) : null,
    k === "card" && tab ? btn(t().fillCard, "↧", () => void fillCardInto(e)) : null,
    e.item.totp ? btn(t().copyTotp, "2FA", () => void copyTotp(e.item.totp!)) : null,
    k === "card" ? btn(t().copyCardNumber, "⧉", () => void copy(e.item.card?.number ?? "", t().copiedCardNumber))
      : k === "note" ? null
        : btn(t().copyPassword, "⧉", () => void copy(e.item.password, t().copiedPassword)),
  );
}

async function copyTotp(raw: string) {
  const spec = parseTotp(raw);
  if (!spec) return toast(t().totpInvalid);
  await copy(await totpCode(spec), t().copiedTotp);
}

function matches(e: Entry, q: string) {
  if (!q) return true;
  const it = e.item;
  const hay = `${it.title} ${it.username} ${it.urls.join(" ")} ${it.notes} ${it.wifi?.ssid ?? ""} ${it.card?.holder ?? ""}`.toLocaleLowerCase(locale());
  return q.toLocaleLowerCase(locale()).split(/\s+/).every((w) => hay.includes(w));
}

function showList() {
  onList = true;
  syncLine = h("p", { class: "sync-line" });
  void drawSyncLine();
  const search = h("input", { type: "search", placeholder: t().search, value: query, autofocus: true });
  const body = h("div", { class: "body" });
  const draw = () => {
    const forTab = tab ? entries.filter((e) => itemType(e.item) === "login" && urlMatches(tab!.url, e.item.urls)) : [];
    const shown = entries.filter((e) => matches(e, query));
    const nodes: Node[] = [];
    if (!query) {
      // Chưa gõ gì: chỉ hiện mục của trang đang mở; cả kho chỉ hiện khi bắt đầu tìm.
      if (!entries.length) nodes.push(h("p", { class: "muted" }, t().emptyVault));
      else {
        if (tab) {
          nodes.push(h("h2", {}, t().forSite(tab.host)));
          nodes.push(forTab.length
            ? h("div", { class: "list" }, ...forTab.map((e) => itemRow(e, true)))
            : h("p", { class: "muted" }, t().noneForSite));
        }
        nodes.push(h("p", { class: "muted center" }, t().typeToSearch(entries.length)));
      }
    } else {
      nodes.push(shown.length
        ? h("div", { class: "list" }, ...shown.map((e) => itemRow(e, false)))
        : h("p", { class: "muted" }, t().notFound));
    }
    body.replaceChildren(...nodes);
  };
  search.addEventListener("input", () => { query = search.value.trim(); draw(); });
  draw();
  const pendingSlot = h("div", {});
  void showPendingCapture(pendingSlot);
  render(app,
    h("div", { class: "toolbar" },
      search,
      h("button", { class: "icon primary", title: t().addItem, onclick: () => showEdit(null) }, "+"),
      h("button", { class: "icon", title: t().settings, onclick: () => chrome.runtime.openOptionsPage() }, "⚙"),
      h("button", { class: "icon", title: t().lock, onclick: async () => { await lock(); key = null; entries = []; showUnlock(); } }, "🔒"),
    ),
    pendingSlot,
    body,
    syncLine);
  search.focus();
}

/** Thẻ hỏi lưu đăng nhập vừa dùng trên tab này (khi trang không kịp hỏi, hoặc lúc đó kho đang khoá). */
async function showPendingCapture(slot: HTMLElement) {
  if (!tab) return;
  const p = await chrome.runtime.sendMessage({ type: "capture-pending", tabId: tab.id })
    .catch(() => null) as { kind: "new" | "update" | "locked"; host: string; title: string; username: string; autoSave?: boolean } | null;
  if (!p || p.kind === "locked") return;
  const answer = (decision: string) => async () => {
    const r = await chrome.runtime.sendMessage({ type: "capture-decision", tabId: tab!.id, decision }).catch(() => null) as { ok?: boolean; kind?: string } | null;
    slot.replaceChildren();
    if (r?.ok && decision === "save") {
      toast(r.kind === "update" ? t().captureUpdated : t().captureSaved);
      file = await loadVault();
      await afterUnlock();
    }
  };
  // Người dùng đã bấm "Mở khoá và lưu" trên trang: lưu luôn.
  if (p.autoSave) return void answer("save")();
  slot.replaceChildren(h("div", { class: "pending" },
    h("strong", {}, p.kind === "update" ? t().captureUpdateTitle(p.title) : t().captureNewTitle(p.host)),
    p.username ? h("span", { class: "muted" }, p.username) : null,
    h("div", { class: "actions" },
      h("button", { class: "link", onclick: answer("never") }, t().captureNever),
      h("span", { class: "spacer" }),
      h("button", { onclick: answer("dismiss") }, t().captureNotNow),
      h("button", { class: "primary", onclick: answer("save") }, p.kind === "update" ? t().captureUpdate : t().captureSave))));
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
    const spec = e.item.totp ? parseTotp(e.item.totp) : null;
    const done = r === "filled" || r === "password-only";
    if (done && spec) {
      await navigator.clipboard.writeText(await totpCode(spec));
      toast(t().filledWithTotp);
      setTimeout(() => window.close(), 1500);
      return;
    }
    toast(r ? fillMessages()[r] : t().fillFailed);
    if (done) setTimeout(() => window.close(), 600);
  } catch (ex) {
    toast(t().fillFailedWith(errorText(ex)));
  }
}

async function fillCardInto(e: Entry) {
  if (!tab || !e.item.card) return;
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: fillCard,
      args: [tab.host, e.item.card],
    });
    const ok = results.some((r) => r.result === true);
    toast(ok ? t().fillCardDone : t().fillCardNoFields);
    if (ok) setTimeout(() => window.close(), 600);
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

function totpField(value: string) {
  const input = h("input", { type: "text", class: "mono", value, autocomplete: "off", spellcheck: "false" });
  const code = h("span", { class: "totp mono" });
  let timer: number | undefined;
  const tick = async () => {
    const spec = parseTotp(input.value);
    if (!input.value.trim()) { code.textContent = ""; return; }
    if (!spec) { code.textContent = t().totpInvalid; code.className = "totp error"; return; }
    const c = await totpCode(spec);
    code.className = "totp mono";
    code.textContent = `${c.slice(0, Math.ceil(c.length / 2))} ${c.slice(Math.ceil(c.length / 2))} · ${totpRemaining(spec)}s`;
  };
  input.addEventListener("input", () => void tick());
  void tick();
  timer = window.setInterval(() => { if (!input.isConnected) clearInterval(timer); else void tick(); }, 1000);
  const node = h("div", { class: "field" },
    h("span", {}, t().totp),
    h("div", { class: "row" }, input,
      h("button", { type: "button", class: "icon", title: t().copyTotp, onclick: () => void copyTotp(input.value) }, "⧉")),
    code,
    h("p", { class: "hint" }, t().totpHelp + " " + t().totpNote));
  return { node, input };
}

function historyList(it: VaultItem | undefined) {
  if (!it?.history?.length) return null;
  return h("details", { class: "history" },
    h("summary", {}, t().history(it.history.length)),
    ...it.history.map((x) => h("div", { class: "row" },
      h("span", { class: "mono grow" }, "•".repeat(Math.min(12, x.password.length))),
      h("span", { class: "muted small" }, t().changedOn(new Date(x.changedAt).toLocaleDateString(locale()))),
      h("button", { type: "button", class: "icon", title: t().copy, onclick: () => copy(x.password, t().copiedPassword) }, "⧉"))));
}

function passwordInput(value: string) {
  const pw = h("input", { type: "password", class: "mono", value, autocomplete: "off" });
  const genSlot = h("div", {});
  const toggle = h("button", { type: "button", class: "icon", title: t().showHide, onclick: () => { pw.type = pw.type === "password" ? "text" : "password"; } }, "👁");
  const genBtn = h("button", { type: "button", class: "icon", title: t().generatePassword, onclick: () => {
    genSlot.replaceChildren(genSlot.childElementCount ? "" : generatorPanel((v) => { pw.value = v; pw.type = "text"; genSlot.replaceChildren(); }));
  } }, "🎲");
  const node = [
    field(t().password, pw, h("span", { class: "row" }, toggle, genBtn,
      h("button", { type: "button", class: "icon", title: t().copy, onclick: () => copy(pw.value, t().copiedPassword) }, "⧉"))),
    genSlot,
  ];
  return { node, pw };
}

function showEdit(existing: Entry | null, kind: ItemType = existing ? itemType(existing.item) : "login") {
  onList = false;
  const it = existing?.item;
  const site = tab ? new URL(tab.url).origin : "";
  const err = h("p", { class: "error" });
  const copyBtn = (input: HTMLInputElement, msg: string) =>
    h("button", { type: "button", class: "icon", title: t().copy, onclick: () => copy(input.value, msg) }, "⧉");

  const title = h("input", { type: "text", value: it?.title ?? (kind === "login" && tab && !existing ? tab.host : "") });
  const notes = h("textarea", { rows: kind === "note" ? 8 : 3 });
  notes.value = it?.notes ?? "";
  const nodes: (Node | null)[] = [field(t().name, title)];

  // Chọn loại khi thêm mới.
  let typeSel: HTMLSelectElement | null = null;
  if (!existing) {
    typeSel = h("select", {}, ...ITEM_TYPES.map((k) => h("option", { value: k }, `${typeIcon[k]} ${typeLabel(k)}`)));
    typeSel.value = kind;
    typeSel.addEventListener("change", () => showEdit(null, typeSel!.value as ItemType));
    nodes.unshift(field(t().itemType, typeSel));
  }

  let build: () => VaultItem | string; // trả chuỗi lỗi nếu không hợp lệ
  const base = (): VaultItem => {
    const now = nowIso();
    return { ...(it ?? { username: "", password: "", urls: [], notes: "", createdAt: now }), type: kind === "login" ? undefined : kind,
      title: title.value.trim(), notes: notes.value, createdAt: it?.createdAt ?? now, updatedAt: now } as VaultItem;
  };

  if (kind === "login") {
    const user = h("input", { type: "text", value: it?.username ?? "", autocomplete: "off" });
    const { node: pwNode, pw } = passwordInput(it?.password ?? "");
    const totp = totpField(it?.totp ?? "");
    const urls = h("textarea", { rows: 2 });
    urls.value = (it?.urls ?? (site ? [site] : [])).join("\n");
    nodes.push(field(t().username, user, copyBtn(user, t().copiedUsername)), ...pwNode, historyList(it),
      field(t().urls, urls), totp.node, field(t().notes, notes));
    build = () => {
      const list = urls.value.split("\n").map((s) => s.trim()).filter(Boolean);
      const bad = list.find((u) => !hostOf(u));
      if (bad) return t().badUrl(bad);
      if (!title.value.trim() && !list.length) return t().needTitleOrUrl;
      if (totp.input.value.trim() && !parseTotp(totp.input.value)) return t().totpInvalid;
      return { ...base(), username: user.value, password: pw.value, urls: list, totp: totp.input.value.trim() || undefined };
    };
  } else if (kind === "card") {
    const c = it?.card;
    const holder = h("input", { type: "text", value: c?.holder ?? "", autocomplete: "off" });
    const number = h("input", { type: "text", class: "mono", value: c?.number ?? "", autocomplete: "off", inputmode: "numeric" });
    const exp = h("input", { type: "text", class: "mono", value: c?.expiry ?? "", placeholder: "MM/YY", autocomplete: "off" });
    const cvv = h("input", { type: "password", class: "mono", value: c?.cvv ?? "", autocomplete: "off", inputmode: "numeric" });
    nodes.push(field(t().cardHolder, holder), field(t().cardNumber, number, copyBtn(number, t().copiedCardNumber)),
      h("div", { class: "row two" }, field(t().cardExpiry, exp), field(t().cardCvv, cvv)), field(t().notes, notes));
    build = () => {
      if (!title.value.trim()) return t().needTitle;
      return { ...base(), card: { holder: holder.value.trim(), number: number.value.replace(/\s/g, ""), expiry: exp.value.trim(), cvv: cvv.value.trim() } };
    };
  } else if (kind === "wifi") {
    const ssid = h("input", { type: "text", value: it?.wifi?.ssid ?? "", autocomplete: "off" });
    const sec = h("input", { type: "text", value: it?.wifi?.security ?? "WPA2", autocomplete: "off" });
    const { node: pwNode, pw } = passwordInput(it?.password ?? "");
    nodes.push(field(t().wifiSsid, ssid), ...pwNode, historyList(it), field(t().wifiSecurity, sec), field(t().notes, notes));
    build = () => {
      if (!title.value.trim() && !ssid.value.trim()) return t().needTitle;
      return { ...base(), title: title.value.trim() || ssid.value.trim(), password: pw.value, wifi: { ssid: ssid.value.trim(), security: sec.value.trim() } };
    };
  } else {
    nodes.push(field(t().noteContent, notes));
    build = () => (title.value.trim() ? base() : t().needTitle);
  }

  const form = h("form", { class: "section" },
    h("h1", {}, existing ? t().editItem : t().addItem),
    ...nodes.filter((n): n is Node => n !== null),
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
    const built = build();
    if (typeof built === "string") return void (err.textContent = built);
    const item = withPasswordHistory(it, built, built.updatedAt);
    const id = existing?.id ?? newItemId();
    await persist((f) => upsertItem(f, key!, id, item));
    toast(t().saved);
  });
  render(app, form);
  (existing ? form.querySelector<HTMLElement>("input:not([type=hidden])") ?? title : title).focus();
}

document.documentElement.lang = locale();
start().catch((e) => render(app, h("p", { class: "error" }, errorText(e))));
