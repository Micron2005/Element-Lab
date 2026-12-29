import { describe, expect, it } from "vitest";
import { brainsFor, programs } from "../code/brains";
import { example } from "../code/examples";
import { check } from "../python/check";
import { look, onBoard, repaired, type Parts } from "./codeTesting";
import { Sim } from "./engine";
import { starter } from "./starters";
import { runTrial } from "./trial";
import type { Circuit } from "./types";

const PIN = "from machine import Pin\nimport time\n";
const LED = `${PIN}led = Pin(15, Pin.OUT)\n`;
const press = (to: string) => ({ parts: { b: ["button"] } as Parts, nets: ["u.gp14 b.1", `b.2 u.${to}`] });
const servo = { parts: { s: ["servo"], v: ["aa", { cells: "4" }] } as Parts, nets: ["u.gp16 s.signal", "v.plus s.plus", "v.minus s.minus u.gnd"] };
const said = (circuit: Circuit, seconds = 1) => [...runTrial(circuit, [], seconds).boards.values()][0].said;
const ready = (circuit: Circuit) => { for (const { code } of circuit.parts) if (code) programs.set(code, check(code).program!); return circuit; };

describe("Python that works on a real board passes", { timeout: 60_000 }, () => {
  it("the starters and the examples", () => {
    for (const id of ["picoLed", "espServo"] as const) expect(look(ready(starter(id, "x"))).verdict, id).toBe("pass");
    for (const kind of ["pico", "esp32"] as const) expect(look(onBoard(example("fade", "en", kind), { kind })).verdict, kind).toBe("pass");
  });
  it.each([
    ["a loop", "pico", "while True:\n    led.toggle()\n    time.sleep(0.3)\n"],
    ["a loop in a loop", "pico", "while True:\n    for k in range(4):\n        time.sleep_ms(50)\n        led.value(k % 2)\n"],
    ["a program that ends", "pico", "led.on()\n"],
    ["a timer", "pico", "from machine import Timer\nTimer(period=250, callback=lambda t: led.toggle())\n"],
    ["tasks that take turns", "pico", "import asyncio\nasync def blink(ms):\n    while True:\n        led.toggle()\n        await asyncio.sleep_ms(ms)\nasync def main():\n    asyncio.create_task(blink(200))\n    await asyncio.sleep(100)\nasyncio.run(main())\n"],
    ["a timer", "esp32", "from machine import Timer\nt = Timer(0)\nt.init(period=250, callback=lambda t: led.value(not led.value()))\n"],
    ["a class and mathematics", "esp32", "import math\nfrom machine import PWM\nclass Lamp:\n    def __init__(self, n):\n        self.p = PWM(Pin(n), freq=1000, duty=0)\n    def set(self, x):\n        self.p.duty(int(1023 * x))\nlamp = Lamp(18)\nwhile True:\n    for a in range(0, 180, 6):\n        lamp.set(math.sin(math.radians(a)))\n        time.sleep_ms(15)\n"],
  ] as const)("%s (%s)", (_, kind, body) => {
    const report = look(onBoard(`${kind === "pico" ? LED : LED.replace("15", "18")}${body}`, { kind }));
    expect(report).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("a button, read all the time or only when it changes", () => {
    const button = `${LED}b = Pin(14, Pin.IN, Pin.PULL_UP)\n`;
    for (const rest of ["while True:\n    led.value(not b.value())\n", "b.irq(lambda p: led.value(not p.value()), Pin.IRQ_FALLING | Pin.IRQ_RISING)\n"]) expect(look(onBoard(button + rest, press("gnd")))).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("a servo", () => {
    expect(look(onBoard(`${LED}from machine import PWM\nled.on()\ns = PWM(Pin(16))\ns.freq(50)\nwhile True:\n    s.duty_ns(1000000)\n    time.sleep(1)\n    s.duty_ns(2000000)\n    time.sleep(1)\n`, servo))).toMatchObject({ verdict: "pass", ids: ["works:l", "works:s"] });
  });
});

describe("what goes wrong in Python is told", { timeout: 60_000 }, () => {
  it.each([
    ["a name nobody made", "time.sleep(0.1)\nledd.on()\n", "NameError", 5],
    ["nothing after the dot", "led.onn()\n", "AttributeError", 4],
    ["divided by nothing", "time.sleep(1 / 0)\nled.on()\n", "ZeroDivisionError", 4],
    ["past the end", "a = [1, 2]\nled.value(a[2])\n", "IndexError", 5],
    ["out of memory", "a = []\nwhile True:\n    a.append('x' * 1000 + str(len(a)))\n", "MemoryError", 6],
    ["calls itself for ever", "def f(n): return f(n + 1)\nf(0)\n", "RuntimeError", 4],
    ["a pin that is not there", "Pin(99, Pin.OUT)\nled.on()\n", "ValueError", 4],
  ])("%s", (_, body, kind, line) => {
    const report = look(onBoard(LED + body));
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.stopped:l", where: "code" } });
    const fault = report.findings.find((item) => item.id.startsWith("code.fault"))!;
    expect(fault.id).toBe(`code.fault.${kind}:u`);
    expect(JSON.stringify(fault.text.vars)).toContain(String(line));
  });
  it("the wrong pin, no output, and too short to see", () => {
    const wrong = onBoard(LED.replace("15", "13") + "led.on()\n");
    const report = look(wrong);
    expect(report.first).toMatchObject({ id: "code.wrongPin:l", where: "wiring" });
    expect(repaired(wrong, report)).toBe(true);
    expect(look(onBoard(`${PIN}led = Pin(15)\nled.value(1)\n`)).first).toMatchObject({ id: "code.noPinMode:u.gp15" });
    expect(look(onBoard(`${LED}while True:\n    led.on()\n    led.off()\n    time.sleep(1)\n`)).first).toMatchObject({ id: "code.brief:l", level: "fail" });
  });
  it("what the app cannot follow is the app's limit, not a mistake", () => {
    for (const [body, id] of [["import network\n", "code.absent:u"], ["import ssd1306\n", "code.absentNeeds:u"], ["from machine import I2C\nI2C(0)\n", "code.absent:u"]]) {
      const report = look(onBoard(`${LED}${body}led.on()\n`));
      expect(report.verdict).toBe("unknown");
      expect(report.ids).toContain(id);
    }
  });
  it("a button that is not held, held twice, or looked at too seldom", () => {
    const read = (mode: string, rest = "") => `${LED}b = Pin(14, Pin.IN${mode})\nwhile True:\n    led.value(not b.value())\n${rest}`;
    const open = onBoard(read(""), press("gnd"));
    const report = look(open);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "floating:u.gp14", where: "wiring", text: { key: "circuit.check.needsPullPlusCode", vars: { way: "Pin.PULL_UP" } } } });
    expect(repaired(open, report)).toBe(true);
    expect(look(onBoard(read(", Pin.PULL_UP"), press("3v3"))).ids).toContain("code.pullupPlus:u.gp14");
    expect(look(onBoard(read(", Pin.PULL_DOWN"), press("gnd"))).ids).toContain("code.pulldownMinus:u.gp14");
    expect(look(onBoard(read(", Pin.PULL_UP", "    time.sleep(2)\n"), press("gnd"))).ids).toContain("code.slowLook:u.gp14");
  });
  it("an ESP32 that does not start", () => {
    const circuit = onBoard(LED.replace("15", "18") + "led.on()\n", { kind: "esp32", parts: { up: ["resistor", { ohms: 10000 }] }, nets: ["u.io12 up.1", "up.2 u.3v3"] });
    expect(look(circuit)).toMatchObject({ verdict: "fail" });
    expect(look(circuit).ids).toContain("code.strapped:u.io12");
  });
  it("pulses that are wrong for what is joined", () => {
    const pwm = (rest: string) => look(onBoard(`${LED}from machine import PWM\nled.on()\ns = PWM(Pin(16))\n${rest}`, servo));
    expect(pwm("s.freq(1000)\ns.duty_u16(30000)\n").ids).toContain("code.servoFast:u.gp16");
    expect(pwm("s.freq(50)\ns.duty_u16(30000)\n").first).toMatchObject({ id: "code.servoPulse:u.gp16", level: "fail" });
    expect(look(onBoard(`${PIN}from machine import PWM\np = PWM(Pin(15))\np.freq(1000)\np.duty_u16(512)\n`)).ids).toContain("code.dimSmall:u.gp15");
    expect(look(onBoard(`${PIN}from machine import PWM\na = PWM(Pin(14))\na.freq(50)\na.duty_u16(30000)\nb = PWM(Pin(15))\nb.freq(1000)\nb.duty_u16(30000)\n`)).ids).toContain("code.shares:u.gp15");
  });
});

describe("a circuit that runs live", { timeout: 30_000 }, () => {
  it("is worked out a little at a time without doing half a step twice", () => {
    const circuit = ready(starter("picoLed", "x"));
    const brains = brainsFor(circuit);
    const sim = new Sim(circuit, undefined, brains);
    for (let k = 0; k < 5000 && sim.t < 1; k += 1) sim.run(1, 7);
    expect(sim.t).toBeCloseTo(1, 6);
    expect(brains.get("p")!.use).toMatchObject({ fault: null, ended: false });
    expect(brains.get("p")!.use.loops).toBeGreaterThan(1000);
  });
});

describe("numbers from the pins", { timeout: 30_000 }, () => {
  const knob = (kind: "pico" | "esp32", turn: number) => ({ kind, parts: { k: ["knob", { ohms: 10000, turn }] } as Parts, nets: ["k.2 u.3v3", `k.wiper u.${kind === "pico" ? "gp26" : "io34"}`, "k.1 u.gnd"] });
  it("measures a voltage within what the chip's own converter allows", () => {
    for (const turn of [10, 50, 90]) {
      const volts = (3.3 * turn) / 100;
      const pico = Number(said(onBoard("from machine import ADC\nprint(ADC(26).read_u16() * 3.3 / 65535)\n", knob("pico", turn))));
      expect(Math.abs(pico - volts), `Pico ${turn}`).toBeLessThan(0.05);
      const esp = Number(said(onBoard("from machine import ADC, Pin\nprint(ADC(Pin(34)).read_uv() / 1e6)\n", knob("esp32", turn))));
      expect(Math.abs(esp - Math.min(volts, 3.1)), `ESP32 ${turn}`).toBeLessThan(0.2);
    }
  });
  it("keeps time", () => {
    const [ms, us] = said(onBoard("import time\na = time.ticks_ms()\ntime.sleep(0.25)\nprint(time.ticks_diff(time.ticks_ms(), a))\nb = time.ticks_us()\ntime.sleep_us(500)\nprint(time.ticks_diff(time.ticks_us(), b))\n")).trim().split(/\s+/).map(Number);
    expect(ms).toBeGreaterThanOrEqual(249); expect(ms).toBeLessThan(253);
    expect(us).toBeGreaterThanOrEqual(500); expect(us).toBeLessThan(560);
  });
});

describe("one line at a time", () => {
  const lines = (code: string, count: number) => {
    const circuit = ready(onBoard(code));
    const brains = brainsFor(circuit);
    const sim = new Sim(circuit, undefined, brains);
    const brain = [...brains.values()][0];
    return Array.from({ length: count }, () => { brain.step(); for (let k = 0; k < 400 && !brain.stopped; k += 1) sim.run(sim.t + 0.01); return brain.stopped ? brain.use.line : -brain.use.line; });
  };
  it("goes round a loop", () => {
    expect(lines("a = 1\nwhile True:\n    a += 1\n    b = a\n", 9)).toEqual([1, 2, 3, 4, 2, 3, 4, 2, 3]);
    expect(lines("import time\nwhile True: time.sleep_ms(5)\n", 5)).toEqual([1, 2, 2, 2, 2]);
    expect(lines("for k in range(2):\n    x = k\nprint(x)\n", 6)).toEqual([1, 2, 1, 2, 1, 3]);
  });
});
