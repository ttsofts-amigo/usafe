// Service worker: chỉ lo việc tự khoá. Không giữ dữ liệu mật khẩu.
import { AUTOLOCK_ALARM, lock } from "./storage";

const restrictSession = () =>
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});

chrome.runtime.onInstalled.addListener(restrictSession);
chrome.runtime.onStartup.addListener(restrictSession);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM) void lock();
});

// Khoá ngay khi máy bị khoá màn hình hoặc ngủ.
chrome.idle.onStateChanged.addListener((state) => {
  if (state === "locked") void lock();
});
