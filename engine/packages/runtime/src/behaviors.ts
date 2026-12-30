/** Built-in behaviours layered on top of input parameters every frame. */
interface Host {
  parameterIndex(id: string): number;
}

export interface BehaviorOptions {
  /** Random blinks every 3–6 s. Multiplies EyeOpen; works with tracking too, off by default when tracking. */
  autoBlink: boolean;
  /** Breath oscillation (0…1, ~3.5 s period). */
  breath: boolean;
  /** Slight slow head/body sway, for when tracking is off. */
  idleSway: boolean;
  /** Arms and upper body: subtle idling, bigger movement while talking (also with tracking). */
  bodyMotion: boolean;
  /** Animal ears (models with EarFlickL/R): quick flicks in bursts while an expression sets EarWiggle (a happy cat),
   * a rare idle twitch of one ear, a slight perk while talking. On unless false. */
  earMotion?: boolean;
}

/** Tuning of the animal-ear behaviour (EarFlick 0…1 per ear, EarFold −1…1; user 2026-11-27: "when a cat is happy it
 * moves its ear quickly"). */
export const EAR_MOTION = {
  /** One flick: out in `outShare` of `flickS`, back in the rest. */
  flickS: 0.2,
  outShare: 0.3,
  /** A burst while EarWiggle > 0: 2–3 flicks `gapS` apart; the next burst `pauseS` later (shorter at full wiggle). */
  gapS: 0.24,
  pauseS: [0.9, 2.2] as [number, number],
  /** The second ear follows by this much; this share of bursts flick one ear only. */
  lagS: [0.04, 0.1] as [number, number],
  oneEar: 0.3,
  /** Idle: one ear twitches every 7–14 s at this strength (no expression needed). */
  idleS: [7, 14] as [number, number],
  idleAmp: 0.45,
  /** Ears perk (EarFold −) by this much while talking. */
  talkPerk: 0.25,
};

/** Tuning of the body motion (arm units are ArmUpper ±10, BodyY ±1, body angles ±10). */
export const BODY_MOTION = {
  /** MouthOpen above this counts as speech; talking holds this long after the mouth last opened. */
  talkThreshold: 0.12,
  holdS: 0.5,
  attackS: 0.25,
  releaseS: 0.9,
  /** Idle: arms drift ±armIdle, the body bobs ±bobIdle with the breath. */
  armIdle: 1.2,
  bobIdle: 0.18,
  /** Talking: extra arm gesture, bob on stressed syllables, sway on top of tracking. */
  armTalk: 2.6,
  bobTalk: 0.35,
  accentBob: 1.1,
  swayTalk: { BodyYaw: 2.5, BodyRoll: 1.6, BodyPitch: 1 },
  /** While talking, tracked body angles are amplified by 1 + trackGain·talk. */
  trackGain: 0.6,
  /** Arms hang under gravity: they counter-rotate by this share of the body roll (ArmUpper per BodyRoll),
   * through a lagging spring (frequency Hz, damping ratio) so they swing a little after the body. */
  armFollowRoll: 0.8,
  armFollowYaw: 0.25,
  springHz: 1.6,
  springDamping: 0.45,
  shoulderAccent: 0.35,
  /** Body inputs (tracking) pass two one-pole low-passes of this time constant each (s) before they are
   * amplified, so camera jitter doesn't show (critically damped: no overshoot). */
  smoothS: 0.09,
  /** A faint breeze on the front hair (after physics), more while talking: the tips never freeze. */
  breeze: { HairFrontTip: 0.14, HairFrontSway: 0.05 },
};

export class Behaviors {
  options: BehaviorOptions = { autoBlink: true, breath: true, idleSway: true, bodyMotion: true };
  /** 0 idle … 1 talking (smoothed, from MouthOpen — tracking or microphone). */
  talk = 0;
  private idx: Record<string, number> = {};
  private nextBlink = 2;
  private blinkStart = -1;
  private lastSpeech = -1e9;
  private mouthSlow = 0;
  private accent = 0;
  private arms = { L: { x: 0, v: 0 }, R: { x: 0, v: 0 } };
  private smooth: Record<string, [number, number]> = {};
  /** Animal ears: flick start times (s) and strengths per ear, the next burst / idle twitch time. */
  private flicks: Record<'L' | 'R', [number, number][]> = { L: [], R: [] };
  private nextBurst = 0;
  private nextTwitch = 8;

  attach(host: Host) {
    for (const id of ['EyeOpenL', 'EyeOpenR', 'Breath', 'HeadYaw', 'HeadRoll', 'HeadPitch', 'BodyYaw', 'BodyRoll', 'BodyPitch', 'BodyY',
      'ArmUpperL', 'ArmUpperR', 'Shoulder', 'MouthOpen', 'HairFrontTip', 'HairFrontSway', 'EarWiggle', 'EarFlickL',
      'EarFlickR', 'EarFoldL', 'EarFoldR'])
      this.idx[id] = host.parameterIndex(id);
  }

  apply(values: Float32Array, time: number, dt: number) {
    const o = this.options;
    const set = (id: string, fn: (v: number) => number) => {
      const i = this.idx[id];
      if (i >= 0) values[i] = fn(values[i]);
    };
    const get = (id: string) => (this.idx[id] >= 0 ? values[this.idx[id]] : 0);
    if (o.autoBlink) {
      if (this.blinkStart < 0 && time >= this.nextBlink) this.blinkStart = time;
      if (this.blinkStart >= 0) {
        const t = (time - this.blinkStart) / 0.16; // close+open in ~160 ms
        const k = t >= 1 ? 1 : Math.abs(1 - 2 * t); // 1 → 0 → 1
        set('EyeOpenL', (v) => v * k);
        set('EyeOpenR', (v) => v * k);
        if (t >= 1) {
          this.blinkStart = -1;
          this.nextBlink = time + 3 + Math.random() * 3;
        }
      }
    }
    const breath = 0.5 + 0.5 * Math.sin((time * 2 * Math.PI) / 3.5);
    if (o.breath) set('Breath', (v) => Math.max(v, breath));
    if (o.idleSway) {
      set('HeadYaw', (v) => v + 3 * Math.sin(time * 0.53) + 1.5 * Math.sin(time * 1.31));
      set('HeadRoll', (v) => v + 2 * Math.sin(time * 0.71 + 1));
      set('HeadPitch', (v) => v + 1.5 * Math.sin(time * 0.37 + 2));
      set('BodyYaw', (v) => v + 2.5 * Math.sin(time * 0.41));
      set('BodyRoll', (v) => v + 1.8 * Math.sin(time * 0.6 + 0.5));
    }
    if (o.bodyMotion) this.body(values, time, dt, set, get);
    if (o.earMotion !== false && (this.idx.EarFlickL >= 0 || this.idx.EarFlickR >= 0)) this.ears(time, set, get);
  }

  /** Animal-ear flicks (EAR_MOTION): bursts while EarWiggle is set, a rare idle twitch otherwise. */
  private ears(time: number, set: (id: string, fn: (v: number) => number) => void, get: (id: string) => number) {
    const c = EAR_MOTION;
    const rnd = (r: [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
    const wiggle = Math.min(Math.max(get('EarWiggle'), 0), 1);
    if (wiggle > 0.05) {
      if (time >= this.nextBurst) {
        const n = Math.random() < 0.5 ? 2 : 3;
        const lag = rnd(c.lagS);
        const one = Math.random() < c.oneEar ? (Math.random() < 0.5 ? 'L' : 'R') : null;
        for (let i = 0; i < n; i++) {
          if (one !== 'R') this.flicks.L.push([time + i * c.gapS, wiggle]);
          if (one !== 'L') this.flicks.R.push([time + i * c.gapS + (one ? 0 : lag), wiggle]);
        }
        this.nextBurst = time + n * c.gapS + rnd(c.pauseS) * (1.4 - 0.6 * wiggle);
        this.nextTwitch = time + rnd(c.idleS);
      }
    } else {
      this.nextBurst = Math.min(this.nextBurst, time + 0.15); // an expression switched on flicks at once
      if (time >= this.nextTwitch) {
        this.flicks[Math.random() < 0.5 ? 'L' : 'R'].push([time, c.idleAmp]);
        this.nextTwitch = time + rnd(c.idleS);
      }
    }
    for (const s of ['L', 'R'] as const) {
      const q = (this.flicks[s] = this.flicks[s].filter(([t0]) => time - t0 < c.flickS));
      let v = 0;
      for (const [t0, amp] of q) {
        const x = (time - t0) / c.flickS;
        if (x < 0) continue;
        const k = x < c.outShare ? x / c.outShare : 1 - (x - c.outShare) / (1 - c.outShare);
        v = Math.max(v, amp * k * k * (3 - 2 * k));
      }
      set(`EarFlick${s}`, (u) => Math.max(u, v));
    }
  }

  /** After physics (outputs overwrite their parameters): small additive motion on physics outputs. */
  afterPhysics(values: Float32Array, time: number) {
    if (this.options.earMotion !== false)  // the ears perk a little while talking (EarFold is a physics output)
      for (const id of ['EarFoldL', 'EarFoldR']) if (this.idx[id] >= 0) values[this.idx[id]] -= EAR_MOTION.talkPerk * this.talk;
    if (!this.options.bodyMotion) return;
    const b = BODY_MOTION.breeze;
    const gain = 1 + 0.8 * this.talk;
    const tip = this.idx.HairFrontTip, sway = this.idx.HairFrontSway;
    // incommensurate sines: an irregular, never-repeating flutter
    if (tip >= 0) values[tip] += gain * b.HairFrontTip * (0.6 * Math.sin(time * 1.7) + 0.3 * Math.sin(time * 2.9 + 1.1) + 0.1 * Math.sin(time * 5.3 + 0.4));
    if (sway >= 0) values[sway] += gain * b.HairFrontSway * Math.sin(time * 0.9 + 2);
  }

  /** Two states blended by `talk`: idling (arms drift, breathing bob) and talking (gestures, a bob on
   * stressed syllables, tracked body movement amplified). Arms follow the body through a spring. */
  private body(values: Float32Array, time: number, dt: number, set: (id: string, fn: (v: number) => number) => void, get: (id: string) => number) {
    const c = BODY_MOTION;
    const h = Math.min(Math.max(dt, 0), 0.1);
    const mouth = get('MouthOpen');
    if (mouth > c.talkThreshold) this.lastSpeech = time;
    const speaking = time - this.lastSpeech < c.holdS ? 1 : 0;
    this.talk += (speaking - this.talk) * (1 - Math.exp(-h / (speaking > this.talk ? c.attackS : c.releaseS)));
    // syllable accents: the mouth opening faster than its slow average
    this.mouthSlow += (mouth - this.mouthSlow) * (1 - Math.exp(-h / 0.35));
    const acc = Math.max(0, mouth - this.mouthSlow - 0.05);
    this.accent += (acc - this.accent) * (1 - Math.exp(-h / (acc > this.accent ? 0.06 : 0.25)));
    const k = this.talk;

    for (const id of ['BodyYaw', 'BodyRoll', 'BodyPitch', 'BodyY']) {
      const i = this.idx[id];
      if (i < 0) continue;
      const s = (this.smooth[id] ??= [values[i], values[i]]);
      const a = 1 - Math.exp(-h / c.smoothS);
      s[0] += (values[i] - s[0]) * a;
      s[1] += (s[0] - s[1]) * a;
      values[i] = s[1];
    }
    for (const [id, a] of Object.entries(c.swayTalk) as [string, number][]) {
      const ph = { BodyYaw: 0, BodyRoll: 1.3, BodyPitch: 2.4 }[id] ?? 0;
      const f = { BodyYaw: 0.9, BodyRoll: 1.15, BodyPitch: 1.7 }[id] ?? 1;
      set(id, (v) => v * (1 + c.trackGain * k) + k * a * (0.65 * Math.sin(time * f + ph) + 0.35 * Math.sin(time * f * 2.3 + ph * 2)));
    }
    const breath = Math.sin((time * 2 * Math.PI) / 3.5);
    set('BodyY', (v) => v + c.bobIdle * breath * (1 - k) + k * (c.bobTalk * Math.sin(time * 4.1) + c.accentBob * this.accent));
    set('Shoulder', (v) => v + c.shoulderAccent * k * this.accent * 2);

    // arms: idle drift + talking gesture (each side its own phase) + counter-rotation against the body
    // roll and turn, through a damped spring so they lag and settle
    const roll = get('BodyRoll');
    const yaw = get('BodyYaw');
    const w0 = 2 * Math.PI * c.springHz;
    for (const [s, sign, ph] of [['L', 1, 0.3], ['R', -1, 2.1]] as const) {
      const drift = (1 - k) * c.armIdle * Math.sin(time * 1.3 + ph) + k * c.armTalk * (0.6 * Math.sin(time * 2.2 + ph) + 0.4 * Math.sin(time * 3.7 + 2 * ph));
      const target = drift + sign * c.armFollowRoll * roll + c.armFollowYaw * Math.abs(yaw) * (sign * yaw > 0 ? 1 : -0.5) + 2 * k * this.accent;
      const st = this.arms[s];
      if (h > 0) {
        st.v += (w0 * w0 * (target - st.x) - 2 * c.springDamping * w0 * st.v) * h;
        st.x += st.v * h;
      }
      set(`ArmUpper${s}`, (v) => v + st.x);
    }
  }
}
