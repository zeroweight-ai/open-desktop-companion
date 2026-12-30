import type { Parameter, PhysicsRig, PhysicsSource, PhysicsRange } from '@vtubify/format';

/**
 * Live2D-Cubism-compatible physics (the behaviour of physics3.json): each rig is a strand of
 * particles. Inputs move the anchor (x/y) and tilt gravity (angle); the strand follows with
 * per-particle mobility / delay / acceleration and fixed segment lengths; outputs read segment
 * directions (angle) or offsets (x/y) back into parameters. Written from the documented model,
 * so an exported physics3.json moves the same way in Live2D runtimes.
 */

const AIR_RESISTANCE = 5;
const MAXIMUM_WEIGHT = 100;
const MOVEMENT_THRESHOLD = 0.001;
/** Fixed simulation step (s); frames are sub-stepped so the result doesn't depend on the frame rate. */
const STEP = 1 / 60;

interface Vec {
  x: number;
  y: number;
}

interface Particle {
  initial: Vec;
  position: Vec;
  last: Vec;
  lastGravity: Vec;
  velocity: Vec;
  mobility: number;
  delay: number;
  acceleration: number;
  radius: number;
}

function directionToRadian(from: Vec, to: Vec) {
  let r = Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x);
  while (r < -Math.PI) r += 2 * Math.PI;
  while (r > Math.PI) r -= 2 * Math.PI;
  return r;
}

/** Maps a parameter value into the normalisation range around the parameter's range middle (Cubism's rule). */
export function normalizeParameter(value: number, p: Parameter, n: PhysicsRange, reflect: boolean) {
  const maxV = Math.max(p.max, p.min);
  const minV = Math.min(p.max, p.min);
  const v = Math.min(maxV, Math.max(minV, value));
  const minN = Math.min(n.min, n.max);
  const maxN = Math.max(n.min, n.max);
  const mid = minV + (maxV - minV) / 2;
  const d = v - mid;
  let r = n.default;
  if (d > 0 && maxV - mid !== 0) r = d * ((maxN - n.default) / (maxV - mid)) + n.default;
  else if (d < 0 && minV - mid !== 0) r = d * ((minN - n.default) / (minV - mid)) + n.default;
  return reflect ? r : -r;
}

export class PhysicsStrand {
  private readonly particles: Particle[];
  private acc = 0;
  /** Start at rest under the first inputs (like Cubism 5's stabilization): an input whose resting value
   * isn't its range middle (e.g. MouthOpen 0 of 0…1) offsets the anchor, which would otherwise swing
   * the strand right after loading. */
  private settle = true;
  /** Outputs of the previous and current fixed steps (blended for smooth frames). */
  private prev: number[];
  private cur: number[];

  constructor(
    readonly rig: PhysicsRig,
    private readonly inputIndex: number[],
    readonly outputIndex: number[],
  ) {
    this.particles = rig.particles.map((p) => ({
      initial: { x: 0, y: 0 },
      position: { x: 0, y: 0 },
      last: { x: 0, y: 0 },
      lastGravity: { x: 0, y: 1 },
      velocity: { x: 0, y: 0 },
      mobility: p.mobility,
      delay: p.delay,
      acceleration: p.acceleration,
      radius: p.radius,
    }));
    for (let i = 1; i < this.particles.length; i++) {
      const q = this.particles[i];
      q.initial = { x: this.particles[i - 1].initial.x, y: this.particles[i - 1].initial.y + q.radius };
      q.position = { ...q.initial };
      q.last = { ...q.initial };
    }
    this.prev = rig.outputs.map(() => 0);
    this.cur = rig.outputs.map(() => 0);
  }

  /** Advances the strand by dt seconds using the current parameter values, then writes the outputs. */
  step(dt: number, params: Parameter[], values: Float32Array) {
    this.acc = Math.min(this.acc + Math.max(dt, 0), 0.25);
    while (this.acc >= STEP - 1e-9) {
      this.acc = Math.max(0, this.acc - STEP);
      this.prev = this.cur.slice();
      this.simulate(STEP, params, values);
    }
    const t = this.acc / STEP;
    this.rig.outputs.forEach((o, k) => {
      const oi = this.outputIndex[k];
      if (oi < 0) return;
      const p = params[oi];
      const v = Math.min(p.max, Math.max(p.min, this.prev[k] * (1 - t) + this.cur[k] * t));
      const w = o.weight / MAXIMUM_WEIGHT;
      values[oi] = w >= 1 ? v : values[oi] * (1 - w) + v * w;
    });
  }

  /** Settles the strand at the current pose (no swing on load). */
  reset() {
    for (const q of this.particles) {
      q.position = { ...q.initial };
      q.last = { ...q.initial };
      q.velocity = { x: 0, y: 0 };
      q.lastGravity = { x: 0, y: 1 };
    }
    this.prev.fill(0);
    this.cur.fill(0);
    this.acc = 0;
    this.settle = true;
  }

  private simulate(dt: number, params: Parameter[], values: Float32Array) {
    const rig = this.rig;
    let tx = 0;
    let ty = 0;
    let angle = 0;
    rig.inputs.forEach((inp, k) => {
      const i = this.inputIndex[k];
      if (i < 0) return;
      const w = inp.weight / MAXIMUM_WEIGHT;
      const range = inp.type === 'angle' ? rig.normalization.angle : rig.normalization.position;
      const n = normalizeParameter(values[i], params[i], range, !!inp.reflect) * w;
      if (inp.type === 'x') tx += n;
      else if (inp.type === 'y') ty += n;
      else angle += n;
    });
    const rad = (-angle * Math.PI) / 180;
    // Cubism's runtimes rotate with the already-updated x in the y line; kept for identical motion.
    const x = tx * Math.cos(rad) - ty * Math.sin(rad);
    const y = x * Math.sin(rad) + ty * Math.cos(rad);
    if (this.settle) {
      this.settle = false;
      for (const q of this.particles) {
        q.position = { x: q.initial.x + x, y: q.initial.y + y };
        q.last = { ...q.position };
      }
    }
    this.updateParticles(x, y, angle, MOVEMENT_THRESHOLD * rig.normalization.position.max, dt);

    const ps = this.particles;
    rig.outputs.forEach((o, k) => {
      const i = o.particleIndex;
      if (i < 1 || i >= ps.length) return;
      const tr = { x: ps[i].position.x - ps[i - 1].position.x, y: ps[i].position.y - ps[i - 1].position.y };
      this.cur[k] = outputValue(o.type, tr, ps, i, !!o.reflect) * o.scale;
    });
  }

  private updateParticles(tx: number, ty: number, angleDeg: number, threshold: number, dt: number) {
    const ps = this.particles;
    ps[0].position = { x: tx, y: ty };
    const r = (angleDeg * Math.PI) / 180;
    const g = { x: Math.sin(r), y: Math.cos(r) };
    const gl = Math.hypot(g.x, g.y) || 1;
    g.x /= gl;
    g.y /= gl;
    for (let i = 1; i < ps.length; i++) {
      const q = ps[i];
      const prev = ps[i - 1];
      const force = { x: g.x * q.acceleration, y: g.y * q.acceleration };
      q.last = { ...q.position };
      const delay = q.delay * dt * 30;
      let dx = q.position.x - prev.position.x;
      let dy = q.position.y - prev.position.y;
      const rr = directionToRadian(q.lastGravity, g) / AIR_RESISTANCE;
      dx = Math.cos(rr) * dx - dy * Math.sin(rr);
      dy = Math.sin(rr) * dx + dy * Math.cos(rr); // (same updated-x quirk as Cubism)
      q.position = {
        x: prev.position.x + dx + q.velocity.x * delay + force.x * delay * delay,
        y: prev.position.y + dy + q.velocity.y * delay + force.y * delay * delay,
      };
      let nx = q.position.x - prev.position.x;
      let ny = q.position.y - prev.position.y;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;
      q.position = { x: prev.position.x + nx * q.radius, y: prev.position.y + ny * q.radius };
      if (Math.abs(q.position.x) < threshold) q.position.x = 0;
      if (delay !== 0) {
        q.velocity = { x: ((q.position.x - q.last.x) / delay) * q.mobility, y: ((q.position.y - q.last.y) / delay) * q.mobility };
      }
      q.lastGravity = { ...g };
    }
  }
}

function outputValue(type: PhysicsSource, tr: Vec, ps: Particle[], i: number, reflect: boolean) {
  let v: number;
  if (type === 'x') v = tr.x;
  else if (type === 'y') v = tr.y;
  else {
    const parent = i >= 2 ? { x: ps[i - 1].position.x - ps[i - 2].position.x, y: ps[i - 1].position.y - ps[i - 2].position.y } : { x: 0, y: 1 };
    v = directionToRadian(parent, tr);
  }
  return reflect ? -v : v;
}

/** Old (v0.1) pendulum rigs → Cubism-style strands, so older .oac files keep their sway. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function upgradeLegacyPhysics(r: any): PhysicsRig {
  if (r.particles) return r as PhysicsRig;
  const n = Math.max(1, r.pendulum?.segments ?? 2);
  const particles = [{ position: [0, 0] as [number, number], mobility: 1, delay: 1, acceleration: 1, radius: 0 }];
  for (let i = 1; i <= n; i++) particles.push({ position: [0, i * 10], mobility: 0.95, delay: 0.85, acceleration: 1.5, radius: 10 });
  return {
    id: r.id,
    inputs: (r.inputs ?? []).map((i: { parameterId: string; weight: number; type: string }) => ({
      parameterId: i.parameterId, weight: Math.min(100, Math.abs(i.weight) * 100), type: i.type === 'angle' ? 'angle' : 'x',
    })),
    outputs: [{ parameterId: r.output.parameterId, particleIndex: n, type: 'angle', scale: 180 / (Math.PI * (r.output.scale || 30)), weight: 100 }],
    particles,
    normalization: { position: { min: -10, default: 0, max: 10 }, angle: { min: -10, default: 0, max: 10 } },
  };
}
