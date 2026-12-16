// Bật đồng bộ bằng email + master password (dùng chung cho trang cài đặt và popup).
// - Máy có kho: tạo tài khoản từ kho này; nếu email đã có tài khoản thì đăng nhập và gộp kho vào.
// - Máy chưa có kho: đăng nhập và tải kho về.
import { DecryptError } from "./core/crypto";
import { DEFAULT_SERVER, SyncApi, SyncError, createAccount, loginAccount, normalizeServer, syncOnce } from "./core/sync";
import { unlockVault } from "./core/vault";
import { chromeSyncStore, loadVault, peekKey, rememberKey, saveSyncState, saveVaultAndSync, withVaultLock } from "./storage";
import { t } from "./i18n";
import { field, h } from "./ui";

export const defaultDevice = () => {
  const p = (navigator as any).userAgentData?.platform || navigator.platform || t().computer;
  return t().defaultDevice(p);
};

export interface ConnectInput {
  server?: string;
  account: string;
  password: string;
  device?: string;
  signupCode?: string;
  /** Hỏi trước khi gộp các mục trên máy này vào một tài khoản đã có. */
  confirmMerge: (count: number, account: string) => boolean;
}

export type ConnectResult = "created" | "signed-in" | "cancelled";

export async function enableSync(o: ConnectInput): Promise<ConnectResult> {
  const api = new SyncApi(normalizeServer(o.server?.trim() || DEFAULT_SERVER));
  const account = o.account.trim();
  if (!account) throw new SyncError(t().needAccount);
  if (!o.password) throw new SyncError(t().needPassword);
  const device = o.device?.trim() || defaultDevice();
  const file = await loadVault();

  const login = async (local: { file: NonNullable<typeof file>; vaultKey: Uint8Array } | null): Promise<ConnectResult> => {
    if (local && local.file.items.length && !o.confirmMerge(local.file.items.length, account)) return "cancelled";
    const r = await loginAccount({ api, password: o.password, account, device, local });
    await withVaultLock(() => saveVaultAndSync(r.file, r.state));
    await rememberKey(r.vaultKey);
    await syncOnce(chromeSyncStore, r.vaultKey);
    return "signed-in";
  };

  if (!file) return login(null);

  const localKey = await unlockVault(file, o.password).catch((e) => {
    if (e instanceof DecryptError) return null;
    throw e;
  });
  if (!localKey) {
    // Mật khẩu không mở được kho trên máy này: có thể là mật khẩu của một tài khoản đã có (khác kho này).
    const open = await peekKey();
    if (!open) throw new SyncError(t().wrongLocalMaster);
    try {
      return await login({ file, vaultKey: open });
    } catch (e) {
      if (e instanceof SyncError && e.status === 401) throw new SyncError(t().wrongMasterEither(account));
      throw e;
    }
  }
  try {
    const { state } = await createAccount({ api, file, password: o.password, account, device, signupCode: o.signupCode });
    await saveSyncState(state);
    await rememberKey(localKey);
    await syncOnce(chromeSyncStore, localKey);
    return "created";
  } catch (e) {
    // Email đã có tài khoản (tạo trên iPhone hay máy khác): đăng nhập và gộp kho này vào.
    if (e instanceof SyncError && e.status === 409) return login({ file, vaultKey: localKey });
    throw e;
  }
}

/** Ô nhập email + master password, và phần "máy chủ khác" thu gọn. Dùng chung cho cài đặt và popup. */
export function accountForm() {
  const account = h("input", { type: "email", placeholder: t().emailExample, autocomplete: "username" });
  const pw = h("input", { type: "password", autocomplete: "current-password" });
  const server = h("input", { type: "url", placeholder: DEFAULT_SERVER, autocomplete: "off" });
  const device = h("input", { type: "text", value: defaultDevice() });
  const code = h("input", { type: "text", autocomplete: "off" });
  const advanced = h("details", { class: "advanced" },
    h("summary", {}, t().otherServer),
    h("p", { class: "muted" }, t().otherServerHint),
    field(t().serverUrl, server),
    field(t().deviceName, device),
    field(t().signupCode, code));
  return {
    nodes: [field(t().accountName, account), field(t().masterPassword, pw), advanced],
    values: () => ({ server: server.value, account: account.value, password: pw.value, device: device.value, signupCode: code.value }),
    clearPassword: () => { pw.value = ""; },
  };
}

