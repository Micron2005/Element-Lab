// Makes src/lib/circuit/spice.data.json: the answers of ngspice, a widely trusted circuit simulator, for a set of circuits.
// The tests compare our own engine with them. Run by hand after changing the list: node scripts/spice-check.mjs (needs ngspice).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODELS = `
.model d1n4007 D(IS=7.03n N=1.808 RS=0.034 BV=1000)
.model d1n4148 D(IS=4.35n N=1.906 RS=0.646 BV=100)
.model d1n5819 D(IS=31.7u N=1.373 RS=0.051 BV=40)
.model dz5 D(IS=1e-14 N=1 RS=1)
.model q2222 NPN(IS=1.4e-14 BF=200 BR=4 IKF=0 RB=10 RC=0.5)
.model q3904 NPN(IS=6.7e-15 BF=150 BR=4 RB=10 RC=1.5)
.model q3906 PNP(IS=1.4e-15 BF=150 BR=4 RB=10 RC=2.5)
.model m7000 NMOS(LEVEL=1 VTO=1.8 KP=0.24 RD=4.5 LAMBDA=0)
.model mlogic NMOS(LEVEL=1 VTO=2 KP=31 RD=0.018 LAMBDA=0)
.model mp3401 PMOS(LEVEL=1 VTO=-1.3 KP=21 RD=0.045 LAMBDA=0)
`;
const LED = { red: 2, green: 3.2 };
const led = (colour) => `.model led${colour} D(IS=${0.02 / Math.exp((LED[colour] - 0.02 * 8) / (2 * 0.02585))} N=2 RS=8)`;
const bench = (v, a = "in") => `V1 ${a} s1 DC ${v}\nRs1 s1 0 0.01`;
const ALK = { 1: 1.6, 2: 3.2, 3: 4.8, 4: 6.4 };
const aa = (n) => `V1 in s1 DC ${ALK[n]}\nRs1 s1 0 ${0.15 * n}`;
const B = (volts, more = {}) => ["bench", { volts, most: 10, ...more }];
const R = (ohms) => ["resistor", { ohms, watts: "5" }];

/** name, our parts, our joins, the same circuit for ngspice, when to look, and what to compare: [our reading, theirs]. */
const LIST = [
  ["divider", { b: B(9), r1: R(1000), r2: R(2000) }, ["b.plus r1.1", "r1.2 r2.1", "r2.2 b.minus"], `${bench(9)}\nR1 in a 1000\nR2 a 0 2000`, "op", { "v:r2.1": "v(a)" }],
  ["bridge", { b: B(10), r1: R(100), r2: R(220), r3: R(330), r4: R(470), r5: R(150) }, ["b.plus r1.1 r2.1", "r1.2 r3.1 r5.1", "r2.2 r4.1 r5.2", "r3.2 r4.2 b.minus"], `${bench(10)}\nR1 in a 100\nR2 in b 220\nR3 a 0 330\nR4 b 0 470\nR5 a b 150`, "op", { "v:r3.1": "v(a)", "v:r4.1": "v(b)" }],
  ["three AA into 10 ohm", { b: ["aa", { cells: "3" }], r: R(10) }, ["b.plus r.1", "r.2 b.minus"], `${aa(3)}\nR1 in 0 10`, "op", { "v:r.1": "v(in)" }],
  ["red LED 220", { b: B(5), r: R(220), d: ["led"] }, ["b.plus r.1", "r.2 d.a", "d.k b.minus"], `${bench(5)}\nR1 in a 220\nD1 a 0 ledred\n${led("red")}`, "op", { "v:d.a": "v(a)", "a:d.a": "@d1[id]" }],
  ["green LED 100", { b: B(5), r: R(100), d: ["led", { colour: "green" }] }, ["b.plus r.1", "r.2 d.a", "d.k b.minus"], `${bench(5)}\nR1 in a 100\nD1 a 0 ledgreen\n${led("green")}`, "op", { "v:d.a": "v(a)", "a:d.a": "@d1[id]" }],
  ["two red LEDs in a row", { b: B(9), r: R(330), d: ["led"], e: ["led"] }, ["b.plus r.1", "r.2 d.a", "d.k e.a", "e.k b.minus"], `${bench(9)}\nR1 in a 330\nD1 a b ledred\nD2 b 0 ledred\n${led("red")}`, "op", { "v:d.a": "v(a)", "a:d.a": "@d1[id]" }],
  ["1N4007 at 1 A", { b: B(5), r: R(4), d: ["diode"] }, ["b.plus r.1", "r.2 d.a", "d.k b.minus"], `${bench(5)}\nR1 in a 4\nD1 a 0 d1n4007`, "op", { "v:d.a": "v(a)" }],
  ["1N4148 at 5 mA", { b: B(5), r: R(820), d: ["diode", { model: "1N4148" }] }, ["b.plus r.1", "r.2 d.a", "d.k b.minus"], `${bench(5)}\nR1 in a 820\nD1 a 0 d1n4148`, "op", { "v:d.a": "v(a)" }],
  ["Schottky at 0.5 A", { b: B(3.3), r: R(6), d: ["schottky"] }, ["b.plus r.1", "r.2 d.a", "d.k b.minus"], `${bench(3.3)}\nR1 in a 6\nD1 a 0 d1n5819`, "op", { "v:d.a": "v(a)" }],
  ["diode backwards", { b: B(12), r: R(1000), d: ["diode"] }, ["b.plus r.1", "r.2 d.k", "d.a b.minus"], `${bench(12)}\nR1 in a 1000\nD1 0 a d1n4007`, "op", { "v:d.k": "v(a)" }],
  ["diodes sharing a load", { b: B(5), c: B(4.8), d: ["schottky"], e: ["schottky"], r: R(20) }, ["b.plus d.a", "c.plus e.a", "d.k e.k r.1", "r.2 b.minus c.minus"], `${bench(5)}\nV2 in2 s2 4.8\nRs2 s2 0 0.01\nD1 in a d1n5819\nD2 in2 a d1n5819\nR1 a 0 20`, "op", { "v:r.1": "v(a)" }],
  ["NPN as a switch", { b: B(5), r1: R(1000), r2: R(100), q: ["npn"] }, ["b.plus r1.1 r2.1", "r1.2 q.b", "r2.2 q.c", "q.e b.minus"], `${bench(5)}\nR1 in b 1000\nR2 in c 100\nQ1 c b 0 q2222`, "op", { "v:q.b": "v(b)", "a:q.c": "@q1[ic]", "v:q.c": "v(c)" }],
  ["NPN following", { b: B(9), r1: R(10000), r2: R(10000), r3: R(1000), q: ["npn", { model: "2N3904" }] }, ["b.plus r1.1 q.c", "r1.2 r2.1 q.b", "q.e r3.1", "r2.2 r3.2 b.minus"], `${bench(9)}\nR1 in b 10000\nR2 b 0 10000\nR3 e 0 1000\nQ1 in b e q3904`, "op", { "v:q.e": "v(e)" }],
  ["NPN amplifier", { b: B(12), r1: R(47000), r2: R(10000), rc: R(2200), re: R(1000), q: ["npn", { model: "2N3904" }] }, ["b.plus r1.1 rc.1", "r1.2 r2.1 q.b", "rc.2 q.c", "q.e re.1", "r2.2 re.2 b.minus"], `${bench(12)}\nR1 in b 47000\nR2 b 0 10000\nRC in c 2200\nRE e 0 1000\nQ1 c b e q3904`, "op", { "v:q.c": "v(c)", "v:q.e": "v(e)" }],
  ["PNP as a high switch", { b: B(5), r1: R(4700), r2: R(470), q: ["pnp", { model: "2N3906" }] }, ["b.plus q.e", "q.b r1.1", "q.c r2.1", "r1.2 r2.2 b.minus"], `${bench(5)}\nR1 b 0 4700\nR2 c 0 470\nQ1 c b in q3906`, "op", { "v:q.b": "v(b)", "v:q.c": "v(c)" }],
  ["2N7000 fully on", { b: B(5), r: R(47), q: ["nmos", { model: "2N7000" }] }, ["b.plus r.1 q.g", "r.2 q.d", "q.s b.minus"], `${bench(5)}\nR1 in d 47\nM1 d in 0 0 m7000 W=1u L=1u`, "op", { "v:q.d": "v(d)" }],
  ["2N7000 half on", { b: B(9), g: B(2.4), r: R(100), q: ["nmos", { model: "2N7000" }] }, ["b.plus r.1", "g.plus q.g", "r.2 q.d", "q.s b.minus g.minus"], `${bench(9)}\nV2 g 0 2.4\nR1 in d 100\nM1 d g 0 0 m7000 W=1u L=1u`, "op", { "v:q.d": "v(d)" }],
  ["logic MOSFET at 3.3 V", { b: B(12), g: B(3.3), r: R(3), q: ["nmos"] }, ["b.plus r.1", "g.plus q.g", "r.2 q.d", "q.s b.minus g.minus"], `${bench(12)}\nV2 g 0 3.3\nR1 in d 3\nM1 d g 0 0 mlogic W=1u L=1u`, "op", { "v:q.d": "v(d)" }],
  ["P-MOSFET high switch", { b: B(5), r: R(5), q: ["pmos"] }, ["b.plus q.s", "q.g r.2 b.minus", "q.d r.1"], `${bench(5)}\nR1 d 0 5\nM1 d 0 in in mp3401 W=1u L=1u`, "op", { "v:q.d": "v(d)" }],
  ["MOSFET source follower", { b: B(9), g: B(5), r: R(220), q: ["nmos", { model: "2N7000" }] }, ["b.plus q.d", "g.plus q.g", "q.s r.1", "r.2 b.minus g.minus"], `${bench(9)}\nV2 g 0 5\nR1 s 0 220\nM1 in g s s m7000 W=1u L=1u`, "op", { "v:q.s": "v(s)" }],
  ["capacitor filling", { b: B(5), r: R(1000), c: ["cap", { farads: 1e-4 }] }, ["b.plus r.1", "r.2 c.1", "c.2 b.minus"], `${bench(5)}\nR1 in a 1000\nC1 a 0 100u IC=0`, 0.1, { "v:c.1": "v(a)" }],
  ["capacitor emptying into an LED", { b: B(5), r1: R(10), r2: R(1000), c: ["cap", { farads: 1e-3 }], d: ["led"] }, ["b.plus r1.1", "r1.2 c.1 r2.1", "r2.2 d.a", "c.2 d.k b.minus"], `${bench(5)}\nR1 in a 10\nR2 a b 1000\nC1 a 0 1m IC=0\nD1 b 0 ledred\n${led("red")}`, 0.02, { "v:c.1": "v(a)", "v:d.a": "v(b)" }],
  ["coil current building", { b: B(5), r: R(10), l: ["coil", { henry: 0.1, ohms: 1, most: 2 }] }, ["b.plus r.1", "r.2 l.1", "l.2 b.minus"], `${bench(5)}\nR1 in a 10\nRL a c 1\nL1 c 0 0.1 IC=0`, 0.01, { "a:l.1": "i(l1)" }],
  // Our bench supply takes no current back, as a real one, so a swing is looked at before it turns round.
  ["coil and capacitor ringing", { b: B(5), r: R(20), l: ["coil", { henry: 0.01, ohms: 1, most: 2 }], c: ["cap", { farads: 1e-5 }] }, ["b.plus r.1", "r.2 l.1", "l.2 c.1", "c.2 b.minus"], `${bench(5)}\nR1 in a 20\nRL a c 1\nL1 c d 10m IC=0\nC1 d 0 10u IC=0`, 0.0009, { "v:c.1": "v(d)" }],
  ["slow swing with little loss", { b: B(5), r: R(1), l: ["coil", { henry: 0.1, ohms: 0.1, most: 2 }], c: ["cap", { farads: 1e-4 }] }, ["b.plus r.1", "r.2 l.1", "l.2 c.1", "c.2 b.minus"], `${bench(5)}\nR1 in a 1\nRL a c 0.1\nL1 c d 100m IC=0\nC1 d 0 100u IC=0`, 0.0095, { "v:c.1": "v(d)" }],
  ["two filters in a row", { b: B(5), r1: R(1000), r2: R(10000), c1: ["cap", { farads: 1e-6 }], c2: ["cap", { farads: 1e-7 }] }, ["b.plus r1.1", "r1.2 c1.1 r2.1", "r2.2 c2.1", "c1.2 c2.2 b.minus"], `${bench(5)}\nR1 in a 1000\nR2 a b 10000\nC1 a 0 1u IC=0\nC2 b 0 0.1u IC=0`, 0.002, { "v:c1.1": "v(a)", "v:c2.1": "v(b)" }],
  ["motor held still", { b: ["aa", { cells: "4" }], m: ["motor", { load: 0 }, 0] }, ["b.plus m.1", "m.2 b.minus"], `${aa(4)}\nR1 in 0 7.5`, "op", { "v:m.1": "v(in)" }, { m: { jam: "yes" } }],
  ["motor turning freely", { b: B(6), r: R(2), m: ["motor", { load: 0 }] }, ["b.plus r.1", "r.2 m.1", "m.2 b.minus"], `${bench(6)}\nR1 in a 2\nRm a m 7.5\nI1 m 0 0.07`, "op", { "v:m.1": "v(a)" }],
  ["relay coil", { b: B(5), y: ["relay"] }, ["b.plus y.c1", "y.c2 b.minus"], `${bench(5)}\nR1 in a 70\nL1 a 0 0.1 IC=0`, 0.0015, { "a:y.c1": "i(l1)" }],
  ["knob as a dimmer", { b: B(9), k: ["knob", { ohms: 10000, turn: 25 }], r: R(4700) }, ["b.plus k.2", "k.wiper r.1", "k.1 r.2 b.minus"], `${bench(9)}\nR1 in a 7500\nR2 a 0 2500\nR3 a 0 4700`, "op", { "v:r.1": "v(a)" }],
  ["darlington pair", { b: B(6), r1: R(100000), r2: R(47), q: ["npn"], p: ["npn"] }, ["b.plus r1.1 r2.1", "r1.2 q.b", "q.e p.b", "r2.2 q.c p.c", "p.e b.minus"], `${bench(6)}\nR1 in b 100000\nR2 in c 47\nQ1 c b e q2222\nQ2 c e 0 q2222`, "op", { "v:q.b": "v(b)", "v:p.c": "v(c)" }],
  ["ladder of ten", { b: B(10), ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [[`s${k}`, R(100)], [`p${k}`, R(1000)]]).flat()) }, ["b.plus s0.1", ...Array.from({ length: 10 }, (_, k) => `s${k}.2 p${k}.1${k < 9 ? ` s${k + 1}.1` : ""}`), ["b.minus", ...Array.from({ length: 10 }, (_, k) => `p${k}.2`)].join(" ")], [bench(10), ...Array.from({ length: 10 }, (_, k) => `Rs_${k} ${k ? `n${k - 1}` : "in"} n${k} 100\nRp_${k} n${k} 0 1000`)].join("\n"), "op", { "v:p9.1": "v(n9)", "v:p4.1": "v(n4)" }],
];

const folder = mkdtempSync(join(tmpdir(), "spice-"));
const data = LIST.map(([name, parts, nets, netlist, when, compare, options = {}]) => {
  const probes = Object.values(compare);
  const run = when === "op" ? "op" : `tran ${when / 2000} ${when} 0 ${when / 5000} uic`;
  // A MOSFET's RD needs the bulk tied to the source, which each line above does.
  const text = `* ${name}\n${netlist}\n${MODELS}\n.options TEMP=26.83 TNOM=26.83 RELTOL=1e-5\n.control\n${run}\n${probes.map((p) => `print ${when === "op" ? p : `${p}[length(${p})-1]`}`).join("\n")}\nquit\n.endc\n.end\n`;
  const file = join(folder, "c.cir");
  writeFileSync(file, text);
  const out = execFileSync("ngspice", ["-b", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const found = [...out.matchAll(/^\S+ = (-?[\d.]+e[+-]\d+)\s*$/gm)].map((hit) => Number(hit[1]));
  if (found.length !== probes.length) throw new Error(`${name}: ${out}`);
  const merged = Object.fromEntries(Object.entries(parts).map(([id, [kind, set = {}]]) => [id, [kind, { ...set, ...options[id] }]]));
  return { name, parts: merged, nets, at: when === "op" ? 0 : when, want: Object.fromEntries(Object.keys(compare).map((key, k) => [key, Number(found[k].toPrecision(6))])) };
});
writeFileSync(new URL("../src/lib/circuit/spice.data.json", import.meta.url), `[\n${data.map((item) => JSON.stringify(item)).join(",\n")}\n]\n`);
console.log(`${data.length} circuits`);
