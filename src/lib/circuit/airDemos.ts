import { arrange } from "./layout";
import { wire } from "./doc";
import type { Circuit } from "./types";

/** Finished circuits for Wi-Fi and Bluetooth, with code that also runs on the real boards. */
type Made = { parts: Parameters<typeof wire>[1]; nets: string[]; codes: Record<string, string> };
const lamp = (pin: string, colour = "green"): Pick<Made, "parts" | "nets"> => ({ parts: { r: ["resistor", { ohms: 220 }], l: ["led", { colour }] }, nets: [`${pin} r.1`, "r.2 l.a"] });
const pico = lamp("p.gp15");
const esp = lamp("p.io23", "blue");
const LIST = {
  webLamp: {
    parts: { p: ["pico", { by: "code", radio: "yes" }], ...pico.parts, w: ["router"], h: ["phone"] },
    nets: [...pico.nets, "l.k p.gnd4"],
    codes: { p: `import network
import socket
import time
from machine import Pin

# {Name and password of your network|Nombre y contraseña de tu red}
SSID = "Home"
PASSWORD = "sunflower7"
led = Pin(15, Pin.OUT)

PAGE = """<!DOCTYPE html>
<html>
<head><meta name="viewport" content="width=device-width"><title>Pico</title></head>
<body style="font-family: sans-serif; text-align: center">
<h1>{The lamp is|La lámpara está} %s</h1>
<p><a href="/on">{Switch on|Encender}</a></p>
<p><a href="/off">{Switch off|Apagar}</a></p>
</body>
</html>"""

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect(SSID, PASSWORD)
while not wlan.isconnected():
    print("{Joining the network|Entrando en la red}", wlan.status())
    time.sleep(1)
print("{Open this address on your phone|Abre esta dirección en tu teléfono}: http://" + wlan.ifconfig()[0])

server = socket.socket()
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("0.0.0.0", 80))
server.listen(2)

while True:
    client, address = server.accept()
    request = client.recv(1024).decode()
    if "GET /on" in request:
        led.on()
    elif "GET /off" in request:
        led.off()
    state = "{on|encendida}" if led.value() else "{off|apagada}"
    client.send("HTTP/1.0 200 OK\\r\\nContent-Type: text/html\\r\\n\\r\\n")
    client.sendall(PAGE % state)
    client.close()
` },
  },
  blueLamp: {
    parts: { p: ["esp32", { by: "code" }], ...esp.parts, h: ["phone"] },
    nets: [...esp.nets, "l.k p.gnd"],
    codes: { p: `import bluetooth
import struct
from machine import Pin

led = Pin(23, Pin.OUT)
# {These long numbers are known by apps for serial over Bluetooth|Las apps de serie por Bluetooth conocen estos números largos}
UART = bluetooth.UUID("6E400001-B5A3-F393-E0A9-E50E24DCCA9E")
RX = (bluetooth.UUID("6E400002-B5A3-F393-E0A9-E50E24DCCA9E"), bluetooth.FLAG_WRITE)
TX = (bluetooth.UUID("6E400003-B5A3-F393-E0A9-E50E24DCCA9E"), bluetooth.FLAG_READ | bluetooth.FLAG_NOTIFY)
NAME = b"Lamp"

ble = bluetooth.BLE()
ble.active(True)
((rx, tx),) = ble.gatts_register_services(((UART, (RX, TX)),))


def call_out():
    ble.gap_advertise(100000, b"\\x02\\x01\\x06" + struct.pack("BB", len(NAME) + 1, 0x09) + NAME)


def heard(event, data):
    if event == 1:
        print("{Somebody connected|Alguien se conectó}")
    elif event == 2:
        print("{Gone again|Se fue}")
        call_out()
    elif event == 3:
        word = ble.gatts_read(rx).decode().strip()
        print("{Got|Recibido}:", word)
        if word == "on":
            led.on()
        elif word == "off":
            led.off()
        ble.gatts_notify(data[0], tx, "ok " + word)


ble.irq(heard)
call_out()
print("{Look for Lamp in a Bluetooth app and send on or off|Busca Lamp en una app de Bluetooth y envía on u off}")
` },
  },
  talk: {
    parts: { s: ["button"], a: ["esp32", { by: "code" }], p: ["esp32", { by: "code" }], ...esp.parts },
    nets: [...esp.nets, "l.k p.gnd", "a.io4 s.1", "s.2 a.gnd"],
    codes: { a: `import espnow
import network
import time
from machine import Pin

# {This board sends. No router is needed.|Esta placa envía. No hace falta router.}
button = Pin(4, Pin.IN, Pin.PULL_UP)
network.WLAN(network.STA_IF).active(True)
radio = espnow.ESPNow()
radio.active(True)
# {All boards that listen|Todas las placas que escuchan}
everyone = b"\\xff" * 6
radio.add_peer(everyone)

before = None
while True:
    pressed = button.value() == 0
    if pressed != before:
        radio.send(everyone, b"on" if pressed else b"off")
        print("{Sent|Enviado}:", pressed)
        before = pressed
    time.sleep_ms(20)
`, p: `import espnow
import network
from machine import Pin

# {This board listens|Esta placa escucha}
led = Pin(23, Pin.OUT)
network.WLAN(network.STA_IF).active(True)
radio = espnow.ESPNow()
radio.active(True)

while True:
    sender, message = radio.recv()
    if message:
        print("{Got|Recibido}:", message)
        led.value(message == b"on")
` },
  },
  webAsk: {
    parts: { p: ["pico", { by: "code", radio: "yes" }], ...lamp("p.gp15", "red").parts, w: ["router", { answers: 'api.example.com/weather = {"temperature": 31.5}' }] },
    nets: [...pico.nets, "l.k p.gnd4"],
    codes: { p: `import network
import requests
import time
from machine import Pin

# {Lights up when it is warm outside. In the router you can write what the site answers.|Se enciende cuando hace calor fuera. En el router puedes escribir lo que responde el sitio.}
led = Pin(15, Pin.OUT)
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("Home", "sunflower7")
while not wlan.isconnected():
    time.sleep(0.5)

while True:
    answer = requests.get("http://api.example.com/weather")
    warm = answer.json()["temperature"]
    answer.close()
    print("{Outside it is|Fuera hay}", warm, "°C")
    led.value(warm > 25)
    time.sleep(5)
` },
  },
  mqttLamp: {
    parts: { p: ["esp32", { by: "code" }], ...esp.parts, w: ["router"] },
    nets: [...esp.nets, "l.k p.gnd"],
    codes: { p: `import network
import time
from machine import Pin
from umqtt.simple import MQTTClient

led = Pin(23, Pin.OUT)
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("Home", "sunflower7")
while not wlan.isconnected():
    time.sleep(0.5)


def heard(topic, message):
    print(topic, message)
    led.value(message == b"on")
    client.publish(b"my/lamp/state", message)


client = MQTTClient("my-lamp", "broker.example.com", keepalive=60)
client.set_callback(heard)
client.connect()
client.subscribe(b"my/lamp/set")
print("{Send on or off to|Envía on u off a} my/lamp/set")

while True:
    client.check_msg()
    time.sleep_ms(100)
` },
  },
} satisfies Record<string, Made>;

export type AirDemo = keyof typeof LIST;
export const AIR_DEMOS = Object.keys(LIST) as AirDemo[];
export function airDemo(id: AirDemo, name: string, locale = "en"): Circuit {
  const { parts, nets, codes } = LIST[id] as Made;
  const made = arrange(wire(name, parts, nets));
  const say = (code: string) => code.replace(/\{([^{}|\n]*)\|([^{}|\n]*)\}/g, (_, en: string, es: string) => (locale === "es" ? es : en));
  return { ...made, parts: made.parts.map((part) => (codes[part.id] ? { ...part, code: say(codes[part.id]) } : part)) };
}
