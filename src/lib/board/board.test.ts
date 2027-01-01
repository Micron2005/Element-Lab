import { describe, expect, it } from "vitest";
import { cleanCircuit } from "../circuit/clean";
import { wire } from "../circuit/doc";
import { fromMotion, wireUp } from "../circuit/fromMotion";
import { partNames } from "../circuit/format";
import { airDemo } from "../circuit/airDemos";
import { STARTERS, starter } from "../circuit/starters";
import type { Circuit } from "../circuit/types";
import { plateFrom } from "../build/fromBoard";
import { boardEn, boardEs } from "../i18n/messages/board";
import { startOf } from "../motion/doc";
import { easyJob } from "../motion/size";
import { pinAmps } from "./amps";
import { checkBoard, type Problem } from "./check";
import { closest, drawCoils, lapsThatFit } from "./coil";
import { coilBoard, startBoard, withMaker } from "./doc";
import { warmer, widthFor } from "./heat";
import { autoRoute, finish, freeParts, look, makeBoard, repair, suggest, withLayers } from "./make";
import { coilLineOf, finestCoil, largestOf, leastGap, leastTrack, lineOf, MAKERS, ringLeastOf, ringOf } from "./makers";
import { lay } from "./netlist";
import { placement, shopping, table, valueOf } from "./parts";
import { drawsNothing, paint } from "./proof";
import { readGerber } from "./read";
import type { Board, Maker, XY } from "./types";
import { shareAmps } from "./share";
import { unzip, zip } from "./zip";

const built = (id: (typeof STARTERS)[number], more: Partial<Board> = {}) => {
  const circuit = starter(id, id);
  const { amps } = pinAmps(circuit);
  return { circuit, amps, ...makeBoard(circuit, suggest(circuit, startBoard(more), amps), amps) };
};
const coils = (more = {}) => {
  const design = startOf("coils", "motor");
  design.motor = { ...design.motor, coils: "board", magnet: "arc", layers: 2, ...more };
  const ready = fromMotion(easyJob(design));
  if ("why" in ready) throw new Error(ready.why);
  const { circuit } = wireUp(ready, "coils")!;
  return { circuit, id: circuit.parts.find((part) => part.kind.startsWith("own:"))!.id };
};

describe("boards from circuits", () => {
  for (const id of STARTERS) for (const style of ["easy", "small"] as const) it(`${id} with ${style} parts is joined, breaks no rule and its files match`, () => {
    const { circuit, board, checked } = built(id, { style });
    expect(checked.open).toEqual([]);
    expect(checked.problems.filter((item) => item.level === "fail")).toEqual([]);
    const { proof } = finish(circuit, board);
    expect(proof).toMatchObject({ ok: true, shorts: [], opens: [] });
  });
  it("leaves the router and the phone off the board", () => {
    const circuit = airDemo("webLamp", "x");
    expect(circuit.parts.map((part) => part.kind)).toEqual(expect.arrayContaining(["router", "phone"]));
    const { board, checked } = makeBoard(circuit, suggest(circuit, startBoard(), {}), {});
    expect(lay(circuit, board).items.map((item) => item.part?.kind)).not.toContain("phone");
    expect(checked.open).toEqual([]);
    expect(checked.problems.filter((item) => item.level === "fail")).toEqual([]);
    expect(finish(circuit, board).proof.ok).toBe(true);
  });
  it("sizes tracks for a motor that only runs with the power on and one button pressed", () => {
    expect(pinAmps(starter("driver", "x")).amps["m.1"]).toBeGreaterThan(0.2);
  });
  it("agrees with the files when a track is cut or two nets touch", () => {
    const { circuit, board, amps } = built("motor", {});
    const bare = { ...board, fills: [] };
    for (const track of bare.tracks.slice(0, 8)) {
      const cut = { ...bare, tracks: bare.tracks.filter((item) => item.id !== track.id) };
      expect(finish(circuit, cut).proof.opens.length > 0).toBe(look(circuit, cut, amps).open > 0);
    }
    const [a, b] = [...new Map(lay(circuit, board).pads.map((pad) => [pad.net, pad])).values()];
    const bridged = { ...board, tracks: [...board.tracks, { id: "bridge", layer: 0, width: 0.3, points: [a.at, b.at] }] };
    expect(look(circuit, bridged, amps).checked.problems.some((item) => item.key === "short")).toBe(true);
    expect(finish(circuit, bridged).proof.shorts.length).toBeGreaterThan(0);
  });
});

describe("changing a board", () => {
  const { circuit, board, amps } = built("blink");
  it("shows a new part as waiting, and finds it a place", () => {
    const { [circuit.parts[1].id]: _gone, ...places } = board.places;
    void _gone;
    const next = { ...board, places };
    const waiting = look(circuit, next, amps).checked.problems.find((item) => item.key === "waitingOne")!;
    expect(waiting.parts).toEqual([circuit.parts[1].id]);
    const made = repair(circuit, next, amps, waiting.fix!)!;
    expect(made.checked.problems.filter((item) => item.level === "fail")).toEqual([]);
  });
  it("frees the tracks of a part and joins them again", () => {
    const id = Object.keys(board.places)[2];
    const bare = freeParts(circuit, board, new Set([id]));
    expect(bare.tracks.length).toBeLessThan(board.tracks.length);
    expect(repair(circuit, bare, amps, { do: "route" })!.open).toBe(0);
  });
  it("offers a wider track only when that helps", () => {
    const [thin] = board.tracks;
    const strong = Object.fromEntries(Object.keys(amps).map((key) => [key, amps[key] * 200]));
    const hot = look(circuit, { ...board, fills: [] }, strong).checked.problems.find((item) => item.key === "hot" || item.key === "burns");
    expect(thin && hot?.fix?.do).toBe("width");
  });
  it("makes room for screw holes in the corners", () => {
    for (const id of ["blink", "driver", "relay"] as const) {
      const { circuit, board, amps } = built(id);
      const [w, h] = board.size;
      let now: Board = { ...board, holes: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], k) => ({ id: `h${k}`, at: [a * (w / 2 - 2), b * (h / 2 - 2)], across: 3.2 })) };
      for (let n = 0; n < 8; n += 1) {
        const bad = look(circuit, now, amps).checked.problems.find((item) => item.fix?.do === "screw");
        if (!bad) break;
        now = repair(circuit, now, amps, bad.fix!)!.board;
      }
      expect(look(circuit, now, amps).checked.problems.filter((item) => item.level === "fail")).toEqual([]);
    }
  }, 60000);
  it("keeps nothing on layers that are gone", () => {
    const four = withLayers(board, 4);
    expect(four.tracks.every((track) => track.layer === 0 || track.layer === 3)).toBe(true);
    expect(withLayers(four, 2).tracks).toEqual(board.tracks);
    const one = withLayers(board, 1);
    expect(one.vias).toEqual([]);
    expect(one.tracks.every((track) => track.layer === 0)).toBe(true);
  });
  it("comes back the same from a file, and leaves out what is not safe", () => {
    const saved = cleanCircuit(JSON.parse(JSON.stringify({ ...circuit, boards: [board] })))!;
    expect(saved.boards).toEqual([board]);
    const wild = cleanCircuit({ ...circuit, boards: [{ ...board, layers: 9, thick: Infinity, size: [1e9, "x"], tracks: [{ id: "a", layer: 7, width: 1, points: [[0, 0], [1, 1]] }, { id: "b", layer: 0, width: -4, points: [[0, 0], [NaN, 1], [2, 2]] }], places: { __proto__: {}, nobody: { at: [0, 0] } } }, 4, null] } as unknown as Record<string, unknown>)!;
    expect(wild.boards).toHaveLength(1);
    expect(wild.boards![0]).toMatchObject({ layers: 2, thick: 1.6, size: [600, 40], places: {} });
    expect(wild.boards![0].tracks).toEqual([{ id: "b", layer: 0, width: 0.05, points: [[0, 0], [2, 2]] }]);
  });
});

describe("coils in the copper", () => {
  for (const more of [{}, { layers: 4, count: 12, poles: 10 }, { out: 40, hole: 12, magnetOut: 38, magnetHole: 14, layers: 6, track: 0.15, space: 0.15, volts: 12 }]) it(`keeps its laps apart: ${JSON.stringify(more)}`, () => {
    const { circuit, id } = coils(more);
    const spec = circuit.own[0].coil!;
    expect(closest(drawCoils(spec)!)).toBeGreaterThanOrEqual(spec.space - 0.005);
    expect(cleanCircuit(JSON.parse(JSON.stringify(circuit)))!.own[0].coil).toEqual(spec);
    const board = coilBoard(circuit, id)!;
    const made = makeBoard(circuit, board, pinAmps(circuit).amps, { tries: 2 });
    expect(made.open).toBe(0);
    expect(finish(circuit, made.board).proof.ok).toBe(true);
  }, 60000);
  it("does not call the coil a wire: its two ends stay two nets", () => {
    const { circuit, id } = coils();
    const laid = lay(circuit, coilBoard(circuit, id)!);
    expect(checkBoard(laid, () => 0).problems.some((item) => item.key === "short")).toBe(false);
  });
});

describe("numbers and files", () => {
  it("heats tracks as IPC-2221 says", () => {
    // By hand: 1 = 0.048 · 20^0.44 · A^0.725 gives 10.7 square mil, which is 7.76 mil of 35 µm copper.
    expect(widthFor(1, 35, 20)).toBeCloseTo(0.197, 2);
    expect(warmer(1, widthFor(1, 35, 20), 35)).toBeCloseTo(20, 1);
    expect(widthFor(1, 35, 20, true)).toBeGreaterThan(2 * widthFor(1, 35, 20));
  });
  it("zips and unzips", async () => {
    const files = [{ name: "a.GTL", text: "G04 one*" }, { name: "b.DRL", text: "ñ\n".repeat(900) }];
    expect(await unzip(zip(files))).toEqual(files);
  });
  it("reads files from another program: inches, arcs and areas", () => {
    const layer = readGerber("x.gbr", "%FSLAX24Y24*%\n%MOIN*%\n%ADD10C,0.0100*%\nD10*\nX0Y0D02*\nX10000Y0D01*\nG36*\nX0Y0D02*\nX5000Y0D01*\nX5000Y5000D01*\nX0Y0D01*\nG37*\nM02*\n");
    const line = layer.marks.find((mark) => "a" in mark) as { a: number[]; b: number[]; r: number };
    expect(line.b[0] - line.a[0]).toBeCloseTo(25.4, 3);
    expect(line.r).toBeCloseTo(0.127, 4);
    expect(layer.marks.some((mark) => "rings" in mark)).toBe(true);
  });
  it("lists what to buy, and spreadsheets run none of it", () => {
    const { circuit, board } = built("driver");
    const laid = lay(circuit, board);
    const list = shopping(laid, circuit, partNames(circuit, (key) => key), { cap: "Capacitor", resistor: "Resistor" }, "en");
    expect(list.reduce((sum, item) => sum + item.items.length, 0)).toBe(laid.items.length);
    expect(placement(laid).split("\r\n").length).toBe(laid.items.filter((item) => !item.foot.off).length + 2);
    // A machine reads these places, so none of them may be written as text.
    expect(placement(laid)).toMatch(/,-\d+\.\d{3}mm,/);
    expect(placement(laid)).not.toContain("'");
    expect(table([["=1+1", "-2.5", "a,b"]])).toBe("\ufeff'=1+1,-2.5,\"a,b\"\r\n");
  });
  it("becomes a plate with holes for the Build page", () => {
    const { circuit, board } = built("led");
    const design = plateFrom("x", lay(circuit, { ...board, holes: [{ id: "h", at: [5, 5], across: 3.2 }] }), (key) => key)!;
    expect(design.parts[0]).toMatchObject({ material: "fr4", name: "board.build.board" });
    expect(design.parts[0].steps).toHaveLength(2);
  });
  it("has words for every problem the check can find", () => {
    const keys = ["short", "openOne", "open", "loose", "waitingOne", "waiting", "close", "closeMaker", "hot", "burns", "thin", "viaAmps", "outside", "edge", "holes", "drill", "ring", "ringLeg", "ringLegTight", "ringOval", "screwEdge", "screw", "bump", "over", "far", "makerLayers", "makerThick", "makerCopper", "makerSmall", "makerLarge", "makerLargeFor", "coilLayers", "coilCopper", "coilInner", "coilFine"];
    for (const key of keys) { expect(boardEn).toHaveProperty([`board.find.${key}`]); expect(boardEs).toHaveProperty([`board.find.${key}`]); }
  });
  it("makes a board for a circuit with nothing joined", () => {
    const circuit: Circuit = wire("x", { a: ["resistor"], b: ["led"] }, []);
    expect(makeBoard(circuit, startBoard(), {}).open).toBe(0);
  });
});

describe("boards that look fine and are not", { timeout: 60_000 }, () => {
  const straight = (points: Board["tracks"][number]["points"], more: Partial<Board["tracks"][number]> = {}) => ({ id: `t${points.flat().join("_")}`, layer: 0, width: 0.25, points, ...more });
  const two = (more: Partial<Board> = {}) => {
    const circuit = wire("two", { a: ["resistor", { ohms: 100 }], b: ["resistor", { ohms: 100 }], v: ["nine"] }, ["a.1 b.1", "a.2 b.2 v.plus"]) as Circuit;
    return { circuit, board: startBoard({ shape: "round", size: [60, 60], corner: 0, grows: false, ...more }) };
  };
  const keys = (circuit: Circuit, board: Board, amps = {}) => look(circuit, board, amps).checked.problems.map((item) => `${item.level} ${item.key}`);
  it("each supply pin of a chip needs its own copper", () => {
    const circuit = wire("lm", { u: ["compare"], v: ["nine"] }, ["v.plus u.vp", "v.minus u.vn"]) as Circuit;
    const { board, amps } = { ...makeBoard(circuit, startBoard(), {}), amps: {} };
    expect(look(circuit, board, amps).open).toBe(0);
    const pads = lay(circuit, board).pads.filter((pad) => pad.item === "u" && pad.pin === "vn");
    expect(pads).toHaveLength(3);
    const bare = { ...board, tracks: [], vias: [], fills: [] };
    const joined = { ...bare, tracks: [straight([pads[1].at, pads[2].at])] };
    const gone = look(circuit, bare, amps).open - look(circuit, joined, amps).open;
    expect(gone).toBe(1);
    expect(finish(circuit, joined).proof.opens.map(String)).toContain("u.vn,u.vn");
  });
  it("a hole in the middle cuts what crosses it", () => {
    const { circuit, board } = two({ middle: 20, places: { a: { at: [-18, 0], turn: 90, side: "top", foot: "" }, b: { at: [18, 0], turn: 90, side: "top", foot: "" }, v: { at: [0, 20], turn: 0, side: "top", foot: "" } } });
    const pads = lay(circuit, board).pads;
    const of = (ref: string) => pads.find((pad) => pad.ref === ref)!.at;
    const crossed = { ...board, tracks: [straight([of("a.1"), of("b.1")])] };
    expect(keys(circuit, crossed)).toContain("fail outside");
    expect(finish(circuit, crossed).proof.opens.map((pair) => [...pair].sort().join())).toContain("a.1,b.1");
  });
  it("a part that lies over the hole in the middle is told, though none of its corners is in it", () => {
    const places: Board["places"] = { b: { at: [18, 0], turn: 90, side: "top", foot: "" }, v: { at: [0, 20], turn: 0, side: "top", foot: "" } };
    const over = two({ middle: 3, places: { ...places, a: { at: [0, 0], turn: 0, side: "top", foot: "" } } });
    const beside = two({ middle: 3, places: { ...places, a: { at: [-18, 0], turn: 90, side: "top", foot: "" } } });
    expect(keys(over.circuit, over.board)).toContain("warn over");
    expect(keys(beside.circuit, beside.board)).not.toContain("warn over");
  });
  it("writes every number of a line to buy with the same sign for decimals", () => {
    const { circuit, board } = two();
    const item = lay(circuit, board).items.find((one) => one.id === "a")!;
    expect(valueOf(item, circuit, "es")).toMatch(/0,25 W$/);
    expect(valueOf(item, circuit, "en")).toMatch(/0\.25 W$/);
  });
  it("one layer of copper lies where the legs come out", () => {
    for (const style of ["easy", "small"] as const) {
      const { circuit, board, checked } = built("blink", { layers: 1, style });
      const laid = lay(circuit, board);
      for (const item of laid.items) expect(item.place.side).toBe(item.foot.pads.some((pad) => pad.hole) ? "top" : "bottom");
      expect(checked.problems.filter((item) => item.level === "fail" && item.key !== "open" && item.key !== "openOne")).toEqual([]);
      const { files, proof } = finish(circuit, board);
      expect(files.map((file) => file.name.split(".").pop())).toEqual(expect.arrayContaining(["GBL", "GBS"]));
      expect(files.some((file) => /\.(GTL|GTS|GTP)$/.test(file.name))).toBe(false);
      expect(proof.shorts).toEqual([]);
      if (!checked.open.length) expect(proof.ok).toBe(true);
      // Back to two layers everything stays where it was.
      const wide = withLayers(board, 2, laid.items);
      expect(look(circuit, wide, {}).open).toBe(checked.open.length);
      expect(wide.tracks.every((track) => track.layer === 1)).toBe(true);
    }
  });
  it("the nearest place of two tracks counts, whichever comes first", () => {
    const { circuit, board } = two({ gap: 0.3 });
    const near = (one: number, other: number) => keys(circuit, { ...board, tracks: [straight([[-20, -20], [0, -20], [20, -20]].map(([x, y]) => [x * 0.5, y] as [number, number])), { ...straight([[-10, -20 + 0.25 + one], [-2, -20 + 0.25 + one], [2, -20 + 0.25 + other], [10, -20 + 0.25 + other]]), id: "other" }] });
    // Nothing owns these, so they are loose, and still too close.
    expect(near(0.2, 0.05)).toContain("fail closeMaker");
    expect(near(0.05, 0.2)).toContain("fail closeMaker");
  });
  it("the maker's limits hold for filled copper and for holes in coils", () => {
    const { circuit, board } = built("driver");
    expect(board.fills.length).toBeGreaterThan(0);
    const thick: Board = { ...board, maker: "pcbway", copper: 105, gap: 0.2 };
    expect(keys(circuit, thick)).toContain("fail fillGap");
    const { circuit: motor, id } = coils();
    const made = makeBoard(motor, coilBoard(motor, id)!, {});
    expect(keys(motor, made.board)).not.toContain("fail drill");
    if (lay(motor, made.board).coils.some((coil) => coil.dots.some((dot) => dot.hole < 0.254))) expect(keys(motor, { ...made.board, maker: "oshpark" })).toContain("fail drill");
  });
  it("copper of no width is no copper, in the check and in the files", () => {
    // Round 8 A11: a line 0 mm wide still coloured the dots it ran through, so the files seemed to join what no machine would draw.
    const circuit = wire("z", { r: ["resistor", { ohms: 100 }], b: ["aa", { cells: 2 }] }, ["b.plus r.1", "r.2 b.minus"]) as Circuit;
    const { board } = makeBoard(circuit, startBoard(), {}, { tries: 2 });
    expect(board.tracks.length).toBeGreaterThan(0);
    expect(finish(circuit, board).proof).toMatchObject({ ok: true, empty: 0 });
    let opened = 0;
    for (const track of board.tracks) {
      const cut = { ...board, tracks: board.tracks.filter((item) => item.id !== track.id) };
      const none = { ...board, tracks: board.tracks.map((item) => (item.id === track.id ? { ...item, width: 0 } : item)) };
      const [gone, thin] = [look(circuit, cut, {}), look(circuit, none, {})];
      opened += gone.open;
      expect(thin.open).toBe(gone.open);
      expect(thin.checked.problems.map((item) => `${item.level} ${item.key}`)).toEqual(expect.arrayContaining(["fail thin", "warn loose"]));
      const { proof } = finish(circuit, none);
      expect(proof.ok).toBe(false);
      expect(proof.empty).toBeGreaterThan(0);
      expect(proof.opens).toEqual(finish(circuit, cut).proof.opens);
    }
    expect(opened).toBeGreaterThan(0);
    // Beside a good track it joins nothing new, and the files are still not ones to order.
    const twice = { ...board, tracks: [...board.tracks, { ...board.tracks[0], id: "none", width: 0 }] };
    expect(look(circuit, twice, {}).open).toBe(0);
    expect(finish(circuit, twice).proof).toMatchObject({ ok: false, opens: [], shorts: [], empty: 1 });
    // The same in files of other programs: tools of no size, as a circle, a box and an area.
    const file = (body: string) => readGerber("x.gtl", `%FSLAX46Y46*%%MOMM*%%ADD10C,0*%%ADD11R,0X1*%%ADD12C,0.2*%${body}M02*`);
    const dots = (body: string) => paint(file(body).marks, -1, -1, 0.05, 41, 41).reduce((sum, dot) => sum + dot, 0);
    expect(file("D10*X0Y0D02*X1000000Y0D01*D11*X0Y0D03*G36*X0Y0D02*X1000000Y0D01*X0Y0D01*G37*").marks.map(drawsNothing)).toEqual([true, true, true]);
    expect(dots("D10*X0Y0D02*X1000000Y0D01*X1000000Y1000000D01*D10*X0Y0D03*D11*X0Y0D03*")).toBe(0);
    expect(dots("D12*X0Y0D02*X1000000Y0D01*")).toBeGreaterThan(40);
    // A light one of no size takes nothing away either.
    expect(dots("D12*X0Y0D02*X1000000Y0D01*%LPC*%D10*X0Y0D02*X1000000Y0D01*")).toBe(dots("D12*X0Y0D02*X1000000Y0D01*"));
  });
  it("PCBWay's limits for thick copper and for holes are those of its page", () => {
    // Round 8 A6. https://www.pcbway.com/capabilities.html, read on 2026-12-31: 70 µm "≥7/8mil", 105 µm "≥10/12 mil", via hole to hole "≥11MIL", ring of a via 7 and 8 mil.
    expect([70, 105].map((um) => [leastTrack("pcbway", um), leastGap("pcbway", um), ringOf("pcbway", um)])).toEqual([[0.18, 0.2, 0.18], [0.25, 0.3, 0.2]]);
    // Round 8 A13: in 35 µm its normal process is "≥5/6 mil". The 0.1 mm of its short table is what it makes finer, as harder work.
    expect([leastTrack("pcbway", 35), leastGap("pcbway", 35), ringOf("pcbway", 35)]).toEqual([0.13, 0.15, 0.15]);
    expect([MAKERS.pcbway.viasApart, MAKERS.pcbway.holesApart]).toEqual([0.28, 0.41]);
    // One number for both, as the Motors page uses it, is the larger of the two.
    expect([35, 70, 105].map((um) => lineOf("pcbway", um))).toEqual([0.15, 0.2, 0.3]);
    expect([35, 70].map((um) => lineOf("jlcpcb", um))).toEqual([0.1, 0.16]);
    for (const maker of Object.values(MAKERS)) {
      expect(maker.read).toBe("2026-12-31");
      expect(maker.lines.map(([um]) => um)).toEqual(maker.copper);
      expect(maker.rings.map(([um]) => um)).toEqual(maker.copper);
      // Thicker copper never asks for less.
      for (const rows of [maker.lines, maker.rings]) rows.slice(1).forEach((row, k) => row.slice(1).forEach((mm, j) => expect(mm).toBeGreaterThanOrEqual(rows[k][j + 1])));
    }
    const { circuit, board } = two({ maker: "pcbway", copper: 70 });
    const found = (more: Partial<Board>) => look(circuit, { ...board, ...more }, {}).checked.problems.filter((item) => ["thin", "closeMaker", "holes", "ring"].includes(item.key)).map((item) => `${item.key} ${item.numbers!.need}`);
    const pair = (width: number, room: number): Board["tracks"] => [straight([[-10, -20], [10, -20]], { id: "one", width }), straight([[-10, -20 + width + room], [10, -20 + width + room]], { id: "other", width })];
    expect(found({ tracks: pair(0.17, 0.5) })).toEqual(["thin 0.18", "thin 0.18"]);
    expect(found({ tracks: pair(0.18, 0.19) })).toEqual(["closeMaker 0.2"]);
    expect(found({ tracks: pair(0.18, 0.2) })).toEqual([]);
    expect(found({ copper: 105, gap: 0.3, tracks: pair(0.24, 0.29) })).toEqual(["closeMaker 0.3", "thin 0.25", "thin 0.25"]);
    expect(found({ copper: 105, gap: 0.3, tracks: pair(0.25, 0.3) })).toEqual([]);
    const vias = (apart: number, across: number): Board["vias"] => [{ id: "v1", at: [0, 0], hole: 0.3, across }, { id: "v2", at: [0.3 + apart, 0], hole: 0.3, across }];
    expect(found({ vias: vias(0.25, 0.7) })).toEqual(["holes 0.28"]);
    expect(found({ vias: vias(0.28, 0.7) })).toEqual([]);
    expect(found({ vias: vias(2, 0.6) })).toEqual(["ring 0.18", "ring 0.18"]);
    expect(found({ copper: 35, vias: vias(2, 0.6) })).toEqual([]);
    expect(found({ copper: 105, gap: 0.3, vias: vias(2, 0.68) })).toEqual(["ring 0.2", "ring 0.2"]);
    // Copper that is closer than the maker can etch because the board asks for less room can be put right with one press.
    expect(look(circuit, { ...board, copper: 105, tracks: pair(0.25, 0.25) }, {}).checked.problems.find((item) => item.key === "closeMaker")?.fix).toEqual({ do: "gap", mm: 0.3 });
  });
  it("a board drawn for PCBWay in thick copper has holes with enough copper around them", () => {
    for (const copper of [70, 105]) {
      const circuit = starter("driver", "driver");
      const { amps } = pinAmps(circuit);
      const start = suggest(circuit, startBoard({ maker: "pcbway", copper, style: "small" }), amps);
      const { board, checked, open } = makeBoard(circuit, { ...start, copper, gap: leastGap("pcbway", copper), width: Math.max(start.width, leastTrack("pcbway", copper)) }, amps);
      expect(open).toBe(0);
      expect(board.vias.length).toBeGreaterThan(0);
      for (const via of board.vias) expect((via.across - via.hole) / 2).toBeGreaterThanOrEqual(ringOf("pcbway", copper) - 1e-9);
      expect(checked.problems.filter((item) => item.level === "fail")).toEqual([]);
    }
  });
  it("a new board starts no thinner and no closer than its maker etches in its copper", () => {
    // Round 8 A13: a new board for PCBWay in 105 µm copper started with 0.2 mm between tracks, and failed "too close" until the fix was pressed.
    for (const maker of Object.keys(MAKERS) as Maker[]) for (const copper of MAKERS[maker].copper) {
      const start = startBoard({ maker, copper });
      expect([maker, copper, start.width >= leastTrack(maker, copper), start.gap >= leastGap(maker, copper)]).toEqual([maker, copper, true, true]);
    }
    expect(startBoard()).toMatchObject({ maker: "jlcpcb", copper: 35, width: 0.25, gap: 0.2 });
    expect(startBoard({ maker: "pcbway", copper: 105 })).toMatchObject({ width: 0.25, gap: 0.3 });
    // The same when the maker and the copper are chosen on a board with nothing drawn yet. Back to thin copper nothing is taken away.
    const chosen = withMaker(withMaker(startBoard({ width: 0.15 }), { maker: "pcbway" }), { copper: 105 });
    expect(chosen).toMatchObject({ maker: "pcbway", copper: 105, width: 0.25, gap: 0.3 });
    expect(withMaker(chosen, { copper: 35 })).toMatchObject({ copper: 35, width: 0.25, gap: 0.3 });
    // Much current asks for thicker copper, never for thinner than was chosen. Chips with close legs get tracks as thin as the maker etches, no thinner.
    const { circuit: pair } = two();
    expect(suggest(pair, startBoard({ maker: "pcbway", copper: 105 }), { "a.1": 10 })).toMatchObject({ copper: 105, width: 0.25, gap: 0.3 });
    expect(suggest(pair, startBoard({ maker: "pcbway" }), { "a.1": 10 })).toMatchObject({ copper: 70, width: 0.25, gap: 0.2 });
    const [fine, finer] = [wire("fine", { u: ["driver2"] }, []) as Circuit, wire("finer", { u: ["driverLow"] }, []) as Circuit];
    const rules = (circuit: Circuit, more: Partial<Board> = {}) => { const { width, gap } = suggest(circuit, startBoard(more), {}); return [width, gap]; };
    expect([rules(fine), rules(finer)]).toEqual([[0.2, 0.15], [0.15, 0.12]]);
    expect([rules(fine, { copper: 70 }), rules(finer, { copper: 70 })]).toEqual([[0.2, 0.16], [0.16, 0.16]]);
    expect([rules(fine, { maker: "oshpark" }), rules(finer, { maker: "oshpark" })]).toEqual([[0.2, 0.1524], [0.1524, 0.1524]]);
    expect([rules(fine, { maker: "pcbway" }), rules(finer, { maker: "pcbway", copper: 105 })]).toEqual([[0.2, 0.15], [0.25, 0.3]]);
    // A board that is drawn keeps its copper where it is: the check says where it is too close, and one press puts it right.
    const { circuit, amps, board } = built("driver");
    expect(board.tracks.length * board.fills.length).toBeGreaterThan(0);
    const thick = withMaker(withMaker(board, { maker: "pcbway" }), { copper: 105 });
    expect(thick).toMatchObject({ maker: "pcbway", copper: 105, gap: board.gap, width: Math.max(board.width, 0.25) });
    expect([thick.tracks, thick.vias, thick.fills]).toEqual([board.tracks, board.vias, board.fills]);
    const close = look(circuit, thick, amps).checked.problems.filter((item) => item.key === "closeMaker" || item.key === "fillGap");
    expect(close.map((item) => item.key)).toEqual(expect.arrayContaining(["closeMaker", "fillGap"]));
    for (const item of close) expect(item.fix).toEqual({ do: "gap", mm: 0.3 });
    // The press draws the tracks again with that room: more room around the filled copper alone would leave them as close as they were, and with no press left.
    const mended = repair(circuit, thick, amps, { do: "gap", mm: 0.3 })!;
    expect(mended.board.gap).toBe(0.3);
    expect(mended.open).toBe(0);
    expect(mended.checked.problems.filter((item) => item.level === "fail")).toEqual([]);
    // Drawing the tracks again never brings them closer than the maker etches, whatever room the board asks for. The filled copper still waits for its press.
    const again = autoRoute(circuit, thick, amps);
    expect([again.board.gap, again.open]).toEqual([board.gap, 0]);
    expect(again.checked.problems.filter((item) => item.level === "fail").map((item) => item.key)).toEqual(["fillGap"]);
    // Holes between layers that were drawn for thinner copper have too little copper around them now. One press each gives them more.
    const rings = look(circuit, thick, amps).checked.problems.filter((item) => item.key === "ring");
    expect(rings.length).toBeGreaterThan(0);
    for (const item of rings) expect(item.fix).toEqual({ do: "ring", via: item.via, across: 0.7 });
    const ringed = repair(circuit, thick, amps, rings[0].fix!)!;
    expect(ringed.checked.problems.filter((item) => item.key === "ring")).toHaveLength(rings.length - 1);
    for (const words of [boardEn, boardEs]) expect(words).toHaveProperty(["board.fix.ring"]);
    // And one that is made new for that maker and that copper has nothing too close or too thin from the start.
    const fresh = makeBoard(circuit, suggest(circuit, startBoard({ maker: "pcbway", copper: 105 }), amps), amps);
    expect(fresh.board).toMatchObject({ maker: "pcbway", copper: 105, gap: 0.3 });
    expect(fresh.checked.problems.filter((item) => ["closeMaker", "fillGap", "thin"].includes(item.key))).toEqual([]);
  });
  it("the copper around the hole of a leg is as wide as the maker needs in this copper", () => {
    // Round 8 A13: the table had what each maker needs around the hole of a leg, by copper, and no check read it.
    // https://www.pcbway.com/capabilities.html minimum weld ring, component hole, normal process: 35um "≥10mil", 70um "≥12mil", 105um "≥14mil".
    expect([35, 70, 105].map((um) => ringOf("pcbway", um, "leg"))).toEqual([0.25, 0.3, 0.36]);
    // https://jlcpcb.com/capabilities/pcb-capabilities PTH annular ring "1 oz: ... absolute minimum 0.18 mm", "2 oz: 0.254 mm or above".
    expect([35, 70].map((um) => ringOf("jlcpcb", um, "leg"))).toEqual([0.18, 0.254]);
    expect(ringOf("oshpark", 35, "leg")).toBe(0.127);
    // The holes between layers keep their own, smaller, number.
    expect([35, 70, 105].map((um) => ringOf("pcbway", um))).toEqual([0.15, 0.18, 0.2]);
    // Batteries on a pin header: holes of 1 mm in pads of 1.7 mm, 0.35 mm around. PCBWay asks 0.36 mm in copper of 105 µm.
    const circuit = wire("legs", { v: ["aa", { cells: 2 }], r: ["resistor", { ohms: 100 }] }, ["v.plus r.1", "v.minus r.2"]) as Circuit;
    const places: Board["places"] = { v: { at: [-10, 0], turn: 0, side: "top", foot: "header" }, r: { at: [8, 0], turn: 0, side: "top", foot: "" } };
    const pads = (board: Board) => lay(circuit, board).pads.filter((pad) => pad.item === "v").map((pad) => pad.size);
    const legs = (made: { checked: { problems: Problem[] } }) => made.checked.problems.filter((item) => item.id.startsWith("ringLeg:"));
    // A new board for that maker and copper has pads of 1.72 mm from the start, 0.82 mm apart, and nothing to say.
    const fresh = startBoard({ size: [40, 30], grows: false, places, maker: "pcbway", copper: 105 });
    expect(fresh.ring).toBe(0.36);
    expect(pads(fresh)).toEqual([[1.72, 1.72], [1.72, 1.72]]);
    expect(autoRoute(circuit, fresh, {}).checked.problems.filter((item) => item.level !== "ok")).toEqual([]);
    for (const [maker, copper, ring] of [["jlcpcb", 35, 0.18], ["jlcpcb", 70, 0.254], ["pcbway", 35, 0.25], ["pcbway", 70, 0.3], ["oshpark", 35, 0.127]] as const) expect([startBoard({ places, maker, copper }).ring, pads(startBoard({ places, maker, copper }))]).toEqual([ring, [[1.7, 1.7], [1.7, 1.7]]]);
    // A board that was drawn for JLCPCB keeps its copper when the maker changes: the pads stay, the check says what is missing, and a press puts it right.
    const old = autoRoute(circuit, startBoard({ size: [40, 30], grows: false, places }), {});
    expect([old.open, old.checked.problems.filter((item) => item.level === "fail")]).toEqual([0, []]);
    const thick = withMaker(withMaker(old.board, { maker: "pcbway" }), { copper: 105 });
    expect([thick.ring, thick.tracks, pads(thick)]).toEqual([0.18, old.board.tracks, [[1.7, 1.7], [1.7, 1.7]]]);
    const before = look(circuit, thick, {});
    expect(legs(before).map((item) => [item.level, item.key, item.parts, Math.round(item.numbers!.now * 1000) / 1000, item.numbers!.need, item.numbers!.um, item.words!.maker, item.fix])).toEqual([["fail", "ringLeg", ["v"], 0.35, 0.36, 105, "PCBWay", { do: "legs", part: "v", ring: 0.36 }]]);
    const after = repair(circuit, thick, {}, legs(before)[0].fix!)!;
    expect([after.board.rings, pads(after.board), legs(after)]).toEqual([{ v: 0.36 }, [[1.72, 1.72], [1.72, 1.72]], []]);
    // The tracks were drawn 0.2 mm apart and this copper needs 0.3 mm: that has a press of its own. After both nothing is wrong.
    let made = after;
    for (let n = 0; n < 4 && made.checked.problems.some((item) => item.level === "fail"); n += 1) made = repair(circuit, made.board, {}, made.checked.problems.find((item) => item.level === "fail")!.fix!)!;
    expect([made.open, made.checked.problems.filter((item) => item.level === "fail"), pads(made.board)]).toEqual([0, [], [[1.72, 1.72], [1.72, 1.72]]]);
    // What the page was given stays in the file, and nothing else gets in.
    const kept = cleanCircuit(JSON.parse(JSON.stringify({ ...circuit, boards: [{ ...after.board, rings: { v: 0.36, gone: 0.4, r: -1 } }] })))!.boards![0];
    expect([kept.ring, kept.rings]).toEqual([0.18, { v: 0.36 }]);
    for (const words of [boardEn, boardEs]) { for (const name of ["now", "need", "a", "um", "maker"]) for (const key of ["ringLeg", "ringLegTight"]) expect(words[`board.find.${key}` as keyof typeof words]).toContain(`{${name}}`); expect(words).toHaveProperty(["board.fix.legs"]); }
  });
  it("pads that are longer one way between close legs are a warning with both figures, and a small round pad is a failure", () => {
    // Round 8 A13: a light with four legs 1.27 mm apart has holes of 0.7 mm in pads of 1.07 by 1.8 mm: 0.185 mm of copper around
    // the hole on the narrow sides and 0.55 mm on the long ones. Wider pads would touch, so every maker gets it like this.
    const circuit = wire("led", { d: ["rgb"], v: ["aa", { cells: 2 }] }, ["v.plus d.r", "v.minus d.k"]) as Circuit;
    const board = (maker: Maker, copper: number) => startBoard({ size: [60, 40], grows: false, maker, copper, places: { d: { at: [-12, 0], turn: 0, side: "top", foot: "rgb5" }, v: { at: [12, 0], turn: 0, side: "top", foot: "header" } } });
    const said = (maker: Maker, copper: number) => look(circuit, board(maker, copper), {}).checked.problems.filter((item) => item.id.startsWith("ringLeg:")).map((item) => [item.level, item.key, item.parts![0], Math.round(item.numbers!.now * 1000) / 1000, Math.round(item.numbers!.wide * 1000) / 1000, item.numbers!.need, item.fix ?? null]);
    expect(lay(circuit, board("pcbway", 35)).pads.filter((pad) => pad.item === "d").map((pad) => [pad.size, pad.hole])).toEqual([[[1.07, 1.8], 0.7], [[1.07, 1.8], 0.7], [[1.07, 1.8], 0.7], [[1.07, 1.8], 0.7]]);
    // Enough for the maker as it is.
    expect([said("jlcpcb", 35), said("oshpark", 35)]).toEqual([[], []]);
    // Less than the maker asks on the narrow sides, enough on the long ones, and no less than the least the page names for any hole: a warning.
    expect(said("pcbway", 35)).toEqual([["warn", "ringOval", "d", 0.185, 0.55, 0.25, null]]);
    expect(said("pcbway", 70)).toEqual([["warn", "ringOval", "d", 0.185, 0.55, 0.3, null]]);
    expect(said("jlcpcb", 70)).toEqual([["warn", "ringOval", "d", 0.185, 0.55, 0.254, null]]);
    // https://jlcpcb.com/capabilities/pcb-capabilities PTH annular ring "absolute minimum 0.18 mm"; PCBWay's least are its figures for holes between layers.
    expect([ringLeastOf("jlcpcb", 35), ringLeastOf("jlcpcb", 70), ringLeastOf("pcbway", 35), ringLeastOf("pcbway", 70), ringLeastOf("pcbway", 105), ringLeastOf("oshpark", 35)]).toEqual([0.18, 0.18, 0.15, 0.18, 0.2, 0.127]);
    // In copper of 105 µm PCBWay's least for any hole is 0.2 mm, more than the narrow sides have: a failure, and no press can help.
    expect(said("pcbway", 105)).toEqual([["fail", "ringLegTight", "d", 0.185, 0.55, 0.36, null]]);
    // None of the pages says how such pads are judged ("oval", "oblong" and "elongated" are on none of them), and the words say so.
    for (const name of ["now", "wide", "need", "a", "um", "maker"]) for (const words of [boardEn, boardEs]) expect(words["board.find.ringOval"]).toContain(`{${name}}`);
    expect(boardEn["board.find.ringOval"]).toContain("does not say how it judges such pads");
    expect(boardEn["board.find.ringOval"]).toContain("legs further apart");
    expect(boardEs["board.find.ringOval"]).toContain("no dice cómo los juzga");
    expect(boardEs["board.find.ringOval"]).toContain("patas más separadas");
    // A round pad that is too small is no such pad. With legs 2.54 mm apart it has room to grow, and the press is offered.
    const tiny = (maker: Maker, copper: number, id: string, size: XY) => {
      const laid = lay(circuit, { ...board(maker, copper), ring: 0 });
      const shrunk = (foot: (typeof laid.items)[number]["foot"]) => ({ ...foot, pads: foot.pads.map((pad) => ({ ...pad, size, round: true })) });
      const small = { ...laid, items: laid.items.map((item) => (item.id === id ? { ...item, foot: shrunk(item.foot), feet: item.feet.map(shrunk) } : item)), pads: laid.pads.map((pad) => (pad.item === id ? { ...pad, size, round: true } : pad)) };
      return checkBoard(small, () => 0).problems.filter((item) => item.id === `ringLeg:${id}`).map((item) => [item.level, item.key, Math.round(item.numbers!.now * 1000) / 1000, item.numbers!.need, item.fix ?? null]);
    };
    expect(tiny("pcbway", 35, "v", [1.2, 1.2])).toEqual([["fail", "ringLeg", 0.1, 0.25, { do: "legs", part: "v", ring: 0.25 }]]);
    expect(tiny("jlcpcb", 35, "v", [1.2, 1.2])).toEqual([["fail", "ringLeg", 0.1, 0.18, { do: "legs", part: "v", ring: 0.18 }]]);
    // Between legs 1.27 mm apart a round pad of 1 mm can only grow the long way. Where that leaves the least any hole may have it helps, and where it does not nothing is offered.
    expect(tiny("pcbway", 35, "d", [1, 1])).toEqual([["fail", "ringLeg", 0.15, 0.25, { do: "legs", part: "d", ring: 0.25 }]]);
    expect(tiny("pcbway", 70, "d", [1, 1])).toEqual([["fail", "ringLegTight", 0.15, 0.3, null]]);
  });
  it("every starter on a new board has no failure at any maker and copper, or one press away from none", { timeout: 300_000 }, () => {
    // Round 8 A13: the check of the copper around legs left 8 of the 13 starters failing at PCBWay in copper of 105 µm, with nothing to press.
    const left: string[] = [];
    for (const id of STARTERS) {
      const circuit = starter(id, id);
      const { amps } = pinAmps(circuit);
      for (const maker of Object.keys(MAKERS) as Maker[]) for (const copper of [35, 70, 105].filter((um) => MAKERS[maker].copper.includes(um))) {
        let made = makeBoard(circuit, suggest(circuit, startBoard({ maker, copper }), amps), amps);
        expect([made.board.maker, made.board.copper, made.board.ring]).toEqual([maker, copper, ringOf(maker, copper, "leg")]);
        for (let n = 0; n < 8; n += 1) {
          const fails = made.checked.problems.filter((item) => item.level === "fail");
          if (!fails.length) break;
          // Every failure has something to press, and pressing it makes the board better.
          const next = fails.every((item) => item.fix) ? repair(circuit, made.board, amps, fails[0].fix!) : null;
          if (!next) { left.push(`${id} ${maker} ${copper}: ${fails.map((item) => `${item.key}${item.fix ? "" : " (nothing to press)"}`).join(", ")}`); break; }
          made = next;
        }
        if (made.open) left.push(`${id} ${maker} ${copper}: ${made.open} open`);
      }
    }
    expect(left).toEqual([]);
  });
  it("a starter drawn for thin copper and then ordered in thick copper is a few presses away from no failure", { timeout: 300_000 }, () => {
    // Round 8 A13: copper that is drawn stays when the maker or the copper changes. Every failure that follows has a press, and the presses end.
    const left: string[] = [];
    const pressed = new Set<string>();
    for (const id of STARTERS) {
      const circuit = starter(id, id);
      const { amps } = pinAmps(circuit);
      const drawn = makeBoard(circuit, suggest(circuit, startBoard(), amps), amps).board;
      let made = look(circuit, withMaker(withMaker(drawn, { maker: "pcbway" }), { copper: 105 }), amps);
      expect([made.board.tracks, made.board.ring, made.board.gap]).toEqual([drawn.tracks, drawn.ring, drawn.gap]);
      for (let n = 0; n < 16; n += 1) {
        const fails = made.checked.problems.filter((item) => item.level === "fail");
        if (!fails.length) break;
        const next = fails.every((item) => item.fix) ? repair(circuit, made.board, amps, fails[0].fix!) : null;
        if (!next) { left.push(`${id}: ${fails.map((item) => `${item.key}${item.fix ? "" : " (nothing to press)"}`).join(", ")}`); break; }
        pressed.add(fails[0].fix!.do);
        made = next;
      }
      if (made.open) left.push(`${id}: ${made.open} open`);
    }
    expect(left).toEqual([]);
    // More room between tracks, and more copper around legs, were both needed somewhere.
    expect([...pressed]).toEqual(expect.arrayContaining(["gap", "legs"]));
  });
  it("slanted tracks side by side keep the whole gap too (A14)", { timeout: 120_000 }, () => {
    // At these spacings 5 of 65 boards had two slanted tracks up to 0.025 mm nearer to each other than asked.
    const near: string[] = [];
    for (const id of STARTERS) for (const gap of [0.285, 0.29, 0.295, 0.3, 0.305]) {
      const { circuit, board, amps } = built(id, { style: "small" });
      const { checked } = autoRoute(circuit, { ...board, width: 0.25, gap }, amps);
      near.push(...checked.problems.filter((item) => item.key === "close" && item.numbers!.need! - item.numbers!.now! < 0.05).map((item) => `${id} ${gap}: ${item.numbers!.now}`));
    }
    expect(near).toEqual([]);
  });
  it("a hole between layers with too little copper and no room for more is taken away, and what it joined is joined again", () => {
    // Round 8 A13: the press for such a hole first makes it larger. Here that brings it too near the edge, so the second way has to do it.
    const circuit = wire("one", { a: ["resistor", { ohms: 100 }], b: ["resistor", { ohms: 100 }] }, ["a.1 b.1"]) as Circuit;
    const start = startBoard({ size: [40, 20], grows: false, maker: "pcbway", places: { a: { at: [-10, 0], turn: 0, side: "top", foot: "" }, b: { at: [10, 0], turn: 0, side: "top", foot: "" } } });
    const [from, to] = ["a.1", "b.1"].map((ref) => lay(circuit, start).pads.find((pad) => pad.ref === ref)!.at);
    // 0.52 mm from the edge: the hole of 0.5 mm leaves 0.27 mm, and PCBWay needs 0.25 mm. One of 0.6 mm would leave 0.22 mm.
    const y = 10 - 0.52;
    const board: Board = { ...start, vias: [{ id: "v", at: [0, y], hole: 0.3, across: 0.5 }], tracks: [{ id: "top", layer: 0, width: 0.25, points: [from, [from[0], y], [0, y]] }, { id: "under", layer: 1, width: 0.25, points: [[0, y], [to[0], y], to] }] };
    const before = look(circuit, board, {});
    expect([before.open, before.checked.problems.filter((item) => item.level === "fail").map((item) => [item.key, item.via, item.fix])]).toEqual([0, [["ring", "v", { do: "ring", via: "v", across: 0.6 }]]]);
    // Larger, it is too near the edge: no better than before.
    expect(look(circuit, { ...board, vias: [{ ...board.vias[0], across: 0.6 }] }, {}).checked.problems.filter((item) => item.level === "fail").map((item) => [item.key, item.via])).toEqual([["edge", "v"]]);
    const after = repair(circuit, board, {}, { do: "ring", via: "v", across: 0.6 })!;
    expect(after.board.vias.some((via) => via.id === "v")).toBe(false);
    expect([after.open, after.checked.problems.filter((item) => item.level === "fail")]).toEqual([0, []]);
    expect(after.board.tracks.length).toBeGreaterThan(2);
  });
  it("the largest board a maker takes goes by its layers and its thickness where its page says so", () => {
    // Round 8 A13: one largest size for each maker, though their pages give smaller ones for some numbers of layers.
    expect([1, 2, 4, 6].map((layers) => largestOf({ maker: "jlcpcb", layers, thick: 1.6 }))).toEqual([[606, 510], [670, 600], [663, 593], [656, 586]]);
    expect([0.6, 0.8].map((thick) => largestOf({ maker: "jlcpcb", layers: 2, thick }))).toEqual([[599, 497], [670, 600]]);
    expect([1, 2, 4, 6].map((layers) => largestOf({ maker: "pcbway", layers, thick: 1.6 }))).toEqual([[610, 508], [610, 508], [600, 508], [600, 508]]);
    expect(largestOf({ maker: "oshpark", layers: 2, thick: 1.6 })).toEqual([558, 406]);
    for (const [name, maker] of Object.entries(MAKERS) as [Maker, (typeof MAKERS)[Maker]][]) {
      expect(maker.largest[0]).toBeGreaterThanOrEqual(maker.largest[1]);
      for (const layers of maker.layers) { const [long, short] = largestOf({ maker: name, layers, thick: 1.6 }); expect(long).toBeGreaterThanOrEqual(short); expect(long).toBeLessThanOrEqual(maker.largest[0]); expect(short).toBeLessThanOrEqual(maker.largest[1]); }
    }
    const { circuit, board } = two({ shape: "rect" });
    const large = (more: Partial<Board>) => look(circuit, { ...board, ...more }, {}).checked.problems.filter((item) => item.key.startsWith("makerLarge")).map((item) => `${item.level} ${item.key} ${item.numbers!.need} ${item.numbers!.other} ${item.numbers!.count}`);
    expect(large({ size: [600, 595] })).toEqual([]);
    expect(large({ size: [600, 595], layers: 4 })).toEqual(["fail makerLargeFor 663 593 4"]);
    expect(large({ size: [590, 600], layers: 6 })).toEqual(["fail makerLargeFor 656 586 6"]);
    expect(large({ size: [600, 520], layers: 1 })).toEqual(["fail makerLargeFor 606 510 1"]);
    expect(large({ size: [500, 600], layers: 1 })).toEqual([]);
    expect(large({ size: [590, 500], thick: 0.6 })).toEqual(["fail makerLargeFor 599 497 2"]);
    expect(large({ maker: "pcbway", size: [600, 510] })).toEqual(["fail makerLargeFor 610 508 2"]);
    expect(large({ maker: "pcbway", size: [600, 500], layers: 4 })).toEqual([]);
    // OSH Park takes 16 by 22 inches, whichever way round the board is drawn.
    expect(large({ maker: "oshpark", size: [300, 500] })).toEqual([]);
    expect(large({ maker: "oshpark", size: [500, 300] })).toEqual([]);
    expect(large({ maker: "oshpark", size: [420, 500] })).toEqual(["fail makerLarge 558 406 2"]);
    for (const words of [boardEn, boardEs]) for (const name of ["maker", "need", "other", "count"]) expect(words["board.find.makerLargeFor"]).toContain(`{${name}}`);
  });
  it("PCBWay's limits are its normal process, and the page says what it makes finer", () => {
    // Round 8 A13. https://www.pcbway.com/capabilities.html, read on 2026-12-31. Its short table: "Min Trace 0.1mm/4mil", "Min drill size is 0.15mm ...
    // Any holes ... smaller than 0.2mm will be subject to extra charges." Its long one, normal process: outer layer 35um "≥5/6 mil", "0.20mm≤Drill diameter≤6.5mm".
    expect([leastTrack("pcbway", 35), leastGap("pcbway", 35), MAKERS.pcbway.hole]).toEqual([0.13, 0.15, 0.2]);
    expect(MAKERS.pcbway.finer).toEqual({ track: 0.1, gap: 0.1, hole: 0.15 });
    for (const maker of Object.values(MAKERS)) if (maker.finer) { expect(maker.finer.track).toBeLessThanOrEqual(maker.lines[0][1]); expect(maker.finer.gap).toBeLessThanOrEqual(maker.lines[0][2]); expect(maker.finer.hole).toBeLessThanOrEqual(maker.hole); }
    const { circuit, board } = two({ maker: "pcbway" });
    const found = (more: Partial<Board>) => look(circuit, { ...board, ...more }, {}).checked.problems.filter((item) => ["thin", "closeMaker", "drill", "ring"].includes(item.key)).map((item) => `${item.key} ${item.numbers!.need}`);
    const lines = (width: number, room: number): Board["tracks"] => [straight([[-10, -20], [10, -20]], { id: "one", width }), straight([[-10, -20 + width + room], [10, -20 + width + room]], { id: "other", width })];
    expect(found({ tracks: lines(0.12, 0.5) })).toEqual(["thin 0.13", "thin 0.13"]);
    expect(found({ tracks: lines(0.13, 0.14) })).toEqual(["closeMaker 0.15"]);
    expect(found({ tracks: lines(0.13, 0.15) })).toEqual([]);
    expect(found({ vias: [{ id: "v1", at: [0, 0], hole: 0.15, across: 0.5 }] })).toEqual(["drill 0.2"]);
    expect(found({ vias: [{ id: "v1", at: [0, 0], hole: 0.2, across: 0.5 }] })).toEqual([]);
    // JLCPCB makes 0.1 mm and holes of 0.15 mm at its normal price.
    expect(found({ maker: "jlcpcb", tracks: lines(0.1, 0.1), vias: [{ id: "v1", at: [0, 0], hole: 0.15, across: 0.3 }] })).toEqual([]);
    // The page of the board says so beside the link to the maker, in both languages.
    for (const words of [boardEn, boardEs]) for (const name of ["maker", "track", "gap", "hole"]) expect(words["board.set.finer"]).toContain(`{${name}}`);
    expect(boardEn["board.set.finer"]).toMatch(/normal process.*finer.*extra cost/);
    expect(boardEs["board.set.finer"]).toMatch(/proceso normal.*más fino.*más coste/);
  });
  it("names the maker that etches the finest coil in each copper, for the Motors page", () => {
    // Round 8 A13: Motors asks one maker only. JLCPCB wants 0.15 mm in a coil ("Trace coils: 0.15/0.15mm"), and PCBWay 0.15 mm between tracks.
    expect([35, 70].map((um) => coilLineOf("jlcpcb", um))).toEqual([0.15, 0.16]);
    expect([35, 70, 105].map((um) => coilLineOf("pcbway", um))).toEqual([0.15, 0.2, 0.3]);
    expect(coilLineOf("oshpark", 35)).toBe(0.1524);
    expect([35, 70, 105, 140].map((um) => finestCoil(um))).toEqual([{ maker: "jlcpcb", line: 0.15 }, { maker: "jlcpcb", line: 0.16 }, { maker: "pcbway", line: 0.3 }, null]);
  });
  it("says plainly that spacing for voltage is not checked, and what to leave", () => {
    // Round 8 A12. IPC-2221B table 6-1, bare copper outside (B2): 0.1 mm up to 30 V, 0.6 mm up to 150 V, 1.25 mm up to 250 V.
    for (const text of ["spacing for voltage", "up to 30 V", "0.6 mm", "1.25 mm from 150 to 250 V"]) expect(boardEn["board.check.note"]).toContain(text);
    for (const text of ["separación por tensión", "hasta 30 V", "0,6 mm", "1,25 mm de 150 a 250 V"]) expect(boardEs["board.check.note"]).toContain(text);
    // Up to 30 V the table asks for 0.1 mm, and no maker lets copper come closer than that: there the check of the maker's gap does it.
    for (const maker of Object.values(MAKERS)) for (const [, , gap] of maker.lines) expect(gap).toBeGreaterThanOrEqual(0.1);
    const { circuit, board } = two({ gap: 0.6 });
    const tracks = [straight([[-10, -20], [10, -20]], { id: "one" }), straight([[-10, -19.25], [10, -19.25]], { id: "other" })];
    expect(keys(circuit, { ...board, tracks })).toContain("warn close");
  });
  it("a narrow track gets as warm in twenty pieces as in one", () => {
    const { circuit, board } = two({ size: [100, 100], places: { a: { at: [-40, 0], turn: 90, side: "top", foot: "" }, b: { at: [40, 0], turn: 90, side: "top", foot: "" }, v: { at: [0, 20], turn: 0, side: "top", foot: "" } } });
    const pads = lay(circuit, board).pads;
    const [from, to] = ["a.1", "b.1"].map((ref) => pads.find((pad) => pad.ref === ref)!.at);
    const at = (k: number): [number, number] => [from[0] + ((to[0] - from[0]) * k) / 20, from[1] + ((to[1] - from[1]) * k) / 20];
    const amps = { "a.1": 3, "b.1": 3 };
    const hot = (tracks: Board["tracks"]) => Math.max(...[...look(circuit, { ...board, tracks }, amps).checked.tracks.values()].map((item) => item.warmer));
    const whole = hot([straight([from, to])]);
    expect(whole).toBeGreaterThan(100);
    expect(hot(Array.from({ length: 20 }, (_, k) => straight([at(k), at(k + 1)])))).toBeCloseTo(whole, 6);
  });
  it("capacitors on the shopping list say how many volts they stand", () => {
    const { circuit, board } = built("driver");
    const caps = shopping(lay(circuit, board), circuit, partNames(circuit, (key) => key), { cap: "cap", resistor: "resistor" }, "en-US").filter((item) => item.kind === "cap");
    expect(caps.length).toBeGreaterThan(1);
    for (const item of caps) expect(item.value).toMatch(/\d\sV$/);
  }, 30_000);
  it("turned, mirrored and scaled shapes in files of other programs", () => {
    const file = (more: string) => readGerber("x.gtl", `%FSLAX46Y46*%%MOMM*%%ADD10R,4X1*%%ADD11O,4X1*%${more}D10*X0Y0D03*D11*X10000000Y0D03*M02*`);
    const size = (more: string) => { const [box] = file(more).marks; const points = (box as { rings: [number, number][][] }).rings[0]; return [0, 1].map((k) => Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k]))); };
    expect(size("")).toEqual([4, 1]);
    size("%LR90*%").forEach((n, k) => expect(n).toBeCloseTo([1, 4][k], 9));
    expect(size("%LS0.5*%")).toEqual([2, 0.5]);
    const oval = file("%LMX*%%LR90*%").marks[1] as { a: [number, number]; b: [number, number]; r: number };
    expect(Math.abs(oval.a[1] - oval.b[1])).toBeCloseTo(3, 9);
    expect(oval.r).toBe(0.5);
  });
});

describe("what is counted is what is drawn", () => {
  it.each([[18, 6, 9, 4, 0.15], [40, 12, 12, 6, 0.2], [40, 12, 3, 4, 0.127], [68, 12, 3, 6, 0.1], [25, 8, 6, 2, 0.15]] as const)("a ring of %d mm with a hole of %d and %d coils", (out, hole, count, layers, gap) => {
    const sizes = { out, hole, count, poles: 8, layers, track: gap, space: gap, copper: 35, thick: 1 };
    const laps = lapsThatFit(sizes);
    expect(laps).toBeGreaterThan(0);
    const drawn = drawCoils({ ...sizes, turns: laps })!;
    expect(drawn.turns).toBe(laps);
    expect(closest(drawn)).toBeGreaterThanOrEqual(gap - 0.004);
  }, 30_000);
  it("two ways side by side share the current as their resistance asks", () => {
    const line = (a: XY, b: XY, um: number) => ({ shape: { a, b, r: 0.25 }, um });
    // Two pads, a straight track of 10 mm between them, and one of 30 mm that goes round.
    const pieces = [line([0, 0], [0, 0], 0), line([10, 0], [10, 0], 0), line([0, 0], [10, 0], 35), line([0, 0], [0, 10], 35), line([0, 10], [10, 10], 35), line([10, 10], [10, 0], 35)];
    const next: Record<number, number[]> = { 0: [2, 3], 1: [2, 5], 2: [0, 1], 3: [0, 4], 4: [3, 5], 5: [4, 1] };
    const shared = shareAmps(pieces.map((_, k) => k), (k) => pieces[k], (k) => next[k], new Map([[0, 2], [1, 2]]));
    expect(shared.get(2)).toBeCloseTo(1.5, 2);
    for (const k of [3, 4, 5]) expect(shared.get(k)).toBeCloseTo(0.5, 2);
  });
});
