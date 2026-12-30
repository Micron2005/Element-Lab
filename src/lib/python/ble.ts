import { type Bluetooth, EVENT, long, Node, type Service } from "../air/ble";
import { bytesOf } from "../air/air";
import { fn, read } from "./builtins";
import type { OnAir } from "./net";
import { Bytes, Cls, List, Mod, Thing, Tuple, type Value } from "./values";

/** MicroPython's bluetooth module: the names, the numbers of what happens, and when it is an error. */
export class Ble {
  private node: Node | null = null;
  private handler: Value = null;
  private name = "";
  private scans: { until: number; seen: Map<Node, number>; active: boolean } | null = null;
  private keys = 0;
  private readonly ble: Bluetooth;
  constructor(private readonly on: OnAir) { this.ble = on.ble; this.name = on.esp ? "MPY ESP32" : "MPY BTSTACK"; }
  end() { this.node?.end(this.on.vm.time); if (this.node) this.ble.nodes.splice(this.ble.nodes.indexOf(this.node), 1); this.node = null; }
  get active() { return Boolean(this.node?.on); }

  module(): Mod {
    const { on, ble } = this;
    const { vm, esp, mac } = on;
    const mod = new Mod("bluetooth");
    const UUID = new Cls("UUID", [vm.kinds.object]);
    // The same one each time, so that two of them are equal when they stand for the same.
    const known = new Map<string, Thing<Bytes>>();
    const names = new Map<unknown, string>();
    const uuid = (text: string) => {
      let found = known.get(text);
      if (!found) { found = new Thing(UUID, new Bytes(text.replace(/-/g, "").match(/../g)!.map((h) => Number.parseInt(h, 16)).reverse())); known.set(text, found); names.set(found, text); }
      return found;
    };
    const textOfUuid = (v: Value): string => {
      if (names.has(v)) return names.get(v)!;
      v = vm.raw(v);
      if (typeof v === "number") { if (v < 0 || v > 65535) throw vm.error("ValueError", "invalid UUID"); return v.toString(16).padStart(4, "0"); }
      if (typeof v === "string") { const hex = v.replace(/-/g, "").toLowerCase(); if (!/^[0-9a-f]{32}$/.test(hex)) throw vm.error("ValueError", "invalid UUID"); return long(hex); }
      if (v instanceof Bytes) { const hex = [...v.d].reverse().map((b) => b.toString(16).padStart(2, "0")).join(""); if (hex.length === 32) return long(hex); if (hex.length === 4 || hex.length === 8) return hex; }
      throw vm.error("ValueError", "invalid UUID");
    };
    UUID.make = (_, [v]) => uuid(textOfUuid(v));
    UUID.d.set("__repr__", fn("__repr__", 1, 1, (_, [self]) => { const id = names.get(self)!; return id.length < 9 ? `UUID(0x${id})` : `UUID('${id}')`; }));
    mod.d.set("UUID", UUID);
    for (const [name, v] of [["FLAG_READ", 2], ["FLAG_WRITE_NO_RESPONSE", 4], ["FLAG_WRITE", 8], ["FLAG_NOTIFY", 16], ["FLAG_INDICATE", 32]] as const) mod.d.set(name, v);

    const cls = new Cls("BLE", [vm.kinds.object]);
    const me = new Thing(cls, null);
    cls.make = () => me;
    mod.d.set("BLE", cls);
    const oserror = (code: number) => vm.error("OSError", code);
    const raw = (v: Value): number[] => { v = vm.raw(v); if (v instanceof Bytes) return [...v.d]; if (typeof v === "string") return bytesOf(v); if (v instanceof List) return v.a.map((n) => vm.int(n)); throw vm.error("TypeError", "object with buffer protocol required"); };
    const value = (v: unknown): Value => (typeof v === "string" ? uuid(v) : Array.isArray(v) ? new Bytes(v as number[]) : v);
    const tell = (event: number, data: unknown[], at: number) => { this.keys += 1; on.at(`ble${this.keys}`, at, () => { if (this.handler) on.soon(this.handler, event, new Tuple(data.map(value))); }); };
    const up = () => { if (!this.node?.on) throw oserror(19); return this.node; };
    const link = (v: Value) => { const found = up().link(vm.int(v)); if (!found) throw oserror(esp ? 128 : 107); return found; };
    const def = (name: string, least: number, most: number, f: (args: Value[], kw: Map<string, Value>) => Value, cost = 60) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [, ...args], kw) => f(args, kw), cost));

    def("active", 0, 1, ([v]) => {
      if (v !== undefined) {
        const now = vm.truth(v);
        if (now && !this.node) { this.node = ble.add(new Node(ble, on.radio, 0, mac.map((b, k) => (k === 5 ? (b + 2) & 255 : b)), tell)); this.node.on = true; vm.time += esp ? 0.25 : 0.4; on.draw(esp ? 0.03 : 0.01); }
        if (!now && this.node) { this.end(); on.draw(0); }
      }
      return this.active;
    });
    def("irq", 1, 2, ([f]) => { this.handler = f; return null; });
    def("config", 0, 1, ([what], kw) => {
      if (what !== undefined) {
        const name = String(vm.raw(what));
        if (name === "mac") { up(); return new Tuple([0, new Bytes(this.node!.address)]); }
        if (name === "gap_name") return new Bytes(bytesOf(this.name));
        if (name === "mtu") return this.node?.likes ?? 256;
        if (name === "rxbuf") return 256;
        if (name === "addr_mode") return 0;
        throw vm.error("ValueError", "unknown config param");
      }
      for (const [name, v] of kw) {
        if (name === "gap_name") this.name = typeof v === "string" ? v : String.fromCharCode(...raw(v));
        else if (name === "mtu") up().likes = vm.int(v);
        else if (!["rxbuf", "addr_mode", "bond", "mitm", "io", "le_secure"].includes(name)) throw vm.error("ValueError", "unknown config param");
      }
      return null;
    });
    def("gap_advertise", 1, 4, (args, kw) => {
      const given = read(vm, args, kw, ["interval_us", "adv_data"], ["resp_data", "connectable"]);
      const node = up();
      if (given.interval_us === null) { node.advert = null; return null; }
      const [data, answer] = [given.adv_data, given.resp_data].map((v) => (v === undefined || v === null ? null : raw(v)));
      // There is room for 31 bytes and no more.
      if ((data?.length ?? 0) > 31 || (answer?.length ?? 0) > 31) throw oserror(22);
      this.kept = { data: data ?? this.kept.data, answer: answer ?? this.kept.answer };
      node.advert = { ...this.kept, connectable: given.connectable === undefined || vm.truth(given.connectable), every: Math.max(0.02, vm.int(given.interval_us) / 1e6), from: vm.time };
      on.air.did.add(`calls:${on.radio.id}`);
      return null;
    });
    def("gap_scan", 1, 4, ([ms, , , active]) => {
      const node = up();
      if (ms === null) { if (this.scans) { this.scans = null; tell(EVENT.scanDone, [], vm.time); } return null; }
      const long = vm.int(ms);
      const scan = { until: long === 0 ? Infinity : vm.time + long / 1000, seen: new Map<Node, number>(), active: active !== undefined && vm.truth(active) };
      this.scans = scan;
      const look = (at: number) => {
        if (this.scans !== scan) return;
        if (at >= scan.until) { this.scans = null; if (this.handler) on.soon(this.handler, EVENT.scanDone, new Tuple([])); return; }
        for (const { node: other, rssi } of ble.heard(node)) {
          if (at - (scan.seen.get(other) ?? -1) < Math.max(0.1, other.advert!.every)) continue;
          scan.seen.set(other, at);
          const { advert } = other;
          tell(EVENT.scanResult, [other.kind, other.address, advert!.connectable ? 0 : 3, rssi, advert!.data], at);
          if (scan.active && advert!.answer.length) tell(EVENT.scanResult, [other.kind, other.address, 4, rssi, advert!.answer], at);
        }
        on.at("blescan", Math.min(at + 0.05, scan.until), look);
      };
      on.at("blescan", vm.time + 0.02, look);
      return null;
    });
    def("gap_connect", 1, 5, ([kind, address, ms]) => { if (kind === null) return null; ble.connect(up(), raw(address), vm.time, (ms === undefined || ms === null ? 2000 : vm.int(ms)) / 1000); return null; });
    def("gap_disconnect", 1, 1, ([n]) => { const found = up().link(vm.int(n)); if (!found) return false; ble.drop(found, vm.time); return true; });
    def("gatts_register_services", 1, 1, ([v]) => {
      const node = up();
      let handle = esp ? 10 : 6;
      const out: Value[] = [];
      node.services = vm.list(v).map((service): Service => {
        const [id, chars] = vm.list(service);
        const from = (handle += 1);
        const got: Value[] = [];
        const items = vm.list(chars).flatMap((char) => {
          const [cid, flags, descs] = vm.list(char);
          handle += 2;
          got.push(handle);
          const list = [{ handle, uuid: textOfUuid(cid), flags: vm.int(flags), value: [] as number[], most: 20, append: false, kind: "characteristic" as "characteristic" | "descriptor", heard: new Set<never>() }];
          if (vm.int(flags) & 48) handle += 1;
          for (const desc of descs === undefined ? [] : vm.list(descs)) { const [did, dflags] = vm.list(desc); handle += 1; got.push(handle); list.push({ handle, uuid: textOfUuid(did), flags: vm.int(dflags), value: [], most: 20, append: false, kind: "descriptor", heard: new Set() }); }
          return list;
        });
        out.push(new Tuple(got));
        return { uuid: textOfUuid(id), from, to: handle, items };
      });
      return new Tuple(out);
    }, 2000);
    const item = (v: Value) => { const found = up().item(vm.int(v)); if (!found) throw oserror(22); return found; };
    def("gatts_read", 1, 1, ([h]) => { const one = item(h); const got = new Bytes([...one.value]); if (one.append) one.value = []; return got; });
    def("gatts_write", 2, 3, ([h, v, send]) => {
      const one = item(h);
      const bytes = raw(v);
      one.most = Math.max(one.most, bytes.length);
      one.value = bytes;
      if (send !== undefined && vm.truth(send)) for (const to of one.heard) ble.notify(to, one.handle, bytes, vm.time, !(one.flags & 16));
      return bytes.length;
    });
    const push = (name: string, answer: boolean) => def(name, 2, 3, ([n, h, v]) => { const [to, one] = [link(n), item(h)]; ble.notify(to, one.handle, v === undefined || v === null ? one.value : raw(v), vm.time, answer); return null; });
    push("gatts_notify", false);
    push("gatts_indicate", true);
    def("gatts_set_buffer", 2, 3, ([h, size, append]) => { const one = item(h); one.most = vm.int(size); one.append = append !== undefined && vm.truth(append); return null; });
    const id = (v: Value) => (v === undefined || v === null ? null : textOfUuid(v));
    def("gattc_discover_services", 1, 2, ([n, u]) => { ble.discover(link(n), vm.time, id(u)); return null; });
    def("gattc_discover_characteristics", 3, 4, ([n, from, to, u]) => { ble.characteristics(link(n), vm.time, vm.int(from), vm.int(to), id(u)); return null; });
    def("gattc_discover_descriptors", 3, 3, ([n, from, to]) => { ble.descriptors(link(n), vm.time, vm.int(from), vm.int(to)); return null; });
    def("gattc_read", 2, 2, ([n, h]) => { ble.read(link(n), vm.int(h), vm.time); return null; });
    def("gattc_write", 3, 4, ([n, h, v, mode]) => { ble.write(link(n), vm.int(h), raw(v), vm.time, mode !== undefined && vm.truth(mode)); return null; });
    def("gattc_exchange_mtu", 1, 1, ([n]) => { ble.exchange(link(n), vm.time); return null; });
    mod.lacks = new Set(["gap_pair", "gap_passkey", "l2cap_listen", "l2cap_connect", "l2cap_send", "l2cap_recvinto", "l2cap_disconnect"]);
    return mod;
  }
  private kept = { data: [] as number[], answer: [] as number[] };
}
