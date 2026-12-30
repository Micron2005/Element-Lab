import { FLAG } from "./ble";
import { bytesOf, type Trouble } from "./air";
import { follow, presses, type Page, type Press } from "./phone";
import type { Room } from "./room";

/** What somebody would try by hand, done by itself while a circuit is tested: open the page of a board and press all there is on it, and send words. */
export interface Visit { phone: string; board: string; url: string; state: Page["state"]; problem?: Page["problem"]; code: number }
export interface Heard { trouble: Trouble[]; did: string[]; visits: Visit[]; /** Boards that wait for somebody to come: with a page, or with a name to be found by. */ waits: { board: string; how: "page" | "blue"; port: number }[]; asked: { url: string; unknown: boolean }[]; phones: { id: string; joined: boolean; fail: string }[] }

const WORD = /(?:==|\bin\b|find\(|startswith\(|!=|case)\s*b?["']([^"'\\\n]{1,20})["']|b?["']([^"'\\\n]{1,20})["']\s*(?:==|\bin\b)/g;
/** The words a program compares with what it gets. They are what somebody would send it. */
export const wordsOf = (codes: string[]): string[] => [...new Set([...codes.flatMap((code) => [...code.replace(/#[^\n]*/g, "").matchAll(WORD)].map((m) => m[1] ?? m[2])).filter((word) => !/^(__main__|GET|POST|HTTP|\s*)$|^GET |^\//.test(word)), "on", "1", "off"])].slice(0, 8);
const [WAIT, PAUSE] = [0.7, 0.5];

export class Visitor {
  readonly visits: Visit[] = [];
  private todo = new Map<string, { board: string; list: Press[]; opened: boolean; from: string }>();
  private next = 0;
  private words: string[];
  private sent = 0;
  private posted = 0;
  private met = false;
  constructor(private readonly room: Room, codes: string[]) { this.words = wordsOf(codes); }
  private waits(): Heard["waits"] {
    const { air, ble } = this.room;
    return [
      ...[...air.hosts].filter(([id]) => air.radios.get(id)?.kind === "board").flatMap(([board, host]) => { const port = [80, 8080, 8000, 5000].find((n) => host.listeners.has(n)); return port ? [{ board, how: "page" as const, port }] : []; }),
      ...ble.nodes.filter((node) => node.radio.kind === "board" && node.on && (node.advert?.connectable || (node.links.length > 0 && node.services.length > 0))).map((node) => ({ board: node.radio.id, how: "blue" as const, port: 0 })),
    ];
  }
  /** Does the next thing, if it is time. True while there is more to come. */
  step(now: number): boolean {
    const { air, internet, phones } = this.room;
    const waits = this.waits();
    let more = false;
    if (now < this.next) return this.busy(waits);
    for (const [id, phone] of phones) {
      // A phone nobody told anything joins the network a board makes, as one does to reach it.
      if (!phone.told) { const net = air.nets.find((item) => item.radio.kind === "board"); if (net) phone.want(net.ssid, net.key, now); }
      const me = phone.joined(now);
      const page = waits.find((item) => item.how === "page" && me && [...me.net.hosts.values()].some((host) => host.id === item.board));
      let own = this.todo.get(id);
      if (page && !own) {
        const ip = [...me!.net.hosts].find(([, host]) => host.id === page.board)![0];
        const url = `http://${ip}${page.port === 80 ? "" : `:${page.port}`}/`;
        own = { board: page.board, list: [], opened: false, from: url };
        this.todo.set(id, own);
        phone.open(url, now);
        this.next = now + WAIT;
        return true;
      }
      if (own && phone.page) {
        if (phone.page.state === "loading") { more = true; continue; }
        if (!own.opened) { own.opened = true; own.list = phone.page.state === "done" ? presses(phone.page.text) : []; this.note(id, own.board, phone.page); }
        else if (this.visits.length < 9 && this.visits[this.visits.length - 1]?.url !== phone.page.url) this.note(id, own.board, phone.page);
        const press = own.list.shift();
        if (press) { phone.open(follow(own.from, press.url), now, press.method, press.body); this.next = now + WAIT; return true; }
      }
      const { blue } = phone;
      if (!this.met && blue.state === "off") { const [found] = blue.near(); if (found) { this.met = true; blue.connect(found.address, now); this.next = now + PAUSE * 2; return true; } }
      if (blue.state === "joining") more = true;
      const open = blue.state === "joined" ? blue.items.filter((item) => item.flags & (FLAG.write | FLAG.writeQuiet)) : [];
      if (open.length && this.sent < this.words.length) { for (const item of open) blue.write(item.handle, bytesOf(this.words[this.sent]), now); this.sent += 1; this.next = now + PAUSE; return true; }
    }
    const topics = internet.topics();
    if (topics.length && this.posted < this.words.length) { for (const topic of topics) internet.pass(topic.replace(/#$/, "test").replace(/\+/g, "test"), bytesOf(this.words[this.posted]), now, "you"); this.posted += 1; this.next = now + PAUSE; return true; }
    return more;
  }
  private busy(waits: Heard["waits"]) { return waits.length > 0; }
  private note(phone: string, board: string, page: Page) { this.visits.push({ phone, board, url: page.url, state: page.state, problem: page.problem, code: page.code }); }
  heard(now: number): Heard {
    const { air, internet, phones } = this.room;
    return { trouble: [...air.trouble], did: [...air.did], visits: this.visits, waits: this.waits(), asked: internet.asked.map(({ url, unknown }) => ({ url, unknown })), phones: [...phones].map(([id, phone]) => ({ id, joined: phone.joined(now) !== null, fail: phone.wifi?.fail ?? "" })) };
  }
}
