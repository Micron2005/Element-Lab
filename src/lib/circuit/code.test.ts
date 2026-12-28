import { describe, expect, it } from "vitest";
import { codeEn } from "../i18n/messages/code";
import { cleanCircuit, fromFile, LIMITS, toFile } from "./clean";
import { blink, button, coded, lit, look, ON, OUT, read, sketch, uno, type Parts } from "./codeTesting";
import { wire } from "./doc";
import { runTest } from "./tests";
import { asLoaded, buildKey, takeFix, testKey } from "./view";

describe("a board that runs code", { timeout: 40_000 }, () => {
  it("passes when code and wiring agree", async () => {
    expect(look(await lit(blink))).toMatchObject({ verdict: "pass" });
    const pressed = await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "digitalWrite(5, digitalRead(2) == LOW);"), button);
    expect(look(pressed)).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("sees a button that switches between on and off", async () => {
    expect(look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "int now = digitalRead(2);\nif (was == HIGH && now == LOW) on = !on;\nwas = now;\ndigitalWrite(5, on);\ndelay(20);", "bool on = false;\nint was = HIGH;\n"), button))).toMatchObject({ verdict: "pass" });
  });
  it("lets code look at the light only once, as it starts", async () => {
    const light = { parts: { p: ["ldr"], q: ["resistor", { ohms: 10000 }] } as Parts, nets: ["u.5v p.1", "p.2 q.1 u.a0", "q.2 u.gnd2"] };
    expect(look(await lit(sketch(`${OUT} if (analogRead(A0) > 500) ${ON}`), light))).toMatchObject({ verdict: "pass", ids: ["works:l"] });
    expect(look(await lit(sketch(`${OUT} if (analogRead(A0) < 200) ${ON}`), light))).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("waits for code that takes its time", async () => {
    expect(look(await lit(sketch(`${OUT} delay(4000);`, ON)))).toMatchObject({ verdict: "pass" });
  });
  it("never guesses about what it did not get to see", async () => {
    expect(look(await lit(sketch(`${OUT}\ndelay(60000);`, ON)))).toMatchObject({ verdict: "unknown", blame: "limit", first: { id: "code.waiting:l", text: { vars: { line: { vars: { n: 3 } } } } } });
  });
  it("knows a loop that never ends", async () => {
    expect(look(await lit(sketch(`${OUT}\nwhile (true) {}`, ON)))).toMatchObject({ verdict: "fail", first: { id: "code.endless:l", where: "code", text: { vars: { line: { vars: { n: 2 } } } } } });
  });

  it("says it is the code", async () => {
    expect(look(await lit(sketch("", ON)))).toMatchObject({ verdict: "fail", first: { id: "code.noPinMode:u.d5", where: "code" } });
    expect(look(await lit(sketch("", "delay(300);")))).toMatchObject({ verdict: "fail", first: { id: "code.neverUsed:l", where: "code" } });
    expect(look(await lit(sketch("", "analogWrite(7, 100);\ndelay(20);"), { pin: "d7" }))).toMatchObject({ verdict: "fail", first: { id: "code.cannotDim:u.d7", where: "code" } });
    expect(look(await lit(sketch(`${OUT} ${ON} deep(1);`, "", "int deep(int n) {\n  volatile char big[100];\n  big[n % 100] = n;\n  return deep(n + 1) + big[3];\n}\n")))).toMatchObject({ verdict: "fail", first: { id: "code.full:u", where: "code" } });
  });
  it("sees a pin that has to give more than it can", async () => {
    expect(look(await coded(sketch(`${OUT} ${ON}`), wire("x", { u: uno, m: ["motor"] }, ["u.d5 m.1", "m.2 u.gnd"]))).ids).toContain("limit:u:pin");
  });
  it("warns about what works here and lets people down later", async () => {
    expect(look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "digitalWrite(5, digitalRead(2) == LOW);\ndelay(1000);"), button)).ids).toContain("code.slowLook:u.d2");
    expect(look(await lit(sketch(`${OUT} Serial.println("hi");`, `${ON} delay(9);`))).ids).toContain("code.unsent:u");
    expect(look(await lit(sketch("Serial.begin(9600); pinMode(1, OUTPUT);", "Serial.println(5); delay(50);"), { pin: "d1" })).ids).toContain("code.serialPins:u.d1");
    expect(look(await lit(sketch("pinMode(9, OUTPUT); arm.attach(3);", "analogWrite(9, 200); delay(20);", "#include <Servo.h>\nServo arm;\n"), { pin: "d9" })).ids).toContain("code.servoTakes:u.d9");
    expect(look(await lit(sketch(OUT, "analogWrite(5, 300); delay(20);"))).ids).toContain("code.dimRange:u.d5");
  });

  it("does not test a board that has no program", async () => {
    const circuit = asLoaded(await lit(blink), new Map());
    for (const test of ["work", "burn"] as const) { const report = runTest(circuit, test); read(circuit, report); expect(report).toMatchObject({ verdict: "unknown", blame: "design" }); }
  });
  it("tests what is on the board, not what is being typed", async () => {
    const circuit = await lit(blink);
    const typing = { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code: "void set" } : part)) };
    const loaded = new Map([["u", blink]]);
    expect(asLoaded(typing, loaded)).toEqual(circuit);
    expect(buildKey(asLoaded(typing, loaded))).toBe(buildKey(circuit));
    expect(testKey(asLoaded(typing, new Map([["u", sketch(OUT)]])))).not.toBe(testKey(circuit));
    // A fix is worked out for the code on the board, and leaves the text alone.
    expect(takeFix(typing, circuit).parts[0].code).toBe("void set");
  });
});

describe("code in a file or a link", () => {
  const circuit = { ...wire("x", { u: uno, p: ["pico"] }, []) };
  const withCode = (code: unknown) => cleanCircuit({ ...circuit, parts: circuit.parts.map((part) => ({ ...part, code })) })!;
  it("keeps lines, tabs and accents", async () => {
    const code = "// año\n\tint a;\n";
    expect(withCode(code).parts.map((part) => part.code)).toEqual([code, undefined]);
    expect(fromFile(toFile(withCode(code)))!.parts[0].code).toBe(code);
    expect(withCode("a\r\nb\rc").parts[0].code).toBe("a\nb\nc");
  });
  it("takes out what could mislead, and what is too long", () => {
    expect(withCode("a\u202eb\u0000c").parts[0].code).toBe("abc");
    expect(withCode("x".repeat(LIMITS.code + 5)).parts[0].code).toHaveLength(LIMITS.code);
    expect(withCode({ evil: 1 }).parts[0].code).toBeUndefined();
  });
  it("names the libraries it has", () => expect(codeEn["code.mistake.library"]).toMatch(/Servo\.h.*Stepper\.h.*EEPROM\.h/));
});
