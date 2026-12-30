import { HOLDS, strength, type Air, type Radio } from "./air";

/** Bluetooth Low Energy between boards and the phone. Times are typical: a packet goes along at the next moment both have agreed on. */
export const EVENT = { centralConnect: 1, centralDisconnect: 2, write: 3, scanResult: 5, scanDone: 6, peripheralConnect: 7, peripheralDisconnect: 8, service: 9, serviceDone: 10, characteristic: 11, characteristicDone: 12, descriptor: 13, descriptorDone: 14, read: 15, readDone: 16, writeDone: 17, notify: 18, indicate: 19, indicateDone: 20, mtu: 21 } as const;
export const FLAG = { read: 2, writeQuiet: 4, write: 8, notify: 16, indicate: 32 } as const;
/** What a mistake is called on the air. */
const [NOT_READABLE, NOT_WRITABLE, NO_SUCH] = [2, 3, 1];
const TURN = 0.03;

export interface Item { handle: number; uuid: string; flags: number; value: number[]; most: number; append: boolean; kind: "characteristic" | "descriptor"; /** Those who want to hear of changes. */ heard: Set<Link> }
export interface Service { uuid: string; from: number; to: number; items: Item[] }
export interface Link { central: Node; peripheral: Node; mtu: number; at: number; numbers: Map<Node, number>; over: boolean }
export interface Advert { data: number[]; answer: number[]; connectable: boolean; every: number; from: number }
/** A UUID is kept as text: four letters for a short one, the long form otherwise. */
export const CCCD = "2902";

export class Node {
  on = false;
  advert: Advert | null = null;
  services: Service[] = [];
  readonly links: Link[] = [];
  private count = 0;
  constructor(readonly ble: Bluetooth, readonly radio: Radio, readonly kind: 0 | 1, readonly address: number[], /** Told of what happens, with the moment. */ readonly tell: (event: number, data: unknown[], at: number) => void, /** What it likes a packet to hold. */ public likes = 256) {}
  number() { const n = this.count; this.count += 1; return n; }
  link(number: number) { return this.links.find((link) => link.numbers.get(this) === number); }
  item(handle: number) { for (const service of this.services) for (const item of service.items) if (item.handle === handle) return item; return undefined; }
  /** Everything stops, as when the power goes. */
  end(now: number) { this.advert = null; this.on = false; for (const link of [...this.links]) this.ble.drop(link, now); this.services = []; }
}

export class Bluetooth {
  readonly nodes: Node[] = [];
  constructor(private readonly air: Air) {}
  add(node: Node) { this.nodes.push(node); return node; }
  /** Those who can be heard from here. */
  heard(who: Node) { return this.nodes.filter((node) => node !== who && node.on && node.advert).map((node) => ({ node, rssi: strength(node.radio, who.radio) - 8 })).filter((item) => item.rssi >= HOLDS - 6); }
  connect(who: Node, address: number[], now: number, patience: number) {
    const found = this.heard(who).find(({ node }) => node.address.every((b, k) => b === address[k]) && node.advert!.connectable);
    if (!found) { who.tell(EVENT.peripheralDisconnect, [65535, 255, [0, 0, 0, 0, 0, 0]], now + patience); return null; }
    const { node } = found;
    const at = now + node.advert!.every / 2 + 0.04;
    const link: Link = { central: who, peripheral: node, mtu: 23, at, numbers: new Map([[who, who.number()], [node, node.number()]]), over: false };
    // Someone who is connected stops calling out by itself.
    node.advert = null;
    who.links.push(link);
    node.links.push(link);
    who.tell(EVENT.peripheralConnect, [link.numbers.get(who), node.kind, node.address], at);
    node.tell(EVENT.centralConnect, [link.numbers.get(node), who.kind, who.address], at);
    this.air.did.add(`ble:${node.radio.id}`);
    this.air.did.add(`ble:${who.radio.id}`);
    return link;
  }
  drop(link: Link, now: number) {
    if (link.over) return;
    link.over = true;
    for (const [node, other, event] of [[link.central, link.peripheral, EVENT.peripheralDisconnect], [link.peripheral, link.central, EVENT.centralDisconnect]] as const) {
      const number = link.numbers.get(node);
      node.links.splice(node.links.indexOf(link), 1);
      if (node.on) node.tell(event, [number, other.kind, other.address], now + TURN);
    }
    for (const service of link.peripheral.services) for (const item of service.items) item.heard.delete(link);
  }
  exchange(link: Link, now: number) {
    link.mtu = Math.max(23, Math.min(link.central.likes, link.peripheral.likes));
    for (const node of [link.central, link.peripheral]) node.tell(EVENT.mtu, [link.numbers.get(node), link.mtu], now + TURN);
  }

  // ---- What the one that connected asks for ----
  discover(link: Link, now: number, uuid: string | null) {
    const { central } = link;
    const me = link.numbers.get(central);
    const all = link.peripheral.services.filter((service) => !uuid || service.uuid === uuid);
    all.forEach((service, k) => central.tell(EVENT.service, [me, service.from, service.to, service.uuid], now + TURN * (k + 1)));
    central.tell(EVENT.serviceDone, [me, 0], now + TURN * (all.length + 1));
  }
  characteristics(link: Link, now: number, from: number, to: number, uuid: string | null) {
    const { central } = link;
    const me = link.numbers.get(central);
    const all = link.peripheral.services.flatMap((service) => { const list = service.items.filter((item) => item.kind === "characteristic"); return list.map((item, k) => ({ item, end: (list[k + 1]?.handle ?? service.to + 2) - 2 })); }).filter(({ item }) => item.handle >= from && item.handle <= to && (!uuid || item.uuid === uuid));
    all.forEach(({ item, end }, k) => central.tell(EVENT.characteristic, [me, end, item.handle, item.flags & 255, item.uuid], now + TURN * (k + 1)));
    central.tell(EVENT.characteristicDone, [me, 0], now + TURN * (all.length + 1));
  }
  descriptors(link: Link, now: number, from: number, to: number) {
    const { central } = link;
    const me = link.numbers.get(central);
    const all = link.peripheral.services.flatMap((service) => service.items).flatMap((item) => (item.kind === "descriptor" ? [{ handle: item.handle, uuid: item.uuid }] : item.flags & (FLAG.notify | FLAG.indicate) ? [{ handle: item.handle + 1, uuid: CCCD }] : [])).filter((item) => item.handle >= from && item.handle <= to);
    all.forEach((item, k) => central.tell(EVENT.descriptor, [me, item.handle, item.uuid], now + TURN * (k + 1)));
    central.tell(EVENT.descriptorDone, [me, 0], now + TURN * (all.length + 1));
  }
  read(link: Link, handle: number, now: number) {
    const { central, peripheral } = link;
    const me = link.numbers.get(central);
    const item = peripheral.item(handle);
    const status = !item ? NO_SUCH : item.flags & FLAG.read || item.kind === "descriptor" ? 0 : NOT_READABLE;
    if (item && !status) {
      central.tell(EVENT.read, [me, handle, [...item.value]], now + TURN);
      if (item.append) item.value = [];
    }
    central.tell(EVENT.readDone, [me, handle, status], now + TURN);
    return status;
  }
  write(link: Link, handle: number, bytes: number[], now: number, answer: boolean): number {
    const { central, peripheral } = link;
    const me = link.numbers.get(central);
    const done = (status: number) => { if (answer) central.tell(EVENT.writeDone, [me, handle, status], now + 2 * TURN); return status; };
    const item = peripheral.item(handle);
    if (!item) {
      // The switch for being told of changes stands right behind what it belongs to.
      const of = peripheral.item(handle - 1);
      if (!of || !(of.flags & (FLAG.notify | FLAG.indicate))) return done(NO_SUCH);
      if (bytes[0]) of.heard.add(link); else of.heard.delete(link);
      return done(0);
    }
    if (!(item.flags & (answer ? FLAG.write : FLAG.writeQuiet | FLAG.write))) return done(NOT_WRITABLE);
    // Longer than fits, and the rest is lost without a word.
    const got = bytes.slice(0, Math.min(item.most, answer ? 512 : link.mtu - 3));
    item.value = item.append ? [...item.value, ...got].slice(0, item.most) : got;
    peripheral.tell(EVENT.write, [link.numbers.get(peripheral), handle], now + TURN);
    this.air.did.add(`got:${peripheral.radio.id}`);
    return done(0);
  }
  /** From the one that has the values to the one that connected. */
  notify(link: Link, handle: number, bytes: number[], now: number, answer = false) {
    const { central, peripheral } = link;
    const fits = bytes.slice(0, link.mtu - 3);
    central.tell(answer ? EVENT.indicate : EVENT.notify, [link.numbers.get(central), handle, fits], now + TURN / 2);
    if (answer) peripheral.tell(EVENT.indicateDone, [link.numbers.get(peripheral), handle, 0], now + TURN * 1.5);
    this.air.did.add(`sent:${peripheral.radio.id}`);
  }
}

/** What someone who calls out says of itself. */
export function readAdvert(bytes: number[]): { name: string; services: string[] } {
  let name = "";
  const services: string[] = [];
  const hex = (list: number[]) => [...list].reverse().map((b) => b.toString(16).padStart(2, "0")).join("");
  for (let at = 0; at + 1 < bytes.length;) {
    const size = bytes[at];
    if (!size) break;
    const [kind, body] = [bytes[at + 1], bytes.slice(at + 2, at + 1 + size)];
    if (kind === 8 || kind === 9) name = new TextDecoder().decode(new Uint8Array(body));
    else if (kind === 2 || kind === 3) for (let k = 0; k + 1 < body.length; k += 2) services.push(hex(body.slice(k, k + 2)));
    else if (kind === 6 || kind === 7) for (let k = 0; k + 15 < body.length; k += 16) services.push(long(hex(body.slice(k, k + 16))));
    at += 1 + size;
  }
  return { name, services };
}
export const long = (hex: string) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
