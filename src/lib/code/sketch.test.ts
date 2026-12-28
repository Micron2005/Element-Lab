import { describe, expect, it } from "vitest";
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
