import { bytesOf, strength, type Air, type Bound as Port, type Host, type Joined, type Listener, type Net, type Radio, type Side } from "../air/air";
import type { Bluetooth } from "../air/ble";
import type { Internet } from "../air/sites";
import type { Ble } from "./ble";
import { fn, read } from "./builtins";
import { compile, type Made } from "./compile";
import type { EspNow } from "./espnow";
import { AIOBLE, AIOESPNOW, MQTT, NTPTIME, REQUESTS, ROBUST } from "./netSources";
import { parse } from "./parse";
import { Bytes, Cls, List, Mod, Thing, Tuple, type Value } from "./values";
import type { Vm } from "./vm";

/** What a board with a radio is joined to. */
export interface Wireless { air: Air; ble: Bluetooth; radio: Radio; host: Host; internet: Internet; /** Its number in every address it has, six bytes. */ mac: number[] }
/** What a module of the program needs from the board it runs on. */
export interface OnAir extends Wireless {
  vm: Vm;
  esp: boolean;
  line: () => number;
  /** Amps the radio takes on top of the rest, and for how long. */
  draw: (amps: number, seconds?: number) => void;
  /** Calls a function at a moment, whatever the program does then. */
  at: (key: unknown, when: number, go: (at: number) => void) => void;
  /** Lets a function of the program run as soon as it can. */
  soon: (f: Value, v: Value, ...more: Value[]) => void;
}
export interface Sock { udp: boolean; side: Side | null; listener: Listener | null; port: Port | null; local: number; timeout: number; closed: boolean; hostUsed: Host; name: string }

/** Newlib on the ESP32 and the Pico number their mistakes differently. */
const NUMBERS = { etimedout: [116, 110], einprogress: [119, 115], eaddrinuse: [112, 98], enotconn: [128, 107], ehostunreach: [118, 113], econnreset: [104, 104], eagain: [11, 11], ebadf: [9, 9], einval: [22, 22] } as const;
const STATUS = { esp: { idle: 1000, busy: 1001, got: 1010, none: 201, key: 202, fail: 203 }, pico: { idle: 0, busy: 1, got: 3, none: -2, key: -3, fail: -1 } };
/** From the call until it has an address, when all is well. Typical, and longer in a busy place. */
const JOINS = { esp: 2.4, pico: 4 };
/** Amps on top of what the board takes anyway: listening for a network it is joined to, looking or being one itself, and sending. */
export const RADIO = { esp: { idle: 0.03, busy: 0.07, sends: 0.24 }, pico: { idle: 0.02, busy: 0.045, sends: 0.25 } };

export class Wifi {
  sta: Joined | null = null;
  private staOn = false;
  private ap: Net | null = null;
  private wanted: { ssid: string; key: string } | null = null;
  private tries = -1;
  private readonly settings: { ssid: string; key: string; security: number | null; channel: number; hidden: boolean; most: number };
  private hostname: string;
  private fixed: string | null = null;
  constructor(private readonly on: OnAir) {
    const tail = on.mac.slice(3).map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase();
    this.settings = on.esp ? { ssid: `ESP_${tail}`, key: "", security: 0, channel: 1, hidden: false, most: 4 } : { ssid: `PICO${tail.slice(2)}`, key: "picoW123", security: 3, channel: 3, hidden: false, most: 4 };
    this.hostname = on.esp ? "mpy-esp32" : "PicoW";
  }
  /** The board starts over, and all of this is gone. */
  end() { if (this.sta) this.on.air.leave(this.sta); if (this.ap) this.on.air.shut(this.ap); this.on.host.reset(); }
  get active() { return this.staOn || this.ap !== null; }
  /** With Wi-Fi on, half of the ESP32's analog pins cannot be read. */
  nets(): { net: Net; ip: string }[] {
    this.look();
    const list = this.sta?.net && this.on.vm.time >= this.sta.at ? [{ net: this.sta.net, ip: this.sta.ip }] : [];
    return this.ap ? [...list, { net: this.ap, ip: `${this.ap.prefix}.1` }] : list;
  }
  /** Where its radio listens. Whoever joins a network has to go along with that one. */
  get channel(): number { return this.nets()[0]?.net.channel ?? this.own; }
  private own = 1;
  private get codes() { return this.on.esp ? STATUS.esp : STATUS.pico; }
  private power() { const level = RADIO[this.on.esp ? "esp" : "pico"]; this.on.draw(this.ap || (this.wanted && !this.nets().length) ? level.busy : this.staOn ? level.idle : 0); }
  sends(bytes: number) { this.on.draw(RADIO[this.on.esp ? "esp" : "pico"].sends, 0.0004 + bytes * 1e-6); }
  /** An ESP32 goes on trying by itself. A Pico W gives up after the first time. */
  private look() {
    const { air, radio, host, vm, esp } = this.on;
    if (this.sta?.net && !this.sta.net.on) { this.sta = null; if (!esp) this.wanted = null; }
    if (!this.wanted || !this.staOn) return;
    if (this.sta && !this.sta.net && vm.time >= this.sta.at) {
      const { fail, ssid } = this.sta;
      if (fail !== "none") air.blame(radio.id, fail, ssid, this.asked);
      if (!esp || this.tries === 0) return;
      if (this.tries > 0) this.tries -= 1;
      this.sta = null;
    }
    this.sta ??= air.join(radio, host, this.wanted.ssid, this.wanted.key, vm.time, esp ? JOINS.esp : JOINS.pico);
  }
  private asked = 0;
  private error(words: string, code: number) { return this.on.esp ? this.on.vm.error("OSError", words) : this.on.vm.error("OSError", code); }

  module(): Mod {
    const { vm, esp, air, radio, mac } = this.on;
    const mod = new Mod("network");
    const text = (v: Value) => { v = vm.raw(v); if (v instanceof Bytes) return String.fromCharCode(...v.d); if (typeof v !== "string") throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`); return v; };
    const WLAN = new Cls("WLAN", [vm.kinds.object]);
    const two = [0, 1].map((n) => new Thing(WLAN, n));
    const which = (v: Value) => (vm.raw(v) as Thing<number>).data;
    WLAN.make = (_, args) => { const n = args.length ? vm.int(args[0]) : 0; if (n !== 0 && n !== 1) throw vm.error("ValueError", "invalid WLAN interface identifier"); return two[n]; };
    const def = (name: string, least: number, most: number, f: (n: number, args: Value[], kw: Map<string, Value>) => Value, cost = 30) => WLAN.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args], kw) => f(which(self), args, kw), cost));
    const linked = () => { this.look(); return Boolean(this.sta?.net && vm.time >= this.sta.at); };
    const wait = (seconds: number, result: () => Value) => { vm.wait = { until: vm.time + seconds, result }; return null; };

    def("active", 0, 1, (n, [on]) => {
      if (on === undefined) return n ? this.ap !== null : this.staOn;
      const now = vm.truth(on);
      if (n === 0) {
        this.staOn = now;
        if (!now) { if (this.sta) air.leave(this.sta); this.sta = null; this.wanted = null; }
      } else if (now !== (this.ap !== null)) { if (now) this.raise(); else { air.shut(this.ap!); this.ap = null; } }
      this.power();
      vm.time += now ? 0.12 : 0.01;
      return esp ? now : null;
    });
    def("connect", 0, 2, (n, args, kw) => {
      const given = read(vm, args, kw, ["ssid", "key"], ["bssid", "password", "security", "channel"]);
      if (n) throw esp ? vm.error("OSError", "STA required") : vm.error("OSError", 1);
      if (!this.staOn) throw this.error("Wifi Not Started", 1);
      this.look();
      const busy = this.sta && vm.time < this.sta.at;
      if (esp && busy) throw vm.error("OSError", "Wifi Internal State Error");
      this.asked = this.on.line();
      const key = given.key ?? given.password;
      if (given.ssid !== undefined && given.ssid !== null) this.wanted = { ssid: text(given.ssid), key: key === undefined || key === null ? "" : text(key) };
      if (this.sta) { if (this.sta.net && this.wanted && this.sta.ssid === this.wanted.ssid && this.sta.key === this.wanted.key) return null; air.leave(this.sta); this.sta = null; }
      this.look();
      this.power();
      return null;
    }, 400);
    def("disconnect", 0, 0, () => { if (this.sta) air.leave(this.sta); this.sta = null; this.wanted = null; this.power(); return null; });
    def("isconnected", 0, 0, (n) => { const yes = n ? Boolean(this.ap && this.ap.hosts.size > 1) : linked(); if (yes) air.did.add(`net:${radio.id}`); this.power(); return yes; });
    def("status", 0, 1, (n, [what]) => {
      const codes = this.codes;
      if (what !== undefined) {
        const name = text(what);
        if (name === "rssi" && !n) { if (!linked()) { if (esp) throw vm.error("OSError", "Wifi Not Connected"); return 0; } return strength(this.sta!.net!.radio, radio); }
        if (name === "stations" && n) return new List(this.ap ? [...this.ap.hosts].slice(1).map(([ip]) => new Tuple([new Bytes([2, 0, 0, 0, 0, Number(ip.split(".")[3])])])) : []);
        throw vm.error("ValueError", "unknown status param");
      }
      if (n) return esp ? null : this.ap ? 3 : 0;
      this.look();
      if (!this.sta) return codes.idle;
      if (linked()) return codes.got;
      if (vm.time < this.sta.at || (esp && this.tries !== 0)) return codes.busy;
      return this.sta.fail === "key" ? codes.key : this.sta.fail === "noNet" || this.sta.fail === "band" ? codes.none : codes.fail;
    });
    def("scan", 0, 0, (n) => {
      if (n) throw esp ? vm.error("OSError", "STA required") : vm.error("OSError", 1);
      if (!this.staOn) throw this.error("Wifi Not Started", 5);
      return wait(esp ? 2.2 : 2.6, () => new List(air.scan(radio).map(({ net, rssi }) => new Tuple([new Bytes(bytesOf(net.hidden ? "" : net.ssid)), new Bytes(macOf(net.radio.id)), net.channel, rssi, net.security && !esp ? 5 : net.security, esp ? net.hidden : net.hidden ? 1 : 0]))));
    });
    const four = (n: number): string[] => {
      const { ap } = this;
      if (n) return ap ? [`${ap.prefix}.1`, "255.255.255.0", `${ap.prefix}.1`, esp ? "0.0.0.0" : "8.8.8.8"] : ["0.0.0.0", "0.0.0.0", "0.0.0.0", "0.0.0.0"];
      return linked() ? [this.sta!.ip, "255.255.255.0", `${this.sta!.net!.prefix}.1`, `${this.sta!.net!.prefix}.1`] : ["0.0.0.0", "0.0.0.0", "0.0.0.0", "0.0.0.0"];
    };
    const settle = (ip: string) => { this.fixed = ip; const { sta } = this; if (sta?.net && sta.ip !== ip && ip.startsWith(`${sta.net.prefix}.`) && !sta.net.hosts.has(ip)) { sta.net.hosts.delete(sta.ip); sta.ip = ip; sta.net.hosts.set(ip, this.on.host); } };
    def("ifconfig", 0, 1, (n, [set]) => { if (set === undefined) return new Tuple(four(n)); if (typeof set === "string") return null; const list = vm.list(set); if (list.length !== 4) throw vm.error("ValueError", "requested length 4 but object has length " + list.length); if (!n) settle(text(list[0])); return null; });
    def("ipconfig", 0, 1, (n, [what], kw) => {
      if (what === undefined) { const addr = kw.get("addr4"); if (addr !== undefined && !n) settle(typeof addr === "string" ? addr.split("/")[0] : text(vm.list(addr)[0])); return null; }
      const name = text(what);
      if (name === "addr4") return new Tuple(four(n).slice(0, 2));
      if (name === "gw4") return four(n)[2];
      if (name === "dhcp4" || name === "has_dhcp4") return !n && (name === "dhcp4" ? this.fixed === null : linked());
      throw vm.error("ValueError", "unexpected key");
    });
    def("config", 0, 1, (n, [what], kw) => {
      const { settings } = this;
      if (what !== undefined) {
        const name = text(what);
        if (name === "mac") return new Bytes([...mac.slice(0, 5), (mac[5] + n) & 255]);
        if (name === "ssid" || name === "essid") return n ? settings.ssid : this.wanted?.ssid ?? "";
        if (name === "channel") return n ? settings.channel : this.sta?.net?.channel ?? (esp ? this.own : 0);
        if (name === "hostname" || name === "dhcp_hostname") return this.hostname;
        if (name === "txpower") return esp ? vm.f(20) : 31;
        if (name === "reconnects" && esp) return this.tries;
        if (name === "hidden") return settings.hidden;
        if (name === "security" || name === "authmode") return n ? settings.security : 0;
        if (name === "pm") return esp ? 1 : 0xa11142;
        throw vm.error("ValueError", "unknown config param");
      }
      for (const [name, v] of kw) {
        if (name === "ssid" || name === "essid") settings.ssid = text(v);
        else if (name === "key" || name === "password") settings.key = text(v);
        else if (name === "security" || name === "authmode") settings.security = vm.int(v);
        else if (name === "channel") { if (n) settings.channel = vm.int(v); else this.own = vm.int(v); }
        else if (name === "hidden") settings.hidden = vm.truth(v);
        else if (name === "max_clients") settings.most = vm.int(v);
        else if (name === "hostname" || name === "dhcp_hostname") this.hostname = text(v);
        else if (name === "reconnects" && esp) this.tries = vm.int(v);
        else if (!["pm", "txpower", "protocol", "mac", "bandwidth", "country"].includes(name)) throw vm.error("ValueError", "unknown config param");
      }
      if (n && settings.security && settings.key.length < 8) { settings.key = ""; if (esp) throw vm.error("OSError", "Wifi Invalid Password"); throw vm.error("ValueError", "AP security requires a password of 8 or more"); }
      if (n && this.ap) { this.ap.ssid = settings.ssid; this.ap.key = settings.key; this.ap.security = settings.security ? 3 : 0; this.ap.hidden = settings.hidden; this.ap.channel = settings.channel; this.ap.most = settings.most; }
      return null;
    });
    const consts: [string, Value][] = [["IF_STA", 0], ["IF_AP", 1], ["SEC_OPEN", 0], ["SEC_WPA_WPA2", esp ? 4 : 0x400006], ["SEC_WPA2", 3], ["PM_NONE", esp ? 0 : 16], ["PM_PERFORMANCE", esp ? 1 : 0xa11142], ["PM_POWERSAVE", esp ? 2 : 17]];
    for (const [name, v] of consts) WLAN.d.set(name, v);
    mod.d.set("WLAN", WLAN);
    const { codes } = this;
    const all: [string, Value][] = [["STA_IF", 0], ["AP_IF", 1], ["STAT_IDLE", codes.idle], ["STAT_CONNECTING", codes.busy], ["STAT_GOT_IP", codes.got], ["STAT_WRONG_PASSWORD", codes.key], ["STAT_NO_AP_FOUND", codes.none], [esp ? "STAT_ASSOC_FAIL" : "STAT_CONNECT_FAIL", codes.fail]];
    if (esp) all.push(["STAT_BEACON_TIMEOUT", 200], ["STAT_HANDSHAKE_TIMEOUT", 204], ["AUTH_OPEN", 0], ["AUTH_WEP", 1], ["AUTH_WPA_PSK", 2], ["AUTH_WPA2_PSK", 3], ["AUTH_WPA_WPA2_PSK", 4], ["AUTH_WPA3_PSK", 6], ["AUTH_WPA2_WPA3_PSK", 7]);
    for (const [name, v] of all) mod.d.set(name, v);
    let country = "XX";
    mod.d.set("country", fn("country", 0, 1, (_, [v]) => { if (v === undefined) return country; country = text(v); return null; }));
    mod.d.set("hostname", fn("hostname", 0, 1, (_, [v]) => { if (v === undefined) return this.hostname; if (text(v).length > 32) throw vm.error("ValueError"); this.hostname = text(v); return null; }));
    mod.lacks = new Set(["LAN", "PPP", "ipconfig"]);
    return mod;
  }
  private raise() {
    const { air, radio, host } = this.on;
    const { ssid, key, security, channel, hidden, most } = this.settings;
    // Every board that is a network uses this one. Two of them do not get in each other's way, as nobody is in both.
    this.ap = { ssid, key, security: security ? 3 : 0, channel, hidden, radio, prefix: "192.168.4", gateway: host, internet: false, only5: false, most: Math.min(most, 10), hosts: new Map(), on: true };
    air.open(this.ap);
    air.did.add(`ap:${radio.id}`);
  }
}
/** A made-up number for a radio, always the same for the same one. */
export function macOf(id: string): number[] {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return [0x24, 0x6f, 0x28, (h >>> 16) & 255, (h >>> 8) & 255, h & 254];
}

export function sockets(on: OnAir, wifi: Wifi): Mod {
  const { vm, esp, air, radio, host, internet } = on;
  const mod = new Mod("socket");
  const oserror = (name: keyof typeof NUMBERS) => vm.error("OSError", NUMBERS[name][esp ? 0 : 1]);
  const text = (v: Value) => { v = vm.raw(v); if (v instanceof Bytes) return String.fromCharCode(...v.d); if (typeof v !== "string") throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to str implicitly`); return v; };
  const raw = (v: Value): number[] => { v = vm.raw(v); if (v instanceof Bytes) return [...v.d]; if (typeof v === "string") return bytesOf(v); throw vm.error("TypeError", "object with buffer protocol required"); };
  const Socket = new Cls("socket", [vm.kinds.object]);
  const data = (v: Value) => { const thing = vm.raw(v) as Thing<Sock>; if (thing.data.closed) throw oserror("ebadf"); return thing.data; };
  const make = (udp: boolean): Sock => ({ udp, side: null, listener: null, port: null, local: 0, timeout: Infinity, closed: false, hostUsed: host, name: "" });
  Socket.make = (_, args) => new Thing(Socket, make(args.length > 1 && vm.int(args[1]) === 2));
  const def = (name: string, least: number, most: number, f: (s: Sock, args: Value[], self: Value) => Value, cost = 25) => Socket.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args]) => f(data(self), args, self), cost));
  /** Waits until something is there, for as long as this socket is told to. */
  const patient = (s: Sock, ready: () => boolean, next: () => number, result: () => Value): Value => {
    if (ready()) return result();
    if (s.timeout === 0) throw oserror("eagain");
    vm.wait = { until: vm.time + s.timeout, ready, step: () => Math.max(1e-5, Math.min(0.01, next() - vm.time)), result: () => { if (!ready()) { if (s.side) air.blame(radio.id, "noAnswer", s.name, on.line()); throw oserror("etimedout"); } return result(); } };
    return null;
  };
  const place = (v: Value): [string, number] => { const list = vm.raw(v) instanceof Bytes ? [] : vm.list(v); if (list.length < 2) throw vm.error("OSError", 22); return [text(list[0]), vm.int(list[1])]; };
  const numeric = (name: string) => /^\d+\.\d+\.\d+\.\d+$/.test(name);
  const own = (port: number) => { if (host.listeners.has(port) || host.bound.has(port)) throw oserror("eaddrinuse"); };
  const open = (s: Sock) => { if (!s.port) { s.local ||= host.port(); s.port = { port: s.local, in: [] }; host.bound.set(s.local, s.port); } return s.port; };

  def("close", 0, 0, (s, _, self) => { if (s.listener) { s.listener.queue.forEach(({ side }) => side.close(vm.time)); host.listeners.delete(s.listener.port); } if (s.port) host.bound.delete(s.port.port); s.side?.close(vm.time); (vm.raw(self) as Thing<Sock>).data.closed = true; return null; }, 60);
  // Closing twice is fine.
  { const once = Socket.d.get("close") as { fn: (vm: Vm, args: Value[], kw: Map<string, Value>) => Value }; Socket.d.set("close", fn("close", 1, 1, (_, [self], kw) => ((vm.raw(self) as Thing<Sock>).data.closed ? null : once.fn(vm, [self], kw)), 60)); }
  def("bind", 1, 1, (s, [at]) => { const [, port] = place(at); own(port); s.local = port; if (s.udp) open(s); return null; });
  def("listen", 0, 1, (s, [backlog]) => { s.listener = { port: s.local, backlog: backlog === undefined ? 2 : Math.max(0, vm.int(backlog)), queue: [] }; host.listeners.set(s.local, s.listener); air.did.add(`listens:${radio.id}`); return null; });
  def("accept", 0, 0, (s) => {
    const { listener } = s;
    if (!listener) throw oserror("einval");
    return patient(s, () => (listener.queue[0]?.at ?? Infinity) <= vm.time, () => listener.queue[0]?.at ?? Infinity, () => {
      const { side } = listener.queue.shift()!;
      const child = make(false);
      child.side = side;
      return new Tuple([new Thing(Socket, child), new Tuple([side.ip, side.port])]);
    });
  });
  def("connect", 1, 1, (s, [to]) => {
    const [name, port] = place(to);
    const ip = numeric(name) ? name : internet.resolve(name);
    s.name = `${name}:${port}`;
    if (s.udp) { s.hostUsed = host; open(s); (s as Sock & { to?: [string, number] }).to = [ip, port]; return null; }
    const nets = wifi.nets();
    if (!nets.length) throw oserror("ehostunreach");
    const found = air.find(nets, ip);
    const line = on.line();
    // Nobody answers there: it asks a few times before it gives up.
    if (!found) { air.blame(radio.id, numeric(name) && nets.some(({ net }) => ip.startsWith(`${net.prefix}.`)) ? "nobody" : "noInternet", name, line); if (s.timeout === 0) throw oserror("einprogress"); vm.wait = { until: vm.time + Math.min(s.timeout, nets.some(({ net }) => ip.startsWith(`${net.prefix}.`)) ? 4 : 18), result: () => { throw s.timeout < 4 ? oserror("etimedout") : oserror("ehostunreach"); } }; return null; }
    wifi.sends(60);
    const side = air.connect(host, found.from, found.host, ip, port, vm.time);
    if (!side) { air.blame(radio.id, "refused", s.name, line); vm.time += 0.01; throw oserror("econnreset"); }
    s.side = side;
    vm.time += 0.01;
    if (s.timeout === 0) throw oserror("einprogress");
    return null;
  });
  const send = (s: Sock, bytes: number[]) => {
    if (s.udp) { const { to } = s as Sock & { to?: [string, number] }; if (!to) throw oserror("enotconn"); air.send(wifi.nets(), to[0], to[1], open(s).port, bytes, vm.time); wifi.sends(bytes.length); return bytes.length; }
    if (!s.side) throw oserror("enotconn");
    vm.time += bytes.length * 1.2e-6;
    wifi.sends(bytes.length);
    if (!s.side.send(bytes, vm.time)) { if (bytes.length) throw oserror("econnreset"); }
    else air.did.add(`sent:${radio.id}`);
    return bytes.length;
  };
  for (const name of ["send", "write"]) def(name, 1, 2, (s, [v]) => send(s, raw(v)), 90);
  def("sendall", 1, 2, (s, [v]) => { send(s, raw(v)); return null; }, 90);
  const packet = (s: Sock) => open(s).in;
  const take = (s: Sock, most: number): number[] => { if (s.udp) return (packet(s).shift()?.bytes ?? []).slice(0, most); const got = s.side!.take(most, vm.time); if (got.length) air.did.add(`got:${radio.id}`); return got; };
  const arrived = (s: Sock) => (s.udp ? (packet(s)[0]?.at ?? Infinity) <= vm.time : s.side!.ready(vm.time));
  const due = (s: Sock) => (s.udp ? packet(s)[0]?.at ?? Infinity : s.side!.next());
  const need = (s: Sock) => { if (!s.udp && !s.side) throw oserror("enotconn"); };
  def("recv", 1, 2, (s, [n]) => { need(s); const most = vm.int(n); return patient(s, () => arrived(s), () => due(s), () => new Bytes(take(s, most))); });
  def("recvfrom", 1, 2, (s, [n]) => {
    need(s);
    const most = vm.int(n);
    return patient(s, () => arrived(s), () => due(s), () => { if (!s.udp) return new Tuple([new Bytes(take(s, most)), new Tuple([s.side!.ip, s.side!.port])]); const first = packet(s).shift()!; return new Tuple([new Bytes(first.bytes.slice(0, most)), new Tuple([first.ip, first.port])]); });
  });
  def("sendto", 2, 3, (s, args) => {
    const bytes = raw(args[0]);
    const [name, port] = place(args[args.length - 1]);
    const nets = wifi.nets();
    if (!nets.length) throw oserror("ehostunreach");
    wifi.sends(bytes.length);
    air.send(nets, numeric(name) ? name : internet.resolve(name), port, open(s).port, bytes, vm.time);
    air.did.add(`sent:${radio.id}`);
    return bytes.length;
  }, 90);
  /** Reads on until there is enough, a line, or the end. `kept` holds what has come so far. */
  const gather = (s: Sock, enough: (got: number[]) => boolean, one: boolean, most: number, result: (got: number[]) => Value): Value => {
    need(s);
    const got: number[] = [];
    const pull = () => { while (got.length < most && !enough(got)) { const more = s.side!.take(one ? 1 : most - got.length, vm.time); if (!more.length) break; got.push(...more); } return got.length >= most || enough(got) || s.side!.fin <= vm.time; };
    if (pull()) return result(got);
    if (s.timeout === 0) return got.length ? result(got) : null;
    vm.wait = { until: vm.time + s.timeout, ready: pull, step: () => Math.max(1e-5, Math.min(0.01, due(s) - vm.time)), result: () => { if (!pull() && !got.length) { air.blame(radio.id, "noAnswer", s.name, on.line()); throw oserror("etimedout"); } return result(got); } };
    return null;
  };
  const never = () => false;
  def("read", 0, 1, (s, [n]) => { if (s.udp) return patient(s, () => arrived(s), () => due(s), () => new Bytes(take(s, 65535))); return gather(s, never, false, n === undefined || n === null || vm.int(n) < 0 ? Infinity : vm.int(n), (got) => new Bytes(got)); });
  def("readline", 0, 1, (s) => gather(s, (got) => got[got.length - 1] === 10, true, Infinity, (got) => new Bytes(got)), 60);
  def("readinto", 1, 2, (s, [buf, n]) => { const into = vm.raw(buf) as Bytes; return gather(s, never, false, n === undefined ? into.d.length : Math.min(into.d.length, vm.int(n)), (got) => { got.forEach((b, k) => { into.d[k] = b; }); return got.length; }); });
  Socket.d.set("makefile", fn("makefile", 1, 3, (_, [self]) => self));
  Socket.d.set("__enter__", fn("__enter__", 1, 1, (_, [self]) => self));
  Socket.d.set("__exit__", fn("__exit__", 4, 4, (v, [self], kw) => { (Socket.d.get("close") as { fn: (vm: Vm, args: Value[], kw: Map<string, Value>) => Value }).fn(v, [self], kw); return null; }));
  def("settimeout", 1, 1, (s, [v]) => { s.timeout = v === null ? Infinity : vm.num(v); return null; });
  def("setblocking", 1, 1, (s, [v]) => { s.timeout = vm.truth(v) ? Infinity : 0; return null; });
  def("setsockopt", 3, 3, () => null);
  def("fileno", 0, 0, () => 48);
  mod.d.set("socket", Socket);
  mod.d.set("getaddrinfo", fn("getaddrinfo", 2, 6, (_, [name, port, , type]) => {
    const asked = text(name);
    const line = on.line();
    const answer = (ip: string) => new List([new Tuple([2, type === undefined || type === 0 ? 1 : type, 0, asked, new Tuple([ip, vm.int(port)])])]);
    if (numeric(asked)) return answer(asked);
    const nets = wifi.nets();
    if (!nets.some(({ net }) => net.internet)) { air.blame(radio.id, nets.length ? "noInternet" : "nobody", asked, line); throw vm.error("OSError", esp ? -202 : -2); }
    wifi.sends(60);
    vm.wait = { until: vm.time + 0.03, result: () => answer(internet.resolve(asked)) };
    return null;
  }, 200));
  for (const [name, v] of [["AF_INET", 2], ["AF_INET6", 10], ["SOCK_STREAM", 1], ["SOCK_DGRAM", 2], ["SOCK_RAW", 3], ["IPPROTO_TCP", 6], ["IPPROTO_UDP", 17], ["IPPROTO_IP", 0], ["SOL_SOCKET", 4095], ["SO_REUSEADDR", 4], ["SO_BROADCAST", 32], ["IP_ADD_MEMBERSHIP", 3], ["TCP_NODELAY", 1]] as const) mod.d.set(name, v);
  return mod;
}
/** Which of the things a program may wait for are ready: 1 there is something to read, 4 it can be written to, 16 the other end hung up. */
export function socketReady(v: unknown, now: number): number | null {
  const s = v as Partial<Sock> | null;
  if (!s || typeof s !== "object" || !("hostUsed" in s)) return null;
  if (s.listener) return (s.listener.queue[0]?.at ?? Infinity) <= now ? 1 : 0;
  if (s.udp) return ((s.port?.in[0]?.at ?? Infinity) <= now ? 1 : 0) | 4;
  if (!s.side) return 16;
  return (s.side.ready(now) ? 1 : 0) | (s.side.peer.gone ? 0 : 4) | (s.side.fin <= now ? 16 : 0);
}
const PLAIN_NAMES: Record<string, string> = { usocket: "socket", ussl: "ssl", ubluetooth: "bluetooth" };
/** Whole modules in Python, by name. `espOnly` ones come with an ESP32 only. */
const WRITTEN: Record<string, { code: string; own: "both" | "esp" | "pico" }> = {
  requests: { code: REQUESTS, own: "both" }, urequests: { code: REQUESTS, own: "both" }, ntptime: { code: NTPTIME, own: "both" },
  "umqtt.simple": { code: MQTT, own: "esp" }, "umqtt.robust": { code: ROBUST, own: "esp" }, aioespnow: { code: AIOESPNOW, own: "esp" }, aioble: { code: AIOBLE, own: "pico" },
};
const made = new Map<string, Made>();
/** The modules that only a board with a radio has. */
export function netModule(name: string, on: OnAir, wifi: Wifi, blue: Ble, now: () => EspNow): Mod | null {
  const path = PLAIN_NAMES[name] ?? name;
  const { vm, esp } = on;
  if (path === "network") return wifi.module();
  if (path === "socket") { vm.import("network"); return sockets(on, wifi); }
  if (path === "bluetooth") return blue.module();
  if (path === "espnow" && esp) return now().module();
  if (path === "ssl" || path === "tls") return secure(on);
  if (path === "umqtt") return new Mod("umqtt");
  if (!Object.hasOwn(WRITTEN, path) || (path === "aioespnow" && !esp)) return null;
  const { code, own } = WRITTEN[path];
  if (own === (esp ? "pico" : "esp")) vm.board.copied?.(path);
  if (!made.has(path)) made.set(path, compile(parse(code), path));
  return vm.written(path, made.get(path)!);
}
/** What goes over it is not made secret here, as nobody could listen in. It takes as long as it does on a board. */
function secure({ vm, esp }: OnAir): Mod {
  const mod = new Mod("ssl");
  const wrap = (sock: Value) => { vm.wait = { until: vm.time + (esp ? 0.9 : 1.6), result: () => sock }; return null; };
  mod.d.set("wrap_socket", fn("wrap_socket", 1, 8, (_, args) => wrap(args[0])));
  const Context = new Cls("SSLContext", [vm.kinds.object]);
  Context.make = () => new Thing(Context, {});
  Context.d.set("wrap_socket", fn("wrap_socket", 2, 6, (_, [, sock]) => wrap(sock)));
  for (const name of ["load_verify_locations", "load_cert_chain", "set_ciphers"]) Context.d.set(name, fn(name, 1, 4, () => null));
  mod.d.set("SSLContext", Context);
  mod.d.set("create_default_context", fn("create_default_context", 0, 4, () => new Thing(Context, {})));
  for (const [name, v] of [["CERT_NONE", 0], ["CERT_OPTIONAL", 1], ["CERT_REQUIRED", 2], ["PROTOCOL_TLS_CLIENT", 0], ["PROTOCOL_TLS_SERVER", 1]] as const) mod.d.set(name, v);
  return mod;
}
