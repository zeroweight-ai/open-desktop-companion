/**
 * Signal-level policies on ARKit blendshapes, shared by every avatar retarget
 * (`three/face-to-vrm`, `live2d/face-to-live2d`).
 */

/** ARKit blendshape scores by category name, each in `[0..1]`. */
export type Blendshapes = Record<string, number>

/** Left/right eyelid pairs that {@link syncEyelids} locks together. */
const EYELID_PAIRS = [
  ['eyeBlinkLeft', 'eyeBlinkRight'],
  ['eyeWideLeft', 'eyeWideRight'],
] as const

/**
 * Makes both eyelids move together, at the level of whichever moved more.
 *
 * Use when:
 * - Rendering generated or tracked motion where the two lids disagree. Face
 *   Landmarker scores each eye on its own, so a head turn, a squint or plain
 *   noise reads as a half-wink, and the style references carry that asymmetry
 *   into the generated motion. Real blinks are bilateral.
 *
 * Expects:
 * - ARKit names. Missing or non-finite scores count as `0`.
 *
 * Returns:
 * - A copy where each pair (`eyeBlink*`, `eyeWide*`) holds the larger of its two
 *   scores on both sides. Deliberate winks are lost; pass the original scores
 *   where those matter.
 */
export function syncEyelids(blendshapes: Blendshapes): Blendshapes {
  const out = { ...blendshapes }
  for (const [left, right] of EYELID_PAIRS) {
    const score = (name: string) => {
      const value = blendshapes[name]
      return value != null && Number.isFinite(value) ? value : 0
    }
    const level = Math.max(score(left), score(right))
    out[left] = level
    out[right] = level
  }
  return out
}

/**
 * How closed an eyelid is, in `[0..1]`, from its `eyeBlink*` score.
 *
 * Face Landmarker rests `eyeBlink` at ~0.1-0.15 and rarely reports a full 1.0
 * for a closed eye, so closure starts above the rest level and is complete by
 * ~0.65. Shared by every retarget so "closed" means the same on every avatar.
 */
export function eyelidClosureFromBlink(score: number): number {
  return Math.min(1, Math.max(0, (score - 0.2) / (0.65 - 0.2)))
}

export interface FaceShaperOptions {
  /**
   * Replace the scored eyelids with an animated blink: the score only decides
   * *when* a blink happens, and a fixed, eased close-hold-open curve draws it.
   * When the score keeps the eyes shut (or half shut) after a blink, the lids
   * hold that level until it lets go. `false` passes the eyelids through as scored.
   *
   * @default true
   */
  presetBlinks?: boolean
  /**
   * Multiplier on brow movement around its slow running mean. Neutral and happy
   * styles keep the brows nearly still (the variation is a few hundredths), so
   * the motion is scaled up while the brow's overall level, which carries the
   * emotion (angry, surprised), stays put. `1` leaves brows as scored.
   *
   * @default 1
   */
  browBoost?: number
  /**
   * Report `mouthPucker` as its rise above a resting floor, so it only fires on
   * rounded sounds (oh / oo / w). The style reference sets how pursed the lips
   * rest: the motion generator holds pucker at ~0.47 between words with the
   * angry style and ~0.09 with neutral, while O/U vowels peak 0.5-1.0. The floor
   * drops to any lower value at once and rises with a 3 s time constant, slower
   * than a run of rounded words.
   *
   * @default false
   */
  puckerAboveRest?: boolean
  /**
   * Add `smileDip`: how far the mouth corners fall below their recent smiling level. The happy style holds
   * mouthSmile at ~0.8-0.9 and makes no pucker at all; its rounded and closed sounds show only as short
   * dips in the smile. The ceiling rises to any higher value at once and falls with a 3 s time constant,
   * so a steady smile reads 0 and only the dips register. Outside a smile it stays near 0.
   *
   * @default false
   */
  smileBelowRest?: boolean
}

/** The face after shaping: blendshapes for the retarget, plus the eyelid closure to show, if animated. */
export interface ShapedFace {
  blendshapes: Blendshapes
  /**
   * Both eyelids' closure in `[0..1]` (0 open, 1 shut), set when blinks are
   * animated. Retargets use it in place of `eyeBlink*`.
   */
  eyelidClosure?: number
}

/**
 * The preset blink, in seconds. Real blinks close fast and open about twice as
 * slowly (~0.1 s down, ~0.2 s up, ~0.3 s in all). At 25 FPS the close is two
 * frames, the hold one, and the open four.
 */
const BLINK = { close: 0.08, hold: 0.04, open: 0.18 }
/** A blink starts when the score rises this far above the lid's resting level... */
const BLINK_ON = 0.12
/** ...and actually reaches a closed-looking score, so a lid drifting at its rest never triggers one. */
const BLINK_MIN_SCORE = 0.3
/**
 * At the end of the hold, a score still this far above the rest means the eyes
 * are meant to stay shut (or half shut): the lids then follow it instead of
 * reopening, until it falls back within {@link BLINK_ON} of the rest.
 */
const BLINK_SUSTAIN = 0.25
/** How far back the resting level looks: longer than a blink, shorter than a mood change. */
const BLINK_REST_SECONDS = 0.6
/** Smoothing of the resting level and of a held closure: removes tracking jitter, keeps intent. */
const LID_SMOOTH_SECONDS = 0.12
/** Time constant of the brow's running mean. */
const BROW_MEAN_SECONDS = 2
/** Rise time of the pucker's resting floor (see `puckerAboveRest`). */
const PUCKER_REST_SECONDS = 3
/** Fall time of the smile's ceiling (see `smileBelowRest`). */
const SMILE_REST_SECONDS = 3
const BROWS = ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'browDownLeft', 'browDownRight'] as const
const WIDE = ['eyeWideLeft', 'eyeWideRight'] as const

/** Hermite ease: zero velocity at both ends, so the lid neither snaps nor bounces. */
const smoothstep = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}

type BlinkPhase = 'open' | 'closing' | 'closed' | 'opening'

/**
 * Creates a stateful shaper that animates blinks and livens up the brows.
 *
 * Use when:
 * - Rendering generated motion frame by frame, offline or live, before the
 *   blendshapes are mapped onto an avatar.
 *
 * Expects:
 * - To be called once per frame, in time order, with the real frame interval.
 *
 * Returns:
 * - `shape(blendshapes, dt)`. With `presetBlinks`, both lids (synced to the
 *   larger score) run a small state machine:
 *   - **open**: the lids sit at the smoothed resting level, so a sad,
 *     half-lidded face keeps its droop without the score's frame-to-frame jitter;
 *   - **closing** / **opening**: the preset curve, eased from wherever the lid is;
 *   - **closed**: shut for the preset hold, then the lids follow the score
 *     (smoothed) for as long as it stays above the trigger level, so eyes held
 *     closed stay closed and a long squint stays a squint.
 *   `eyeWide*` is smoothed the same way. Each brow shape is spread around its 2 s
 *   running mean by `browBoost`. With `puckerAboveRest`, `mouthPucker` becomes
 *   its rise above a slow resting floor.
 */
export function createFaceShaper(options?: FaceShaperOptions) {
  const presetBlinks = options?.presetBlinks ?? true
  const browBoost = options?.browBoost ?? 1
  const puckerAboveRest = options?.puckerAboveRest ?? false
  let puckerRest: number | undefined
  const smileBelowRest = options?.smileBelowRest ?? false
  let smileRest: number | undefined

  let time = 0
  const restSamples: { t: number, value: number }[] = []
  let rest: number | undefined
  let phase: BlinkPhase = 'open'
  /** Set once the score is back near the rest; a blink's slow tail must not start another. */
  let armed = true
  let phaseStart = 0
  /** Closure when the current phase began, so every transition starts where the lid is. */
  let fromClosure = 0
  let closure = 0
  let heldClosure = 1
  const wide: Record<string, number> = {}
  const browMean: Record<string, number> = {}

  const score = (blendshapes: Blendshapes, name: string) => {
    const value = blendshapes[name]
    return value != null && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  }

  function enter(next: BlinkPhase) {
    phase = next
    phaseStart = time
    fromClosure = closure
  }

  function stepBlink(blink: number, dt: number) {
    const k = 1 - Math.exp(-dt / LID_SMOOTH_SECONDS)
    const elapsed = time - phaseStart

    // The resting level learns everywhere but inside the preset close and hold,
    // so a blink is not mistaken for the rest, while a face that settles into
    // a droop (sad) or keeps its eyes shut becomes the new rest within ~0.6 s.
    const inPreset = phase === 'closing' || (phase === 'closed' && elapsed < BLINK.hold)
    if (!inPreset || rest == null) {
      restSamples.push({ t: time, value: blink })
      while (restSamples.length > 1 && restSamples[0]!.t < time - BLINK_REST_SECONDS)
        restSamples.shift()
      const floor = Math.min(...restSamples.map(sample => sample.value))
      rest = rest == null ? floor : rest + (floor - rest) * k
    }
    const restClosure = eyelidClosureFromBlink(rest)
    if (blink - rest < BLINK_ON / 2)
      armed = true
    const triggered = armed && blink - rest > BLINK_ON && blink >= BLINK_MIN_SCORE
    if (triggered)
      armed = false

    switch (phase) {
      case 'open':
        closure += (restClosure - closure) * k
        if (triggered)
          enter('closing')
        break
      case 'closing':
        closure = fromClosure + (1 - fromClosure) * smoothstep(elapsed / BLINK.close)
        if (elapsed >= BLINK.close) {
          closure = 1
          heldClosure = 1
          enter('closed')
        }
        break
      case 'closed': {
        // Shut for the preset hold. An ordinary blink then reopens on the preset
        // curve. If the score is still clearly closed, the eyes are meant to stay
        // shut: the lids follow it (a lid kept fully shut stays shut, one kept half
        // shut eases to half) until it relaxes, and then the preset opening takes
        // over. For a long closure the rest has caught up by then, so the lids stay put.
        if (elapsed >= BLINK.hold) {
          const sustained = blink - rest > (elapsed - BLINK.hold < dt ? BLINK_SUSTAIN : BLINK_ON)
          if (!sustained) {
            enter('opening')
          }
          else {
            heldClosure += (Math.max(restClosure, eyelidClosureFromBlink(blink)) - heldClosure) * k
            closure = heldClosure
          }
        }
        break
      }
      case 'opening':
        closure = restClosure + (fromClosure - restClosure) * (1 - smoothstep(elapsed / BLINK.open))
        if (triggered)
          enter('closing')
        else if (elapsed >= BLINK.open)
          enter('open')
        break
    }
    return closure
  }

  function shape(blendshapes: Blendshapes, dt: number): ShapedFace {
    dt = Math.max(0, dt)
    time += dt
    const out = { ...blendshapes }
    let eyelidClosure: number | undefined

    if (presetBlinks) {
      eyelidClosure = stepBlink(Math.max(score(blendshapes, 'eyeBlinkLeft'), score(blendshapes, 'eyeBlinkRight')), dt)
      const k = 1 - Math.exp(-dt / LID_SMOOTH_SECONDS)
      const level = Math.max(score(blendshapes, WIDE[0]), score(blendshapes, WIDE[1]))
      for (const name of WIDE) {
        wide[name] = wide[name] == null ? level : wide[name]! + (level - wide[name]!) * k
        out[name] = wide[name]!
      }
    }

    if (browBoost !== 1) {
      const k = 1 - Math.exp(-dt / BROW_MEAN_SECONDS)
      for (const name of BROWS) {
        const value = score(blendshapes, name)
        const mean = browMean[name] = browMean[name] == null ? value : browMean[name]! + (value - browMean[name]!) * k
        out[name] = Math.min(1, Math.max(0, mean + (value - mean) * browBoost))
      }
    }

    if (puckerAboveRest) {
      const value = score(blendshapes, 'mouthPucker')
      const k = 1 - Math.exp(-dt / PUCKER_REST_SECONDS)
      puckerRest = puckerRest == null || value < puckerRest ? value : puckerRest + (value - puckerRest) * k
      out.mouthPucker = value - puckerRest
    }

    if (smileBelowRest) {
      const value = (score(blendshapes, 'mouthSmileLeft') + score(blendshapes, 'mouthSmileRight')) / 2
      const k = 1 - Math.exp(-dt / SMILE_REST_SECONDS)
      smileRest = smileRest == null || value > smileRest ? value : smileRest + (value - smileRest) * k
      out.smileDip = smileRest - value
    }

    return { blendshapes: out, eyelidClosure }
  }

  return { shape }
}
