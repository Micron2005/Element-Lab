import type { XY } from "./types";

/** Letters as lines, on a grid 4 wide and 6 high from the top left. Points are two digits, lines are parted by spaces. */
const D: Record<string, XY[][]> = {};
const put = (letter: string, text: string) => { D[letter] = text.split(" ").map((line) => line.match(/../g)!.map((pair) => [Number(pair[0]), Number(pair[1])])); };
put("0", "103041453616050110 4105"); put("1", "112026 1636"); put("2", "01103041420646"); put("3", "011030414233 23334445361605"); put("4", "300343 3036"); put("5", "400002324345361605"); put("6", "4130100105163645443303"); put("7", "004016"); put("8", "103041423313020110 1304051636454433"); put("9", "0516364541301001021343");
put("A", "062046 1434"); put("B", "00063645443303 00304142 4233"); put("C", "4130100105163645"); put("D", "00062645412000"); put("E", "40000646 0333"); put("F", "400006 0333"); put("G", "41301001051636454323"); put("H", "0006 4046 0343"); put("I", "1030 2026 1636"); put("J", "304045361605"); put("K", "0006 4003 1346"); put("L", "000646"); put("M", "0600234046"); put("N", "06004640"); put("O", "103041453616050110"); put("P", "06003041423303"); put("Q", "103041453616050110 2446"); put("R", "06003041423303 2346"); put("S", "413010010213334445361605"); put("T", "0040 2026"); put("U", "000516364540"); put("V", "002640"); put("W", "0016233640"); put("X", "0046 4006"); put("Y", "002340 2326"); put("Z", "00400646");
put("+", "0343 2125"); put("-", "0343"); put(".", "2526"); put("/", "0640"); put("_", "0646"); put(":", "2122 2425");

/** Lines that draw a word around a point, `high` millimetres tall. Letters that are not here are left out. */
export function words(text: string, [x, y]: XY, high: number, mirror = false): XY[][] {
  const plain = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const scale = high / 6;
  const wide = plain.length * 5 - 1;
  return [...plain].flatMap((letter, k) => (D[letter] ?? []).map((line) => line.map(([a, b]): XY => [x + (mirror ? -1 : 1) * (k * 5 + a - wide / 2) * scale, y + (b - 3) * scale])));
}
export const wordWide = (text: string, high: number) => ((text.length * 5 - 1) * high) / 6;
