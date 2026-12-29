import { HOLDS, strength, type Talker } from "../air/air";
import { fn, read } from "./builtins";
import type { OnAir, Wifi } from "./net";
import { Bytes, Cls, Dict, Field, List, Mod, Thing, Tuple, type Value } from "./values";

/** Short messages straight from one ESP32 to another, without a router: Espressif's ESP-NOW. */
const ERRORS = { NOT_INIT: 12389, ARG: 12390, FULL: 12392, NOT_FOUND: 12393, INTERNAL: 12394, EXIST: 12395, IF: 12396 } as const;
const [LONGEST, PEERS] = [250, 20];
const all = (mac: number[]) => mac.every((b) => b === 255);
const same = (a: number[], b: number[]) => a.every((n, k) => n === b[k]);

export class EspNow {
  private on = false;
  private inbox: { mac: number[]; bytes: number[]; at: number; rssi: number }[] = [];
  private peers: { mac: number[]; channel: number; ifidx: number }[] = [];
  private readonly count = { sent: 0, answered: 0, failed: 0, got: 0, lost: 0 };
  private readonly heard = new Map<string, { mac: number[]; rssi: number; at: number }>();
  private patience = 0.3;
  private room = 526;
  private handler: { f: Value; arg: Value } | null = null;
  private readonly me: Talker;
  constructor(private readonly air: OnAir, private readonly wifi: Wifi) {
    const { mac, radio } = air;
    this.me = { radio, owns: (to) => wifi.active && (same(to, mac) || same(to, [...mac.slice(0, 5), (mac[5] + 1) & 255])), channel: () => wifi.channel, hear: (from, bytes, rssi, at) => {
      if (!this.on || !wifi.active) return false;
      if (this.inbox.reduce((sum, item) => sum + item.bytes.length + 9, bytes.length + 9) > this.room) { this.count.lost += 1; return true; }
      this.inbox.push({ mac: from, bytes, at, rssi });
      this.count.got += 1;
      air.air.did.add(`got:${radio.id}`);
      this.heard.set(from.join(), { mac: from, rssi, at });
      const { handler } = this;
      if (handler) air.at(`now${this.count.got}`, at, () => air.soon(handler.f, handler.arg));
      return true;
    } };
    air.air.talkers.add(this.me);
  }
  end() { this.air.air.talkers.delete(this.me); }

  module(): Mod {
    const { air: on, wifi } = this;
    const { vm, mac: own, radio } = on;
    const mod = new Mod("espnow");
    const cls = new Cls("ESPNow", [vm.kinds.object]);
    const me = new Thing(cls, null);
    cls.make = () => me;
    const fail = (what: keyof typeof ERRORS) => vm.error("OSError", -ERRORS[what], `ESP_ERR_ESPNOW_${what}`);
    const raw = (v: Value): number[] => { v = vm.raw(v); if (v instanceof Bytes) return [...v.d]; if (typeof v === "string") return Array.from(new TextEncoder().encode(v)); throw vm.error("TypeError", "object with buffer protocol required"); };
    const macOf = (v: Value) => { const mac = raw(v); if (mac.length !== 6) throw vm.error("ValueError", "ESPNow: bytes or bytearray wrong length"); return mac; };
    const ready = () => { if (!this.on) throw fail("NOT_INIT"); };
    const def = (name: string, least: number, most: number, f: (args: Value[], kw: Map<string, Value>) => Value, cost = 40) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [, ...args], kw) => f(args, kw), cost));
    const arrived = () => (this.inbox[0]?.at ?? Infinity) <= vm.time;
    const waits = (seconds: number, result: () => Value) => {
      if (arrived() || seconds <= 0) return result();
      vm.wait = { until: vm.time + seconds, ready: arrived, step: () => Math.max(1e-5, Math.min(0.01, (this.inbox[0]?.at ?? Infinity) - vm.time)), result };
      return null;
    };
    const patience = (v: Value | undefined) => (v === undefined || v === null ? this.patience : vm.int(v) < 0 ? Infinity : vm.int(v) / 1000);
    const next = () => { if (!arrived()) return new Tuple([null, null]); const { mac, bytes } = this.inbox.shift()!; return new Tuple([new Bytes(mac), new Bytes(bytes)]); };

    def("active", 0, 1, ([v]) => { if (v !== undefined) { this.on = vm.truth(v); if (this.on) on.draw(0.07); else { this.peers = []; this.inbox = []; } } return this.on; });
    def("config", 0, 1, ([what], kw) => {
      if (what !== undefined) { const name = String(vm.raw(what)); if (name === "rxbuf") return this.room; if (name === "timeout_ms") return Number.isFinite(this.patience) ? this.patience * 1000 : -1; throw vm.error("ValueError", "unknown config param"); }
      for (const [name, v] of kw) if (name === "rxbuf") this.room = vm.int(v); else if (name === "timeout_ms") this.patience = vm.int(v) < 0 ? Infinity : vm.int(v) / 1000; else if (name !== "rate") throw vm.error("ValueError", "unknown config param");
      return null;
    });
    def("irq", 1, 2, ([f, arg]) => { this.handler = f === null ? null : { f, arg: arg ?? null }; return null; });
    def("set_pmk", 1, 1, () => null);
    def("add_peer", 1, 5, (args, kw) => {
      ready();
      const given = read(vm, args, kw, ["mac"], ["lmk", "channel", "ifidx", "encrypt"]);
      const mac = macOf(given.mac);
      if (this.peers.some((peer) => same(peer.mac, mac))) throw fail("EXIST");
      if (this.peers.length >= PEERS) throw fail("FULL");
      this.peers.push({ mac, channel: given.channel === undefined ? 0 : vm.int(given.channel), ifidx: given.ifidx === undefined ? 0 : vm.int(given.ifidx) });
      return null;
    });
    const find = (v: Value) => { const mac = macOf(v); const peer = this.peers.find((item) => same(item.mac, mac)); if (!peer) throw fail("NOT_FOUND"); return peer; };
    const shown = (peer: (typeof this.peers)[number]) => new Tuple([new Bytes(peer.mac), new Bytes(Array(16).fill(0)), peer.channel, peer.ifidx, false]);
    def("del_peer", 1, 1, ([mac]) => { ready(); const peer = find(mac); this.peers = this.peers.filter((item) => item !== peer); return null; });
    def("mod_peer", 1, 5, (args, kw) => { ready(); const given = read(vm, args, kw, ["mac"], ["lmk", "channel", "ifidx", "encrypt"]); const peer = find(given.mac); if (given.channel !== undefined) peer.channel = vm.int(given.channel); return null; });
    def("get_peer", 1, 1, ([mac]) => { ready(); return shown(find(mac)); });
    def("get_peers", 0, 0, () => { ready(); return new Tuple(this.peers.map(shown)); });
    def("peer_count", 0, 0, () => new Tuple([this.peers.length, 0]));
    def("stats", 0, 0, () => new Tuple([this.count.sent, this.count.answered, this.count.failed, this.count.got, this.count.lost]));

    const send = (to: number[], bytes: number[], waitsFor: boolean): Value => {
      ready();
      if (!bytes.length || bytes.length > LONGEST) throw fail("ARG");
      const peer = this.peers.find((item) => same(item.mac, to));
      if (!peer) throw fail("NOT_FOUND");
      if (!wifi.active) throw fail("IF");
      if (peer.channel && peer.channel !== wifi.channel) throw fail("ARG");
      const line = on.line();
      this.count.sent += 1;
      wifi.sends(bytes.length + 60);
      const at = vm.time + 0.001 + bytes.length * 8e-6;
      let [any, deaf] = [false, false];
      for (const other of on.air.talkers) {
        if (other === this.me || !(all(to) || other.owns(to))) continue;
        const rssi = strength(radio, other.radio);
        if (other.channel() !== wifi.channel) { deaf = true; continue; }
        // Its slowest speed carries a little further than Wi-Fi does.
        if (rssi < HOLDS - 4) continue;
        any = other.hear(own, bytes, rssi, at) || any;
      }
      const good = any || all(to);
      if (any) on.air.did.add(`sent:${radio.id}`);
      else on.air.blame(radio.id, deaf ? "channel" : "deaf", to.map((b) => b.toString(16).padStart(2, "0")).join(":"), line);
      if (good) this.count.answered += 1; else this.count.failed += 1;
      if (!waitsFor) return true;
      vm.wait = { until: good ? at + 0.001 : vm.time + 0.03, result: () => good };
      return null;
    };
    def("send", 1, 3, (args) => {
      if (args.length === 1) { ready(); if (!this.peers.length) throw fail("NOT_FOUND"); let last: Value = true; for (const peer of this.peers) last = send(peer.mac, raw(args[0]), true); return last; }
      return send(macOf(args[0]), raw(args[1]), args[2] === undefined || vm.truth(args[2]));
    }, 200);
    for (const name of ["recv", "irecv"]) def(name, 0, 1, ([ms]) => { ready(); return waits(patience(ms), next); });
    def("recvinto", 1, 2, ([list, ms]) => { ready(); return waits(patience(ms), () => { const into = vm.raw(list) as List; if (!arrived()) return 0; const { mac, bytes } = this.inbox.shift()!; into.a[0] = new Bytes(mac); into.a[1] = new Bytes(bytes, true); return bytes.length; }); });
    def("any", 0, 0, () => { ready(); return arrived(); });
    cls.d.set("__iter__", fn("__iter__", 1, 1, (_, [self]) => self));
    cls.d.set("__next__", fn("__next__", 1, 1, () => { ready(); return waits(Infinity, next); }));
    // What was heard last from each of them, and how loud.
    cls.d.set("peers_table", new Field(() => { const table = new Dict(vm); for (const { mac, rssi, at } of this.heard.values()) table.set(new Bytes(mac), new List([rssi, Math.floor(at * 1000)])); return table; }));
    mod.d.set("ESPNow", cls);
    mod.d.set("ESPNowBase", cls);
    for (const [name, v] of [["MAX_DATA_LEN", LONGEST], ["ADDR_LEN", 6], ["KEY_LEN", 16], ["MAX_TOTAL_PEER_NUM", PEERS], ["MAX_ENCRYPT_PEER_NUM", 6]] as const) mod.d.set(name, v);
    return mod;
  }
}
