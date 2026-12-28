import { describe, expect, it } from "vitest";
import { button, coded, lit, look, ON, OUT, sketch, uno } from "./codeTesting";
import { wire } from "./doc";

/** Things people often build that work on a real board, so they have to work here. */
const OFF = "digitalWrite(5, LOW);";
const low = (code: string, nets: string[] = []) => coded(code, wire("x", { u: uno, r: ["resistor", { ohms: 330 }], l: ["led"] }, ["u.5v l.a", "l.k r.1", "r.2 u.d5", ...nets]));
const fails = (report: ReturnType<typeof look>) => report.findings.filter((item) => item.level === "fail").map((item) => item.id);

describe("what works on a real board passes", { timeout: 40_000 }, () => {
  it("light that comes on when the button is let go", async () => {
    const report = look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, "int now = digitalRead(2);\nif (was == LOW && now == HIGH) {\n  on = !on;\n  digitalWrite(5, on);\n  delay(30);\n}\nwas = now;", "bool on = false;\nint was = HIGH;\n"), button));
    expect(report).toMatchObject({ verdict: "pass" });
    expect(look(await lit(sketch(`${OUT} pinMode(2, INPUT_PULLUP);`, `while (digitalRead(2) == HIGH) {}\nwhile (digitalRead(2) == LOW) {}\n${ON}\ndelay(200);\n${OFF}`), button))).toMatchObject({ verdict: "pass" });
  });
  it("a short flash, and the faintest setting", async () => {
    for (const ms of [2, 5, 10]) expect(look(await lit(sketch(OUT, `${ON}\ndelay(${ms});\n${OFF}\ndelay(990);`))).verdict, `${ms}`).toBe("pass");
    expect(look(await lit(sketch("", "analogWrite(9, 1);\ndelay(20);"), { pin: "d9" }))).toMatchObject({ verdict: "pass" });
  });
  it("but not a flash no one can see", async () => {
    expect(look(await lit(sketch(OUT, `${ON}\n${OFF}\ndelay(1000);`)))).toMatchObject({ verdict: "fail", first: { id: "code.brief:l", where: "code" } });
  });
  it("a random start from an empty pin", async () => {
    const report = look(await lit(sketch(`${OUT} randomSeed(analogRead(A0));`, `${ON}\ndelay(random(50, 200));\n${OFF}\ndelay(random(50, 200));`)));
    expect(report).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("the pull-up as it was turned on before INPUT_PULLUP", async () => {
    expect(look(await lit(sketch(`${OUT} pinMode(2, INPUT); digitalWrite(2, HIGH);`, "digitalWrite(5, !digitalRead(2));"), button))).toMatchObject({ verdict: "pass", ids: ["works:l"] });
  });
  it("an LED from 5V to a pin, without a wire on GND", async () => {
    const blink = sketch(OUT, `${ON}\ndelay(300);\n${OFF}\ndelay(300);`);
    expect(look(await low(blink))).toMatchObject({ verdict: "pass" });
    expect(look(await low(blink, ["u.gnd u.gnd2"]))).toMatchObject({ verdict: "pass" });
  });
  it("a motor at part speed, and one that turns round", async () => {
    const drive = (code: string) => coded(code, wire("x", { b: ["aa", { cells: "4" }], u: uno, d: ["driver2"], m: ["motor"], c1: ["cap", { uf: 100 }], c2: ["cap", { uf: 10 }] }, ["b.plus d.vm c1.1", "b.minus d.gnd u.gnd c1.2 c2.2", "u.5v d.vcc d.stby c2.1", "u.d7 d.ain1", "u.d8 d.ain2", "u.d9 d.pwma", "d.ao1 m.1", "d.ao2 m.2"]));
    const pins = "pinMode(7, OUTPUT); pinMode(8, OUTPUT); pinMode(9, OUTPUT);";
    expect(fails(look(await drive(sketch(pins, "digitalWrite(7, HIGH);\ndigitalWrite(8, LOW);\nanalogWrite(9, 150);\ndelay(50);"))))).toEqual([]);
    expect(fails(look(await drive(sketch(pins, "digitalWrite(7, HIGH);\ndigitalWrite(8, LOW);\nanalogWrite(9, 180);\ndelay(600);\ndigitalWrite(7, LOW);\ndigitalWrite(8, HIGH);\ndelay(600);"))))).toEqual([]);
    // And when the code tells the driver to brake, it is the code.
    const brake = look(await drive(sketch(pins, "digitalWrite(7, HIGH);\ndigitalWrite(8, HIGH);\nanalogWrite(9, 150);\ndelay(50);")));
    expect(brake).toMatchObject({ verdict: "fail", headline: { key: "circuit.work.idle" }, first: { id: "code.never:m", where: "code" } });
    expect(look(await drive(sketch(pins, "digitalWrite(7, HIGH);\ndelay(50);")))).toMatchObject({ verdict: "fail", first: { id: "code.never:m", where: "code", text: { vars: { pin: { pin: "d9" }, level: "HIGH" } } } });
  });
  it("a buzzer straight on a pin, with a word of advice", async () => {
    const report = look(await coded(sketch("pinMode(8, OUTPUT);", "digitalWrite(8, HIGH);\ndelay(200);\ndigitalWrite(8, LOW);\ndelay(200);"), wire("x", { u: uno, z: ["buzzer"] }, ["u.d8 z.a", "z.k u.gnd"])));
    expect(report.verdict).toBe("pass");
    const steady = look(await coded(sketch("pinMode(8, OUTPUT);", "digitalWrite(8, HIGH);"), wire("x", { u: uno, z: ["buzzer"] }, ["u.d8 z.a", "z.k u.gnd"])));
    expect(steady).toMatchObject({ verdict: "pass" });
    expect(steady.findings).toContainEqual(expect.objectContaining({ level: "warn", text: expect.objectContaining({ key: "circuit.limit.pinWise" }) }));
  });
  it("a restart on purpose", async () => {
    expect(look(await lit(sketch(OUT, `${ON}\ndelay(300);\n${OFF}\ndelay(300);\nresetFunc();`, "void (*resetFunc)(void) = 0;\n")))).toMatchObject({ verdict: "pass", ids: expect.arrayContaining(["code.restarts:u"]) });
    expect(look(await lit(sketch(`${OUT} wdt_enable(WDTO_500MS);`, `${ON}\ndelay(300);\n${OFF}\ndelay(300);`, "#include <avr/wdt.h>\n")))).toMatchObject({ verdict: "pass", ids: expect.arrayContaining(["code.watchdog:u"]) });
  });
  it("a board with nothing on it: its own light and its messages", async () => {
    const bare = wire("x", { u: uno }, []);
    expect(look(await coded(sketch("pinMode(LED_BUILTIN, OUTPUT);", "digitalWrite(LED_BUILTIN, HIGH);\ndelay(200);\ndigitalWrite(LED_BUILTIN, LOW);\ndelay(200);"), bare))).toMatchObject({ verdict: "pass", ids: expect.arrayContaining(["ownLight:u"]) });
    expect(look(await coded(sketch("Serial.begin(9600);", "Serial.println(millis());\ndelay(200);"), bare))).toMatchObject({ verdict: "pass", ids: expect.arrayContaining(["speaks:u"]) });
    expect(look(await coded(sketch("", "delay(10);"), bare))).toMatchObject({ verdict: "unknown" });
  });
  it("an interrupt that is only ready after a while", async () => {
    const report = look(await lit(sketch(`${OUT} delay(1500); pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), hit, FALLING);`, "digitalWrite(5, on);", "volatile bool on = false;\nvoid hit() {\n  on = true;\n}\n"), button));
    expect(report.verdict).toBe("pass");
    expect(report.ids.filter((id) => id.startsWith("noEffect"))).toEqual([]);
  });
});
