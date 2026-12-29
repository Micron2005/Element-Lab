import { beforeAll, describe, expect, it } from "vitest";
import { codeEn, codeEs } from "../i18n/messages/code";
import { build } from "./testing";

/** Slips people make, given to the real compiler. Each has to come back as the right mistake on the right line. */
const S = "void setup() {\n  pinMode(13, OUTPUT);\n}\n", L = "void loop() {}\n";
const CODE = {
 semi1: "int a = 5\n"+S+L, semi2: "int a\n"+S+L, semi3: "void setup() {\n  pinMode(13, OUTPUT)\n\n  // light on\n  digitalWrite(13, HIGH);\n}\n"+L, semi4: "void setup() {\n  int x = 5\n}\n"+L, semi5:"void setup() {\n  Serial.begin(9600)\n}\n"+L,
 brace1: "void setup() {\n  if (true) {\n    pinMode(13, OUTPUT);\n}\nvoid loop() {\n  delay(5);\n}\n", brace2: "void setup() {\n  pinMode(13, OUTPUT);\n\n"+L, brace3: S+"void loop() {\n  if (digitalRead(2)) {\n    delay(5);\n}\n",
 extra: "void setup() {\n  pinMode(13, OUTPUT);\n  }\n}\n"+L, name1: "void setup() {\n  digitalwrite(13, HIGH);\n}\n"+L, name2: "int ledPin = 13;\nvoid setup() {\n  pinMode(ledpin, OUTPUT);\n  pinMode(ledPin, OUTPUT);\n}\n"+L, name3: "void setup() {\n  speed = 5;\n}\n"+L, name4:"void setup() {\n  pinMode(13, OUTPT);\n}\n"+L,
 paren: "void setup() {\n  pinMode(13, OUTPUT;\n}\n"+L, eq: S+"void loop() {\n  if (digitalRead(2) = HIGH) {\n  }\n}\n", eq2: "int s = 0;\n"+S+"void loop() {\n  if (s = 1) {\n    delay(1);\n  }\n}\n", konst:"const int p = 5;\nvoid setup() {\n  p = 6;\n}\n"+L,
 few: "void setup() {\n  pinMode(13);\n}\n"+L, many: "void setup() {\n  delay(13, 5);\n}\n"+L, member: "void setup() {\n  Serial.prnt(5);\n}\n"+L, lib: "#include <WiFi.h>\n"+S+L, lib2: "#include <servo.h>\n"+S+L, quote: "void setup() {\n  Serial.println(\"hi);\n}\n"+L, single: "void setup() {\n  Serial.println('hello');\n}\n"+L,
 outside: "pinMode(13, OUTPUT);\n"+S+L, outside2: "int a;\na = 5;\n"+S+L, outside3:"Serial.begin(9600);\n"+S+L, twice: "int a = 1;\nint a = 2;\n"+S+L, twice2: S+S+L, stray: "void setup() {\n  Serial.println(\u201chi\u201d);\n}\n"+L, empty: S+"void loop() {\n  if (digitalRead(2) == HIGH);\n  {\n    delay(5);\n  }\n}\n",
 big: "void setup() {\n  byte b = 300;\n  int c = 40000 * 2;\n  analogWrite(3, b + c);\n}\n"+L, ret: "int f() {\n}\n"+S+L, kind: "void setup() {\n  int x = \"5\";\n  delay(x);\n}\n"+L, unset: "void setup() {\n  int x;\n  delay(x);\n}\n"+L, servo: "Servo arm;\n"+S+L, noservo:"void setup() {\n  Servo arm;\n}\n"+L,
 order: S+"void loop() {\n  spin(2);\n}\nvoid spin(int n) {\n  delay(n);\n}\n", typ: "itn a = 5;\n"+S+L, elsee: S+"void loop() {\n  if (digitalRead(2) == HIGH)\n    delay(1);\n    delay(2);\n  else\n    delay(3);\n}\n", guard: S+"void loop() {\n  if (digitalRead(2) == HIGH)\n    delay(1);\n    delay(2);\n}\n", fors: S+"void loop() {\n  for (int i = 0, i < 5, i++) {\n    delay(1);\n  }\n}\n",
 isr: "volatile int n = 0;\nISR(TIMER1_OVF_vect) { n++; }\nstruct P { int x; };\nint add(P p, int (*f)(int)) { return p.x; }\nclass Q { public: void go() { } };\n"+S+L,
};
/** What each should say: "mistake@line name>better", with ~ for one that does not stop it. */
const SAID: Record<keyof typeof CODE, string> = {
  semi1: "semicolon@1",
  semi2: "semicolon@1",
  semi3: "semicolon@2",
  semi4: "semicolon@2",
  semi5: "semicolon@2",
  brace1: "unclosed@2",
  brace2: "unclosed@1",
  brace3: "unclosed@5",
  extra: "extraBrace@4",
  name1: "spelling@2 digitalwrite>digitalWrite",
  name2: "spelling@3 ledpin>ledPin",
  name3: "name@2 speed",
  name4: "spelling@2 OUTPT>OUTPUT",
  paren: "paren@2",
  eq: "fixed@5",
  eq2: "~assign@6",
  konst: "fixed@3 p",
  few: "few@2 pinMode",
  many: "many@2 delay",
  member: "spelling@2 prnt>print",
  lib: "library@1 WiFi.h",
  lib2: "libraryName@1 servo.h>Servo.h",
  quote: "quote@2",
  single: "~singleQuotes@2",
  outside: "outside@1",
  outside2: "outside@2 a",
  outside3: "outside@1 Serial",
  twice: "twice@2 a",
  twice2: "twice@4 setup",
  stray: "stray@2",
  empty: "~emptyBody@5",
  big: "~overflow@2, ~overflow@3",
  ret: "~noReturn@2",
  kind: "~kind@2",
  unset: "~unset@3 x",
  servo: "needsLibrary@1 Servo",
  noservo: "needsLibrary@2 Servo",
  order: "",
  typ: "spelling@1 itn>int",
  elsee: "elseAlone@8, ~guard@7 if",
  guard: "~guard@7 if",
  fors: "forParts@5",
  isr: "",
};
const say = (made: Awaited<ReturnType<typeof build>>) => made.mistakes.map((m) => `${m.mild ? "~" : ""}${m.id}@${m.line}${m.name ? ` ${m.name}` : ""}${m.better ? `>${m.better}` : ""}`).join(", ");

describe("mistakes", () => {
  beforeAll(async () => { await build(S + L); }, 30_000);
  it.each(Object.keys(CODE) as (keyof typeof CODE)[])("%s", async (name) => {
    const made = await build(CODE[name]);
    expect(say(made)).toBe(SAID[name]);
    // It is on the board, or there is a reason why not.
    expect(Boolean(made.program)).toBe(made.mistakes.every((item) => item.mild));
  });
  it("says when it does not fit", async () => {
    expect(say(await build(`long big[600];\nvoid setup() {\n  big[millis() % 600] = 1;\n  Serial.println(big[3]);\n}\n${L}`))).toBe("tooMuch@0");
    expect(say(await build(`char some[1700];\nvoid setup() {\n  some[millis() % 1700] = 1;\n  Serial.println(some[3]);\n}\n${L}`))).toBe("~littleLeft@0");
    expect(say(await build(`const char big[] PROGMEM = {${"1,".repeat(9000)}1};\nconst char more[] PROGMEM = {${"2,".repeat(9000)}2};\nconst char most[] PROGMEM = {${"3,".repeat(15000)}3};\n${S.replace("13", "pgm_read_byte(big + millis()) + pgm_read_byte(more + millis()) + pgm_read_byte(most + millis())")}${L}`))).toBe("tooLong@0");
  });
  it("needs setup and loop", async () => {
    expect(say(await build(S))).toBe("noLoop@0 loop");
    expect(say(await build(L))).toBe("noSetup@0 setup");
    expect(say(await build(`void spin(int n);\nvoid setup() {\n  spin(2);\n}\n${L}`))).toBe("notWritten@3 spin");
  });
  it("has words for every mistake in both languages", () => {
    const ids = [...new Set([...Object.values(SAID).flatMap((said) => said.match(/\w+(?=@)/g) ?? []), "openParen", "type", "member", "match", "zero", "noLoop", "noSetup", "notWritten", "tooLong", "tooMuch", "littleLeft", "endless", "gaveUp", "other"])];
    for (const book of [codeEn, codeEs] as Record<string, string>[]) expect(ids.filter((id) => !book[`code.mistake.${id}`])).toEqual([]);
  });
});
