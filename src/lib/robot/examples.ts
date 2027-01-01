import { wire } from "../circuit/doc";
import { arrange } from "../circuit/layout";
import type { Circuit, OwnPart } from "../circuit/types";
import { corners, emptyEye, emptyHand, emptyJoint, emptyRobot, emptyThing, emptyWheel, newId, oval } from "./doc";
import type { Kind, Robot } from "./types";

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

/** The motion sensor on the two wires for it, and how to ask it. */
const MOTION: [Parts, string[]] = [{ m: ["mpu6050"] }, ["p.5v m.vcc", "p.gnd2 m.gnd", "p.a4 m.sda", "p.a5 m.scl"]];
const LOOK = `int two() {
  int high = Wire.read();
  return (high << 8) | Wire.read();
}

// $2
void look() {
  Wire.beginTransmission(0x68);
  Wire.write(0x3B);
  Wire.endTransmission(false);
  Wire.requestFrom(0x68, 14);
  float x = two();
  two();
  float z = two();
  two();
  two();
  falls = two() / 131.0;
  two();
  tilt = atan2(-x, z) * 57.3;
}
`;
const STILL = `  Wire.begin();
  Wire.setClock(400000);
  Wire.beginTransmission(0x68);
  Wire.write(0x6B);
  Wire.write(0);
  Wire.endTransmission();
  // $3
  for (int k = 0; k < 200; k++) {
    look();
    still += falls / 200;
    delay(2);
  }
  lean = tilt;
  next = micros();
}
`;

const LEGS = [0, 1, 2, 3];
/** Eight small servos, for four legs, on a battery with a converter to 6 V of their own. */
const WALKER: [Parts, string[]] = [{ b: ["lithium", { ah: 1.2, most: 10, cells: "2" }], s: ["switch", { closed: "yes", most: "10" }], v: ["buck", { volts: 6 }], w: ["buck", { volts: 6 }], c: ["cap", { farads: 1e-3, rated: 16 }], e: ["cap", { farads: 1e-3, rated: 16 }], p: ["uno", { by: "code", usb: "no" }], ...Object.fromEntries(LEGS.flatMap((k) => [[`t${k}`, ["servo"]], [`u${k}`, ["servo"]]])) },
  ["b.plus s.1", "s.2 v.in w.in p.vin", "b.minus v.gnd w.gnd p.gnd c.2 e.2 t0.minus t1.minus t2.minus t3.minus u0.minus u1.minus u2.minus u3.minus", "v.out c.1 t0.plus t1.plus u0.plus u1.plus", "w.out e.1 t2.plus t3.plus u2.plus u3.plus", ...LEGS.flatMap((k) => [`p.d${2 + k} t${k}.signal`, `p.d${6 + k} u${k}.signal`])]];
/** The motor of most toy drones, 8.5 by 20 mm: 53,000 rounds a minute without a load and 4.5 A when it is held, at 3.7 V. */
const CORELESS: OwnPart = { id: "coreless", name: "8520", sheet: "", behaviour: "turns", pins: ["1", "2"], numbers: { maxVolts: 4.2, ohms: 0.82, henry: 1e-5, each: 6.5e-4, gear: 1, keeps: 100, rub: 6e-5, inertia: 0.13, load: 0, loadInertia: 0, hot: 125, perWatt: 20, seconds: 60, maxAmps: 0, drop: 0, goal: 0 } };
/** Four of them, each on its own switch, with one lithium cell for all and a converter to 5 V for the board. */
const FLYER: [Parts, string[]] = [{ b: ["lithium", { ah: 0.6, most: 20, cells: "1" }], v: ["boost", { volts: 5 }], c: ["cap", { farads: 4.7e-4, rated: 10 }], p: ["uno", { by: "code", usb: "no" }], ...Object.fromEntries(LEGS.flatMap((k) => [[`m${k}`, ["own:coreless"]], [`q${k}`, ["nmos", { model: "AO3400A" }]], [`d${k}`, ["diode", { model: "1N4007" }]], [`g${k}`, ["resistor", { ohms: 10000 }]]])) },
  ["b.plus v.in c.1 m0.p1 m1.p1 m2.p1 m3.p1 d0.k d1.k d2.k d3.k", "v.out p.5v", "b.minus v.gnd p.gnd c.2 q0.s q1.s q2.s q3.s g0.2 g1.2 g2.2 g3.2", ...LEGS.flatMap((k) => [`m${k}.p2 q${k}.d d${k}.a`, `p.d${[3, 5, 6, 11][k]} q${k}.g g${k}.1`])]];

interface Made { circuit: [Parts, string[]][]; own?: OwnPart[]; code: string; notes: Note[]; shape: (robot: Robot) => Partial<Omit<Robot, "job">> & { job: Partial<Robot["job"]> } }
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
  balance: {
    circuit: [UNO, MOTION], notes: [DRIVE_NOTE, ["Asks the sensor how it leans and how fast it falls.", "Pregunta al sensor cuánto se inclina y con qué rapidez cae."], ["Hold it still and upright until it has found out what the sensor says when nothing turns.", "Sujétalo quieto y derecho hasta que averigüe qué dice el sensor cuando nada gira."], ["Lean a little against the way it rolls, so that it stays where it is.", "Se inclina un poco en contra de hacia donde rueda, para quedarse en su sitio."], ["The more it leans and the faster it falls, the harder the wheels run after it.", "Cuanto más se inclina y más rápido cae, con más fuerza lo siguen las ruedas."]],
    code: `#include <Wire.h>\n\nfloat tilt, falls, still = 0;\nfloat lean = 0, pace = 0, way = 0;\nunsigned long next;\n\n${DRIVE}\n${LOOK}\n${SETUP.replace("}\n", STILL)}\nvoid loop() {\n  look();\n  lean = 0.99 * (lean + (falls - still) * 0.005) + 0.01 * tilt;\n  // $4\n  float wish = constrain(-0.06 * pace - 0.025 * way, -4, 4);\n  // $5\n  float power = 50 * (lean - wish) + 2 * (falls - still);\n  power = constrain(power, -255, 255);\n  drive(power, power);\n  pace += (power - pace) * 0.1;\n  way += pace * 0.005;\n  while (micros() < next) {}\n  next += 5000;\n}\n`,
    shape: () => ({ wheels: [emptyWheel({ motor: "l", y: 85, size: 80 }), emptyWheel({ motor: "r", y: -85, size: 80 })], eyes: [emptyEye("m", "lean", { x: 0 })], job: { kind: "stay", spots: [], near: 400, seconds: 10 } }),
  },
  tracks: {
    circuit: [PICO], notes: [PY_NOTE], code: `${PY_DRIVE}\ndrive(100, 100)\n`,
    // 600 g: up 18° of sand its two motors are asked for under half of the 0.078 N·m their sheet gives. At 900 g it was seven tenths, and the time ran out.
    shape: (robot) => ({ body: { ...robot.body, grams: 600 }, wheels: [emptyWheel({ kind: "track", motor: "l", x: 0, y: 70, size: 45, long: 140 }), emptyWheel({ kind: "track", motor: "r", x: 0, y: -70, size: 45, long: 140 })], world: { ...robot.world, floor: "sand", things: [emptyThing("ramp", { x: 1.6, y: 1, long: 1, wide: 1, much: 18 })] }, job: { kind: "spots", spots: [[2.4, 1]], near: 150, seconds: 20 } }),
  },
  sideways: {
    circuit: [UNO, [{ e: ["driver2"], a: ["gearmotor"], z: ["gearmotor"] }, ["d.vm e.vm", "p.5v e.vcc e.stby", "p.gnd2 e.gnd", "p.d3 e.pwma", "p.d2 e.ain1", "p.d4 e.ain2", "p.d11 e.pwmb", "p.d12 e.bin1", "p.d13 e.bin2", "e.ao1 a.1", "e.ao2 a.2", "e.bo1 z.1", "e.bo2 z.2"]]],
    notes: [["Front left, front right, back left, back right.", "Delante a la izquierda, delante a la derecha, detrás a la izquierda, detrás a la derecha."], ["The slanted rollers push to the side when neighbours turn different ways.", "Los rodillos inclinados empujan de lado cuando las ruedas vecinas giran al revés."]],
    code: `// $1\nconst int fast[4] = {5, 6, 3, 11}, one[4] = {7, 9, 2, 12}, two[4] = {8, 10, 4, 13};\n\nvoid wheel(int k, int speed) {\n  digitalWrite(one[k], speed >= 0);\n  digitalWrite(two[k], speed < 0);\n  analogWrite(fast[k], min(abs(speed), 255));\n}\n\n// $2\nvoid go(int ahead, int left, int ms) {\n  wheel(0, ahead - left);\n  wheel(1, ahead + left);\n  wheel(2, ahead + left);\n  wheel(3, ahead - left);\n  delay(ms);\n}\n\nvoid setup() {\n  for (int pin = 2; pin <= 13; pin++) pinMode(pin, OUTPUT);\n  go(150, 0, 1330);\n  go(0, 0, 300);\n  go(0, 150, 1490);\n  go(0, 0, 300);\n  go(-150, 0, 1330);\n  go(0, 0, 0);\n}\n\nvoid loop() {}\n`,
    // Light, and timed for motors as strong as their sheet says: with more weight the four motors pull less alike, it turns while it goes sideways and misses the last place.
    shape: (robot) => ({ body: { ...robot.body, grams: 400 }, wheels: [emptyWheel({ motor: "l", x: 60, y: 75, rollers: "right" }), emptyWheel({ motor: "r", x: 60, y: -75, rollers: "left" }), emptyWheel({ motor: "a", x: -60, y: 75, rollers: "left" }), emptyWheel({ motor: "z", x: -60, y: -75, rollers: "right" })], world: { ...robot.world, start: { x: 0.5, y: 0.5, turn: 0 } }, job: { kind: "spots", spots: [[1.4, 0.5], [1.4, 1.4], [0.5, 1.4]], near: 150, seconds: 12 } }),
  },
  legs: {
    circuit: [WALKER], notes: [["Two motors for each leg: left front, right front, right back, left back.", "Dos motores por pata: delante a la izquierda, delante a la derecha, detrás a la derecha, detrás a la izquierda."], ["Two legs across from each other lift and swing ahead, while the other two push the body along.", "Dos patas en diagonal se levantan y avanzan mientras las otras dos empujan el cuerpo."]],
    code: `#include <Servo.h>\n\n// $1\nServo round_[4], lift[4];\nconst int side[4] = {-1, 1, 1, -1};\nfloat ahead[4], up[4];\n\nvoid show() {\n  for (int k = 0; k < 4; k++) {\n    round_[k].write(90 + side[k] * ahead[k]);\n    lift[k].write(90 + up[k]);\n  }\n}\n\n// $2\nvoid step(int pair) {\n  for (int k = 0; k < 4; k++) up[k] = k % 2 == pair ? 25 : 0;\n  show();\n  delay(90);\n  for (int n = 1; n <= 10; n++) {\n    for (int k = 0; k < 4; k++) ahead[k] = (k % 2 == pair ? 1 : -1) * (-25 + 5 * n);\n    show();\n    delay(20);\n  }\n  for (int k = 0; k < 4; k++) up[k] = 0;\n  show();\n  delay(110);\n}\n\nvoid setup() {\n  for (int k = 0; k < 4; k++) {\n    round_[k].attach(2 + k);\n    lift[k].attach(6 + k);\n  }\n  show();\n  delay(500);\n}\n\nvoid loop() {\n  step(0);\n  step(1);\n}\n`,
    shape: (robot) => ({ legs: robot.legs.map((leg, k) => ({ ...leg, joints: leg.joints.map((joint, n) => ({ ...joint, motor: `${n ? "u" : "t"}${k}` })) })), job: { kind: "spots", spots: [[1, 1]], near: 100, seconds: 20 } }),
  },
  drone: {
    circuit: [FLYER, [{ m: ["mpu6050"], h: ["sonar"] }, ["p.5v m.vcc h.vcc", "p.gnd2 m.gnd h.gnd", "p.a4 m.sda", "p.a5 m.scl", "p.d7 h.trig", "p.d8 h.echo"]]], own: [CORELESS],
    notes: [["Left front, right front, right back, left back. Use a small board with this chip, such as a Nano: a whole Uno is too heavy to fly.", "Delante a la izquierda, delante a la derecha, detrás a la derecha, detrás a la izquierda. Usa una placa pequeña con este chip, como una Nano: una Uno entera pesa demasiado."], ["Asks the sensor how it leans and how fast it turns.", "Pregunta al sensor cuánto se inclina y con qué rapidez gira."], ["Stay on the floor until it has found out what the sensor says when nothing turns.", "Se queda en el suelo hasta que averigua qué dice el sensor cuando nada gira."], ["The sensor under it looks at the floor. Too low: push harder. Rising fast: push less.", "El sensor de abajo mira al suelo. Demasiado bajo: más fuerza. Si sube rápido: menos fuerza."], ["The side that hangs down gets more push, and turning is held back by the two that turn the other way.", "El lado que cuelga recibe más empuje, y el giro lo frenan las dos hélices que giran al revés."]],
    code: `#include <Wire.h>\n\n// $1\nconst int pins[4] = {3, 5, 6, 11};\nfloat nose, side, noseSpeed, sideSpeed, turnSpeed, stillNose = 0, stillSide = 0, stillTurn = 0;\nfloat leanNose = 0, leanSide = 0, sumNose = 0, sumSide = 0, sumTurn = 0;\nfloat high = 0, rise = 0, sumHigh = 0;\nint turn = 0;\nunsigned long next, began;\n\nint two() {\n  int most = Wire.read();\n  return (most << 8) | Wire.read();\n}\n\n// $2\nvoid look() {\n  Wire.beginTransmission(0x68);\n  Wire.write(0x3B);\n  Wire.endTransmission(false);\n  Wire.requestFrom(0x68, 14);\n  float x = two(), y = two(), z = two();\n  two();\n  sideSpeed = two() / 65.5;\n  noseSpeed = two() / 65.5;\n  turnSpeed = two() / 65.5;\n  nose = atan2(-x, z) * 57.3;\n  side = atan2(y, z) * 57.3;\n}\n\nfloat far() {\n  digitalWrite(7, HIGH);\n  delayMicroseconds(10);\n  digitalWrite(7, LOW);\n  return pulseIn(8, HIGH, 6000) / 58.0;\n}\n\nvoid tell(byte where, byte what) {\n  Wire.beginTransmission(0x68);\n  Wire.write(where);\n  Wire.write(what);\n  Wire.endTransmission();\n}\n\nvoid setup() {\n  pinMode(7, OUTPUT);\n  Wire.begin();\n  Wire.setClock(400000);\n  tell(0x6B, 0);\n  tell(0x1B, 8);\n  // $3\n  for (int k = 0; k < 200; k++) {\n    look();\n    stillNose += noseSpeed / 200;\n    stillSide += sideSpeed / 200;\n    stillTurn += turnSpeed / 200;\n    delay(2);\n  }\n  began = millis();\n  next = micros();\n}\n\nvoid loop() {\n  look();\n  noseSpeed -= stillNose;\n  sideSpeed -= stillSide;\n  turnSpeed -= stillTurn;\n  leanNose = 0.998 * (leanNose + noseSpeed * 0.004) + 0.002 * nose;\n  leanSide = 0.998 * (leanSide + sideSpeed * 0.004) + 0.002 * side;\n\n  // $4\n  if (++turn == 12) {\n    turn = 0;\n    float cm = far();\n    rise += ((cm - high) / 0.048 - rise) * 0.5;\n    high = cm;\n  }\n  float wish = min(40.0, 5 + (millis() - began) * 0.02);\n  sumHigh = constrain(sumHigh + (wish - high) * 0.004, -30, 30);\n  float push = constrain(130 + 1.6 * (wish - high) + 1.5 * sumHigh - 1.2 * rise, 30, 220);\n\n  // $5\n  sumNose = constrain(sumNose + leanNose * 0.004, -10, 10);\n  sumSide = constrain(sumSide + leanSide * 0.004, -10, 10);\n  sumTurn = constrain(sumTurn + turnSpeed * 0.004, -20, 20);\n  float n = 1.2 * leanNose + 1.0 * sumNose + 0.25 * noseSpeed;\n  float s = 1.2 * leanSide + 1.0 * sumSide + 0.25 * sideSpeed;\n  float t = 1.0 * turnSpeed + 1.0 * sumTurn;\n  analogWrite(pins[0], constrain(push + n - s - t, 0, 255));\n  analogWrite(pins[1], constrain(push + n + s + t, 0, 255));\n  analogWrite(pins[2], constrain(push - n + s - t, 0, 255));\n  analogWrite(pins[3], constrain(push - n - s + t, 0, 255));\n  while (micros() < next) {}\n  next += 4000;\n}\n`,
    shape: (robot) => ({ world: { ...robot.world, long: 8, wide: 8, start: { x: 4, y: 4, turn: 0 } }, body: { grams: 70, long: 110, wide: 110, high: 20, ahead: 0, tall: 30 }, props: corners(50, { size: 65, pitch: 45, grams: 0.6, up: 32 }).map((prop, k) => ({ ...prop, motor: `m${k}` })), eyes: [emptyEye("m", "lean", { x: 0 }), emptyEye("h", "down", { x: 0 })], job: { kind: "stay", spots: [], near: 3000, seconds: 6, high: 0.4 } }),
  },
  grip: {
    circuit: [[{ u: ["usb", { most: "3" }], c: ["cap", { farads: 1e-3, rated: 10 }], p: ["uno", { by: "code", usb: "yes" }], s1: ["servo"], s2: ["servo"], s3: ["servo"] }, ["u.plus s1.plus s2.plus s3.plus c.1", "u.minus s1.minus s2.minus s3.minus c.2 p.gnd", "p.d9 s1.signal", "p.d10 s2.signal", "p.d11 s3.signal"]]],
    notes: [["Go to these angles little by little, so that it does not jerk.", "Va a estos ángulos poco a poco, para no dar tirones."], ["Told to close further than the thing is wide, the fingers keep squeezing it.", "Si les pides cerrarse más de lo que mide el objeto, los dedos siguen apretándolo."]],
    code: `#include <Servo.h>\n\nServo shoulder, elbow, fingers;\nfloat a = 90, b = 90;\n\n// $1\nvoid go(float toA, float toB) {\n  float fromA = a, fromB = b;\n  for (int k = 1; k <= 60; k++) {\n    a = fromA + (toA - fromA) * k / 60;\n    b = fromB + (toB - fromB) * k / 60;\n    shoulder.write(a);\n    elbow.write(b);\n    delay(20);\n  }\n  delay(300);\n}\n\nvoid setup() {\n  shoulder.attach(9);\n  elbow.attach(10);\n  fingers.attach(11);\n  fingers.write(90);\n  go(60, 0);\n  // $2\n  fingers.write(150);\n  delay(500);\n  go(90, 90);\n  go(120, 180);\n  fingers.write(90);\n}\n\nvoid loop() {}\n`,
    shape: () => ({ joints: [emptyJoint({ motor: "s1", long: 80, grams: 25, rest: 90, low: 0, high: 180 }), emptyJoint({ motor: "s2", long: 100, grams: 12, rest: 0, low: -100, high: 100 })], load: 0, hand: emptyHand({ motor: "s3", open: 50, way: 60, grams: 25 }), item: { grams: 40, wide: 30, breaks: 30 }, job: { kind: "carry", spots: [[0.127, 0.019], [-0.127, 0.019]], near: 12, seconds: 10 } }),
  },
  arm: {
    circuit: [[{ p: ["uno", { by: "code" }], b: ["aa", { cells: "4" }], c: ["cap", { farads: 1e-3, rated: 10 }], s1: ["servo"], s2: ["servo"] }, ["b.plus s1.plus s2.plus c.1", "b.minus s1.minus s2.minus c.2 p.gnd", "p.d9 s1.signal", "p.d10 s2.signal"]]],
    notes: [["Go to these angles little by little, so that it does not jerk.", "Va a estos ángulos poco a poco, para no dar tirones."]],
    code: `#include <Servo.h>\n\nServo shoulder, elbow;\nfloat a = 90, b = 90;\n\n// $1\nvoid go(float toA, float toB) {\n  float fromA = a, fromB = b;\n  for (int k = 1; k <= 50; k++) {\n    a = fromA + (toA - fromA) * k / 50;\n    b = fromB + (toB - fromB) * k / 50;\n    shoulder.write(a);\n    elbow.write(b);\n    delay(15);\n  }\n}\n\nvoid setup() {\n  shoulder.attach(9);\n  elbow.attach(10);\n  delay(500);\n}\n\nvoid loop() {\n  go(120, 45);\n  delay(500);\n  go(50, 90);\n  delay(500);\n}\n`,
    shape: () => ({ joints: [emptyJoint({ motor: "s1", long: 80, grams: 25, rest: 90, low: 0, high: 180 }), emptyJoint({ motor: "s2", long: 80, grams: 12, rest: 0 })], load: 20, job: { kind: "spots", spots: [[-0.019, 0.146], [0.103, 0.123]], near: 10, seconds: 8 } }),
  },
} satisfies Record<string, Made>;

const KIND: Record<string, Kind> = { arm: "arm", grip: "arm", balance: "balance", legs: "legs", drone: "drone" };
export type ExampleId = keyof typeof LIST;
export const EXAMPLES = Object.keys(LIST) as ExampleId[];
export function exampleOf(id: ExampleId, name: string, es = false): Robot {
  const made: Made = LIST[id];
  const parts: Parts = Object.assign({}, ...made.circuit.map(([some]) => some));
  const drawn = arrange(wire(name, parts, made.circuit.flatMap(([, nets]) => nets), made.own));
  const circuit: Circuit = { ...drawn, id: newId(), parts: drawn.parts.map((part) => (part.options.by === "code" ? { ...part, code: noted(made.code, made.notes, es) } : part)) };
  const robot = { ...emptyRobot(name, KIND[id] ?? "wheels"), circuit };
  const shape = made.shape(robot);
  return { ...robot, ...shape, job: { ...robot.job, ...shape.job } };
}
