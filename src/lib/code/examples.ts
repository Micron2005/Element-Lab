/** Short programs to start from. The notes in them are in the reader's language, the rest is the same everywhere. */
type Note = [en: string, es: string];
interface Example { code: string; notes: Note[] }

const LIST = {
  blink: { notes: [["Runs once, when the board starts.", "Se ejecuta una vez, al arrancar la placa."], ["Runs again and again.", "Se repite una y otra vez."], ["milliseconds", "milisegundos"]], code: `// $1
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

// $2
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);  // $3
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
` },
  button: { notes: [["The button joins pin 2 to minus, so pressed reads LOW.", "El botón une el pin 2 al negativo, así que pulsado se lee LOW."]], code: `const int button = 2;
const int led = 9;

void setup() {
  // $1
  pinMode(button, INPUT_PULLUP);
  pinMode(led, OUTPUT);
}

void loop() {
  if (digitalRead(button) == LOW) {
    digitalWrite(led, HIGH);
  } else {
    digitalWrite(led, LOW);
  }
}
` },
  fade: { notes: [["Only pins 3, 5, 6, 9, 10 and 11 can dim.", "Solo los pines 3, 5, 6, 9, 10 y 11 pueden atenuar."], ["0 is off, 255 is fully on.", "0 es apagado, 255 es encendido del todo."]], code: `// $1
const int led = 9;

void setup() {
  pinMode(led, OUTPUT);
}

void loop() {
  // $2
  for (int level = 0; level <= 255; level += 5) {
    analogWrite(led, level);
    delay(20);
  }
  for (int level = 255; level >= 0; level -= 5) {
    analogWrite(led, level);
    delay(20);
  }
}
` },
  messages: { notes: [["What you print shows up under Messages.", "Lo que imprimes aparece en Mensajes."], ["0 to 1023 stands for 0 to 5 volts.", "De 0 a 1023 equivale a 0 a 5 voltios."]], code: `// $1
void setup() {
  Serial.begin(9600);
}

void loop() {
  int reading = analogRead(A0);
  // $2
  float volts = reading * 5.0 / 1023.0;
  Serial.print("A0: ");
  Serial.print(volts);
  Serial.println(" V");
  delay(500);
}
` },
  servo: { notes: [["Turn the knob and the servo follows.", "Gira el mando y el servo lo sigue."], ["The servo needs a moment to get there.", "El servo necesita un momento para llegar."]], code: `#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(9);
}

// $1
void loop() {
  int reading = analogRead(A0);
  int angle = map(reading, 0, 1023, 0, 180);
  arm.write(angle);
  delay(15);  // $2
}
` },
} satisfies Record<string, Example>;

export type ExampleId = keyof typeof LIST;
export const EXAMPLES = Object.keys(LIST) as ExampleId[];

/** The same programs in Python. LIGHT, LED, BUTTON, KNOB and SERVO stand for pins that suit each board. */
const PYTHON: Record<ExampleId, Example> = {
  blink: { notes: [["Runs once, when the board starts.", "Se ejecuta una vez, al arrancar la placa."], ["Everything further in runs again and again.", "Todo lo que va más adentro se repite una y otra vez."], ["seconds", "segundos"]], code: `from machine import Pin
from time import sleep

# $1
led = Pin(LIGHT, Pin.OUT)

# $2
while True:
    led.on()
    sleep(0.5)  # $3
    led.off()
    sleep(0.5)
` },
  button: { notes: [["The button joins its pin to minus, so pressed reads 0.", "El botón une su pin al negativo, así que pulsado se lee 0."]], code: `from machine import Pin

# $1
button = Pin(BUTTON, Pin.IN, Pin.PULL_UP)
led = Pin(LED, Pin.OUT)

while True:
    if button.value() == 0:
        led.on()
    else:
        led.off()
` },
  fade: { notes: [["1000 pulses a second, too fast to see.", "1000 pulsos por segundo, demasiado rápido para verlo."], ["0 is off, 65535 is fully on.", "0 es apagado, 65535 es encendido del todo."]], code: `from machine import Pin, PWM
from time import sleep_ms

led = PWM(Pin(LED))
led.freq(1000)  # $1

while True:
    # $2
    for level in range(0, 65536, 1285):
        led.duty_u16(level)
        sleep_ms(20)
    for level in range(65535, -1, -1285):
        led.duty_u16(level)
        sleep_ms(20)
` },
  messages: { notes: [["What you print shows up under Messages.", "Lo que imprimes aparece en Mensajes."]], code: `from machine import Pin, ADC
from time import sleep

# $1
sensor = ADC(Pin(KNOB))

while True:
    VOLTS
    print("Voltage:", round(volts, 2), "V")
    sleep(0.5)
` },
  servo: { notes: [["Turn the knob and the servo follows.", "Gira el mando y el servo lo sigue."], ["Between 0.5 and 2.4 thousandths of a second, in billionths.", "Entre 0,5 y 2,4 milésimas de segundo, en milmillonésimas."], ["The servo needs a moment to get there.", "El servo necesita un momento para llegar."]], code: `from machine import Pin, PWM, ADC
from time import sleep_ms

knob = ADC(Pin(KNOB))
servo = PWM(Pin(SERVO), freq=50, duty_u16=0)

# $1
while True:
    share = knob.read_u16() / 65535
    # $2
    servo.duty_ns(int(500_000 + share * 1_900_000))
    sleep_ms(15)  # $3
` },
};
const PINS: Record<string, Record<string, string>> = {
  pico: { LIGHT: '"LED"', LED: "15", BUTTON: "14", KNOB: "26", SERVO: "16", VOLTS: "volts = sensor.read_u16() * 3.3 / 65535" },
  esp32: { LIGHT: "2", LED: "18", BUTTON: "21", KNOB: "34", SERVO: "19", VOLTS: "volts = sensor.read_uv() / 1_000_000" },
};
export function example(id: ExampleId, locale: string, board = "uno"): string {
  const pins = PINS[board];
  const { code: plain, notes }: Example = (pins ? PYTHON : LIST)[id];
  const code = pins ? plain.replace(/\b(?:LIGHT|LED|BUTTON|KNOB|SERVO|VOLTS)\b/g, (name) => pins[name]) : plain;
  return code.replace(/\$(\d)/g, (_, n: string) => notes[Number(n) - 1][locale === "es" ? 1 : 0]);
}
