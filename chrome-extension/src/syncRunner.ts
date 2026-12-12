// Chạy một lượt đồng bộ với khoá kho đang mở. Dùng ở nền (background.ts) và trang cài đặt.
import { SyncSummary, syncOnce } from "./core/sync";
import { chromeSyncStore, loadSyncState, peekKey } from "./storage";

export type SyncReply = { ok: true; summary: SyncSummary | null } | { ok: false; error: string; needsLogin: boolean };

let running: Promise<SyncReply> | null = null;

/** Đồng bộ nếu đã kết nối và kho đang mở; nếu đang chạy rồi thì chờ lượt đó. */
export function runSync(): Promise<SyncReply> {
  running ??= (async (): Promise<SyncReply> => {
    try {
      const state = await loadSyncState();
      if (!state.config || state.needsLogin) return { ok: true, summary: null };
      const key = await peekKey();
      if (!key) return { ok: true, summary: null };
      return { ok: true, summary: await syncOnce(chromeSyncStore, key) };
    } catch (e) {
      const s = await loadSyncState();
      return { ok: false, error: e instanceof Error ? e.message : String(e), needsLogin: !!s.needsLogin };
    } finally {
      running = null;
    }
  })();
  return running;
}
