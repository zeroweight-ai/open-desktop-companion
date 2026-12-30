import test from "node:test";
import assert from "node:assert/strict";
import { Performer, moveBody } from "../ui/performer.mjs";
import { guessCue, moods, durations, styleFor } from "../ui/reactions.mjs";
import { idles } from "../ui/idles.mjs";
import profiles from "../desktop/characters.cjs";
import dialogue from "../desktop/dialogue.cjs";

function seeded(seed = 7) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
const speech = (x, y = 0, params = {}) => ({
  offset: { x, y },
  params: { HeadYaw: 0, HeadPitch: 0, HeadRoll: 0, MouthOpen: 0.4, ...params },
});
function play(performer, seconds, input) {
  const frames = [];
  for (let i = 0; i < seconds * 30; i++)
    frames.push(performer.step(1 / 30, input(i / 30)));
  return frames;
}
const peak = (frames, read) =>
  Math.max(...frames.map((f) => Math.abs(read(f))));

test("speech moves the whole body, waist included", () => {
  const p = new Performer({ random: seeded() });
  const frames = play(p, 8, (t) => ({ motion: speech(Math.sin(3 * t)) }));
  assert.ok(peak(frames, (f) => f.root.x) > 0.025);
  const body = { x: 0, bottom: 100, height: 100 };
  const points = [0, 100, 0, 15];
  moveBody(points, { x: 0.04, y: 0, zoom: 1, lean: 1.5 }, body);
  assert.ok(points[0] > 4, "waist travels");
  assert.ok(points[2] > points[0] + 1, "head travels further");
});

test("a lasting offset in the motion model never becomes drift", () => {
  const p = new Performer({ random: seeded() });
  const frames = play(p, 40, (t) => ({
    motion: speech(0.1 * t, 0, { HeadYaw: 12 }),
  }));
  assert.ok(peak(frames, (f) => f.root.x) < 0.035);
  const late = frames.slice(-150);
  assert.ok(Math.abs(late.reduce((n, f) => n + f.params.HeadYaw, 0) / 150) < 4);
});

test("listening returns to the middle and keeps idling there", () => {
  const p = new Performer({ random: seeded() });
  play(p, 5, () => ({ motion: speech(0) }));
  const before = play(p, 1, () => ({ motion: speech(2) })).at(-1);
  assert.ok(before.root.x > 0.04);
  const all = play(p, 22, () => ({ listening: true }));
  const jump = Math.abs(all[0].root.x - before.root.x);
  assert.ok(jump < 0.01, "no snap when speech ends");
  const settled = all.slice(60);
  assert.ok(peak(settled, (f) => f.root.x) < 0.02);
  const pitch = settled.map((f) => f.params.HeadPitch);
  assert.ok(Math.max(...pitch) - Math.min(...pitch) > 1.5, "still alive");
  assert.ok(settled.every((f) => !f.params.MouthOpen));
});

test("blinks are irregular and human in number, also in speech", () => {
  for (const input of [
    () => ({}),
    () => ({ motion: speech(0, 0, { EyeOpenL: 0, EyeOpenR: 0 }) }),
  ]) {
    const p = new Performer({ random: seeded() });
    const open = play(p, 120, input).map((f) => f.params.EyeOpenL);
    const starts = open.flatMap((v, i) =>
      v < 0.5 && open[i - 1] >= 0.5 ? [i] : [],
    );
    assert.ok(starts.length > 20 && starts.length < 60, String(starts.length));
    assert.ok(new Set(starts.map((v, i) => v - starts[i - 1])).size > 10);
    assert.ok(open.filter((v) => v < 0.7).length / open.length < 0.12);
  }
});

test("a feeling lasts through the reply, then lets go", () => {
  const p = new Performer({ random: seeded() });
  p.react({ emotion: "happy", action: "none" });
  const during = play(p, 6, () => ({ motion: speech(0) }));
  assert.ok(during.at(-1).params.Blush > 0.2);
  const resting = play(p, 8, () => ({})).at(-1).params.Blush;
  assert.ok(resting > 0.15 && resting < during.at(-1).params.Blush);
  assert.equal(play(p, 60, () => ({})).at(-1).params.Blush, undefined);
  p.react({ emotion: "happy", action: "nod", strength: 0 });
  assert.equal(play(p, 1, () => ({})).at(-1).params.Blush, undefined);
});

test("surprise is a flash, even in the middle of speech", () => {
  const p = new Performer({ random: seeded() });
  const talk = () => ({ motion: speech(0) });
  p.react({ emotion: "sad", action: "none" });
  play(p, 3, talk);
  p.react({ emotion: "surprised", action: "none" });
  assert.ok(play(p, 1, talk).at(-1).params.EyeBallForm < -0.5);
  const later = play(p, 5, talk).at(-1).params;
  assert.equal(later.EyeBallForm, undefined);
  assert.ok(later.BrowAngleL > 0.3, "back to what she felt before");
});

test("anger outlasts joy, and a real hurt stays until it is forgiven", () => {
  const idle = () => ({});
  const p = new Performer({ random: seeded() });
  p.react({ emotion: "angry", action: "none" });
  assert.ok(play(p, 70, idle).at(-1).params.BrowAngleL < -0.4);
  assert.equal(play(p, 130, idle).at(-1).params.BrowAngleL, undefined);

  p.hold({ emotion: "angry", strength: 1 });
  const frames = play(p, 400, idle);
  assert.ok(frames.at(-1).params.BrowAngleL < -0.5);
  const mouth = frames.slice(60).map((f) => f.params.MouthForm);
  assert.ok(Math.max(...mouth) < 0, "never smiles meanwhile");
  p.react({ emotion: "happy", action: "none" });
  assert.ok(play(p, 1, () => ({ mouth: 0.4 })).at(-1).params.Blush > 0.3);
  assert.ok(play(p, 8, idle).at(-1).params.BrowAngleL < -0.4, "not over yet");
  p.hold(null);
  assert.equal(play(p, 8, idle).at(-1).params.BrowAngleL, undefined);
});

test("interrupting any gesture never makes the pose jump", () => {
  for (const action of Object.keys(durations)) {
    const p = new Performer({ random: seeded() });
    play(p, 1, () => ({}));
    p.perform(action);
    const a = play(p, (0.45 * durations[action]) / 1000, () => ({})).at(-1);
    p.perform("tilt");
    const b = p.step(1 / 30, {});
    for (const key of ["HeadPitch", "HeadRoll", "BodyPitch"])
      assert.ok(
        Math.abs((a.params[key] || 0) - (b.params[key] || 0)) < 7,
        action + " " + key,
      );
  }
});

test("reduced motion keeps idling small and skips fidgets", () => {
  const p = new Performer({ random: seeded(), calm: true });
  const frames = play(p, 40, () => ({}));
  assert.ok(peak(frames, (f) => f.root.x) < 0.02);
  assert.ok(peak(frames, (f) => f.root.y) < 0.001);
});

test("every cue the assistant is offered has a performance", () => {
  const prompt = dialogue.promptFor();
  const offered = (name) =>
    prompt.match(new RegExp(name + ": ([a-z_, ]+)\\."))[1].split(", ");
  assert.deepEqual(offered("Emotions").sort(), Object.keys(moods).sort());
  assert.deepEqual(
    offered("Actions").sort(),
    ["none", ...Object.keys(durations)].sort(),
  );
});

test("replies without a cue still get a light expression", () => {
  assert.equal(guessCue("Haha, tuyệt quá!").emotion, "laughing");
  assert.equal(guessCue("Hay quá! Để em xem.").emotion, "happy");
  assert.equal(guessCue("Anh muốn nghe gì?").emotion, "curious");
  assert.equal(guessCue("It is 5 pm."), undefined);
  assert.equal(guessCue(), undefined);
  assert.equal(styleFor({ emotion: "sad" }), "sad");
  assert.equal(styleFor({ emotion: "sad" }, 0), "neutral");
  assert.equal(styleFor(), "neutral");
});

// Average speed of head and body, in degrees and body-height percent a second.
function liveliness(frames) {
  let total = 0;
  for (let i = 1; i < frames.length; i++) {
    const [a, b] = [frames[i - 1], frames[i]];
    for (const key of ["HeadYaw", "HeadPitch", "HeadRoll"])
      total += Math.abs(b.params[key] - a.params[key]);
    for (const key of ["x", "y"])
      total += 100 * Math.abs(b.root[key] - a.root[key]);
  }
  return (30 * total) / frames.length;
}
const mean = (frames, read) =>
  frames.reduce((sum, f) => sum + read(f), 0) / frames.length;

test("idle styles move at clearly different levels", () => {
  const frames = {},
    speed = {};
  for (const id of Object.keys(idles)) {
    const p = new Performer({ random: seeded(), idle: id });
    frames[id] = play(p, 180, () => ({}));
    speed[id] = liveliness(frames[id]);
    for (const f of frames[id])
      for (const [key, value] of Object.entries(f.params))
        assert.ok(Number.isFinite(value), id + " " + key);
    assert.ok(peak(frames[id], (f) => f.root.x) < 0.085, id + " stays put");
  }
  assert.ok(speed.energetic > 1.3 * speed.balanced, JSON.stringify(speed));
  for (const id of ["calm", "cool", "sleepy", "elegant"])
    assert.ok(speed[id] < 0.8 * speed.balanced, JSON.stringify(speed));
  const eyes = (id) => mean(frames[id], (f) => f.params.EyeOpenL);
  assert.ok(eyes("sleepy") < eyes("balanced") - 0.18);
  const gaze = (id) => mean(frames[id], (f) => f.params.HeadPitch);
  assert.ok(gaze("dreamy") > gaze("sleepy") + 3);
});

test("speech, listening and moods wake a sleepy character", () => {
  for (const input of [{ motion: speech(0) }, { listening: true }]) {
    const p = new Performer({ random: seeded(), idle: "sleepy" });
    play(p, 4, () => ({}));
    const open = play(p, 20, () => input)
      .slice(90)
      .map((f) => f.params.EyeOpenL)
      .sort();
    assert.ok(open[open.length >> 1] > 0.88);
  }
});

test("changing the idle style never makes the pose jump", () => {
  const ids = Object.keys(idles);
  for (const from of ids)
    for (const to of ids) {
      const p = new Performer({ random: seeded(), idle: from });
      const a = play(p, 6.4, () => ({})).at(-1);
      p.setIdle(to);
      const b = p.step(1 / 30, {});
      for (const key of ["HeadYaw", "HeadPitch", "HeadRoll", "MouthForm"])
        assert.ok(Math.abs(a.params[key] - b.params[key]) < 3, from + to + key);
      assert.ok(Math.abs(a.root.x - b.root.x) < 0.01);
    }
});

test("every character has a known idle style, also in older profiles", () => {
  for (const [id, { idle }] of Object.entries(profiles.defaults)) {
    assert.ok(Object.hasOwn(idles, idle), id);
    assert.equal(profiles.idle(id, { name: id }), idle);
  }
  assert.equal(profiles.idle("yukina", { idle: "playful" }), "playful");
  assert.equal(profiles.idle("custom", { name: "Nova" }), "balanced");
  for (const { fidget } of Object.values(idles))
    for (const [action] of fidget) assert.ok(durations[action], action);
});

test("no idle style looks like the camera is zooming", () => {
  for (const id of Object.keys(idles)) {
    const p = new Performer({ random: seeded(), idle: id });
    const zoom = play(p, 180, () => ({})).map((f) => f.root.zoom);
    assert.ok(Math.max(...zoom) - Math.min(...zoom) < 0.02, id);
  }
  const p = new Performer({ random: seeded() });
  p.react({ emotion: "neutral", action: "lean_in" });
  assert.ok(
    peak(
      play(p, 2, () => ({})),
      (f) => f.root.zoom,
    ) > 1.04,
  );
});
