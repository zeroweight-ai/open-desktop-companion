// Facial accents are additive. Never write the lip aperture or blink channels.
const expressions = {
  happy: { MouthForm: 0.55, BrowYL: 0.17, BrowYR: 0.17 },
  excited: { MouthForm: 0.7, BrowYL: 0.45, BrowYR: 0.45, HeadPitch: 3 },
  sad: {
    MouthForm: -0.45,
    HeadPitch: -4,
    GazeY: -0.2,
    BrowAngleL: -0.4,
    BrowAngleR: -0.4,
  },
  concerned: { MouthForm: -0.25, BrowYL: -0.25, BrowYR: -0.25, HeadRoll: -3 },
  curious: { BrowYL: 0.45, BrowYR: 0.1, HeadRoll: 4 },
  surprised: { BrowYL: 0.7, BrowYR: 0.7, HeadPitch: 4 },
};
const durations = {
  nod: 620,
  double_nod: 760,
  slow_nod: 1050,
  shake: 870,
  tilt: 1150,
  surprise: 620,
};
export function reaction({ emotion, action }, ms, strength = 1) {
  if (ms < 0 || ms >= 2600 || !strength) return;
  const result = {};
  const fade = Math.min(1, ms / 160, (2600 - ms) / 780);
  for (const [key, value] of Object.entries(expressions[emotion] || {}))
    result[key] = value * fade;
  const t = ms / durations[action];
  if (t < 1) {
    const wave = Math.sin(Math.PI * t);
    if (action === "shake")
      result.HeadYaw = 12 * wave * Math.sin(4 * Math.PI * t);
    else if (action === "tilt") result.HeadRoll = 10 * wave ** 2;
    else if (action === "surprise") {
      result.HeadPitch = 9 * wave ** 2;
      result.BrowYL = result.BrowYR = Math.max(result.BrowYL || 0, 0.9 * wave);
    } else {
      const dip = action === "double_nod" ? Math.sin(2 * Math.PI * t) : wave;
      const depth = action === "double_nod" ? 18 : 22;
      result.HeadPitch = (result.HeadPitch || 0) - depth * dip ** 2;
    }
  }
  for (const key of Object.keys(result)) result[key] *= strength;
  return result;
}

// Keep the last rendered angles across audio gaps and cue interruptions.
// The shake temporarily takes over yaw so two turns cannot stack.
export class HeadMotion {
  angles = { HeadYaw: 0, HeadPitch: 0, HeadRoll: 0 };
  pan = [0, 0];

  step(dt, targets, pan, elapsed, shakeYaw) {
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
    for (let i = 0; i < 2; i++) this.pan[i] += (pan[i] - this.pan[i]) * ease;
  }
}
