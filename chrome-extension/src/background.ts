// Service worker: tự khoá và đồng bộ định kỳ. Không giữ dữ liệu mật khẩu.
import { AUTOLOCK_ALARM, lock } from "./storage";
import { runSync } from "./syncRunner";
import { clearPending, decide, Decision, onSubmitted, Pending, promptFor } from "./captureBg";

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

// Khoá ngay khi máy bị khoá màn hình hoặc ngủ.
chrome.idle.onStateChanged.addListener((state) => {
  if (state === "locked") void lock();
});

// Tin nhắn từ popup/trang cài đặt (không có sender.tab) và từ content script hỏi lưu (có sender.tab, chỉ khung chính).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== "string") return;
  const fromPage = sender.tab?.id !== undefined;
  if (fromPage && sender.frameId !== 0) return;
  const tabId = fromPage ? sender.tab!.id! : Number(msg.tabId);
  let work: Promise<unknown> | null = null;
  switch (msg.type) {
    case "sync":
      if (!fromPage) work = runSync();
      break;
    case "login-submitted":
      if (fromPage && sender.url && typeof msg.password === "string")
        work = onSubmitted(tabId, sender.url, String(msg.username ?? ""), msg.password);
      break;
    case "capture-pending":
      work = fromPage ? promptFor(tabId, sender.url) : pendingForPopup(tabId);
      break;
    case "capture-decision":
      if (["save", "never", "dismiss"].includes(msg.decision))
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
  return { ...prompt, username: (capturePending as Record<string, Pending> | undefined)?.[tabId]?.username ?? "" };
}

chrome.tabs.onRemoved.addListener((tabId) => void clearPending(tabId));
