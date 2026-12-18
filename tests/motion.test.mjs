import { test } from "node:test";
import assert from "node:assert/strict";
import { MotionTrack } from "../ui/motion.mjs";

function buffer(n, rate = 24000) {
  const data = new Float32Array(n);
  return {
    sampleRate: rate,
    length: n,
    duration: n / rate,
    getChannelData: () => data,
  };
}
test("timeline follows actual output spans, replaces previews and rejects stale packets", () => {
  const sent = [];
  const track = new MotionTrack("a", (v) => sent.push(v));
  track.schedule(buffer(960), 0.05);
  track.schedule(buffer(960), 0.2);
  track.finish();
  assert.equal(track.at(0), undefined);
  assert.equal(sent[0].pcm.length, 1920);
  track.receive({ id: "b", start: 0, frames: ["late"] });
  assert.equal(track.at(0.06), undefined);
  track.receive({ id: "a", start: 0, frames: ["preview", "next"] });
  assert.equal(track.at(0.065), "preview");
  track.receive({ id: "a", start: 0, frames: ["final"] });
  assert.equal(track.at(0.07), "final");
  assert.equal(track.at(0.16), undefined);
  assert.equal(track.at(0.21), "next");
  track.close();
  track.receive({ id: "a", start: 1, frames: ["after stop"] });
  assert.equal(track.at(0.22), undefined);
  assert.equal(sent.at(-1).stop, true);
});
test("large decoded clips are processed incrementally and partial frames are flushed", () => {
  const sent = [];
  const track = new MotionTrack("b", (v) => sent.push(v));
  track.schedule(buffer(44100 * 10 + 1, 44100), 1);
  track.finish();
  track.at(0.9);
  assert.ok(sent.length <= 2);
  for (let i = 0; i <= 100; i++) track.at(1 + i / 10);
  assert.ok(sent.at(-1).end);
  assert.equal(
    sent.reduce((n, m) => n + m.pcm.length, 0),
    441001,
  );
});
