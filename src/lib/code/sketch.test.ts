import { describe, expect, it } from "vitest";
import { build } from "./testing";
import { functions } from "./sketch";

const names = (code: string) => functions(code).map((item) => item.name);
describe("functions in the code", () => {
  it("finds those at the top, however they are written", () => {
    expect(names("void setup() {}\nint twice(int a)\n{\n  if (a > 1) { return 2 * a; }\n  return a;\n}\nunsigned long *near (int a[], char (&b)[3]) {}\nstd_vector<int> list() {}\n// void no() {}\nconst char* text = \"void nor() {\";\nvoid loop(void) {}"))
      .toEqual(["setup", "twice", "near", "list", "loop"]);
  });
  it("leaves out what only looks like one", () => {
    expect(names("struct Point { int x; };\nenum State { ON, OFF };\nint list[] = { 1, 2 };\nvoid Servo2::turn() {}\nint sum(int a = 2) {}\nnamespace a { void in() {} }\nbreak() {}")).toEqual([]);
  });
  it("promises them on one line", () => {
    expect(functions("int  twice(int a,\n  int b) {}")[0]).toEqual({ at: 0, promise: "int twice(int a, int b);", name: "twice" });
  });
  it("is quick with prose, brackets and long code", () => {
    const from = performance.now();
    const words = "here is the code that you asked for and it blinks a light on the board ".repeat(40);
    expect(names(`${words}\nvoid setup() {}`)).toEqual(["setup"]);
    expect(names(`${words}\nvoid setup() {}`.replace("setup()", `setup(${"(".repeat(5000)}`))).toEqual([]);
    expect(names("void f() {{}}\n".repeat(3500))).toHaveLength(3500);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});

describe("functions used before they are written", { timeout: 40_000 }, () => {
  const wrong = async (code: string) => (await build(code)).mistakes.filter((item) => !item.mild);
  it("takes a name that is given its value further down", async () => {
    expect(await wrong("void setup() {}\nvoid loop() { static int p[3]; blink(p); }\n#define MORE 2\n#define COUNT (MORE + 1) // three\nvoid blink(int (&pins)[COUNT]) { pins[0] = COUNT; }\n")).toEqual([]);
  });
  it("is not put off by a first function that is left out", async () => {
    expect(await wrong("#ifdef DEBUG\nvoid note(Missing a) {}\n#endif\nvoid setup() { later(); }\nvoid loop() {}\nvoid later() {}\n")).toEqual([]);
    expect(await wrong("#if 0\nint pick() { return 1; }\n#else\nlong pick() { return after(); }\n#endif\nvoid setup() { pick(); }\nvoid loop() {}\nint after() { return 2; }\n")).toEqual([]);
  });
  it("works inside a guard around everything", async () => {
    expect(await wrong("#ifndef ONCE\n#define ONCE\n#include <Servo.h>\nvoid setup() { Servo s; turn(s); }\nvoid loop() {}\nvoid turn(Servo &s) { s.write(9); }\n#endif\n")).toEqual([]);
  });
  it("still names the right line", async () => {
    expect((await wrong("#ifdef DEBUG\nvoid note() {}\n#endif\nvoid setup() {}\nvoid loop() {\n  ledd = 3;\n}\n"))[0]).toMatchObject({ line: 6, column: 3 });
  });
});
