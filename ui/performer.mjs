import { idleFor } from "./idles.mjs";
import {
  HeadMotion,
  course,
  durations,
  gloomy,
  moods,
  reaction,
} from "./reactions.mjs";

// Decides how the character moves in each frame. Speech follows the motion
// model, everything else is improvised here. The result is rig parameters plus
// a `root` that moves the whole body, which the rig itself cannot do: its waist
// is fixed, so without it only the upper body would ever travel.

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const mix = (dt, seconds) => 1 - Math.exp(-dt / seconds);
// Reaches the limit gradually, so large movements slow down instead of stopping.
const soft = (v, limit) => limit * Math.tanh(v / limit);

// Smooth noise never repeats visibly the way layered sine waves do.
function hash(n) {
  const v = Math.sin(n * 91.7 + 47.3) * 24634.6345;
  return 2 * (v - Math.floor(v)) - 1;
}
function layer(t) {
  const i = Math.floor(t),
    f = t - i,
    k = f * f * (3 - 2 * f);
  return hash(i) * (1 - k) + hash(i + 1) * k;
}
const noise = (t, seed) =>
  0.7 * layer(t + 31.7 * seed) + 0.3 * layer(2.3 * t + 11.3 * seed);

class Spring {
  value = 0;
  speed = 0;
  constructor(stiffness, damping) {
    this.stiffness = stiffness;
    this.damping = damping;
  }
  step(dt, target) {
    const steps = Math.ceil(dt / 0.008);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.speed +=
        ((target - this.value) * this.stiffness - this.speed * this.damping) *
        h;
      this.value += this.speed * h;
    }
    return this.value;
  }
}

// The motion model reports centimeters from an average person's seat. Remove
// whatever offset lasts, so a long reply cannot carry the body away from center.
export const calibrationSeconds = 3;
const reach = { x: 0.07, up: 0.03, down: 0.035 };

export class Performer {
  time = 0;
  speech = 0; // 0 idle … 1 following the motion model
  talk = 0; // the same for speech that has no generated motion yet
  attention = 0; // listening
  thought = 0;
  head = new HeadMotion();
  root = {
    x: new Spring(42, 10.5),
    y: new Spring(60, 13),
    zoom: new Spring(30, 10),
    lean: new Spring(36, 9.5),
  };
  eyes = { x: new Spring(520, 42), y: new Spring(520, 42) };
  gaze = { x: new Spring(30, 9), y: new Spring(30, 9) };
  body = { yaw: new Spring(26, 8), roll: new Spring(26, 8) };
  look = { x: 0, y: 0, until: 0 };
  stance = { x: 0, until: 3 };
  blink = { start: -1, next: 1.5 };
  moods = {};
  leftover = {};
  nextGesture = 5;

  clock = 0; // Runs at the idle style's pace, so changing pace never jumps.
  rock = 0;

  constructor({ random = Math.random, calm = false, idle } = {}) {
    this.random = random;
    this.setIdle(idle);
    this.tone = { ...this.idle.tone };
    this.calm = calm; // The system asks for reduced motion.
  }
  setIdle(id) {
    this.idle = idleFor(id);
    // Replace any wait the last style chose.
    this.nextGesture = Math.min(
      this.nextGesture,
      this.time + this.idle.every[1],
    );
    this.stance.until = Math.min(this.stance.until, this.time + 3);
  }
  between(low, high) {
    return low + this.random() * (high - low);
  }
  react({ emotion, action, strength = 1 }) {
    this.mood =
      moods[emotion] && emotion !== "neutral" && strength
        ? { name: emotion, strength, start: this.time, spoke: this.time }
        : null;
    if (!strength) this.after = null;
    else if (course[this.mood?.name]?.lingers) {
      const { lingers, as = emotion } = course[emotion];
      this.after = { name: as, strength, start: this.time, lingers };
    }
    if (durations[action]) this.perform(action, strength);
  }
  // A serious feeling that stays until the character lets go of it.
  hold(feeling) {
    this.held = moods[feeling?.emotion] && feeling.strength ? feeling : null;
  }
  // The feeling left on the face between replies, softer than while it is told.
  resting() {
    if (this.held)
      return { name: this.held.emotion, level: 0.9 * this.held.strength };
    const { after } = this;
    if (!after) return;
    // Full for the first half, then it fades too slowly to notice.
    const left = 1 - (this.time - after.start) / after.lingers;
    if (left <= 0) return void (this.after = null);
    return {
      name: after.name,
      // Frowns are subtler than smiles, so they keep more of their strength.
      level:
        (gloomy.includes(after.name) ? 0.9 : 0.6) *
        after.strength *
        Math.min(1, 2 * left),
    };
  }
  perform(action, strength = 1, idle = false) {
    // Let the pose an interrupted gesture reached fade instead of vanishing.
    for (const [key, value] of Object.entries(this.last || {}))
      this.leftover[key] = value;
    this.gesture = {
      action,
      strength,
      idle,
      start: this.time,
      side: this.random() < 0.5 ? -1 : 1,
    };
  }

  step(dt, { motion, mouth = 0, lips, listening, thinking }) {
    const t = (this.time += dt);
    const { idle, tone } = this;
    for (const [key, value] of Object.entries(idle.tone))
      tone[key] += (value - tone[key]) * mix(dt, 0.8);
    const w = (this.clock += dt * tone.pace);
    this.rock += (2 * Math.PI * dt) / idle.period;
    const talking = !!motion || mouth > 0.02;
    const quiet = !talking;
    const toward = (key, on, rise, fall) =>
      (this[key] += ((on ? 1 : 0) - this[key]) * mix(dt, on ? rise : fall));
    toward("speech", motion, 0.12, 0.4);
    toward("talk", !motion && mouth > 0.02, 0.2, 0.4);
    toward("attention", listening && quiet, 0.5, 0.5);
    toward("thought", thinking && quiet, 0.45, 0.4);
    const rest = 1 - this.speech;

    const out = {};
    const add = (key, value) => (out[key] = (out[key] || 0) + value);
    const { emotion, energy, bounce } = this.feel(dt, talking);
    this.improvise(dt, quiet, listening, thinking);

    // How much of the idle style shows. Speech, moods and attention cover it.
    const mooded = Math.min(
      1,
      Object.values(this.moods).reduce((sum, v) => sum + v, 0),
    );
    // Nobody smiles by habit while they are down.
    const cheer = Math.max(
      0,
      1 - 2 * gloomy.reduce((sum, name) => sum + (this.moods[name] || 0), 0),
    );
    const poise =
      rest *
      (1 - this.talk) *
      (1 - 0.6 * this.attention) *
      (1 - this.thought) *
      (1 - mooded);

    /* Speech, measured from a center that keeps correcting itself */
    let drift = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
    if (motion) {
      const p = motion.params;
      const pose = {
        x: motion.offset.x,
        y: motion.offset.y,
        yaw: p.HeadYaw || 0,
        pitch: p.HeadPitch || 0,
        roll: p.HeadRoll || 0,
      };
      this.center ??= { ...pose };
      for (const key of Object.keys(pose)) {
        this.center[key] +=
          (pose[key] - this.center[key]) * mix(dt, calibrationSeconds);
        drift[key] = pose[key] - this.center[key];
      }
      this.drift = drift;
      this.face = p;
    } else {
      // Hold the last pose while its weight fades, then start fresh.
      if (this.drift) drift = this.drift;
      if (this.speech < 0.02) this.center = this.drift = this.face = null;
    }

    /* Head: eyes lead, the head follows, the body comes last */
    const still = this.calm ? 0.35 : 1;
    const roam =
      still *
      (rest * tone.roam * (1 - 0.35 * this.attention) + 0.25 * this.speech);
    const swing = still * poise * tone.swing * Math.sin(this.rock);
    const gazeX = this.gaze.x.step(dt, this.look.x),
      gazeY = this.gaze.y.step(dt, this.look.y);
    const eyeX = this.eyes.x.step(dt, this.look.x),
      eyeY = this.eyes.y.step(dt, this.look.y);
    const speaking = energy * this.speech;
    const chat = this.talk * energy * still;
    const head = {
      HeadYaw:
        drift.yaw * speaking +
        roam * (13 * gazeX + 6 * noise(0.33 * w, 1)) +
        5 * chat * noise(0.9 * t, 11),
      HeadPitch:
        drift.pitch * speaking +
        roam * (8 * gazeY + 3 * noise(0.41 * w, 2)) +
        chat * (3 * noise(1.3 * t, 12) - 4 * mouth) +
        2 * this.attention +
        5 * this.thought,
      HeadRoll:
        drift.roll * speaking +
        roam * (6.5 * noise(0.27 * w, 3) - 4 * gazeX * gazeY) +
        3.5 * swing +
        5 * chat * noise(0.7 * t, 13) +
        4 * this.attention * noise(0.12 * t, 21) +
        7 * this.thought * (noise(0.1 * t, 22) > 0 ? 1 : -1),
    };

    /* Whole body */
    const sway = {
      x:
        soft(0.045 * drift.x * energy, reach.x) * this.speech +
        rest *
          still *
          (this.stance.x + 0.008 * tone.drift * noise(0.2 * w, 4)) +
        0.016 * swing +
        0.02 * chat * noise(0.6 * t, 14),
      y:
        (drift.y > 0
          ? soft(0.035 * drift.y * energy, reach.up)
          : soft(0.035 * drift.y * energy, reach.down)) * this.speech,
      zoom:
        0.014 * speaking * still * noise(0.45 * t, 15) +
        rest * still * 0.004 * noise(0.16 * t, 5) +
        0.022 * this.attention,
      lean: 0,
    };
    if (bounce && talking && !this.calm)
      sway.y += 0.012 * bounce * Math.abs(Math.sin(5.4 * t));

    if (tone.bob > 0.01 && !this.calm)
      sway.y +=
        0.014 *
        poise *
        tone.bob *
        clamp(1.6 * noise(0.22 * t, 9) + 0.2, 0, 1) *
        Math.abs(Math.sin(5 * t));

    /* Gestures and mood sit on top */
    for (const [key, value] of Object.entries(this.posture(dt)))
      add(key, value * poise);
    for (const [key, value] of Object.entries(emotion)) add(key, value);
    const active = this.gesture;
    const elapsed = active ? 1000 * (t - active.start) : 0;
    const offsets =
      active &&
      reaction(
        active,
        elapsed,
        active.strength * (this.calm ? 0.6 : 1),
        active.side,
      );
    if (active && !offsets) this.gesture = null;
    // Growing suits a reply, but between replies it looks like a camera zoom.
    if (active?.idle && offsets?.zoom) offsets.zoom *= 0.15;
    for (const key of Object.keys(this.leftover)) {
      this.leftover[key] *= Math.exp(-dt / 0.12);
      add(key, this.leftover[key]);
    }
    this.last = offsets && { ...offsets };
    const shaking = active?.action === "shake" && offsets;
    for (const [key, value] of Object.entries(offsets || {}))
      if (!shaking || key !== "HeadYaw") add(key, value);

    this.head.step(dt, head, elapsed, shaking ? offsets.HeadYaw : undefined);
    const { HeadYaw, HeadPitch, HeadRoll } = this.head.angles;
    const root = {};
    for (const key of Object.keys(this.root)) {
      root[key] = this.root[key].step(dt, sway[key]) + (out[key] || 0);
      delete out[key];
    }
    // Shoulders tip toward the side the weight moves to.
    root.lean += 38 * this.root.x.value;
    root.x = clamp(root.x, -0.09, 0.09);
    root.y = clamp(root.y, -0.05, 0.034);
    root.zoom = 1 + clamp(root.zoom, -0.05, 0.08);
    root.lean = clamp(root.lean, -4, 4);

    add("HeadYaw", HeadYaw);
    add("HeadPitch", HeadPitch);
    add("HeadRoll", HeadRoll);
    add(
      "BodyYaw",
      this.body.yaw.step(dt, 0.34 * HeadYaw + 2 * roam * noise(0.17 * w, 6)),
    );
    add(
      "BodyRoll",
      this.body.roll.step(dt, 0.3 * HeadRoll + 1.5 * roam * noise(0.21 * w, 7)),
    );
    add("BodyPitch", 0.28 * HeadPitch);

    /* Face */
    const generated = this.face || {};
    // Emotion may shape the lips fully in silence, but not hide the lip sync.
    if (out.MouthForm) out.MouthForm *= talking ? 0.45 : 1;
    add("MouthForm", 0.28 * cheer * rest * (1 - 0.5 * this.thought));
    const openness = this.lids();
    for (const side of ["L", "R"]) {
      const eye = "EyeOpen" + side;
      add(eye, 1);
      out[eye] *= openness * (1 - (1 - tone.lids) * poise);
      add("EyeSmile" + side, 0.08 * cheer * rest);
      add(
        "BrowY" + side,
        rest * (0.1 * noise(0.5 * t, 8) + 0.18 * this.attention) +
          0.2 * this.thought,
      );
    }
    add("GazeX", rest * clamp(0.75 * (eyeX - 0.7 * gazeX), -0.7, 0.7));
    add("GazeY", rest * clamp(0.75 * (eyeY - 0.7 * gazeY), -0.6, 0.6));
    for (const [key, value] of Object.entries(generated)) {
      // Its blinks come two to four times too often, so those stay our own.
      if (/^(Head|Body|EyeOpen)/.test(key) || !Number.isFinite(value)) continue;
      // The lips follow the sound itself, see lips.mjs.
      if (!key.startsWith("Mouth")) add(key, value * this.speech);
    }
    for (const [key, value] of Object.entries(lips || { MouthOpen: mouth }))
      add(key, value);
    return { params: out, root, basePitch: HeadPitch };
  }

  // The style's resting pose, easing over when the style changes.
  posture(dt) {
    const held = (this.stood ??= { ...this.idle.pose });
    for (const key of new Set([
      ...Object.keys(held),
      ...Object.keys(this.idle.pose),
    ])) {
      const value = held[key] || 0;
      held[key] = value + ((this.idle.pose[key] || 0) - value) * mix(dt, 0.8);
    }
    return held;
  }

  // Each mood fades on its own, so a new one blends in over the last.
  feel(dt, talking) {
    const mood = this.mood;
    if (mood) {
      if (talking) mood.spoke = this.time;
      const { flash } = course[mood.name] || {};
      if (this.time - (flash ? mood.start : mood.spoke) > (flash || 2.6))
        this.mood = null;
      // Fading starts once the reply is over.
      if (this.after && talking) this.after.start = this.time;
    }
    const resting = this.mood ? null : this.resting();
    const emotion = {};
    let energy = 1,
      bounce = 0;
    for (const name of new Set([
      ...Object.keys(this.moods),
      mood?.name,
      resting?.name,
    ])) {
      if (!name) continue;
      const current = this.mood?.name === name;
      // Strongest as the feeling arrives, then a level she can talk through.
      const goal = current
        ? mood.strength * (this.time - mood.start < 1.1 ? 1 : 0.7)
        : resting?.name === name
          ? resting.level
          : 0;
      const level = this.moods[name] || 0;
      const next = level + (goal - level) * mix(dt, goal > level ? 0.16 : 0.7);
      if (!goal && next < 0.01) {
        delete this.moods[name];
        continue;
      }
      this.moods[name] = next;
      const { add, energy: e, bounce: b = 0 } = moods[name];
      energy += (e - 1) * next;
      bounce += b * next;
      for (const [key, value] of Object.entries(add))
        emotion[key] = (emotion[key] || 0) + value * next;
    }
    return { emotion, energy: Math.max(0.3, energy), bounce };
  }

  // Where to look, how to stand and when to fidget.
  improvise(dt, quiet, listening, thinking) {
    const t = this.time;
    const { look, rest, stance, fidget, every } = this.idle;
    const state = !quiet
      ? "talking"
      : listening
        ? "listening"
        : thinking
          ? "thinking"
          : "idle";
    if (state !== this.state) {
      this.state = state;
      this.look.until = 0;
      // Come back to the middle, then settle before moving about again.
      this.stance = { x: 0, until: t + this.between(3, 6) };
      this.nextGesture = t + this.between(3.5, 7);
    }
    if (t >= this.look.until) {
      const chance = this.random();
      let x = 0,
        y = 0;
      if (state === "thinking") {
        x = (chance < 0.5 ? -1 : 1) * this.between(0.25, 0.6);
        y = this.between(0.35, 0.7);
      } else if (state === "idle" && chance > 1 - look.away) {
        x = this.between(...look.x);
        y = this.between(...look.y);
      }
      const jump = Math.hypot(x - this.look.x, y - this.look.y);
      this.look = {
        // Even a steady look makes tiny corrections.
        x: x + this.between(-0.05, 0.05),
        y: y + this.between(-0.04, 0.04),
        until:
          t +
          (state === "idle"
            ? this.between(...(x || y ? look.hold : rest))
            : x || y
              ? this.between(0.9, 2.4)
              : this.between(1.4, 4)),
      };
      // People often blink as their eyes move.
      if (jump > 0.3 && this.random() < 0.45)
        this.blink.next = Math.min(this.blink.next, t + 0.05);
    }
    if (t >= this.stance.until) {
      this.stance = {
        x: state === "idle" ? this.between(-stance.reach, stance.reach) : 0,
        until: t + this.between(...stance.hold),
      };
    }
    if (t < this.nextGesture || this.gesture || this.mood || this.calm) return;
    let pick = this.random();
    if (state === "idle") {
      pick *= fidget.reduce((sum, [, weight]) => sum + weight, 0);
      const [action, , strength] = fidget.find(
        ([, weight]) => (pick -= weight) < 0,
      );
      // Someone upset does not bounce or laugh to themselves.
      const down = gloomy.includes(this.resting()?.name);
      if (down) this.perform("look_away", 0.6, true);
      else this.perform(action, strength, true);
      this.nextGesture = t + this.between(...every) * (down ? 1.5 : 1);
    } else if (state === "listening") {
      this.perform(pick < 0.65 ? "nod" : "tilt", pick < 0.65 ? 0.32 : 0.6);
      this.nextGesture = t + this.between(3.5, 7.5);
    }
  }

  // Irregular blinks, sometimes two in a row.
  lids() {
    const { blink, time } = this;
    if (blink.start < 0 && time >= blink.next) blink.start = time;
    if (blink.start < 0) return 1;
    // Only a relaxed face blinks slowly.
    const { every, slow } = this.idle.blink;
    const age = (time - blink.start) / (this.state === "idle" ? slow : 1);
    if (age >= 0.24) {
      blink.start = -1;
      blink.next =
        time + (this.random() < 0.16 ? 0.12 : this.between(...every));
      return 1;
    }
    return age < 0.07 ? 1 - age / 0.07 : age < 0.1 ? 0 : (age - 0.1) / 0.14;
  }
}

// Move the evaluated mesh as one body. It pivots below the visible waist, so
// the waist travels too and the head travels further.
export function moveBody(positions, root, { x, bottom, height }) {
  const angle = (root.lean * Math.PI) / 180;
  const pivot = bottom + 0.25 * height;
  const cos = Math.cos(angle) * root.zoom,
    sin = Math.sin(angle) * root.zoom;
  const dx = x + root.x * height,
    // Grow from the waistline rather than the pivot, to keep it in place.
    dy = pivot - root.y * height + 0.25 * height * (root.zoom - 1);
  for (let i = 0; i < positions.length; i += 2) {
    const px = positions[i] - x,
      py = positions[i + 1] - pivot;
    positions[i] = dx + cos * px - sin * py;
    positions[i + 1] = dy + sin * px + cos * py;
  }
}
