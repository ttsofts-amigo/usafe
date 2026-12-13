// Giả lập một phần API của Chrome để chạy thử popup trong môi trường test (jsdom).
export function makeFakeChrome(tabUrl: string, uiLanguage = "vi") {
  const local: Record<string, unknown> = {};
  const session: Record<string, unknown> = {};
  const area = (store: Record<string, unknown>) => ({
    async get(keys: string | string[]) {
      const ks = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(ks.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
    },
    async set(o: Record<string, unknown>) { Object.assign(store, structuredClone(o)); },
    async remove(keys: string | string[]) { for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k]; },
    async setAccessLevel() {},
  });
  const alarms: Record<string, { when: number }> = {};
  const scriptCalls: { target: unknown; func: Function; args: unknown[] }[] = [];
  const chrome = {
    storage: { local: area(local), session: area(session) },
    alarms: {
      async create(name: string, info: { when: number }) { alarms[name] = info; },
      async clear(name: string) { delete alarms[name]; return true; },
    },
    tabs: { async query() { return [{ id: 7, url: tabUrl }]; } },
    scripting: {
      async executeScript(opts: { target: unknown; func: Function; args: unknown[] }) {
        scriptCalls.push(opts);
        return [{ result: "filled" }];
      },
    },
    i18n: { getUILanguage: () => uiLanguage },
    runtime: { id: "test", openOptionsPage() {}, async sendMessage() { return undefined; } },
  };
  return { chrome, local, session, alarms, scriptCalls };
}
