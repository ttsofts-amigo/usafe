// Service worker: tự khoá và đồng bộ định kỳ. Không giữ dữ liệu mật khẩu.
import { AUTOLOCK_ALARM, lock } from "./storage";
import { runSync } from "./syncRunner";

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

// Popup và trang cài đặt nhờ nền đồng bộ (để vẫn chạy tiếp khi popup đã đóng).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== "sync") return;
  runSync().then(reply);
  return true; // trả lời sau
});
