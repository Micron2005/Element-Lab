import { cleanMachine, newId } from "./doc";
import { flowTrouble, flowIdeas } from "./flow";
import { choiceOf, labelOf } from "./labels";
import { ENDS, holdsStill } from "./links";
import { runMachine } from "./run";
import { BEARING, BEARING_IDS, BELT, CHAIN, STOCK } from "./stock";
import { giveOf, nameOf, through, trouble, turnsOf, wattsOf } from "./train";
import type { BeltId, Better, ChainId, Link, Machine, MachineTest, Msg, StockId } from "./types";

export interface Idea { id: string; text: Msg; machine: Machine; /** The link it changes. */ link?: string }
const MODULES = [0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20];
const nextOf = (list: number[], value: number) => list.find((item) => item > value * 1.001);
const SHAFTS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 17, 20, 25, 30, 40, 50];
const BETTER_STOCK: StockId[] = ["pom", "brass", "steel", "hard"];
const round = (value: number) => Number(value.toPrecision(value >= 100 ? 3 : 2));
const mm = (value: number) => ({ n: value, u: "mm" });

/** Single changes worth trying on one part. */
function linkIdeas(machine: Machine, at: number): Idea[] {
  const link = machine.links[at];
  const name = nameOf(machine, at);
  const list: Idea[] = [];
  const put = (id: string, key: string, vars: Msg["vars"], patch: object) => {
    const next = machine.links.map((item, k) => (k === at ? ({ ...item, ...patch } as Link) : item));
    list.push({ id: `${link.id}${id}`, text: { key: `machine.change.${key}`, vars: { name, ...vars } }, machine: { ...machine, links: next }, link: link.id });
  };
  const stock = (of: StockId, choices: StockId[]) => { for (const next of choices) if (STOCK[next].long > STOCK[of].long) put(`of${next}`, "of", { of: { key: `machine.stock.${next}` } }, { of: next }); };
  switch (link.kind) {
    case "gears": case "rack": {
      for (const by of [1.5, 2, 3]) put(`wide${by}`, "width", { to: mm(round(link.width * by)) }, { width: round(link.width * by) });
      const size = nextOf(MODULES, link.module);
      if (size) { put("module", "module", { to: mm(size) }, { module: size }); const more = nextOf(MODULES, size); if (more) put("module2", "module", { to: mm(more) }, { module: more }); }
      if (link.z1 < 12 || (link.kind === "gears" && link.z2 < 12)) {
        const by = 13 / Math.min(link.z1, link.kind === "gears" ? link.z2 : link.z1);
        const teeth = { z1: Math.round(link.z1 * by), ...(link.kind === "gears" ? { z2: Math.round(link.z2 * by) } : {}) };
        put("teeth", "teeth", { z: Math.min(...Object.values(teeth)) }, teeth);
      }
      stock(link.of, BETTER_STOCK);
      break;
    }
    case "worm":
      if (!link.oiled) put("oil", "oil", {}, { oiled: true });
      for (const by of [1.5, 2]) put(`wide${by}`, "width", { to: mm(round(link.width * by)) }, { width: round(link.width * by) });
      { const size = nextOf(MODULES, link.module); if (size) put("module", "module", { to: mm(size) }, { module: size, dia: round((link.dia * size) / link.module) }); }
      if (link.starts < 4 && link.z2 <= 100) put("starts", "starts", { n: link.starts * 2, z: link.z2 * 2 }, { starts: link.starts * 2, z2: link.z2 * 2 });
      stock(link.of, ["pom", "brass", "steel"]);
      break;
    case "belt": {
      for (const by of [1.5, 2, 3]) put(`wide${by}`, "width", { to: mm(Math.round(link.width * by)) }, { width: Math.round(link.width * by) });
      const types = Object.keys(BELT) as BeltId[];
      const type = types[types.indexOf(link.type) + 1];
      if (type) put("type", "type", { to: { key: `machine.belt.${type}` } }, { type, centre: Math.max(link.centre, Math.ceil(((link.z1 + link.z2) * BELT[type].pitch) / Math.PI / 2 + 10)) });
      put("wheels", "wheels", { z1: Math.round(link.z1 * 1.5), z2: Math.round(link.z2 * 1.5) }, { z1: Math.round(link.z1 * 1.5), z2: Math.round(link.z2 * 1.5) });
      put("apart", "apart", { to: mm(Math.ceil(((link.z1 + link.z2) * BELT[link.type].pitch) / Math.PI)) }, { centre: Math.ceil(((link.z1 + link.z2) * BELT[link.type].pitch) / Math.PI) });
      break;
    }
    case "chain": {
      const types = Object.keys(CHAIN) as ChainId[];
      const type = types[types.indexOf(link.type) + 1];
      if (type) put("type", "type", { to: { key: `machine.chain.${type}` } }, { type, centre: Math.max(link.centre, Math.ceil(((link.z1 + link.z2) * CHAIN[type].pitch) / Math.PI / 2 + 40)) });
      put("wheels", "wheels", { z1: Math.round(link.z1 * 1.5), z2: Math.round(link.z2 * 1.5) }, { z1: Math.round(link.z1 * 1.5), z2: Math.round(link.z2 * 1.5) });
      put("apart", "apart", { to: mm(Math.ceil(((link.z1 + link.z2) * CHAIN[link.type].pitch) / Math.PI + 20)) }, { centre: Math.ceil(((link.z1 + link.z2) * CHAIN[link.type].pitch) / Math.PI + 20) });
      break;
    }
    case "shaft": {
      const fits = (dia: number) => BEARING_IDS.find((id) => id !== "none" && id !== "plain" && BEARING[id].bore === dia);
      let dia = link.dia;
      for (let k = 0; k < 4; k += 1) {
        const next = nextOf(SHAFTS, dia);
        if (!next) break;
        dia = next;
        const bearing = link.bearing === "none" || link.bearing === "plain" ? link.bearing : fits(dia);
        if (bearing) put(`dia${dia}`, "dia", { to: mm(dia) }, { dia, bearing });
      }
      const own = fits(link.dia);
      if (own && own !== link.bearing) put("bearing", "bearing", { to: own }, { bearing: own });
      if (link.out > 0) put("out", "out", { to: mm(round(link.out / 2)) }, { out: round(link.out / 2) });
      put("long", "long", { to: mm(round(link.long / 2)) }, { long: round(link.long / 2) });
      if (link.bore) put("bore", "full", {}, { bore: 0 });
      stock(link.of, ["steel", "hard"]);
      break;
    }
    case "limiter": {
      const need = through(machine)[at];
      if (need.turns && need.torque) put("slips", "slips", { to: { n: round(need.torque * 2), u: "N·m" } }, { slips: round(need.torque * 2) });
      break;
    }
    case "screw":
      if (!link.oiled && !link.balls) put("oil", "oil", {}, { oiled: true });
      for (const by of [1.25, 1.5, 2]) put(`dia${by}`, "dia", { to: mm(Math.round(link.dia * by)) }, { dia: Math.round(link.dia * by) });
      for (const by of [0.5, 2]) put(`lead${by}`, "lead", { to: mm(round(link.lead * by)) }, { lead: round(link.lead * by) });
      if (link.nut === "pom") put("nut", "nut", {}, { nut: "brass" });
      if (!link.balls) put("balls", "balls", {}, { balls: true });
      break;
    case "drum": case "tackle":
      for (const by of [1.5, 2]) put(`rope${by}`, "rope", { to: mm(round(link.rope * by)) }, { rope: round(link.rope * by) });
      if (link.line !== "steel") put("line", "line", { to: { key: "machine.rope.dyneema" } }, { line: "dyneema" });
      if (link.kind === "drum") for (const by of [0.5, 0.75, 1.5, 2]) put(`drum${by}`, "drum", { to: mm(round(link.dia * by)) }, { dia: round(link.dia * by) });
      if (link.kind === "tackle" && link.lines < 6) put("lines", "lines", { n: link.lines + 1 }, { lines: link.lines + 1 });
      break;
    case "wheel":
      if (link.grip !== "good") put("grip", "grip", {}, { grip: "good" });
      for (const by of [1.5, 2]) put(`kg${by}`, "kg", { to: { n: round(link.kg * by) * 1000, u: "g" } }, { kg: round(link.kg * by) });
      for (const by of [0.5, 0.75]) put(`wheel${by}`, "drum", { to: mm(round(link.dia * by)) }, { dia: round(link.dia * by) });
      break;
    case "crank": case "arm": case "lever":
      for (const by of [1.25, 1.5, 2]) put(`tall${by}`, "tall", { to: mm(round(link.tall * by)) }, { tall: round(link.tall * by) });
      put("wide", "wide", { to: mm(round(link.wide * 1.5)) }, { wide: round(link.wide * 1.5) });
      if (link.kind === "crank") {
        put("rod", "rod", { to: mm(round(link.arm * 3)) }, { rod: round(link.arm * 3) });
        if (machine.work.kind !== "turn" && machine.work.travel > 2 * link.arm) put("arm", "arm", { to: mm(round(machine.work.travel / 2 + 0.5)) }, { arm: round(machine.work.travel / 2 + 0.5), rod: Math.max(link.rod, round(machine.work.travel * 1.5)) });
      }
      if (link.kind === "lever") put("near", "near", { to: mm(round(link.near * 1.5)) }, { near: round(link.near * 1.5) });
      stock(link.of, ["aluminium", "steel", "hard"]);
      break;
  }
  return list;
}
/** Changes for the way the whole machine is geared, and for the source. */
function wholeIdeas(machine: Machine, test: MachineTest): Idea[] {
  const { source, links } = machine;
  const list: Idea[] = [];
  const need = through(machine)[0];
  const add = (id: string, key: string, vars: Msg["vars"], patch: Partial<Machine>, link?: string) => list.push({ id, text: { key: `machine.change.${key}`, vars }, machine: { ...machine, ...patch }, link });
  if (test === "jam") {
    const at = links.findIndex((link) => link.kind === "limiter");
    const spot = links.findIndex((link) => ENDS[link.kind][0] === "turns");
    if (at < 0 && spot >= 0 && links.length < 16) {
      const here = through(machine)[spot];
      for (const by of [1.5, 2]) if (here.turns && here.torque) {
        const slips = round(here.torque * by);
        add(`limiter${by}`, "limiter", { slips: { n: slips, u: "N·m" }, name: nameOf(machine, spot) }, { links: [...links.slice(0, spot), { id: newId(), kind: "limiter", slips }, ...links.slice(spot)] });
      }
    }
    return list;
  }
  if (turnsOf(source) && need.turns) {
    // Gears change how the source works: fewer turns out for more torque, or the other way round.
    const spin = links.findIndex((link) => ["gears", "belt", "chain"].includes(link.kind));
    for (const by of [0.4, 0.5, 0.67, 0.8, 1.25, 1.5, 2, 3, 4]) {
      if (spin >= 0) {
        const link = links[spin] as Extract<Link, { kind: "gears" | "belt" | "chain" }>;
        const z2 = Math.round(link.z2 * by);
        const patch = link.kind === "belt" ? { centre: Math.max(link.centre, Math.ceil((link.z1 + z2) * BELT[link.type].pitch / Math.PI / 2 + 10)) } : link.kind === "chain" ? { centre: Math.max(link.centre, Math.ceil((link.z1 + z2) * CHAIN[link.type].pitch / Math.PI / 2 + 40)) } : {};
        if (z2 >= 12 && z2 <= 200) add(`ratio${by}`, "ratio", { name: nameOf(machine, spin), z: z2 }, { links: links.map((item, k) => (k === spin ? ({ ...link, z2, ...patch } as Link) : item)) }, link.id);
      }
    }
    // One more pair of gears, sized for where the source gives the most power.
    const points = giveOf(source);
    const best = points.reduce((top, point) => (point[0] * (point[2] ?? point[1]) > top[0] * (top[2] ?? top[1]) ? point : top), points[0]);
    if (best && need.rpm > 0 && links.length < 16) {
      for (const by of [1, 0.7]) {
        const ratio = (best[0] * by) / need.rpm;
        if (ratio < 1.3) continue;
        const z1 = 15;
        const z2 = Math.min(90, Math.round(z1 * ratio));
        const force = (need.torque * 2000) / z2;
        const size = MODULES.find((m) => force / m / (8 * m * 0.3 * 190) < 0.5) ?? 5;
        add(`pair${by}`, "pair", { z1, z2 }, { links: [{ id: newId(), kind: "gears", z1, z2, module: size, width: round(8 * size), of: "steel" }, ...links] });
      }
    }
  }
  if (source.kind === "sheet") for (const by of [1.5, 2, 3]) add(`motor${by}`, "motor", { stall: { n: round(source.stall * by), u: "N·m" }, hold: { n: round(source.hold * by), u: "N·m" } }, { source: { ...source, stall: round(source.stall * by), hold: round(source.hold * by) } });
  if (source.kind === "cylinder") for (const by of [1.25, 1.6, 2]) add(`bore${by}`, "bore", { to: mm(round(source.bore * by)) }, { source: { ...source, bore: round(source.bore * by), flow: round(source.flow * by * by) } });
  if (source.kind === "crank") for (const by of [1.5, 2]) add(`handle${by}`, "handle", { to: mm(Math.min(400, round(source.handle * by))) }, { source: { ...source, handle: Math.min(400, round(source.handle * by)) } });
  if (source.kind === "spring") for (const by of [1.5, 2, 3]) add(`rate${by}`, "rate", { to: { n: round(source.rate * by), u: "N/mm" } }, { source: { ...source, rate: round(source.rate * by) } });
  if (source.kind === "weight") for (const by of [1.5, 2]) add(`sink${by}`, "sink", { to: { n: round(source.kg * by) * 1000, u: "g" } }, { source: { ...source, kg: round(source.kg * by) } });
  return list;
}

/** The same in every size and choice. A mix is only ever passed along. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const [one, two] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(one), ...Object.keys(two)])].every((key) => key === "mix" || same(one[key], two[key]));
}
const stays = (machine: Machine) => machine.links.some(holdsStill);
/** Only what the page itself allows, what changes something, and what does not quietly let a load sink that stayed up before. */
const fair = (from: Machine) => (idea: Idea): boolean =>
  same(cleanMachine(idea.machine), idea.machine) && !same(idea.machine, from) &&
  (from.kind === "flows" || from.work.kind !== "lift" || !stays(from) || stays(idea.machine) || idea.text.key === "machine.change.balls");

const centreOf = (machine: Machine, id?: string) => { const link = machine.links.find((item) => item.id === id); return link && "centre" in link ? link.centre : undefined; };
/** Other wheels or another belt may need more room between them. That is a change too, so it is told. */
function moved(from: Machine, { text, machine, link }: Idea): Msg[] | undefined {
  const centre = centreOf(machine, link);
  if (centre === undefined || centre === centreOf(from, link) || text.key === "machine.change.apart") return undefined;
  return [{ key: "machine.change.apart", vars: { name: nameOf(machine, machine.links.findIndex((item) => item.id === link)), to: mm(centre) } }];
}
/** Sizes that only follow another one. */
const SIDE = new Set(["flow", "rod", "width", "bearing"]);
/** Sizes that change along with the one the words name, such as the second wheel or the rod of a crank. */
function along(from: Machine, to: Machine, texts: Msg[]): Msg[] {
  // Every value told accounts for one changed size: a flow of 25 is not told by a bore of 25.
  const named = new Map<unknown, number>();
  for (const value of texts.flatMap(({ vars }) => Object.values(vars ?? {}).map((value) => (typeof value === "object" && "n" in value ? value.n : typeof value === "object" ? value.key.split(".").at(-1) : value)))) named.set(value, (named.get(value) ?? 0) + 1);
  const isTold = (value: unknown) => { const left = named.get(value) ?? 0; if (left) named.set(value, left - 1); return left > 0; };
  const out: Msg[] = [];
  const word = (label: (value: string) => string, value: unknown): Msg | string | number => (typeof value === "boolean" ? { key: value ? "ui.yes" : "ui.no" } : typeof value === "string" ? (value in BEARING && value !== "none" && value !== "plain" ? value : { key: label(value) }) : (value as number));
  const compare = (was: object, now: object, label: (key: string) => string, choice: (key: string, value: string) => string, name?: Msg) => {
    for (const [key, value] of Object.entries(now).sort(([a], [b]) => Number(SIDE.has(a)) - Number(SIDE.has(b)))) {
      const before = (was as Record<string, unknown>)[key];
      if (key === "id" || key === "kind" || key === "centre" || value === before || (typeof value === "object") || before === undefined) continue;
      if (typeof value === "boolean" || isTold(value) || (typeof value === "number" && isTold(value * 1000))) continue;
      out.push({ key: name ? "machine.change.alsoOf" : "machine.change.also", vars: { ...(name ? { name } : {}), what: { key: label(key) }, from: word((one) => choice(key, one), before), to: word((one) => choice(key, one), value) } });
    }
  };
  for (const now of to.links) {
    const was = from.links.find((item) => item.id === now.id);
    if (was && was.kind === now.kind) compare(was, now, (key) => labelOf(now.kind, key).label, (key, value) => choiceOf(now.kind, key, value), nameOf(to, to.links.indexOf(now)));
  }
  if (from.source.kind === to.source.kind) compare(from.source, to.source, (key) => `machine.s.${key}`, (_, value) => value);
  if (to.kind === "flows") compare(from.flow, to.flow, (key) => `machine.flow.f.${key}`, (_, value) => value);
  return out;
}
/** Several changes, told as what has to be different in the end: one of them may have changed what another one set. */
function told(from: Machine, to: Machine, taken: Idea[]): Msg[] {
  const TEETH = ["machine.change.ratio", "machine.change.wheels", "machine.change.teeth"];
  const out: Msg[] = [];
  const done = new Set<string>();
  // What is put in first comes first, as the rest is counted from there.
  for (const { link: id, text } of [...taken.filter((idea) => !idea.link), ...taken.filter((idea) => idea.link)]) {
    const at = to.links.findIndex((item) => item.id === id);
    if (!id || at < 0) { out.push(text); continue; }
    const [link, name] = [to.links[at], nameOf(to, at)];
    const teeth = TEETH.includes(text.key) && taken.filter((idea) => idea.link === id && TEETH.includes(idea.text.key)).length > 1;
    const step: Msg = teeth && "z1" in link && "z2" in link ? { key: "machine.change.both", vars: { name, z1: link.z1, z2: link.z2 } }
      : text.key === "machine.change.apart" ? { ...text, vars: { name, to: mm(centreOf(to, id)!) } } : { ...text, vars: { ...text.vars, name } };
    if (!done.has(id + step.key)) out.push(step);
    done.add(id + step.key);
  }
  for (const id of new Set(taken.map((idea) => idea.link))) if (id && !done.has(`${id}machine.change.apart`)) out.push(...(moved(from, { id, text: { key: "" }, machine: to, link: id }) ?? []));
  return out;
}

type Judge = (machine: Machine) => { score: number; worst: number; passes: boolean };
/** Changes that were tried and helped, best first. Several small ones are put together when one is not enough. */
export function better(machine: Machine, test: MachineTest): Better[] {
  const flows = machine.kind === "flows";
  if (test === "most") return [];
  const plain = (of: MachineTest): Judge => (flows ? (item) => flowTrouble(item, of) : (item) => trouble(item, of));
  // What makes it hold when it is stuck may not cost it its job, and may not make worse what already went wrong there.
  const works: Judge = flows ? (item) => flowTrouble(item, "works") : plain("job");
  const [was, held] = [works(machine), plain("jam")(machine)];
  const judge: Judge = test === "job" ? plain("job") : (item) => { const now = works(item); return (was.passes ? now.passes : now.score <= was.score * (1 + 1e-9)) ? plain("jam")(item) : { score: 1e9, worst: 99, passes: false }; };
  // And no help with the job may put a pressure on a tank or a hose that it does not hold.
  const safe = (item: Machine) => test !== "job" || !flows || ((now) => now.passes || (now.worst <= held.worst * (1 + 1e-9) && now.score <= held.score * (1 + 1e-9)))(flowTrouble(item, "jam"));
  const ideas = (item: Machine): Idea[] => (flows ? flowIdeas(item) : [...item.links.flatMap((_, k) => linkIdeas(item, k)), ...wholeIdeas(item, test)]).filter(fair(item));
  const start = judge(machine);
  if (start.score <= 0 || start.score >= 1e9) return [];
  const tried = ideas(machine).map((idea) => ({ idea, now: judge(idea.machine) })).filter(({ idea, now }) => now.score < start.score * 0.97 && safe(idea.machine));
  tried.sort((a, b) => Number(b.now.passes) - Number(a.now.passes) || a.now.score - b.now.score);
  const seen = new Set<string>();
  const out: Better[] = [];
  for (const { idea, now } of tried) {
    // One of each sort is enough: the smallest that passes would do, and those come with the least change first.
    const sort = `${idea.text.key}${JSON.stringify(idea.text.vars?.name ?? "")}`;
    if (seen.has(sort)) continue;
    seen.add(sort);
    out.push({ id: idea.id, text: idea.text, ...((steps) => (steps.length ? { steps } : {}))([...(moved(machine, idea) ?? []), ...along(machine, idea.machine, [idea.text])]), machine: idea.machine, before: start.worst, after: now.worst, passes: now.passes });
    if (out.length >= 4) break;
  }
  if (!out.some((item) => item.passes) && !start.passes) {
    // The same size changed twice is one change: the last value counts.
    const taken = new Map<string, Idea>();
    let now = machine;
    let score = start;
    for (let k = 0; k < 10 && !score.passes; k += 1) {
      const next = ideas(now).filter((idea) => idea.text.key !== "machine.change.balls" || machine.work.kind !== "lift").map((idea) => ({ idea, at: judge(idea.machine) })).reduce<{ idea: Idea; at: ReturnType<Judge> } | null>((best, item) => (!best || item.at.score < best.at.score ? item : best), null);
      if (!next || next.at.score >= score.score * 0.995) break;
      taken.set(`${next.idea.link ?? (next.idea.machine.links.length > now.links.length ? next.idea.id : "")}${next.idea.text.key}`, next.idea);
      [now, score] = [next.idea.machine, next.at];
    }
    const said = told(machine, now, [...taken.values()]);
    const steps = [...said, ...along(machine, now, said)];
    if (steps.length > 1 && safe(now)) out.unshift({ id: "all", text: { key: score.passes ? "machine.change.all" : "machine.change.some", vars: { n: steps.length } }, steps, machine: now, before: start.worst, after: score.worst, passes: score.passes });
  }
  // What is said of a change is what the test itself then says: a warning is "close", not "does the job".
  // And a change that leaves the worst share worse than it was is no help, whatever else it mends.
  return out.flatMap((item): Better[] => {
    const verdict = runMachine(item.machine, test).verdict;
    if (verdict !== "pass" && item.after > item.before * (1 + 1e-9)) return [];
    return [{ ...item, passes: verdict === "pass", ...(verdict === "warn" ? { close: true } : {}), ...(item.id === "all" ? { text: { ...item.text, key: verdict === "fail" ? "machine.change.some" : "machine.change.all" } } : {}) }];
  });
}
export const powerIn = (machine: Machine) => wattsOf(through(machine)[0]);
