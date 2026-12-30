/**
 * Open Avatar Character (.oac) model types — format v0.1.
 *
 * Coordinate system: "model space" is the pixel space of the working canvas
 * (`meta.canvas`), origin top-left, +y down. Every rest position (mesh vertices,
 * warp grids, pivots) is stored in model space; deformers map rest-space points
 * to deformed points and their parents are applied on top.
 */

export const FORMAT_VERSION = '0.2.0';

export type Vec2 = [number, number];
/** [x, y, width, height] */
export type Rect = [number, number, number, number];

export interface ModelJson {
  meta: Meta;
  textures: TextureRef[];
  parameters: Parameter[];
  deformers: Deformer[];
  parts: Part[];
  bindings: Binding[];
  physics: PhysicsRig[];
  drawOrderKeys: DrawOrderKey[];
  /** Expression presets: parameter values applied on top of tracking (exported as Live2D .exp3.json). */
  expressions?: Expression[];
  /** Named landmarks in model space (from the pipeline or the editor). */
  landmarks?: Record<string, Vec2>;
  /** Pipeline / validator warnings surfaced in the editor. */
  warnings?: Warning[];
}

export interface Meta {
  formatVersion: string;
  templateId: string;
  name: string;
  author?: string;
  license?: string;
  /** Tool + version that wrote the file, e.g. "oac-pipeline/0.1.0". */
  createdBy: string;
  canvas: { width: number; height: number };
  /** Default framing [x, y, w, h] in model space; the canvas may extend beyond it (extra body/hair). */
  view?: Rect;
}

export interface TextureRef {
  /** Path inside the package, e.g. "textures/atlas_0.png". */
  path: string;
  width: number;
  height: number;
}

export type ParameterGroup =
  | 'head' | 'body' | 'eyes' | 'brows' | 'mouth' | 'cheeks' | 'arms' | 'hands' | 'physics' | 'custom';

export interface Parameter {
  id: string;
  min: number;
  max: number;
  default: number;
  group: ParameterGroup;
}

export type BlendMode = 'normal' | 'multiply' | 'additive';

export interface Mesh {
  /** Flat [x0, y0, x1, y1, …] rest positions in model space. */
  vertices: number[];
  /** Flat [u0, v0, …] normalised atlas coordinates. */
  uvs: number[];
  /** Triangle vertex indices. */
  triangles: number[];
  /** The first `boundaryCount` vertices form the outline loop. */
  boundaryCount: number;
}

export interface Part {
  id: string;
  /** Template slot, e.g. "eye_l_white". */
  slot: string;
  /** Atlas index and source rect (pixels in the atlas). */
  texture: { atlas: number; rect: Rect };
  mesh: Mesh;
  /** Parent deformer id, or null for model space. */
  parent: string | null;
  drawOrder: number;
  blend: BlendMode;
  /** Part ids whose union clips this part. */
  maskedBy: string[];
  opacity: number;
}

export interface WarpDeformer {
  id: string;
  type: 'warp';
  parent: string | null;
  /** Rest rectangle covered by the grid. */
  rect: Rect;
  /** [columns, rows] of cells; the grid has (cols+1)*(rows+1) control points, row-major. */
  gridSize: [number, number];
}

export interface RotationDeformer {
  id: string;
  type: 'rotation';
  parent: string | null;
  pivot: Vec2;
}

export type Deformer = WarpDeformer | RotationDeformer;

export interface Keyform {
  /** Parameter values at this keyform, one per binding parameter. */
  values: number[];
  /** Part: per-vertex deltas (flat). Warp: per-control-point deltas (flat). */
  delta?: number[];
  /** Rotation deformer: degrees, clockwise on screen (+y down). */
  angle?: number;
  /** Rotation deformer: translation in model pixels. */
  offset?: Vec2;
  /** Rotation deformer: uniform scale multiplier (1 = rest). */
  scale?: number;
  /** Part: opacity multiplier. */
  opacity?: number;
}

export interface Binding {
  /** One or two parameters; two → bilinear interpolation over a keyform grid. */
  parameterIds: [string] | [string, string];
  target: { kind: 'part' | 'deformer'; id: string };
  /** Must form a full grid over the distinct values of each parameter. */
  keyforms: Keyform[];
}

/**
 * Physics follows the Live2D Cubism model (physics3.json), so it exports 1:1: a strand of particles
 * hangs from an anchor that the inputs translate (x/y) and tilt (angle); outputs read the strand's
 * shape back into parameters.
 */
export type PhysicsSource = 'x' | 'y' | 'angle';

export interface PhysicsInput {
  parameterId: string;
  /** 0…100 (percent), as in Cubism. */
  weight: number;
  type: PhysicsSource;
  reflect?: boolean;
}

export interface PhysicsOutput {
  parameterId: string;
  /** Particle whose segment (from the previous particle) is read. ≥ 1. */
  particleIndex: number;
  type: PhysicsSource;
  /** Multiplier from the strand measure (radians for 'angle', units for 'x'/'y') to the parameter. */
  scale: number;
  /** 0…100 (percent) blend with the incoming parameter value. */
  weight: number;
  reflect?: boolean;
}

export interface PhysicsParticle {
  /** Rest position relative to the anchor (Cubism units: +y down the strand). */
  position: Vec2;
  /** 0…1, how much velocity is kept. */
  mobility: number;
  /** 0…1, time scale of the response (higher = faster). */
  delay: number;
  acceleration: number;
  /** Distance to the previous particle. */
  radius: number;
}

export interface PhysicsRange {
  min: number;
  default: number;
  max: number;
}

export interface PhysicsRig {
  id: string;
  /** Human-readable name (exported to physics3.json's dictionary). */
  name?: string;
  inputs: PhysicsInput[];
  outputs: PhysicsOutput[];
  /** particles[0] is the anchor. */
  particles: PhysicsParticle[];
  /** Inputs are normalised from their parameter range into these ranges. */
  normalization: { position: PhysicsRange; angle: PhysicsRange };
}

export interface DrawOrderKey {
  parameterId: string;
  /** Overrides apply while the parameter is >= value. */
  value: number;
  orderOverrides: Record<string, number>;
}

export interface Expression {
  name: string;
  values: Record<string, number>;
}

export interface Warning {
  stage: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  target?: string;
  confidence?: number;
}
