import { applyPose, applyRotation, HOME, makePose, type Pose } from "./resolve";
import type { MeshData } from "./shape";
import type { Axis, Vec } from "./types";

/** Turns a part so the side that should face up while printing does. */
export const printPose = (up: Axis): Pose => (up === "x" ? makePose([0, -90, 0], [0, 0, 0]) : up === "y" ? makePose([90, 0, 0], [0, 0, 0]) : HOME);

/** A binary STL in millimetres. `stand` drops everything onto z = 0. */
export function makeStl(pieces: { mesh: MeshData; pose: Pose }[], stand = false): ArrayBuffer {
  const count = pieces.reduce((sum, piece) => sum + piece.mesh.triangles.length / 3, 0);
  const placed = pieces.map(({ mesh, pose }) => {
    const out: Vec[] = [];
    for (let i = 0; i < mesh.points.length; i += 6) out.push(applyPose(pose, [mesh.points[i], mesh.points[i + 1], mesh.points[i + 2]]));
    return out;
  });
  let floor = 0;
  if (stand) {
    floor = Infinity;
    for (const points of placed) for (const point of points) floor = Math.min(floor, point[2]);
    if (!Number.isFinite(floor)) floor = 0;
  }
  const buffer = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(buffer);
  view.setUint32(80, count, true);
  let at = 84;
  pieces.forEach(({ mesh }, index) => {
    for (let i = 0; i < mesh.triangles.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => placed[index][mesh.triangles[i + j]]);
      const [u, w] = [b, c].map((p) => p.map((n, j) => n - a[j]) as Vec);
      const n: Vec = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const size = Math.hypot(...n) || 1;
      for (const value of [...n.map((m) => m / size), a[0], a[1], a[2] - floor, b[0], b[1], b[2] - floor, c[0], c[1], c[2] - floor]) {
        view.setFloat32(at, value, true);
        at += 4;
      }
      at += 2;
    }
  });
  return buffer;
}

export { applyRotation };
