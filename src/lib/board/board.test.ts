import { describe, expect, it } from "vitest";
import { cleanCircuit } from "../circuit/clean";
import { wire } from "../circuit/doc";
import { fromMotion, wireUp } from "../circuit/fromMotion";
import { partNames } from "../circuit/format";
import { STARTERS, starter } from "../circuit/starters";
import type { Circuit } from "../circuit/types";
import { plateFrom } from "../build/fromBoard";
import { boardEn, boardEs } from "../i18n/messages/board";
import { startOf } from "../motion/doc";
import { easyJob } from "../motion/size";
import { pinAmps } from "./amps";
import { checkBoard } from "./check";
import { closest, drawCoils } from "./coil";
import { coilBoard, startBoard } from "./doc";
import { warmer, widthFor } from "./heat";
import { finish, freeParts, look, makeBoard, repair, suggest, withLayers } from "./make";
import { lay } from "./netlist";
import { placement, shopping, table } from "./parts";
import { readGerber } from "./read";
import type { Board } from "./types";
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
    expect(table([["=1+1", "-2.5", "a,b"]])).toBe("\ufeff'=1+1,-2.5,\"a,b\"\r\n");
  });
  it("becomes a plate with holes for the Build page", () => {
    const { circuit, board } = built("led");
    const design = plateFrom("x", lay(circuit, { ...board, holes: [{ id: "h", at: [5, 5], across: 3.2 }] }), (key) => key)!;
    expect(design.parts[0]).toMatchObject({ material: "fr4", name: "board.build.board" });
    expect(design.parts[0].steps).toHaveLength(2);
  });
  it("has words for every problem the check can find", () => {
    const keys = ["short", "openOne", "open", "loose", "waitingOne", "waiting", "close", "closeMaker", "hot", "burns", "thin", "viaAmps", "outside", "edge", "holes", "drill", "ring", "screwEdge", "screw", "bump", "over", "far", "makerLayers", "makerThick", "makerCopper", "makerSmall", "makerLarge", "coilLayers", "coilCopper", "coilInner", "coilFine"];
    for (const key of keys) { expect(boardEn).toHaveProperty([`board.find.${key}`]); expect(boardEs).toHaveProperty([`board.find.${key}`]); }
  });
  it("makes a board for a circuit with nothing joined", () => {
    const circuit: Circuit = wire("x", { a: ["resistor"], b: ["led"] }, []);
    expect(makeBoard(circuit, startBoard(), {}).open).toBe(0);
  });
});
