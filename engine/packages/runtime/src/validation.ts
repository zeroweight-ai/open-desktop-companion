import type { Avatar } from './model';

export interface DeformationReport {
  parameterId: string;
  value: number;
  /** Parts with triangles whose winding flipped relative to rest (torn / folded mesh). */
  invertedTriangles: { partId: string; count: number }[];
  /** Largest vertex displacement from rest, in model pixels. */
  maxDisplacement: number;
}

function signedArea(p: Float32Array | number[], o: number, a: number, b: number, c: number) {
  const ax = p[o + a * 2], ay = p[o + a * 2 + 1];
  const bx = p[o + b * 2], by = p[o + b * 2 + 1];
  const cx = p[o + c * 2], cy = p[o + c * 2 + 1];
  return (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
}

/**
 * The rigging validation step: drive every parameter to its min and max (others at
 * default, behaviours off) and check for inverted triangles and runaway vertices.
 */
export function inspectDeformation(avatar: Avatar): DeformationReport[] {
  const saved = { ...avatar.behaviors.options };
  avatar.behaviors.options = { autoBlink: false, breath: false, idleSway: false, bodyMotion: false };
  const m = avatar.model;
  const reports: DeformationReport[] = [];
  const physicsOutputs = new Set(m.physics.flatMap((p) => (p.outputs ?? []).map((o) => o.parameterId)));
  for (const p of avatar.parameters) {
    if (physicsOutputs.has(p.id)) continue;
    for (const value of [p.min, p.max]) {
      avatar.resetParameters();
      avatar.setParameter(p.id, value);
      avatar.update(0);
      const inverted: DeformationReport['invertedTriangles'] = [];
      let maxDisp = 0;
      m.parts.forEach((part, i) => {
        if (avatar.opacity[i] <= 0.01) return; // hidden parts (inactive mouth/eye art) may fold freely
        const off = avatar.vertexOffset[i];
        const rest = part.mesh.vertices;
        const tri = part.mesh.triangles;
        let count = 0;
        for (let t = 0; t < tri.length; t += 3) {
          const r = signedArea(rest, 0, tri[t], tri[t + 1], tri[t + 2]);
          const d = signedArea(avatar.positions, off, tri[t], tri[t + 1], tri[t + 2]);
          // signedArea is twice the area: a flip of a triangle under 2 px² (before and after) can't be seen
          if (Math.abs(r) > 1e-3 && Math.sign(r) !== Math.sign(d) && Math.max(Math.abs(r), Math.abs(d)) > 4) count++;
        }
        if (count) inverted.push({ partId: part.id, count });
        for (let k = 0; k < rest.length; k += 2)
          maxDisp = Math.max(maxDisp, Math.hypot(avatar.positions[off + k] - rest[k], avatar.positions[off + k + 1] - rest[k + 1]));
      });
      reports.push({ parameterId: p.id, value, invertedTriangles: inverted, maxDisplacement: maxDisp });
    }
  }
  avatar.resetParameters();
  avatar.behaviors.options = saved;
  avatar.update(0);
  return reports;
}
