import { Host, textOf, type Air, type Side } from "./air";
import { answerWith, readRequest, type Request } from "./http";

/**
 * A stand-in for the internet. Nothing here leaves the computer: what a site answers is written down by the person, one site on
 * a line, and a few that every example uses are there already.
 */
export interface Asked { at: number; method: string; url: string; body: string; /** Nobody has said what this site answers. */ unknown: boolean }
export interface Letter { at: number; topic: string; text: string; /** The board or "you". */ from: string }

const EXAMPLE = '<!doctype html><html lang="en"><head><title>Example Domain</title></head><body><div><h1>Example Domain</h1><p>This domain is for use in documentation examples without needing permission.</p></div></body></html>\n';
const THINK = 0.06;
export const cleanName = (name: string) => name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
/** The lines "address = answer". */
export function readAnswers(text: string): { at: string; answer: string }[] {
  return text.split(/\r?\n/).flatMap((line) => { const k = line.indexOf(" = ") >= 0 ? line.indexOf(" = ") + 1 : line.search(/=(?=[^=]*$)/); return k > 0 && line.trim() ? [{ at: cleanName(line.slice(0, k)), answer: line.slice(k + 1).trim() }] : []; });
}
export class Internet {
  readonly asked: Asked[] = [];
  readonly letters: Letter[] = [];
  answers: { at: string; answer: string }[] = [];
  private readonly names = new Map<string, string>();
  private readonly readers: { side: Side; topics: string[]; name: string; seen: number }[] = [];
  constructor(private readonly air: Air, /** Milliseconds of the calendar at the start. */ private readonly began: number) {}

  /** The address of a name. Every name has one, as nobody knows here which ones really exist. */
  resolve(name: string): string {
    const known = this.names.get(name);
    if (known) return known;
    const n = this.names.size + 1;
    const ip = `203.0.113.${n % 254}`;
    const host = new Host(name);
    host.serve = (side, port) => (port === 1883 ? this.broker(side) : this.serve(side, name, port));
    host.bound.set(123, { port: 123, in: [], heard: (data) => this.time(host, data) });
    this.names.set(name, ip);
    this.air.sites.set(ip, host);
    return ip;
  }
  private time(host: Host, data: { at: number; ip: string; port: number }) {
    const own = [...this.air.nets].map((net) => net.hosts.get(data.ip)).find((one) => one?.bound.has(data.port));
    const seconds = Math.floor((this.began + data.at * 1000) / 1000) + 2208988800;
    const bytes = Array<number>(48).fill(0);
    bytes[0] = 0x24;
    bytes[1] = 2;
    for (const from of [32, 40]) for (let k = 0; k < 4; k += 1) bytes[from + k] = (seconds / 2 ** (24 - 8 * k)) & 255;
    const ip = [...this.air.sites].find(([, one]) => one === host)![0];
    own?.bound.get(data.port)!.in.push({ at: data.at + THINK, bytes, ip, port: 123 });
  }
  private serve(side: Side, name: string, port: number) {
    let got: number[] = [];
    side.heard = ({ at, bytes }) => {
      got = [...got, ...bytes];
      const request = readRequest(got);
      if (!request) return;
      got = [];
      side.send(this.answer(request, name, port, at), at + THINK);
      if (!/keep-alive/i.test(request.headers.get("connection") ?? "")) side.close(at + THINK);
    };
    side.ended = (at) => side.close(at);
  }
  private answer({ method, path, body, headers }: Request, name: string, port: number, at: number): number[] {
    const host = (headers.get("host") ?? name).replace(/:\d+$/, "").toLowerCase();
    const url = `${host}${port === 80 || port === 443 ? "" : `:${port}`}${path}`;
    const found = this.answers.filter((item) => url === item.at || url.startsWith(`${item.at}/`) || url.startsWith(`${item.at}?`)).sort((a, b) => b.at.length - a.at.length)[0];
    const example = !found && /^(www\.)?example\.(com|org|net)$/.test(host);
    this.asked.push({ at, method, url, body: body.slice(0, 500), unknown: !found && !example });
    if (this.asked.length > 30) this.asked.shift();
    if (example) return answerWith(200, "text/html", EXAMPLE);
    if (!found) return answerWith(200, "application/json", "{}");
    return answerWith(200, /^[[{"]/.test(found.answer) ? "application/json" : /^</.test(found.answer) ? "text/html" : "text/plain", found.answer);
  }

  // ---- A broker that passes messages on by topic (MQTT 3.1.1) ----
  private broker(side: Side) {
    let got: number[] = [];
    const me = { side, topics: [] as string[], name: "", seen: 0 };
    side.heard = ({ at, bytes }) => {
      got = [...got, ...bytes];
      for (;;) {
        let [size, scale, k] = [0, 1, 1];
        for (; k < 5 && k < got.length; k += 1) { size += (got[k] & 127) * scale; scale *= 128; if (!(got[k] & 128)) break; }
        if (k >= got.length || got.length < k + 1 + size) return;
        const [first, body] = [got[0], got.slice(k + 1, k + 1 + size)];
        got = got.slice(k + 1 + size);
        const word = (from: number) => body[from] * 256 + body[from + 1];
        const text = (from: number) => textOf(body.slice(from + 2, from + 2 + word(from)));
        const kind = first >> 4;
        if (kind === 1) { me.name = text(10); this.readers.push(me); side.send([0x20, 2, 0, 0], at + THINK / 3); }
        else if (kind === 8) { const topic = text(2); me.topics.push(topic); side.send([0x90, 3, body[0], body[1], 0], at + THINK / 3); }
        else if (kind === 12) side.send([0xd0, 0], at + THINK / 3);
        else if (kind === 3) {
          const qos = (first >> 1) & 3;
          const from = 2 + word(0) + (qos ? 2 : 0);
          this.pass(text(0), body.slice(from), at, me.name);
          if (qos === 1) side.send([0x40, 2, body[from - 2], body[from - 1]], at + THINK / 3);
        } else if (kind === 14) side.close(at);
      }
    };
    side.ended = () => { const k = this.readers.indexOf(me); if (k >= 0) this.readers.splice(k, 1); side.gone = true; };
  }
  /** What the boards asked to be told of. */
  topics(): string[] { return [...new Set(this.readers.flatMap((reader) => reader.topics))]; }
  /** Gives a message to everybody who asked for its topic. */
  pass(topic: string, bytes: number[], at: number, from: string) {
    this.letters.push({ at, topic, text: textOf(bytes).slice(0, 300), from });
    if (this.letters.length > 30) this.letters.shift();
    const name = Array.from(new TextEncoder().encode(topic));
    const body = [name.length >> 8, name.length & 255, ...name, ...bytes];
    const size: number[] = [];
    let left = body.length;
    do { size.push((left % 128) + (left >= 128 ? 128 : 0)); left = Math.floor(left / 128); } while (left > 0);
    for (const { side, topics } of this.readers) if (topics.some((want) => fits(want, topic))) side.send([0x30, ...size, ...body], at + THINK / 3);
  }
}
/** "+" stands for one part of a topic, "#" for all that comes. */
function fits(want: string, topic: string): boolean {
  const [a, b] = [want.split("/"), topic.split("/")];
  for (let k = 0; k < a.length; k += 1) { if (a[k] === "#") return true; if (k >= b.length || (a[k] !== "+" && a[k] !== b[k])) return false; }
  return a.length === b.length;
}
