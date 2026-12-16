// Đồng bộ kho giữa các thiết bị qua máy chủ uSafe (thư mục server/).
//
// Máy chủ chỉ nhận bản mã từng mục; mọi việc gộp đều làm trên máy này, sau khi giải mã.
// Cách gộp khi một mục bị sửa ở hai nơi trước khi kịp đồng bộ:
// - Cả hai cùng sửa: bản có updatedAt mới hơn được giữ; bản kia được lưu thành một mục riêng
//   tên "… (bản xung đột …)" nếu nội dung khác, để không bao giờ mất một lần sửa.
// - Một bên sửa, bên kia xoá: giữ bản đã sửa.
import { t } from "../i18n";
import { DecryptError, KdfParams, VaultError, checkKdfParams, deriveAuthKey, deriveMasterKey, randomBytes, toBase64 } from "./crypto";
import {
  EncryptedItem, VaultFile, contentKey, VaultItem, decryptItem, encryptItem, isValidItemId, newItemId, nowIso, unwrapVaultKey, wrapVaultKey,
} from "./vault";

// ---------- Trạng thái đồng bộ (lưu riêng, cạnh file kho) ----------

export interface SyncConfig {
  server: string; // ví dụ https://usafe.example.workers.dev
  account: string;
  token: string;
  device: string;
}

export interface SyncState {
  config: SyncConfig | null;
  /** Mốc đã tải về đến đâu (số rev lớn nhất đã thấy). */
  lastSeq: number;
  /** Bản mã của từng mục ở lần đồng bộ gần nhất (null = đã xoá). So với kho hiện tại để biết mục nào vừa đổi. */
  synced: Record<string, { rev: number; data: string | null }>;
  lastSyncAt?: string;
  lastError?: string;
  /** true khi máy chủ không nhận phiên đăng nhập nữa (đã đổi mật khẩu chính ở máy khác, bị đăng xuất…). */
  needsLogin?: boolean;
}

export const emptySyncState = (): SyncState => ({ config: null, lastSeq: 0, synced: {} });

export class SyncError extends VaultError {
  /** Mã HTTP máy chủ trả về (nếu lỗi đến từ máy chủ). */
  status?: number;
}

/** Máy chủ đồng bộ dùng chung của uSafe. Người tự dựng máy chủ vẫn nhập được địa chỉ khác. */
export const DEFAULT_SERVER = "https://usafe-sync.ttsofts.workers.dev";

/** Liên kết để máy khác (iPhone) kết nối cùng tài khoản: quét mã QR chứa liên kết này. */
export const connectLink = (server: string, account: string) =>
  `usafe://connect?server=${encodeURIComponent(server)}&account=${encodeURIComponent(account)}`;
export class SyncAuthError extends SyncError {}

// ---------- Gọi máy chủ ----------

export interface RemoteItem { id: string; data: string | null; deleted: boolean; rev: number }
export interface Change { id: string; data: string | null; baseRev: number }
export interface PushResult { id: string; ok: boolean; rev?: number; current?: RemoteItem | null }
export interface AccountHeader { token: string; kdf: KdfParams; wrappedKey: string; keyVersion: number }

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** Kiểm tra địa chỉ máy chủ: phải là https (http chỉ cho máy này, để thử). */
export function normalizeServer(input: string): string {
  let u: URL;
  try { u = new URL(input.trim()); } catch { throw new SyncError(t().badServerUrl); }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
    throw new SyncError(t().serverNeedsHttps);
  if (u.username || u.password || u.search || u.hash) throw new SyncError(t().badServerUrl);
  return u.origin + u.pathname.replace(/\/+$/, "");
}

export class SyncApi {
  constructor(readonly server: string, private token: string | null = null, private fetchFn: FetchFn = (u, i) => fetch(u, i)) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(this.server + path, {
        method,
        headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      throw new SyncError(t().serverUnreachable);
    }
    let data: any = null;
    try { data = await res.json(); } catch { /* không phải JSON */ }
    if (res.status === 401 && this.token) throw new SyncAuthError(data?.error ?? t().needRelogin);
    if (!res.ok) throw Object.assign(new SyncError(data?.error ?? t().serverStatus(res.status)), { status: res.status });
    return data as T;
  }

  prelogin(account: string) { return this.call<{ kdf: KdfParams }>("POST", "/v1/prelogin", { account }); }
  register(body: { account: string; kdf: KdfParams; wrappedKey: string; authKey: string; device: string; signupCode?: string }) {
    return this.call<AccountHeader>("POST", "/v1/register", body);
  }
  login(body: { account: string; authKey: string; device: string }) { return this.call<AccountHeader>("POST", "/v1/login", body); }
  logout() { return this.call<{ ok: true }>("POST", "/v1/logout", {}); }
  pull(since: number) { return this.call<{ seq: number; more: boolean; keyVersion: number; items: RemoteItem[] }>("GET", `/v1/sync?since=${since}`); }
  push(changes: Change[]) { return this.call<{ seq: number; results: PushResult[] }>("POST", "/v1/push", { changes }); }
  account() {
    return this.call<{ account: string; items: number; devices: { device: string; createdAt: string; lastUsed: string; current: boolean }[] }>(
      "GET", "/v1/account");
  }
  logoutOthers() { return this.call<{ ok: true }>("POST", "/v1/account/logout-others", {}); }
  changePassword(body: { authKey: string; newAuthKey: string; kdf: KdfParams; wrappedKey: string; device: string }) {
    return this.call<AccountHeader>("POST", "/v1/account/password", body);
  }
}

// ---------- Kết nối tài khoản ----------

async function keysFor(password: string, kdf: KdfParams) {
  const masterKey = await deriveMasterKey(password, kdf);
  const authKey = toBase64(await deriveAuthKey(masterKey));
  return { masterKey, authKey };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Tạo tài khoản đồng bộ từ kho đang có trên máy này. Mật khẩu chính của kho thành mật khẩu tài khoản. */
export async function createAccount(opts: {
  api: SyncApi; file: VaultFile; password: string; account: string; device: string; signupCode?: string;
}) {
  const { masterKey, authKey } = await keysFor(opts.password, opts.file.kdf);
  try {
    await unwrapVaultKey(masterKey, opts.file.wrappedKey); // kiểm tra đúng mật khẩu
  } catch (e) {
    if (e instanceof DecryptError) throw new SyncError("Sai master password.");
    throw e;
  } finally {
    masterKey.fill(0);
  }
  const res = await opts.api.register({
    account: opts.account, kdf: opts.file.kdf, wrappedKey: opts.file.wrappedKey, authKey, device: opts.device,
    signupCode: opts.signupCode || undefined,
  });
  const state: SyncState = { ...emptySyncState(), config: { server: opts.api.server, account: opts.account.trim().toLowerCase(), token: res.token, device: opts.device } };
  return { state };
}

/**
 * Đăng nhập tài khoản đã có. Kết quả là kho mới để lưu trên máy này:
 * - Máy chưa có kho: kho rỗng, sẽ tải các mục về khi đồng bộ.
 * - Máy đã có kho: các mục trên máy được mã hoá lại bằng khoá của tài khoản rồi gộp lên.
 * Từ đó, kho trên máy này mở bằng master password của tài khoản.
 */
export async function loginAccount(opts: {
  api: SyncApi; password: string; account: string; device: string;
  local: { file: VaultFile; vaultKey: Uint8Array } | null;
}) {
  const { kdf } = await opts.api.prelogin(opts.account);
  checkKdfParams(kdf);
  const { masterKey, authKey } = await keysFor(opts.password, kdf);
  let vaultKey: Uint8Array;
  let header: AccountHeader;
  try {
    header = await opts.api.login({ account: opts.account, authKey, device: opts.device });
    checkKdfParams(header.kdf);
    vaultKey = await unwrapVaultKey(masterKey, header.wrappedKey);
  } finally {
    masterKey.fill(0);
  }
  let items: EncryptedItem[] = [];
  if (opts.local) {
    if (sameBytes(opts.local.vaultKey, vaultKey)) {
      items = opts.local.file.items;
    } else {
      for (const e of opts.local.file.items) items.push(await encryptItem(vaultKey, e.id, await decryptItem(opts.local.vaultKey, e)));
    }
  }
  const file: VaultFile = { format: "pmvault", version: 1, kdf: header.kdf, wrappedKey: header.wrappedKey, items, updatedAt: nowIso() };
  const state: SyncState = { ...emptySyncState(), config: { server: opts.api.server, account: opts.account.trim().toLowerCase(), token: header.token, device: opts.device } };
  return { file, vaultKey, state };
}

/** Đổi master password khi đang đồng bộ: đổi trên máy chủ trước, rồi mới đổi trên máy. */
export async function changePasswordSynced(opts: { api: SyncApi; file: VaultFile; state: SyncState; oldPassword: string; newPassword: string }) {
  const old = await keysFor(opts.oldPassword, opts.file.kdf);
  let vaultKey: Uint8Array;
  try {
    vaultKey = await unwrapVaultKey(old.masterKey, opts.file.wrappedKey);
  } catch (e) {
    if (e instanceof DecryptError) throw new SyncError(t().wrongCurrent);
    throw e;
  } finally {
    old.masterKey.fill(0);
  }
  const kdf: KdfParams = { ...opts.file.kdf, salt: toBase64(randomBytes(16)) };
  const next = await keysFor(opts.newPassword, kdf);
  const wrappedKey = await wrapVaultKey(next.masterKey, vaultKey);
  next.masterKey.fill(0);
  vaultKey.fill(0);
  const res = await opts.api.changePassword({ authKey: old.authKey, newAuthKey: next.authKey, kdf, wrappedKey, device: opts.state.config!.device });
  const file: VaultFile = { ...opts.file, kdf, wrappedKey, updatedAt: nowIso() };
  const state: SyncState = { ...opts.state, config: { ...opts.state.config!, token: res.token }, needsLogin: false };
  return { file, state };
}

// ---------- Gộp ----------

const sameContent = (a: VaultItem, b: VaultItem) => contentKey(a) === contentKey(b);

function conflictCopy(item: VaultItem): VaultItem {
  const day = nowIso().slice(0, 10);
  return { ...item, title: t().conflictTitle(item.title || item.urls[0] || t().item, day), createdAt: nowIso() };
}

/**
 * Gộp các mục tải từ máy chủ vào kho trên máy. Trả về kho và trạng thái mới; không sửa đối tượng cũ.
 * Mọi bản mã từ máy chủ phải giải mã được bằng khoá kho (và đúng mã mục), nếu không thì dừng,
 * để máy chủ hỏng hoặc bị chiếm không làm hỏng kho trên máy.
 */
export async function mergeRemote(file: VaultFile, vaultKey: Uint8Array, state: SyncState, remote: RemoteItem[]) {
  const items = new Map(file.items.map((e) => [e.id, e.data]));
  const synced = { ...state.synced };
  let changed = false;
  let conflicts = 0;

  for (const r of remote) {
    if (typeof r.id !== "string" || !isValidItemId(r.id) || !Number.isInteger(r.rev)) throw new SyncError(t().serverBadData);
    const remoteData = r.deleted ? null : r.data;
    let remoteItem: VaultItem | null = null;
    if (remoteData !== null) {
      try {
        remoteItem = await decryptItem(vaultKey, { id: r.id, data: remoteData });
      } catch {
        throw new SyncError(t().serverWrongKey);
      }
    }
    const localData = items.get(r.id) ?? null;
    const baseData = synced[r.id]?.data ?? null;
    synced[r.id] = { rev: r.rev, data: remoteData };

    const set = (data: string | null) => {
      if ((items.get(r.id) ?? null) === data) return;
      if (data === null) items.delete(r.id); else items.set(r.id, data);
      changed = true;
    };

    if (localData === baseData || localData === remoteData) { set(remoteData); continue; }

    if (remoteData === baseData) continue; // máy chủ chỉ trả lại đúng bản đã có: giữ bản mới sửa trên máy

    // Mục này đã đổi ở cả hai nơi từ lần đồng bộ trước: xung đột.
    if (remoteItem === null) continue; // máy chủ xoá, máy này sửa: giữ bản sửa (sẽ được gửi lại)
    if (localData === null) { set(remoteData); continue; } // máy này xoá, máy khác sửa: lấy bản sửa
    const localItem = await decryptItem(vaultKey, { id: r.id, data: localData });
    if (sameContent(localItem, remoteItem)) { set(remoteData); continue; }
    conflicts++;
    const localWins = localItem.updatedAt > remoteItem.updatedAt;
    const loser = localWins ? remoteItem : localItem;
    if (!localWins) set(remoteData);
    const copy = await encryptItem(vaultKey, newItemId(), conflictCopy(loser));
    items.set(copy.id, copy.data);
    changed = true;
  }

  const nextFile: VaultFile = changed
    ? { ...file, items: [...items].map(([id, data]) => ({ id, data })), updatedAt: nowIso() }
    : file;
  return { file: nextFile, state: { ...state, synced }, changed, conflicts };
}

/** Các thay đổi trên máy chưa gửi lên: so kho hiện tại với bản đã đồng bộ lần trước. */
export function pendingChanges(file: VaultFile, state: SyncState): Change[] {
  const out: Change[] = [];
  const local = new Map(file.items.map((e) => [e.id, e.data]));
  for (const [id, data] of local) {
    const s = state.synced[id];
    if (!s || s.data !== data) out.push({ id, data, baseRev: s?.rev ?? 0 });
  }
  for (const [id, s] of Object.entries(state.synced)) {
    if (!local.has(id) && s.data !== null) out.push({ id, data: null, baseRev: s.rev });
  }
  return out;
}

// ---------- Một lượt đồng bộ ----------

export interface SyncStore {
  /** Chạy fn trong khoá, để popup và nền không cùng ghi kho một lúc. */
  withLock<T>(fn: () => Promise<T>): Promise<T>;
  load(): Promise<{ file: VaultFile | null; state: SyncState }>;
  /** Ghi kho và trạng thái trong một lần (để không bao giờ lệch nhau). */
  save(file: VaultFile, state: SyncState): Promise<void>;
  saveState(state: SyncState): Promise<void>;
}

export interface SyncSummary { pulled: number; pushed: number; conflicts: number; changed: boolean }

export async function syncOnce(store: SyncStore, vaultKey: Uint8Array, fetchFn?: FetchFn): Promise<SyncSummary> {
  const summary: SyncSummary = { pulled: 0, pushed: 0, conflicts: 0, changed: false };
  const first = await store.load();
  const cfg = first.state.config;
  if (!cfg) throw new SyncError(t().notConnected);
  const api = new SyncApi(cfg.server, cfg.token, fetchFn);

  // Gộp một nhóm mục từ máy chủ vào kho, trong khoá.
  const apply = async (remote: RemoteItem[], seq: number | null) => {
    await store.withLock(async () => {
      const { file, state } = await store.load();
      if (!file || state.config?.token !== cfg.token) throw new SyncError(t().changedMeanwhile);
      const m = await mergeRemote(file, vaultKey, state, remote);
      if (seq !== null) m.state.lastSeq = Math.max(m.state.lastSeq, seq);
      summary.conflicts += m.conflicts;
      summary.changed ||= m.changed;
      await store.save(m.file, m.state);
    });
  };

  try {
    for (let round = 0; round < 5; round++) {
      // 1. Tải về
      for (;;) {
        const { state } = await store.load();
        const res = await api.pull(state.lastSeq);
        if (!Array.isArray(res.items) || !Number.isInteger(res.seq)) throw new SyncError(t().serverBadData);
        summary.pulled += res.items.length;
        await apply(res.items, res.seq);
        if (!res.more) break;
      }
      // 2. Gửi lên
      const pending = await store.withLock(async () => {
        const { file, state } = await store.load();
        return file ? pendingChanges(file, state) : [];
      });
      if (!pending.length) break;
      for (let i = 0; i < pending.length; i += 500) {
        const batch = pending.slice(i, i + 500);
        const { state: before } = await store.load();
        const res = await api.push(batch);
        const rejected: RemoteItem[] = [];
        await store.withLock(async () => {
          const { state } = await store.load();
          const synced = { ...state.synced };
          for (const r of res.results) {
            const c = batch.find((x) => x.id === r.id);
            if (!c) continue;
            if (r.ok && Number.isInteger(r.rev)) { synced[c.id] = { rev: r.rev!, data: c.data }; summary.pushed++; }
            else if (r.current) rejected.push({ ...r.current, id: c.id });
          }
          // Không ai khác ghi xen giữa thì có thể dời mốc tải về, đỡ tải lại chính các mục vừa gửi.
          const lastSeq = res.seq === before.lastSeq + 1 && state.lastSeq === before.lastSeq ? res.seq : state.lastSeq;
          await store.saveState({ ...state, synced, lastSeq });
        });
        if (rejected.length) await apply(rejected, null); // gộp bản hiện tại trên máy chủ, vòng sau gửi lại
      }
    }
    await store.withLock(async () => {
      const { state } = await store.load();
      await store.saveState({ ...state, lastSyncAt: nowIso(), lastError: undefined, needsLogin: false });
    });
    return summary;
  } catch (e) {
    await store.withLock(async () => {
      const { state } = await store.load();
      if (state.config?.token !== cfg.token) return;
      await store.saveState({ ...state, lastError: e instanceof Error ? e.message : String(e), needsLogin: e instanceof SyncAuthError || state.needsLogin });
    });
    throw e;
  }
}

