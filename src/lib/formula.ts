import { byId, CureMechanism, Hazard, Ingredient, localizeIngredient } from "./ingredients";
import { DEFAULT_LOCALE, tr, type Locale, type MessageKey } from "./i18n";
import { SALT_PER_ALGINATE, SETS_FROM, saltHoldsAlginate } from "./bench/amounts";
import { DEFAULT_CONDITIONS } from "./bench/conditions";
import type { Forming, RunResult, WhyUndissolved } from "./bench/types";
import { requiresSolutionSolvent, simulate, SOLVENT_LEAST_PCT } from "./bench/simulate";
import { fmtTime } from "./bench/time";

export interface Part {
  id: string;
  pct: number;
}

export interface Check {
  level: "good" | "warn" | "bad";
  text: string;
}

export interface FormulaResult {
  solidsPct: number;
  /** For a strand that has dried right through. */
  tensileMPa: number;
  /** About how strong it is while the water is still in it, when it is mostly water. */
  wetMPa?: number;
  elongationPct: number;
  tack: number;
  toughnessMJm3: number;
  cure: CureMechanism[];
  cureSeconds: number;
  wetToxicity: Hazard;
  curedToxicity: Hazard;
  skin: Hazard;
  edible: boolean;
  water: "dissolves" | "swells" | "resists";
  dissolveTime: string;
  biodegradable: boolean;
  costPerKg: number;
  densityCured: number;
  environment: string[];
  checks: Check[];
}

export const HAZARD_LABEL_KEYS: Record<Hazard, MessageKey> = {
  0: "formula.hazard.safe",
  1: "formula.hazard.mild",
  2: "formula.hazard.harmful",
  3: "formula.hazard.toxic",
};
const CURE_KEYS: Record<CureMechanism, Parameters<typeof tr>[1]> = {
  evaporation: "formula.cure.evaporation",
  "ionic-bath": "formula.cure.ionicBath",
  moisture: "formula.cure.moisture",
  anionic: "formula.cure.anionic",
  shear: "formula.cure.shear",
  cooling: "formula.cure.cooling",
  covalent: "formula.cure.covalent",
  none: "formula.cure.none",
};
export const WATER_LABEL_KEYS: Record<FormulaResult["water"], MessageKey> = {
  dissolves: "formula.water.dissolves",
  swells: "formula.water.swells",
  resists: "formula.water.resists",
};

export const hazardWord = (h: Hazard, locale: Locale = DEFAULT_LOCALE) =>
  tr(locale, HAZARD_LABEL_KEYS[h]);
export const cureLabel = (cure: CureMechanism, locale: Locale = DEFAULT_LOCALE) =>
  tr(locale, CURE_KEYS[cure]);
export const waterLabel = (water: FormulaResult["water"], locale: Locale = DEFAULT_LOCALE) =>
  tr(locale, WATER_LABEL_KEYS[water]);

function ingredientName(ingredient: Ingredient, locale: Locale): string {
  return localizeIngredient(ingredient, locale).name;
}

function normalize(parts: Part[]) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.pct), 0) || 1;
  return parts
    .filter((p) => byId[p.id] && p.pct > 0)
    .map((p) => ({ ing: byId[p.id] as Ingredient, w: p.pct / total }));
}

/** What the Bench makes of this mix, with nothing changed from the way the Bench starts. */
export function onBench(parts: Part[], locale: Locale = DEFAULT_LOCALE, forming: Forming = DEFAULT_CONDITIONS.forming): RunResult {
  const known = parts.filter((part) => byId[part.id] && part.pct > 0).map(({ id, pct }) => ({ id, pct }));
  return simulate({ parts: known, conditions: { ...DEFAULT_CONDITIONS, forming } }, locale);
}

export interface SolventLine {
  id: string;
  /** Dry nylon can still be melted, so it holds; everything else here holds nothing. */
  melts: boolean;
  text: string;
}

/**
 * The lines on what lies undissolved in the mix. Which parts do is the Bench's answer for the same mix,
 * left as the Bench starts it; this page only chooses the words.
 */
export function solventLines(parts: Part[], locale: Locale = DEFAULT_LOCALE, run: RunResult = onBench(parts, locale)): SolventLine[] {
  const liquid = parts.some((part) => byId[part.id]?.role === "solvent" && part.pct > 0);
  const name = (id: string) => ingredientName(byId[id], locale);
  const keys: Record<WhyUndissolved, MessageKey> = {
    noLiquid: liquid ? "formula.check.polymerSolvent" : "formula.check.solidSolvent",
    tooLittle: "formula.check.solventLittle",
    notSour: "formula.check.needsAcid",
    tooSour: "formula.check.tooSour",
  };
  return (run.undissolved ?? []).map(({ id, why }) => {
    // With no liquid in the mix, what the Bench can melt is not lost: it says so once "Heat cure" is chosen there.
    const melts = !liquid && why === "noLiquid" && !requiresSolutionSolvent(id, "heat-cure");
    const solvents = (byId[id].dissolvesIn ?? []).map(name).join(` ${tr(locale, "formula.list.or")} `);
    return {
      id,
      melts,
      text: melts
        ? tr(locale, "formula.check.meltOnly", { name: name(id), solvents, bench: tr(locale, "bench.title"), forming: tr(locale, "bench.model.compare.forming.heatCure") })
        : tr(locale, keys[why], { name: name(id), solvents, percent: SOLVENT_LEAST_PCT }),
    };
  });
}

export function analyze(parts: Part[], locale: Locale = DEFAULT_LOCALE): FormulaResult {
  const items = normalize(parts);
  const checks: Check[] = [];
  const solids = items.filter((i) => i.ing.role !== "solvent");
  const solvents = items.filter((i) => i.ing.role === "solvent");
  const solidW = solids.reduce((s, i) => s + i.w, 0);
  const share = (i: { w: number }) => (solidW ? i.w / solidW : 0);

  const everyPolymer = solids.filter((i) => i.ing.tensileMPa !== undefined && i.ing.role !== "filler");
  // What stays as dry grains holds nothing together. Nylon can also be melted, but not in a liquid that does not dissolve it.
  const run = onBench(parts, locale);
  const lying = solventLines(parts, locale, run);
  const loose = (i: { ing: Ingredient }) => lying.some((line) => line.id === i.ing.id && !line.melts);
  // Where the grains outweigh what could hold them, the Bench makes clumps of it all, and then nothing here holds either.
  const lumps = run.product === "clumps" && lying.some((line) => !line.melts);
  const polymers = lumps ? [] : everyPolymer.filter((i) => !loose(i));
  const polyW = polymers.reduce((s, i) => s + share(i), 0);
  let tensile = polyW
    ? polymers.reduce((s, i) => s + share(i) * (i.ing.tensileMPa ?? 0), 0) / polyW
    : 0;
  let elong = polyW
    ? polymers.reduce((s, i) => s + share(i) * (i.ing.elongationPct ?? 0), 0) / polyW
    : 0;

  if (!everyPolymer.length) {
    checks.push({ level: "bad", text: tr(locale, "formula.check.noPolymer") });
  }

  // Immiscible polymer blends lose strength at the interfaces.
  if (polymers.length > 1) {
    const top = Math.max(...polymers.map(share)) / (polyW || 1);
    if (top < 0.8) {
      tensile *= 0.75;
      checks.push({ level: "warn", text: tr(locale, "formula.check.blend") });
    }
  }

  // Plasticizers trade strength for stretch.
  const plast = solids.filter((i) => i.ing.role === "plasticizer").reduce((s, i) => s + share(i), 0);
  if (plast > 0) {
    tensile *= Math.max(0.15, 1 - 1.8 * plast);
    elong *= 1 + 4 * plast;
    if (plast > 0.35) checks.push({ level: "warn", text: tr(locale, "formula.check.plasticizer") });
  }

  // Fillers reinforce at low loading, embrittle when they clump.
  for (const f of solids.filter((i) => i.ing.role === "filler")) {
    const s = share(f);
    const limit = f.ing.id === "graphene-oxide" ? 0.03 : 0.1;
    const eff = Math.min(s, limit);
    tensile *= 1 + eff * ((f.ing.tensileMPa ?? 0) / Math.max(tensile, 1)) * 0.15;
    if (s > limit) {
      tensile *= Math.max(0.5, 1 - (s - limit) * 3);
      elong *= 0.6;
      checks.push({
        level: "warn",
        text: tr(locale, "formula.check.filler", {
          name: ingredientName(f.ing, locale),
          limit: limit * 100,
        }),
      });
    } else {
      elong *= 1 - s * 2;
    }
  }

  // Crosslinkers: only help if they match a polymer present.
  const presentIds = new Set(items.map((i) => i.ing.id));
  // A salt holds alginate only from the amount the Bench asks for. Below it the alginate dissolves as if there were none.
  const amount = (wanted: (ing: Ingredient) => boolean | undefined) => parts.reduce((sum, part) => sum + (part.pct > 0 && byId[part.id] && wanted(byId[part.id]) ? part.pct : 0), 0);
  const saltEnough = saltHoldsAlginate(amount((ing) => ing.role === "crosslinker" && ing.crosslinks?.includes("alginate")), amount((ing) => ing.id === "alginate"));
  const links = (linker: Ingredient, id: string) => Boolean(linker.crosslinks?.includes(id)) && presentIds.has(id) && (id !== "alginate" || linker.role !== "crosslinker" || saltEnough);
  for (const c of items.filter((i) => i.ing.crosslinks)) {
    const matches = c.ing.crosslinks!.filter((id) => presentIds.has(id));
    if (matches.length && !matches.some((id) => links(c.ing, id))) {
      checks.push({
        level: "warn",
        text: tr(locale, "formula.check.crosslinkTooLittle", {
          name: ingredientName(c.ing, locale),
          polymer: matches.map((id) => ingredientName(byId[id] as Ingredient, locale)).join(", "),
          grams: Number((100 * SALT_PER_ALGINATE * SETS_FROM).toPrecision(2)),
        }),
      });
      continue;
    }
    if (!matches.length) {
      checks.push({
        level: "warn",
        text: tr(locale, "formula.check.crosslinkNoMatch", {
          name: ingredientName(c.ing, locale),
          worksOn: c.ing.crosslinks!.map((id) => {
            const ingredient = byId[id];
            return ingredient ? ingredientName(ingredient, locale) : id;
          }).join(", "),
        }),
      });
      continue;
    }
    const s = share(c);
    if (c.ing.role === "crosslinker") {
      // Below half a percent there are not enough links to go around, so the effect fades out with the amount.
      const enough = Math.min(1, s / 0.005);
      tensile *= s > 0.08 ? 1.1 : 1 + 0.35 * enough;
      elong *= s > 0.08 ? 0.5 : 1 - 0.25 * enough;
      if (s > 0.08) checks.push({
        level: "warn",
        text: tr(locale, "formula.check.crosslinkTooMuch", { name: ingredientName(c.ing, locale) }),
      });
    } else {
      tensile *= 1.1;
    }
  }

  // Polymer without a matching solvent won't flow out of a nozzle.
  for (const line of lying) checks.push({ level: line.melts ? "warn" : "bad", text: line.text });

  // Solid content controls viscosity: too thin = droplets, too thick = clog.
  if (solvents.length) {
    const percent = (solidW * 100).toFixed(0);
    if (solidW < 0.05) checks.push({ level: "bad", text: tr(locale, "formula.check.solidsWatery", { percent }) });
    else if (solidW > 0.45) checks.push({ level: "warn", text: tr(locale, "formula.check.solidsThick", { percent }) });
    else checks.push({ level: "good", text: tr(locale, "formula.check.solidsSprayable", { percent }) });
  }

  // What water does to it is the Bench's answer for the same mix, left as it is on the bench.
  // The Lab keeps no rule of its own for this, so the two pages cannot say different things.
  const avgWater = run.water;

  const tack = Math.min(10, items.reduce((m, i) => Math.max(m, i.ing.tack * Math.min(1, share(i) * 6 + (i.ing.role === "adhesive" ? 0.4 : 0))), 0));
  if (tack < 4) checks.push({ level: "warn", text: tr(locale, "formula.check.lowTack") });

  // Alginate only sets at once when it meets its salt. Without any it just dries. And water alone does not set at all.
  const ions = items.some((i) => i.ing.role === "crosslinker" && i.ing.cure.includes("ionic-bath") && i.ing.crosslinks?.some((id) => links(i.ing, id)));
  const setting = solidW > 0 ? items : [];
  const cure = Array.from(new Set(setting.flatMap((i) => i.ing.cure).filter((c) => c !== "none" && (c !== "ionic-bath" || ions))));
  let cureSeconds = solidW > 0 ? 3600 : 0;
  if (cure.includes("anionic")) cureSeconds = 10;
  else if (cure.includes("ionic-bath")) cureSeconds = 1;
  else if (cure.includes("shear") && solidW > 0.15) cureSeconds = 2;
  else if (cure.includes("evaporation")) {
    const fast = solvents.some((s) => ["ethanol", "hfip"].includes(s.ing.id));
    cureSeconds = fast ? 20 : 120;
  } else if (cure.includes("moisture")) cureSeconds = 300;
  else if (cure.includes("covalent")) cureSeconds = 600;
  else if (cure.includes("cooling")) cureSeconds = 30;
  if (cureSeconds > 30) checks.push({
    level: "warn",
    text: tr(locale, "formula.check.slowCure", { time: fmtTime(cureSeconds, locale) }),
  });

  const wetToxicity = items.reduce<number>((m, i) => Math.max(m, i.w > 0.001 ? i.ing.toxicity : 0), 0) as Hazard;
  const curedToxicity = items
    .filter((i) => i.ing.role !== "solvent")
    .reduce<number>((m, i) => Math.max(m, i.ing.role === "crosslinker" ? Math.min(i.ing.toxicity, 1) : i.ing.toxicity), 0) as Hazard;
  const skin = items.reduce<number>((m, i) => Math.max(m, i.ing.skin), 0) as Hazard;
  const edible = items.length > 0 && items.every((i) => i.ing.edible);
  if (skin >= 3) checks.push({ level: "bad", text: tr(locale, "formula.check.skin") });
  if (items.some((i) => i.ing.id === "borax")) checks.push({ level: "warn", text: tr(locale, "formula.check.borax") });

  const biodegradable = items.length > 0 && items.every((i) => i.ing.biodegradable);
  // How fast is the Bench's line too, so the two pages do not give two times. What resists gets this page's line on how long it lasts.
  const dissolveTime =
    avgWater !== "resists" ? run.dissolveTime :
    biodegradable ? tr(locale, "formula.waterTime.biodegradable") :
    tr(locale, "formula.waterTime.durable");
  // With no chains in the mix there is nothing to link: the line on the missing polymer says what to do.
  if (avgWater === "dissolves" && everyPolymer.length) {
    // The Bench starts with the mix left to stand. Where pushing it out as a thread changes the answer, say so: that is what this page is about.
    const thread = onBench(parts, locale, "extrude-air").water;
    const linked = items.some((i) => everyPolymer.some((p) => p.ing.water === "dissolves" && links(i.ing, p.ing.id)));
    checks.push({
      level: "warn",
      text: thread !== "dissolves"
        ? tr(locale, "formula.check.waterThread", { bench: tr(locale, "bench.title"), forming: tr(locale, "bench.model.compare.forming.extrudeAir"), water: waterLabel(thread, locale) })
        // A crosslinker is there already: borax lets go in plenty of water, and others need what this mix does not give them.
        : tr(locale, linked ? "formula.check.waterDissolvesLinked" : "formula.check.waterDissolves"),
    });
  }

  const densityCured = solidW
    ? solids.reduce((s, i) => s + share(i) * i.ing.density, 0)
    : 1;
  const costPerKg = items.reduce((s, i) => s + i.w * i.ing.costPerKg, 0);
  const waterPct = items.filter((i) => ["water", "acetic-acid"].includes(i.ing.id)).reduce((s, i) => s + i.w * 100, 0);
  const chains = polyW * solidW;
  // Twice as much polymer in a wet gel makes it about four times as strong. Slime never sets at all.
  const slime = presentIds.has("pva") && presentIds.has("borax");
  const wetMPa = waterPct >= 50 && polymers.length ? Number(Math.min(tensile, (slime ? 0.4 : 8) * chains ** 2).toPrecision(1)) : undefined;
  if (wetMPa !== undefined) checks.push({ level: "warn", text: tr(locale, slime ? "formula.check.slimeWet" : "formula.check.driedOnly", { strength: wetMPa }) });
  const toughnessMJm3 = 0.5 * tensile * (elong / 100);

  const environment: string[] = [];
  if (cure.includes("moisture")) environment.push(tr(locale, "formula.environment.moisture"));
  if (cure.includes("anionic")) environment.push(tr(locale, "formula.environment.anionic"));
  if (cure.includes("evaporation")) environment.push(tr(locale, "formula.environment.evaporation"));
  if (cure.includes("ionic-bath")) environment.push(tr(locale, "formula.environment.ionicBath"));
  if (cure.includes("shear")) environment.push(tr(locale, "formula.environment.shear"));
  if (cure.includes("cooling")) environment.push(tr(locale, "formula.environment.cooling"));
  environment.push(tr(locale, "formula.environment.vacuum"));
  if (solvents.some((s) => s.ing.toxicity >= 2)) environment.push(tr(locale, "formula.environment.toxicSolvent"));

  return {
    solidsPct: solidW * 100,
    tensileMPa: tensile,
    wetMPa,
    elongationPct: elong,
    tack,
    toughnessMJm3,
    cure,
    cureSeconds,
    wetToxicity,
    curedToxicity,
    skin,
    edible,
    water: avgWater,
    dissolveTime,
    biodegradable,
    costPerKg,
    densityCured,
    environment,
    checks,
  };
}

export { fmtTime };

export const PRESETS = [
  {
    nameKey: "formula.preset.slime",
    name: tr(DEFAULT_LOCALE, "formula.preset.slime"),
    parts: [
      { id: "pva", pct: 8 },
      { id: "borax", pct: 0.5 },
      { id: "water", pct: 91.5 },
    ],
  },
  {
    nameKey: "formula.preset.rubber",
    name: tr(DEFAULT_LOCALE, "formula.preset.rubber"),
    parts: [
      { id: "pu", pct: 70 },
      { id: "pib", pct: 25 },
      { id: "cnf", pct: 5 },
    ],
  },
  {
    nameKey: "formula.preset.silkAdhesive",
    name: tr(DEFAULT_LOCALE, "formula.preset.silkAdhesive"),
    parts: [
      { id: "spider-silk", pct: 20 },
      { id: "dopamine", pct: 2 },
      { id: "glycerol", pct: 3 },
      { id: "cnf", pct: 1 },
      { id: "water", pct: 74 },
    ],
  },
  {
    nameKey: "formula.preset.budgetSilk",
    name: tr(DEFAULT_LOCALE, "formula.preset.budgetSilk"),
    parts: [
      { id: "silk-fibroin", pct: 18 },
      { id: "genipin", pct: 0.5 },
      { id: "dopamine", pct: 1.5 },
      { id: "glycerol", pct: 3 },
      { id: "water", pct: 77 },
    ],
  },
] satisfies {
  name: string;
  nameKey:
    | "formula.preset.silkAdhesive"
    | "formula.preset.budgetSilk"
    | "formula.preset.rubber"
    | "formula.preset.slime";
  parts: Part[];
}[];
