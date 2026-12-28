// Turns avr8js's long list of "is it this instruction?" questions into one short function for each instruction, so that a
// table can say at once which to run. The work each one does is copied word for word.
// Usage: node scripts/uno/instructions.mjs
import { readFileSync, writeFileSync } from "node:fs";

const from = readFileSync(new URL("../../node_modules/avr8js/dist/esm/cpu/instruction.js", import.meta.url), "utf8").split("\n");
const start = from.findIndex((line) => line.startsWith("export function avrInstruction"));
const end = from.findIndex((line, k) => k > start && line === "    cpu.pc = (cpu.pc + 1) % cpu.progMem.length;");
const ops = [];
let asking = "";
for (const line of from.slice(start + 2, end)) {
  if (asking || /^ {4}(else )?if \(/.test(line)) {
    asking += ` ${line.trim()}`;
    if (!asking.endsWith("{")) continue;
    ops.push({ when: /^ (?:else )?if \((.*)\) \{$/.exec(asking)[1], body: [] });
    asking = "";
  } else if (line !== "    }") {
    if (!/^ {8}/.test(line)) throw new Error(`Unexpected line: ${line}`);
    ops.at(-1).body.push(line.slice(4));
  }
}
if (ops.length < 95) throw new Error(`Only ${ops.length} instructions found`);
const text = `// Made by scripts/uno/instructions.mjs from avr8js. Do not edit.
// SPDX-License-Identifier: MIT
// Copyright (c) Uri Shaked and contributors
/* eslint-disable */
import type { CPU } from "avr8js";

export type Op = (cpu: CPU, opcode: number) => void;
const isTwoWordInstruction = (opcode: number) => (opcode & 0xfe0f) === 0x9000 || (opcode & 0xfe0f) === 0x9200 || (opcode & 0xfe0e) === 0x940e || (opcode & 0xfe0e) === 0x940c;

/** Which instruction it is, and what that does. The first that fits is the one. */
export const OPS: readonly [is: (opcode: number) => boolean, run: Op][] = [
${ops.map(({ when, body }) => `  [(opcode) => Boolean(${when}), (cpu, opcode) => {\n${body.join("\n")}\n  }],`).join("\n")}
];
export const NOTHING: Op = () => {};
`;
writeFileSync(new URL("../../src/lib/code/instructions.ts", import.meta.url), text);
console.log(`${ops.length} instructions`);
