import { describe, expect, it } from "vitest";
import { blink, button, coded, lit, look, ON, OUT, repaired, sketch } from "./codeTesting";
import { wire } from "./doc";

/** Mistakes in the wiring around a board that runs code: found, and put right. */
describe("wiring around a board that runs code", { timeout: 120_000 }, () => {
  it("finds a wire at another pin than the code uses, and moves it", async () => {
    const circuit = await lit(blink, { pin: "d6" });
    const report = look(circuit);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.wrongPin:l", where: "wiring", move: { from: "d6", to: "d5" } } });
    expect(repaired(circuit, report)).toBe(true);
  });
  it("finds a button at another pin than the code reads, and moves it", async () => {
    const input = await lit(sketch(`${OUT} pinMode(3, INPUT_PULLUP);`, "digitalWrite(5, digitalRead(3) == LOW);"), button);
    const report = look(input);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.wrongInput:u.d3", where: "wiring" } });
    expect(repaired(input, report)).toBe(true);
  });
  it("says it is the wiring, and that the code did its part", async () => {
    const back = await lit(blink, { back: true });
    const report = look(back);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "backwards:l", where: "wiring" } });
    expect(report.ids).toContain("code.did:u.d5");
    expect(repaired(back, report)).toBe(true);
  });
  it("says an input is left open", async () => {
    const open = await lit(sketch(`${OUT} pinMode(2, INPUT);`, "digitalWrite(5, digitalRead(2) == LOW);"), button);
    const report = look(open);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "floating:u.d2", where: "wiring" } });
    expect(repaired(open, report)).toBe(true);
  });
  it("sees a motor pull the board's power down until it starts again", async () => {
    const circuit = await coded(sketch(`${OUT} ${ON}`), wire("x", { v: ["bench", { volts: 7, most: 0.15 }], u: ["uno", { by: "code", usb: "no" }], q: ["nmos"], r1: ["resistor", { ohms: 220 }], r2: ["resistor", { ohms: 10000 }], m: ["motor"], d: ["schottky"] }, ["v.plus u.vin m.1 d.k", "u.d5 r1.1", "r1.2 r2.1 q.g", "m.2 d.a q.d", "v.minus q.s r2.2 u.gnd"]));
    const report = look(circuit);
    expect(report).toMatchObject({ verdict: "fail", first: { id: "code.dips:u", where: "wiring" } });
    expect(repaired(circuit, report)).toBe(true);
  });
});
