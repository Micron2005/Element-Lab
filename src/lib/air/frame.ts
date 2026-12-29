/**
 * A page that a board sent, made ready to be shown in a frame that can do nothing outside itself. What it wants to open or fetch
 * is told to the app, which asks the board in the simulation. Nothing of it ever goes to a real network.
 */
const RULES = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
/** Runs inside the frame, before anything of the page. */
function inside(url: string, again: { seconds: number; to: string } | null) {
  const post = (what: object) => parent.postMessage({ lab: true, ...what }, "*");
  const full = (link: unknown) => { try { return new URL(String(link), url).href; } catch { return String(link); } };
  const go = (link: unknown, method = "GET", body = "") => post({ go: full(link), method, body });
  const here = new URL(url);
  const place: Record<string, unknown> = { assign: go, replace: go, reload: () => go(url), toString: () => url };
  for (const key of ["host", "hostname", "port", "pathname", "search", "hash", "origin", "protocol"] as const) Object.defineProperty(place, key, { get: () => here[key], set: () => {} });
  Object.defineProperty(place, "href", { get: () => url, set: (v) => go(v) });
  Object.defineProperty(window, "__at", { get: () => place, set: (v) => go(v) });
  document.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a[href]");
    const to = link?.getAttribute("href") ?? "";
    if (!link || event.defaultPrevented || to.startsWith("#")) return;
    event.preventDefault();
    if (!/^(javascript|mailto|tel|data):/i.test(to)) go(to);
  });
  const send = (form: HTMLFormElement, by?: HTMLElement | null) => {
    const fields = new URLSearchParams();
    new FormData(form, by).forEach((v, k) => fields.append(k, String(v)));
    const to = by?.getAttribute("formaction") ?? form.getAttribute("action") ?? url;
    if ((by?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "get").toLowerCase() === "post") return go(to, "POST", fields.toString());
    const next = new URL(full(to));
    next.search = fields.toString();
    go(next.href);
  };
  document.addEventListener("submit", (event) => { if (event.defaultPrevented) return; event.preventDefault(); send(event.target as HTMLFormElement, event.submitter); });
  HTMLFormElement.prototype.submit = function () { send(this); };
  type Answer = { code: number; type: string; text: string } | null;
  const waiting = new Map<number, (answer: Answer) => void>();
  let count = 0;
  const ask = (link: unknown, method: string, body: unknown, done: (answer: Answer) => void) => {
    count += 1;
    waiting.set(count, done);
    post({ ask: count, url: full(link), method: method.toUpperCase(), body: body === undefined || body === null ? "" : body instanceof FormData ? new URLSearchParams(body as unknown as Record<string, string>).toString() : String(body) });
  };
  window.addEventListener("message", (event) => {
    if (event.source !== parent || !event.data?.id) return;
    waiting.get(event.data.id)?.(event.data.answer);
    waiting.delete(event.data.id);
  });
  window.fetch = (what, how) => new Promise((ok, no) => ask(what instanceof Request ? what.url : what, how?.method ?? "GET", how?.body, (answer) => {
    if (!answer) return no(new TypeError("Failed to fetch"));
    const empty = answer.code === 204 || answer.code === 304;
    ok(new Response(empty ? null : answer.text, { status: Math.min(599, Math.max(200, answer.code)), headers: { "content-type": answer.type || "text/plain" } }));
  }));
  class Asks extends EventTarget {
    readyState = 0; status = 0; statusText = ""; responseText = ""; responseType = ""; timeout = 0;
    onload: (() => void) | null = null; onerror: (() => void) | null = null; onreadystatechange: (() => void) | null = null; onloadend: (() => void) | null = null;
    private to: [string, string] = ["GET", ""]; private type = "";
    get response() { return this.responseType === "json" ? JSON.parse(this.responseText || "null") : this.responseText; }
    open(method: string, link: string) { this.to = [method, link]; this.readyState = 1; }
    setRequestHeader() {}
    abort() {}
    getResponseHeader(name: string) { return name.toLowerCase() === "content-type" ? this.type : null; }
    send(body?: unknown) {
      ask(this.to[1], this.to[0], body, (answer) => {
        this.readyState = 4;
        if (answer) { this.status = answer.code; this.statusText = answer.code === 200 ? "OK" : ""; this.responseText = answer.text; this.type = answer.type; }
        this.onreadystatechange?.();
        if (answer) this.onload?.(); else this.onerror?.();
        this.onloadend?.();
        this.dispatchEvent(new Event(answer ? "load" : "error"));
      });
    }
  }
  (window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = Asks;
  if (again) setTimeout(() => go(again.to), again.seconds * 1000);
}
const PLACE = /(?<![\w$."'`/-])(?:(?:window|document|self|top|parent)\.)?location\b(?!\s*:|["'`-])/g;
/** True when the page wants something from another place, which is not fetched. */
export const wantsMore = (html: string) => /<(?:script|img|link|iframe|video|audio)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(html);
export function framed(html: string, url: string): string {
  let again: { seconds: number; to: string } | null = null;
  const page = html
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, (tag) => { const found = /content\s*=\s*["']?\s*([\d.]+)\s*(?:;\s*url\s*=\s*([^"'>]+))?/i.exec(tag); if (found) again = { seconds: Math.max(0.5, Number(found[1])), to: found[2]?.trim() || url }; return ""; })
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, a: string, code: string, b: string) => a + code.replace(PLACE, "__at") + b)
    .replace(/(\son\w+\s*=\s*)("[^"]*"|'[^']*')/gi, (_, a: string, code: string) => a + code.replace(PLACE, "__at"));
  // Nothing in what is handed over may end the script early.
  const hand = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><meta name="viewport" content="width=device-width"><script>(${inside.toString()})(${hand(url)},${hand(again)})</script>${page.replace(/^\s*<!doctype[^>]*>/i, "")}`;
}
