import { describe, expect, it } from "vitest";
import { blink, button, coded, lit, look, ON, OUT, sketch, uno } from "./codeTesting";
import { wire } from "./doc";
import { fixesFor } from "./fix";

/** Whose mistake is it, and when is that not known? */
const OFF = "digitalWrite(5, LOW);";
const low = (code: string, parts: Parameters<typeof wire>[1] = {}, nets: string[] = []) => coded(code, wire("x", { u: uno, r: ["resistor", { ohms: 330 }], l: ["led"], ...parts }, ["u.5v l.a", "l.k r.1", "r.2 u.d5", ...nets]));
const knob = { parts: { k: ["knob"] } as Parameters<typeof wire>[1], nets: ["k.1 u.5v", "k.wiper u.a0", "k.2 u.gnd"] };
const buzz = (code: string) => coded(code, wire("x", { u: uno, z: ["buzzer"], ...knob.parts }, ["u.d8 z.a", "z.k u.gnd", ...knob.nets]));

describe("whose mistake", { timeout: 40_000 }, () => {
  it("an LED that is on when the pin is LOW", async () => {
    const all = [low(sketch(`${OUT} ${ON}`, "if (millis() > 60000) digitalWrite(5, LOW);")), low(sketch(`${OUT} ${ON}`, "if (analogRead(A0) > 800) digitalWrite(5, LOW);\nelse digitalWrite(5, HIGH);"), knob.parts, knob.nets)];
    for (const made of all) {
      const circuit = await made;
      const report = look(circuit);
      expect(report).toMatchObject({ verdict: "unknown", first: { id: "code.neverYet:l", where: "code", text: { vars: { level: "LOW" } } } });
      expect(fixesFor(circuit, "work", report)).toEqual([]);
    }
    expect(look(await low(sketch(`${OUT} ${ON}`, "delay(10);")))).toMatchObject({ verdict: "fail", first: { id: "code.never:l", where: "code" } });
  });
  it("a pin the code does use, only not yet", async () => {
    expect(look(await buzz(sketch("", "if (analogRead(A0) > 800) tone(8, 1000);\nelse noTone(8);")))).toMatchObject({ verdict: "unknown", first: { where: "code" } });
    expect(look(await buzz(sketch("pinMode(13, OUTPUT); digitalWrite(13, HIGH);", "if (analogRead(A0) > 800) tone(8, 1000);\nelse noTone(8);")))).toMatchObject({ verdict: "unknown" });
    // The number is there, but as a time.
    expect(look(await buzz(sketch("pinMode(7, OUTPUT);", "digitalWrite(7, HIGH);\ndelay(8);\ndigitalWrite(7, LOW);\ndelay(8);")))).toMatchObject({ verdict: "fail", first: { id: "code.wrongPin:z", move: { from: "d8", to: "d7" } } });
  });
  it("a sleeping driver whose wire is fine", async () => {
    const report = look(await coded(sketch("pinMode(7, OUTPUT); pinMode(8, OUTPUT); pinMode(9, OUTPUT);", "digitalWrite(7, HIGH);\ndigitalWrite(8, LOW);\ndigitalWrite(9, HIGH);\ndelay(50);"), wire("x", { b: ["aa", { cells: "4" }], u: uno, d: ["driver2"], m: ["motor"], c1: ["cap", { uf: 100 }], c2: ["cap", { uf: 10 }] }, ["b.plus d.vm c1.1", "b.minus d.gnd u.gnd c1.2 c2.2", "u.5v d.vcc c2.1", "u.d6 d.stby", "u.d7 d.ain1", "u.d8 d.ain2", "u.d9 d.pwma", "d.ao1 m.1", "d.ao2 m.2"])));
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.neverUsed:m", where: "code", text: { vars: { pin: { part: "u", pin: "d6" } } } } });
  });
  it("a button that is not there does not point at the wire of the LED", async () => {
    const report = look(await lit(sketch("pinMode(8, OUTPUT); pinMode(2, INPUT_PULLUP);", "digitalWrite(8, digitalRead(2));"), { pin: "d9" }));
    expect(report.ids).toContain("code.readsNothing:u.d2");
    expect(report.ids).not.toContain("code.wrongInput:u.d2");
  });
  it("a button to plus on a pin that is pulled up", async () => {
    const report = look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "digitalWrite(5, digitalRead(2) == LOW);"), { parts: { b: ["button"] }, nets: ["u.d2 b.1", "b.2 u.5v"] }));
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.pullupPlus:u.d2", where: "wiring" } });
  });
  it("says in the headline whether it is the code", async () => {
    const works = { parts: { ...button.parts, r2: ["resistor", { ohms: 330 }], l2: ["led"] } as Parameters<typeof wire>[1], nets: [...button.nets, "u.d6 r2.1", "r2.2 l2.a", "l2.k u.gnd"] };
    const deep = look(await lit(sketch(`${OUT} ${ON} pinMode(6, OUTPUT); digitalWrite(6, HIGH); deep(1);`, "", "int deep(int n) {\n  volatile char big[100];\n  big[n % 100] = n;\n  return deep(n + 1) + big[3];\n}\n"), works));
    expect(deep).toMatchObject({ verdict: "fail", headline: { key: "circuit.work.codeMistake" } });
  });
  it("a press of a real button that counts twice", async () => {
    const toggle = (wait: string) => sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, `int now = digitalRead(2);\nif (was == HIGH && now == LOW) on = !on;\nwas = now;\ndigitalWrite(5, on);\n${wait}`, "bool on = false;\nint was = HIGH;\n");
    expect(look(await lit(toggle(""), button))).toMatchObject({ verdict: "pass", ids: expect.arrayContaining(["code.bounces:b"]) });
    expect(look(await lit(toggle("delay(20);"), button)).ids).not.toContain("code.bounces:b");
    expect(look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "digitalWrite(5, digitalRead(2) == LOW);"), button)).ids).not.toContain("code.bounces:b");
  });
  it("too many volts for analogWrite, by the timer of the pin", async () => {
    const at = async (pin: number) => look(await lit(sketch(`pinMode(${pin}, OUTPUT);`, `analogWrite(${pin}, 300);\ndelay(20);`), { pin: `d${pin}` })).ids;
    expect(await at(9)).toContain("code.dimWide:u.d9");
    expect(await at(6)).toContain("code.dimRange:u.d6");
  });
  it("a servo without its library", async () => {
    expect(look(await coded(sketch("", "analogWrite(9, 90);\ndelay(20);"), wire("x", { u: uno, s: ["servo"], b: ["aa", { cells: "4" }] }, ["u.d9 s.signal", "b.plus s.plus", "b.minus s.minus u.gnd"]))).ids).toContain("code.servoFast:u.d9");
  });
  it("a supply that is too low for VIN", async () => {
    const circuit = await coded(blink, wire("x", { b: ["aa", { cells: "4", charge: 50 }], u: ["uno", { by: "code", usb: "no" }], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus u.vin", "u.d5 r.1", "r.2 l.a", "l.k u.gnd b.minus"]));
    expect(look(circuit).ids).toContain("vinLow:u");
  });
  it("messages from another board are not followed yet", async () => {
    const circuit = await coded(sketch("Serial.begin(9600); pinMode(13, OUTPUT);", "if (Serial.available()) digitalWrite(13, Serial.read() == '1');"), wire("x", { u: uno, v: ["pico", { gp0: "high" }] }, ["u.d0 v.gp0", "u.gnd v.gnd"]));
    expect(look(circuit)).toMatchObject({ verdict: "unknown", ids: expect.arrayContaining(["code.rxWire:u.d0"]) });
  });
  it("two pins of one program on one wire", async () => {
    const both = (second: string) => lit(sketch("pinMode(5, OUTPUT); pinMode(6, OUTPUT);", `digitalWrite(5, HIGH);\ndigitalWrite(6, ${second});`), { nets: ["u.d5 u.d6"] });
    expect(look(await both("HIGH")).verdict).toBe("pass");
    expect(look(await both("LOW")).verdict).toBe("fail");
  });
  it("a motor that only twitches as the board starts", async () => {
    const motor = (code: string) => coded(code, wire("x", { u: uno, q: ["nmos"], m: ["motor"], d: ["diode"], b: ["aa", { cells: "2" }] }, ["b.plus m.1 d.k", "m.2 q.d d.a", "q.s b.minus u.gnd", "q.g u.d5"]));
    expect(look(await motor(sketch(OUT, OFF)))).toMatchObject({ verdict: "fail", first: { id: "code.never:m", where: "code", text: { vars: { level: "HIGH" } } } });
    expect(look(await motor(sketch(OUT, `${ON}\ndelay(500);\n${OFF}\ndelay(500);`)))).toMatchObject({ verdict: "pass" });
    // A motor that has nothing to do with the board just runs.
    expect(look(await coded(sketch("", "delay(10);"), wire("x", { u: uno, m: ["motor"], b: ["aa", { cells: "2" }] }, ["b.plus m.1", "m.2 b.minus"])))).toMatchObject({ verdict: "pass" });
  });
  it("still says pass to an LED that works", async () => { expect(look(await lit(sketch(OUT, `${ON}\ndelay(9);\n${OFF}`)))).toMatchObject({ verdict: "pass" }); });
});
