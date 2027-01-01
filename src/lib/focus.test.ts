import { describe, expect, it } from "vitest";
import { goOn, type Place } from "./focus";

/** Just enough of a page to walk through. */
type Fake = { tagName: string; name: string; children: Fake[]; className: string; disabled: boolean; hidden?: boolean; parent?: Fake; getAttribute: (key: string) => string | null; matches: (list: string) => boolean; querySelectorAll: (list: string) => Fake[] };
function el(tag: string, name = "", children: Fake[] = [], more: { className?: string; role?: string; disabled?: boolean; hidden?: boolean } = {}): Fake {
  const matches = (list: string) => list.split(",").map((item) => item.trim()).includes(tag);
  const me: Fake = {
    tagName: tag.toUpperCase(), name, children, className: more.className ?? "", disabled: more.disabled ?? false, hidden: more.hidden, matches,
    getAttribute: (key) => (key === "role" ? more.role ?? null : null),
    querySelectorAll: (list) => children.flatMap((item) => [...(item.matches(list) ? [item] : []), ...item.querySelectorAll(list)]),
  };
  return me;
}
const go = (path: [Fake, number][], added: Fake[] = [], stays = false) => {
  const found = goOn(path.map(([host, index]) => ({ host, index })) as unknown as Place[], added as unknown as Element[], stays, (item) => !(item as unknown as Fake).hidden);
  return found && [(found.to as unknown as Fake).name, found.opened];
};
const gone = (tag: string) => el(tag, "", [], { hidden: true });

describe("where the keyboard goes on when the thing that was pressed is gone", () => {
  it("goes to a quest that opened one place before the list it came from", () => {
    const quest = el("section", "", [el("button", "back"), el("h2", "quest")]);
    const page = el("div", "", [el("h1", "page"), quest, el("section", "", [el("h2", "packs")])]);
    // The list was the third thing on the page, after a line of text. Now the packs stand there.
    expect(go([[gone("li"), 0], [gone("ol"), 0], [page, 2]], [quest])).toEqual(["quest", true]);
  });
  it("goes to the first control of an empty desk, not to the files below it", () => {
    const bar = el("div", "", [el("button", "add")]);
    const page = el("div", "", [bar, el("section", "", [el("h2", "files")])]);
    expect(go([[gone("ul"), 1], [page, 0]], [bar])).toEqual(["add", true]);
  });
  it("goes to a form that opened far from the row of buttons", () => {
    const form = el("form", "", [el("h2", "make it")]);
    const row = el("div", "", [el("button", "download")], { className: "build-row" });
    const files = el("section", "", [el("h2", "files"), row]);
    expect(go([[row, 0], [files, 1], [el("div", "", [form, files]), 1]], [form])).toEqual(["make it", true]);
    // Nothing opened: the next button of the row, even if a message came up.
    expect(go([[row, 0], [files, 1]], [el("div", "", [el("button", "close")], { role: "status" })])).toEqual(["download", false]);
    expect(go([[row, 0], [files, 1]], [el("p", "", [el("button", "other")])])).toEqual(["download", false]);
  });
  it("goes to the one beside it when it is only switched off", () => {
    const tools = el("div", "", [el("button", "smaller", [], { disabled: true }), el("button", "bigger"), el("button", "all", [], { disabled: true }), el("p")]);
    const page = el("div", "", [el("h2", "try it"), tools]);
    expect(go([[tools, 2], [page, 1]], [], true)).toEqual(["bigger", false]);
  });
  it("still goes to the next line of a list, and to the heading when the list is empty", () => {
    const list = el("ul", "", [el("li", "", [el("button", "first")]), el("li", "", [el("button", "second")])]);
    const result = el("section", "", [el("h3", "new result")]);
    expect(go([[gone("li"), 0], [list, 1]], [result])).toEqual(["second", false]);
    expect(go([[gone("li"), 0], [list, 2]], [result])).toEqual(["second", false]);
    const empty = el("section", "", [el("h2", "mine"), el("p")]);
    expect(go([[gone("li"), 0], [gone("ul"), 0], [empty, 1]], [])).toEqual(["mine", false]);
  });
});
