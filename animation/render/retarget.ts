/**
 * Face motion (ARKit blendshapes + head pose) -> VTubify standard parameters, one frame at a time.
 *
 * A port of VTuberAI's Live2D retarget (`renderer/src/live2d/face-to-live2d.ts`, `headToLive2D`,
 * `createLive2DParameterApplier` and the per-frame loop in `renderer/render/browser/render-live2d.ts`),
 * which was tuned on this motion generator's output, with the Live2D ids swapped for VTubify's. VTubify
 * keeps Live2D's sign conventions (its Live2D export maps the parameters 1:1), so only names change:
 *
 * | Live2D              | VTubify             |
 * | ------------------- | ------------------- |
 * | ParamAngleX/Y/Z     | HeadYaw/Pitch/Roll  |
 * | ParamBodyAngleX/Y/Z | BodyYaw/Pitch/Roll  |
 * | ParamEyeL/ROpen     | EyeOpenL/R          |
 * | ParamEyeL/RSmile    | EyeSmileL/R         |
 * | ParamEyeBallX/Y     | GazeX/Y             |
 * | ParamBrowL/R{Y,Angle,Form} | Brow{Y,Angle,Form}L/R |
 * | ParamMouthOpenY     | MouthOpen           |
 * | ParamMouthForm      | MouthForm           |
 * | ParamMouthFunnel    | MouthFunnel         |
 * | ParamCheek          | Blush               |
 *
 * Breath, arm and body idling, hair and the rest of the physics come from the engine's own behaviours.
 */
import { createFaceShaper, eyelidClosureFromBlink, syncEyelids, type Blendshapes } from './blendshapes'

export type Params = Record<string, number>
export interface Quat { x: number, y: number, z: number, w: number }
export interface Vec3 { x: number, y: number, z: number }
export interface HeadPose { rotation: Quat, translation: Vec3 }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const remap01 = (v: number, a: number, b: number) => clamp((v - a) / (b - a), 0, 1)
const RAD = 180 / Math.PI

function mirrorName(name: string) {
  if (name.endsWith('Left')) return `${name.slice(0, -4)}Right`
  if (name.endsWith('Right')) return `${name.slice(0, -5)}Left`
  return name
}

type Read = (name: string) => number

/**
 * Rounded lips (O / U / W / SH), from mouthPucker's rise above its resting floor or a funnelled mouth.
 * Funnel counts here too because many rigs (Yumi included) bind no MouthFunnel, so roundness reaches the
 * mouth only through MouthForm's narrow end.
 */
function mouthRoundness(read: Read) {
  return Math.max(remap01(read('mouthPucker'), 0.2, 0.55), remap01(read('mouthFunnel'), 0.1, 0.3))
}

/**
 * Spread lips (E / I, teeth showing), from the upper lip raising and the corners stretching. The motion
 * generator keeps mouthSmile near 0 outside the happy style, so without this MouthForm's wide end (the
 * open, toothy shapes) never shows while talking.
 */
function mouthSpread(pair: Read) {
  return clamp(remap01(pair('mouthUpperUp'), 0.08, 0.35) + remap01(pair('mouthStretch'), 0.05, 0.3), 0, 1)
}

/** Mouth opening [0..1]: jaw plus lower lip, square-root lifted so ordinary syllables read open. */
function mouthOpening(read: Read, pair: Read) {
  const spoken = Math.sqrt(clamp(
    remap01(read('jawOpen'), 0.02, 0.32)
    + remap01(pair('mouthLowerDown'), 0.03, 0.3) * 0.8
    + remap01(pair('mouthUpperUp'), 0.15, 0.8) * 0.25
    + read('mouthFunnel') * 0.3 - read('mouthClose') * 0.5,
    0, 1,
  ))
  return Math.max(spoken, 0.45 * mouthRoundness(read) ** 2)
}

export interface FaceOptions {
  mirror?: boolean
  eyelidClosure?: number
  /** Per-parameter multiplier on the mapped value, e.g. { MouthOpen: 1.2 }. */
  gain?: Params
}

/** ARKit blendshapes -> VTubify face parameters (eyes, gaze, brows, mouth, blush). */
export function faceToParams(scores: Blendshapes, options: FaceOptions = {}): Params {
  const mirror = options.mirror ?? false
  const bs = syncEyelids(scores)
  const read: Read = (name) => {
    const v = bs[mirror ? mirrorName(name) : name]
    return v != null && Number.isFinite(v) ? clamp(v, 0, 1) : 0
  }
  const pair: Read = base => (read(`${base}Left`) + read(`${base}Right`)) / 2
  const smile = pair('mouthSmile')
  const browInnerUp = read('browInnerUp')

  const eyeOpen = (side: 'Left' | 'Right') => {
    const closed = options.eyelidClosure ?? eyelidClosureFromBlink(read(`eyeBlink${side}`))
    return 1 - closed + remap01(read(`eyeWide${side}`), 0.1, 0.6) * 0.3
  }
  const toCharacterLeft = (read('eyeLookOutLeft') + read('eyeLookInRight')) / 2
  const toCharacterRight = (read('eyeLookOutRight') + read('eyeLookInLeft')) / 2
  const brow = (side: 'Left' | 'Right') => {
    const raise = (browInnerUp + read(`browOuterUp${side}`)) / 2
    const lower = read(`browDown${side}`)
    return {
      y: clamp(raise * 1.4 - lower * 1.2, -1, 1),
      angle: clamp(browInnerUp * 1.2 - lower * 1.2, -1, 1),
      form: clamp(browInnerUp * 0.8 + read(`browOuterUp${side}`) * 0.5 - lower * 1.4, -1, 1),
    }
  }
  const bl = brow('Left'), br = brow('Right')
  const round = mouthRoundness(read)
  // A smile dipping below its recent level (happy style: rounded and closed sounds) narrows the mouth: to
  // neutral while the lips are shut, toward the O shapes as it opens.
  const dip = remap01(read('smileDip'), 0.15, 0.5)
  const open = mouthOpening(read, pair)

  const out: Params = {
    EyeOpenL: eyeOpen('Left'),
    EyeOpenR: eyeOpen('Right'),
    EyeSmileL: remap01(read('mouthSmileLeft'), 0.3, 0.9) * 0.6,
    EyeSmileR: remap01(read('mouthSmileRight'), 0.3, 0.9) * 0.6,
    GazeX: clamp((toCharacterLeft - toCharacterRight) * 1.5, -1, 1),
    GazeY: clamp((pair('eyeLookUp') - pair('eyeLookDown')) * 1.5, -1, 1),
    BrowYL: bl.y, BrowYR: br.y,
    BrowAngleL: bl.angle, BrowAngleR: br.angle,
    BrowFormL: bl.form, BrowFormR: br.form,
    MouthOpen: open,
    // Rounding scales the wide end down instead of competing with it: the happy style holds mouthSmile at
    // ~0.9, which alone saturates MouthForm, so an additive round term never reached the O shapes.
    MouthForm: clamp((smile * 1.4 + mouthSpread(pair) * 0.8) * (1 - Math.max(round, dip)) - round * 1.2 - dip * clamp(open * 1.5, 0, 1)
      - pair('mouthPress') * 0.4 - pair('browDown') * 0.3, -1, 1),
    MouthFunnel: Math.max(remap01(read('mouthFunnel'), 0.02, 0.35), round),
    Blush: remap01(smile, 0.5, 0.95),
  }
  for (const [id, g] of Object.entries(options.gain ?? {}))
    if (id in out) out[id] *= g
  return out
}

// ── head ────────────────────────────────────────────────────────────────────

const qmul = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
})
const qinv = (q: Quat): Quat => {
  const n = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w || 1
  return { x: -q.x / n, y: -q.y / n, z: -q.z / n, w: q.w / n }
}

/** Euler angles (radians) in YXZ order, as three.js `Euler.setFromQuaternion(q, 'YXZ')`. */
function eulerYXZ(q: Quat) {
  const { x, y, z, w } = q
  const m11 = 1 - 2 * (y * y + z * z), m13 = 2 * (x * z + w * y)
  const m21 = 2 * (x * y + w * z), m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x)
  const m31 = 2 * (x * z - w * y), m33 = 1 - 2 * (x * x + y * y)
  const ex = Math.asin(-clamp(m23, -1, 1))
  if (Math.abs(m23) < 0.9999999) return { x: ex, y: Math.atan2(m13, m33), z: Math.atan2(m21, m22) }
  return { x: ex, y: Math.atan2(-m31, m11), z: 0 }
}

export function mirrorPose(p: HeadPose): HeadPose {
  return {
    rotation: { x: p.rotation.x, y: -p.rotation.y, z: -p.rotation.z, w: p.rotation.w },
    translation: { x: -p.translation.x, y: p.translation.y, z: p.translation.z },
  }
}

/**
 * Head pose relative to `neutral` -> HeadYaw/Pitch/Roll (degrees, Live2D/VTubify convention: yaw > 0 turns the
 * face to screen right, pitch > 0 looks up, roll > 0 tilts clockwise) plus the body following by `bodyShare`,
 * and the head's drift from neutral in cm (MediaPipe camera space, +y up).
 */
export function headToParams(pose: HeadPose, neutral: HeadPose, gain = 1, bodyShare = 0.3) {
  const e = eulerYXZ(qmul(pose.rotation, qinv(neutral.rotation)))
  const yaw = e.y * RAD * gain
  const pitch = -e.x * RAD * gain
  const roll = -e.z * RAD * gain
  return {
    params: { HeadYaw: yaw, HeadPitch: pitch, HeadRoll: roll, BodyYaw: yaw * bodyShare, BodyPitch: pitch * bodyShare, BodyRoll: roll * bodyShare } as Params,
    offset: { x: pose.translation.x - neutral.translation.x, y: pose.translation.y - neutral.translation.y },
  }
}

// ── smoothing ───────────────────────────────────────────────────────────────

/** Per-frame exponential smoothing; `release` is used instead while a value moves back toward 0. */
export function createSmoother(alpha: number, alphaById: Params = {}, releaseById: Params = {}) {
  const cur: Params = {}
  return (target: Params): Params => {
    const out: Params = {}
    for (const [id, v] of Object.entries(target)) {
      if (!Number.isFinite(v)) continue
      const prev = cur[id] ?? v
      const releasing = Math.abs(v) < Math.abs(prev)
      const a = (releasing ? releaseById[id] : undefined) ?? alphaById[id] ?? alpha
      out[id] = cur[id] = prev + (v - prev) * a
    }
    return out
  }
}

// ── whole clip ──────────────────────────────────────────────────────────────

export interface RetargetOptions {
  mirror: boolean
  /** Head rotation multiplier (1 = as generated). */
  headGain: number
  /** Share of the head rotation the body follows. */
  bodyShare: number
  /** Brow movement around its 2 s running mean (VTuberAI's Live2D default 2.5). */
  browBoost: number
  /** Smoothing per frame at 25 FPS: face, mouth open/close, head. */
  faceAlpha: number
  mouthAlpha: number
  mouthReleaseAlpha: number
  headAlpha: number
  /** Animated blinks (the score decides when; a fixed eased curve draws it) instead of the raw scores. */
  presetBlinks: boolean
  gaze: boolean
  gain: Params
}

export const DEFAULT_RETARGET: RetargetOptions = {
  mirror: false,
  headGain: 2,
  bodyShare: 0.3,
  browBoost: 2.5,
  faceAlpha: 0.35,
  mouthAlpha: 0.8,
  mouthReleaseAlpha: 0.4,
  headAlpha: 0.5,
  presetBlinks: true,
  gaze: true,
  gain: {},
}

export interface ClipFrame { blendshapes: Blendshapes | null, pose: HeadPose | null }

/** Every frame's parameters plus head drift (cm), in time order. Stateful filters run across the clip. */
export function retargetClip(frames: ClipFrame[], fps: number, neutral: HeadPose | null, opt: RetargetOptions) {
  const dt = 1 / fps
  const shaper = createFaceShaper({ presetBlinks: opt.presetBlinks, browBoost: opt.browBoost, puckerAboveRest: true, smileBelowRest: true })
  const mouthIds = ['MouthOpen', 'MouthForm', 'MouthFunnel']
  const eyelid = opt.presetBlinks ? 1 : 0.9
  const face = createSmoother(opt.faceAlpha,
    { EyeOpenL: eyelid, EyeOpenR: eyelid, ...Object.fromEntries(mouthIds.map(id => [id, opt.mouthAlpha])) },
    Object.fromEntries(mouthIds.map(id => [id, opt.mouthReleaseAlpha])))
  // Two head stages: the rig's physics does not smooth the head (VTuberAI's `softHead`).
  const head1 = createSmoother(opt.headAlpha), head2 = createSmoother(opt.headAlpha)
  const off1 = createSmoother(opt.headAlpha), off2 = createSmoother(opt.headAlpha)
  const ref = neutral ? (opt.mirror ? mirrorPose(neutral) : neutral) : null

  let last: { params: Params, offset: { x: number, y: number } } = { params: {}, offset: { x: 0, y: 0 } }
  return frames.map((f) => {
    const params: Params = {}
    if (f.blendshapes) {
      const shaped = shaper.shape(f.blendshapes, dt)
      const p = faceToParams(shaped.blendshapes, { mirror: opt.mirror, eyelidClosure: shaped.eyelidClosure, gain: opt.gain })
      if (!opt.gaze) { delete p.GazeX; delete p.GazeY }
      Object.assign(params, face(p))
    }
    let offset = last.offset
    if (f.pose) {
      const pose = opt.mirror ? mirrorPose(f.pose) : f.pose
      const h = headToParams(pose, ref ?? pose, opt.headGain, opt.bodyShare)
      for (const id of ['HeadYaw', 'HeadPitch', 'HeadRoll', 'BodyYaw', 'BodyPitch', 'BodyRoll'])
        if (id in opt.gain) h.params[id] *= opt.gain[id]
      Object.assign(params, head2(head1(h.params)))
      const o = off2(off1(h.offset))
      offset = { x: o.x, y: o.y }
    }
    // A frame without a face holds the previous pose.
    last = { params: { ...last.params, ...params }, offset }
    return { params: last.params, offset }
  })
}
