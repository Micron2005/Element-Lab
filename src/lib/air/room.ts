import type { Circuit, CircuitPart } from "../circuit/types";
import { Air, type Host, type Net, type Radio } from "./air";
import { Bluetooth } from "./ble";
import { Phone } from "./phone";
import { Internet, readAnswers } from "./sites";

/** What a router and a phone are told in writing, and how it is when nothing is said. */
export const TEXTS: Record<string, { key: string; start: string; most: number; lines?: boolean }[]> = {
  router: [{ key: "ssid", start: "Home", most: 32 }, { key: "password", start: "sunflower7", most: 63 }, { key: "answers", start: "", most: 4000, lines: true }],
  phone: [{ key: "ssid", start: "", most: 32 }, { key: "password", start: "", most: 63 }, { key: "address", start: "", most: 200 }],
};
export const textOf = (part: CircuitPart, key: string): string => part.texts?.[key] ?? TEXTS[part.kind]?.find((item) => item.key === key)?.start ?? "";
/** Wi-Fi and Bluetooth: always on an ESP32, and on a Pico that is a Pico W. */
export const hasRadio = (part: CircuitPart) => part.kind === "esp32" || (part.kind === "pico" && part.options.radio === "yes");
/** Whether a program does anything with it. */
export const usesAir = (code: string) => /^[ \t]*(?:import|from)[ \t].*\b(?:u?bluetooth|network|aioble|(?:aio)?espnow)\b/m.test(code);
/** How loud each of them is, in dBm. Typical. */
const POWER: Record<string, number> = { esp32: 19, pico: 17, router: 20, phone: 15 };

/** Everything that talks without wires in one circuit: the boards, the routers, the phones and the internet behind them. */
export class Room {
  readonly air = new Air();
  readonly ble = new Bluetooth(this.air);
  readonly internet: Internet;
  readonly phones = new Map<string, Phone>();
  private readonly routers = new Map<string, Net>();
  private now = 0;
  constructor(circuit: Circuit, began: number) {
    this.internet = new Internet(this.air, began);
    for (const part of circuit.parts) {
      if (!(part.kind in POWER) || (part.kind === "pico" && !hasRadio(part))) continue;
      const radio: Radio = { id: part.id, kind: part.kind === "router" || part.kind === "phone" ? part.kind : "board", spot: { metres: 0, walls: 0 }, power: POWER[part.kind] };
      const host = this.air.radio(radio);
      if (part.kind === "phone") this.phones.set(part.id, new Phone(this.air, radio, host, this.ble));
      if (part.kind !== "router") continue;
      const n = this.routers.size;
      const net: Net = { ssid: "", key: "", security: 3, channel: [6, 11, 1][n % 3], hidden: false, radio, prefix: `192.168.${n + 1}`, gateway: host, internet: true, only5: false, most: 60, hosts: new Map(), on: true };
      this.routers.set(part.id, net);
      this.air.open(net);
    }
    this.update(circuit);
  }
  /** What can be changed while everything goes on. */
  update(circuit: Circuit) {
    for (const part of circuit.parts) {
      const radio = this.air.radios.get(part.id);
      if (!radio) continue;
      radio.spot = { metres: part.values.metres ?? 0, walls: part.values.walls ?? 0 };
      const net = this.routers.get(part.id);
      if (net) {
        const [ssid, key] = [textOf(part, "ssid"), textOf(part, "password")];
        // With another name or password, everybody has to join again.
        if (net.ssid && (net.ssid !== ssid || net.key !== key)) { this.air.shut(net); this.routers.set(part.id, this.again(net, ssid, key, part)); } else Object.assign(net, { ssid, key, security: key ? 3 : 0, internet: part.options.internet !== "no", only5: part.options.band === "five" });
      }
    }
    this.internet.answers = circuit.parts.filter((part) => part.kind === "router").flatMap((part) => readAnswers(textOf(part, "answers")));
    for (const part of circuit.parts) {
      const phone = this.phones.get(part.id);
      if (!phone) continue;
      const ssid = textOf(part, "ssid");
      // One that was told nothing is on the router's network, as phones at home are.
      const home = ssid ? null : [...this.routers.values()][0];
      phone.want(home ? home.ssid : ssid, home ? home.key : textOf(part, "password"), this.now);
    }
  }
  private again(old: Net, ssid: string, key: string, part: CircuitPart): Net {
    const net: Net = { ...old, ssid, key, security: key ? 3 : 0, internet: part.options.internet !== "no", only5: part.options.band === "five", hosts: new Map(), on: true };
    this.air.open(net);
    return net;
  }
  tick(now: number) {
    if (now <= this.now) return;
    this.now = now;
    for (const phone of this.phones.values()) phone.tick(now);
  }
  hostOf(id: string): Host | undefined { return this.air.hosts.get(id); }
}
