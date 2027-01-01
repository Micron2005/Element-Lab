import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { codeEn, codeEs } from "../i18n/messages/code";
import { example, EXAMPLES } from "../code/examples";
import { check, nearest } from "./check";
import { compile } from "./compile";
import { parse } from "./parse";
import { runPlain } from "./plain";

/** Compared with MicroPython itself, the version that goes onto the boards, built to run here. */
let load: typeof import("@micropython/micropython-webassembly-pyscript/micropython.mjs").loadMicroPython;
const samples = (name: string) => readFileSync(`${process.cwd()}/src/lib/python/samples/${name}.txt`, "utf8").trimEnd().split("\n#####\n");
/** Addresses and the name of the file differ from run to run. */
const tidy = (text: string) => text.replace(/Traceback[^\n]*\n/g, "").replace(/File "(<stdin>|main.py)"/g, "File").replace(/0x[0-9a-f]+/g, "0x").replace(/ at [0-9a-f]+>/g, " at>").trim();

beforeAll(async () => { ({ loadMicroPython: load } = await import("@micropython/micropython-webassembly-pyscript/micropython.mjs")); });

describe("Python as on the board", () => {
  it("prints what MicroPython prints", async () => {
    // The last lot was put together at random, to try combinations nobody would think of.
    for (const code of [...samples("programs"), ...samples("random")]) {
      let said = "";
      const real = await load({ stdout: (line) => { said += `${line}\n`; }, linebuffer: true });
      try { real.runPython(code); } catch (error) { said += (error as Error).message; }
      expect(tidy(runPlain(code)), code).toBe(tidy(said));
    }
  }, 60_000);

  it("accepts and refuses the same code", async () => {
    const real = await load({ stdout: () => undefined });
    const plain = (code: string) => JSON.stringify(code).replace(/[\u0080-\uffff]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`);
    const fine = (f: () => unknown) => { try { f(); return true; } catch { return false; } };
    for (const code of samples("accepted")) expect(fine(() => compile(parse(code))), code).toBe(fine(() => real.runPython(`def _c(s):\n compile(s, 'm', 'exec')\n_c(${plain(code)})`)));
  });

  it("has words in both languages for every mistake", () => {
    const wrong = [...samples("accepted"), ...samples("mistakes")].flatMap((code) => check(code).mistakes);
    expect(new Set(wrong.map((item) => item.id)).size).toBeGreaterThan(45);
    for (const code of samples("mistakes")) expect(check(code).mistakes.length, code).toBeGreaterThan(0);
    for (const book of [codeEn, codeEs] as Record<string, string>[]) for (const { id, better, name } of wrong) {
      const text = book[`code.mistake.${id}${["py.name", "py.sign", "py.closing"].includes(id) && !better ? "Alone" : ""}`];
      expect(text, id).toBeTruthy();
      if (text.includes("{better}")) expect(better, `${id} ${name}`).toBeTruthy();
      if (text.includes("{name}")) expect(name, id).toBeTruthy();
    }
  });

  it("finds a name nobody made before it runs", () => {
    expect(check("from machine import Pin\nled = Pin(15, Pin.OUT)\nldd.on()\n").mistakes).toMatchObject([{ id: "py.name", line: 3, name: "ldd", better: "led", mild: true }]);
    expect(check("p = Pin(15)\n").mistakes).toMatchObject([{ id: "py.needsImport", name: "Pin" }]);
    expect(check("def f(a, *b, **c):\n    global z\n    z = [x for x in b if x != a]\n    return len(z), c\nprint(f(1), z, __name__)\ntry:\n    pass\nexcept OSError as e:\n    print(e)\n").mistakes).toEqual([]);
  });

  it("spelling help prefers what the program has, and two letters that changed places are one slip", () => {
    const better = (code: string) => check(code).mistakes.map((item) => `${item.name}>${item.better}`);
    // Round 8 A10: "type" is two letters from "tmie" as well, and came first.
    expect(better("from machine import Pin\nimport time\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n    tmie.sleep(1)\n")).toEqual(["tmie>time"]);
    // As close to a name of the program as to one every program has: the program's own.
    expect(better("tipe = 3\nprint(tspe)\n")).toEqual(["tspe>tipe"]);
    expect(better("def blink(n):\n    pass\nblnik(3)\n")).toEqual(["blnik>blink"]);
    // A name inside the function it is used in counts as the program's.
    expect(better("def f():\n    count = 1\n    return cuont\nprint(f())\n")).toEqual(["cuont>count"]);
    // One that every program has still wins when it is closer.
    expect(better("pin = 3\nprit(pin)\n")).toEqual(["prit>print"]);
    expect(nearest("abcd", ["badc", "abdc"])).toBe("abdc");
    expect(nearest("zzzz", ["time", "type"])).toBe("");
  });

  it("has nothing to say about its own examples", () => {
    for (const board of ["pico", "esp32"]) for (const id of EXAMPLES) for (const locale of ["en", "es"]) {
      const code = example(id, locale, board);
      expect(code).not.toMatch(/\$\d|\b(?:LIGHT|KNOB|SERVO|VOLTS|undefined)\b/);
      expect(check(code).mistakes, `${board} ${id}`).toEqual([]);
    }
  });
});
