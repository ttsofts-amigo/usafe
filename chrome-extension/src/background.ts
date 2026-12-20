// Service worker: tự khoá và đồng bộ định kỳ. Không giữ dữ liệu mật khẩu.
import { AUTOLOCK_ALARM, loadSettings, lock } from "./storage";
import { runSync } from "./syncRunner";
import { clearPending, decide, Decision, markAutoSave, onSubmitted, Pending, promptFor, rememberUsername } from "./captureBg";
import { fillOptions, fillRequest } from "./inlineBg";

const SYNC_ALARM = "sync";

const restrictSession = () =>
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});

const setup = () => {
  void restrictSession();
  void chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 5 });
};
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM) void lock();
  if (alarm.name === SYNC_ALARM) void runSync(); // chỉ chạy khi đã kết nối và kho đang mở
});

// Chế độ "khoá sau N phút": khoá luôn khi máy bị khoá màn hình hoặc ngủ.
chrome.idle.onStateChanged.addListener(async (state) => {
  if (state === "locked" && (await loadSettings()).lockMode === "timeout") void lock();
});

// Tin nhắn từ popup/trang cài đặt (không có sender.tab) và từ content script trên trang (có sender.tab;
// form đăng nhập có thể nằm trong iframe, nhưng lời hỏi lưu chỉ hiện ở khung chính).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== "string") return;
  const fromPage = sender.tab?.id !== undefined;
  const topFrame = !fromPage || sender.frameId === 0;
  const tabId = fromPage ? sender.tab!.id! : Number(msg.tabId);
  let work: Promise<unknown> | null = null;
  switch (msg.type) {
    case "sync":
      if (!fromPage) work = runSync();
      break;
    case "login-submitted":
      if (fromPage && sender.url && typeof msg.password === "string")
        work = onSubmitted(tabId, sender.url, String(msg.username ?? ""), msg.password, sender.tab!.url).then((prompt) => {
          // Hiện lời hỏi ở khung chính (trang có thể đã chuyển đi; khi đó trang mới tự hỏi lại).
          if (prompt) chrome.tabs.sendMessage(tabId, { type: "show-prompt", prompt }, { frameId: 0 }).catch(() => {});
          return null;
        });
      break;
    case "username-seen":
      if (fromPage && sender.url && typeof msg.username === "string") work = rememberUsername(tabId, sender.url, msg.username);
      break;
    case "capture-pending":
      if (topFrame) work = fromPage ? promptFor(tabId, sender.url) : pendingForPopup(tabId);
      break;
    case "fill-options":
      if (fromPage && sender.url) work = fillOptions(sender.url, msg.otp === true);
      break;
    case "fill-request":
      if (fromPage && sender.url && typeof msg.id === "string") work = fillRequest(sender.url, msg.id, msg.otp === true);
      break;
    case "capture-unlock-save":
      // Mở popup để mở khoá; popup sẽ tự lưu sau khi mở khoá.
      if (fromPage && topFrame) work = markAutoSave(tabId).then((ok) => ok && chrome.action.openPopup().then(() => true, () => false));
      break;
    case "open-popup":
      if (fromPage) work = chrome.action.openPopup().then(() => true, () => false);
      break;
    case "capture-decision":
      if (topFrame && ["save", "never", "dismiss"].includes(msg.decision))
        work = decide(tabId, msg.decision as Decision).then((r) => {
          if (r.ok && msg.decision === "save") void runSync();
          return r;
        });
      break;
  }
  if (!work) return;
  work.then(reply, () => reply(null));
  return true; // trả lời sau
});

/** Popup hỏi: tab đang mở có đăng nhập nào chờ lưu không (kèm tên đăng nhập để hiển thị). */
async function pendingForPopup(tabId: number) {
  const prompt = await promptFor(tabId);
  if (!prompt) return null;
  const { capturePending } = await chrome.storage.session.get("capturePending");
  const p = (capturePending as Record<string, Pending> | undefined)?.[tabId];
  return { ...prompt, username: p?.username ?? "", autoSave: p?.autoSave === true };
}

chrome.tabs.onRemoved.addListener((tabId) => void clearPending(tabId));
