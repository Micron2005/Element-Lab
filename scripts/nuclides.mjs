// Makes src/lib/nuclides.data.ts from the NUBASE2020 table (F.G. Kondev and others, Chin. Phys. C45, 030001, 2021).
// node scripts/nuclides.mjs nubase_4.mas20.txt   (https://www-nds.iaea.org/amdc/ame2020/nubase_4.mas20.txt)
import { readFileSync, writeFileSync } from "node:fs";

const MODES = { "B-": "b", "B+": "e", EC: "e", "e+": "e", "EC+B+": "e", A: "a", SF: "f", n: "n", "2n": "N", "3n": "N", p: "p", "2p": "P", "3p": "P", "2B-": "d", "2B+": "D" };
const kinds = new Map();
for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
  // Only the ground state of each kind: the fourth digit is 0.
  if (line.startsWith("#") || line[7] !== "0") continue;
  const [a, z] = [Number(line.slice(0, 3)), Number(line.slice(4, 7))];
  const mass = line.slice(18, 31).trim();
  const time = line.slice(69, 78).trim();
  const unit = line.slice(78, 80).trim();
  if (!mass) continue;
  const seen = [];
  const maybe = [];
  for (const item of line.slice(119).split(";")) {
    const [, name, sign, share] = /^\s*([^=~<>? ]+)\s*([=~<>?]?)\s*([\d.]*)/.exec(item) ?? [];
    const mode = MODES[name];
    if (!mode) continue;
    if (sign === "?") maybe.push(mode);
    else if (sign !== "<" && Number(share) >= 1) seen.push([mode, Number(share)]);
  }
  let modes = [...new Set((seen.length ? seen.sort((x, y) => y[1] - x[1]).map(([mode]) => mode) : maybe))].join("");
  // Two electrons at once is what was measured here; one at a time never was.
  if (a === 48 && z === 20) modes = "d";
  const guessed = /[#<>~]/.test(time) ? "~" : "";
  const lasts = time === "stbl" ? "*" : time === "p-unst" ? "0" : time ? `${guessed}${time.replace(/[#<>~]/g, "").replace(/\.0$/, "")}${unit}` : "";
  if (!kinds.has(z)) kinds.set(z, new Map());
  kinds.get(z).set(a - z, `${Math.round(Number(mass.replace("#", "")))}${mass.includes("#") ? "~" : ""},${lasts},${time === "stbl" ? "" : modes}`);
}
const rows = [];
for (let z = 0; z <= Math.max(...kinds.keys()); z += 1) {
  const own = kinds.get(z) ?? new Map();
  const [from, to] = [Math.min(...own.keys()), Math.max(...own.keys())];
  rows.push([from, ...Array.from({ length: to - from + 1 }, (_, k) => own.get(from + k) ?? "")].join(";"));
}
writeFileSync(new URL("../src/lib/nuclides.data.ts", import.meta.url), `/**
 * Every nucleus that was made or is well estimated: NUBASE2020, F.G. Kondev and others, Chin. Phys. C45, 030001 (2021). Made by scripts/nuclides.mjs.
 * One row for each number of protons, from 0. First the fewest neutrons, then one entry for each neutron more: mass excess in keV (~ estimated),
 * half-life (* stable, 0 falls apart at once, ~ estimated from its neighbours), and how it decays, the usual way first.
 */
export const NUCLIDE_ROWS: readonly string[] = ${JSON.stringify(rows, null, 1)};
`);
