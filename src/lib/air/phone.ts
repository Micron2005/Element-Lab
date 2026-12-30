import { bytesOf, textOf, type Air, type Host, type Joined, type Net, type Radio, type Side } from "./air";
import { EVENT, FLAG, Node, readAdvert, type Bluetooth } from "./ble";
import { readAnswer } from "./http";

/** The phone of someone who tries things out: it joins a network and opens pages, and behaves as a browser does. */
export type PageProblem = "noWifi" | "noAddress" | "nobody" | "refused" | "noAnswer" | "empty" | "notHttp" | "secure";
export interface Page {
  url: string;
  state: "loading" | "done" | "failed";
  problem?: PageProblem;
  code: number;
  type: string;
  text: string;
  /** Goes up with each page that is opened. */
  n: number;
  from: number;
}
const [JOINING, PATIENCE, AGAIN] = [1.8, 15, 3];
const AGENT = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
/** Where a link on a page leads. */
export function follow(from: string, link: string): string { try { return new URL(link, from).href; } catch { return link; } }

export class Phone {
  wifi: Joined | null = null;
  page: Page | null = null;
  private side: Side | null = null;
  private wants = { ssid: "", key: "" };
  private tried = -Infinity;
  private count = 0;
  /** Its Bluetooth, as an app for trying things out uses it. */
  readonly blue: Blue;
  constructor(private readonly air: Air, readonly radio: Radio, private readonly host: Host, ble: Bluetooth) { this.blue = new Blue(ble, radio); }

  /** False when nobody said which network it should be on. */
  get told() { return this.wants.ssid !== ""; }
  /** Which network it should be on. An empty name means none. */
  want(ssid: string, key: string, now: number) {
    if (ssid === this.wants.ssid && key === this.wants.key) return;
    this.wants = { ssid, key };
    if (this.wifi) this.air.leave(this.wifi);
    this.wifi = null;
    this.tried = -Infinity;
    this.tick(now);
  }
  tick(now: number) {
    this.blue.tick(now);
    if (this.wifi?.net && !this.wifi.net.on) this.wifi = null;
    const failed = this.wifi && !this.wifi.net && now >= this.wifi.at;
    // A phone goes on looking for a network it knows, but does not try a wrong password again and again.
    if (this.wants.ssid && (!this.wifi || (failed && this.wifi.fail !== "key")) && now - this.tried > AGAIN) {
      this.tried = now;
      this.wifi = this.air.join(this.radio, this.host, this.wants.ssid, this.wants.key, now, JOINING);
    }
    if (this.page?.state === "loading" && now - this.page.from > PATIENCE) this.fail("noAnswer");
  }
  joined(now: number): { net: Net; ip: string } | null { return this.wifi?.net && now >= this.wifi.at ? { net: this.wifi.net, ip: this.wifi.ip } : null; }
  private fail(problem: PageProblem) { if (this.page) this.page = { ...this.page, state: "failed", problem }; this.side = null; }

  open(link: string, now: number, method = "GET", body = "", type = "application/x-www-form-urlencoded") {
    const text = link.trim();
    const url = /^[a-z]+:\/\//i.test(text) ? text : `http://${text}`;
    this.side?.close(now);
    this.count += 1;
    this.page = { url, state: "loading", code: 0, type: "", text: "", n: this.count, from: now };
    this.ask(url, now, method, body, type, true);
  }
  /** What a script on the page asks for, without leaving the page. */
  fetch(link: string, now: number, method: string, body: string, done: (answer: { code: number; type: string; text: string } | null) => void) {
    this.ask(follow(this.page?.url ?? "http://x/", link), now, method, body, "text/plain;charset=UTF-8", false, done);
  }
  private ask(url: string, now: number, method: string, body: string, type: string, shown: boolean, done?: (answer: { code: number; type: string; text: string } | null) => void) {
    const fail = (problem: PageProblem) => { if (shown) this.fail(problem); done?.(null); };
    const me = this.joined(now);
    if (!me) return fail("noWifi");
    let at: URL;
    try { at = new URL(url); } catch { return fail("noAddress"); }
    if (at.protocol === "https:") return fail("secure");
    const ip = /^\d+\.\d+\.\d+\.\d+$/.test(at.hostname) ? at.hostname : "";
    if (!ip) return fail("noAddress");
    const found = this.air.find([me], ip);
    if (!found) return fail("nobody");
    const side = this.air.connect(this.host, me.ip, found.host, ip, Number(at.port || 80), now);
    if (!side) return fail("refused");
    if (shown) this.side = side;
    let got: number[] = [];
    let over = false;
    const look = (closed: boolean, when: number) => {
      if (over) return;
      const answer = readAnswer(got, closed, method === "HEAD");
      if (answer === "raw") { over = true; side.close(when); return fail("notHttp"); }
      if (!answer) { if (closed) { over = true; fail("empty"); } return; }
      const text = textOf(answer.body).slice(0, 200_000);
      if (shown && this.side === side) this.page = { ...this.page!, code: answer.code, type: answer.type, text, state: answer.whole ? "done" : "loading" };
      if (!answer.whole) return;
      over = true;
      side.close(when);
      done?.({ code: answer.code, type: answer.type, text });
      if (!shown) return;
      const to = answer.headers.get("location");
      if (to && answer.code >= 301 && answer.code <= 308) { this.open(follow(url, to), when); return; }
      // Browsers look for a small picture as well, whether there is one or not. Programs that count requests should know.
      if (!/rel=["']?(shortcut )?icon/i.test(text) && !this.asked.has(at.host)) { this.asked.add(at.host); this.ask(new URL("/favicon.ico", url).href, when + 0.03, "GET", "", "", false, () => {}); }
    };
    side.heard = (packet) => { got = [...got, ...packet.bytes]; look(false, packet.at); };
    side.ended = (when) => look(true, when);
    const length = bytesOf(body).length;
    const head = `${method} ${at.pathname}${at.search} HTTP/1.1\r\nHost: ${at.host}\r\nConnection: keep-alive\r\n${method === "GET" ? "" : `Content-Length: ${length}\r\nContent-Type: ${type}\r\n`}User-Agent: ${AGENT}\r\nAccept: ${shown ? "text/html,application/xhtml+xml,*/*;q=0.8" : "*/*"}\r\nAccept-Encoding: gzip, deflate\r\nAccept-Language: en\r\n\r\n`;
    side.send(bytesOf(head + body), now + 0.004);
  }
  private readonly asked = new Set<string>();
}
/** An app that looks for Bluetooth things nearby, connects to one, and reads, writes and listens. */
export interface BlueItem { handle: number; uuid: string; service: string; flags: number; value: number[] | null; heard: boolean }
export class Blue {
  readonly node: Node;
  state: "off" | "looking" | "joining" | "joined" | "lost" = "off";
  /** What it is joined to. */
  name = "";
  items: BlueItem[] = [];
  /** What came by itself, last. */
  log: { at: number; uuid: string; bytes: number[] }[] = [];
  refused = 0;
  private events: { event: number; data: unknown[]; at: number }[] = [];
  private services: string[] = [];
  constructor(private readonly ble: Bluetooth, radio: Radio) {
    this.node = ble.add(new Node(ble, radio, 1, [0x5a, 0x11, 0x22, 0x33, 0x44, 0x55], (event, data, at) => { this.events.push({ event, data, at }); }, 247));
    this.node.on = true;
  }
  /** Who can be heard now, loudest first. */
  near(): { address: string; name: string; services: string[]; rssi: number }[] {
    return this.ble.heard(this.node).map(({ node, rssi }) => {
      const [a, b] = [readAdvert(node.advert!.data), readAdvert(node.advert!.answer)];
      return { address: node.address.map((n) => n.toString(16).padStart(2, "0")).join(":"), name: a.name || b.name, services: [...a.services, ...b.services], rssi };
    }).sort((a, b) => b.rssi - a.rssi);
  }
  private get link() { return this.node.links[0]; }
  connect(address: string, now: number) {
    this.leave(now);
    this.name = this.near().find((item) => item.address === address)?.name ?? "";
    [this.items, this.services, this.log, this.state] = [[], [], [], "joining"];
    this.ble.connect(this.node, address.split(":").map((part) => Number.parseInt(part, 16)), now, 5);
  }
  leave(now: number) { if (this.link) this.ble.drop(this.link, now); this.state = "off"; }
  read(handle: number, now: number) { if (this.link) this.ble.read(this.link, handle, now); }
  write(handle: number, bytes: number[], now: number) { const item = this.items.find((one) => one.handle === handle); if (this.link && item) this.ble.write(this.link, handle, bytes, now, Boolean(item.flags & FLAG.write)); }
  listen(handle: number, on: boolean, now: number) {
    const item = this.items.find((one) => one.handle === handle);
    if (!this.link || !item) return;
    item.heard = on;
    this.ble.write(this.link, handle + 1, [on ? (item.flags & FLAG.notify ? 1 : 2) : 0, 0], now, true);
  }
  tick(now: number) {
    const due = this.events.filter((item) => item.at <= now);
    if (!due.length) return;
    this.events = this.events.filter((item) => item.at > now);
    for (const { event, data, at } of due) {
      const link = this.link;
      if (event === EVENT.peripheralConnect && link) { this.state = "joined"; this.ble.exchange(link, at); this.ble.discover(link, at, null); }
      else if (event === EVENT.peripheralDisconnect) { if (this.state !== "off") this.state = "lost"; }
      else if (event === EVENT.service && link) { this.services.push(data[3] as string); }
      else if (event === EVENT.serviceDone && link) this.ble.characteristics(link, at, 0, 65535, null);
      else if (event === EVENT.characteristic && link) {
        const handle = data[2] as number;
        const service = link.peripheral.services.find((one) => handle > one.from && handle <= one.to)?.uuid ?? "";
        this.items.push({ handle, uuid: data[4] as string, service, flags: data[3] as number, value: null, heard: false });
      } else if (event === EVENT.characteristicDone) for (const item of this.items) { if (item.flags & FLAG.read) this.read(item.handle, at); if (item.flags & (FLAG.notify | FLAG.indicate)) this.listen(item.handle, true, at); }
      else if (event === EVENT.read || event === EVENT.notify || event === EVENT.indicate) {
        const item = this.items.find((one) => one.handle === data[1]);
        if (!item) continue;
        item.value = data[2] as number[];
        if (event !== EVENT.read) { this.log.push({ at, uuid: item.uuid, bytes: data[2] as number[] }); if (this.log.length > 60) this.log.shift(); }
      } else if (event === EVENT.writeDone || event === EVENT.readDone) this.refused = data[2] as number;
    }
  }
}
export interface Press { url: string; method: string; body: string }
const attribute = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v !== undefined);
/** What can be pressed on a page: links, forms with something filled in, and what its scripts ask for. */
export function presses(html: string): Press[] {
  const outside = (link: string) => /^(https?:|data:|mailto:|javascript:|\/\/)|\.(css|ico|png|jpe?g|js)$/i.test(link);
  const found: Press[] = [];
  const add = (url: string, method = "GET", body = "") => { if (!outside(url) && !found.some((item) => item.url === url && item.method === method && item.body === body)) found.push({ url, method, body }); };
  const rest = html.replace(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi, (_, head: string, inner: string) => {
    const fields = [...inner.matchAll(/<(input|select|textarea|button)\b([^>]*)>/gi)].map(([, tag, more]) => ({ tag: tag.toLowerCase(), name: attribute(more, "name"), type: (attribute(more, "type") ?? "text").toLowerCase(), value: attribute(more, "value"), max: attribute(more, "max") }));
    const sends = fields.filter((field) => field.tag === "button" || field.type === "submit");
    const others = fields.filter((field) => field.name && !sends.includes(field)).map((field) => [field.name!, field.value ?? (/range|number/.test(field.type) ? field.max ?? "50" : field.type === "color" ? "#ff8000" : "hello")]);
    const [to, method] = [attribute(head, "action") ?? "", (attribute(head, "method") ?? "get").toUpperCase()];
    for (const send of sends.length ? sends : [null]) {
      const text = new URLSearchParams([...others, ...(send?.name ? [[send.name, send.value ?? ""]] : [])]).toString();
      if (method === "POST") add(to || "/", "POST", text); else add(`${(to || "/").split("?")[0]}${text ? `?${text}` : ""}`);
    }
    return "";
  });
  for (const [, link] of rest.matchAll(/(?:href|fetch|open|location(?:\.href)?)\s*(?:=|\()\s*\\?["'`]([^"'`#\\]+)\\?["'`]/gi)) add(/=$/.test(link) ? `${link}100` : link.replace(/\$\{[^}]*\}/g, "100"));
  return found.slice(0, 8);
}
