// How a character passes the time between replies. Every style overrides part of
// `balanced`. The performer blends the numbers in `tone` when a style changes.
//
// tone   pace: speed of the wandering. roam: size of head movement. drift: small
//        body wander. swing: a steady side-to-side rock every `period` seconds.
//        bob: bursts of small hops. lids: 1 is wide open.
// pose   Rig values held while at rest.
// look   How often the eyes leave the user, how far, and for how long.
// stance How far the weight shifts, and how long it stays there.
// fidget [action, weight, strength] picks, with the seconds between them.
// blink  Seconds between blinks, and how slowly the lids move.
const balanced = {
  name: "Balanced",
  about: "Looks around and shifts naturally.",
  tone: { pace: 1, roam: 1, drift: 1, swing: 0, bob: 0, lids: 1 },
  period: 6,
  pose: {},
  look: { away: 0.45, x: [-0.9, 0.9], y: [-0.35, 0.45], hold: [0.9, 2.4] },
  rest: [1.4, 4],
  stance: { reach: 0.028, hold: [5, 11] },
  fidget: [
    ["tilt", 28, 0.8],
    ["sway", 22, 0.8],
    ["lean_in", 22, 0.8],
    ["look_away", 14, 0.7],
    ["bounce", 9, 0.6],
    ["shrug", 5, 0.6],
  ],
  every: [7, 15],
  blink: { every: [2, 5.8], slow: 1 },
};
const style = (changes) => ({
  ...balanced,
  ...changes,
  tone: { ...balanced.tone, ...changes.tone },
});
const both = (key, value) => ({ [key + "L"]: value, [key + "R"]: value });

export const idles = {
  balanced,
  calm: style({
    name: "Calm",
    about: "Relaxed and steady, with small, slow movements.",
    tone: { pace: 0.6, roam: 0.6, drift: 0.8, lids: 0.94 },
    pose: { MouthForm: 0.08 },
    look: { away: 0.3, x: [-0.6, 0.6], y: [-0.2, 0.25], hold: [1.6, 3.6] },
    rest: [3, 7],
    stance: { reach: 0.02, hold: [9, 18] },
    fidget: [
      ["tilt", 40, 0.55],
      ["look_away", 30, 0.55],
      ["slow_nod", 15, 0.35],
      ["shrug", 15, 0.45],
    ],
    every: [14, 26],
    blink: { every: [2.8, 6.5], slow: 1.2 },
  }),
  energetic: style({
    name: "Energetic",
    about: "Bouncy and curious, rarely still for long.",
    tone: { pace: 1.5, roam: 1.2, drift: 1.4, swing: 0.45, bob: 1 },
    period: 2.8,
    pose: { MouthForm: 0.25, ...both("BrowY", 0.15), HeadPitch: 1.5 },
    look: { away: 0.6, x: [-1, 1], y: [-0.35, 0.55], hold: [0.6, 1.5] },
    rest: [0.9, 2.4],
    stance: { reach: 0.036, hold: [2.5, 6] },
    fidget: [
      ["bounce", 40, 1],
      ["sway", 30, 1],
      ["tilt", 24, 1],
      ["wink", 6, 1],
    ],
    every: [4, 8],
    blink: { every: [1.7, 4.6], slow: 0.9 },
  }),
  playful: style({
    name: "Playful",
    about: "Tilts, leans in and winks now and then.",
    tone: { pace: 1.15, roam: 1.1, drift: 1.2, swing: 0.6, bob: 0.25 },
    period: 4.2,
    pose: { MouthForm: 0.25, BrowYL: 0.2, ...both("EyeSmile", 0.08) },
    look: { away: 0.45, x: [-0.9, 0.9], y: [-0.3, 0.4], hold: [0.7, 1.9] },
    stance: { reach: 0.034, hold: [4, 8] },
    fidget: [
      ["tilt", 30, 1],
      ["lean_in", 26, 1],
      ["wink", 16, 1],
      ["sway", 16, 0.9],
      ["look_away", 12, 0.8],
    ],
    every: [5, 11],
  }),
  sleepy: style({
    name: "Sleepy",
    about: "Droopy eyes, slow blinks and the odd nod off.",
    tone: { pace: 0.5, roam: 0.75, drift: 1.1, swing: 0.5, lids: 0.74 },
    period: 8.5,
    pose: { HeadPitch: -3, HeadRoll: 2.5, ...both("BrowY", -0.08) },
    look: { away: 0.4, x: [-0.6, 0.6], y: [-0.55, 0.1], hold: [2, 4.5] },
    rest: [2.5, 6],
    stance: { reach: 0.022, hold: [9, 18] },
    fidget: [
      ["slow_nod", 45, 0.75],
      ["tilt", 35, 0.9],
      ["look_away", 20, 0.6],
    ],
    every: [9, 18],
    blink: { every: [1.8, 4.6], slow: 2.4 },
  }),
  cool: style({
    name: "Cool",
    about: "Composed and nearly still, with quick, sharp glances.",
    tone: { pace: 0.75, roam: 0.4, drift: 0.45, lids: 0.9 },
    pose: { MouthForm: -0.14, HeadPitch: 1, ...both("BrowY", -0.06) },
    look: { away: 0.38, x: [-0.8, 0.8], y: [-0.15, 0.2], hold: [0.8, 1.8] },
    rest: [2.5, 6],
    stance: { reach: 0.012, hold: [12, 22] },
    fidget: [
      ["look_away", 50, 0.75],
      ["tilt", 32, 0.5],
      ["shrug", 18, 0.5],
    ],
    every: [13, 24],
    blink: { every: [2.8, 6.8], slow: 0.9 },
  }),
  elegant: style({
    name: "Elegant",
    about: "Poised, with a slow sway and an unhurried gaze.",
    tone: { pace: 0.6, roam: 0.7, drift: 0.9, swing: 0.9, lids: 0.9 },
    period: 9.5,
    pose: { HeadPitch: 3, HeadRoll: -2, MouthForm: 0.12 },
    look: { away: 0.35, x: [-0.7, 0.7], y: [-0.3, 0.2], hold: [2, 4] },
    rest: [3, 6.5],
    stance: { reach: 0.024, hold: [10, 18] },
    fidget: [
      ["tilt", 45, 0.75],
      ["lean_in", 25, 0.6],
      ["slow_nod", 15, 0.35],
      ["look_away", 15, 0.6],
    ],
    every: [12, 22],
    blink: { every: [2.8, 6.2], slow: 1.5 },
  }),
  dreamy: style({
    name: "Dreamy",
    about: "Floats gently and gazes up, lost in thought.",
    tone: { pace: 0.7, roam: 0.95, drift: 1.4, swing: 0.7, lids: 0.95 },
    period: 7,
    pose: { MouthForm: 0.12, HeadRoll: 2, ...both("BrowY", 0.12) },
    look: { away: 0.6, x: [-0.8, 0.8], y: [0.15, 0.7], hold: [2.2, 5] },
    rest: [1.8, 4.5],
    stance: { reach: 0.026, hold: [7, 14] },
    fidget: [
      ["tilt", 48, 0.9],
      ["sway", 22, 0.6],
      ["look_away", 18, 0.6],
      ["lean_in", 12, 0.7],
    ],
    every: [9, 17],
    blink: { every: [2.4, 6], slow: 1.4 },
  }),
};
export const idleFor = (id) =>
  Object.hasOwn(idles, id ?? "") ? idles[id] : balanced;
