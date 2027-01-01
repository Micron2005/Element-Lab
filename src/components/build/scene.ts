import {
  BufferGeometry, CanvasTexture, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, GridHelper, Group, InterleavedBuffer, InterleavedBufferAttribute, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, MeshBasicMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, PMREMGenerator, Raycaster, Scene,
  ShadowMaterial, SphereGeometry, SRGBColorSpace, Uint32BufferAttribute, Vector2, Vector3, WebGLRenderer,
} from "three";
import type { MeshData } from "@/lib/build/shape";
import type { Pose } from "@/lib/build/resolve";
import type { Vec } from "@/lib/build/types";
import { PAINT } from "./paint";
import { coatOf, isClear, studio, type Coat, type Finish } from "./finish";

export interface ScenePart {
  id: string;
  key: string;
  mesh: MeshData;
  pose: Pose;
  /** Where it is taken to be when the picture is fitted to its frame. Without it, something that turns would make the picture breathe. */
  room?: Pose;
  colour: string;
  /** What its surface is like. Without it, it looks like plain plastic. */
  finish?: Finish;
  see: boolean;
  /** Something printed on it, seen from above: colours, how metal and how dull each spot is, and how high. */
  print?: Print;
  /** How hard each point is loaded, instead of its own look: 1 is all that is allowed, -1 marks what is held, -2 what is pushed. */
  paint?: Float32Array;
  /** Where each point is before it bends, one after another with its direction, as in the mesh. */
  rest?: Float32Array;
}
export interface Spotted { part: string; /** In the part's own mm. */ at: Vec }
export interface Print { colour: HTMLCanvasElement; shine: HTMLCanvasElement; height: HTMLCanvasElement; box: [x0: number, y0: number, x1: number, y1: number] }

export interface SceneState {
  parts: ScenePart[];
  selected: string;
  /** 0 shows everything, 1 has cut it all away. */
  cut: number;
  mark: Vec | null;
  /** Lines along every edge, as in a drawing. */
  lines?: boolean;
  /** What to look at, when that is not everything: its middle, and how far around it. */
  aim?: { at: Vec; far: number };
  /** Without lines on the floor. */
  bare?: boolean;
}

export interface View {
  yaw: number;
  pitch: number;
  /** Bigger is closer. */
  zoom: number;
}

export interface BuildScene {
  show: (state: SceneState) => void;
  look: (view: View) => void;
  pick: (x: number, y: number) => Spotted | null;
  resize: () => void;
  end: () => void;
}

const FIELD = 24;
const matrixOf = ({ r, t }: Pose) => new Matrix4().set(r[0][0], r[0][1], r[0][2], t[0], r[1][0], r[1][1], r[1][2], t[1], r[2][0], r[2][1], r[2][2], t[2], 0, 0, 0, 1);

/** Lays a print on a flat part. */
function printOn(geometry: BufferGeometry, { front }: Coat, { colour, shine, height, box: [x0, y0, x1, y1] }: Print): CanvasTexture[] {
  const at = geometry.getAttribute("position");
  const uv = new Float32Array(at.count * 2);
  for (let k = 0; k < at.count; k += 1) uv.set([(at.getX(k) - x0) / (x1 - x0), (at.getY(k) - y0) / (y1 - y0)], k * 2);
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  const [a, b, c] = [colour, shine, height].map((canvas) => { const made = new CanvasTexture(canvas); made.anisotropy = 8; return made; });
  a.colorSpace = SRGBColorSpace;
  front.color.set(0xffffff);
  Object.assign(front, { map: a, roughnessMap: b, metalnessMap: b, bumpMap: c, bumpScale: 1.6, roughness: 1, metalness: 1, clearcoat: 0.45, clearcoatRoughness: 0.12 });
  return [a, b, c];
}

function paintOf(paint: Float32Array): Float32Array {
  const steps = PAINT.steps.map(([at, colour]) => ({ at, colour: new Color(colour) }));
  const [held, pushed, mixed] = [new Color(PAINT.held), new Color(PAINT.pushed), new Color()];
  const out = new Float32Array(paint.length * 3);
  paint.forEach((value, i) => {
    if (value < -0.5) mixed.copy(value < -1.5 ? pushed : held);
    else {
      const k = Math.max(1, steps.findIndex((step) => step.at >= Math.min(1, value)));
      const [a, b] = [steps[k - 1], steps[k]];
      mixed.lerpColors(a.colour, b.colour, Math.max(0, Math.min(1, (value - a.at) / (b.at - a.at))));
    }
    mixed.toArray(out, i * 3);
  });
  return out;
}

export function startScene(canvas: HTMLCanvasElement, onMark: (at: { x: number; y: number } | null) => void): BuildScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.localClippingEnabled = true;
  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD, 1, 0.1, 10_000);
  camera.up.set(0, 0, 1);
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // A photo studio all round it: what bare metal shows is mostly what is about it.
  const maker = new PMREMGenerator(renderer);
  const room = studio();
  const surroundings = maker.fromScene(room.scene, 0.02);
  room.end();
  maker.dispose();
  scene.environment = surroundings.texture;
  scene.environmentIntensity = 0.75;
  const sun = new DirectionalLight(0xfff4e6, 1.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  const fill = new DirectionalLight(0xbfe0ff, 0.3);
  scene.add(sun, sun.target, fill);
  const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.45 }));
  floor.receiveShadow = true;
  scene.add(floor);
  const holder = new Group();
  scene.add(holder);
  const plane = new Plane(new Vector3(0, 1, 0), 0);
  const marker = new Mesh(new SphereGeometry(1, 20, 14), new MeshBasicMaterial({ color: 0xff6b6b, depthTest: false, transparent: true, opacity: 0.9 }));
  marker.renderOrder = 5;
  marker.visible = false;
  scene.add(marker);
  let grid: GridHelper | null = null;

  interface Kept { prints: CanvasTexture[]; key: string; geometry: BufferGeometry; edges: EdgesGeometry | null; group: Group; coat: Coat; look: string; line: LineBasicMaterial; body: Mesh; inner: Mesh; veil: Mesh | null }
  const kept = new Map<string, Kept>();
  const centre = new Vector3();
  let radius = 50;
  let whole = 50;
  let view: View = { yaw: -0.7, pitch: 0.5, zoom: 1 };
  let frame = 0;
  let mark: Vector3 | null = null;

  const drop = (id: string) => {
    const item = kept.get(id);
    if (!item) return;
    holder.remove(item.group);
    for (const thing of [...item.prints, item.geometry, item.edges, item.coat.front, item.coat.back, item.line, item.veil?.material as MeshBasicMaterial | undefined]) thing?.dispose();
    kept.delete(id);
  };

  const draw = () => {
    frame = 0;
    const distance = (radius / Math.sin((FIELD / 2) * (Math.PI / 180)) / view.zoom) * Math.max(1, 1 / camera.aspect);
    camera.position.set(
      centre.x + distance * Math.cos(view.pitch) * Math.sin(view.yaw), centre.y - distance * Math.cos(view.pitch) * Math.cos(view.yaw), centre.z + distance * Math.sin(view.pitch),
    );
    camera.near = Math.max(0.01, distance / 200);
    camera.far = distance * 4 + Math.max(radius, whole) * 12;
    camera.lookAt(centre);
    camera.updateProjectionMatrix();
    // The lamp hangs above the left shoulder of whoever looks, so what is looked at is always lit, and shadows fall to the right.
    const [aside, away] = [view.yaw - 0.75, radius * 4];
    sun.position.set(centre.x + away * 0.62 * Math.sin(aside), centre.y - away * 0.62 * Math.cos(aside), centre.z + away * 0.78);
    sun.target.position.copy(centre);
    const reach = radius * 1.5;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: radius * 1.5, far: radius * 7 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = radius * 0.004;
    // The studio turns with whoever looks, so its lamps always show in metal.
    scene.environmentRotation.set(0, 0, view.yaw);
    fill.position.copy(centre).multiplyScalar(2).sub(camera.position);
    marker.scale.setScalar(distance * 0.011);
    renderer.render(scene, camera);
    if (mark) {
      const at = mark.clone().project(camera);
      onMark({ x: ((at.x + 1) / 2) * 100, y: ((1 - at.y) / 2) * 100 });
    } else onMark(null);
  };
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    redraw();
  };

  return {
    show: ({ parts, selected, cut, mark: place, lines = false, aim, bare = false }) => {
      const live = new Set(parts.map((part) => part.id));
      for (const id of [...kept.keys()]) if (!live.has(id)) drop(id);
      const low = new Vector3(Infinity, Infinity, Infinity);
      const high = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const part of parts) {
        let item = kept.get(part.id);
        const finish: Finish = part.paint ? { of: "plastic" } : part.finish ?? { of: "plastic" };
        const look = part.paint ? "painted" : `${JSON.stringify(finish)}${part.colour}`;
        if (!item || item.key !== part.key || Boolean(item.veil) !== isClear(finish)) {
          drop(part.id);
          const geometry = new BufferGeometry();
          const buffer = new InterleavedBuffer(part.mesh.points, 6);
          geometry.setAttribute("position", new InterleavedBufferAttribute(buffer, 3, 0));
          geometry.setAttribute("normal", new InterleavedBufferAttribute(buffer, 3, 3));
          geometry.setIndex(new Uint32BufferAttribute(part.mesh.triangles, 1));
          geometry.computeBoundingBox();
          const coat = coatOf(finish, part.colour, plane, geometry.boundingBox!.getSize(new Vector3()));
          if (part.paint) {
            geometry.setAttribute("color", new Float32BufferAttribute(paintOf(part.paint), 3));
            Object.assign(coat.front, { vertexColors: true, roughness: 0.75 });
            coat.front.color.set(0xffffff);
          }
          const prints = part.print ? printOn(geometry, coat, part.print) : [];
          const line = new LineBasicMaterial({ transparent: true, opacity: 0.4, clippingPlanes: [plane] });
          const group = new Group();
          group.matrixAutoUpdate = false;
          // Something clear is first laid down without colour, so that only its nearest skin is painted and never a stray piece behind it.
          const veil = coat.clear ? new Mesh(geometry, new MeshBasicMaterial({ colorWrite: false, transparent: true, clippingPlanes: [plane] })) : null;
          if (veil) group.add(veil);
          const body = new Mesh(geometry, coat.front);
          body.name = part.id;
          const inner = new Mesh(geometry, coat.back);
          group.add(body, inner);
          let edges: EdgesGeometry | null = null;
          if (part.mesh.triangles.length < 90_000) {
            const plain = new BufferGeometry();
            // Edges are those of the part as it was designed: a bend drawn larger makes creases that are not there.
            const real = part.rest ?? part.mesh.points;
            const flat = new Float32Array((real.length / 6) * 3);
            for (let i = 0; i < flat.length / 3; i += 1) flat.set(real.subarray(i * 6, i * 6 + 3), i * 3);
            plain.setAttribute("position", new Float32BufferAttribute(flat, 3));
            plain.setIndex(geometry.getIndex());
            edges = new EdgesGeometry(plain, 35);
            if (part.rest) {
              const name = (list: ArrayLike<number>, i: number) => `${list[i]},${list[i + 1]},${list[i + 2]}`;
              const from = new Map<string, number>();
              for (let i = 0; i < flat.length; i += 3) from.set(name(flat, i), i / 3);
              const ends = edges.getAttribute("position").array as Float32Array;
              for (let i = 0; i < ends.length; i += 3) { const p = from.get(name(ends, i)); if (p !== undefined) ends.set(part.mesh.points.subarray(p * 6, p * 6 + 3), i); }
              edges.computeBoundingSphere();
            }
            group.add(new LineSegments(edges, line));
          }
          holder.add(group);
          item = { prints, key: part.key, geometry, edges, group, coat, look, line, body, inner, veil };
          kept.set(part.id, item);
        } else if (item.look !== look && !part.print) {
          item.coat.front.dispose();
          item.coat.back.dispose();
          item.coat = coatOf(finish, part.colour, plane, item.geometry.boundingBox!.getSize(new Vector3()));
          item.look = look;
          item.body.material = item.coat.front;
          item.inner.material = item.coat.back;
        }
        item.body.castShadow = !item.coat.clear;
        item.body.receiveShadow = true;
        // Through something clear its far side is seen, but not as a cut face.
        item.inner.visible = cut > 0;
        const { r, t } = part.pose;
        item.group.matrix.set(r[0][0], r[0][1], r[0][2], t[0], r[1][0], r[1][1], r[1][2], t[1], r[2][0], r[2][1], r[2][2], t[2], 0, 0, 0, 1);
        item.group.visible = part.see;
        item.group.updateMatrixWorld(true);
        const chosen = part.id === selected && parts.length > 1;
        if (part.finish?.of !== "lamp") item.coat.front.emissive.set(!chosen ? 0x000000 : item.edges ? 0x010a09 : 0x06302b);
        item.line.color.set(chosen ? 0x49d5c2 : 0x071012);
        item.line.opacity = chosen ? (lines ? 0.85 : 0.4) : lines ? 0.55 : 0.1;
        const box = part.see && part.mesh.triangles.length ? item.geometry.boundingBox?.clone().applyMatrix4(part.room ? matrixOf(part.room) : new Matrix4().copy(item.group.matrix)) : null;
        if (box) {
          low.min(box.min);
          high.max(box.max);
        }
      }
      if (Number.isFinite(low.x)) {
        centre.copy(low).add(high).multiplyScalar(0.5);
        radius = Math.max(1, high.distanceTo(low) / 2) * 1.12;
        whole = radius;
        if (aim) { centre.set(...aim.at); radius = aim.far; }
        plane.constant = cut > 0 ? -(low.y + (high.y - low.y) * Math.min(0.999, cut)) : 1e6;
        const step = 10 ** Math.max(0, Math.round(Math.log10(radius / 5)));
        const wide = Math.ceil((radius * 3) / step / 10) * 10 * step;
        if (!grid || grid.userData.wide !== wide) {
          if (grid) {
            scene.remove(grid);
            grid.dispose();
          }
          grid = new GridHelper(wide, wide / step, 0x35555a, 0x1b2b2f);
          grid.userData.wide = wide;
          grid.rotation.x = Math.PI / 2;
          scene.add(grid);
        }
        grid.visible = !bare;
        grid.position.set(0, 0, low.z - radius * 0.004);
        floor.position.set(centre.x, centre.y, low.z - radius * 0.002);
        floor.scale.setScalar(radius * 14);
      }
      mark = place ? new Vector3(...place) : null;
      marker.visible = Boolean(mark);
      if (mark) marker.position.copy(mark);
      redraw();
    },
    look: (next) => {
      view = next;
      redraw();
    },
    pick: (x, y) => {
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(x * 2 - 1, 1 - y * 2), camera);
      const hits = ray.intersectObjects([...kept.values()].filter((item) => item.group.visible).map((item) => item.body));
      const hit = hits.find((item) => plane.distanceToPoint(item.point) >= 0);
      return hit ? { part: hit.object.name, at: hit.object.worldToLocal(hit.point.clone()).toArray() as Vec } : null;
    },
    resize,
    end: () => {
      if (frame) cancelAnimationFrame(frame);
      for (const id of [...kept.keys()]) drop(id);
      grid?.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      surroundings.dispose();
      marker.geometry.dispose();
      (marker.material as MeshBasicMaterial).dispose();
      renderer.dispose();
    },
  };
}
