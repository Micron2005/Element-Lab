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
export function example(id: ExampleId, locale: string): string {
  const { code, notes }: Example = LIST[id];
  return code.replace(/\$(\d)/g, (_, n: string) => notes[Number(n) - 1][locale === "es" ? 1 : 0]);
}
