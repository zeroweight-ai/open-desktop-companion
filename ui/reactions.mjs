// One-shot gestures and lasting moods. Values are added to the rig's parameters.
// `x`, `y`, `lean` and `zoom` move the whole body: fractions of its height
// (right and up are positive), degrees, and size.
export const durations = {
  nod: 620,
  double_nod: 760,
  slow_nod: 1050,
  shake: 870,
  tilt: 1300,
  surprise: 800,
  lean_in: 2200,
  sway: 2200,
  bounce: 1100,
  shrug: 1200,
  laugh: 1700,
  wink: 900,
  look_away: 1900,
};
const ease = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * t * (t * (6 * t - 15) + 10);
};
const hold = (t, rise = 0.3, fall = 0.68) =>
  t < rise ? ease(t / rise) : t > fall ? ease((1 - t) / (1 - fall)) : 1;

const gestures = {
  nod: (t) => dip(Math.sin(Math.PI * t) ** 2, 22),
  slow_nod: (t) => dip(Math.sin(Math.PI * t) ** 2, 22),
  double_nod: (t) => dip(Math.sin(2 * Math.PI * t) ** 2, 18),
  shake(t) {
    const turn = Math.sin(Math.PI * t) * Math.sin(4 * Math.PI * t);
    return { HeadYaw: 12 * turn, BodyYaw: -2 * turn };
  },
  tilt(t, side) {
    const k = hold(t);
    return {
      HeadRoll: 11 * k * side,
      BodyRoll: 2.5 * k * side,
      x: 0.01 * k * side,
    };
  },
  surprise(t) {
    const k = t < 0.18 ? ease(t / 0.18) : ease((1 - t) / 0.82);
    return {
      HeadPitch: 9 * k,
      BrowYL: 0.6 * k,
      BrowYR: 0.6 * k,
      Shoulder: 0.8 * k,
      y: 0.018 * k,
      zoom: -0.025 * k,
    };
  },
  lean_in(t, side) {
    const k = hold(t, 0.28, 0.7);
    return {
      HeadPitch: 4 * k,
      HeadRoll: 6 * k * side,
      BodyPitch: -4 * k,
      x: 0.012 * k * side,
      y: -0.012 * k,
      zoom: 0.055 * k,
    };
  },
  sway(t) {
    const k = Math.sin(Math.PI * t) * Math.sin(4 * Math.PI * t);
    return { HeadRoll: 6 * k, BodyRoll: 4 * k, x: 0.03 * k, lean: 1.4 * k };
  },
  bounce(t) {
    const k = Math.abs(Math.sin(3 * Math.PI * t)) * Math.sin(Math.PI * t);
    return {
      BodyY: 0.6 * k,
      Shoulder: 0.5 * k,
      HeadPitch: 3 * k,
      y: 0.022 * k,
    };
  },
  shrug(t, side) {
    const k = hold(t, 0.25, 0.6);
    return {
      Shoulder: k,
      BrowYL: 0.5 * k,
      BrowYR: 0.5 * k,
      HeadRoll: 6 * k * side,
      y: 0.008 * k,
    };
  },
  laugh(t, side) {
    const k = hold(t, 0.2, 0.65),
      shake = Math.abs(Math.sin(5 * Math.PI * t)) * Math.sin(Math.PI * t);
    return {
      EyeSmileL: k,
      EyeSmileR: k,
      EyeOpenL: -k,
      EyeOpenR: -k,
      MouthForm: 0.6 * k,
      Blush: 0.3 * k,
      HeadPitch: -7 * k + 3 * shake,
      HeadRoll: 5 * k * side,
      Shoulder: 0.8 * shake,
      BodyPitch: -3 * k,
      y: 0.014 * shake - 0.006 * k,
    };
  },
  wink(t, side) {
    const k = hold(t, 0.16, 0.6);
    return { EyeOpenR: -k, MouthForm: 0.5 * k, HeadRoll: 6 * k * side };
  },
  look_away(t, side) {
    const k = hold(t, 0.22, 0.66);
    return {
      GazeX: 0.7 * k * side,
      GazeY: -0.25 * k,
      HeadYaw: 11 * k * side,
      HeadPitch: -4 * k,
      BodyYaw: 2 * k * side,
      x: 0.012 * k * side,
    };
  },
};
function dip(k, depth) {
  return { HeadPitch: -depth * k, BodyPitch: -1.5 * k, y: -0.008 * k };
}
export function reaction({ action }, ms, strength = 1, side = 1) {
  const t = ms / durations[action];
  if (!(t >= 0 && t < 1) || !strength) return;
  const result = gestures[action](t, side);
  for (const key of Object.keys(result)) result[key] *= strength;
  return result;
}

// Moods color a whole reply. `energy` scales how much the body moves with
// speech, and `style` picks the motion model's own delivery.
const pair = (key, value) => ({ [key + "L"]: value, [key + "R"]: value });
const calmMood = { energy: 1, style: "neutral", add: {} };
export const moods = {
  neutral: calmMood,
  happy: {
    energy: 1.2,
    style: "happy",
    add: {
      MouthForm: 0.7,
      ...pair("EyeSmile", 0.5),
      ...pair("BrowY", 0.2),
      ...pair("BrowForm", 0.4),
      Blush: 0.4,
      HeadPitch: 1.5,
      EarWiggle: 0.6,
    },
  },
  excited: {
    energy: 1.5,
    bounce: 1,
    style: "happy",
    add: {
      MouthForm: 0.8,
      ...pair("EyeSmile", 0.25),
      ...pair("EyeOpen", 0.15),
      ...pair("BrowY", 0.55),
      ...pair("BrowForm", 0.5),
      Blush: 0.45,
      HeadPitch: 3,
      zoom: 0.025,
      EarWiggle: 1,
    },
  },
  laughing: {
    energy: 1.3,
    bounce: 0.7,
    style: "happy",
    add: {
      MouthForm: 0.9,
      ...pair("EyeSmile", 0.8),
      ...pair("EyeOpen", -0.25),
      ...pair("BrowY", 0.25),
      Blush: 0.5,
      EarWiggle: 1,
    },
  },
  playful: {
    energy: 1.3,
    style: "happy",
    add: {
      MouthForm: 0.7,
      ...pair("EyeSmile", 0.35),
      BrowYL: 0.5,
      BrowYR: 0.05,
      HeadRoll: 5,
      Blush: 0.25,
      zoom: 0.02,
      EarWiggle: 0.6,
    },
  },
  shy: {
    energy: 0.75,
    style: "happy",
    add: {
      MouthForm: 0.4,
      ...pair("EyeSmile", 0.2),
      ...pair("EyeOpen", -0.12),
      ...pair("BrowAngle", 0.6),
      Blush: 1,
      GazeX: -0.3,
      GazeY: -0.3,
      HeadPitch: -5,
      HeadRoll: 4,
      Shoulder: 0.4,
      zoom: -0.015,
      EarMood: 0.3,
    },
  },
  curious: {
    energy: 1.1,
    style: "neutral",
    add: {
      BrowYL: 0.6,
      BrowYR: 0.2,
      ...pair("EyeOpen", 0.12),
      HeadRoll: 6,
      MouthForm: 0.15,
      zoom: 0.03,
      EarMood: -0.4,
    },
  },
  surprised: {
    energy: 1.2,
    // The model has a surprised delivery, but it holds the mouth open.
    style: "neutral",
    add: {
      ...pair("EyeOpen", 0.2),
      ...pair("BrowY", 0.85),
      ...pair("BrowForm", 0.5),
      EyeBallForm: -0.7,
      HeadPitch: 4,
      zoom: -0.015,
      EarMood: -1,
    },
  },
  concerned: {
    energy: 0.8,
    style: "sad",
    add: {
      MouthForm: -0.35,
      ...pair("BrowAngle", 0.7),
      ...pair("BrowY", 0.1),
      HeadRoll: -5,
      zoom: 0.02,
      EarMood: 0.4,
    },
  },
  sad: {
    energy: 0.6,
    style: "sad",
    add: {
      MouthForm: -0.65,
      ...pair("EyeOpen", -0.22),
      ...pair("BrowAngle", 0.9),
      ...pair("BrowY", 0.15),
      GazeY: -0.35,
      HeadPitch: -7,
      BodyPitch: -3,
      y: -0.012,
      EarMood: 0.7,
    },
  },
  annoyed: {
    energy: 1.1,
    style: "angry",
    add: {
      MouthForm: -0.55,
      ...pair("EyeOpen", -0.18),
      ...pair("BrowAngle", -0.8),
      ...pair("BrowY", -0.45),
      ...pair("BrowForm", -0.7),
      Blush: 0.2,
      HeadRoll: -3,
      EarMood: 0.9,
    },
  },
  angry: {
    energy: 1.25,
    style: "angry",
    add: {
      MouthForm: -0.85,
      ...pair("EyeOpen", -0.12),
      ...pair("BrowAngle", -1),
      ...pair("BrowY", -0.65),
      ...pair("BrowForm", -0.9),
      Blush: 0.3,
      HeadPitch: -3,
      Shoulder: 0.3,
      EarMood: 1,
    },
  },
};
// What a feeling does once the words are over. `flash` is over in seconds, even
// in the middle of a sentence. `lingers` is how long it stays on a resting face,
// and `as` the quieter feeling it settles into. Others end with the reply.
export const course = {
  surprised: { flash: 1.4 },
  happy: { lingers: 60 },
  excited: { lingers: 60, as: "happy" },
  laughing: { lingers: 45, as: "happy" },
  playful: { lingers: 40 },
  shy: { lingers: 40 },
  concerned: { lingers: 75 },
  sad: { lingers: 150 },
  annoyed: { lingers: 90 },
  angry: { lingers: 180 },
};
export const gloomy = ["concerned", "sad", "annoyed", "angry"];
export const styleFor = (cue, strength = 1) =>
  (strength && moods[cue?.emotion]?.style) || "neutral";

// A light fallback for replies that arrive without any cue.
export function guessCue(text = "") {
  const first = text.trim().split(/(?<=[.!?…。！？])\s/u)[0];
  if (/\b(?:ha){2,}|\b(?:hi){2,}|\bhehe|\blol\b|[😂🤣😆]/iu.test(first))
    return { emotion: "laughing", action: "laugh", strength: 0.7 };
  if (/[!！]\s*$/u.test(first))
    return { emotion: "happy", action: "none", strength: 0.6 };
  if (/[?？]\s*$/u.test(first))
    return { emotion: "curious", action: "none", strength: 0.6 };
}

// Keep the last rendered angles across audio gaps and cue interruptions.
// The shake temporarily takes over yaw so two turns cannot stack.
export class HeadMotion {
  angles = { HeadYaw: 0, HeadPitch: 0, HeadRoll: 0 };

  step(dt, targets, elapsed, shakeYaw) {
    const mix =
      shakeYaw == null
        ? 0
        : Math.sin((Math.PI * elapsed) / durations.shake) ** 2;
    const ease = 1 - Math.exp(-dt / 0.065);
    for (const key of Object.keys(this.angles)) {
      const yaw = key === "HeadYaw";
      const target = yaw
        ? targets[key] * (1 - mix) + (shakeYaw ?? 0)
        : targets[key];
      const amount = yaw && mix ? 1 - Math.exp(-dt / 0.032) : ease;
      this.angles[key] += (target - this.angles[key]) * amount;
    }
  }
}
