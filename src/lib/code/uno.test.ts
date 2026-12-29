import { AVRIOPort, AVRTimer, avrInstruction, CPU, portBConfig, timer0Config } from "avr8js";
import { beforeAll, describe, expect, it } from "vitest";
import { wire } from "../circuit/doc";
import { Sim } from "../circuit/engine";
import type { Circuit } from "../circuit/types";
import { example, EXAMPLES } from "./examples";
import { NOTHING, OPS } from "./instructions";
import { build } from "./testing";
import { Uno } from "./uno";

/** A chip with this code in a circuit. */
async function board(code: string, circuit: Circuit): Promise<{ uno: Uno; sim: Sim }> {
  const { program, mistakes } = await build(code);
  if (!program) throw new Error(JSON.stringify(mistakes));
  const uno = new Uno(program);
  return { uno, sim: new Sim(circuit, 0.02, new Map([["u", uno]])) };
}
const led = (pin: string) => wire("x", { u: ["uno", { by: "code" }], r: ["resistor", { ohms: 330 }], l: ["led"] }, [`u.${pin} r.1`, "r.2 l.a", "l.k u.gnd"]);
const alone = () => wire("x", { u: ["uno", { by: "code" }] }, []);
const code = (setup: string, loop = "", top = "") => `${top}\nvoid setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;
const says = async (setup: string, loop = "", top = "", seconds = 0.3, circuit = alone()) => { const { uno, sim } = await board(code(`Serial.begin(115200);\n${setup}`, loop, top), circuit); sim.run(seconds); return uno.hear().trim().split(/\r?\n/); };

describe("the chip", () => {
  beforeAll(async () => { await build("void setup() {}\nvoid loop() {}"); }, 30_000);

  it("letters beyond plain English arrive whole", async () => {
    expect(await says('Serial.println("21 °C, señal, 日本");')).toEqual(["21 °C, señal, 日本"]);
  });
  it("does every instruction as avr8js does", { timeout: 30_000 }, async () => {
    const { program } = await build(example("fade", "en"));
    const make = () => { const words = new Uint16Array(0x4000); new Uint8Array(words.buffer).set(program!.flash); const cpu = new CPU(words, 2048); new AVRTimer(cpu, timer0Config); new AVRIOPort(cpu, portBConfig); return cpu; };
    const [a, b] = [make(), make()];
    const ops = Array.from(a.progMem, (word) => OPS.find(([is]) => is(word))?.[1] ?? NOTHING);
    for (let k = 0; k < 1.5e6; k += 1) {
      avrInstruction(a);
      a.tick();
      ops[b.pc](b, b.progMem[b.pc]);
      b.pc = (b.pc + 1) % 0x4000;
      b.cycles += 1;
      b.tick();
      if (a.pc !== b.pc || a.cycles !== b.cycles) throw new Error(`differs after ${k}`);
      if (k % 50_000 === 0) expect(a.data).toEqual(b.data);
    }
  });

  it("blinks on time, with the current a real pin gives", async () => {
    const { uno, sim } = await board(example("blink", "en"), led("d13"));
    const edges: number[] = [];
    let [was, most] = [false, 0];
    sim.run(3.2, Infinity, () => { const now = Math.abs(sim.state("l")!.amps[0]); most = Math.max(most, now); if (now > 0.001 !== was) { edges.push(sim.t); was = !was; } });
    // The chip needs 65 ms to wake up.
    expect(edges[0]).toBeGreaterThan(0.06);
    expect(edges[0]).toBeLessThan(0.08);
    for (let k = 1; k < edges.length; k += 1) expect(edges[k] - edges[k - 1]).toBeCloseTo(0.5, 3);
    // 5 V, less about 2 V in the LED, over 330 Ω and the 25 Ω of the pin.
    expect(most).toBeGreaterThan(0.0075);
    expect(most).toBeLessThan(0.0095);
    expect(uno.use.pins[13]).toMatchObject({ output: true, outputLine: 3, wroteHigh: 8, wroteLow: 10 });
  });

  it("does sums like the real chip, mistakes included", async () => {
    expect(await says("int big = 32767; big++; Serial.println(big);\nunsigned int u = 0; u--; Serial.println(u);\nlong l = 100000L * 3; Serial.println(l);\nSerial.println(7 / 2);\nSerial.println(7 / 2.0);\nSerial.println(map(512, 0, 1023, 0, 180));\nSerial.println(sizeof(int));\nSerial.println(sizeof(double));\nSerial.println(String(\"a\") + 1);"))
      .toEqual(["-32768", "65535", "300000", "3", "3.50", "90", "2", "4", "a1"]);
  });
  it("keeps time", async () => {
    const [ms, us] = (await says("unsigned long a = millis(); delay(100); a = millis() - a;\nunsigned long b = micros(); delayMicroseconds(500); b = micros() - b; Serial.println(a); Serial.println(b);")).map(Number);
    expect(ms).toBeGreaterThanOrEqual(99);
    expect(ms).toBeLessThanOrEqual(101);
    expect(Math.abs(us - 500)).toBeLessThanOrEqual(12);
  });
  it("clears variables outside of functions and leaves garbage in the others", async () => {
    const [outside, inside] = await says("volatile int garbage[40]; int sum = 0; for (int k = 0; k < 40; k++) sum |= garbage[k]; Serial.println(clear); Serial.println(sum);", "", "int clear;");
    expect(outside).toBe("0");
    expect(inside).not.toBe("0");
  });
  it("runs without a single wire, with its own light on pin 13", async () => {
    const { uno, sim } = await board(example("blink", "en"), alone());
    sim.run(0.4);
    expect(uno.glow()).toBeGreaterThan(0.7);
    sim.run(1);
    expect(uno.use.loops).toBe(1);
  });

  it("measures a voltage", async () => {
    const circuit = wire("x", { u: ["uno", { by: "code" }], a: ["resistor", { ohms: 1000 }], b: ["resistor", { ohms: 2000 }] }, ["u.5v a.1", "a.2 b.1 u.a0", "b.2 u.gnd"]);
    const reading = Number((await says("Serial.println(analogRead(A0));", "", "", 0.3, circuit))[0]);
    expect(Math.abs(reading - 682)).toBeLessThanOrEqual(2);
  });
  it("sees a button through its own pull-up, and wakes on an interrupt", async () => {
    const circuit = (closed: string) => wire("x", { u: ["uno", { by: "code" }], b: ["button", { closed }] }, ["u.d2 b.1", "b.2 u.gnd"]);
    const { uno, sim } = await board(code("Serial.begin(115200); pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), hit, FALLING);", "Serial.print(digitalRead(2)); Serial.println(hits); delay(50);", "volatile int hits = 0;\nvoid hit() { hits++; }"), circuit("no"));
    sim.run(0.3);
    expect(uno.hear().trim().split(/\s+/)).toEqual(expect.arrayContaining(["10"]));
    sim.update(circuit("yes"));
    sim.run(0.5);
    expect(uno.hear().trim().split(/\s+/).at(-1)).toBe("01");
  });
  it("dims, turns a servo and plays a tone", async () => {
    const dim = await board(code("pinMode(9, OUTPUT); analogWrite(9, 64);"), led("d9"));
    dim.sim.run(0.5);
    dim.sim.glance();
    dim.sim.run(0.9);
    const on = await board(code("pinMode(9, OUTPUT); digitalWrite(9, HIGH);"), led("d9"));
    on.sim.run(0.5);
    on.sim.glance();
    on.sim.run(0.9);
    expect(dim.sim.glance().l.amps[0] / on.sim.glance().l.amps[0]).toBeCloseTo(64 / 255, 1);
    const arm = await board(code("arm.attach(9); arm.write(45);", "", "#include <Servo.h>\nServo arm;"), wire("x", { u: ["uno", { by: "code" }], s: ["servo"], b: ["aa", { cells: "4" }] }, ["u.d9 s.signal", "b.plus s.plus", "b.minus s.minus u.gnd"]));
    arm.sim.run(1.2);
    // write(45) gives 1008 µs. Where a servo goes with that differs a little from one to the next.
    expect(Math.abs(arm.sim.state("s")!.read.angle - 45)).toBeLessThan(6);
    const note = await board(code("tone(8, 440);"), led("d8"));
    let [ups, was] = [0, false];
    note.sim.run(1.1, Infinity, () => { const now = Math.abs(note.sim.state("l")!.amps[0]) > 0.003; if (now && !was && note.sim.t > 0.1) ups += 1; was = now; });
    expect(Math.abs(ups - 440)).toBeLessThanOrEqual(3);
  });

  it("answers what is sent to it", async () => {
    const { uno, sim } = await board(code("Serial.begin(9600);", "if (Serial.available()) Serial.println(Serial.parseInt() * 2);"), alone());
    sim.run(0.2);
    uno.type("21\n");
    sim.run(1.5);
    expect(uno.hear().trim().split(/\r?\n/)[0]).toBe("42");
  });
  it("runs out of memory like a real one", async () => {
    const { uno, sim } = await board(code("Serial.begin(9600); Serial.println(deep(1));", "", "int deep(int n) {\n  volatile char big[100];\n  big[n % 100] = n;\n  return deep(n + 1) + big[3];\n}"), alone());
    sim.run(0.3);
    expect(uno.use.full).toBe(true);
  });
  it("goes on one line at a time", async () => {
    const { uno, sim } = await board("void setup() {\n  pinMode(5, OUTPUT);\n  digitalWrite(5, HIGH);\n  digitalWrite(5, LOW);\n}\nvoid loop() {\n  delay(1);\n}\n", alone());
    const seen: number[] = [];
    for (let k = 0; k < 6; k += 1) { uno.step(); for (let n = 0; n < 30 && !uno.stopped; n += 1) sim.run(sim.t + 0.01); seen.push(uno.stopped ? uno.use.line : -uno.use.line); }
    expect(seen).toEqual([2, 3, 4, 7, 7, 7]);
    uno.free();
    sim.run(0.5);
    expect(uno.use.loops).toBeGreaterThan(100);
  });
  it("starts from examples that compile without a word", async () => {
    for (const id of EXAMPLES) for (const locale of ["en", "es"]) expect((await build(example(id, locale))).mistakes, `${id} ${locale}`).toEqual([]);
  });
});
