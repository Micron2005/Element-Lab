import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as ts from "typescript";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "..");
// Data table initializers are covered by overlays.test.ts or the adjacent tests noted below.
// Runtime code in these files remains in the scan.
const OVERLAY_COVERED_DATA_TABLES = new Map([
  ["src/lib/play/atoms.ts", new Set(["ATOMS"])],
  ["src/lib/play/learn.ts", new Set(["MOLECULE_LESSONS", "QUEST_LESSONS"])],
  ["src/lib/play/molecule.ts", new Set(["KNOWN_MOLECULES"])],
  ["src/lib/play/quests.ts", new Set(["moleculeStarGoals", "moleculeQuests", "mixQuests", "atomQuests", "QUESTS", "CHAPTERS"])],
  ["src/lib/bench/library.ts", new Set(["benchLibrary"])],
  ["src/lib/bench/presets.ts", new Set(["benchPresets"])],
  ["src/lib/ingredients.ts", new Set(["INGREDIENTS", "INGREDIENT_FORMULA_ES"])], // Formula labels: src/lib/bench/displayLabels.test.ts.
  ["src/lib/ghsSpanish.ts", new Set(["GHS_HAZARD_STATEMENTS_ES", "GHS_PICTOGRAMS_ES", "GHS_SIGNAL_WORDS_ES"])], // GHS coverage: src/lib/ghsSpanish.test.ts.
  ["src/lib/glossary.ts", new Set(["GLOSSARY"])],
  ["src/lib/inside/lessons.ts", new Set(["LESSONS_EN", "PRODUCT_LESSONS_EN", "LOOKS_EN", "PRODUCT_LOOKS_EN"])], // Coverage: src/lib/inside/index.test.ts.
  ["src/lib/inside/elementLessons.ts", new Set(["FAMILY_LESSONS_EN", "FAMILY_LESSONS_ES", "GROUP_12_EN", "GROUP_12_ES", "ELEMENT_USES"])], // Coverage: src/lib/inside/index.test.ts.
]);
const REACTION_OVERLAY_FIELDS = new Set(["name", "mechanism", "note"]);

const COMMON_ENGLISH = new Set(`
a about above after again against all also an and another any are around as ask at away back be because
been before being below between both but by call can cannot come could day did do does doing down each even
every few find first for from further get give go good got great had has have he her here him his how i if in
into is it its just keep kind know last like long look made make many may me more most much must my near need
never new no not now of off often on once one only or other our out over own part people place put run said
same see several she should show since so some something still such take than that the their them then there
these they thing think this those through time to too under up us use used using very want was way we well
were what when where which while who will with without work would you your
add air amount angle atom available back barrier base beam bend bent bond boiling build carbon cast change
charge chemical chemistry choose clear close compare complete condition confidence connect control cost cured
current daily data decay details dissolve distance drop dry energy error estimate experiment extra falling
film fire fluid force form forming fusion gas heat height help hydrogen ingredient input inside instead lab
learn level liquid load mass material measured method mixing model molecule motion neutron note nuclear number
open order oxygen page pressure process product proton question reaction record reduce result results safety
save selected set setting skin slow speed stable stretch strong test testing text temperature tensile than
three time two type value vacuum water warning weak weight what happened partial blocked
`.trim().split(/\s+/));

/** Part names as printed on their data sheets, and words only a developer sees. Matched whole, never word by word. */
const PHRASES = `
Energizer E91
Energizer CR2032
Omron B3F
Songle SRD-05VDC
Tower Pro SG90
LM7805 (TI µA7805)
Sharp GP2Y0A21YK0F
Raspberry Pi Pico
Arduino Uno R3
no answer
Circuit test failed
`.trim().split("\n");

const STATIC_ALLOWLIST = new Set(`
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
BMW i3 drive motor
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Festo DMSP-10 fluidic muscle (RM-CM ends)
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
28BYJ-48 5 V geared stepper (Kiatronics)
ATO FY86EL400A NEMA 34
Actuonix L12-50-100-12 (50 mm, 100:1, 12 V)
Actuonix PQ12-63-12 (20 mm, 63:1, 12 V)
Adafruit 413 large push-pull solenoid
Adafruit TT gearbox motor 1:48 (#3777)
Audi 2.0 l 5V (engine code ALT)
A·t
BMW i3 drive motor
Cambridge Technology 6240H galvanometer scanner
Caterpillar 3406C marine, E rating 580 bhp
Caterpillar C7.1 marine, E rating 500 bhp
Chevrolet Performance LS3 6.2 l V8 crate engine
Cummins R2.8 turbo diesel crate engine
DFRobot FIT0489-C worm gear motor
DLE-20 petrol model aircraft engine
DSServo DS3235 35 kg servo (270°)
Dynalloy Flexinol actuator wire 0.127 mm (0.005 in)
Dynalloy Flexinol actuator wire 0.254 mm (0.010 in)
Dynalloy Flexinol actuator wire 0.508 mm (0.020 in)
Eclipse Magnetics M52172/12VDC energise-to-hold, 25 mm
Eclipse Magnetics M52176/12VDC energise-to-hold, 65 mm
FEETECH FS90 micro servo
FEETECH FS90R continuous rotation servo
Festo DMSP-10 fluidic muscle (RM-CM ends)
Festo DMSP-20-100N-RM-CM fluidic muscle
Festo DSBC-63-250-PPSA-N3 ISO 15552 cylinder
Festo DSNU-20-100-PPS-A round cylinder
H2W NCC05-18-060-2X moving-coil voice coil
H2W NCM02-05-005-4JB moving-magnet voice coil
H2W TMR-060-45-100-2V limited-angle torque motor
Hitec HS-422 standard servo
Hobbywater 6374 140KV sealed motor
Honda GCV170 lawn mower engine
Hydrokit double-acting cylinder 16/25, stroke 100
Ledex B14HD-L magnetic latching box frame, conical plunger, X56 coil
Ledex B22-L-254-M-36 magnetic latching box frame, 60 deg conical plunger
Ledex Low Profile Size 5EC, 129415-027 coil
Ledex rotary solenoid Size 1E, 45 deg, 030 coil
Ledex rotary solenoid Size 6S, 45 deg, 024 coil
Mabuchi FA-130RA-18100
Mabuchi FK-180SH-14180
Mabuchi RS-540SH-5045
Nissan Leaf 2012 drive motor
Nissan Leaf 2017 drive motor (EM57, 40 kWh car)
Novanta IMS LM17A200A NEMA 17 linear stepper, screw A
O.S. Engines 95AX glow engine
ODrive BotWheel hub motor
ODrive D6374 150KV
PI PICMA Bender PL140.10
PI PICMA stack P-885.91
Pololu 150:1 Micro Metal Gearmotor HPCB 12V (#3042)
Pololu 30:1 Metal Gearmotor 37Dx68L 12V with encoder (#4752)
Precision Microdrives 304-016.002 cylinder vibration motor
Precision Microdrives 310-103 coin vibration motor
Prince PMC-5624 Royal welded cylinder, 4 x 24 in
Progressive Automations PA-01, 6 in stroke, 112 lb, 12 V
SOYO SY20STH30-0604A NEMA 8 (Pololu #1204)
SOYO SY42STH38-1684A NEMA 17 (Pololu #2267)
SOYO SY57STH76-2804A NEMA 23 (Pololu #1478)
ServoCity 638286 HD precision planetary gearmotor
Shenzhen Zonhen ZHO-0420S-05A4.5 (SparkFun ROB-11015)
StepperOnline 17HS19-2004S1 NEMA 17
VW/Audi 2.0 TDI EA288 (engine code CRUA)
VW/SEAT 1.8 TFSI 16V (engine code BYT)
Yamaha CP2 (MT-07, 2025)
https://archive.org/download/BMWTechnicalTrainingDocuments/ST1403a%20I1%20Complete%20Vehicle/20140404_BMW.pdf
https://cdn.sparkfun.com/datasheets/Robotics/ZHO-0420S-05A4.5%20SPECIFICATION.pdf
https://media.digikey.com/pdf/Data%20Sheets/DFRobot%20PDFs/FIT0489-C_Web.pdf
https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/7121/m52171%20all%20versions.pdf
https://neurophysics.ucsd.edu/Manuals/Cambridge/Cambridge%20Technology%20Model%206240H%20Galvanometer%20Optical%20Scanner.pdf
https://www.acomee.com.mx/catalogos/catalogosp/PRINCE-MANUFACTURING%20CYLINDERS,%20VALVES,%20PUPMS%20AND%20MOTORS.pdf
iFlight iPower GM4108H-120T gimbal motor
mN·m/A
maxon RE 40 148867 (24 V, 150 W)
.circuit.json
.motion.json
./testWorker.ts
translateY(px)
.build.json
left:%;top:%
[role=tab]
./worker.ts
https://www.3dprintergear.com.au/assets/files/technical-data-sheet%20(1).pdf
https://www.azom.com/article.aspx?ArticleID=6117
https://www.azom.com/properties.aspx?ArticleID=965
No shape for
Science Lab S·LAB
elementlab.prefs elementlab.daily elementlab.packs elementlab.progress elementlab.bench.cartridgeB lang
use client use strict
  Hz kPa MPa MeV MJ mL m m/s rpm min s kg g cm mm nm μm °C pH pKa pKb % px Arial
H C N O F Cl S P He Li Be B Ne Na Mg Al Si Ar K Ca Ti Cr Fe Ni Cu Zn Br Kr Xe Cs Ba
CO2 H2O H2 O2 N2 CH4 NH3 HCl H2O2 CO C=O C=C C≡C beta alpha
PubChem PUG REST GHS IUPAC JSON PDF SVG PNG URL API
var(--accent)
`.trim().split(/\s+/));

const CODE_ATTRIBUTE_NAMES = new Set([
  "aria-describedby", "aria-expanded", "aria-hidden", "aria-label", "aria-live", "aria-selected",
  "aria-valuemax", "aria-valuemin", "aria-valuenow", "aria-controls", "accept", "class", "className", "data-testid",
  "dateTime", "fill", "for", "height", "href", "id", "key", "name", "rel", "role", "src", "stroke",
  "target", "type", "viewBox", "width", "x", "x1", "x2", "y", "y1", "y2",
]);

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function words(value) {
  return [...value.matchAll(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’‑-]*/g)].map((match) => match[0]);
}

function isCodeLike(value) {
  // Drawings, and lists of joined pins such as "r.2 l.a".
  if (/^\s*M[\d\s.,MLHVCSQTAZa-z-]*$/.test(value) && /\d/.test(value) && !/[a-z]{3}/.test(value)) return true;
  if (/^(translate|rotate|scale)\([^a-z]*\)( (translate|rotate|scale)\([^a-z]*\))*$/.test(value)) return true;
  if (/^\s*[a-z]\w*\.\w+(\s+[a-z]\w*\.\w+)*\s*$/.test(value)) return true;
  return /^#[0-9a-f]{3,8}$/i.test(value) ||
    /^=; path=\/; max-age=\d+; SameSite=Lax$/.test(value) ||
    /^\d+px Arial$/.test(value) ||
    /^\d+px solid #[0-9a-f]{6}$/i.test(value) ||
    /^\/[a-z][a-z0-9_./-]*$/i.test(value) ||
    (/^[A-Za-z][A-Za-z0-9_.:/-]*$/.test(value) && !/\s/.test(value));
}

function readFiles(directory, suffix, root, output = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) readFiles(full, suffix, root, output);
    else if (entry.isFile() && entry.name.endsWith(suffix)) output.push(path.relative(root, full).replaceAll(path.sep, "/"));
  }
  return output;
}

function parseFile(root, relativePath) {
  const fileName = path.join(root, relativePath);
  const source = fs.readFileSync(fileName, "utf8");
  return ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function stringValue(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

function dictionary(root, relativePath) {
  const values = new Set();
  const keys = new Set();
  function visit(source, node) {
    if (ts.isPropertyAssignment(node)) {
      const key = node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
        ? node.name.text
        : undefined;
      const value = stringValue(node.initializer);
      if (key && value !== undefined) {
        keys.add(key);
        values.add(value);
      }
    }
    ts.forEachChild(node, (child) => visit(source, child));
  }
  const source = parseFile(root, relativePath);
  visit(source, source);
  if (relativePath === "src/lib/i18n/en.ts") {
    for (const [variableName, messagePath] of [
      ["playEn", "src/lib/i18n/messages/play.ts"],
      ["benchEn", "src/lib/i18n/messages/bench.ts"],
      ["benchComponentsEn", "src/lib/i18n/messages/benchComponents.ts"],
      ["elementsEn", "src/lib/i18n/messages/elements.ts"],
      ["labEn", "src/lib/i18n/messages/lab.ts"],
      ["betaEn", "src/lib/i18n/messages/beta.ts"],
    ]) {
      const messageSource = parseFile(root, messagePath);
      function findNamespace(node) {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === variableName &&
          node.initializer
        ) {
          const initializer = ts.isAsExpression(node.initializer) ? node.initializer.expression : node.initializer;
          if (ts.isObjectLiteralExpression(initializer)) visit(messageSource, initializer);
          return;
        }
        ts.forEachChild(node, findNamespace);
      }
      findNamespace(messageSource);
    }
  }
  return { keys, values };
}

function ancestor(node, predicate) {
  let current = node.parent;
  while (current) {
    if (predicate(current)) return current;
    current = current.parent;
  }
  return undefined;
}

function insideOverlayCoveredTable(node, relativePath) {
  const tableNames = OVERLAY_COVERED_DATA_TABLES.get(relativePath);
  if (tableNames && ancestor(node, (current) =>
    ts.isVariableDeclaration(current) &&
    ts.isIdentifier(current.name) &&
    tableNames.has(current.name.text),
  )) return true;
  if (relativePath !== "src/lib/bench/reactions.ts") return false;
  const table = ancestor(node, (current) =>
    ts.isVariableDeclaration(current) &&
    ts.isIdentifier(current.name) &&
    current.name.text === "REACTIONS",
  );
  if (!table) return false;
  const property = ancestor(node, (current) => ts.isPropertyAssignment(current));
  return Boolean(
    property &&
    (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
    REACTION_OVERLAY_FIELDS.has(property.name.text),
  );
}

function inCodeAttribute(node) {
  const attribute = ancestor(node, (current) => ts.isJsxAttribute(current));
  if (!attribute || !attribute.name) return false;
  return CODE_ATTRIBUTE_NAMES.has(attribute.name.text);
}

function inImportOrPropertyKey(node) {
  if (ancestor(node, (current) => ts.isImportDeclaration(current) || ts.isExportDeclaration(current))) return true;
  if (ancestor(node, (current) => current.kind === ts.SyntaxKind.ImportType)) return true;
  if (ancestor(node, (current) =>
    ts.isCallExpression(current) && current.expression.kind === ts.SyntaxKind.ImportKeyword,
  )) return true;
  const property = node.parent;
  return Boolean(property && ts.isPropertyAssignment(property) && property.name === node);
}

function callName(expression) {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return undefined;
}

function staticText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => span.literal.text).join("");
  }
  return undefined;
}

function collectStringNodes(root, sourceFiles) {
  const nodes = [];
  for (const [relativePath, source] of sourceFiles) {
    function visit(node) {
      if (ts.isJsxText(node)) {
        const text = normalizeText(node.getText(source));
        if (text) nodes.push({ node, relativePath, text, kind: "jsx" });
      } else {
        const text = staticText(node);
        if (text !== undefined) {
          nodes.push({ node, relativePath, text, kind: "literal" });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return nodes;
}

function dataPropertyAllowlist(sourceFiles) {
  const values = new Set();
  for (const [relativePath, source] of sourceFiles) {
    function visit(node) {
      if (
        relativePath === "src/lib/nuclear.ts" &&
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "SYMBOLS" &&
        node.initializer
      ) {
        function collectElementNames(current) {
          const value = stringValue(current);
          if (value) values.add(value);
          ts.forEachChild(current, collectElementNames);
        }
        collectElementNames(node.initializer);
      }
      if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
        const propertyName = node.name.text;
        const value = stringValue(node.initializer);
        const parent = node.parent;
        const hasChemicalIdentifier = ts.isObjectLiteralExpression(parent) && parent.properties.some((property) =>
          ts.isPropertyAssignment(property) &&
          (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
          ["formula", "symbol"].includes(property.name.text),
        );
        if (value !== undefined && ["formula", "symbol", "pubchemName"].includes(propertyName)) values.add(value);
        if (value !== undefined && propertyName === "name" && hasChemicalIdentifier) values.add(value);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return values;
}

function scanI18n({ root = DEFAULT_ROOT } = {}) {
  const relativeFiles = [
    ...readFiles(path.join(root, "src", "components"), ".tsx", root),
    ...readFiles(path.join(root, "src", "app"), ".tsx", root),
    ...readFiles(path.join(root, "src", "lib"), ".ts", root),
  ].filter((relativePath) =>
    !relativePath.endsWith(".test.ts") &&
    !relativePath.endsWith(".test.tsx") &&
    !/[tT]esting\.ts$/.test(relativePath) &&
    !relativePath.startsWith("src/lib/i18n/") &&
    !relativePath.startsWith("src/app/api/") &&
    relativePath !== "src/lib/assistantPrompt.ts" &&
    // Arduino code, and words that only the compiler and the chip read. The examples carry both languages themselves.
    !/^src\/lib\/code\/(?:compile|compiler|elf|examples|link|program|sketch)\.ts$/.test(relativePath),
  );
  const sourceFiles = new Map(relativeFiles.map((relativePath) => [relativePath, parseFile(root, relativePath)]));
  const { keys: messageKeys, values: englishValues } = dictionary(root, "src/lib/i18n/en.ts");
  const chemicalValues = dataPropertyAllowlist(sourceFiles);
  const exactValues = new Set([...STATIC_ALLOWLIST, ...PHRASES, ...chemicalValues]);
  const exactTokens = new Set([
    ...[...STATIC_ALLOWLIST].filter((value) => !/\s/.test(value)),
    ...[...chemicalValues].filter((value) => !/\s/.test(value)),
  ]);
  const handledNodes = new WeakSet();
  const translatedValueNodes = new WeakSet();

  function markTree(node) {
    const text = stringValue(node);
    if (text !== undefined && englishValues.has(text)) translatedValueNodes.add(node);
    ts.forEachChild(node, markTree);
  }

  for (const [, source] of sourceFiles) {
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const name = callName(node.expression);
        if (name === "translateTree" && node.arguments.length > 1) markTree(node.arguments[1]);
        if ((name === "tr" || name === "t") && node.arguments.length > 0) {
          const key = stringValue(node.arguments[0]);
          const prefix = staticText(node.arguments[0]);
          if (
            (key && messageKeys.has(key)) ||
            (prefix && [...messageKeys].some((messageKey) => messageKey.startsWith(prefix)))
          ) handledNodes.add(node.arguments[0]);
          if (name === "t" && key && englishValues.has(key)) handledNodes.add(node.arguments[0]);
        }
        if (name === "trText" && node.arguments.length > 1) {
          const text = stringValue(node.arguments[1]);
          if (text && englishValues.has(text)) handledNodes.add(node.arguments[1]);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  const findings = [];
  for (const item of collectStringNodes(root, sourceFiles)) {
    const { node, relativePath, kind } = item;
    const source = sourceFiles.get(relativePath);
    if (!source) continue;
    if (insideOverlayCoveredTable(node, relativePath)) continue;
    if (inCodeAttribute(node) || inImportOrPropertyKey(node)) continue;
    if (messageKeys.has(item.text) || isCodeLike(item.text) || exactValues.has(item.text)) continue;
    if (
      relativePath === "src/lib/prefs.ts" &&
      ancestor(node, (current) =>
        ts.isVariableDeclaration(current) &&
        ts.isIdentifier(current.name) &&
        current.name.text === "PREFS_SCRIPT",
      )
    ) continue;
    const tokenList = words(item.text);
    if (!tokenList.length) continue;
    if (kind === "literal" && tokenList.length < 2) continue;
    const nonAllowed = tokenList.filter((token) => !exactTokens.has(token));
    const common = nonAllowed.some((token) => COMMON_ENGLISH.has(token.toLowerCase()));
    const englishLike = common || nonAllowed.some((token) => /^[a-z]{4,}$/i.test(token));
    if (!englishLike) continue;
    if (handledNodes.has(node) || translatedValueNodes.has(node)) continue;
    const position = ts.getLineAndCharacterOfPosition(source, node.getStart(source));
    findings.push({
      file: relativePath,
      line: position.line + 1,
      text: item.text,
    });
  }
  const unique = [...new Map(findings.map((finding) => [
    `${finding.file}:${finding.line}:${finding.text}`,
    finding,
  ])).values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return {
    findings: unique,
    allowlistSize: exactValues.size,
    files: relativeFiles,
  };
}

export { scanI18n };

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const result = scanI18n();
  const grouped = new Map();
  for (const finding of result.findings) {
    const entries = grouped.get(finding.file) ?? [];
    entries.push(finding);
    grouped.set(finding.file, entries);
  }
  for (const [file, findings] of grouped) {
    console.log(`${file} (${findings.length})`);
    for (const finding of findings) {
      console.log(`  ${finding.file}:${finding.line}: "${finding.text.replaceAll("\"", "\\\"")}"`);
    }
  }
  console.log(`Total findings: ${result.findings.length}`);
  console.log(`Allowlist entries: ${result.allowlistSize}`);
  if (process.argv.includes("--strict") && result.findings.length) process.exitCode = 1;
}
