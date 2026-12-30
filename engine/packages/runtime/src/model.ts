import { readOac, type ModelJson, type OacPackage, type Parameter } from '@vtubify/format';
import { applyChain, finalizeDeformerState, makeDeformerState, resetDeformerState, resolveWorld, type DeformerState } from './deformers';
import { compileBinding, keyformWeights, type CompiledBinding } from './interpolate';
import { PhysicsStrand, upgradeLegacyPhysics } from './physics';
import { Behaviors } from './behaviors';

type FrameListener = (dt: number) => void;

/**
 * The evaluated avatar: parameters → physics → keyforms → deformers → vertex positions.
 * No rendering here; renderers read `positions`, `opacity` and `drawOrder` after `update()`.
 */
export class Avatar {
  readonly model: ModelJson;
  readonly files: Record<string, Uint8Array>;
  readonly parameters: Parameter[];
  /** Current parameter values (after behaviours and physics), indexed like `parameters`. */
  readonly values: Float32Array;
  /** Values set by the caller (tracking, sliders); behaviours layer on top of these. */
  readonly inputs: Float32Array;
  /** All parts' deformed vertices, concatenated in `model.parts` order. */
  readonly positions: Float32Array;
  /** Float offset of each part in `positions`. */
  readonly vertexOffset: Int32Array;
  readonly opacity: Float32Array;
  /** Part indices back-to-front. */
  drawOrder: number[] = [];
  readonly behaviors = new Behaviors();
  /** Off: physics outputs keep their input values (for posing / tests). */
  physicsEnabled = true;
  /** Physics rigs (by id) switched off one by one, e.g. the iris jelly (`eye_jelly_l/r`) from the Live panel: such a
   * rig does not move and its outputs stay at their defaults; switched on again it starts from rest. */
  readonly disabledPhysics = new Set<string>();
  /** Tighter runtime limits for some parameters, set by the app (applied after inputs and behaviours,
   * before physics). The model's own ranges stay the Live2D ones: exports, physics normalisation, the
   * fold validation and the Cubism equivalence check still use the full range. */
  limits: Record<string, [number, number]> = {};

  private readonly paramIndex = new Map<string, number>();
  private readonly partIndex = new Map<string, number>();
  private readonly deformers: DeformerState[];
  private readonly deformerIndex = new Map<string, number>();
  private readonly partParent: Int32Array;
  private readonly partDelta: Float32Array[];
  private readonly bindings: CompiledBinding[];
  private readonly physics: PhysicsStrand[];
  private readonly listeners = new Set<FrameListener>();
  private time = 0;

  static async load(url: string): Promise<Avatar> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`failed to load ${url}: ${res.status}`);
    return Avatar.fromBytes(new Uint8Array(await res.arrayBuffer()));
  }

  static fromBytes(bytes: Uint8Array): Avatar {
    return new Avatar(readOac(bytes));
  }

  constructor(pkg: OacPackage) {
    this.model = pkg.model;
    this.files = pkg.files;
    const m = this.model;
    this.parameters = m.parameters;
    m.parameters.forEach((p, i) => this.paramIndex.set(p.id, i));
    this.values = new Float32Array(m.parameters.map((p) => p.default));
    this.inputs = this.values.slice();

    // Deformers, topologically sorted so parents come first.
    const byId = new Map(m.deformers.map((d) => [d.id, d]));
    const sorted: typeof m.deformers = [];
    const visit = (id: string) => {
      if (this.deformerIndex.has(id)) return;
      const d = byId.get(id)!;
      if (d.parent) visit(d.parent);
      this.deformerIndex.set(id, sorted.length);
      sorted.push(d);
    };
    m.deformers.forEach((d) => visit(d.id));
    this.deformers = sorted.map((d) => makeDeformerState(d, d.parent ? this.deformerIndex.get(d.parent)! : -1));

    let total = 0;
    this.vertexOffset = new Int32Array(m.parts.length);
    m.parts.forEach((p, i) => {
      this.partIndex.set(p.id, i);
      this.vertexOffset[i] = total;
      total += p.mesh.vertices.length;
    });
    this.positions = new Float32Array(total);
    this.opacity = new Float32Array(m.parts.length);
    this.partParent = Int32Array.from(m.parts, (p) => (p.parent ? this.deformerIndex.get(p.parent)! : -1));
    this.partDelta = m.parts.map((p) => new Float32Array(p.mesh.vertices.length));

    this.bindings = m.bindings.map((b) => compileBinding(b, (id) => this.paramIndex.get(id)!));
    m.physics = m.physics.map(upgradeLegacyPhysics);
    const pi = (id: string) => this.paramIndex.get(id) ?? -1;
    this.physics = m.physics.map((r) => new PhysicsStrand(r, r.inputs.map((i) => pi(i.parameterId)), r.outputs.map((o) => pi(o.parameterId))));
    this.behaviors.attach(this);
    this.update(0);
  }

  hasParameter(id: string) {
    return this.paramIndex.has(id);
  }

  parameterIndex(id: string) {
    return this.paramIndex.get(id) ?? -1;
  }

  /** Set an input parameter (clamped). Unknown ids are ignored so tracking can drive any model. */
  setParameter(id: string, value: number) {
    const i = this.paramIndex.get(id);
    if (i === undefined) return;
    const p = this.parameters[i];
    this.inputs[i] = Math.min(p.max, Math.max(p.min, value));
  }

  getParameter(id: string) {
    const i = this.paramIndex.get(id);
    return i === undefined ? NaN : this.values[i];
  }

  /** The model's physics rig ids (for `disabledPhysics`). */
  get physicsIds(): string[] {
    return this.physics.map((p) => p.rig.id);
  }

  /** Puts every physics strand back at rest (e.g. after a model switch or a jump in pose). */
  resetPhysics() {
    for (const ph of this.physics) ph.reset();
  }

  resetParameters() {
    this.parameters.forEach((p, i) => (this.inputs[i] = p.default));
  }

  on(event: 'frame', fn: FrameListener) {
    if (event === 'frame') this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  partIndexOf(id: string) {
    return this.partIndex.get(id) ?? -1;
  }

  /** Advance time by dt seconds and recompute everything. */
  update(dt: number) {
    this.time += dt;
    for (const fn of this.listeners) fn(dt);
    const m = this.model;

    // 1. inputs + behaviours
    this.values.set(this.inputs);
    this.behaviors.apply(this.values, this.time, dt);
    this.clampValues();

    // 2. physics
    if (this.physicsEnabled) {
      for (const ph of this.physics) {
        if (this.disabledPhysics.has(ph.rig.id)) {
          ph.reset();
          ph.outputIndex.forEach((oi) => { if (oi >= 0) this.values[oi] = this.parameters[oi].default; });
          continue;
        }
        ph.step(dt, this.parameters, this.values);
      }
    }
    this.behaviors.afterPhysics(this.values, this.time);
    this.clampValues();

    // 3. keyforms
    for (const s of this.deformers) resetDeformerState(s);
    for (const d of this.partDelta) d.fill(0);
    for (let i = 0; i < m.parts.length; i++) this.opacity[i] = m.parts[i].opacity;
    for (const cb of this.bindings) this.applyBinding(cb);
    for (const s of this.deformers) finalizeDeformerState(s);
    for (let i = 0; i < this.deformers.length; i++) resolveWorld(this.deformers, i);

    // 4. deform
    m.parts.forEach((p, i) => {
      const off = this.vertexOffset[i];
      const rest = p.mesh.vertices;
      const delta = this.partDelta[i];
      for (let k = 0; k < rest.length; k++) this.positions[off + k] = rest[k] + delta[k];
      if (this.partParent[i] >= 0) applyChain(this.deformers, this.partParent[i], this.positions, off, off + rest.length);
    });

    // 5. draw order
    const order = m.parts.map((p) => p.drawOrder);
    for (const k of m.drawOrderKeys) {
      if (this.getParameter(k.parameterId) >= k.value)
        for (const [id, o] of Object.entries(k.orderOverrides)) order[this.partIndex.get(id)!] = o;
    }
    this.drawOrder = m.parts.map((_, i) => i).sort((a, b) => order[a] - order[b] || a - b);
  }

  private clampValues() {
    this.parameters.forEach((p, i) => {
      const [lo, hi] = this.limits[p.id] ?? [p.min, p.max];
      this.values[i] = Math.min(Math.min(p.max, hi), Math.max(Math.max(p.min, lo), this.values[i]));
    });
  }

  private applyBinding(cb: CompiledBinding) {
    const weights = keyformWeights(cb, this.values);
    const t = cb.binding.target;
    if (t.kind === 'part') {
      const pi = this.partIndex.get(t.id)!;
      const acc = this.partDelta[pi];
      let op = 0;
      let hasOp = false;
      for (const [kf, w] of weights) {
        if (w === 0) continue;
        if (kf.delta) for (let k = 0; k < acc.length; k++) acc[k] += w * kf.delta[k];
        if (kf.opacity !== undefined) hasOp = true;
        op += w * (kf.opacity ?? 1);
      }
      if (hasOp) this.opacity[pi] *= op;
      return;
    }
    const s = this.deformers[this.deformerIndex.get(t.id)!];
    for (const [kf, w] of weights) {
      if (w === 0) continue;
      if (kf.delta && s.delta) for (let k = 0; k < s.delta.length; k++) s.delta[k] += w * kf.delta[k];
      if (kf.angle) s.angle += w * kf.angle;
      if (kf.offset) {
        s.offset[0] += w * kf.offset[0];
        s.offset[1] += w * kf.offset[1];
      }
      if (kf.scale !== undefined) s.scale += w * (kf.scale - 1);
    }
  }
}
