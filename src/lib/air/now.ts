import type { Asked, Letter } from "./sites";
import type { BlueItem, Page } from "./phone";
import type { Room } from "./room";

/** What the page shows of the air, and what a person can do in it. */
export interface PhoneNow {
  wifi: "none" | "joining" | "joined" | "key" | "noNet" | "far" | "full" | "band";
  ssid: string;
  ip: string;
  /** The networks it sees. */
  nets: string[];
  page: Page | null;
  blue: { state: "off" | "looking" | "joining" | "joined" | "lost"; name: string; near: { address: string; name: string; rssi: number }[]; items: BlueItem[]; log: { at: number; uuid: string; bytes: number[] }[] };
}
export interface AirNow {
  phones: Record<string, PhoneNow>;
  boards: { id: string; ssid: string; ip: string; /** It is the network itself. */ makes: boolean }[];
  /** Boards that wait with a page, seen from any phone that is in the same network. */
  pages: { board: string; phone: string; url: string }[];
  asked: Asked[];
  letters: Letter[];
  topics: string[];
}
export type AirAct =
  | { to: "open"; phone: string; url: string; method?: string; body?: string }
  /** What a script on the page asks for. The answer comes back with the same number. */
  | { to: "fetch"; phone: string; id: number; url: string; method: string; body: string }
  | { to: "connect"; phone: string; address: string }
  | { to: "leave"; phone: string }
  | { to: "read"; phone: string; handle: number }
  | { to: "write"; phone: string; handle: number; bytes: number[] }
  | { to: "letter"; topic: string; bytes: number[] };
export interface Fetched { phone: string; id: number; answer: { code: number; type: string; text: string } | null }

const PORTS = [80, 8080, 8000, 5000];
export function airNow(room: Room, now: number): AirNow {
  const { air, internet } = room;
  const out: AirNow = { phones: {}, boards: [], pages: [], asked: internet.asked.slice(-12), letters: internet.letters.slice(-12), topics: internet.topics() };
  for (const net of air.nets) for (const [ip, host] of net.hosts) if (air.radios.get(host.id)?.kind === "board") out.boards.push({ id: host.id, ssid: net.ssid, ip, makes: host === net.gateway });
  for (const [id, phone] of room.phones) {
    const me = phone.joined(now);
    const { wifi, blue } = phone;
    const fail = wifi && !wifi.net && now >= wifi.at ? wifi.fail : null;
    out.phones[id] = {
      wifi: me ? "joined" : !wifi ? "none" : fail && fail !== "none" ? fail : "joining", ssid: wifi?.ssid ?? "", ip: me?.ip ?? "",
      nets: [...new Set(air.scan(phone.radio).map((item) => item.net.ssid))], page: phone.page,
      blue: { state: blue.state, name: blue.name, near: blue.near().map(({ address, name, rssi }) => ({ address, name, rssi })), items: blue.items, log: blue.log.slice(-12) },
    };
    if (me) for (const [ip, host] of me.net.hosts) { const port = air.radios.get(host.id)?.kind === "board" ? PORTS.find((n) => host.listeners.has(n)) : undefined; if (port) out.pages.push({ board: host.id, phone: id, url: `http://${ip}${port === 80 ? "" : `:${port}`}/` }); }
  }
  return out;
}
export function actOnAir(room: Room, act: AirAct, now: number, fetched: (answer: Fetched) => void) {
  if (act.to === "letter") return room.internet.pass(act.topic, act.bytes, now, "you");
  const phone = room.phones.get(act.phone);
  if (!phone) return;
  if (act.to === "open") phone.open(act.url, now, act.method, act.body);
  else if (act.to === "fetch") phone.fetch(act.url, now, act.method, act.body, (answer) => fetched({ phone: act.phone, id: act.id, answer }));
  else if (act.to === "connect") phone.blue.connect(act.address, now);
  else if (act.to === "leave") phone.blue.leave(now);
  else if (act.to === "read") phone.blue.read(act.handle, now);
  else phone.blue.write(act.handle, act.bytes, now);
}
