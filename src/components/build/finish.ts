import { BackSide, BoxGeometry, Color, FrontSide, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, Scene, ShaderMaterial, SphereGeometry, Vector3, type Plane } from "three";
import type { Axis, Making } from "@/lib/build/types";

/** What a part is made of and how, as far as it can be seen. */
export interface Finish {
  /** A material of the library, or one of these looks. */
  of: string;
  making?: Making;
  /** Up while it was printed, and along the grain. */
  up?: Axis;
  grain?: Axis;
  /** Painted or dyed: its own colour then no longer shows. */
  dyed?: boolean;
  /** Turned on a lathe about its own z, which leaves fine rings that throw the light back as bright fans. */
  turned?: boolean;
}

type Pattern = "none" | "layers" | "tool" | "cast" | "wood" | "ply" | "glass" | "wire" | "turned";
const PATTERNS: Pattern[] = ["none", "layers", "tool", "cast", "wood", "ply", "glass", "wire", "turned"];
interface Skin { colour?: string; rough: number; metal?: number; coat?: number; clear?: number; sheen?: number; made?: Pattern; /** Gives off light itself. */ glow?: number }
/** Colours of bare metals are how much of red, green and blue they throw back. */
const SKINS: Record<string, Skin> = {
  pla: { rough: 0.48, coat: 0.15 }, petg: { rough: 0.3, coat: 0.5, clear: 0.12 }, abs: { rough: 0.55 }, nylon: { rough: 0.6 }, pc: { rough: 0.12, coat: 0.6, clear: 0.55 },
  tpu: { rough: 0.78, sheen: 0.5 }, acrylic: { rough: 0.05, coat: 1, clear: 0.68 }, fr4: { rough: 0.32, coat: 0.6, made: "glass" },
  aluminium: { colour: "#dfe2e4", rough: 0.34, metal: 1 }, steel: { colour: "#a9acb0", rough: 0.42, metal: 1 }, stainless: { colour: "#c9c8c5", rough: 0.27, metal: 1 },
  brass: { colour: "#e3bd62", rough: 0.27, metal: 1 }, titanium: { colour: "#aaa39b", rough: 0.42, metal: 1 },
  pine: { rough: 0.72, made: "wood" }, plywood: { rough: 0.74, made: "ply" },
  // Things of motors and machines.
  iron: { colour: "#7d8185", rough: 0.5, metal: 1, made: "tool" }, shaft: { colour: "#d3d5d6", rough: 0.18, metal: 1, made: "tool" }, copper: { colour: "#d98852", rough: 0.32, metal: 1, coat: 0.6, made: "wire" },
  spring: { colour: "#c6c9cc", rough: 0.24, metal: 1 }, tin: { colour: "#d3d7d9", rough: 0.3, metal: 1, made: "none" }, gold: { colour: "#e8bf58", rough: 0.28, metal: 1, made: "none" },
  blur: { rough: 0.4, clear: 0.84 }, lamp: { rough: 0.4, glow: 0.9 }, lens: { rough: 0.08, coat: 1, clear: 0.35 }, floor: { rough: 0.7, coat: 0.15 }, wall: { rough: 0.9 }, magnet: { rough: 0.3, metal: 0.35, coat: 0.7 }, plastic: { rough: 0.5, coat: 0.1 }, painted: { rough: 0.42, coat: 0.5 }, rubber: { rough: 0.85, sheen: 0.4 }, pcb: { rough: 0.35, coat: 0.7, made: "glass" },
};
const AXIS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;

function patternOf({ of, making, turned }: Finish, skin: Skin): Pattern {
  if (turned && skin.metal && of !== "copper") return "turned";
  if (skin.made) return skin.made;
  if (making === "printed") return "layers";
  if (making === "moulded") return skin.metal ? "cast" : "none";
  return making === "cut" ? "tool" : skin.metal && of !== "spring" ? "tool" : "none";
}

/** All patterns are worked out from the place in the solid itself, in mm, so a cut through wood shows its rings and a print its layers. */
const NOISE = /* glsl */ `
varying vec3 vSolid;
varying vec3 vSolidN;
varying mat3 vToView;
uniform vec3 uUp;
uniform vec3 uGrain;
uniform vec3 uPile;
float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash1(i), hash1(i + 1.0), f); }
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
/** 1 while a pattern with this step can still be told apart on the screen, 0 when it would only flicker. */
float seen(float x, float apart) { return 1.0 - smoothstep(0.25, 0.7, fwidth(x) / apart); }
vec3 side(vec3 a) { vec3 b = abs(a.z) > 0.7 ? vec3(1,0,0) : vec3(0,0,1); return normalize(cross(a, b)); }
/** Rings of a trunk: how dark the wood is here. */
float rings(vec3 p, vec3 along) {
  vec3 u = side(along), v = cross(along, u);
  float l = dot(p, along);
  vec2 q = vec2(dot(p, u) + 37.0, dot(p, v) + 11.0);
  q += (vec2(noise3(p * 0.03 + 5.0), noise3(p * 0.03 + 17.0)) - 0.5) * 7.0;
  float r = length(q) + 0.012 * l;
  float at = fract(r / 3.1 + 0.25 * noise1(r * 0.11));
  float late = smoothstep(0.35, 0.93, at) * (1.0 - smoothstep(0.95, 1.0, at));
  float fibre = mix(0.5, noise3(vec3(q * 3.2, l * 0.09)), seen(q.x * 3.2 + q.y * 3.2, 1.5)) * 0.55 + mix(0.5, noise3(vec3(q * 9.0, l * 0.2)), seen(q.x * 9.0 + q.y * 9.0, 1.5)) * 0.45;
  return late * 0.75 * seen(r, 3.1) + (fibre - 0.5) * 0.5;
}
`;
const PAINT: Partial<Record<Pattern, string>> = {
  // A ring sends light back wherever it lies square to half-way between the lamp and the eye: two fans on a flat face, a stripe on a round one.
  turned: /* glsl */ `{ vec3 about = normalize(vToView * normalize(cross(uUp, vSolid - uUp * dot(vSolid, uUp)) + 1e-5)); vec3 eye = normalize(vViewPosition);
    float fan = 0.0; vec3 lamp = normalize(normalize(vec3(-0.55, 0.65, 0.5)) + eye); float s = dot(about, lamp); fan += pow(max(0.0, 1.0 - s * s), 34.0);
    lamp = normalize(normalize(vec3(0.8, 0.25, 0.55)) + eye); s = dot(about, lamp); fan += 0.55 * pow(max(0.0, 1.0 - s * s), 60.0);
    float ring = length(vSolid - uUp * dot(vSolid, uUp)) + dot(vSolid, uUp); float line1 = mix(0.5, noise1(ring * 14.0), seen(ring * 14.0, 1.0)) + 0.5 * noise1(ring * 1.7);
    diffuseColor.rgb *= 0.7 + 0.55 * min(1.2, fan) + 0.16 * (line1 - 0.75); }`,
  layers: /* glsl */ `{ float z = dot(vSolid, uUp); diffuseColor.rgb *= 1.0 + 0.05 * (noise1(z * 1.7) - 0.5) + 0.05 * (hash1(floor(z / 0.2)) - 0.5) * seen(z, 0.2); }`,
  tool: "",
  cast: /* glsl */ `diffuseColor.rgb *= 0.93 + 0.14 * noise3(vSolid * 0.9);`,
  wood: /* glsl */ `{ float dark = rings(vSolid, uGrain); diffuseColor.rgb *= mix(vec3(1.08, 1.05, 1.0), vec3(0.66, 0.46, 0.3), clamp(dark, 0.0, 1.0)); }`,
  // Thin sheets with the grain crossed. An edge shows them as stripes, a face the broad flames of a sheet peeled off a trunk.
  ply: /* glsl */ `{ float z = dot(vSolid, uPile) / 1.4 + 0.5; float sheet = floor(z); bool odd = mod(sheet, 2.0) > 0.5; float edge = 1.0 - smoothstep(0.6, 0.9, abs(dot(vSolidN, uPile)));
    vec3 across = cross(uPile, uGrain); vec2 q = vec2(dot(vSolid, uGrain), dot(vSolid, across));
    float bend = noise3(vec3(q.x * 0.012, q.y * 0.045, 2.0)) * 9.0; float flame = smoothstep(0.55, 0.95, abs(fract(bend) * 2.0 - 1.0)) * 0.35;
    float hair = mix(0.5, noise3(vec3(q.x * 0.15, q.y * 5.0, 1.0)), seen(q.y * 5.0, 1.0)) - 0.5; float speck = mix(0.5, noise3(vSolid * 5.0), seen(q.x * 5.0 + q.y * 5.0, 1.5)) - 0.5;
    float glue = (1.0 - smoothstep(0.0, 0.1, min(fract(z), 1.0 - fract(z)))) * seen(z, 1.0);
    float dark = mix(flame + hair * 0.45, (odd ? 0.42 : 0.08) * seen(z, 1.6) + glue * 0.6 + speck * 0.35, edge);
    diffuseColor.rgb *= mix(vec3(1.05), vec3(0.62, 0.43, 0.28), clamp(dark, 0.0, 1.0)); }`,
  glass: /* glsl */ `{ vec2 q = (abs(vSolidN.z) > 0.6 ? vSolid.xy : abs(vSolidN.x) > 0.6 ? vSolid.yz : vSolid.xz) / 0.45; vec2 w = abs(fract(q) - 0.5);
    float over = mod(floor(q.x) + floor(q.y), 2.0) < 0.5 ? w.x : w.y; diffuseColor.rgb *= 1.0 + (over - 0.25) * 0.35 * seen(q.x + q.y, 1.0); }`,
};
/** Each tilts the direction the surface faces, as the small ridges on a real one do. */
const TILT: Partial<Record<Pattern, string>> = {
  layers: /* glsl */ `{ float flat1 = abs(dot(vSolidN, uUp)); float z = dot(vSolid, uUp) / 0.2; vec3 d = normalize(side(uUp) + cross(uUp, side(uUp))); float s = dot(vSolid, d) / 0.45;
    tilt += uUp * (fract(z) * 2.0 - 1.0) * 0.5 * (1.0 - smoothstep(0.85, 0.99, flat1)) * seen(z, 1.0) + d * (fract(s) * 2.0 - 1.0) * 0.22 * smoothstep(0.85, 0.99, flat1) * seen(s, 1.0); }`,
  tool: /* glsl */ `{ vec3 a = abs(dot(vSolidN, uGrain)) > 0.85 ? side(uGrain) : normalize(cross(vSolidN, uGrain)); float s = dot(vSolid, a), l = dot(vSolid, uGrain) * 0.05;
    tilt += a * ((noise3(vec3(s * 9.0, l, 3.0)) - 0.5) * 0.09 * seen(s * 9.0, 1.0) + (noise3(vec3(s * 2.3, l, 8.0)) - 0.5) * 0.035); }`,
  cast: /* glsl */ `tilt += (vec3(noise3(vSolid * 3.1), noise3(vSolid * 3.1 + 40.0), noise3(vSolid * 3.1 + 80.0)) - 0.5) * 0.16 * seen(vSolid.x * 3.1, 1.6) * seen(vSolid.y * 3.1, 1.6) * seen(vSolid.z * 3.1, 1.6);`,
  wood: /* glsl */ `tilt += side(uGrain) * (rings(vSolid, uGrain)) * 0.05;`,
  wire: /* glsl */ `{ vec3 a = uUp; float s = dot(vSolid, a) / 0.35; float k = 1.0 - smoothstep(0.7, 0.98, abs(dot(vSolidN, a))); vec3 r = normalize(vec3(vSolid.xy, 0.0) + 1e-5); float q = length(vSolid.xy) / 0.35;
    tilt += a * (fract(s) * 2.0 - 1.0) * 0.8 * k * seen(s, 1.0) + r * (fract(q) * 2.0 - 1.0) * 0.8 * (1.0 - k) * seen(q, 1.0); }`,
};

/** What stands round a part to be photographed: pale walls, a dark floor and three large lamps. Metal shows little but this. */
export function studio(): { scene: Scene; end: () => void } {
  const scene = new Scene();
  const walls = new Mesh(new SphereGeometry(50, 32, 24), new ShaderMaterial({
    side: BackSide, vertexShader: "varying vec3 at; void main() { at = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec3 at; void main() { float z = normalize(at).z; vec3 low = vec3(0.42, 0.43, 0.45), mid = vec3(0.95, 0.98, 1.02), top = vec3(0.62, 0.65, 0.7); gl_FragColor = vec4(z < 0.0 ? mix(mid, low, smoothstep(0.0, 0.6, -z)) : mix(mid, top, smoothstep(0.0, 0.9, z)), 1.0); }",
  }));
  scene.add(walls);
  const lamp = (x: number, y: number, z: number, wide: number, high: number, bright: number, tone: number) => {
    const item = new Mesh(new BoxGeometry(wide, high, 0.2), new MeshBasicMaterial({ color: new Color(tone).multiplyScalar(bright) }));
    item.position.set(x, y, z);
    item.lookAt(0, 0, 0);
    scene.add(item);
  };
  lamp(-18, -14, 20, 16, 12, 7, 0xfff3e2);
  lamp(-24, -10, 3, 8, 16, 2.2, 0xffffff);
  lamp(24, -6, 9, 5, 24, 4.5, 0xe4f0ff);
  lamp(2, 26, 14, 26, 4, 4, 0xffffff);
  return { scene, end: () => scene.traverse((item) => { if (item instanceof Mesh) { item.geometry.dispose(); (item.material as MeshBasicMaterial).dispose(); } }) };
}

export const isClear = (finish: Finish) => Boolean((SKINS[finish.of] ?? SKINS.plastic).clear && !finish.dyed);
export interface Coat { front: MeshPhysicalMaterial; back: MeshBasicMaterial; clear: boolean }

/** Makes the surface of a part, and the flat face that shows where it is cut open. */
export function coatOf(finish: Finish, colour: string, plane: Plane, size: Vector3): Coat {
  const skin = SKINS[finish.of] ?? SKINS.plastic;
  const pattern = patternOf(finish, skin);
  // Enamel on wire is so thin that the metal still shines through its colour.
  const painted = Boolean(finish.dyed && finish.of !== "copper");
  const clear = isClear(finish);
  const shown = new Color(skin.colour && !finish.dyed ? skin.colour : colour);
  const front = new MeshPhysicalMaterial({
    color: shown, side: FrontSide, clippingPlanes: [plane], clipShadows: true,
    metalness: painted ? 0 : skin.metal ?? 0, roughness: Math.min(1, (painted && skin.metal ? 0.45 : skin.rough) + (pattern === "cast" ? 0.18 : pattern === "layers" && !skin.metal ? 0.08 : 0)),
    clearcoat: painted && skin.metal ? 0.5 : skin.coat ?? 0, clearcoatRoughness: 0.25, sheen: skin.sheen ?? 0, sheenRoughness: 0.6,
    ...(clear ? { transparent: true, opacity: 1 - skin.clear!, depthWrite: true } : {}),
  });
  if (skin.glow) { front.emissive.copy(shown); front.emissiveIntensity = skin.glow; }
  const [up, grain] = [new Vector3(...AXIS[finish.up ?? "z"]), new Vector3(...AXIS[finish.grain ?? "x"])];
  // Board is cut from flat sheets, so its layers lie across the thinnest way.
  const pile = (["x", "y", "z"] as const).filter((axis) => axis !== (finish.grain ?? "x")).sort((a, b) => size[a] - size[b])[0];
  if (pattern !== "none") {
    front.onBeforeCompile = (shader) => {
      shader.uniforms.uUp = { value: up };
      shader.uniforms.uGrain = { value: grain };
      shader.uniforms.uPile = { value: new Vector3(...AXIS[pile]) };
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSolid;\nvarying vec3 vSolidN;\nvarying mat3 vToView;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSolid = position;\nvSolidN = normal;\nvToView = normalMatrix;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${NOISE}`)
        .replace("#include <color_fragment>", `#include <color_fragment>\n${PAINT[pattern] ?? ""}`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n{ vec3 tilt = vec3(0.0);\n${TILT[pattern] ?? ""}\nnormal = normalize(normal + vToView * tilt); }`);
    };
    front.customProgramCacheKey = () => `build-${PATTERNS.indexOf(pattern)}`;
  }
  // Where the cut opens a part its far inner faces are drawn flat with slanted lines, as in a workshop drawing, so solid places look solid.
  const back = new MeshBasicMaterial({ side: BackSide, clippingPlanes: [plane], color: shown.clone().multiplyScalar(0.5) });
  back.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= 0.86 + 0.3 * smoothstep(0.35, 0.5, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 11.0) - 0.5) * 1.0);");
  };
  back.customProgramCacheKey = () => "build-cut";
  return { front, back, clear };
}
