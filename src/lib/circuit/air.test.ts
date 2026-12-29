import { describe, expect, it } from "vitest";
import { check } from "../python/check";
import { programs } from "../code/brains";
import { AIR_DEMOS, airDemo } from "./airDemos";
import { wire } from "./doc";
import { findFixes } from "./fix";
import { runTest } from "./tests";
import type { Circuit } from "./types";

const ready = (circuit: Circuit) => { for (const part of circuit.parts) if (part.code) { const { program, mistakes } = check(part.code); expect(mistakes).toEqual([]); programs.set(part.code, program!); } return circuit; };
const SERVER = (ssid: string, password: string) => `import network, socket, time\nfrom machine import Pin\nled = Pin(15, Pin.OUT)\nwlan = network.WLAN(network.STA_IF)\nwlan.active(True)\nwlan.connect("${ssid}", "${password}")\nwhile not wlan.isconnected():\n    time.sleep(0.5)\ns = socket.socket()\ns.bind(("", 80))\ns.listen(1)\nwhile True:\n    c, a = s.accept()\n    if b"/on" in c.recv(1024): led.on()\n    c.send("HTTP/1.0 200 OK\\r\\n\\r\\n<a href='/on'>on</a>")\n    c.close()\n`;
const lamp = (code: string, options: Record<string, string>, more: Parameters<typeof wire>[1]) => { const made = wire("x", { u: ["pico", { by: "code", ...options }], r: ["resistor", { ohms: 330 }], l: ["led"], ...more }, ["u.gp15 r.1", "r.2 l.a", "l.k u.gnd"]); return ready({ ...made, parts: made.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) }); };
const W = { radio: "yes" };

describe("Wi-Fi and Bluetooth", { timeout: 60_000 }, () => {
  it.each(AIR_DEMOS.flatMap((id) => [[id, "en"], [id, "es"]] as const))("%s works (%s)", (id, locale) => {
    const report = runTest(ready(airDemo(id, id, locale)), "work");
    expect(report.findings.filter((item) => item.level !== "ok")).toEqual([]);
    expect(report.verdict).toBe("pass");
    expect(report.findings.map((item) => item.id)).toContain("works:l");
  });
  const cases: [string, Circuit, string, string][] = [
    ["the wrong password", lamp(SERVER("Home", "sunflower8"), W, { w: ["router"], h: ["phone"] }), "air.key:u", "pass"],
    ["another name", lamp(SERVER("home", "sunflower7"), W, { w: ["router"], h: ["phone"] }), "air.noNet:u", "pass"],
    ["no router at all", lamp(SERVER("Mine", "12345678"), W, { h: ["phone"] }), "air.noNet:u", "pass"],
    ["too far away", lamp(SERVER("Home", "sunflower7"), W, { w: ["router", { metres: 70, walls: 3 }], h: ["phone"] }), "air.far:u", "pass"],
    ["only 5 GHz", lamp(SERVER("Home", "sunflower7"), W, { w: ["router", { band: "five" }], h: ["phone"] }), "air.band:u", "pass"],
    ["nobody to open the page", lamp(SERVER("Home", "sunflower7"), W, { w: ["router"] }), "air.noPhone:u", "pass"],
    ["a Pico without a radio", lamp(SERVER("Home", "sunflower7"), {}, { w: ["router"], h: ["phone"] }), "code.noRadio:u", "pass"],
  ];
  it.each(cases)("%s is told, and the repair works", (_, circuit, id, verdict) => {
    const report = runTest(circuit, "work");
    expect(report.verdict).not.toBe("pass");
    expect(report.findings[0].id).toBe(id);
    const [fix] = findFixes(circuit, "work", report).fixes;
    expect(fix?.finding).toBe(id);
    expect(runTest(fix.circuit, "work").verdict).toBe(verdict);
  });
  it("a site nobody has written an answer for is unknown, not wrong", () => {
    const code = `import network, time, requests\nw = network.WLAN(network.STA_IF)\nw.active(True)\nw.connect("Home", "sunflower7")\nwhile not w.isconnected(): time.sleep(0.2)\nprint(requests.get("http://my.site/x").text)\n`;
    const made = wire("x", { u: ["pico", { by: "code", ...W }], w: ["router"] }, []);
    const report = runTest(ready({ ...made, parts: made.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) }), "work");
    expect(report.verdict).toBe("unknown");
    expect(report.findings[0].id).toBe("air.noAnswerYet:u.my.site/x");
  });
});
