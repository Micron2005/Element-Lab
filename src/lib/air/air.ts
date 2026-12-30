/**
 * The air between the boards, the router and the phone. Everything in it carries the moment at which it arrives, so nobody has to
 * wait for anybody: a board that looks earlier just does not see it yet. Speeds and ranges are typical ones for a home, not measured.
 */

export interface Spot { /** How far from the middle of the desk, in metres. */ metres: number; walls: number }
export interface Radio { id: string; kind: "board" | "router" | "phone"; spot: Spot; /** How loud it is, in dBm. */ power: number }
/** What arrives of the signal, in dBm: free air for the first metre, then as rooms are measured to let it through, and what a wall takes. */
export function strength(a: Radio, b: Radio): number {
  const metres = Math.max(0.3, a.spot.metres + b.spot.metres);
  return Math.round(a.power - 46 - 30 * Math.log10(metres) - 6 * (a.spot.walls + b.spot.walls));
}
/** Below this a network is not even seen, and below the other it is seen but does not hold. */
export const [HEARD, HOLDS] = [-94, -86];

export interface Net {
  ssid: string;
  key: string;
  /** 0 open, 3 WPA2, 4 both WPA and WPA2, as MicroPython counts them. */
  security: number;
  channel: number;
  hidden: boolean;
  radio: Radio;
  /** The first three numbers of its addresses. */
  prefix: string;
  /** What its owner is reached by. */
  gateway: Host;
  internet: boolean;
  /** Only the old, slower band reaches these boards. */
  only5: boolean;
  most: number;
  hosts: Map<string, Host>;
  on: boolean;
}
export type Fail = "none" | "noNet" | "far" | "key" | "band" | "full";
/** One that is joined to a network, or tries to be. */
export interface Joined { net: Net | null; ssid: string; key: string; ip: string; from: number; /** When it is through, or has failed. */ at: number; fail: Fail }

export interface Packet { at: number; bytes: number[] }
export interface Datagram extends Packet { ip: string; port: number }
const [HOP, RATE] = [0.004, 1.2e-6];
/** One end of a connection. */
export class Side {
  readonly in: Packet[] = [];
  /** When the other end says that nothing more will come. */
  fin = Infinity;
  /** This end is closed. */
  gone = false;
  peer!: Side;
  /** Called with what was sent, for those that are not a program: the phone and the sites. */
  heard?: (packet: Packet) => void;
  ended?: (at: number) => void;
  private last = 0;
  constructor(readonly ip: string, readonly port: number) {}
  send(bytes: number[], now: number): boolean {
    if (this.gone || this.peer.gone) return false;
    const at = Math.max(this.last, now + HOP) + bytes.length * RATE;
    this.last = at;
    const packet = { at, bytes };
    this.peer.in.push(packet);
    this.peer.heard?.(packet);
    return true;
  }
  close(now: number) {
    if (this.gone) return;
    this.gone = true;
    this.peer.fin = Math.min(this.peer.fin, Math.max(this.last, now + HOP));
    this.peer.ended?.(this.peer.fin);
  }
  ready(now: number) { return (this.in.length > 0 && this.in[0].at <= now) || this.fin <= now; }
  /** The next moment at which there is something to read. */
  next() { return Math.min(this.in[0]?.at ?? Infinity, this.fin); }
  take(most: number, now: number): number[] {
    const out: number[] = [];
    while (this.in.length && this.in[0].at <= now && out.length < most) {
      const [first] = this.in;
      const part = first.bytes.slice(0, most - out.length);
      out.push(...part);
      if (part.length === first.bytes.length) this.in.shift(); else first.bytes = first.bytes.slice(part.length);
    }
    return out;
  }
}
export interface Listener { port: number; backlog: number; queue: { at: number; side: Side }[] }
export interface Bound { port: number; in: Datagram[]; heard?: (data: Datagram) => void }
/** Whatever has an address. */
export class Host {
  readonly listeners = new Map<number, Listener>();
  readonly bound = new Map<number, Bound>();
  /** A site of the virtual internet: what it does with someone who connects. */
  serve?: (side: Side, port: number) => void;
  private free = 49152;
  constructor(readonly id: string) {}
  port() { this.free = this.free >= 65535 ? 49153 : this.free + 1; return this.free; }
  reset() { this.listeners.clear(); this.bound.clear(); }
}

/** A board that can be spoken to without any network. */
export interface Talker { radio: Radio; owns: (mac: number[]) => boolean; channel: () => number; /** False when it is not listening. */ hear: (from: number[], bytes: number[], rssi: number, at: number) => boolean }
export type Trouble = { board: string; what: "key" | "noNet" | "far" | "band" | "noInternet" | "noSite" | "full" | "nobody" | "noAnswer" | "refused" | "channel" | "deaf" | "adc2" | "light25"; name: string; line: number };

export class Air {
  readonly nets: Net[] = [];
  readonly radios = new Map<string, Radio>();
  readonly hosts = new Map<string, Host>();
  readonly sites = new Map<string, Host>();
  /** Boards that listen for ESP-NOW. */
  readonly talkers = new Set<Talker>();
  /** What went wrong for the boards, once each. */
  readonly trouble: Trouble[] = [];
  /** What the boards managed, for the report. */
  readonly did = new Set<string>();

  blame(board: string, what: Trouble["what"], name: string, line: number) {
    if (this.trouble.length < 20 && !this.trouble.some((item) => item.board === board && item.what === what && item.name === name)) this.trouble.push({ board, what, name, line });
  }
  radio(radio: Radio): Host {
    this.radios.set(radio.id, radio);
    const host = new Host(radio.id);
    this.hosts.set(radio.id, host);
    return host;
  }
  open(net: Net) { this.nets.push(net); net.hosts.set(`${net.prefix}.1`, net.gateway); }
  shut(net: Net) { net.on = false; net.hosts.clear(); const k = this.nets.indexOf(net); if (k >= 0) this.nets.splice(k, 1); }
  /** The networks that this one sees, loudest first. */
  scan(who: Radio) {
    return this.nets.filter((net) => net.on && net.radio !== who && (!net.only5 || who.kind === "phone")).map((net) => ({ net, rssi: strength(net.radio, who) })).filter((item) => item.rssi >= HEARD).sort((a, b) => b.rssi - a.rssi);
  }
  /** `slow` is how long it takes when all is well. */
  join(who: Radio, host: Host, ssid: string, key: string, now: number, slow: number): Joined {
    const base = { ssid, key, ip: "", from: now };
    const named = this.nets.filter((net) => net.on && net.ssid === ssid && net.radio !== who);
    const found = named.filter((net) => !net.only5 || who.kind === "phone").map((net) => ({ net, rssi: strength(net.radio, who) })).sort((a, b) => b.rssi - a.rssi)[0];
    const failed = (fail: Fail, after: number): Joined => ({ ...base, net: null, at: now + after, fail });
    if (!found) return failed(named.length ? "band" : "noNet", slow * 0.8);
    if (found.rssi < HOLDS) return failed("far", slow * 1.5);
    const { net } = found;
    if (net.security && key !== net.key) return failed("key", slow * 1.5);
    if (net.hosts.size - 1 >= net.most) return failed("full", slow);
    let n = net.radio.kind === "router" ? 20 : 2;
    while (net.hosts.has(`${net.prefix}.${n}`)) n += 1;
    const ip = `${net.prefix}.${n}`;
    net.hosts.set(ip, host);
    return { ...base, net, ip, at: now + slow, fail: "none" };
  }
  leave(joined: Joined) { if (joined.net && joined.net.hosts.get(joined.ip)) joined.net.hosts.delete(joined.ip); }

  /** Who has this address, seen from someone in these networks. */
  find(nets: { net: Net; ip: string }[], ip: string): { host: Host; from: string } | null {
    for (const { net, ip: from } of nets) {
      if (net.on && net.hosts.has(ip)) return { host: net.hosts.get(ip)!, from };
    }
    for (const { net, ip: from } of nets) if (net.on && net.internet && this.sites.has(ip)) return { host: this.sites.get(ip)!, from };
    return null;
  }
  /** Connects two ends. Null when nobody listens there. */
  connect(from: Host, fromIp: string, to: Host, ip: string, port: number, now: number): Side | null {
    const listener = to.listeners.get(port);
    if (!to.serve && (!listener || listener.queue.filter((item) => !item.side.gone).length > Math.max(1, listener.backlog))) return null;
    const own = from.port();
    const [a, b] = [new Side(ip, port), new Side(fromIp, own)];
    a.peer = b;
    b.peer = a;
    if (to.serve) to.serve(b, port); else listener!.queue.push({ at: now + HOP, side: b });
    return a;
  }
  send(nets: { net: Net; ip: string }[], ip: string, port: number, own: number, bytes: number[], now: number) {
    const all = ip === "255.255.255.255" || nets.some(({ net }) => ip === `${net.prefix}.255`);
    const packet = (from: string) => ({ at: now + HOP + bytes.length * RATE, bytes, ip: from, port: own });
    const give = (host: Host, from: string) => { const bound = host.bound.get(port); if (!bound) return false; const data = packet(from); bound.in.push(data); bound.heard?.(data); return true; };
    if (!all) { const found = this.find(nets, ip); return found ? give(found.host, found.from) : false; }
    let any = false;
    for (const { net, ip: from } of nets) for (const [at, host] of net.hosts) if (at !== from) any = give(host, from) || any;
    return any;
  }
}
export const HOP_SECONDS = HOP;
export const textOf = (bytes: number[]) => new TextDecoder().decode(new Uint8Array(bytes));
export const bytesOf = (text: string) => Array.from(new TextEncoder().encode(text));
