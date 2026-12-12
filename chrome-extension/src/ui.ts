// Hàm nhỏ để dựng giao diện. Luôn dùng textContent (không dùng innerHTML) để
// dữ liệu trong vault không thể chèn mã vào giao diện.
type Attrs = Record<string, string | boolean | number | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = String(v);
    else if (k === "value") (el as HTMLInputElement).value = String(v);
    else if (k === "checked") (el as HTMLInputElement).checked = Boolean(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function render(root: HTMLElement, ...nodes: Node[]) {
  root.replaceChildren(...nodes);
}

export function field(label: string, input: HTMLElement, extra?: Node) {
  return h("label", { class: "field" }, h("span", {}, label), h("div", { class: "row" }, input, extra ?? null));
}

export function toast(msg: string) {
  const t = h("div", { class: "toast", role: "status" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2000);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
