import type { Deformer, Rect, Vec2 } from '@vtubify/format';

/** Per-frame state of a deformer (rest data + accumulated keyform results). */
export interface DeformerState {
  def: Deformer;
  parent: number; // index into the state array, -1 for root
  // warp
  rest?: Float32Array; // rest control points (flat)
  delta?: Float32Array; // accumulated deltas (flat)
  grid?: Float32Array; // rest + delta (in the parent's space)
  world?: Float32Array; // grid mapped through all ancestors (model space)
  cols?: number;
  rows?: number;
  rect?: Rect;
  // rotation
  pivot?: Vec2;
  angle: number;
  offset: [number, number];
  scale: number;
}

export function makeDeformerState(def: Deformer, parent: number): DeformerState {
  const s: DeformerState = { def, parent, angle: 0, offset: [0, 0], scale: 1 };
  if (def.type === 'warp') {
    const [cols, rows] = def.gridSize;
    const [x, y, w, h] = def.rect;
    s.cols = cols;
    s.rows = rows;
    s.rect = def.rect;
    s.rest = new Float32Array((cols + 1) * (rows + 1) * 2);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const k = (j * (cols + 1) + i) * 2;
        s.rest[k] = x + (w * i) / cols;
        s.rest[k + 1] = y + (h * j) / rows;
      }
    s.delta = new Float32Array(s.rest.length);
    s.grid = new Float32Array(s.rest.length);
    s.world = new Float32Array(s.rest.length);
  } else {
    s.pivot = def.pivot;
  }
  return s;
}

export function resetDeformerState(s: DeformerState) {
  s.angle = 0;
  s.offset[0] = s.offset[1] = 0;
  s.scale = 1;
  s.delta?.fill(0);
}

/** Call once per frame after keyforms are accumulated. */
export function finalizeDeformerState(s: DeformerState) {
  if (s.grid && s.rest && s.delta) for (let k = 0; k < s.grid.length; k++) s.grid[k] = s.rest[k] + s.delta[k];
}

/**
 * Call after `finalizeDeformerState` on every deformer, parents first. Like Live2D Cubism, a warp's
 * control points are mapped through its ancestors and its children are then interpolated on that
 * world grid (interpolating first and mapping afterwards gives a different, non-Cubism result).
 */
export function resolveWorld(states: DeformerState[], i: number) {
  const s = states[i];
  if (!s.world || !s.grid) return;
  s.world.set(s.grid);
  if (s.parent >= 0) applyChain(states, s.parent, s.world);
}

/** Apply this deformer's own (local) mapping to flat points, in place. */
export function applyLocal(s: DeformerState, pts: Float32Array, start = 0, end = pts.length, useWorld = false) {
  if (s.def.type === 'warp') {
    const g = useWorld ? s.world! : s.grid!;
    const cols = s.cols!;
    const rows = s.rows!;
    const [rx, ry, rw, rh] = s.rect!;
    const stride = cols + 1;
    for (let k = start; k < end; k += 2) {
      const u = ((pts[k] - rx) / rw) * cols;
      const v = ((pts[k + 1] - ry) / rh) * rows;
      const i = Math.min(Math.max(Math.floor(u), 0), cols - 1);
      const j = Math.min(Math.max(Math.floor(v), 0), rows - 1);
      // fractions may fall outside [0,1] → linear extrapolation beyond the grid
      const fu = u - i;
      const fv = v - j;
      const a = (j * stride + i) * 2;
      const b = a + 2;
      const c = a + stride * 2;
      const d = c + 2;
      const w0 = (1 - fu) * (1 - fv);
      const w1 = fu * (1 - fv);
      const w2 = (1 - fu) * fv;
      const w3 = fu * fv;
      pts[k] = w0 * g[a] + w1 * g[b] + w2 * g[c] + w3 * g[d];
      pts[k + 1] = w0 * g[a + 1] + w1 * g[b + 1] + w2 * g[c + 1] + w3 * g[d + 1];
    }
  } else {
    const [px, py] = s.pivot!;
    const rad = (s.angle * Math.PI) / 180;
    const cs = Math.cos(rad) * s.scale;
    const sn = Math.sin(rad) * s.scale;
    const ox = px + s.offset[0];
    const oy = py + s.offset[1];
    for (let k = start; k < end; k += 2) {
      const dx = pts[k] - px;
      const dy = pts[k + 1] - py;
      pts[k] = ox + cs * dx - sn * dy;
      pts[k + 1] = oy + sn * dx + cs * dy;
    }
  }
}

/** Map points from deformer `index`'s local space to model space (warps use their resolved world grid). */
export function applyChain(states: DeformerState[], index: number, pts: Float32Array, start = 0, end = pts.length) {
  for (let i = index; i >= 0; i = states[i].parent) {
    const s = states[i];
    if (s.def.type === 'warp') {
      applyLocal(s, pts, start, end, true); // the world grid already includes every ancestor
      return;
    }
    applyLocal(s, pts, start, end);
  }
}
