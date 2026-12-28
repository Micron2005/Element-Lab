import {
  AmbientLight, BackSide, BufferGeometry, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, FrontSide, GridHelper, Group,
  InterleavedBuffer, InterleavedBufferAttribute, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, Plane, Raycaster, Scene, SphereGeometry, Uint32BufferAttribute, Vector2, Vector3, WebGLRenderer,
} from "three";
import type { MeshData } from "@/lib/build/shape";
import type { Pose } from "@/lib/build/resolve";
import type { Vec } from "@/lib/build/types";

export interface ScenePart {
  id: string;
  key: string;
  mesh: MeshData;
  pose: Pose;
  /** Where it is taken to be when the picture is fitted to its frame. Without it, something that turns would make the picture breathe. */
  room?: Pose;
  colour: string;
  see: boolean;
}

export interface SceneState {
  parts: ScenePart[];
  selected: string;
  /** 0 shows everything, 1 has cut it all away. */
  cut: number;
  mark: Vec | null;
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
  pick: (x: number, y: number) => string | null;
  resize: () => void;
  end: () => void;
}

const FIELD = 24;
const matrixOf = ({ r, t }: Pose) => new Matrix4().set(r[0][0], r[0][1], r[0][2], t[0], r[1][0], r[1][1], r[1][2], t[1], r[2][0], r[2][1], r[2][2], t[2], 0, 0, 0, 1);

export function startScene(canvas: HTMLCanvasElement, onMark: (at: { x: number; y: number } | null) => void): BuildScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.localClippingEnabled = true;
  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD, 1, 0.1, 10_000);
  camera.up.set(0, 0, 1);
  scene.add(new AmbientLight(0xffffff, 1.5));
  const sun = new DirectionalLight(0xffffff, 2.4);
  const fill = new DirectionalLight(0xbfe8ff, 0.8);
  scene.add(sun, fill);
  const holder = new Group();
  scene.add(holder);
  const plane = new Plane(new Vector3(0, 1, 0), 0);
  const marker = new Mesh(new SphereGeometry(1, 20, 14), new MeshBasicMaterial({ color: 0xff6b6b, depthTest: false, transparent: true, opacity: 0.9 }));
  marker.renderOrder = 5;
  marker.visible = false;
  scene.add(marker);
  let grid: GridHelper | null = null;

  interface Kept { key: string; geometry: BufferGeometry; edges: EdgesGeometry | null; group: Group; front: MeshStandardMaterial; back: MeshBasicMaterial; line: LineBasicMaterial; body: Mesh }
  const kept = new Map<string, Kept>();
  const centre = new Vector3();
  let radius = 50;
  let view: View = { yaw: -0.7, pitch: 0.5, zoom: 1 };
  let frame = 0;
  let mark: Vector3 | null = null;

  const drop = (id: string) => {
    const item = kept.get(id);
    if (!item) return;
    holder.remove(item.group);
    for (const thing of [item.geometry, item.edges, item.front, item.back, item.line]) thing?.dispose();
    kept.delete(id);
  };

  const draw = () => {
    frame = 0;
    const distance = (radius / Math.sin((FIELD / 2) * (Math.PI / 180)) / view.zoom) * Math.max(1, 1 / camera.aspect);
    camera.position.set(
      centre.x + distance * Math.cos(view.pitch) * Math.sin(view.yaw), centre.y - distance * Math.cos(view.pitch) * Math.cos(view.yaw), centre.z + distance * Math.sin(view.pitch),
    );
    camera.near = Math.max(0.01, distance / 200);
    camera.far = distance * 4 + radius * 12;
    camera.lookAt(centre);
    camera.updateProjectionMatrix();
    sun.position.copy(camera.position).add(new Vector3(0, 0, distance * 0.7));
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
    show: ({ parts, selected, cut, mark: place }) => {
      const live = new Set(parts.map((part) => part.id));
      for (const id of [...kept.keys()]) if (!live.has(id)) drop(id);
      const low = new Vector3(Infinity, Infinity, Infinity);
      const high = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const part of parts) {
        let item = kept.get(part.id);
        if (!item || item.key !== part.key) {
          drop(part.id);
          const geometry = new BufferGeometry();
          const buffer = new InterleavedBuffer(part.mesh.points, 6);
          geometry.setAttribute("position", new InterleavedBufferAttribute(buffer, 3, 0));
          geometry.setAttribute("normal", new InterleavedBufferAttribute(buffer, 3, 3));
          geometry.setIndex(new Uint32BufferAttribute(part.mesh.triangles, 1));
          const front = new MeshStandardMaterial({ roughness: 0.62, metalness: 0.05, side: FrontSide, clippingPlanes: [plane] });
          // Where the cut opens a part, its far inner faces are drawn flat, so solid places look solid.
          const back = new MeshBasicMaterial({ side: BackSide, clippingPlanes: [plane] });
          const line = new LineBasicMaterial({ transparent: true, opacity: 0.4, clippingPlanes: [plane] });
          const group = new Group();
          group.matrixAutoUpdate = false;
          const body = new Mesh(geometry, front);
          body.name = part.id;
          group.add(body, new Mesh(geometry, back));
          let edges: EdgesGeometry | null = null;
          if (part.mesh.triangles.length < 90_000) {
            const plain = new BufferGeometry();
            const flat = new Float32Array((part.mesh.points.length / 6) * 3);
            for (let i = 0; i < flat.length / 3; i += 1) flat.set(part.mesh.points.subarray(i * 6, i * 6 + 3), i * 3);
            plain.setAttribute("position", new Float32BufferAttribute(flat, 3));
            plain.setIndex(geometry.getIndex());
            edges = new EdgesGeometry(plain, 35);
            group.add(new LineSegments(edges, line));
          }
          geometry.computeBoundingBox();
          holder.add(group);
          item = { key: part.key, geometry, edges, group, front, back, line, body };
          kept.set(part.id, item);
        }
        const { r, t } = part.pose;
        item.group.matrix.set(r[0][0], r[0][1], r[0][2], t[0], r[1][0], r[1][1], r[1][2], t[1], r[2][0], r[2][1], r[2][2], t[2], 0, 0, 0, 1);
        item.group.visible = part.see;
        item.group.updateMatrixWorld(true);
        const chosen = part.id === selected && parts.length > 1;
        item.front.color.set(part.colour);
        item.front.emissive.set(chosen ? 0x0c4a42 : 0x000000);
        item.back.color.set(new Color(part.colour).multiplyScalar(0.55));
        item.line.color.set(chosen ? 0x49d5c2 : 0x071012);
        item.line.opacity = chosen ? 0.95 : 0.4;
        const box = part.see && part.mesh.triangles.length ? item.geometry.boundingBox?.clone().applyMatrix4(part.room ? matrixOf(part.room) : new Matrix4().copy(item.group.matrix)) : null;
        if (box) {
          low.min(box.min);
          high.max(box.max);
        }
      }
      if (Number.isFinite(low.x)) {
        centre.copy(low).add(high).multiplyScalar(0.5);
        radius = Math.max(1, high.distanceTo(low) / 2) * 1.12;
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
        grid.position.set(0, 0, low.z - radius * 0.002);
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
      return hits.find((hit) => plane.distanceToPoint(hit.point) >= 0)?.object.name ?? null;
    },
    resize,
    end: () => {
      if (frame) cancelAnimationFrame(frame);
      for (const id of [...kept.keys()]) drop(id);
      grid?.dispose();
      marker.geometry.dispose();
      (marker.material as MeshBasicMaterial).dispose();
      renderer.dispose();
    },
  };
}
