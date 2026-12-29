import { wire } from "../circuit/doc";
import { arrange } from "../circuit/layout";
import type { Circuit } from "../circuit/types";
import { emptyEye, emptyJoint, emptyRobot, emptyThing, emptyWheel, newId, oval } from "./doc";
import type { Robot } from "./types";

type Parts = Parameters<typeof wire>[1];
type Note = [en: string, es: string];
const noted = (code: string, notes: Note[], es: boolean) => code.replace(/\$(\d)/g, (_, n: string) => notes[Number(n) - 1][es ? 1 : 0]);

/** Two motors on a driver for two, on an Uno or a Pico, all from one battery. Pins of the driver: how fast, and which way. */
const UNO: [Parts, string[]] = [{ b: ["lithium", { ah: 1.2, most: 5, cells: "2" }], s: ["switch", { closed: "yes", most: "3" }], c: ["cap", { farads: 4.7e-4, rated: 16 }], p: ["uno", { by: "code", usb: "no" }], d: ["driver2"], l: ["gearmotor"], r: ["gearmotor"] },
  ["b.plus s.1", "s.2 p.vin d.vm c.1", "p.5v d.vcc d.stby", "b.minus p.gnd d.gnd c.2", "p.d5 d.pwma", "p.d7 d.ain1", "p.d8 d.ain2", "p.d6 d.pwmb", "p.d9 d.bin1", "p.d10 d.bin2", "d.ao1 l.1", "d.ao2 l.2", "d.bo1 r.1", "d.bo2 r.2"]];
const PICO: [Parts, string[]] = [{ b: ["aa", { cells: "3" }], s: ["switch", { closed: "yes", most: "3" }], c: ["cap", { farads: 4.7e-4, rated: 10 }], p: ["pico", { by: "code", usb: "no" }], d: ["driver2"], l: ["gearmotor"], r: ["gearmotor"] },
  ["b.plus s.1", "s.2 p.vsys d.vm c.1", "p.3v3 d.vcc d.stby", "b.minus p.gnd d.gnd c.2", "p.gp16 d.pwma", "p.gp17 d.ain1", "p.gp18 d.ain2", "p.gp19 d.pwmb", "p.gp20 d.bin1", "p.gp21 d.bin2", "d.ao1 l.1", "d.ao2 l.2", "d.bo1 r.1", "d.bo2 r.2"]];
/** Two light sensors, each with a resistor, that give more volts the darker it is. */
const eyes = (left: string, right: string, plus: string, ohms: number): [Parts, string[]] => [{ el: ["ldr"], er: ["ldr"], rl: ["resistor", { ohms }], rr: ["resistor", { ohms }] }, [`${plus} rl.1 rr.1`, `rl.2 el.1 ${left}`, `rr.2 er.1 ${right}`, "el.2 er.2 p.gnd2"]];

const DRIVE = `// $1
void drive(int left, int right) {
  digitalWrite(7, left >= 0);
  digitalWrite(8, left < 0);
  analogWrite(5, min(abs(left), 255));
  digitalWrite(9, right >= 0);
  digitalWrite(10, right < 0);
  analogWrite(6, min(abs(right), 255));
}
`;
const SETUP = `void setup() {
  for (int pin = 5; pin <= 10; pin++) pinMode(pin, OUTPUT);
}
`;
const DRIVE_NOTE: Note = ["-255 is full speed back, 255 is full speed ahead.", "-255 es a toda velocidad hacia atrás, 255 a toda velocidad hacia delante."];
const PY_DRIVE = `from machine import Pin, PWM, ADC
from time import sleep_ms

fast_l, fast_r = PWM(Pin(16), freq=1000, duty_u16=0), PWM(Pin(19), freq=1000, duty_u16=0)
l1, l2 = Pin(17, Pin.OUT), Pin(18, Pin.OUT)
r1, r2 = Pin(20, Pin.OUT), Pin(21, Pin.OUT)

# $1
def drive(left, right):
    l1.value(left >= 0)
    l2.value(left < 0)
    r1.value(right >= 0)
    r2.value(right < 0)
    fast_l.duty_u16(int(min(abs(left), 100) * 655))
    fast_r.duty_u16(int(min(abs(right), 100) * 655))
`;
const PY_NOTE: Note = ["-100 is full speed back, 100 is full speed ahead.", "-100 es a toda velocidad hacia atrás, 100 a toda velocidad hacia delante."];

interface Made { circuit: [Parts, string[]][]; code: string; notes: Note[]; shape: (robot: Robot) => Partial<Robot> }
const twoWheels = (size = 65) => [emptyWheel({ motor: "l", x: -40, y: 75, size }), emptyWheel({ motor: "r", x: -40, y: -75, size }), emptyWheel({ kind: "ball", x: 70, y: 0, size: 15, grip: 0 })];
const LIST = {
  line: {
    circuit: [UNO, eyes("p.a0", "p.a1", "p.5v", 10000)], notes: [DRIVE_NOTE, ["How much darker it is on the left than on the right.", "Cuánto más oscuro está a la izquierda que a la derecha."], ["Dark on the left: the line is there, so turn left.", "Oscuro a la izquierda: la línea está ahí, así que gira a la izquierda."]],
    code: `${DRIVE}\n${SETUP}\nvoid loop() {\n  // $2\n  int error = analogRead(A0) - analogRead(A1);\n  // $3\n  int turn = error / 3;\n  drive(110 - turn, 110 + turn);\n  delay(5);\n}\n`,
    shape: (robot) => ({ wheels: twoWheels(), eyes: [emptyEye("el", "floor", { x: 80, y: 14 }), emptyEye("er", "floor", { x: 80, y: -14 })], world: { ...robot.world, line: oval(1.5, 1, 2.2, 1.3), start: { x: 1.2, y: 0.35, turn: 0 } }, job: { kind: "line", spots: [], near: 100, seconds: 30 } }),
  },
  walls: {
    circuit: [UNO, [{ el: ["distance"], er: ["distance"] }, ["p.5v el.vcc er.vcc", "el.gnd er.gnd p.gnd2", "el.out p.a0", "er.out p.a1"]]],
    notes: [DRIVE_NOTE, ["The closer something is, the higher the number.", "Cuanto más cerca hay algo, más alto es el número."], ["Turn away from the closer side until there is room again.", "Gira hacia el lado contrario hasta que vuelva a haber sitio."]],
    code: `${DRIVE}\n${SETUP}\n// $2\nbool close() {\n  return analogRead(A0) > 200 || analogRead(A1) > 200;\n}\n\nvoid loop() {\n  if (close()) {\n    // $3\n    int turn = analogRead(A0) > analogRead(A1) ? 120 : -120;\n    while (close()) {\n      drive(turn, -turn);\n      delay(20);\n    }\n  }\n  drive(130, 130);\n  delay(20);\n}\n`,
    shape: (robot) => ({ wheels: twoWheels(), eyes: [emptyEye("el", "ahead", { x: 60, y: 60, turn: 15 }), emptyEye("er", "ahead", { x: 60, y: -60, turn: -15 })], world: { ...robot.world, things: [emptyThing("wall", { x: 1.6, y: 0.5, long: 0.3, wide: 0.3 }), emptyThing("wall", { x: 2.2, y: 1.4, long: 0.5, wide: 0.15, turn: 30 })] }, job: { kind: "roam", spots: [], near: 100, seconds: 20 } }),
  },
  light: {
    circuit: [PICO, eyes("p.gp26", "p.gp27", "p.3v3", 2200)], notes: [PY_NOTE, ["The darker it is, the higher the number.", "Cuanto más oscuro, más alto es el número."], ["Brighter on the left: turn left.", "Más luz a la izquierda: gira a la izquierda."]],
    code: `${PY_DRIVE}\nleft_eye, right_eye = ADC(Pin(26)), ADC(Pin(27))\n\nwhile True:\n    # $2\n    left, right = left_eye.read_u16(), right_eye.read_u16()\n    # $3\n    turn = max(-40, min(40, (right - left) / 150))\n    drive(55 - turn, 55 + turn)\n    sleep_ms(20)\n`,
    shape: (robot) => ({ wheels: twoWheels(), eyes: [emptyEye("el", "light", { x: 80, y: 40, turn: 45 }), emptyEye("er", "light", { x: 80, y: -40, turn: -45 })], world: { ...robot.world, light: 60, things: [emptyThing("lamp", { x: 2.5, y: 1.7, much: 400 })] }, job: { kind: "spots", spots: [[2.5, 1.7]], near: 200, seconds: 20 } }),
  },
  ramp: {
    circuit: [PICO], notes: [PY_NOTE], code: `${PY_DRIVE}\ndrive(100, 100)\n`,
    shape: (robot) => ({ wheels: twoWheels(), world: { ...robot.world, things: [emptyThing("ramp", { x: 1.6, y: 1, long: 1, wide: 1, much: 12 })] }, job: { kind: "spots", spots: [[2.4, 1]], near: 150, seconds: 15 } }),
  },
  arm: {
    circuit: [[{ p: ["uno", { by: "code" }], b: ["aa", { cells: "4" }], c: ["cap", { farads: 1e-3, rated: 10 }], s1: ["servo"], s2: ["servo"] }, ["b.plus s1.plus s2.plus c.1", "b.minus s1.minus s2.minus c.2 p.gnd", "p.d9 s1.signal", "p.d10 s2.signal"]]],
    notes: [["Go to these angles little by little, so that it does not jerk.", "Va a estos ángulos poco a poco, para no dar tirones."]],
    code: `#include <Servo.h>\n\nServo shoulder, elbow;\nfloat a = 90, b = 90;\n\n// $1\nvoid go(float toA, float toB) {\n  float fromA = a, fromB = b;\n  for (int k = 1; k <= 50; k++) {\n    a = fromA + (toA - fromA) * k / 50;\n    b = fromB + (toB - fromB) * k / 50;\n    shoulder.write(a);\n    elbow.write(b);\n    delay(15);\n  }\n}\n\nvoid setup() {\n  shoulder.attach(9);\n  elbow.attach(10);\n  delay(500);\n}\n\nvoid loop() {\n  go(120, 45);\n  delay(500);\n  go(50, 90);\n  delay(500);\n}\n`,
    shape: () => ({ joints: [emptyJoint({ motor: "s1", long: 80, grams: 25, rest: 90, low: 0, high: 180 }), emptyJoint({ motor: "s2", long: 80, grams: 12, rest: 0 })], load: 20, job: { kind: "spots", spots: [[-0.019, 0.146], [0.103, 0.123]], near: 10, seconds: 8 } }),
  },
} satisfies Record<string, Made>;

export type ExampleId = keyof typeof LIST;
export const EXAMPLES = Object.keys(LIST) as ExampleId[];
export function exampleOf(id: ExampleId, name: string, es = false): Robot {
  const made: Made = LIST[id];
  const parts: Parts = Object.assign({}, ...made.circuit.map(([some]) => some));
  const drawn = arrange(wire(name, parts, made.circuit.flatMap(([, nets]) => nets)));
  const circuit: Circuit = { ...drawn, id: newId(), parts: drawn.parts.map((part) => (part.options.by === "code" ? { ...part, code: noted(made.code, made.notes, es) } : part)) };
  const robot = { ...emptyRobot(name, id === "arm" ? "arm" : "wheels"), circuit };
  return { ...robot, ...made.shape(robot) };
}
