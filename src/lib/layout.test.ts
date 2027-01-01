import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/accessibility.css", "utf8");
const block = (name: string) => css.match(new RegExp(`\\.${name}\\s*\\{[^}]*\\}`))![0];

describe("Z17-33: a panel that opens stays inside the window", () => {
  it("the display panel hangs from the right of the button, at every width", () => {
    const panel = block("display-panel");
    // Hung from the left it went past the right of the window, since its button sits at the right of the bar.
    expect(panel).toMatch(/right:\s*0/);
    expect(panel).toMatch(/left:\s*auto/);
    expect(panel).not.toMatch(/left:\s*0/);
    // And it is never wider than the window.
    expect(panel).toMatch(/width:\s*min\([^)]*100vw/);
  });
});
