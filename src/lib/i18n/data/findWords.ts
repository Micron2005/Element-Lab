import type { Locale } from "..";

/** Words people use that are not in the names. Keys are `tool` or `tool:id`. */
export const WORDS: Record<Locale, Record<string, string>> = {
  en: {
    build: "part shape 3d print printed cad model bracket case housing enclosure box hook holder stand mount plate handle strong strength break design object thing",
    circuits: "circuit electronics wire wires battery light lamp led switch button resistor arduino pico esp32 code program sensor chip board pcb breadboard solder buzzer sound alarm",
    motors: "motor engine servo actuator stepper brushless coil magnet torque spin turn move solenoid pump gearmotor",
    machines: "machine gear gears gearbox belt chain screw lever pulley spring hose pipe water pump lift mechanism wheel axle",
    robots: "robot car rover drone arm walker legs wheels tracks gripper",
    bench: "mix chemical chemicals chemistry liquid glue gel slime rubber plastic fluid reaction acid experiment heat oven material potion",
    lab: "formula recipe material strength stretch sticky adhesive fibre polymer",
    project: "project whole everything together body circuit code test",
    play: "quest quests game play learn stars daily",
    elements: "element elements atom atoms periodic table nucleus proton neutron isotope fusion new element",
    chemicals: "chemical look up search pubchem molecule hazard safety",
    glossary: "glossary words meaning what is",
    "build:bracket": "shelf hook holder corner", "build:box": "case housing enclosure container lid", "build:bottle": "tank spray sprayer pressure nozzle", "build:gears": "gear gearbox teeth",
    "circuits:servo": "sg90 micro servo arm", "circuits:unoServo": "sg90 micro servo arm", "circuits:led": "lamp torch flashlight battery", "circuits:night": "night light lamp dark automatic sensor", "circuits:motor": "fan propeller", "circuits:driver": "motor driver reverse current limit h-bridge", "circuits:webLamp": "wifi phone smart lamp", "circuits:blueLamp": "bluetooth phone smart lamp", "circuits:broken": "burn mistake wrong fix",
    "motors:fan": "blower propeller", "motors:winch": "hoist lift crane", "motors:bike": "ebike bicycle electric", "motors:latch": "lock solenoid", "motors:door": "lock magnet", "motors:rover": "car wheels",
    "machines:sprayer": "spray bottle nozzle jet", "machines:winch": "hoist lift", "machines:bike": "chain bicycle", "machines:arm": "hydraulic syringe",
    "robots:drone": "fly flying quadcopter", "robots:legs": "spider dog walking", "robots:balance": "segway two wheels", "robots:tracks": "tank", "robots:walls": "obstacle car",
    "project:soap": "soap pump hand wash dispenser", "project:bolt": "lock door", "project:pump": "syringe dose",
    "bench:borax-slime": "slime goo putty", "bench:baking-soda-vinegar": "volcano fizz gas bubbles", "bench:vulcanized-latex": "rubber stretchy", "bench:mussel-glue": "glue adhesive sticky", "bench:chitosan-film": "film plastic wrap bioplastic", "bench:spider-web": "silk fibre thread", "bench:alginate-fiber": "thread string fibre seaweed", "bench:sodium-water": "explosion danger sodium",
  },
  es: {
    build: "pieza forma 3d imprimir impresion cad modelo soporte caja carcasa gancho placa asa fuerte resistencia romper disenar objeto cosa",
    circuits: "circuito electronica cable cables pila bateria luz lampara led interruptor boton resistencia arduino pico esp32 codigo programa sensor chip placa pcb zumbador sonido alarma",
    motors: "motor servo actuador paso a paso bobina iman par girar mover solenoide bomba",
    machines: "maquina engranaje engranajes correa cadena tornillo palanca polea muelle manguera tubo agua bomba elevar mecanismo rueda eje",
    robots: "robot coche dron brazo patas ruedas orugas pinza",
    bench: "mezcla quimica quimico liquido pegamento gel slime goma plastico fluido reaccion acido experimento calor horno material",
    lab: "formula receta material resistencia estirar adhesivo fibra polimero",
    project: "proyecto entero todo junto cuerpo circuito codigo prueba",
    play: "mision misiones juego jugar aprender estrellas",
    elements: "elemento elementos atomo atomos tabla periodica nucleo proton neutron isotopo fusion",
    chemicals: "quimico buscar pubchem molecula riesgo seguridad",
    glossary: "glosario palabras significado que es",
    "build:bracket": "estante gancho soporte esquina", "build:box": "carcasa estuche recipiente tapa", "build:bottle": "deposito spray presion boquilla", "build:gears": "engranaje dientes",
    "circuits:servo": "sg90 micro servo brazo", "circuits:unoServo": "sg90 micro servo brazo", "circuits:led": "lampara linterna pila", "circuits:night": "luz nocturna lampara oscuridad sensor", "circuits:motor": "ventilador helice", "circuits:driver": "controlador invertir limite corriente", "circuits:webLamp": "wifi telefono lampara", "circuits:blueLamp": "bluetooth telefono lampara", "circuits:broken": "quemar error arreglar",
    "motors:fan": "helice soplador", "motors:winch": "elevar grua polipasto", "motors:bike": "bici electrica", "motors:latch": "cerradura solenoide", "motors:door": "cerradura iman", "motors:rover": "coche ruedas",
    "machines:sprayer": "spray botella boquilla chorro", "machines:winch": "elevar polipasto", "machines:bike": "cadena bici", "machines:arm": "hidraulico jeringa",
    "robots:drone": "volar cuadricoptero", "robots:legs": "arana perro andar", "robots:balance": "segway dos ruedas", "robots:tracks": "tanque", "robots:walls": "obstaculo coche",
    "project:soap": "jabon bomba lavar manos", "project:bolt": "cerradura puerta", "project:pump": "jeringa dosis",
    "bench:borax-slime": "slime moco masilla", "bench:baking-soda-vinegar": "volcan burbujas gas", "bench:vulcanized-latex": "goma elastica", "bench:mussel-glue": "pegamento adhesivo", "bench:chitosan-film": "pelicula bioplastico", "bench:spider-web": "seda fibra hilo", "bench:alginate-fiber": "hilo fibra alga", "bench:sodium-water": "explosion peligro sodio",
  },
};
/** Said in every wish and telling nothing apart. */
export const EMPTY: Record<Locale, ReadonlySet<string>> = {
  en: new Set("a an the i me my to for of in on with and or that it its is be can want need make build design create how do some small big little".split(" ")),
  es: new Set("un una unos unas el la los las yo mi para de del en con y o que se es ser puedo quiero necesito hacer crear disenar construir como algo pequeno pequena grande al a".split(" ")),
};
