import type { Trouble } from "../air/air";
import { textOf } from "../air/room";
import type { Heard } from "../air/visitor";
import type { Trial } from "./trial";
import { msg, type Circuit, type Finding } from "./types";

/** What went wrong and what went well through the air, in all runs together. */
const line = (n: number) => (n > 0 ? msg("circuit.code.line", { n }) : msg("circuit.code.somewhere"));
const WIRING = new Set<Trouble["what"]>(["far", "band", "full", "noInternet"]);
const SOFT = new Set<Trouble["what"]>(["deaf", "light25"]);
export const airOf = (runs: Trial[]): Heard[] => runs.flatMap((run) => run.air ?? []);

export function airTrouble(circuit: Circuit, runs: Trial[]): Finding[] {
  const all = airOf(runs);
  if (!all.length) return [];
  const found: Finding[] = [];
  const routers = circuit.parts.filter((part) => part.kind === "router");
  const phones = circuit.parts.filter((part) => part.kind === "phone");
  const others = circuit.parts.filter((part) => part.code && part.kind !== "router");
  const add = (id: string, level: Finding["level"], part: string, key: string, vars: Record<string, string | number | { part: string } | ReturnType<typeof msg>> = {}, where: Finding["where"] = "code") => { if (!found.some((item) => item.id === id)) found.push({ id, level, part, where, text: msg(`circuit.air.${key}`, { board: { part }, ...vars }) }); };
  const did = (board: string, what: string) => all.some((run) => run.did.includes(`${what}:${board}`));
  for (const { board, what, name, line: at } of all.flatMap((run) => run.trouble)) {
    // One that got through in the end only had to try again.
    if (/^(noNet|full|noAnswer|refused|nobody)$/.test(what) && did(board, what === "noNet" || what === "full" ? "net" : "sent")) continue;
    const vars = { name: name || "?", line: line(at) };
    const router = routers.find((part) => textOf(part, "ssid") === name) ?? routers[0];
    if (what === "noNet") {
      const none = !routers.length && !others.some((part) => part.id !== board && all.some((run) => run.did.includes(`ap:${part.id}`)));
      add(`air.${what}:${board}`, "fail", board, none ? "noNetAtAll" : "noNet", { ...vars, has: routers.map((part) => textOf(part, "ssid")).join(", ") || "?" });
    } else add(`air.${what}:${board}${what === "adc2" ? `.${name}` : ""}`, SOFT.has(what) ? "warn" : "fail", board, what, { ...vars, ...(router ? { router: { part: router.id } } : {}) }, WIRING.has(what) ? "wiring" : "code");
  }
  for (const { url } of all.flatMap((run) => run.asked).filter((item) => item.unknown)) {
    const site = url.split("?")[0].slice(0, 80);
    const board = others[0]?.id ?? routers[0]?.id;
    if (board) add(`air.noAnswerYet:${board}.${site}`, "unknown", board, "noAnswerYet", { name: site });
  }
  // Somebody has to come by, or nothing that the page does is ever seen.
  const visits = all.flatMap((run) => run.visits);
  for (const { board, how } of all.flatMap((run) => run.waits)) {
    if (!phones.length) { if (how === "page" ? !did(board, "got") : !did(board, "ble")) add(`air.noPhone:${board}`, "unknown", board, how === "page" ? "noPhonePage" : "noPhoneBlue"); continue; }
    if (how === "page" && !visits.some((visit) => visit.board === board)) {
      const fail = all.flatMap((run) => run.phones).find((phone) => !phone.joined && phone.fail && phone.fail !== "none");
      add(`air.phoneAway:${board}`, "unknown", board, fail?.fail === "key" ? "phoneKey" : "phoneAway", { phone: { part: phones[0].id } }, "wiring");
    }
  }
  for (const board of new Set(visits.map((visit) => visit.board))) {
    const mine = visits.filter((visit) => visit.board === board);
    const bad = mine.find((visit) => visit.state === "failed" && visit.problem !== "noWifi");
    if (bad) add(`air.page:${board}`, "fail", board, `page.${bad.problem === "nobody" ? "refused" : bad.problem ?? "noAnswer"}`, { name: bad.url });
    else {
      const wrong = mine.find((visit) => visit.code >= 400);
      if (wrong) add(`air.code:${board}`, "warn", board, "pageCode", { name: wrong.url, code: wrong.code });
      if (mine.some((visit) => visit.state === "done" && visit.code < 400)) add(`air.opened:${board}`, "ok", board, "opened", { phone: { part: mine[0].phone }, count: mine.length });
    }
  }
  for (const { id } of others) {
    if (did(id, "net") && !visits.some((visit) => visit.board === id)) add(`air.joined:${id}`, "ok", id, "joined");
    if (did(id, "ap") && !visits.some((visit) => visit.board === id)) add(`air.made:${id}`, "ok", id, "made");
    if (did(id, "ble")) add(`air.blue:${id}`, "ok", id, "blue");
    else if (did(id, "got") && !visits.some((visit) => visit.board === id) && !did(id, "net")) add(`air.got:${id}`, "ok", id, "got");
  }
  return found;
}
